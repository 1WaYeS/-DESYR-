import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { money, ShopRequestError, useShop, type ServerCart } from './ShopContext';
import { brandName, isSavedOrder, receiptNumber } from './receipt';
import { ReceiptPrinter } from './ReceiptPrinter';
import type { CheckoutOrder, CheckoutStep, DeliveryAddress } from './checkout-types';
import './checkout.css';

const emptyAddress: DeliveryAddress = { name: '', phone: '', line: '', city: '', postal_code: '', country: 'BD' };
const stepTitles: Record<CheckoutStep, string> = { bag: 'Your cart', identity: 'How would you like to continue?', details: 'Delivery details', review: 'Review your order', receipt: 'Order received.' };
const pendingKey = 'desyr-pending-checkout-v1';
function pendingFor(cartId?: string): string | null {
  try { const value = JSON.parse(sessionStorage.getItem(pendingKey) || 'null'); return value?.cartId === cartId && /^[a-f0-9-]{36}$/i.test(value.requestId) ? value.requestId : null; } catch { return null; }
}
function rememberRequest(cartId: string, requestId: string) { try { sessionStorage.setItem(pendingKey, JSON.stringify({ cartId, requestId })); } catch { /* Retries remain safe within this view. */ } }
function forgetRequest() { try { sessionStorage.removeItem(pendingKey); } catch { /* Optional recovery metadata only. */ } }

export function CheckoutFlow({ onTitleChange, onBusyChange }: { onTitleChange: (title: string) => void; onBusyChange: (busy: boolean) => void }) {
  const shop = useShop();
  const [step, setStep] = useState<CheckoutStep>('bag');
  const [busy, setBusy] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [register, setRegister] = useState(false);
  const [addresses, setAddresses] = useState<DeliveryAddress[]>([]);
  const [address, setAddress] = useState<DeliveryAddress>(emptyAddress);
  const [area, setArea] = useState('');
  const [saveAddress, setSaveAddress] = useState(false);
  const [quote, setQuote] = useState<ServerCart | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const requestId = useRef<string>(crypto.randomUUID());
  const placingRef = useRef(false);
  const payloadRef = useRef<Record<string, unknown> | null>(null);
  const root = useRef<HTMLElement>(null);
  const previousUser = useRef(shop.user?.id);

  useEffect(() => {
    onTitleChange(stepTitles[step]);
    const frame = requestAnimationFrame(() => { root.current?.querySelector<HTMLElement>('[data-step-heading]')?.focus({ preventScroll: true }); root.current?.closest('.shop-panel-body')?.scrollTo({ top: 0 }); });
    return () => cancelAnimationFrame(frame);
  }, [step, onTitleChange]);
  useEffect(() => { onBusyChange(placing); return () => onBusyChange(false); }, [placing, onBusyChange]);
  useEffect(() => {
    if (previousUser.current !== undefined && previousUser.current !== shop.user?.id) {
      setAddress(emptyAddress); setArea(''); setEmail(''); setOrder(null); setQuote(null); setStep('bag'); setAccepted(false);
      payloadRef.current = null; setUncertain(false); requestId.current = crypto.randomUUID();
    }
    previousUser.current = shop.user?.id;
    if (!shop.user) { setAddresses([]); return; }
    let active = true;
    shop.request<{ addresses: DeliveryAddress[] }>('addresses/').then(data => { if (active) setAddresses(data.addresses); }).catch(() => { /* Manual address entry remains available. */ });
    return () => { active = false; };
  }, [shop.user?.id]);
  useEffect(() => {
    const pending = pendingFor(shop.cart?.id);
    if (!pending || !shop.connected || placingRef.current) return;
    requestId.current = pending;
    let active = true;
    shop.request<{ orders: CheckoutOrder[] }>('orders/').then(data => {
      const saved = data.orders.find(o => o.requestId === pending);
      if (active && saved && isSavedOrder(saved, pending)) { setOrder(saved); setStep('receipt'); forgetRequest(); }
    }).catch(() => { /* Keep the retry ID if the network is unavailable. */ });
    return () => { active = false; };
  }, [shop.cart?.id, shop.connected]);

  const run = async (operation: () => Promise<void>) => {
    if (busy || placingRef.current) return;
    setBusy(true); setMessage('');
    try { await operation(); } catch (e) { setMessage(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  };
  const go = (next: CheckoutStep) => { setMessage(''); setStep(next); };
  const begin = () => { if (shop.connected && shop.ordering) go(shop.user ? 'details' : 'identity'); };
  const deliveryAddress = (): DeliveryAddress => ({ ...address, line: address.line.trim() + (area.trim() ? ', ' + area.trim() : ''), name: address.name.trim(), phone: address.phone.trim(), city: address.city.trim(), postal_code: address.postal_code.trim(), country: 'BD' });
  const review = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      const digits = address.phone.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 15) throw Error('Enter a valid phone number with 8–15 digits.');
      if (![address.name, address.line, address.city].every(v => v.trim())) throw Error('Enter a recipient name, street address and city.');
      if (deliveryAddress().line.length > 300) throw Error('Shorten your street address and area to 300 characters.');
      const data = await shop.request<{ cart: ServerCart }>('cart/');
      if (!data.cart.lines.length) { go('bag'); throw Error('Your cart is empty. Add a piece before continuing.'); }
      if (data.cart.lines.some(line => !line.available)) { await shop.refresh(); go('bag'); throw Error('One of your pieces is unavailable in the requested quantity. Please review your bag.'); }
      if (saveAddress && shop.user) {
        const result = await shop.request<{ addresses: DeliveryAddress[] }>('addresses/', 'POST', { ...deliveryAddress(), id: address.id });
        setAddresses(result.addresses);
      }
      setQuote(data.cart); setAccepted(false); payloadRef.current = null; setUncertain(false); go('review');
    });
  };
  const placeOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (placingRef.current || !quote || !accepted || !shop.cart) return;
    placingRef.current = true; setPlacing(true); setMessage('');
    const payload = payloadRef.current || { requestId: requestId.current, email: shop.user?.email || email, address: deliveryAddress(), expectedTotal: quote.total, expectedVersion: quote.version };
    payloadRef.current = payload;
    rememberRequest(shop.cart.id, requestId.current);
    try {
      const data = await shop.request<{ order: CheckoutOrder }>('orders/', 'POST', payload);
      if (!isSavedOrder(data.order, requestId.current)) throw Error('The order response could not be verified.');
      setOrder(data.order); setStep('receipt'); forgetRequest(); payloadRef.current = null; setUncertain(false);
      requestId.current = crypto.randomUUID();
      placingRef.current = false; setPlacing(false);
      // Do not turn a successful order into an apparent failure if cart refresh fails.
      await shop.refresh().catch(() => setMessage('Your order is saved. The bag could not refresh; reopen it when your connection returns.'));
    } catch (e) {
      if (e instanceof ShopRequestError && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status)) {
        payloadRef.current = null; setAccepted(false); setUncertain(false); forgetRequest();
        await shop.request<{ cart: ServerCart }>('cart/').then(data => setQuote(data.cart)).catch(() => undefined);
        await shop.refresh().catch(() => undefined);
        setMessage(e.message + ' Review the latest details before trying again.');
      } else {
        setUncertain(true);
        setMessage('We could not confirm the response. Your order may already be saved. Use “Check order again” to retry safely with the same order request, or check Orders.');
      }
    } finally { placingRef.current = false; setPlacing(false); }
  };
  const summary = (cart: ServerCart, action?: ReactNode) => <aside className="checkout-summary"><h3>Your order</h3><div><span>Items</span><strong>{money(cart.subtotal)}</strong></div>{cart.shipments.map(shipment => <div className="checkout-shipping-row" key={shipment.brandId}><span>{shipment.brand} delivery<small>{shipment.note || 'Dispatch details will be confirmed by the studio.'}</small></span><strong>{money(shipment.fee)}</strong></div>)}<div className="checkout-grand-total"><span>TOTAL DUE</span><strong>{money(cart.total)}</strong></div><p>Cash on delivery</p><small>Different brands may arrive in separate parcels.</small>{action}</aside>;
  const labels = [{ step: 'bag', label: 'Cart' }, { step: 'details', label: 'Delivery' }, { step: 'review', label: 'Review' }, { step: 'receipt', label: 'Receipt' }] as const;
  return <section className={'checkout-flow checkout-flow--' + step} ref={root} aria-busy={placing}>
    <nav className="checkout-steps" aria-label="Checkout progress">{labels.map((item, index) => <span key={item.step} aria-current={(step === 'identity' ? 'details' : step) === item.step ? 'step' : undefined}><b>{index + 1}</b>{item.label}</span>)}</nav>
    {message && <p className="checkout-message" role="alert">{message}</p>}
    {placing && <p className="checkout-saving" role="status"><i />Checking availability and saving your order. Please keep this window open.</p>}
    {step === 'bag' && <>
      <h3 className="checkout-sr-heading" data-step-heading tabIndex={-1}>Review your cart</h3>
      {!shop.bag.length ? <div className="checkout-empty"><h3>Your next chapter starts with a piece.</h3><p>Choose a garment inside a magazine, select a size, then add it to your cart.</p><button className="shop-primary" onClick={shop.close}>Continue shopping →</button><button onClick={() => shop.open('orders')}>View existing orders</button></div> : <div className="checkout-columns checkout-bag-columns"><div className="checkout-bag-items">{shop.bag.map(item => {
        const product = shop.products.find(p => p.id === item.id);
        const line = shop.cart?.lines.find(l => l.productId === item.id && l.size === item.size && l.colour === item.colour);
        return <article className="checkout-bag-item" key={line?.id || item.id + item.size + item.colour}>
          {(line?.image || product?.image) && <img src={line?.image || product?.image} alt={line?.name || product?.name || 'Selected garment'} />}
          <div><small>{brandName(line?.brandId || product?.brandId || '')}</small><h3>{line?.name || product?.name || 'Unavailable item'}</h3><p>Size {item.size}{item.colour ? ' · ' + item.colour : ''}</p>
            <div className="checkout-item-bottom"><div className="checkout-quantity"><button aria-label={'Decrease quantity of ' + (line?.name || product?.name)} disabled={!line || busy || item.quantity <= 1} onClick={() => line && run(() => shop.changeQuantity(line.variantId, item.quantity - 1))}>−</button><output aria-label="Item quantity">{item.quantity}</output><button aria-label={'Increase quantity of ' + (line?.name || product?.name)} disabled={!line || busy || item.quantity >= Math.min(99, line.stock)} onClick={() => line && run(() => shop.changeQuantity(line.variantId, item.quantity + 1))}>+</button></div><strong>{line ? money(Number(line.price) * item.quantity) : product?.price}</strong></div>
            {line && !line.available && <p className="checkout-stock-error">This piece is unavailable in the requested quantity.</p>}<button className="checkout-text-button" disabled={busy} onClick={() => run(() => shop.removeItem(item.id, item.size, item.colour))}>Remove item</button>
          </div>
        </article>;
      })}<button className="checkout-text-button" onClick={shop.close}>← Continue shopping</button></div>{shop.cart ? summary(shop.cart, <><button className="shop-primary" disabled={!shop.connected || !shop.ordering || busy || shop.cart.lines.some(l => !l.available)} onClick={begin}>Continue to checkout →</button>{!shop.ordering && <p>DESYR ordering is not open yet.</p>}</>) : <aside className="checkout-summary"><h3>Saved on this device</h3><p>A connected DESYR server is required for checkout. No order or payment has been created.</p></aside>}</div>}
    </>}
    {step === 'identity' && <>
      <h3 className="checkout-sr-heading" data-step-heading tabIndex={-1}>Continue as a guest or sign in</h3>
      <div className="checkout-columns checkout-identity"><section><span className="checkout-eyebrow">NEW HERE?</span><h3>Continue as a guest</h3><p>No account needed. Enter your details and place your order.</p><form onSubmit={e => { e.preventDefault(); go('details'); }}><label>Email<input name="guestEmail" type="email" autoComplete="email" maxLength={254} required value={email} onChange={e => setEmail(e.target.value)} /></label><button className="shop-primary" disabled={busy}>Continue as guest →</button></form><small>Your order can be tracked in this browser.</small></section><section><span className="checkout-eyebrow">YOUR PERSONAL EDIT</span><h3>{register ? 'Create your account' : 'Already have an account?'}</h3><p>Use saved addresses and keep your orders together.</p><form onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); void run(async () => { await shop.authenticate(register, { email: authEmail, password: String(form.get('password')), ...(register ? { name: String(form.get('name')) } : {}) }); go('details'); }); }}>{register && <label>Your name<input name="name" required maxLength={120} autoComplete="name" /></label>}<label>Email<input name="authEmail" type="email" autoComplete="username" maxLength={254} required value={authEmail} onChange={e => setAuthEmail(e.target.value)} /></label><label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required maxLength={128} /></label><button disabled={busy}>{register ? 'Create account →' : 'Sign in →'}</button></form><div className="checkout-auth-links"><button className="checkout-text-button" onClick={() => shop.open('account')}>Forgot password?</button><button className="checkout-text-button" onClick={() => setRegister(!register)}>{register ? 'Sign in instead' : 'Create an account'}</button></div></section></div><button className="checkout-text-button" onClick={() => go('bag')}>← Back to bag</button>
    </>}
    {step === 'details' && <>
      <h3 className="checkout-sr-heading" data-step-heading tabIndex={-1}>Delivery details</h3>
      <form className="checkout-columns checkout-details-form" onSubmit={review}>
        <section><span className="checkout-eyebrow">CONTACT</span><label>Email<input name="contactEmail" type="email" required maxLength={254} autoComplete="email" readOnly={!!shop.user} value={shop.user?.email || email} onChange={e => setEmail(e.target.value)} /></label>
          {shop.user && addresses.length > 0 && <label>Saved address<select aria-label="Choose a saved delivery address" onChange={e => { setAddress(addresses.find(a => a.id === Number(e.target.value)) || { ...emptyAddress, name: shop.user?.name || '' }); setArea(''); }}><option value="">Enter a new address</option>{addresses.map(a => <option key={a.id} value={a.id}>{a.name} / {a.city}</option>)}</select></label>}
          <h3>Delivery address</h3><div className="checkout-address-grid">
            <label>Full name<input name="recipientName" required autoComplete="name" maxLength={120} value={address.name} onChange={e => setAddress({ ...address, name: e.target.value })} /></label>
            <label>Phone<input name="phone" type="tel" required autoComplete="tel" maxLength={30} value={address.phone} onChange={e => setAddress({ ...address, phone: e.target.value })} /></label>
            <label className="checkout-address-wide">Street address<input name="street" required autoComplete="street-address" maxLength={230} value={address.line} onChange={e => setAddress({ ...address, line: e.target.value })} /></label>
            <label>Area (optional)<input name="area" autoComplete="address-level3" maxLength={60} value={area} onChange={e => setArea(e.target.value)} /></label>
            <label>City / district<input name="city" required autoComplete="address-level2" maxLength={100} value={address.city} onChange={e => setAddress({ ...address, city: e.target.value })} /></label>
            <label>Postal code (optional)<input name="postalCode" autoComplete="postal-code" maxLength={20} value={address.postal_code} onChange={e => setAddress({ ...address, postal_code: e.target.value })} /></label>
            <label>Country<input value="Bangladesh" readOnly aria-label="Delivery country: Bangladesh" /></label>
          </div><label className="shop-check"><input type="checkbox" checked={saveAddress && !!shop.user} disabled={!shop.user} onChange={e => setSaveAddress(e.target.checked)} />Save this address to my account{!shop.user && <small> — Sign in to save addresses</small>}</label><button type="button" className="checkout-text-button" disabled={busy} onClick={() => go(shop.user ? 'bag' : 'identity')}>← Back</button>
        </section>
        <aside>{shop.cart && <><h3>Your pieces</h3><div className="checkout-mini-items">{shop.cart.lines.map(line => <article key={line.id}>{line.image && <img src={line.image} alt={line.name} />}<div><small>{brandName(line.brandId)}</small><p>{line.name}</p><span>{line.size} × {line.quantity}</span></div><strong>{money(Number(line.price) * line.quantity)}</strong></article>)}</div><div className="checkout-summary checkout-details-summary"><div><span>Items</span><strong>{money(shop.cart.subtotal)}</strong></div><div><span>Delivery</span><strong>{money(shop.cart.shipping)}</strong></div><div className="checkout-grand-total"><span>TOTAL</span><strong>{money(shop.cart.total)}</strong></div><p>Cash on delivery</p></div></>}<button className="shop-primary" disabled={busy || !shop.connected}>Continue to order review →</button></aside>
      </form>
    </>}
    {step === 'review' && quote && <>
      <h3 className="checkout-sr-heading" data-step-heading tabIndex={-1}>Review and place your order</h3>
      <form className="checkout-columns checkout-review-form" onSubmit={placeOrder}>
        <section><div className="checkout-section-heading"><h3>Your pieces</h3><button type="button" className="checkout-text-button" disabled={placing || uncertain} onClick={() => go('bag')}>Edit</button></div><div className="checkout-mini-items">{quote.lines.map(line => <article key={line.id}>{line.image && <img src={line.image} alt={line.name} />}<div><small>{brandName(line.brandId)}</small><p>{line.name}</p><span>{line.size} · Qty {line.quantity}{line.colour ? ' · ' + line.colour : ''}</span></div><strong>{money(Number(line.price) * line.quantity)}</strong></article>)}</div><div className="checkout-section-heading"><h3>Deliver to</h3><button type="button" className="checkout-text-button" disabled={placing || uncertain} onClick={() => go('details')}>Edit</button></div><address>{deliveryAddress().name}<br />{deliveryAddress().line}<br />{address.city} {address.postal_code}, Bangladesh<br />{address.phone}<br />{shop.user?.email || email}</address></section>
        <section>{summary(quote)}<div className="checkout-cod"><strong>CASH ON DELIVERY</strong><p>Pay when your order arrives. No online payment is taken.</p></div><p className="checkout-terms">Different brands may dispatch separately. Cancel before shipment; request a return within {shop.returnDays} days of delivery, subject to review.</p><label className="shop-check"><input name="acceptOrder" type="checkbox" required checked={accepted} disabled={placing || uncertain} onChange={e => setAccepted(e.target.checked)} />I have checked my items, address, total and order terms.</label><button className="shop-primary checkout-place-order" disabled={placing || !accepted || !shop.connected || !quote.lines.length || quote.lines.some(l => !l.available)}>{placing ? 'Saving your order…' : uncertain ? 'Check order again →' : 'Place order · ' + money(quote.total) + ' →'}</button><small>We check availability and save your order before printing the receipt.</small>{uncertain && <button type="button" className="checkout-text-button" onClick={() => shop.open('orders')}>Check existing orders</button>}</section>
      </form>
    </>}
    {step === 'receipt' && order && <><h3 className="checkout-sr-heading" data-step-heading tabIndex={-1}>Order {receiptNumber(order)} saved</h3><ReceiptPrinter order={order} onTrack={() => shop.open('orders')} onContinue={shop.close} /></>}
  </section>;
}
