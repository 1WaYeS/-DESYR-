import { AdminDashboard } from './AdminDashboard';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckoutFlow } from './CheckoutFlow';
import { ReceiptPrinter } from './ReceiptPrinter';
import type { CheckoutOrder } from './checkout-types';
import { BRANDS } from '../../data/brands';
import { money, useShop, useShopBrands, type ShopProduct, type ShopView } from './ShopContext';
type Address = {
    id?: number;
    name: string;
    phone: string;
    line: string;
    city: string;
    postal_code: string;
    country: string;
};
type Order = CheckoutOrder;
type Ticket = {
    id: number;
    subject: string;
    message: string;
    reply: string;
    status: string;
};
type Message = {
    id: number;
    title: string;
    body: string;
};
const emptyAddress: Address = { name: '', phone: '', line: '', city: '', postal_code: '', country: 'BD' };
const fields = (event: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string, string>;
function Input({ name, label, type = 'text', required = true, defaultValue = '' }: {
    name: string;
    label: string;
    type?: string;
    required?: boolean;
    defaultValue?: string;
}) { return <label>{label}<input name={name} type={type} required={required} defaultValue={defaultValue} maxLength={name === 'password' ? 128 : 300}/></label>; }
function AddressFields({ value, onChange }: {
    value: Address;
    onChange: (a: Address) => void;
}) { return <div className="shop-address-grid">{(['name', 'phone', 'line', 'city', 'postal_code'] as const).map(key => <label key={key}>{({ name: 'Recipient name', phone: 'Phone', line: 'Street address', city: 'City / district', postal_code: 'Postal code (optional)' })[key]}<input required={key !== 'postal_code'} value={value[key]} onChange={e => onChange({ ...value, [key]: e.target.value })} maxLength={key === 'line' ? 300 : 120} autoComplete={key === 'phone' ? 'tel' : key === 'line' ? 'street-address' : key === 'postal_code' ? 'postal-code' : key === 'city' ? 'address-level2' : 'name'}/></label>)}<p>Delivery within Bangladesh.</p></div>; }
export function ShopHeaderActions() { const s = useShop(); return <div className="shop-header-actions"><button className="shop-account-entry" onClick={() => s.open('account')}>My Account</button><button className="shop-admin-entry" onClick={() => s.open('admin')}>Admin</button><button onClick={() => s.open('cart')} aria-label={`Shopping bag, ${s.bag.reduce((n, p) => n + p.quantity, 0)} items`}>Cart <span>{s.bag.reduce((n, p) => n + p.quantity, 0)}</span></button></div>; }
export function ShopMagazineAccount() { const s = useShop(); return <button className="shop-magazine-account" onClick={() => s.open('account')} aria-label="Open customer account">My Account</button>; }
export function ShopMagazineCart() {
    const s = useShop();
    const count = s.bag.reduce((total, item) => total + item.quantity, 0);
    return <button className="magazine-cart" onClick={() => s.open('cart')} aria-expanded={s.view === 'cart'} aria-label={`Open cart, ${count} items`} title="View cart and checkout"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h18l-2 12H5L3 8Z"/><path d="m8 8 4-6 4 6M9 12v4m6-4v4"/></svg><span className="magazine-cart-label">Cart</span><span className="magazine-cart-count" aria-hidden="true">({count})</span></button>;
}
export function ShopLayer() {
    const s = useShop();
    const panel = useRef<HTMLDivElement>(null);
    const closeButton = useRef<HTMLButtonElement>(null);
    const brands = useShopBrands();
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);
    const [register, setRegister] = useState(false);
    const [query, setQuery] = useState('');
    const [brand, setBrand] = useState('');
    const [category, setCategory] = useState('');
    const [size, setSize] = useState('');
    const [colour, setColour] = useState('');
    const [maxPrice, setMaxPrice] = useState('');
    const [addresses, setAddresses] = useState<Address[]>([]);
    const [address, setAddress] = useState<Address>(emptyAddress);
    const [orders, setOrders] = useState<Order[]>([]);
    const [tickets, setTickets] = useState<Ticket[]>([]);
    const [messages, setMessages] = useState<Message[]>([]);
    const [profile, setProfile] = useState<{
        phone: string;
        newsletter: boolean;
        fitPreferences: {
            fit?: string;
        };
    } | null>(null);

    const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
    const [checkoutTitle, setCheckoutTitle] = useState('Your cart');
    const [checkoutBusy, setCheckoutBusy] = useState(false);
    const checkoutBusyRef = useRef(false);
    checkoutBusyRef.current = checkoutBusy;
    const view = s.view;
    useEffect(() => { setAddresses([]); setOrders([]); setTickets([]); setMessages([]); setProfile(null); setReceiptOrder(null); }, [s.user?.id]);
    const act = async (fn: () => Promise<void>) => { if (busy)
        return; setBusy(true); setNotice(''); try {
        await fn();
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : 'Please try again.');
    }
    finally {
        setBusy(false);
    } };
    useEffect(() => {
        if (!view)
            return;
        setNotice('');
        setReceiptOrder(null);
        setAddress(emptyAddress);
        if (!s.connected)
            return;
        let active = true;
        (async () => {
            if (view === 'cart') {
                await s.refresh();
                if (s.user) {
                    const data = await s.request<{
                        addresses: Address[];
                    }>('addresses/');
                    if (active)
                        setAddresses(data.addresses);
                }
            }
            if (view === 'orders') {
                const data = await s.request<{
                    orders: Order[];
                }>('orders/');
                if (active)
                    setOrders(data.orders);
            }
            if (view === 'account' && s.user) {
                const [p, a] = await Promise.all([s.request<NonNullable<typeof profile>>('profile/'), s.request<{
                        addresses: Address[];
                    }>('addresses/')]);
                if (active) {
                    setProfile(p);
                    setAddresses(a.addresses);
                }
            }
            if (view === 'support' && s.user) {
                const data = await s.request<{
                    tickets: Ticket[];
                }>('support/');
                if (active)
                    setTickets(data.tickets);
            }
            if (view === 'notifications' && s.user) {
                const data = await s.request<{
                    messages: Message[];
                }>('notifications/');
                if (active)
                    setMessages(data.messages);
            }

        })().catch(e => { if (active)
            setNotice(e.message); });
        return () => { active = false; };
    }, [view, s.user?.id, s.connected]);
    useEffect(() => {
        if (!view)
            return;
        const previous = document.activeElement as HTMLElement | null;
        const before = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        closeButton.current?.focus();
        const handle = (e: KeyboardEvent) => { if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (!checkoutBusyRef.current) s.close();
        } if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            e.stopPropagation(); if (e.key === 'Tab') {
            const elements = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input,select,textarea') || []).filter(el => el.getClientRects().length);
            const first = elements[0], last = elements[elements.length - 1];
            if (e.shiftKey && (document.activeElement === first || !panel.current?.contains(document.activeElement))) {
                e.preventDefault();
                last?.focus();
            }
            else if (!e.shiftKey && (document.activeElement === last || !panel.current?.contains(document.activeElement))) {
                e.preventDefault();
                first?.focus();
            }
        } };
        document.addEventListener('keydown', handle, true);
        return () => { document.body.style.overflow = before; document.removeEventListener('keydown', handle, true); previous?.focus({ preventScroll: true }); };
    }, [!!view]);
    if (!view)
        return null;
    const tabs: {
        id: NonNullable<ShopView>;
        label: string;
    }[] = [{ id: 'account', label: 'My profile' }, { id: 'cart', label: 'Cart' }, { id: 'wishlist', label: 'Wishlist' }, { id: 'orders', label: 'My orders' }, { id: 'notifications', label: 'Order updates' }, { id: 'support', label: 'Help' }];
    const title = view === 'cart' ? checkoutTitle : receiptOrder ? 'Your order receipt' : tabs.find(t => t.id === view)?.label || 'DESYR';
    const needsAccount = ['wishlist', 'support', 'notifications'].includes(view) && !s.user;
    const available = s.products.filter(p => (!query || (p.name + ' ' + p.description).toLowerCase().includes(query.toLowerCase())) && (!brand || p.brandId === brand) && (!category || p.category === category) && (!size || p.sizes.includes(size)) && (!colour || ((p.colour || '') + ' ' + (p.variants || []).map(v => v.colour).join(' ')).toLowerCase().includes(colour.toLowerCase())) && (!maxPrice || Number(p.price.replace(/[^\d.]/g, '')) <= Number(maxPrice)));
    const cards = (items: ShopProduct[]) => items.length ? <div className="shop-cards">{items.map(p => <article key={p.id}><button className="shop-card-image" onClick={() => s.navigateProduct(p)}><img src={p.image} alt={p.name} loading="lazy"/></button><small>{BRANDS.find(b => b.id === p.brandId)?.name}</small><h3>{p.name}</h3><p>{p.price}</p><button onClick={() => s.navigateProduct(p)}>View item details →</button><button aria-label={'Save ' + p.name} onClick={() => act(() => s.toggleWish(p.id))}>{s.wishlist.some(w => w.id === p.id) ? '♥ Saved' : '♡ Save'}</button></article>)}</div> : <p className="shop-empty">No pieces here yet. Try another filter or explore the magazines.</p>;
    const submitAuth = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const data = fields(e); void act(async () => { await s.authenticate(register, data); setNotice(register ? 'Account created. Check your email to confirm your address.' : 'Welcome back.'); }); };
    const tokenRoute = location.hash.match(/^#\/account\/(verify|reset)\?token=(.+)$/);
    let content: ReactNode;
    if (receiptOrder && view === 'orders')
        content = <><button className="checkout-text-button" onClick={() => setReceiptOrder(null)}>← Back to orders</button><ReceiptPrinter order={receiptOrder} animate={false} onTrack={() => setReceiptOrder(null)} onContinue={s.close}/></>;
    else if (needsAccount)
        content = <div className="shop-empty"><h3>Your own corner of DESYR.</h3><p>Sign in to save pieces, manage preferences and contact our studio.</p><button className="shop-primary" onClick={() => s.open('account')}>Sign in / Create account</button></div>;
    else if (view === 'search')
        content = <><p>Find a piece, then return to its magazine.</p><div className="shop-filters"><label>Search<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Shacket, polo, festive…"/></label><label>Brand<select value={brand} onChange={e => { setBrand(e.target.value); setCategory(''); }}><option value="">All brands</option>{BRANDS.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Category<select value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>{brands.filter(b => !brand || b.id === brand).flatMap(b => b.categories.map(c => <option key={b.id + c.slug} value={c.slug}>{c.title}</option>))}</select></label><label>Size<select value={size} onChange={e => setSize(e.target.value)}><option value="">Any size</option>{Array.from(new Set(s.products.flatMap(p => p.sizes))).map(v => <option key={v}>{v}</option>)}</select></label><label>Colour<input value={colour} onChange={e => setColour(e.target.value)} placeholder="Any colour"/></label><label>Maximum price (BDT)<input type="number" min="0" value={maxPrice} onChange={e => setMaxPrice(e.target.value)}/></label></div><p>{available.length} pieces</p>{cards(available)}</>;
    else if (view === 'wishlist')
        content = cards(s.wishlist);
    else if (view === 'account')
        content = tokenRoute ? <form onSubmit={e => { e.preventDefault(); const data = fields(e); void act(async () => { const r = await s.request<{
            message: string;
        }>('auth/' + tokenRoute[1] + '/', 'POST', { token: decodeURIComponent(tokenRoute[2]), ...data }); setNotice(r.message); history.replaceState({}, '', '#/'); await s.refresh(); }); }}><h3>{tokenRoute[1] === 'verify' ? 'Confirm your email' : 'Choose a new password'}</h3>{tokenRoute[1] === 'reset' && <Input name="password" label="New password" type="password"/>}<button className="shop-primary" disabled={busy}>Continue</button></form> : s.user ? <div className="shop-account-grid"><section><h3>{s.user.name || 'Your profile'}</h3><p>{s.user.email} · {s.user.emailVerified ? 'Email confirmed' : 'Email not confirmed'}</p>{!s.user.emailVerified && <button onClick={() => act(async () => { const r = await s.request<{
            message: string;
        }>('auth/verify/', 'POST', {}); setNotice(r.message); })}>Send confirmation link</button>}<form key={s.user.id + String(!!profile)} onSubmit={e => { e.preventDefault(); const data = fields(e); void act(async () => { await s.request('profile/', 'POST', { name: data.name, phone: data.phone, newsletter: data.newsletter === 'on', fitPreferences: data.fit ? { fit: data.fit } : {} }); await s.refresh(); setNotice('Profile saved.'); }); }}><Input name="name" label="Name" defaultValue={s.user.name}/><Input name="phone" label="Phone (optional)" required={false} defaultValue={profile?.phone}/><label>Preferred fit (optional)<select name="fit" defaultValue={profile?.fitPreferences.fit || ''}><option value="">Do not save a fit preference</option><option value="snug">Snug</option><option value="regular">Regular</option><option value="loose">Loose</option></select></label><label className="shop-check"><input type="checkbox" name="newsletter" defaultChecked={profile?.newsletter}/>Email me collection news when available</label><button className="shop-primary" disabled={busy}>Save profile changes</button></form><button onClick={() => act(async () => { await s.signOut(); setRegister(false); })}>Sign out</button></section><section><h3>Delivery addresses</h3>{addresses.map(a => <article className="shop-address" key={a.id}><strong>{a.name}</strong><p>{a.line}, {a.city}<br />{a.phone}</p><button onClick={() => setAddress(a)}>Edit</button><button onClick={() => act(async () => { const r = await s.request<{
            addresses: Address[];
        }>('addresses/', 'DELETE', { id: a.id }); setAddresses(r.addresses); })}>Delete</button></article>)}<form onSubmit={e => { e.preventDefault(); void act(async () => { const r = await s.request<{
            addresses: Address[];
        }>('addresses/', 'POST', address); setAddresses(r.addresses); setAddress(emptyAddress); setNotice('Address saved.'); }); }}><AddressFields value={address} onChange={setAddress}/><button className="shop-primary" disabled={busy}>{address.id ? 'Update' : 'Save'} delivery address</button></form></section></div> : <div className="shop-auth"><h3>{register ? 'Begin your DESYR story.' : 'Welcome back.'}</h3><form onSubmit={submitAuth}>{register && <Input name="name" label="Your name"/>}<Input name="email" label="Email" type="email"/><Input name="password" label="Password" type="password"/>{register && <small>Use at least 8 characters. Avoid common or all-number passwords.</small>}<button className="shop-primary" disabled={busy || !s.connected}>{register ? 'Create account' : 'Sign in'}</button></form><button onClick={() => setRegister(!register)}>{register ? 'Already have an account? Sign in' : 'New to DESYR? Create account'}</button><details><summary>Forgot your password?</summary><form onSubmit={e => { e.preventDefault(); const data = fields(e); void act(async () => { const r = await s.request<{
            message: string;
        }>('auth/reset/', 'POST', data); setNotice(r.message); }); }}><Input name="email" label="Account email" type="email"/><button disabled={busy}>Send reset link</button></form></details></div>;
    else if (view === 'cart')
        content = <CheckoutFlow onTitleChange={setCheckoutTitle} onBusyChange={setCheckoutBusy}/>;
    else if (view === 'orders')
        content = <><p>{s.user ? 'Orders linked to your account.' : 'Guest orders placed in this browser. Sign in before checkout to track orders across devices.'}</p>{orders.length ? orders.map(o => <article className="shop-order" key={o.id}><header><h3>Order {o.id.slice(0, 8).toUpperCase()}</h3><span>{o.status}</span></header><small>{new Date(o.createdAt).toLocaleString()} · {o.id}</small>{o.items.map((i, n) => <p key={n}>{i.name} / {i.size} / {i.colour} × {i.quantity}</p>)}<p><strong>{money(o.total)}</strong> · Cash on delivery · {o.paymentStatus === 'COLLECTED' ? 'Cash collection recorded' : 'Payment ' + o.paymentStatus.toLowerCase()}</p><button onClick={() => setReceiptOrder(o)}>View order &amp; receipt</button>{o.shipments.map(p => <p key={p.brand_id}>{BRANDS.find(b => b.id === p.brand_id)?.name}: {p.status.toLowerCase()} {p.tracking_number}{p.tracking_url && /^https:\/\//.test(p.tracking_url) && <> · <a href={p.tracking_url} target="_blank" rel="noopener noreferrer">Track parcel ↗</a></>}</p>)}{['PLACED', 'CONFIRMED'].includes(o.status) && <button disabled={busy} onClick={() => act(async () => { await s.request('orders/' + o.id + '/', 'POST', { action: 'cancel' }); setOrders((await s.request<{
            orders: Order[];
        }>('orders/')).orders); await s.refresh(); setNotice('Order cancelled.'); })}>Cancel order</button>}{o.return ? <p>Return request: {o.return.status}. {o.return.note}</p> : o.status === 'DELIVERED' && <form onSubmit={e => { e.preventDefault(); const data = fields(e); void act(async () => { await s.request('orders/' + o.id + '/', 'POST', { action: 'return', reason: data.reason }); setOrders((await s.request<{
            orders: Order[];
        }>('orders/')).orders); }); }}><Input name="reason" label="Reason for requesting a return"/><button disabled={busy}>Request return</button></form>}</article>) : <p className="shop-empty">No orders yet.</p>}</>;
    else if (view === 'support')
        content = <div className="shop-account-grid"><form onSubmit={e => { e.preventDefault(); const data = fields(e); void act(async () => { const r = await s.request<{
            tickets: Ticket[];
        }>('support/', 'POST', data); setTickets(r.tickets); setNotice('Your enquiry was sent to the studio.'); }); }}><h3>Ask the studio</h3><Input name="subject" label="Subject"/><Input name="orderId" label="Order ID (optional)" required={false}/><label>Your message<textarea name="message" required maxLength={4000}/></label><button className="shop-primary" disabled={busy}>Send message to support</button></form><section><h3>Your enquiries</h3>{tickets.map(t => <article className="shop-order" key={t.id}><h3>{t.subject}</h3><small>{t.status}</small><p>{t.message}</p>{t.reply && <blockquote>{t.reply}</blockquote>}</article>)}</section></div>;
    else if (view === 'notifications')
        content = messages.length ? messages.map(m => <article className="shop-order" key={m.id}><h3>{m.title}</h3><p style={{ whiteSpace: 'pre-line' }}>{m.body}</p></article>) : <p className="shop-empty">Order updates will appear here.</p>;
    else
        content = <AdminDashboard/>;
    const isAdmin = view === 'admin';
    return createPortal(<div className={`commerce-overlay ${isAdmin ? 'commerce-overlay--admin' : 'commerce-overlay--customer'}`}>
      <div className="shop-scrim" onClick={() => { if (!checkoutBusy) s.close(); }} aria-hidden="true"/>
      <div className={`shop-panel ${isAdmin ? 'shop-panel--admin' : 'shop-panel--customer'}`} role="dialog" aria-modal="true" aria-labelledby="shop-title" ref={panel}>
        {isAdmin ? <header className="shop-panel-header admin-panel-header">
          <div><span>DESYR / ADMINISTRATION</span><h2 id="shop-title">Admin</h2></div>
          <button ref={closeButton} onClick={s.close} aria-label="Close administration"><span aria-hidden="true">×</span> Back to website</button>
        </header> : <header className="shop-panel-header customer-panel-header">
          <div><span>DESYR / YOUR CUSTOMER ACCOUNT</span><h2 id="shop-title">My Account</h2></div>
          <button ref={closeButton} disabled={checkoutBusy} onClick={s.close} aria-label="Close shopping panel"><span aria-hidden="true">×</span> Close &amp; return to magazine</button>
        </header>}
        {!isAdmin && <nav aria-label="Customer navigation">{tabs.map(t => <button key={t.id} disabled={checkoutBusy} aria-current={view === t.id ? 'page' : undefined} onClick={() => s.open(t.id)}>{t.label}</button>)}</nav>}
        <div className="shop-panel-body">
          {!isAdmin && view !== 'account' && <h3 className="customer-section-title">{title}</h3>}
          {s.loading && <p>Connecting to the studio…</p>}
          {!s.connected && <p className="shop-connection">{isAdmin ? 'The administration server is not connected. Start the DESYR backend to sign in.' : s.configured ? 'The shop server is not connected. Account and checkout actions are unavailable.' : 'Browsing mode. Accounts and checkout need a connected DESYR server.'}</p>}
          {s.connected && s.emailMode === 'console' && !isAdmin && <p className={view === 'cart' ? 'shop-connection checkout-demo-note' : 'shop-connection'}>{view === 'cart' ? 'Demo checkout · No real delivery or cash collection.' : 'Sample data environment. Orders and email confirmations are for demonstration.'}</p>}
          {!isAdmin && (notice || s.error) && <p className="shop-notice" role="status">{notice || s.error}</p>}
          {!isAdmin && busy && <p role="status">Saving…</p>}
          {content}
        </div>
        <footer>{isAdmin ? <>DESYR · Administration<span>Orders, inventory and store management</span></> : <>DESYR · Wear the story.<span>Need help? Use the Help tab.</span></>}</footer>
      </div>
    </div>, document.body);
}
