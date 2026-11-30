"""Explicit, idempotent local demo setup. Never run automatically on login."""
import uuid
import os
from datetime import timedelta
from decimal import Decimal
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from commerce.models import Cart, CustomerProfile, Order, OrderItem, OrderEvent, Shipment, StockMovement, Variant


class Command(BaseCommand):
    help = 'Create the local admin/admin demo account, sample orders and audited demo stock.'

    @transaction.atomic
    def handle(self, *args, **options):
        if not (settings.DEBUG or settings.HOSTED_DEMO) or settings.COMMERCE_EMAIL_MODE != 'console':
            raise CommandError('Demo admin setup requires DEBUG and console email mode.')
        password = os.environ.get('DEMO_ADMIN_PASSWORD', '') if settings.HOSTED_DEMO else 'admin'
        if settings.HOSTED_DEMO and (len(password) < 12 or password.lower() == 'admin'):
            raise CommandError('Set a private DEMO_ADMIN_PASSWORD of at least 12 characters in the hosting environment.')
        call_command('seed_shop', demo_stock=12, verbosity=0)
        User = get_user_model()
        admin, created = User.objects.get_or_create(username='admin', defaults={'email':'admin@demo.desyr.invalid','first_name':'Demo admin'})
        if not created and admin.email != 'admin@demo.desyr.invalid':
            raise CommandError('An unrelated admin username already exists; no account was changed.')
        admin.is_staff = True
        admin.is_active = True
        if created or not settings.HOSTED_DEMO or admin.check_password('admin'):
            if settings.HOSTED_DEMO:
                try: validate_password(password, admin)
                except ValidationError as error: raise CommandError(' '.join(error.messages))
            admin.set_password(password)
        admin.save()
        group, _ = Group.objects.get_or_create(name='DESYR local demo administrators')
        group.permissions.set(Permission.objects.filter(content_type__app_label__in=['commerce','price_alerts']))
        admin.groups.add(group)
        # Existing live supplier inventory is excluded. Re-running never resets edited stock.
        rows = list(Variant.objects.filter(product__catalog__is_live=False,active=True).select_related('product__catalog','product__collection__brand').order_by('product_id','pk'))
        for index, variant in enumerate(rows):
            reason = 'Demo inventory seed v1'
            if not StockMovement.objects.filter(variant=variant,reason=reason).exists():
                count = [24,18,2,0,15,30][index % 6]
                StockMovement.objects.create(variant=variant,actor=admin,change=count-variant.stock,reason=reason)
                variant.stock = count
                variant.save(update_fields=['stock'])
        statuses = ['PLACED','CONFIRMED','SHIPPED','DELIVERED','CANCELLED','PLACED','CONFIRMED','DELIVERED']
        names = ['Demo Ayesha Rahman','Demo Tanvir Hasan','Demo Nusrat Islam','Demo Rafi Ahmed']
        created_orders = 0
        for index, status in enumerate(statuses):
            key = uuid.uuid5(uuid.NAMESPACE_URL, f'desyr-local-demo-order-v1-{index}')
            if Order.objects.filter(request_id=key).exists(): continue
            variant = next((v for v in rows[index:] + rows[:index] if v.stock >= 2), None)
            if not variant: raise CommandError('Not enough demo inventory to create sample orders.')
            customer, fresh = User.objects.get_or_create(username=f'desyr_demo_customer_{index % 4}',defaults={'email':f'customer{index % 4}@demo.desyr.invalid','first_name':names[index % 4]})
            if fresh:
                customer.set_unusable_password()
                customer.save(update_fields=['password'])
            CustomerProfile.objects.get_or_create(user=customer,defaults={'email':customer.email,'phone':'01700000000'})
            cart = Cart.objects.create()
            price = variant.product.catalog.current_price
            quantity = 1 + index % 2
            date = timezone.now() - timedelta(days=index,hours=index)
            address = {'name':names[index % 4],'phone':'01700000000','line':f'{index+1} Demo Road','city':['Dhaka','Chattogram','Sylhet','Rajshahi'][index % 4],'postal_code':'1200','country':'BD'}
            order = Order.objects.create(cart=cart,customer=customer,request_id=key,email=customer.email,address=address,subtotal=price*quantity,shipping=Decimal('60'),total=price*quantity+60,status=status,payment_status='COLLECTED' if status=='DELIVERED' else 'UNPAID',created_at=date,delivered_at=date+timedelta(hours=12) if status=='DELIVERED' else None)
            OrderItem.objects.create(order=order,variant=variant,brand_id=variant.product.collection.brand_id,product_id_snapshot=variant.product.catalog.external_id,name=variant.product.catalog.name,size=variant.size,colour=variant.colour,image=variant.product.catalog.image_url,quantity=quantity,unit_price=price)
            Shipment.objects.create(order=order,brand=variant.product.collection.brand,fee=60,note='Demonstration parcel; no real delivery.',status={'SHIPPED':'SHIPPED','DELIVERED':'DELIVERED','CANCELLED':'CANCELLED'}.get(status,'PREPARING'))
            OrderEvent.objects.create(order=order,actor=admin,kind='DEMO_SEED',detail='Synthetic sample order. No delivery, payment or email was performed.')
            if status != 'CANCELLED':
                variant.stock -= quantity
                variant.save(update_fields=['stock'])
                StockMovement.objects.create(variant=variant,actor=admin,change=-quantity,reason='Demo order '+str(order.pk))
            created_orders += 1
        self.stdout.write(self.style.SUCCESS(f'Local demo admin ready. Created {created_orders} sample orders; existing orders and stock edits preserved.'))
