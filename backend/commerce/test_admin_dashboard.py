import io
import json
import uuid
import os
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.cache import cache
from django.core.management import call_command, CommandError
from django.test import TestCase, Client, override_settings
from price_alerts.models import CatalogProduct
from .models import Brand, Collection, Product, Variant, Cart, Order, OrderItem, StockMovement


class AdminDashboardTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = get_user_model().objects.create_user(username='staff',is_staff=True)
        self.admin.user_permissions.add(*Permission.objects.filter(content_type__app_label='commerce'))
        self.buyer = get_user_model().objects.create_user(username='customer')
        brand = Brand.objects.create(id='guzel',name='Guzel')
        category = Collection.objects.create(brand=brand,slug='test',title='Test collection')
        catalog = CatalogProduct.objects.create(external_id='admin-test-shirt',name='Admin test shirt',brand_id=brand.pk,reference_price=1000,current_price=1000,product_url='https://example.invalid/test')
        product = Product.objects.create(catalog=catalog,collection=category)
        self.variant = Variant.objects.create(product=product,size='M',stock=5)
        self.order = Order.objects.create(cart=Cart.objects.create(),customer=self.buyer,request_id=uuid.uuid4(),email='buyer@example.invalid',address={'name':'Sample buyer','line':'Example Road','city':'Dhaka','phone':'01700000000'},subtotal=1000,shipping=0,total=1000)
        self.client.force_login(self.admin)

    def post(self, path, data):
        return self.client.post('/api/shop/'+path,json.dumps(data),content_type='application/json')

    def test_private_records_require_staff_and_explicit_permissions(self):
        self.client.logout()
        self.assertEqual(self.client.get('/api/shop/admin-data/').status_code,401)
        self.client.force_login(self.buyer)
        self.assertEqual(self.client.get('/api/shop/admin-data/').status_code,403)
        self.assertEqual(self.post(f'admin-stock/{self.variant.pk}/',{'stock':9,'expectedStock':5}).status_code,403)
        self.buyer.is_staff=True;self.buyer.save()
        self.assertEqual(self.client.get('/api/shop/admin-data/').status_code,403)

    def test_order_customer_inventory_and_search_are_returned(self):
        data=self.client.get('/api/shop/admin-data/?q=Sample').json()
        self.assertEqual(data['orders'][0]['customerName'],'Sample buyer')
        inventory=self.client.get('/api/shop/admin-data/?q=shirt').json()['inventory']
        self.assertEqual(inventory[0]['stock'],5)
        self.assertEqual(inventory[0]['brand'],'Guzel')
        self.assertNotIn('password',str(data))

    def test_stock_changes_are_audited_and_stale_values_rejected(self):
        url=f'admin-stock/{self.variant.pk}/'
        self.assertEqual(self.post(url,{'stock':8,'expectedStock':5}).status_code,200)
        movement=StockMovement.objects.get(variant=self.variant)
        self.assertEqual(movement.change,3);self.assertEqual(movement.actor,self.admin)
        self.assertEqual(self.post(url,{'stock':99,'expectedStock':5}).status_code,409)
        self.variant.refresh_from_db();self.assertEqual(self.variant.stock,8)
        self.assertEqual(StockMovement.objects.count(),1)

    def test_read_only_staff_cannot_modify_stock_or_orders(self):
        reader=get_user_model().objects.create_user(username='reader',is_staff=True)
        reader.user_permissions.add(*Permission.objects.filter(content_type__app_label='commerce',codename__in=['view_variant','view_order']))
        self.client.force_login(reader)
        self.assertEqual(self.client.get('/api/shop/admin-data/').status_code,200)
        self.assertEqual(self.post(f'admin-stock/{self.variant.pk}/',{'stock':9,'expectedStock':5}).status_code,403)
        self.assertEqual(self.post(f'admin-orders/{self.order.pk}/',{'status':'CONFIRMED'}).status_code,403)

    def test_invalid_stock_and_order_transitions_leave_data_unchanged(self):
        for stock in [-1,1.5,True,100001]:
            self.assertEqual(self.post(f'admin-stock/{self.variant.pk}/',{'stock':stock,'expectedStock':5}).status_code,400)
        self.assertEqual(self.post(f'admin-orders/{self.order.pk}/',{'status':'DELIVERED'}).status_code,409)
        self.assertFalse(StockMovement.objects.exists())
        self.order.refresh_from_db();self.assertEqual(self.order.status,'PLACED')

    def test_cancel_releases_reserved_stock_once(self):
        self.variant.stock=4;self.variant.save()
        OrderItem.objects.create(order=self.order,variant=self.variant,brand_id='guzel',product_id_snapshot='admin-test-shirt',name='Test shirt',size='M',quantity=1,unit_price=1000)
        url=f'admin-orders/{self.order.pk}/'
        self.assertEqual(self.post(url,{'status':'CANCELLED'}).status_code,200)
        self.assertEqual(self.post(url,{'status':'CANCELLED'}).status_code,409)
        self.variant.refresh_from_db();self.assertEqual(self.variant.stock,5)
        self.assertEqual(self.order.events.filter(kind='CANCELLED').count(),1)

    def test_mutation_requires_csrf_in_real_browser(self):
        client=Client(enforce_csrf_checks=True);client.force_login(self.admin)
        result=client.post(f'/api/shop/admin-stock/{self.variant.pk}/',json.dumps({'stock':7,'expectedStock':5}),content_type='application/json')
        self.assertEqual(result.status_code,403)

    @override_settings(DEBUG=False,COMMERCE_EMAIL_MODE='console')
    def test_demo_credentials_cannot_be_seeded_in_production(self):
        with self.assertRaises(CommandError): call_command('seed_admin_demo',stdout=io.StringIO())
        self.assertFalse(get_user_model().objects.filter(username='admin').exists())

    @override_settings(DEBUG=True,COMMERCE_EMAIL_MODE='console')
    def test_demo_setup_is_idempotent_and_preserves_edits(self):
        call_command('seed_admin_demo',stdout=io.StringIO())
        admin=get_user_model().objects.get(username='admin')
        self.assertTrue(admin.check_password('admin'))
        self.assertTrue(admin.has_perm('commerce.change_variant'))
        count=Order.objects.count()
        self.variant.stock=7;self.variant.save()
        call_command('seed_admin_demo',stdout=io.StringIO())
        self.variant.refresh_from_db()
        self.assertEqual(self.variant.stock,7);self.assertEqual(Order.objects.count(),count)
        self.assertEqual(Order.objects.filter(email__endswith='@demo.desyr.invalid').count(),8)

    @override_settings(DEBUG=False,HOSTED_DEMO=True,COMMERCE_EMAIL_MODE='console')
    def test_hosted_demo_rejects_known_default_password(self):
        with patch.dict(os.environ,{'DEMO_ADMIN_PASSWORD':'admin'}):
            with self.assertRaises(CommandError): call_command('seed_admin_demo',stdout=io.StringIO())
        self.assertFalse(get_user_model().objects.filter(username='admin').exists())

    @override_settings(DEBUG=False,HOSTED_DEMO=True,COMMERCE_EMAIL_MODE='console')
    def test_hosted_demo_private_password_is_not_reset_by_redeploy(self):
        with patch.dict(os.environ,{'DEMO_ADMIN_PASSWORD':'Example-Hosted-Admin-Only!842'}):
            call_command('seed_admin_demo',stdout=io.StringIO())
            admin=get_user_model().objects.get(username='admin')
            self.assertTrue(admin.check_password('Example-Hosted-Admin-Only!842'))
            admin.set_password('Changed-Private-Demo-Password!582');admin.save()
            count=Order.objects.count()
            call_command('seed_admin_demo',stdout=io.StringIO())
            admin.refresh_from_db()
            self.assertTrue(admin.check_password('Changed-Private-Demo-Password!582'))
            self.assertEqual(Order.objects.count(),count)

    @override_settings(DEBUG=True,HOSTED_DEMO=False,COMMERCE_EMAIL_MODE='console')
    def test_hosted_import_replaces_known_local_admin_password(self):
        call_command('seed_admin_demo',stdout=io.StringIO())
        with override_settings(DEBUG=False,HOSTED_DEMO=True), patch.dict(os.environ,{'DEMO_ADMIN_PASSWORD':'Private-Hosted-Demo-Key!59284'}):
            call_command('seed_admin_demo',stdout=io.StringIO())
        admin=get_user_model().objects.get(username='admin')
        self.assertFalse(admin.check_password('admin'))
        self.assertTrue(admin.check_password('Private-Hosted-Demo-Key!59284'))
