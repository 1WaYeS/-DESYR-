# DESYR — magazine shopping website

A React 19, TypeScript and Vite project presenting Guzel, GoruGhash, and Wrongs & Rebels as interactive fashion magazines.

## Commerce platform — 27 November 2026

### Direct checkout and animated receipt

The approved checkout journey is implemented locally: **Add to Bag → bag review/quantity changes → guest or account checkout → delivery details → final review → saved COD order → animated receipt**. A connected shop keeps the purchase inside DESYR; magazine basket icons open the full bag and outbound purchase links are hidden while connected. Unconfigured or unavailable inventory cannot be ordered.

- `src/features/shop/CheckoutFlow.tsx` owns the staged journey, saved-address selection, server quote, explicit review acknowledgement and retry/recovery handling.
- `src/features/shop/ReceiptPrinter.tsx` and `checkout.css` implement a tactile CSS printer with stepped paper-feed animation, reduced-motion support, a live readiness status and mobile layout. There is no runtime AI, paid animation service or printer hardware requirement.
- `src/features/shop/receipt.ts` generates escaped printable HTML from **saved order snapshots**, not the current cart/catalog. Download creates an `.html` receipt; **Print receipt** opens the browser dialog, which can print or save a PDF. Printing/downloading never places another order.
- COD receipts say **Payment due on delivery** until staff records collection. Cancelled and refunded receipts do not claim that money is due. Receipts can be reopened from Orders.
- The printer appears only after a valid server order response. Pending/rejected orders have no success receipt. A cart fingerprint detects changed items even at the same total; conflicts require a new review and acknowledgement. Network/server uncertainty reuses the same request UUID. Optional session recovery stores only cart/request IDs, never delivery details.
- While placing an order, duplicate submission and closing/navigation controls are blocked. A successful saved order remains successful even if a later cart refresh fails.

Run `npm.cmd run test:checkout` for receipt validation, exact currency calculations, escaping and download/print helper tests. The reusable `npm.cmd run test:checkout:browser` test additionally requires the local demo backend/frontend and an isolated headless Chrome exposing debugging port 9444. Start Chrome with `--headless=new --remote-debugging-port=9444 --user-data-dir=<a separate scratch test profile>`; never use a personal browser profile for automated tests. The browser test creates synthetic local demo accounts/orders, cancels its orders, verifies guest/account flows and saved addresses, injects 409/503 responses, checks that paper really moves only after success, downloads a real HTML file and stubs the physical print dialog. Artifacts go to ignored `scratch/checkout-browser/`.

Current checkout regression: **58 backend tests (57 passed, one MySQL-specific test skipped)**; all three frontend rule suites and production build passed. Browser checks passed guest/account checkout, cart quantities, server-failure/retry gating, receipt history, actual download, print handling, reload recovery, reduced motion and mobile bounds with no runtime exceptions. Delivery fees come from admin configuration; the mockup's illustrative fees are not hardcoded. These changes have not been published; production backend hosting, authoritative stock and operational setup are still required.

Implemented in `backend/commerce` and `src/features/shop`: customer accounts, confirmation/reset links, profiles, addresses, search/filtering, wishlist, a shared server cart, cash-on-delivery checkout, order history/cancellation, returns, support enquiries, order updates and staff reporting. The protected Django admin manages products, stock, collection metadata, shipments, orders, COD collection and support. The magazine UI remains the shopping interface.

**Status: local implementation, not published.** Production needs HTTPS backend hosting, MySQL, real supplier prices/stock, configured shipping/return policies, backups and SMTP. GitHub Pages hosts only the frontend. No online payment processing or automated courier integration is claimed.

### Full-stack setup

Use Node.js 22 LTS and Python 3.12. Do not overwrite an existing environment file or virtual environment.

```powershell
npm.cmd ci
python -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
Copy-Item backend/.env.example backend/.env
backend/.venv/Scripts/python.exe backend/manage.py migrate
backend/.venv/Scripts/python.exe backend/manage.py seed_shop
backend/.venv/Scripts/python.exe backend/manage.py createsuperuser
```

Set a stable unique `DJANGO_SECRET_KEY` in ignored `backend/.env`. For local review set `FRONTEND_URL=http://localhost:5173`, `COMMERCE_EMAIL_MODE=console` and `COMMERCE_ORDERING_ENABLED=1`. On a **new development database only**, `seed_shop --demo-stock 5` creates illustrative stock and enables imported products for demo orders. Existing stock/prices are never overwritten. Without this flag imports have zero stock and ordering disabled. Demo stock is not official inventory. Guzel products with no published sizes need confirmed variants before checkout; brand-store links remain available.

Run in separate terminals:

```powershell
# Terminal 1
backend/.venv/Scripts/python.exe backend/manage.py runserver 127.0.0.1:8000
# Terminal 2
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Customer site: `http://localhost:5173/`. Admin: `http://localhost:8000/admin/`. Vite proxies `/api`, `/admin` and `/static` for same-origin development. The locally generated admin credentials are stored only in ignored `scratch/commerce-admin-credentials.txt`; never commit or share them. A fresh installation should create its own superuser.

### Admin workflow

1. **Catalog products:** edit names, image URLs and audited reference/selling prices. Images use URLs; no upload-storage service has been provisioned.
2. **Commerce Products:** assign collections, descriptions, colour, publication/order permission, position, compatible outfit pairings and verified chest charts. Keep product IDs stable.
3. **Variants:** configure actual size/colour stock. Adjustments are logged. No stock is assumed to be live merely because a product was imported.
4. **Brands / Collections:** configure shipping fees once per brand, dispatch notes and collection titles/editorial text. New collections within the three existing brands appear in navigation. Cover compositions remain frontend-designed assets, not a page builder.
5. **Orders:** controlled actions confirm, ship, deliver or cancel. Eligible cancellation restores stock once. Enter tracking in Shipments. Delivery does not automatically claim cash collection; record COD collection explicitly after it occurred.
6. **Returns:** review requests, mark receipt and record staff notes. The refund action records an actual external/COD refund; it does not move money. Returned goods require deliberate stock adjustment after inspection.
7. **Support tickets:** reply and resolve; customers see replies under Help.
8. **Permissions:** grant only needed staff rights. Dashboard access requires staff status plus `commerce.view_order`. Customer requests cannot grant staff privileges.

### Account, checkout and deployment rules

- Guest carts belong to the server session. Signed-in carts follow the account and merge with that session's guest cart on login. Guest order history belongs to its originating browser session; sign in before checkout for cross-device tracking.
- Checkout locks inventory/catalog records, validates the reviewed server total and stock, snapshots the address/prices, records one shipment per brand and uses request UUIDs to prevent duplicate orders on retries. COD starts UNPAID.
- Confirmation/reset links are expiring, single-use and bound to the address. Console mode writes links to local backend output; no inbox delivery is claimed. Configure `COMMERCE_EMAIL_MODE=smtp` and real sender credentials for production.
- Fit preference storage is optional; raw Size Finder measurements stay in the browser. Verified admin charts and current size/colour stock can inform the finder; uncharted items do not get invented sizes.
- Older device-only selections remain in browser storage; they are not silently turned into server orders. A failed configured API does not create fake local accounts or order confirmations.
- Hosted frontend: set `VITE_SHOP_API_URL=https://your-api.example/api/shop`, rebuild, configure explicit backend origins and use a same-site domain/proxy for reliable cookies. Alert sessions share the same Django authentication. Production order acceptance stays disabled until configured.

### Verification

```powershell
backend/.venv/Scripts/python.exe backend/manage.py test commerce price_alerts --settings=desyr_backend.test_settings
backend/.venv/Scripts/python.exe backend/manage.py makemigrations --check --dry-run
backend/.venv/Scripts/python.exe backend/manage.py check
npm.cmd run test:size
npm.cmd run test:alerts
npm.cmd run test:checkout
npm.cmd run build
```

Browser checks covered registration, search → magazine → stock-backed cart → COD checkout, history/cancellation, wishlist, support, logout/login, mobile panel bounds and protected admin login. Screenshots are in ignored `scratch/commerce-*.png`. MySQL concurrency, real SMTP, courier operations and production services require separate deployment validation. Transaction primitives follow [Django's transaction documentation](https://docs.djangoproject.com/en/5.2/topics/db/transactions/).

Final local regression: 56 backend tests total (55 passed, 1 MySQL-specific check skipped), both existing frontend rule suites passed, migration drift/system checks passed and production build passed. Admin product/variant/order/shipment edit screens and an audited stock update were tested. Multi-brand parcel progress can be recorded independently; order state and audit records are updated accordingly. Order/COD/refund status changes retain audit records in the admin order detail. All three connected magazine flows also passed browser smoke checks. On small phones secondary homepage links are hidden to keep search/account/bag controls accessible; brand selection remains available through the magazines and garment-tag picker.

The DESYR homepage combines a silk-and-shadow clothing still life with three independently interactive magazine covers. Homepage branding, garment-tag navigation and cover shadows are styled in `src/desyr-home.css`.

Page turning uses StPageFlip (`page-flip`), with live HTML pages and React portals so shopping controls remain interactive. The earlier custom transition overlay has been replaced.

See [PROGRESS.md](./PROGRESS.md) for current features, design decisions, limitations, and the change log.

## Run locally

Requires Node.js and npm. From the project folder:

```powershell
npm.cmd install
npm.cmd run dev -- --host 0.0.0.0
```

Open the local URL printed by Vite, normally http://localhost:5173/. Vite may choose a different port when that port is already in use. The development server must stay running. This is a local development address, not a publicly deployed website.

`npm.cmd` works in Windows PowerShell environments where execution policy blocks `npm.ps1`.

## Build and preview

```powershell
npm.cmd run build
npm.cmd run preview
```

The build runs TypeScript checks and creates the production files in `dist`. Preview serves that build locally; it does not publish the website.

## Project structure

- `src/components/`: homepage, covers, viewer, editorial interiors, collection views.
- `src/data/`: brands, categories and catalog entries.
- `public/images/`: project photography and visual assets.
- `src/index.css`: shared styling and magazine animations.
- `src/components/editorial-interior.css`: current interior design styles.
- `src/components/FlipMagazine.tsx`: persistent book, page navigation and category spreads.
- `src/components/flip-magazine.css`: flipbook layout and collection-page styles.
- `src/components/CategoryShopping.tsx`: editorial/product pages for every category and shared per-brand local selection bags.
- `src/components/category-shopping.css`: Guzel, GoruGhash and Wrongs & Rebels shopping themes.
- `src/data/shopping-catalog.ts`: 24 curated products with locally saved photographs, prices, product links and published sizes where available (source snapshot: 15 November 2026).

The bag saves selections on the current device. Checkout and live inventory are not integrated; product links lead to each brand's store. Guzel size controls are preferences to confirm with the studio.

Fonts load from Google Fonts; some catalog images and product links point to external brand sites. Check assets, catalog accuracy and the purchasing flow before a public launch.

## GitHub Pages

Vite uses `base: './'` so built assets work under repository subpaths. Local images use relative URLs. Magazine routes use hashes, e.g. `/DESYR/#/brands/guzel/nawabpur`, allowing direct links and refreshes without server rewrites.

Run `npm.cmd run build` and publish the contents of `dist` to GitHub Pages.

## Complete the Look: GoruGhash and Wrongs & Rebels

GoruGhash and Wrongs & Rebels product pages have a small **Complete the look** link beneath Add to Bag. It opens a dedicated styling spread in the selected brand’s existing typography and palette, keeping the editorial-left and shopping-right layout. GoruGhash tops pair with Wrongs & Rebels denim, and trousers pair with Wrongs & Rebels tops. Wrongs & Rebels tops and outerwear pair with GoruGhash trousers, and denim pairs with GoruGhash polos. Customers can browse or swap curated suggestions, choose a size and quantity, and add only the pairing to the current magazine’s selection bag. Returning to the original product keeps its selected garment, size, quantity and scroll position while the magazine stays open.

Styling routes end in `-complete-look`, for example `#/brands/gorur-ghash/tshirts-polo-complete-look`. Direct links and refreshes open the first catalog garment for that category; individual product selections are kept in memory, while bag items persist on this device. Each item's store link goes to its actual brand. Checkout, live stock and live AI are not connected: the first version uses catalog-based curation and the existing price/size snapshot. Guzel does not expose this feature.

## Magazine controls

Use the Left/Right Arrow keys or the Previous/Next page buttons beneath the book. Hovering, clicking, dragging or swiping the page surface cannot turn or curl pages. Explicit collection and styling links still navigate, and selecting a garment updates the product without automatically turning a mobile page. Form controls keep their native arrow-key behavior; page shortcuts pause while the bag is open. Reduced-motion preferences use immediate page changes.

The top-right basket icon opens the selection bag and shows an item count with an accessible label. **All magazines** beneath the book returns to the three-magazine homepage; the top-right close control does the same.

## Smart Size Recommendation

Every magazine product and Complete the Look pairing has **Find my size** beside its size selector. The compact panel follows the current brand’s colours and typography. Customers can compare a specific garment they already wear, measure chest circumference in cm/inches, or estimate chest from height (cm) and weight (kg). Current fit of a known garment and desired fit of the new garment are separate inputs. Applying a result changes only the relevant size dropdown; it does not add items to a bag.

`src/data/size-charts.ts` contains 12 product-specific official chest charts checked on 15 November 2026: six GoruGhash and six Wrongs & Rebels tops/jackets. GoruGhash inch circumferences are converted to cm; WR half-chest widths are doubled. Product URLs, units and check dates are retained. The PDF’s illustrative chart data is not used. `src/data/size-recommendation.ts` implements the rule-based chest/fit calculation, larger-size tie breaking, listed-size filtering and optional stock filtering. The displayed chart-match score measures chart distance, not a validated fit probability. Live inventory is not connected.

Guzel’s checked product pages do not provide verified chest measurements: its panel can check/save a fit profile and compare charted items, but cannot suggest or apply a Guzel size until actual product charts are added. Trousers show an explanation and store link because waist/hip/inseam logic is not part of this chest-based version. Unknown or unsuitable sizes are never replaced by a guess.

Fit profile saving is opt-in under `desyr-size-profile-v1` in browser localStorage. Unchecking Remember removes the saved profile. No measurements are transmitted to a server. The panel traps keyboard focus, supports Escape, returns focus to its entry link and pauses magazine arrow-key turning while open. On phones it fits the viewport and scrolls independently.

Run `npm.cmd run test:size` to check the sizing calculation and chart-conversion invariants.

## Personalized price drop alerts

Every magazine and outfit pairing has a price-alert link beside the price. The bell opens a two-page watchlist with independent 10/20/30/40/50 percent thresholds, fixed-reference target calculations, editing, pause/resume/delete, triggered alerts and notification history. Existing bags, size finding and controlled magazine navigation remain in place.

The public GitHub Pages build defaults to a clearly labelled browser preview. Alerts persist on the current device, and a labelled simulation can demonstrate one-time triggering; it never sends email or claims live brand monitoring. `npm.cmd run test:alerts` verifies its monetary and lifecycle rules.

A separate Django/MySQL/Celery/Redis backend is implemented in `backend/` with session authentication, verified customer identities, CSRF, server-side Decimal prices, authorized audited price updates, persisted outbox, idempotent one-time notification events, delivery retries and email templates. Set `VITE_PRICE_ALERT_API_URL` to connect the frontend; API failures never silently turn into local alerts. See [backend setup and deployment](./backend/README.md).

Live delivery requires hosted services, verified SMTP sender/customer addresses, and an official price-source integration. None of those external services are connected to the public site yet. Local API/browser checks passed. The Django suite ran 24 tests: 23 passed and the MySQL concurrency test was skipped because MySQL is not running on this computer. Redis/Docker/real SMTP deployment still needs service-level verification.


### Local demo administration

With the backend environment and migrations already set up, run:

```powershell
.\backend\.venv\Scripts\python.exe backend/manage.py seed_admin_demo
```

Open the local website and select **Admin**. Demo username: `admin`; demo password: `admin`. The dashboard uses the Django session and staff permissions, displays actual local database records, and supports order-status and stock updates. **All backend records** opens Django administration for additional management.

The setup command creates eight synthetic sample orders and audited sample inventory, only in DEBUG with console email mode. It does not send emails or deliveries, and rerunning preserves subsequent inventory edits. Keep this demo account and database local. Production administrators should be provisioned separately with their own credentials.

Admin regression checks: `backend\.venv\Scripts\python.exe backend/manage.py test commerce`.


### Free faculty-demo hosting (Render + Neon)

The root `render.yaml` creates one **Free** Docker web service. `Dockerfile.hosted` builds React and serves it with Django/WhiteNoise from the same HTTPS origin, including images and Django admin assets. The browser uses `/api/shop` and `/api/price-alerts`; it does not depend on third-party cookies. Neon supplies the persistent PostgreSQL database.

1. Create a Neon Free project. In its **Connect** dialog, copy only the PostgreSQL connection URL (without a `psql` command or wrapping quotes). Keep it private.
2. In Render choose **New -> Blueprint**, connect `1WaYeS/-DESYR-`, and use `main` with the root `render.yaml`. Confirm the web service plan is **Free**.
3. Enter `DATABASE_URL` using the Neon connection URL. Set `DEMO_ADMIN_PASSWORD` to a private password of at least 12 characters. Do not use `admin` as the online password. Render generates `DJANGO_SECRET_KEY`.
4. Apply the blueprint. Startup runs migrations and idempotent sample-data setup before starting one Gunicorn worker. Customer accounts, orders and stock remain in Neon across web-service restarts.
5. Open the Render HTTPS URL. Online Admin username is `admin`; its password is the private value entered in Render. Local development keeps the original `admin` / `admin` demo login.

This is an explicitly labelled demonstration, with `DEBUG=0`, secure cookies, server permissions, preview price alerts and no real deliveries or email sending. Real commerce retains its SMTP and database requirements. Free hosting has resource limits and can sleep when idle, so open the demonstration before presenting. Neon and Render plan limits should be checked in their dashboards. No paid database, Redis service, worker or persistent disk is declared.

Hosting checks: run `backend/manage.py test commerce price_alerts desyr_backend.test_hosting`. `scripts/test-hosted-static.py` additionally checks the built hosted frontend, images, login assets, secure CSRF cookie, protected admin API and health endpoint without contacting a database. A live Neon connection and the actual Linux Docker build still need validation during the Render deployment.
