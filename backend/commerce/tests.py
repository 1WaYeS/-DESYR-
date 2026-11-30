import json
import re
import uuid
from decimal import Decimal
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, Client, override_settings
from django.utils import timezone
from price_alerts.models import AlertIdentity, CatalogProduct
from .models import Brand, Collection, CustomerProfile, Product, Variant, Order, CartLine, ReturnRequest
from .services import transition_order, transition_shipment, record_cod_collection

@override_settings(COMMERCE_ORDERING_ENABLED=True,COMMERCE_EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ShopTests(TestCase):
    def setUp(self):
        cache.clear()
        self.customer=get_user_model().objects.create_user(username='buyer',email='buyer@example.invalid',password='LongRandomPass!234')
        CustomerProfile.objects.create(user=self.customer,email=self.customer.email)
        self.other=get_user_model().objects.create_user(username='other',email='other@example.invalid',password='LongRandomPass!234')
        brand=Brand.objects.create(id='guzel',name='Guzel',shipping_fee='80')
        collection=Collection.objects.create(brand=brand,slug='nawabpur',title='Nawabpur 26')
        catalog=CatalogProduct.objects.create(external_id='test-shirt',name='Test shirt',brand_id=brand.pk,reference_price=1000,current_price=900,product_url='https://example.invalid/shirt')
        self.product=Product.objects.create(catalog=catalog,collection=collection,order_enabled=True)
        self.variant=Variant.objects.create(product=self.product,size='M',colour='Black',stock=5)
        self.client.force_login(self.customer)
        self.address={'name':'Test buyer','phone':'01700000000','line':'Test street 12','city':'Dhaka','postal_code':'1200','country':'BD'}
    def post(self,path,data,client=None): return (client or self.client).post('/api/shop/'+path,json.dumps(data),content_type='application/json')
    def add(self,count=1): return self.post('cart/',{'variantId':self.variant.pk,'quantity':count})
    def place(self,key=None,total='980',client=None):
        quote=(client or self.client).get('/api/shop/cart/').json()['cart']
        return self.post('orders/',{'requestId':str(key or uuid.uuid4()),'email':'guest@example.invalid','address':self.address,'expectedTotal':total,'expectedVersion':quote['version']},client)
    def test_catalog_contains_variants_and_server_price(self):
        p=self.client.get('/api/shop/catalog/').json()['products'][0]
        self.assertEqual(p['price'],'900.00');self.assertEqual(p['variants'][0]['stock'],5)
    def test_hidden_product_not_listed_or_purchasable(self):
        self.product.published=False;self.product.save()
        self.assertEqual(self.client.get('/api/shop/catalog/').json()['products'],[])
        self.assertEqual(self.add().status_code,409)
    def test_cart_survives_new_session_for_same_account(self):
        self.add(2);another=Client();another.force_login(self.customer)
        self.assertEqual(another.get('/api/shop/cart/').json()['cart']['lines'][0]['quantity'],2)
    def test_invalid_quantity_and_stock(self):
        for count in [0,-1,True,100,6,'2']:
            self.assertIn(self.add(count).status_code,[400,409])
        self.assertEqual(CartLine.objects.count(),0)
    def test_checkout_prices_come_from_server(self):
        self.add();self.assertEqual(self.place(total='1').status_code,409)
        self.assertEqual(Order.objects.count(),0)
        self.variant.refresh_from_db();self.assertEqual(self.variant.stock,5)
    def test_checkout_snapshot_stock_and_idempotency(self):
        self.add(2);key=uuid.uuid4();first=self.place(key,total='1880');second=self.place(key,total='1880')
        self.assertEqual(first.status_code,201,first.content);self.assertEqual(first.json()['order']['id'],second.json()['order']['id'])
        self.variant.refresh_from_db();self.assertEqual(self.variant.stock,3)
        self.assertEqual(Order.objects.count(),1);self.assertEqual(CartLine.objects.count(),0)
        self.assertEqual(Order.objects.first().items.first().unit_price,Decimal('900'))
        self.assertEqual(Order.objects.first().payment_status,'UNPAID')
    def test_sellout_rolls_back_order(self):
        self.add(3);self.variant.stock=1;self.variant.save()
        result=self.place(total='2780');self.assertEqual(result.status_code,409)
        self.assertFalse(Order.objects.exists());self.assertEqual(CartLine.objects.count(),1)
    def test_disabled_checkout(self):
        self.add()
        with override_settings(COMMERCE_ORDERING_ENABLED=False): self.assertEqual(self.place().status_code,409)
    def test_guest_checkout_and_session_privacy(self):
        guest=Client();self.post('cart/',{'variantId':self.variant.pk,'quantity':1},guest)
        result=self.place(client=guest);self.assertEqual(result.status_code,201,result.content)
        self.assertEqual(len(guest.get('/api/shop/orders/').json()['orders']),1)
        self.assertEqual(Client().get('/api/shop/orders/').json()['orders'],[])
        self.assertEqual(self.client.get('/api/shop/orders/').json()['orders'],[])
    def test_guest_cart_merges_on_login(self):
        guest=Client();self.post('cart/',{'variantId':self.variant.pk,'quantity':1},guest)
        self.add(2)
        result=self.post('auth/login/',{'email':self.customer.email,'password':'LongRandomPass!234'},guest)
        self.assertEqual(result.status_code,200,result.content)
        self.assertEqual(guest.get('/api/shop/cart/').json()['cart']['lines'][0]['quantity'],3)
    def test_other_customer_cannot_cancel_order(self):
        self.add();identifier=self.place().json()['order']['id'];self.client.force_login(self.other)
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'cancel'}).status_code,404)
    def test_cancel_restores_stock_once(self):
        self.add(2);identifier=self.place(total='1880').json()['order']['id']
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'cancel'}).status_code,200)
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'cancel'}).status_code,409)
        self.variant.refresh_from_db();self.assertEqual(self.variant.stock,5)
    def test_shipped_order_cannot_be_cancelled(self):
        self.add();identifier=self.place().json()['order']['id'];transition_order(identifier,'CONFIRMED');transition_order(identifier,'SHIPPED')
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'cancel'}).status_code,409)
    def test_returns_only_after_delivery(self):
        self.add();identifier=self.place().json()['order']['id']
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'return','reason':'Wrong fit'}).status_code,409)
        for status in ['CONFIRMED','SHIPPED','DELIVERED']: transition_order(identifier,status)
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'return','reason':'Wrong fit'}).status_code,200)
        self.assertEqual(ReturnRequest.objects.count(),1)
    def test_cross_brand_shipping_charged_once_per_brand(self):
        second=Variant.objects.create(product=self.product,size='L',stock=4)
        self.add();self.post('cart/',{'variantId':second.pk,'quantity':1})
        self.assertEqual(self.client.get('/api/shop/cart/').json()['cart']['shipping'],'80.00')
        otherbrand=Brand.objects.create(id='gorur-ghash',name='Gorur Ghash',shipping_fee=60)
        collection=Collection.objects.create(brand=otherbrand,slug='shirts',title='Shirts')
        cp=CatalogProduct.objects.create(external_id='other-shirt',name='Other',brand_id=otherbrand.pk,reference_price=100,current_price=100,product_url='https://example.invalid/other')
        other=Product.objects.create(catalog=cp,collection=collection,order_enabled=True)
        variant=Variant.objects.create(product=other,size='M',stock=2)
        self.post('cart/',{'variantId':variant.pk,'quantity':1})
        self.assertEqual(self.client.get('/api/shop/cart/').json()['cart']['shipping'],'140.00')
    def test_addresses_and_wishlist_are_private(self):
        self.post('addresses/',self.address);self.post('wishlist/',{'productId':'test-shirt'})
        self.client.force_login(self.other)
        self.assertEqual(self.client.get('/api/shop/addresses/').json()['addresses'],[])
        self.assertEqual(self.client.get('/api/shop/wishlist/').json()['products'],[])
    def test_customer_cannot_access_admin_dashboard(self): self.assertEqual(self.client.get('/api/shop/dashboard/').status_code,403)
    def test_registration_does_not_allow_staff_flags(self):
        self.client.logout()
        result=self.post('auth/register/',{'name':'New customer','email':'new@example.invalid','password':'UniqueCustomerPass!792','is_staff':True})
        self.assertEqual(result.status_code,201,result.content)
        self.assertFalse(get_user_model().objects.get(email='new@example.invalid').is_staff)
    def test_email_confirmation_token_is_single_use(self):
        self.post('auth/verify/',{})
        token=re.search(r'token=([^\s]+)',mail.outbox[-1].body).group(1)
        self.assertEqual(self.post('auth/verify/',{'token':token}).status_code,200)
        self.assertTrue(AlertIdentity.verified_for(self.customer))
        self.assertEqual(self.post('auth/verify/',{'token':token}).status_code,400)
    def test_password_reset_token_changes_password_once(self):
        self.post('auth/reset/',{'email':self.customer.email})
        token=re.search(r'token=([^\s]+)',mail.outbox[-1].body).group(1)
        self.assertEqual(self.post('auth/reset/',{'token':token,'password':'ReplacementStrong!456'}).status_code,200)
        self.customer.refresh_from_db();self.assertTrue(self.customer.check_password('ReplacementStrong!456'))
        self.assertEqual(self.post('auth/reset/',{'token':token,'password':'ReplacementStrong!456'}).status_code,400)
    def test_csrf_is_required_for_anonymous_registration(self):
        client=Client(enforce_csrf_checks=True)
        self.assertEqual(self.post('auth/register/',{'name':'Test','email':'test@example.invalid','password':'SomePassword!345'},client).status_code,403)
    def test_support_rejects_another_customers_order(self):
        self.add();identifier=self.place().json()['order']['id'];self.client.force_login(self.other)
        self.assertEqual(self.post('support/',{'subject':'Help','message':'Question','orderId':identifier}).status_code,404)
    def test_malformed_inputs_return_json_errors(self):
        self.assertEqual(self.post('cart/',{'variantId':'not-a-number','quantity':1}).status_code,400)
        self.assertEqual(self.client.post('/api/shop/cart/','[]',content_type='application/json').status_code,400)
    def test_staff_requires_explicit_dashboard_permission(self):
        self.customer.is_staff=True;self.customer.save()
        self.assertEqual(self.client.get('/api/shop/dashboard/').status_code,403)
        from django.contrib.auth.models import Permission
        self.customer.user_permissions.add(Permission.objects.get(codename='view_order'))
        self.assertEqual(self.client.get('/api/shop/dashboard/').status_code,200)
    def test_profile_rejects_privilege_changes_and_saves_opt_in_fit(self):
        result=self.post('profile/',{'name':'Buyer','phone':'01700000000','newsletter':True,'fitPreferences':{'fit':'loose','chest':90},'is_staff':True})
        self.assertEqual(result.status_code,200)
        self.customer.refresh_from_db();self.assertFalse(self.customer.is_staff)
        self.assertEqual(CustomerProfile.objects.get(user=self.customer).fit_preferences,{'fit':'loose'})
    def test_order_snapshot_survives_catalog_price_change(self):
        self.add();result=self.place();order=Order.objects.get(pk=result.json()['order']['id'])
        catalog=self.product.catalog;catalog.current_price=500;catalog.save()
        self.assertEqual(order.items.first().unit_price,900);self.assertEqual(order.total,980)
    def test_collection_metadata_is_available_to_magazine(self):
        collection=self.product.collection;collection.title='New editorial title';collection.editorial='Updated story';collection.save()
        data=self.client.get('/api/shop/catalog/').json()['collections'][0]
        self.assertEqual(data['title'],'New editorial title');self.assertEqual(data['editorial'],'Updated story')
    def test_expired_return_window_is_rejected(self):
        from datetime import timedelta
        self.add();identifier=self.place().json()['order']['id']
        for status in ['CONFIRMED','SHIPPED','DELIVERED']:transition_order(identifier,status)
        Order.objects.filter(pk=identifier).update(delivered_at=timezone.now()-timedelta(days=30))
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'return','reason':'Late return'}).status_code,409)
    def test_parcel_updates_require_confirmation_and_update_order(self):
        from price_alerts.services import DomainError
        self.add();identifier=self.place().json()['order']['id'];order=Order.objects.get(pk=identifier)
        parcel=order.shipments.get()
        with self.assertRaises(DomainError):transition_shipment(parcel.pk,'SHIPPED')
        transition_order(order.pk,'CONFIRMED');transition_shipment(parcel.pk,'SHIPPED')
        order.refresh_from_db();self.assertEqual(order.status,'SHIPPED')
        self.assertEqual(self.post('orders/'+identifier+'/',{'action':'cancel'}).status_code,409)
        transition_shipment(parcel.pk,'DELIVERED');order.refresh_from_db();self.assertEqual(order.status,'DELIVERED')
    def test_cod_collection_is_explicit_audited_and_once_only(self):
        from price_alerts.services import DomainError
        self.add();identifier=self.place().json()['order']['id'];order=Order.objects.get(pk=identifier)
        with self.assertRaises(DomainError):record_cod_collection(identifier,self.customer)
        for status in ['CONFIRMED','SHIPPED','DELIVERED']:transition_order(identifier,status)
        order.refresh_from_db();self.assertEqual(order.payment_status,'UNPAID')
        record_cod_collection(identifier,self.customer)
        order.refresh_from_db();self.assertEqual(order.payment_status,'COLLECTED')
        self.assertEqual(order.events.filter(kind='COD_COLLECTED').count(),1)
        with self.assertRaises(DomainError):record_cod_collection(identifier,self.customer)
    def test_existing_price_alert_login_accepts_customer_email(self):
        self.client.logout()
        response=self.client.post('/api/price-alerts/login/',json.dumps({'username':self.customer.email,'password':'LongRandomPass!234'}),content_type='application/json')
        self.assertEqual(response.status_code,200)
    def test_admin_edit_screens_and_stock_adjustment(self):
        from .models import StockMovement
        self.add();identifier=self.place().json()['order']['id'];order=Order.objects.get(pk=identifier)
        staff=get_user_model().objects.create_superuser(username='staff',email='staff@example.invalid',password='AdminUnique!566')
        self.client.force_login(staff)
        for model,pk in [('product',self.product.pk),('variant',self.variant.pk),('order',order.pk),('shipment',order.shipments.first().pk)]:
            response=self.client.get(f'/admin/commerce/{model}/{pk}/change/')
            self.assertEqual(response.status_code,200,response.content[:300])
        response=self.client.post(f'/admin/commerce/variant/{self.variant.pk}/change/',{'product':self.product.pk,'size':'M','colour':'Black','stock':7,'active':'on','_save':'Save'})
        self.assertEqual(response.status_code,302)
        self.variant.refresh_from_db();self.assertEqual(self.variant.stock,7)
        self.assertTrue(StockMovement.objects.filter(variant=self.variant,actor=staff,change=3).exists())
    def test_saved_order_exposes_retry_id_and_receipt_snapshots(self):
        self.add();key=uuid.uuid4();response=self.place(key)
        data=response.json()['order']
        self.assertEqual(data['requestId'],str(key))
        self.assertEqual(data['items'][0]['brand_id'],'guzel')
        self.assertEqual(Decimal(data['subtotal']),Decimal('900'))
        self.assertEqual(data['paymentStatus'],'UNPAID')
        self.product.catalog.name='A renamed live product';self.product.catalog.current_price=500;self.product.catalog.save()
        history=self.client.get('/api/shop/orders/').json()['orders'][0]
        self.assertEqual(history['items'][0]['name'],'Test shirt')
        self.assertEqual(Decimal(history['items'][0]['unit_price']),Decimal('900'))
    def test_cart_change_at_same_total_requires_new_review(self):
        self.add();quote=self.client.get('/api/shop/cart/').json()['cart']
        alternative=Variant.objects.create(product=self.product,size='L',colour='Black',stock=5)
        line=CartLine.objects.get();line.variant=alternative;line.save()
        response=self.post('orders/',{'requestId':str(uuid.uuid4()),'address':self.address,'expectedTotal':quote['total'],'expectedVersion':quote['version']})
        self.assertEqual(response.status_code,409)
        self.assertFalse(Order.objects.exists())
        self.variant.refresh_from_db();self.assertEqual(self.variant.stock,5)
