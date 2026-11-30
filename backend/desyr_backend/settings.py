"""Development defaults; production requires its own services and secrets."""
import os
from pathlib import Path
from django.core.exceptions import ImproperlyConfigured
from django.core.management.utils import get_random_secret_key
BASE_DIR = Path(__file__).resolve().parent.parent
if (BASE_DIR / '.env').exists():
    for line in (BASE_DIR / '.env').read_text(encoding='utf-8').splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            name, value = line.split('=', 1)
            os.environ.setdefault(name.strip(), value.strip().strip(chr(34)).strip(chr(39)))
DEBUG = os.environ.get('DJANGO_DEBUG', '1') == '1'
HOSTED_DEMO = os.environ.get('DESYR_HOSTED_DEMO', '0') == '1'
if HOSTED_DEMO and DEBUG:
    raise ImproperlyConfigured('Hosted demonstration must run with DJANGO_DEBUG=0.')
SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY') or (get_random_secret_key() if DEBUG else '')
if not SECRET_KEY:
    raise ImproperlyConfigured('Set DJANGO_SECRET_KEY for production.')
ALLOWED_HOSTS = os.environ.get('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')
RENDER_HOST = os.environ.get('RENDER_EXTERNAL_HOSTNAME', '').strip()
if RENDER_HOST:
    ALLOWED_HOSTS.append(RENDER_HOST)
INSTALLED_APPS = ['django.contrib.admin','django.contrib.auth','django.contrib.contenttypes','django.contrib.sessions','django.contrib.messages','django.contrib.staticfiles','corsheaders','price_alerts','commerce']
MIDDLEWARE = ['django.middleware.security.SecurityMiddleware','corsheaders.middleware.CorsMiddleware','django.contrib.sessions.middleware.SessionMiddleware','django.middleware.common.CommonMiddleware','django.middleware.csrf.CsrfViewMiddleware','django.contrib.auth.middleware.AuthenticationMiddleware','django.contrib.messages.middleware.MessageMiddleware','django.middleware.clickjacking.XFrameOptionsMiddleware']
MIDDLEWARE.insert(1, 'whitenoise.middleware.WhiteNoiseMiddleware')
ROOT_URLCONF = 'desyr_backend.urls'
TEMPLATES = [{'BACKEND':'django.template.backends.django.DjangoTemplates','DIRS':[],'APP_DIRS':True,'OPTIONS':{'context_processors':['django.template.context_processors.request','django.contrib.auth.context_processors.auth','django.contrib.messages.context_processors.messages']}}]
WSGI_APPLICATION = 'desyr_backend.wsgi.application'
if os.environ.get('DATABASE_URL'):
    import dj_database_url
    DATABASES = {'default': dj_database_url.config(conn_max_age=60, conn_health_checks=True, ssl_require=not DEBUG)}
    if DATABASES['default']['ENGINE'] not in ('django.db.backends.postgresql', 'django.db.backends.mysql'):
        raise ImproperlyConfigured('DATABASE_URL must point to PostgreSQL or MySQL.')
elif os.environ.get('MYSQL_DATABASE'):
    DATABASES = {'default': {'ENGINE':'django.db.backends.mysql','NAME':os.environ['MYSQL_DATABASE'],'USER':os.environ['MYSQL_USER'],'PASSWORD':os.environ['MYSQL_PASSWORD'],'HOST':os.environ.get('MYSQL_HOST','localhost'),'PORT':os.environ.get('MYSQL_PORT','3306'),'OPTIONS':{'charset':'utf8mb4','init_command':"SET sql_mode='STRICT_TRANS_TABLES'"}}}
elif DEBUG:
    DATABASES = {'default': {'ENGINE':'django.db.backends.sqlite3','NAME':BASE_DIR / 'dev.sqlite3'}}
else:
    raise ImproperlyConfigured('Configure PostgreSQL DATABASE_URL or MySQL for hosting; SQLite is local-only.')
if HOSTED_DEMO and DATABASES['default']['ENGINE'] == 'django.db.backends.sqlite3':
    raise ImproperlyConfigured('Hosted demos need a persistent PostgreSQL or MySQL database.')
if DATABASES['default']['ENGINE'] == 'django.db.backends.postgresql':
    DATABASES['default']['DISABLE_SERVER_SIDE_CURSORS'] = True
    DATABASES['default'].setdefault('OPTIONS', {})['prepare_threshold'] = None
AUTH_PASSWORD_VALIDATORS = [{'NAME':'django.contrib.auth.password_validation.MinimumLengthValidator'},{'NAME':'django.contrib.auth.password_validation.CommonPasswordValidator'},{'NAME':'django.contrib.auth.password_validation.NumericPasswordValidator'}]
LANGUAGE_CODE='en-us'
TIME_ZONE='Asia/Dhaka'
USE_I18N=True
USE_TZ=True
STATIC_URL='/static/'
STATIC_ROOT=BASE_DIR / 'staticfiles'
FRONTEND_DIST = os.environ.get('DESYR_FRONTEND_DIST', '')
WHITENOISE_ROOT = FRONTEND_DIST or None
WHITENOISE_INDEX_FILE = True
STORAGES = {'default': {'BACKEND':'django.core.files.storage.FileSystemStorage'}, 'staticfiles': {'BACKEND':'whitenoise.storage.CompressedManifestStaticFilesStorage'}}
DEFAULT_AUTO_FIELD='django.db.models.BigAutoField'
FRONTEND_URL=os.environ.get('FRONTEND_URL', 'https://'+RENDER_HOST+'/' if RENDER_HOST else 'https://1wayes.github.io/-DESYR-/')
CORS_ALLOWED_ORIGINS=os.environ.get('FRONTEND_ORIGINS', FRONTEND_URL.rstrip('/') if HOSTED_DEMO else 'http://localhost:5173,http://localhost:5174').split(',')
CORS_ALLOW_CREDENTIALS=True
CSRF_TRUSTED_ORIGINS=CORS_ALLOWED_ORIGINS
SESSION_COOKIE_HTTPONLY=True
SESSION_COOKIE_SECURE=not DEBUG
CSRF_COOKIE_SECURE=not DEBUG
SESSION_COOKIE_SAMESITE=os.environ.get('SESSION_COOKIE_SAMESITE','Lax')
CSRF_COOKIE_SAMESITE=SESSION_COOKIE_SAMESITE
SECURE_SSL_REDIRECT=not DEBUG
SECURE_REDIRECT_EXEMPT=[r'^health/$']
SECURE_HSTS_SECONDS=int(os.environ.get('SECURE_HSTS_SECONDS','0' if DEBUG else '3600'))
SECURE_CONTENT_TYPE_NOSNIFF=True
X_FRAME_OPTIONS='DENY'
if os.environ.get('TRUST_HTTPS_PROXY')=='1':
    SECURE_PROXY_SSL_HEADER=('HTTP_X_FORWARDED_PROTO','https')
REDIS_URL=os.environ.get('REDIS_URL','redis://localhost:6379/0')
CELERY_BROKER_URL=REDIS_URL
CELERY_TASK_ALWAYS_EAGER=os.environ.get('CELERY_TASK_ALWAYS_EAGER','1' if DEBUG or HOSTED_DEMO else '0')=='1'
CELERY_TASK_EAGER_PROPAGATES=True
CELERY_TASK_IGNORE_RESULT=True
CELERY_BROKER_CONNECTION_RETRY_ON_STARTUP=True
CELERY_BEAT_SCHEDULE={'reconcile-price-alert-outbox':{'task':'price_alerts.tasks.reconcile_outbox','schedule':300.0}}
CACHES={'default':{'BACKEND':'django.core.cache.backends.locmem.LocMemCache'}} if DEBUG or HOSTED_DEMO else {'default':{'BACKEND':'django.core.cache.backends.redis.RedisCache','LOCATION':os.environ.get('CACHE_REDIS_URL','redis://localhost:6379/1'),'KEY_PREFIX':'desyr-alerts'}}
PRICE_ALERT_DELIVERY_MODE=os.environ.get('PRICE_ALERT_DELIVERY_MODE','preview')
if PRICE_ALERT_DELIVERY_MODE not in ('preview','smtp'):
    raise ImproperlyConfigured('PRICE_ALERT_DELIVERY_MODE must be preview or smtp.')
EMAIL_BACKEND='django.core.mail.backends.console.EmailBackend' if PRICE_ALERT_DELIVERY_MODE=='preview' else 'django.core.mail.backends.smtp.EmailBackend'
EMAIL_HOST=os.environ.get('EMAIL_HOST','')
EMAIL_PORT=int(os.environ.get('EMAIL_PORT','587'))
EMAIL_HOST_USER=os.environ.get('EMAIL_HOST_USER','')
EMAIL_HOST_PASSWORD=os.environ.get('EMAIL_HOST_PASSWORD','')
EMAIL_USE_TLS=os.environ.get('EMAIL_USE_TLS','1')=='1'
EMAIL_TIMEOUT=15
DEFAULT_FROM_EMAIL=os.environ.get('DEFAULT_FROM_EMAIL','DESYR <preview@example.invalid>')
if not DEBUG and PRICE_ALERT_DELIVERY_MODE=='smtp' and (not EMAIL_HOST or '@example.invalid' in DEFAULT_FROM_EMAIL):
    raise ImproperlyConfigured('Configure a verified sender and SMTP service.')
DATA_UPLOAD_MAX_MEMORY_SIZE=32768
COMMERCE_ORDERING_ENABLED = os.environ.get('COMMERCE_ORDERING_ENABLED', '0') == '1'
COMMERCE_RETURN_DAYS = int(os.environ.get('COMMERCE_RETURN_DAYS', '7'))
COMMERCE_EMAIL_MODE = os.environ.get('COMMERCE_EMAIL_MODE', 'console' if DEBUG else 'smtp')
COMMERCE_EMAIL_BACKEND = 'django.core.mail.backends.console.EmailBackend' if COMMERCE_EMAIL_MODE == 'console' else 'django.core.mail.backends.smtp.EmailBackend'
if HOSTED_DEMO and (PRICE_ALERT_DELIVERY_MODE != 'preview' or COMMERCE_EMAIL_MODE != 'console' or not CELERY_TASK_ALWAYS_EAGER):
    raise ImproperlyConfigured('Hosted demos require preview alerts, console commerce email and eager tasks.')
if not DEBUG and not HOSTED_DEMO and COMMERCE_ORDERING_ENABLED and COMMERCE_EMAIL_MODE != 'smtp':
    raise ImproperlyConfigured('Configure commerce SMTP before accepting production orders.')
if not DEBUG and not HOSTED_DEMO and COMMERCE_ORDERING_ENABLED and (not EMAIL_HOST or '@example.invalid' in DEFAULT_FROM_EMAIL):
    raise ImproperlyConfigured('A verified commerce email sender and SMTP host are required.')
