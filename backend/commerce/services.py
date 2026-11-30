import hashlib
import json
import logging
import secrets
from datetime import timedelta
from decimal import Decimal
from urllib.parse import urlencode
from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from price_alerts.models import AlertIdentity
from price_alerts.services import DomainError
from .models import (AccountToken, Cart, CartLine, Order, OrderItem, Shipment,
                     StockMovement, ShopMessage, Variant, OrderEvent)

logger = logging.getLogger(__name__)

def text(value, label, maximum, required=True):
    if not isinstance(value, str) or len(value.strip()) > maximum or (required and not value.strip()):
        raise DomainError(f'Enter a valid {label}.')
    return value.strip()

def email(value):
    result = text(value, 'email address', 254).casefold()
    try: validate_email(result)
    except ValidationError: raise DomainError('Enter a valid email address.')
    return result

def address_data(data):
    if not isinstance(data, dict): raise DomainError('Enter your delivery address.')
    result = {key:text(data.get(key,''), key.replace('_',' '), maximum, key!='postal_code') for key,maximum in [('name',120),('phone',30),('line',300),('city',100),('postal_code',20)]}
    if data.get('country','BD') != 'BD': raise DomainError('Delivery is currently available within Bangladesh only.')
    digits = ''.join(c for c in result['phone'] if c.isdigit())
    if not 8 <= len(digits) <= 15: raise DomainError('Enter a valid delivery phone number.')
    return {**result,'country':'BD'}

def send_message(address, subject, body):
    # Email delivery is independent of the committed transaction. Failure must not
    # make a successfully placed order look as though it did not exist.
    try:
        from django.core.mail import get_connection
        connection = get_connection(settings.COMMERCE_EMAIL_BACKEND)
        EmailMultiAlternatives(subject, body, settings.DEFAULT_FROM_EMAIL, [address], connection=connection).send()
    except Exception:
        logger.error('Commerce email failed; order/account remains available. Check email provider configuration.')

def issue_token(user, purpose):
    token = secrets.token_urlsafe(40)
    AccountToken.objects.filter(user=user,purpose=purpose,used_at__isnull=True).update(used_at=timezone.now())
    AccountToken.objects.create(user=user,digest=hashlib.sha256(token.encode()).hexdigest(),purpose=purpose,email=user.email,expires_at=timezone.now()+timedelta(hours=24 if purpose=='verify' else 1))
    link = settings.FRONTEND_URL.rstrip('/') + '/#/account/' + purpose + '?' + urlencode({'token':token})
    send_message(user.email,'DESYR — '+('Confirm your email' if purpose=='verify' else 'Reset your password'),f'Open this link to continue:\n{link}\n\nIf you did not request this, ignore this message.')

def consume_token(raw, purpose):
    raw = text(raw,'account link',200)
    token = AccountToken.objects.select_for_update().filter(digest=hashlib.sha256(raw.encode()).hexdigest(),purpose=purpose,used_at__isnull=True,expires_at__gt=timezone.now()).select_related('user').first()
    if not token or token.email.casefold() != token.user.email.casefold(): raise DomainError('This link has expired or has already been used.')
    changed = AccountToken.objects.filter(pk=token.pk,used_at__isnull=True).update(used_at=timezone.now())
    if changed != 1: raise DomainError('This link has already been used.')
    return token.user

def get_cart(request):
    if request.user.is_authenticated:
        return Cart.objects.get_or_create(customer=request.user)[0]
    key = request.session.get('shop_cart')
    cart = Cart.objects.filter(pk=key,customer__isnull=True).first() if key else None
    if not cart:
        cart = Cart.objects.create()
        request.session['shop_cart'] = str(cart.pk)
    return cart

@transaction.atomic
def merge_guest_cart(request, guest_id):
    cart = get_cart(request)
    Cart.objects.select_for_update().get(pk=cart.pk)
    guest = Cart.objects.select_for_update().filter(pk=guest_id,customer__isnull=True).first() if guest_id else None
    if guest:
        for line in guest.lines.all():
            destination, created = CartLine.objects.get_or_create(cart=cart,variant=line.variant,defaults={'quantity':line.quantity})
            if not created:
                destination.quantity = min(99, destination.quantity + line.quantity)
                destination.save(update_fields=['quantity'])
        guest.lines.all().delete()
    request.session.pop('shop_cart',None)

def variant_available(variant):
    p = variant.product
    return p.published and p.order_enabled and p.collection.brand.active and variant.active

def quote_cart(cart):
    subtotal = Decimal('0')
    brands = {}
    lines = []
    for line in cart.lines.select_related('variant__product__catalog','variant__product__collection__brand').order_by('variant_id'):
        variant = line.variant
        product = variant.product
        price = product.catalog.current_price
        subtotal += price * line.quantity
        brand = product.collection.brand
        brands[brand.pk] = brand
        lines.append({'id':line.pk,'variantId':variant.pk,'productId':product.catalog.external_id,'name':product.catalog.name,'image':product.catalog.image_url,'size':variant.size,'colour':variant.colour,'quantity':line.quantity,'price':str(price),'stock':variant.stock,'available':variant_available(variant) and variant.stock>=line.quantity,'brandId':brand.pk})
    shipping = sum((b.shipping_fee for b in brands.values()), Decimal('0'))
    result={'id':str(cart.pk),'lines':lines,'subtotal':str(subtotal),'shipping':str(shipping),'total':str(subtotal+shipping),'shipments':[{'brandId':b.pk,'brand':b.name,'fee':str(b.shipping_fee),'note':b.delivery_note} for b in brands.values()]}
    reviewed={'cart':result['id'],'lines':[{key:line[key] for key in ('variantId','productId','name','image','size','colour','quantity','price','available','brandId')} for line in lines],'shipments':result['shipments']}
    result['version']=hashlib.sha256(json.dumps(reviewed,sort_keys=True,separators=(',',':')).encode()).hexdigest()
    return result

def record_order_message(order, title, body):
    if order.customer_id: ShopMessage.objects.create(customer=order.customer,title=title,body=body)
    transaction.on_commit(lambda:send_message(order.email,title,body))

@transaction.atomic
def checkout(request, data):
    import uuid
    if not settings.COMMERCE_ORDERING_ENABLED: raise DomainError('DESYR checkout is not open yet. Please contact the studio or try again later.',409)
    try: request_id = uuid.UUID(str(data.get('requestId')))
    except (ValueError,TypeError,AttributeError): raise DomainError('A valid checkout request ID is required.')
    cart = get_cart(request)
    Cart.objects.select_for_update().get(pk=cart.pk)
    existing = Order.objects.filter(request_id=request_id).first()
    if existing:
        if existing.cart_id != cart.pk: raise DomainError('This checkout request is not available.',409)
        return existing
    address = address_data(data.get('address'))
    contact = email(request.user.email if request.user.is_authenticated else data.get('email'))
    # Lock the variants, catalog prices and shipping brands before taking the
    # final quote; a concurrent admin price change cannot split totals/items.
    lines = list(cart.lines.select_for_update().select_related('variant__product__catalog','variant__product__collection__brand').order_by('variant_id'))
    quote = quote_cart(cart)
    if not quote['lines']: raise DomainError('Your cart is empty.')
    # A customer must approve the latest server-calculated quote. Never use
    # submitted totals as the order price.
    try: expected = Decimal(str(data.get('expectedTotal')))
    except Exception: raise DomainError('Review the checkout total before placing your order.')
    if not expected.is_finite() or expected != Decimal(quote['total']): raise DomainError('Your price or shipping total changed. Review the updated cart.',409)
    if data.get('expectedVersion') != quote['version']: raise DomainError('Your bag changed after review. Review the updated items and delivery details.',409)
    order = Order.objects.create(cart=cart,customer=request.user if request.user.is_authenticated else None,request_id=request_id,email=contact,address=address,subtotal=quote['subtotal'],shipping=quote['shipping'],total=quote['total'])
    OrderEvent.objects.create(order=order,actor=request.user if request.user.is_authenticated else None,kind='PLACED',detail=f'COD order placed. BDT {order.total}; not paid online.')
    for line in lines:
        variant = Variant.objects.select_for_update().select_related('product__catalog','product__collection__brand').get(pk=line.variant_id)
        if not variant_available(variant): raise DomainError(f'{variant.product.catalog.name} is not available for DESYR checkout.',409)
        changed = Variant.objects.filter(pk=variant.pk,stock__gte=line.quantity,active=True).update(stock=F('stock')-line.quantity)
        if not changed: raise DomainError(f'Not enough stock for {variant.product.catalog.name} / {variant.size}.',409)
        p = variant.product
        OrderItem.objects.create(order=order,variant=variant,brand_id=p.collection.brand_id,product_id_snapshot=p.catalog.external_id,name=p.catalog.name,size=variant.size,colour=variant.colour,image=p.catalog.image_url,quantity=line.quantity,unit_price=p.catalog.current_price)
        StockMovement.objects.create(variant=variant,actor=request.user if request.user.is_authenticated else None,change=-line.quantity,reason='Order '+str(order.pk))
    for shipment in quote['shipments']:
        Shipment.objects.create(order=order,brand_id=shipment['brandId'],fee=shipment['fee'],note=shipment['note'])
    cart.lines.all().delete()
    # Guest order access is granted only to the session that placed it.
    request.session['shop_orders'] = (request.session.get('shop_orders',[]) + [str(order.pk)])[-30:]
    record_order_message(order,'DESYR order received',f'Order {order.pk}\nTotal: BDT {order.total}\nPayment: cash on delivery. Your order is awaiting confirmation.\nTrack it in your DESYR account or in the browser used for checkout.')
    return order

@transaction.atomic
def transition_order(order_id, target, actor=None):
    order = Order.objects.select_for_update().get(pk=order_id)
    permitted = {'PLACED':{'CONFIRMED','CANCELLED'},'CONFIRMED':{'SHIPPED','CANCELLED'},'SHIPPED':{'DELIVERED'}}
    if target not in permitted.get(order.status,set()): raise DomainError('This order cannot move to that status.',409)
    before = order.status
    changed = Order.objects.filter(pk=order.pk,status=before).update(status=target)
    if changed != 1: raise DomainError('Order changed; refresh and try again.',409)
    OrderEvent.objects.create(order=order,actor=actor,kind=target,detail=f'{before} → {target}')
    if target == 'CANCELLED':
        for item in order.items.order_by('variant_id'):
            Variant.objects.filter(pk=item.variant_id).update(stock=F('stock')+item.quantity)
            StockMovement.objects.create(variant_id=item.variant_id,change=item.quantity,reason='Cancelled '+str(order.pk))
        order.shipments.update(status='CANCELLED')
    elif target == 'SHIPPED': order.shipments.update(status='SHIPPED')
    elif target == 'DELIVERED':
        Order.objects.filter(pk=order.pk).update(delivered_at=timezone.now())
        order.shipments.update(status='DELIVERED')
    record_order_message(order,'DESYR order '+target.lower(),f'Order {order.pk} is now {target.lower()}.')
    return Order.objects.get(pk=order.pk)

@transaction.atomic
def transition_shipment(shipment_id,target,actor=None):
    shipment=Shipment.objects.select_related('order').get(pk=shipment_id)
    order=Order.objects.select_for_update().get(pk=shipment.order_id)
    shipment=Shipment.objects.select_for_update().get(pk=shipment_id)
    allowed={'PREPARING':'SHIPPED','SHIPPED':'DELIVERED'}
    if target==shipment.status:return shipment
    if order.status not in ('CONFIRMED','SHIPPED') or allowed.get(shipment.status)!=target:
        raise DomainError('Confirm the order first, then ship and deliver each parcel in order.',409)
    shipment.status=target;shipment.save(update_fields=['status'])
    OrderEvent.objects.create(order=order,actor=actor,kind='PARCEL_'+target,detail=f'{shipment.brand.name}: {target}')
    statuses=list(order.shipments.values_list('status',flat=True))
    overall='DELIVERED' if all(s=='DELIVERED' for s in statuses) else 'SHIPPED'
    updates={'status':overall}
    if overall=='DELIVERED':updates['delivered_at']=timezone.now()
    Order.objects.filter(pk=order.pk).update(**updates)
    record_order_message(order,'DESYR parcel '+target.lower(),f'Order {order.pk}\n{shipment.brand.name} parcel is {target.lower()}. Other brands may arrive separately.')
    return shipment

@transaction.atomic
def record_cod_collection(order_id,actor):
    order=Order.objects.select_for_update().get(pk=order_id)
    if order.status!='DELIVERED' or order.payment_status!='UNPAID':raise DomainError('Only delivered, unpaid COD orders can record cash collection.',409)
    changed=Order.objects.filter(pk=order.pk,status='DELIVERED',payment_status='UNPAID').update(payment_status='COLLECTED')
    if changed!=1:raise DomainError('Collection already recorded; refresh the order.',409)
    OrderEvent.objects.create(order=order,actor=actor,kind='COD_COLLECTED',detail=f'Staff confirmed actual collection of BDT {order.total}.')
