import uuid
from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone
from price_alerts.models import CatalogProduct

class Brand(models.Model):
    id = models.SlugField(primary_key=True, max_length=50)
    name = models.CharField(max_length=120)
    story = models.TextField(blank=True)
    shipping_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    delivery_note = models.CharField(max_length=300, blank=True)
    active = models.BooleanField(default=True)
    class Meta:
        constraints = [models.CheckConstraint(condition=Q(shipping_fee__gte=0), name='shop_positive_shipping')]
    def __str__(self): return self.name

class Collection(models.Model):
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT)
    slug = models.SlugField(max_length=80)
    title = models.CharField(max_length=160)
    editorial = models.TextField(blank=True)
    class Meta:
        constraints = [models.UniqueConstraint(fields=['brand','slug'], name='shop_unique_collection')]
    def __str__(self): return f'{self.brand} / {self.title}'

class Product(models.Model):
    catalog = models.OneToOneField(CatalogProduct, on_delete=models.PROTECT)
    collection = models.ForeignKey(Collection, on_delete=models.PROTECT)
    description = models.TextField(blank=True)
    colour = models.CharField(max_length=100, blank=True)
    published = models.BooleanField(default=True)
    order_enabled = models.BooleanField(default=False, help_text='Enable only after supplier, price and stock are confirmed.')
    position = models.PositiveIntegerField(default=0)
    size_chart = models.JSONField(default=dict, blank=True, help_text='Optional product-specific full chest chart: {"sourceUrl":"https://…","checkedOn":"YYYY-MM-DD","sizes":[{"label":"M","chestCm":104}]}')
    pairings = models.ManyToManyField('self', symmetrical=False, blank=True)
    def __str__(self): return self.catalog.name

class Variant(models.Model):
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name='variants')
    size = models.CharField(max_length=40)
    colour = models.CharField(max_length=100, blank=True)
    stock = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=True)
    class Meta:
        constraints = [models.UniqueConstraint(fields=['product','size','colour'], name='shop_unique_variant')]
    def __str__(self): return f'{self.product} / {self.size} / {self.colour}'

class CustomerProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    email = models.EmailField(unique=True)
    phone = models.CharField(max_length=30, blank=True)
    newsletter = models.BooleanField(default=False)
    fit_preferences = models.JSONField(default=dict, blank=True)
    def __str__(self): return self.email

class Address(models.Model):
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=30)
    line = models.CharField(max_length=300)
    city = models.CharField(max_length=100)
    postal_code = models.CharField(max_length=20, blank=True)
    country = models.CharField(max_length=2, default='BD')

class Cart(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.OneToOneField(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE)
    updated_at = models.DateTimeField(auto_now=True)

class CartLine(models.Model):
    cart = models.ForeignKey(Cart, on_delete=models.CASCADE, related_name='lines')
    variant = models.ForeignKey(Variant, on_delete=models.PROTECT)
    quantity = models.PositiveSmallIntegerField(default=1)
    class Meta:
        constraints = [models.UniqueConstraint(fields=['cart','variant'], name='shop_unique_cart_line'), models.CheckConstraint(condition=Q(quantity__gte=1,quantity__lte=99), name='shop_valid_cart_quantity')]

class WishlistItem(models.Model):
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.CASCADE)
    class Meta:
        constraints = [models.UniqueConstraint(fields=['customer','product'], name='shop_unique_wishlist')]

class Order(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    cart = models.ForeignKey(Cart, on_delete=models.PROTECT)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    request_id = models.UUIDField(unique=True)
    email = models.EmailField()
    address = models.JSONField()
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    shipping = models.DecimalField(max_digits=12, decimal_places=2)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=16, default='PLACED', choices=[(s,s) for s in ['PLACED','CONFIRMED','SHIPPED','DELIVERED','CANCELLED']])
    payment_method = models.CharField(max_length=10, default='COD', editable=False)
    payment_status = models.CharField(max_length=12, default='UNPAID', choices=[('UNPAID','UNPAID'),('COLLECTED','COLLECTED'),('REFUNDED','REFUNDED')])
    created_at = models.DateTimeField(default=timezone.now)
    delivered_at = models.DateTimeField(null=True, blank=True)
    def __str__(self): return str(self.id)

class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='items')
    variant = models.ForeignKey(Variant, on_delete=models.PROTECT)
    brand_id = models.CharField(max_length=50)
    product_id_snapshot = models.CharField(max_length=80)
    name = models.CharField(max_length=240)
    size = models.CharField(max_length=40)
    colour = models.CharField(max_length=100, blank=True)
    image = models.CharField(max_length=600, blank=True)
    quantity = models.PositiveSmallIntegerField()
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)

class Shipment(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='shipments')
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT)
    fee = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.CharField(max_length=300, blank=True)
    tracking_url = models.URLField(max_length=600, blank=True)
    tracking_number = models.CharField(max_length=120, blank=True)
    status = models.CharField(max_length=16, default='PREPARING', choices=[(s,s) for s in ['PREPARING','SHIPPED','DELIVERED','CANCELLED']])
    class Meta:
        constraints = [models.UniqueConstraint(fields=['order','brand'], name='shop_unique_shipment')]

class SupportTicket(models.Model):
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    order = models.ForeignKey(Order, null=True, blank=True, on_delete=models.PROTECT)
    subject = models.CharField(max_length=160)
    message = models.TextField(max_length=4000)
    reply = models.TextField(blank=True, max_length=4000)
    status = models.CharField(max_length=16, default='OPEN', choices=[('OPEN','OPEN'),('RESOLVED','RESOLVED')])
    created_at = models.DateTimeField(default=timezone.now)

class ReturnRequest(models.Model):
    order = models.OneToOneField(Order, on_delete=models.PROTECT)
    reason = models.TextField(max_length=2000)
    status = models.CharField(max_length=16, default='REQUESTED', choices=[(s,s) for s in ['REQUESTED','APPROVED','REJECTED','RECEIVED','RESOLVED']])
    staff_note = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)

class AccountToken(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    digest = models.CharField(max_length=64, unique=True)
    purpose = models.CharField(max_length=10)
    email = models.EmailField()
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

class ShopMessage(models.Model):
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    title = models.CharField(max_length=200)
    body = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)

class StockMovement(models.Model):
    variant = models.ForeignKey(Variant, on_delete=models.PROTECT)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    change = models.IntegerField()
    reason = models.CharField(max_length=200)
    created_at = models.DateTimeField(default=timezone.now)

class OrderEvent(models.Model):
    order = models.ForeignKey(Order,on_delete=models.PROTECT,related_name='events')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL,null=True,blank=True,on_delete=models.SET_NULL)
    kind = models.CharField(max_length=40)
    detail = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)
