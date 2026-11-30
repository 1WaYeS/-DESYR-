import json
from decimal import Decimal
from pathlib import Path
from urllib.parse import urljoin
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from price_alerts.models import CatalogProduct
from commerce.models import Brand, Collection, Product, Variant

class Command(BaseCommand):
    help = 'Import the existing DESYR catalog without overwriting configured prices or stock.'
    def add_arguments(self,parser): parser.add_argument('--demo-stock',type=int,default=0)
    @transaction.atomic
    def handle(self,*args,**options):
        stock=options['demo_stock']
        if not 0<=stock<=99: raise CommandError('Demo stock must be 0–99.')
        if stock and not (settings.DEBUG or settings.HOSTED_DEMO): raise CommandError('Demo stock needs local development or hosted-demo mode.')
        rows=json.loads((Path(__file__).resolve().parents[2]/'fixtures/catalog.json').read_text(encoding='utf-8'))
        for position,row in enumerate(rows):
            brand,_=Brand.objects.get_or_create(pk=row['brandId'],defaults={'name':row['brandName']})
            collection,_=Collection.objects.get_or_create(brand=brand,slug=row['category'],defaults={'title':row['categoryTitle'],'editorial':row['editorial']})
            price=Decimal(''.join(c for c in row['price'] if c.isdigit() or c=='.'))
            catalog,_=CatalogProduct.objects.get_or_create(external_id=row['id'],defaults={'name':row['name'],'brand_id':brand.pk,'product_url':row['url'],'image_url':urljoin(settings.FRONTEND_URL,row['image']),'reference_price':price,'current_price':price,'is_live':False})
            product,_=Product.objects.get_or_create(catalog=catalog,defaults={'collection':collection,'description':row['description'],'colour':row.get('colour',''),'position':position,'size_chart':row['sizeChart'],'order_enabled':bool(stock)})
            for size in row['sizes']:
                Variant.objects.get_or_create(product=product,size=size,colour=row.get('colour',''),defaults={'stock':stock})
        self.stdout.write(self.style.SUCCESS(f'Imported {len(rows)} catalog products. Existing records were not overwritten. Demo stock is not live inventory.'))
