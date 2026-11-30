"""Smoke-test the hosted WSGI/static configuration without contacting a database.

Build scratch/hosted-dist with both VITE API variables set to /api/... first,
then run collectstatic and this script with the backend Python environment.
"""
import os
from pathlib import Path
import sys
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
distribution = root / 'scratch/hosted-dist'
assert (distribution / 'index.html').exists(), 'Build the same-origin hosted frontend first.'
os.environ.update({
    'DJANGO_SETTINGS_MODULE':'desyr_backend.settings',
    'DJANGO_DEBUG':'0', 'DESYR_HOSTED_DEMO':'1',
    'DJANGO_SECRET_KEY':'static-test-only-not-a-real-deployment-secret-482709',
    'DATABASE_URL':'postgresql://example:example@localhost:5432/not_connected?sslmode=require',
    'RENDER_EXTERNAL_HOSTNAME':'desyr-test.onrender.com',
    'FRONTEND_URL':'https://desyr-test.onrender.com/',
    'FRONTEND_ORIGINS':'https://desyr-test.onrender.com',
    'DESYR_FRONTEND_DIST':str(distribution),
    'COMMERCE_EMAIL_MODE':'console','COMMERCE_ORDERING_ENABLED':'1',
    'PRICE_ALERT_DELIVERY_MODE':'preview','CELERY_TASK_ALWAYS_EAGER':'1',
})
sys.path.insert(0,str(root/'backend'))
import django
django.setup()
from django.test import Client
from django.db.backends.base.base import BaseDatabaseWrapper

client=Client(HTTP_HOST='desyr-test.onrender.com')
with patch.object(BaseDatabaseWrapper,'ensure_connection',side_effect=AssertionError('Static/liveness requests must not connect to the database.')):
    index=client.get('/',secure=True)
    assert index.status_code==200, index.status_code
    html=b''.join(index.streaming_content) if index.streaming else index.content
    assert b'id="root"' in html
    for extension in ['js','css']:
        asset=next((distribution/'assets').glob('index-*.'+extension))
        response=client.get('/assets/'+asset.name,secure=True)
        assert response.status_code==200
        response.close()
    image=next((distribution/'images').glob('*.jpg'))
    response=client.get('/images/'+image.name,secure=True)
    assert response.status_code==200
    response.close()
    assert client.get('/health/').status_code==200
    assert client.get('/api/not-a-real-endpoint/',secure=True).status_code==404
    assert client.get('/api/shop/admin-data/',secure=True).status_code==401
    login=client.get('/admin/login/',secure=True)
    assert login.status_code==200
    assert login.cookies['csrftoken']['secure']
print('PASS hosted homepage, JS/CSS/images, admin static configuration, secure CSRF cookie, private admin API and database-free liveness.')
