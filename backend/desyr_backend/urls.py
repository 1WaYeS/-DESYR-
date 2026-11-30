from django.contrib import admin
from django.urls import include, path
from .health import health
urlpatterns = [path('health/', health)]
urlpatterns += [path('admin/', admin.site.urls), path('api/price-alerts/', include('price_alerts.urls')), path('api/shop/', include('commerce.urls'))]
