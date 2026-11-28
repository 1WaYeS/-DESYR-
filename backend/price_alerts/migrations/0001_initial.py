import django.db.models.deletion
# Used when defining what should happen to related database records if the record they depend on is deleted.

import django.utils.timezone
# Provides Django's timezone-aware date and time functions. This is useful for storing dates and times correctly.

import uuid
# Provides UUID generation. UUIDs are unique identifiers that are different from ordinary, automatically increasing integer IDs.

from django.conf import settings
# Migrations contains tools for creating and changing database tables. Models contains the field types used to define database columns.

from django.db import migrations, models
# A Migration class describes changes Django should make to the database.


class Migration(migrations.Migration):

    initial = True

    dependencies = [migrations.swappable_dependency(settings.AUTH_USER_MODEL)]

    operations = [migrations.CreateModel(name='AlertIdentity',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('email_verified', models.BooleanField(default=False)),
                ('user', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL))
            ]
        ),
        migrations.CreateModel(name='CatalogProduct',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('external_id', models.CharField(max_length=80, unique=True)),
                ('name', models.CharField(max_length=240)),
                ('brand_id', models.CharField(max_length=50)),
                ('product_url', models.URLField(max_length=600)),
                ('image_url', models.URLField(blank=True, max_length=600)),
                ('reference_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('current_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('is_live', models.BooleanField(default=False, help_text='Only enable after connecting an authorized official price source.')),
                ('updated_at', models.DateTimeField(auto_now=True))
            ],
            options={'constraints': [models.CheckConstraint(condition=models.Q(('reference_price__gt', 0)), name='positive_reference_price'), models.CheckConstraint(condition=models.Q(('current_price__gte', 0)), name='nonnegative_selling_price')]}
        ),
        migrations.CreateModel(name='PriceAlert',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('discount', models.PositiveSmallIntegerField(choices=[(10, '10'), (20, '20'), (30, '30'), (40, '40'), (50, '50')])),
                ('reference_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('target_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('status', models.CharField(choices=[('ACTIVE', 'ACTIVE'), ('PAUSED', 'PAUSED'), ('TRIGGERED', 'TRIGGERED'), ('CANCELLED', 'CANCELLED')], default='ACTIVE', max_length=12)),
                ('open_key', models.CharField(editable=False, max_length=160, null=True, unique=True)),
                ('request_key', models.CharField(editable=False, max_length=160, null=True, unique=True)),
                ('eligible_after', models.DateTimeField(default=django.utils.timezone.now)),
                ('created_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('customer', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
                ('product', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='price_alerts.catalogproduct'))
            ]
        ),
        migrations.CreateModel(name='PriceEvent',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('kind', models.CharField(choices=[('SELLING', 'SELLING'), ('REFERENCE', 'REFERENCE'), ('CHECK', 'CHECK')], max_length=12)),
                ('old_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('new_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('selling_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('reason', models.CharField(blank=True, max_length=240)),
                ('created_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('processed_at', models.DateTimeField(blank=True, null=True)),
                ('actor', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL)),
                ('product', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='price_alerts.catalogproduct')),
                ('scope_alert', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, to='price_alerts.pricealert'))
            ]
        ),
        migrations.CreateModel(name='PriceNotification',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('reference_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('target_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('selling_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('discount', models.PositiveSmallIntegerField()),
                ('recipient', models.EmailField(max_length=254)),
                ('product_name', models.CharField(max_length=240)),
                ('product_url', models.URLField(max_length=600)),
                ('image_url', models.URLField(blank=True, max_length=600)),
                ('delivery_status', models.CharField(choices=[('PENDING', 'PENDING'), ('SENDING', 'SENDING'), ('RETRY', 'RETRY'), ('SENT', 'SENT'), ('PREVIEW', 'PREVIEW'), ('FAILED', 'FAILED'), ('UNKNOWN', 'UNKNOWN')], default='PENDING', max_length=16)),
                ('attempts', models.PositiveSmallIntegerField(default=0)),
                ('created_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('attempted_at', models.DateTimeField(blank=True, null=True)),
                ('delivered_at', models.DateTimeField(blank=True, null=True)),
                ('error', models.CharField(blank=True, max_length=300)),
                ('live_delivery', models.BooleanField(default=False)),
                ('alert', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, to='price_alerts.pricealert')),
                ('price_event', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='price_alerts.priceevent'))
            ]
        ),
        migrations.AddIndex(model_name='pricealert', index=models.Index(fields=['product', 'status'], name='price_alert_product_b4119b_idx')),
        migrations.AddIndex(model_name='pricealert', index=models.Index(fields=['customer', 'status'], name='price_alert_custome_0f00b9_idx')),
        migrations.AddConstraint(model_name='pricealert', constraint=models.CheckConstraint(condition=models.Q(('discount__in', (10, 20, 30, 40, 50))), name='valid_alert_discount')),
        migrations.AddConstraint(model_name='pricealert', constraint=models.CheckConstraint(condition=models.Q(('reference_price__gt', 0), ('target_price__gte', 0)), name='valid_alert_prices')),
        migrations.AddConstraint(model_name='pricealert', constraint=models.CheckConstraint(condition=models.Q(models.Q(('open_key__isnull', False), ('status__in', ['ACTIVE', 'PAUSED'])), models.Q(('open_key__isnull', True), ('status__in', ['TRIGGERED', 'CANCELLED'])), _connector='OR'), name='valid_alert_lifecycle'))]
