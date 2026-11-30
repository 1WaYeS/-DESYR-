from django.urls import path
from . import views
urlpatterns = [
    path('session/',views.session), path('auth/register/',views.register),
    path('auth/login/',views.sign_in), path('auth/logout/',views.sign_out),
    path('auth/<str:purpose>/',views.account_link), path('profile/',views.profile),
    path('addresses/',views.addresses), path('catalog/',views.catalog),
    path('cart/',views.cart), path('wishlist/',views.wishlist),
    path('orders/',views.orders), path('orders/<uuid:identifier>/',views.order_action),
    path('support/',views.support), path('notifications/',views.notifications),
    path('dashboard/',views.dashboard),
    path('admin-data/',views.admin_data),
    path('admin-stock/<int:identifier>/',views.admin_stock),
    path('admin-orders/<uuid:identifier>/',views.admin_order),
]
