from django.contrib import admin
from django.urls import include, path
urlpatterns = [path('admin/', admin.site.urls), path('api/price-alerts/', include('price_alerts.urls')), path('api/shop/', include('commerce.urls'))]
