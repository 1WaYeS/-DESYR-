import json
import uuid
from functools import wraps
from datetime import timedelta
from decimal import Decimal
from django.conf import settings
from django.contrib.auth import authenticate, login, logout, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction, IntegrityError
from django.db.models import Sum, Count, Q
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods
from price_alerts.models import AlertIdentity
from price_alerts.views import body, limit
from price_alerts.services import DomainError
from .models import (Address, CartLine, Collection, CustomerProfile, Order, Product,
                     ReturnRequest, ShopMessage, SupportTicket, Variant, WishlistItem, StockMovement)
from .services import (address_data, checkout, consume_token, email, get_cart, issue_token,
                       merge_guest_cart, quote_cart, text, transition_order, variant_available)

def api(methods, auth=False):
    def decorate(fn):
        @require_http_methods(methods)
        @wraps(fn)
        def wrapped(request,*args,**kwargs):
            try:
                if auth and not request.user.is_authenticated: raise DomainError('Please sign in to continue.',401)
                limit(request,'shop-read' if request.method=='GET' else 'shop-write',600 if request.method=='GET' else 90)
                return fn(request,*args,**kwargs)
            except DomainError as error: return JsonResponse({'error':str(error)},status=error.status)
            except ValidationError as error: return JsonResponse({'error':' '.join(error.messages)},status=400)
            except IntegrityError: return JsonResponse({'error':'This update conflicts with existing data. Refresh and try again.'},status=409)
            except (ValueError, TypeError): return JsonResponse({'error':'One or more fields have an invalid value.'},status=400)
        return wrapped
    return decorate

def user_data(user):
    if not user.is_authenticated: return None
    preferences=CustomerProfile.objects.filter(user=user).values_list('fit_preferences',flat=True).first() or {}
    return {'id':user.pk,'name':user.first_name,'email':user.email,'username':user.username,'emailVerified':AlertIdentity.verified_for(user),'staff':user.is_staff,'preferredFit':preferences.get('fit')}

@ensure_csrf_cookie
@api(['GET'])
def session(request):
    return JsonResponse({'csrfToken':get_token(request),'user':user_data(request.user),'orderingEnabled':settings.COMMERCE_ORDERING_ENABLED,'emailMode':settings.COMMERCE_EMAIL_MODE,'returnDays':settings.COMMERCE_RETURN_DAYS})

@api(['POST'])
def register(request):
    limit(request,'shop-register',8)
    data = body(request)
    contact = email(data.get('email'))
    name = text(data.get('name'),'name',120)
    password = text(data.get('password'),'password',128)
    User = get_user_model()
    user = User(username='customer_'+uuid.uuid4().hex,email=contact,first_name=name)
    validate_password(password,user)
    guest_id = request.session.get('shop_cart')
    with transaction.atomic():
        if CustomerProfile.objects.filter(email=contact).exists() or User.objects.filter(email__iexact=contact).exists(): raise DomainError('An account already exists for this email. Sign in or reset your password.',409)
        user.set_password(password)
        user.save()
        CustomerProfile.objects.create(user=user,email=contact)
    login(request,user,backend='django.contrib.auth.backends.ModelBackend')
    merge_guest_cart(request,guest_id)
    issue_token(user,'verify')
    return JsonResponse({'user':user_data(user),'csrfToken':get_token(request)},status=201)

@api(['POST'])
def sign_in(request):
    limit(request,'shop-login',10)
    data = body(request)
    contact = text(data.get('email'),'email or username',254)
    password = text(data.get('password'),'password',128)
    User=get_user_model()
    account = User.objects.filter(email__iexact=contact).order_by('pk').first() if '@' in contact else None
    user=authenticate(request,username=account.username if account else contact,password=password)
    if not user: raise DomainError('Email or password is incorrect.',401)
    guest_id=request.session.get('shop_cart')
    login(request,user)
    merge_guest_cart(request,guest_id)
    return JsonResponse({'user':user_data(user),'csrfToken':get_token(request)})

@api(['POST'],auth=True)
def sign_out(request):
    logout(request)
    return JsonResponse({'user':None,'csrfToken':get_token(request)})

@api(['POST'])
def account_link(request, purpose):
    if purpose not in ('verify','reset'): raise DomainError('Invalid account action.')
    data=body(request)
    if data.get('token'):
        with transaction.atomic():
            user=consume_token(data['token'],purpose)
            if purpose=='verify':
                identity,_=AlertIdentity.objects.get_or_create(user=user)
                identity.email_verified=True
                identity.verified_email=user.email.casefold()
                identity.save()
            else:
                password=text(data.get('password'),'password',128)
                validate_password(password,user)
                user.set_password(password)
                user.save(update_fields=['password'])
        return JsonResponse({'message':'Email confirmed.' if purpose=='verify' else 'Password changed. Please sign in again.'})
    limit(request,'shop-account-links',5)
    if purpose=='verify':
        if not request.user.is_authenticated: raise DomainError('Please sign in.',401)
        issue_token(request.user,purpose)
    else:
        contact=email(data.get('email'))
        user=get_user_model().objects.filter(email__iexact=contact,is_active=True).first()
        if user: issue_token(user,purpose)
    return JsonResponse({'message':'If the account is eligible, an email link has been sent.'})

@api(['GET','POST'],auth=True)
@transaction.atomic
def profile(request):
    p,_=CustomerProfile.objects.get_or_create(user=request.user,defaults={'email':request.user.email.casefold()})
    if request.method=='POST':
        data=body(request)
        request.user.first_name=text(data.get('name'),'name',120)
        request.user.save(update_fields=['first_name'])
        p.phone=text(data.get('phone',''),'phone',30,False)
        p.newsletter=data.get('newsletter') is True
        fit=data.get('fitPreferences',{})
        if not isinstance(fit,dict) or len(json.dumps(fit))>1000: raise DomainError('Fit preferences are too large.')
        # Account storage is explicitly opt-in and limited to a preference, not raw measurements.
        p.fit_preferences={'fit':fit['fit']} if fit.get('fit') in ('snug','regular','loose') else {}
        p.save()
    return JsonResponse({'user':user_data(request.user),'phone':p.phone,'newsletter':p.newsletter,'fitPreferences':p.fit_preferences})

@api(['GET','POST','DELETE'],auth=True)
def addresses(request):
    if request.method=='POST':
        data=body(request)
        values=address_data(data)
        identifier=data.get('id')
        if identifier:
            address=Address.objects.filter(pk=identifier,customer=request.user).first()
            if not address: raise DomainError('Address not found.',404)
            for key,value in values.items(): setattr(address,key,value)
            address.save()
        else:
            if Address.objects.filter(customer=request.user).count()>=10: raise DomainError('You can save up to ten addresses.')
            Address.objects.create(customer=request.user,**values)
    elif request.method=='DELETE': Address.objects.filter(pk=body(request).get('id'),customer=request.user).delete()
    return JsonResponse({'addresses':list(Address.objects.filter(customer=request.user).values('id','name','phone','line','city','postal_code','country'))})

def product_data(p):
    return {'id':p.catalog.external_id,'name':p.catalog.name,'price':str(p.catalog.current_price),'image':p.catalog.image_url,'url':p.catalog.product_url,'description':p.description,'colour':p.colour,'brandId':p.collection.brand_id,'category':p.collection.slug,'orderEnabled':p.order_enabled,'sizes':list(p.variants.filter(active=True).values_list('size',flat=True).distinct()),'variants':[{'id':v.pk,'size':v.size,'colour':v.colour,'stock':v.stock} for v in p.variants.all() if v.active],'sizeChart':p.size_chart,'pairings':list(p.pairings.filter(published=True).values_list('catalog__external_id',flat=True))}

@api(['GET'])
def catalog(request):
    products=Product.objects.filter(published=True,collection__brand__active=True).select_related('catalog','collection').prefetch_related('variants','pairings__catalog').order_by('position','pk')
    return JsonResponse({'products':[product_data(p) for p in products],'collections':list(Collection.objects.filter(brand__active=True).values('brand_id','slug','title','editorial'))})

@api(['GET','POST','DELETE'])
def cart(request):
    cart=get_cart(request)
    if request.method!='GET':
        data=body(request)
        with transaction.atomic():
            type(cart).objects.select_for_update().get(pk=cart.pk)
            if request.method=='DELETE': cart.lines.filter(pk=data.get('lineId')).delete()
            else:
                count=data.get('quantity')
                if type(count) is not int or not 1<=count<=99: raise DomainError('Quantity must be between 1 and 99.')
                variant=Variant.objects.select_related('product__collection__brand','product__catalog').filter(pk=data.get('variantId')).first()
                if not variant or not variant_available(variant): raise DomainError('This item is not available for DESYR checkout.',409)
                line,created=CartLine.objects.get_or_create(cart=cart,variant=variant,defaults={'quantity':count})
                quantity=count if data.get('replace') is True or created else line.quantity+count
                if quantity>99 or quantity>variant.stock: raise DomainError('Requested quantity exceeds available stock.',409)
                line.quantity=quantity
                line.save()
    return JsonResponse({'cart':quote_cart(cart)})

@api(['GET','POST','DELETE'],auth=True)
def wishlist(request):
    if request.method!='GET':
        data=body(request)
        product=Product.objects.filter(catalog__external_id=data.get('productId'),published=True).first()
        if not product: raise DomainError('Product not found.',404)
        if request.method=='POST': WishlistItem.objects.get_or_create(customer=request.user,product=product)
        else: WishlistItem.objects.filter(customer=request.user,product=product).delete()
    return JsonResponse({'products':[product_data(i.product) for i in WishlistItem.objects.filter(customer=request.user,product__published=True).select_related('product__catalog','product__collection').prefetch_related('product__variants','product__pairings__catalog')]})

def order_data(order):
    return {'id':str(order.pk),'requestId':str(order.request_id),'status':order.status,'paymentMethod':order.payment_method,'paymentStatus':order.payment_status,'email':order.email,'address':order.address,'subtotal':str(order.subtotal),'shipping':str(order.shipping),'total':str(order.total),'createdAt':order.created_at.isoformat(),'items':list(order.items.values('name','size','colour','quantity','unit_price','image','brand_id')),'shipments':list(order.shipments.values('brand_id','status','fee','note','tracking_url','tracking_number')),'return':{'status':order.returnrequest.status,'note':order.returnrequest.staff_note} if hasattr(order,'returnrequest') else None}

@api(['GET','POST'])
def orders(request):
    if request.method=='POST': return JsonResponse({'order':order_data(checkout(request,body(request)))},status=201)
    qs=Order.objects.filter(customer=request.user) if request.user.is_authenticated else Order.objects.filter(pk__in=request.session.get('shop_orders',[]),customer__isnull=True)
    return JsonResponse({'orders':[order_data(o) for o in qs.order_by('-created_at')[:100]]})

@api(['POST'])
def order_action(request, identifier):
    order=Order.objects.filter(pk=identifier).first()
    if not order or not ((request.user.is_authenticated and order.customer_id==request.user.pk) or (order.customer_id is None and str(order.pk) in request.session.get('shop_orders',[]))): raise DomainError('Order not found.',404)
    data=body(request)
    if data.get('action')=='cancel': order=transition_order(order.pk,'CANCELLED',request.user if request.user.is_authenticated else None)
    elif data.get('action')=='return':
        if not request.user.is_authenticated: raise DomainError('Sign in or contact support for a guest order return.',401)
        if order.status!='DELIVERED' or not order.delivered_at or order.delivered_at<timezone.now()-timedelta(days=settings.COMMERCE_RETURN_DAYS): raise DomainError('This order is outside the return request window.',409)
        ReturnRequest.objects.get_or_create(order=order,defaults={'reason':text(data.get('reason'),'return reason',2000)})
    else: raise DomainError('Invalid order action.')
    return JsonResponse({'order':order_data(order)})

@api(['GET','POST'],auth=True)
def support(request):
    if request.method=='POST':
        data=body(request)
        order=Order.objects.filter(pk=data.get('orderId'),customer=request.user).first() if data.get('orderId') else None
        if data.get('orderId') and not order: raise DomainError('Order not found.',404)
        SupportTicket.objects.create(customer=request.user,order=order,subject=text(data.get('subject'),'subject',160),message=text(data.get('message'),'message',4000))
    return JsonResponse({'tickets':list(SupportTicket.objects.filter(customer=request.user).order_by('-created_at').values('id','subject','message','reply','status','created_at'))})

@api(['GET'],auth=True)
def notifications(request):
    return JsonResponse({'messages':list(ShopMessage.objects.filter(customer=request.user).order_by('-created_at').values('id','title','body','created_at')[:100])})

@api(['GET'],auth=True)
def dashboard(request):
    if not request.user.is_staff or not request.user.has_perm('commerce.view_order'): raise DomainError('Administrator access is required.',403)
    total=Order.objects.exclude(status='CANCELLED').aggregate(value=Sum('total'))['value'] or Decimal('0')
    return JsonResponse({'orders':Order.objects.count(),'customers':CustomerProfile.objects.count(),'orderValue':str(total),'collected':str(Order.objects.filter(payment_status='COLLECTED').aggregate(value=Sum('total'))['value'] or 0),'lowStock':Variant.objects.filter(stock__lte=3,active=True).count(),'openTickets':SupportTicket.objects.filter(status='OPEN').count(),'statuses':list(Order.objects.values('status').annotate(count=Count('id'))),'popular':list(Order.objects.exclude(status='CANCELLED').values('items__name').annotate(quantity=Sum('items__quantity')).order_by('-quantity')[:5])})

def require_admin(request, *permissions):
    if not request.user.is_staff or not request.user.has_perms(permissions):
        raise DomainError('Administrator access is required.', 403)

@api(['GET'], auth=True)
def admin_data(request):
    require_admin(request, 'commerce.view_order', 'commerce.view_variant')
    search = request.GET.get('q', '').strip()[:160]
    orders = Order.objects.select_related('customer').prefetch_related('items', 'shipments', 'returnrequest', 'events').order_by('-created_at')
    stock = Variant.objects.select_related('product__catalog', 'product__collection__brand').order_by('product__collection__brand__name', 'product__catalog__name', 'size', 'pk')
    if search:
        orders = orders.filter(Q(email__icontains=search) | Q(customer__first_name__icontains=search) | Q(address__name__icontains=search) | Q(items__name__icontains=search) | Q(id__icontains=search)).distinct()
        stock = stock.filter(Q(product__catalog__name__icontains=search) | Q(size__icontains=search) | Q(colour__icontains=search))
    brand = request.GET.get('brand', '')
    if brand:
        orders = orders.filter(items__brand_id=brand).distinct()
        stock = stock.filter(product__collection__brand_id=brand)
    status = request.GET.get('status', '')
    if status:
        if status not in dict(Order._meta.get_field('status').choices): raise DomainError('Invalid order status.')
        orders = orders.filter(status=status)
    if request.GET.get('low') == '1': stock = stock.filter(stock__lte=3)
    def page(qs, key):
        count = qs.count()
        pages = max(1, (count + 24) // 25)
        number = min(pages, max(1, int(request.GET.get(key, 1))))
        return qs[(number-1)*25:number*25], {'page':number, 'pages':pages, 'count':count}
    order_rows, order_page = page(orders, 'ordersPage')
    stock_rows, stock_page = page(stock, 'stockPage')
    return JsonResponse({
        'demo': (settings.DEBUG or settings.HOSTED_DEMO) and settings.COMMERCE_EMAIL_MODE == 'console',
        'summary': {'orders':Order.objects.count(), 'pending':Order.objects.filter(status__in=['PLACED','CONFIRMED']).count(), 'orderValue':str(Order.objects.exclude(status='CANCELLED').aggregate(v=Sum('total'))['v'] or 0), 'stockUnits':Variant.objects.filter(active=True).aggregate(v=Sum('stock'))['v'] or 0, 'lowStock':Variant.objects.filter(active=True,stock__lte=3).count()},
        'permissions': {'stock':request.user.has_perm('commerce.change_variant'), 'orders':request.user.has_perm('commerce.change_order')},
        'ordersPage':order_page, 'stockPage':stock_page,
        'orders': [{**order_data(o), 'customerName':o.address.get('name','Guest'), 'demo':o.email.endswith('@demo.desyr.invalid'), 'events':[{'kind':e.kind,'detail':e.detail,'createdAt':e.created_at.isoformat()} for e in o.events.all()]} for o in order_rows],
        'inventory':[{'id':v.pk,'productId':v.product.catalog.external_id,'name':v.product.catalog.name,'brand':v.product.collection.brand.name,'brandId':v.product.collection.brand_id,'size':v.size,'colour':v.colour,'stock':v.stock,'active':v.active,'price':str(v.product.catalog.current_price)} for v in stock_rows],
    })

@api(['POST'], auth=True)
def admin_stock(request, identifier):
    require_admin(request, 'commerce.view_variant', 'commerce.change_variant')
    data = body(request)
    stock, expected = data.get('stock'), data.get('expectedStock')
    if type(stock) is not int or not 0 <= stock <= 100000 or type(expected) is not int:
        raise DomainError('Stock must be a whole number from 0 to 100000, with the previous stock value.')
    reason = text(data.get('reason') or 'Admin dashboard adjustment', 'reason', 200)
    with transaction.atomic():
        variant = Variant.objects.select_for_update().filter(pk=identifier).first()
        if not variant: raise DomainError('Stock item not found.',404)
        if variant.stock != expected: raise DomainError('Stock changed. Refresh before saving again.',409)
        StockMovement.objects.create(variant=variant,actor=request.user,change=stock-variant.stock,reason=reason)
        variant.stock = stock
        variant.save(update_fields=['stock'])
    return JsonResponse({'stock':stock})

@api(['POST'], auth=True)
def admin_order(request, identifier):
    require_admin(request, 'commerce.view_order', 'commerce.change_order')
    if not Order.objects.filter(pk=identifier).exists(): raise DomainError('Order not found.',404)
    with transaction.atomic():
        order = transition_order(identifier, body(request).get('status'), request.user)
    return JsonResponse({'order':order_data(order)})
