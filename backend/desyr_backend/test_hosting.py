import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from django.test import SimpleTestCase


class HostingSettingsTests(SimpleTestCase):
    def run_settings(self, **changes):
        environment = {key:value for key,value in os.environ.items() if not key.startswith(('DJANGO_','MYSQL_','COMMERCE_','PRICE_ALERT_','CELERY_','FRONTEND_','DESYR_','RENDER_','DATABASE_URL'))}
        environment.update(DJANGO_DEBUG='0',DESYR_HOSTED_DEMO='1',DJANGO_SECRET_KEY='test-only-configuration-key-not-for-real-hosting-482',DATABASE_URL='postgresql://demo:example@ep-demo-pooler.neon.tech/demo?sslmode=require&channel_binding=require',COMMERCE_EMAIL_MODE='console',COMMERCE_ORDERING_ENABLED='1',PRICE_ALERT_DELIVERY_MODE='preview',CELERY_TASK_ALWAYS_EAGER='1',RENDER_EXTERNAL_HOSTNAME='desyr-test.onrender.com')
        for key,value in changes.items():
            if value is None: environment.pop(key,None)
            else: environment[key]=value
        with tempfile.TemporaryDirectory() as directory:
            settings=Path(directory)/'configuration/settings.py'
            settings.parent.mkdir()
            shutil.copyfile(Path(__file__).with_name('settings.py'),settings)
            script="import runpy,json,sys; s=runpy.run_path(sys.argv[1]); print(json.dumps({k:s[k] for k in ['DEBUG','HOSTED_DEMO','ALLOWED_HOSTS','CORS_ALLOWED_ORIGINS','FRONTEND_URL','SESSION_COOKIE_SECURE','CSRF_COOKIE_SECURE','CACHES','CELERY_TASK_ALWAYS_EAGER','COMMERCE_ORDERING_ENABLED']})); print(json.dumps({'engine':s['DATABASES']['default']['ENGINE'],'options':s['DATABASES']['default'].get('OPTIONS'),'disableCursors':s['DATABASES']['default'].get('DISABLE_SERVER_SIDE_CURSORS')}))"
            return subprocess.run([sys.executable,'-c',script,str(settings)],env=environment,capture_output=True,text=True)

    def test_hosted_configuration_uses_secure_same_site_postgres(self):
        result=self.run_settings()
        self.assertEqual(result.returncode,0,result.stderr)
        configuration,database=map(json.loads,result.stdout.splitlines())
        self.assertFalse(configuration['DEBUG'])
        self.assertTrue(configuration['SESSION_COOKIE_SECURE'])
        self.assertTrue(configuration['CSRF_COOKIE_SECURE'])
        self.assertEqual(configuration['CORS_ALLOWED_ORIGINS'],['https://desyr-test.onrender.com'])
        self.assertIn('desyr-test.onrender.com',configuration['ALLOWED_HOSTS'])
        self.assertEqual(configuration['FRONTEND_URL'],'https://desyr-test.onrender.com/')
        self.assertTrue(configuration['COMMERCE_ORDERING_ENABLED'])
        self.assertTrue(configuration['CELERY_TASK_ALWAYS_EAGER'])
        self.assertEqual(database['engine'],'django.db.backends.postgresql')
        self.assertEqual(database['options']['sslmode'],'require')
        self.assertEqual(database['options']['channel_binding'],'require')
        self.assertTrue(database['disableCursors'])

    def test_public_demo_cannot_enable_debug(self):
        self.assertNotEqual(self.run_settings(DJANGO_DEBUG='1').returncode,0)

    def test_hosting_requires_persistent_database(self):
        self.assertNotEqual(self.run_settings(DATABASE_URL=None).returncode,0)
        self.assertNotEqual(self.run_settings(DATABASE_URL='sqlite:///demo.sqlite3').returncode,0)

    def test_hosting_requires_private_secret(self):
        self.assertNotEqual(self.run_settings(DJANGO_SECRET_KEY=None).returncode,0)

    def test_demo_cannot_send_live_email(self):
        self.assertNotEqual(self.run_settings(COMMERCE_EMAIL_MODE='smtp').returncode,0)
        self.assertNotEqual(self.run_settings(PRICE_ALERT_DELIVERY_MODE='smtp').returncode,0)

    def test_real_commerce_still_requires_smtp(self):
        self.assertNotEqual(self.run_settings(DESYR_HOSTED_DEMO='0').returncode,0)
