from django.contrib import admin, messages
from django import forms
from django.core.exceptions import ValidationError
from django.db import transaction
from . import models
from .services import transition_order, transition_shipment, record_cod_collection
from price_alerts.services import DomainError

admin.site.site_header = 'DESYR — Studio administration'
admin.site.site_title = 'DESYR admin'
admin.site.index_title = 'Products, customers and orders'

@admin.register(models.Brand)
class BrandAdmin(admin.ModelAdmin):
    list_display = ['name','shipping_fee','active']

@admin.register(models.Collection)
class CollectionAdmin(admin.ModelAdmin):
    list_display = ['title','brand']
    list_filter = ['brand']

class ProductForm(forms.ModelForm):
    def clean(self):
        data=super().clean()
        if data.get('catalog') and data.get('collection') and data['catalog'].brand_id != data['collection'].brand_id:
            raise ValidationError('Product and collection must belong to the same brand.')
        if data.get('collection') and data.get('pairings'):
            other={'gorur-ghash':'wrongs-and-rebels','wrongs-and-rebels':'gorur-ghash'}.get(data['collection'].brand_id)
            if not other or any(p.collection.brand_id!=other for p in data['pairings']):
                raise ValidationError('Complete the Look pairings must use the other supported brand (Gorur Ghash / Wrongs & Rebels).')
        return data
    def clean_size_chart(self):
        data=self.cleaned_data.get('size_chart') or {}
        if not isinstance(data,dict): raise ValidationError('Use an object for the size chart.')
        if data:
            from datetime import date
            try: date.fromisoformat(data.get('checkedOn',''))
            except (ValueError,TypeError): raise ValidationError('Add a checkedOn date in YYYY-MM-DD format.')
            from django.core.validators import URLValidator
            URLValidator(schemes=['https'])(data.get('sourceUrl',''))
            rows=data.get('sizes')
            if not isinstance(rows,list) or not rows or len(rows)>30: raise ValidationError('Supply 1–30 chart rows.')
            for row in rows:
                if not isinstance(row,dict) or not isinstance(row.get('label'),str) or not isinstance(row.get('chestCm'),(int,float)) or not 30<=row['chestCm']<=250: raise ValidationError('Each row needs a size label and full chest in cm.')
        return data

@admin.register(models.Product)
class ProductAdmin(admin.ModelAdmin):
    form = ProductForm
    list_display = ['__str__','collection','published','order_enabled','position']
    list_filter = ['collection__brand','published','order_enabled']
    search_fields = ['catalog__name','catalog__external_id']
    autocomplete_fields = ['catalog']
    filter_horizontal = ['pairings']

@admin.register(models.Variant)
class VariantAdmin(admin.ModelAdmin):
    list_display = ['product','size','colour','stock','active']
    list_filter = ['product__collection__brand','active']
    search_fields = ['product__catalog__name','size']
    def get_object(self,request,object_id,from_field=None):
        if request.method=='POST':
            return self.get_queryset(request).select_for_update().filter(**{from_field or 'pk':object_id}).first()
        return super().get_object(request,object_id,from_field)
    def save_model(self,request,obj,form,change):
        old=models.Variant.objects.select_for_update().get(pk=obj.pk).stock if change else 0
        super().save_model(request,obj,form,change)
        if obj.stock!=old: models.StockMovement.objects.create(variant=obj,actor=request.user,change=obj.stock-old,reason='Stock adjusted in admin')

class ReadOnlyInline(admin.TabularInline):
    extra=0
    can_delete=False
    def has_add_permission(self,request,obj=None): return False
    def has_change_permission(self,request,obj=None): return False

class ItemInline(ReadOnlyInline):
    model=models.OrderItem
    fields=['name','brand_id','size','colour','quantity','unit_price']
    readonly_fields=fields

class ShipmentInline(ReadOnlyInline):
    model=models.Shipment
    fields=['brand','fee','note','status','tracking_number','tracking_url']
    readonly_fields=fields

class EventInline(ReadOnlyInline):
    model=models.OrderEvent
    fields=['kind','detail','actor','created_at']
    readonly_fields=fields

@admin.register(models.Order)
class OrderAdmin(admin.ModelAdmin):
    list_display=['id','customer','email','total','status','payment_status','created_at']
    list_filter=['status','payment_status','created_at']
    search_fields=['email','id']
    inlines=[ItemInline,ShipmentInline,EventInline]
    readonly_fields=[f.name for f in models.Order._meta.fields]
    actions=['confirm_orders','ship_orders','deliver_orders','cancel_orders','record_cod_collection']
    def has_add_permission(self,request): return False
    def has_delete_permission(self,request,obj=None): return False
    def transition(self,request,queryset,target):
        for order in queryset:
            try: transition_order(order.pk,target,request.user)
            except DomainError as e: self.message_user(request,str(e),level=messages.WARNING)
    @admin.action(description='Confirm selected orders')
    def confirm_orders(self,request,queryset): self.transition(request,queryset,'CONFIRMED')
    @admin.action(description='Mark selected orders shipped')
    def ship_orders(self,request,queryset): self.transition(request,queryset,'SHIPPED')
    @admin.action(description='Mark selected orders delivered')
    def deliver_orders(self,request,queryset): self.transition(request,queryset,'DELIVERED')
    @admin.action(description='Cancel eligible orders and restore stock')
    def cancel_orders(self,request,queryset): self.transition(request,queryset,'CANCELLED')
    @admin.action(description='Record confirmed COD cash collection (delivered orders only)')
    def record_cod_collection(self,request,queryset):
        for order in queryset:
            try:record_cod_collection(order.pk,request.user)
            except DomainError as e:self.message_user(request,str(e),level=messages.WARNING)

@admin.register(models.Shipment)
class ShipmentAdmin(admin.ModelAdmin):
    list_display=['order','brand','status','tracking_number']
    readonly_fields=['order','brand','fee','note']
    def get_form(self,request,obj=None,**kwargs):
        base=super().get_form(request,obj,**kwargs)
        class ShipmentForm(base):
            def clean_status(self):
                value=self.cleaned_data['status']
                old=models.Shipment.objects.select_related('order').get(pk=self.instance.pk)
                if value!=old.status and (old.order.status not in ('CONFIRMED','SHIPPED') or {'PREPARING':'SHIPPED','SHIPPED':'DELIVERED'}.get(old.status)!=value):
                    raise ValidationError('Confirm the order first; parcels move from PREPARING to SHIPPED to DELIVERED.')
                return value
        return ShipmentForm
    def save_model(self,request,obj,form,change):
        # The parent order lock serializes parcel updates with cancellations.
        models.Order.objects.select_for_update().get(pk=obj.order_id)
        transition_shipment(obj.pk,obj.status,request.user)
        models.Shipment.objects.filter(pk=obj.pk).update(tracking_url=obj.tracking_url,tracking_number=obj.tracking_number)
    def has_add_permission(self,request): return False
    def has_delete_permission(self,request,obj=None): return False

@admin.register(models.SupportTicket)
class TicketAdmin(admin.ModelAdmin):
    list_display=['subject','customer','status','created_at']
    readonly_fields=['customer','order','subject','message','created_at']
    def has_add_permission(self,request): return False

@admin.register(models.ReturnRequest)
class ReturnAdmin(admin.ModelAdmin):
    list_display=['order','status','created_at']
    readonly_fields=['order','reason','created_at']
    actions=['record_manual_refund']
    def has_add_permission(self,request): return False
    @admin.action(description='Record completed external/COD refund (received returns with a staff note only)')
    def record_manual_refund(self,request,queryset):
        for item in queryset:
            if item.status!='RECEIVED' or not item.staff_note.strip():
                self.message_user(request,'Record receipt and describe the actual refund in the staff note first.',level=messages.WARNING)
                continue
            with transaction.atomic():
                models.Order.objects.select_for_update().get(pk=item.order_id)
                changed=models.Order.objects.filter(pk=item.order_id,status='DELIVERED',payment_status='COLLECTED').update(payment_status='REFUNDED')
                if changed:
                    models.OrderEvent.objects.create(order_id=item.order_id,actor=request.user,kind='REFUND_RECORDED',detail=item.staff_note)
                    item.status='RESOLVED';item.save(update_fields=['status'])
                else:self.message_user(request,'Refund cannot be recorded before COD collection or more than once.',level=messages.WARNING)

@admin.register(models.StockMovement)
class StockAdmin(admin.ModelAdmin):
    list_display=['variant','change','reason','actor','created_at']
    readonly_fields=[f.name for f in models.StockMovement._meta.fields]
    def has_add_permission(self,request): return False
    def has_delete_permission(self,request,obj=None): return False

@admin.register(models.CustomerProfile)
class ProfileAdmin(admin.ModelAdmin):
    list_display=['user','email','phone','newsletter']
    readonly_fields=['user','email','fit_preferences']
    search_fields=['email','user__first_name']

admin.site.register(models.Address)
