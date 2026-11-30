import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SHOPPING_CATALOG, type ShoppingProduct } from '../../data/shopping-catalog';
import { BRANDS } from '../../data/brands';
import { csrfTokenForRequest } from '../../shared/csrf';
import './shop.css';
export type ShopVariant = {
    id: number;
    size: string;
    colour: string;
    stock: number;
};
export type ShopProduct = ShoppingProduct & {
    brandId: string;
    category: string;
    orderEnabled?: boolean;
    variants?: ShopVariant[];
    sizeChart?: unknown;
    pairings?: string[];
};
export type Customer = {
    id: number;
    name: string;
    email: string;
    username: string;
    emailVerified: boolean;
    staff: boolean;
    preferredFit?: 'snug' | 'regular' | 'loose';
};
export type BagItem = {
    id: string;
    size: string;
    quantity: number;
    colour?: string;
};
export type CartLine = {
    id: number;
    variantId: number;
    productId: string;
    name: string;
    image: string;
    size: string;
    colour: string;
    quantity: number;
    price: string;
    stock: number;
    available: boolean;
    brandId: string;
};
export type ServerCart = {
    id: string;
    version: string;
    lines: CartLine[];
    subtotal: string;
    shipping: string;
    total: string;
    shipments: {
        brandId: string;
        brand: string;
        fee: string;
        note: string;
    }[];
};
export type ShopView = 'search' | 'account' | 'wishlist' | 'cart' | 'orders' | 'support' | 'notifications' | 'admin' | null;
const API = (import.meta.env.VITE_SHOP_API_URL || (import.meta.env.DEV ? '/api/shop' : '')).replace(/\/$/, '');
const KEY = 'desyr-selection-bag-v2';
const initialProducts: ShopProduct[] = Object.entries(SHOPPING_CATALOG).flatMap(([key, items]) => items.map(p => ({ ...p, brandId: key.split('/')[0], category: key.split('/')[1] })));
const validBag = (raw: unknown): BagItem[] => Array.isArray(raw) ? raw.filter((p): p is BagItem => !!p && typeof p.id === 'string' && typeof p.size === 'string' && Number.isInteger(p.quantity) && p.quantity > 0 && p.quantity <= 99 && initialProducts.some(item => item.id === p.id)) : [];
function savedBag(): BagItem[] {
    try {
        if (localStorage.getItem(KEY))
            return validBag(JSON.parse(localStorage.getItem(KEY)!));
        const bag: BagItem[] = [];
        for (const brand of BRANDS)
            for (const item of validBag(JSON.parse(localStorage.getItem(brand.id + '-selection-bag') || '[]'))) {
                const old = bag.find(p => p.id === item.id && p.size === item.size);
                if (old)
                    old.quantity = Math.min(99, old.quantity + item.quantity);
                else
                    bag.push(item);
            }
        return bag;
    }
    catch {
        return [];
    }
}
type Context = {
    products: ShopProduct[];
    connected: boolean;
    configured: boolean;
    loading: boolean;
    user: Customer | null;
    ordering: boolean;
    emailMode: string;
    returnDays: number;
    view: ShopView;
    open: (view: ShopView) => void;
    close: () => void;
    error: string;
    clearError: () => void;
    request: <T>(path: string, method?: string, data?: unknown) => Promise<T>;
    refresh: () => Promise<void>;
    authenticate: (register: boolean, data: Record<string, string>) => Promise<void>;
    signOut: () => Promise<void>;
    cart: ServerCart | null;
    bag: BagItem[];
    addItem: (id: string, size: string, quantity: number, colour?: string) => Promise<void>;
    removeItem: (id: string, size: string, colour?: string) => Promise<void>;
    changeQuantity: (variantId: number, quantity: number) => Promise<void>;
    wishlist: ShopProduct[];
    toggleWish: (id: string) => Promise<void>;
    navigateProduct: (p: ShopProduct) => void;
    collections: {
        brand_id: string;
        slug: string;
        title: string;
        editorial: string;
    }[];
};
const ShopContext = createContext<Context | null>(null);
export class ShopRequestError extends Error {
    constructor(message: string, public readonly status: number) { super(message); this.name = 'ShopRequestError'; }
}
export const money = (value: string | number) => '৳ ' + Number(value).toLocaleString('en-BD', { maximumFractionDigits: 2 });
export function ShopProvider({ children }: {
    children: ReactNode;
}) {
    const [products, setProducts] = useState(initialProducts);
    const [connected, setConnected] = useState(false);
    const [loading, setLoading] = useState(!!API);
    const [user, setUser] = useState<Customer | null>(null);
    const [ordering, setOrdering] = useState(false);
    const [emailMode, setEmailMode] = useState('');
    const [returnDays, setReturnDays] = useState(7);
    const [view, setView] = useState<ShopView>(location.hash.startsWith('#/account/') ? 'account' : null);
    const [error, setError] = useState('');
    const [cart, setCart] = useState<ServerCart | null>(null);
    const [localBag, setLocalBag] = useState(savedBag);
    const [wishlist, setWishlist] = useState<ShopProduct[]>([]);
    const [collections, setCollections] = useState<Context['collections']>([]);
    const csrf = useRef('');
    const request = useCallback(async <T,>(path: string, method = 'GET', data?: unknown): Promise<T> => {
        if (!API)
            throw Error('Accounts and checkout need the DESYR server. You can still browse and save a selection on this device.');
        const response = await fetch(API + '/' + path, { method, credentials: 'include', headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-CSRFToken': csrfTokenForRequest(API, csrf.current) }, body: data === undefined ? undefined : JSON.stringify(data) });
        const body = await response.json().catch(() => ({ error: response.status === 403 ? 'Your session security check failed. Refresh the page and try again.' : 'DESYR server returned an unexpected response.' }));
        if (response.status === 401) {
            setUser(null);
            setWishlist([]);
            setCart(null);
        }
        if (!response.ok)
            throw new ShopRequestError(body.error || 'The request could not be completed.', response.status);
        return body as T;
    }, []);
    const mapProduct = (p: ShopProduct & {
        price: string;
    }): ShopProduct => ({ ...p, price: money(p.price), sourceChecked: 'Server catalog' });
    const refresh = useCallback(async () => {
        const session = await request<{
            csrfToken: string;
            user: Customer | null;
            orderingEnabled: boolean;
            emailMode: string;
            returnDays: number;
        }>('session/');
        csrf.current = session.csrfToken;
        setUser(session.user);
        setOrdering(session.orderingEnabled);
        setEmailMode(session.emailMode);
        setReturnDays(session.returnDays);
        const [catalog, bag] = await Promise.all([request<{
                products: ShopProduct[];
                collections: Context['collections'];
            }>('catalog/'), request<{
                cart: ServerCart;
            }>('cart/')]);
        setProducts(catalog.products.map(mapProduct));
        setCollections(catalog.collections);
        setCart(bag.cart);
        setConnected(true);
        if (session.user) {
            const wishes = await request<{
                products: ShopProduct[];
            }>('wishlist/');
            setWishlist(wishes.products.map(mapProduct));
        }
        else
            setWishlist([]);
    }, [request]);
    useEffect(() => { if (API)
        refresh().catch(() => setError('The shop server is unavailable. Browsing remains available; accounts and checkout cannot be used until it reconnects.')).finally(() => setLoading(false)); }, [refresh]);
    useEffect(() => { try {
        localStorage.setItem(KEY, JSON.stringify(localBag));
    }
    catch { /* Selection still works in memory. */ } }, [localBag]);
    useEffect(() => { const sync = () => { if (API)
        refresh().catch(() => setError('Could not refresh your account.')); }; window.addEventListener('desyr-auth-change', sync); return () => window.removeEventListener('desyr-auth-change', sync); }, [refresh]);
    const authenticate = async (register: boolean, data: Record<string, string>) => {
        const result = await request<{
            csrfToken: string;
        }>('auth/' + (register ? 'register/' : 'login/'), 'POST', data);
        csrf.current = result.csrfToken;
        await refresh();
        setError('');
        window.dispatchEvent(new Event('desyr-shop-auth'));
    };
    const signOut = async () => { const result = await request<{
        csrfToken: string;
    }>('auth/logout/', 'POST', {}); csrf.current = result.csrfToken; setCart(null); setUser(null); setWishlist([]); await refresh(); window.dispatchEvent(new Event('desyr-shop-auth')); };
    const addItem = async (id: string, size: string, quantity: number, colour?: string) => {
        if (API) {
            if (!connected)
                throw Error('The shop server is unavailable. Your item was not added.');
            const p = products.find(p => p.id === id);
            const variant = p?.variants?.find(v => v.size === size && (!colour || v.colour === colour));
            if (!variant || !p?.orderEnabled)
                throw Error('This garment is not currently available for DESYR checkout.');
            const data = await request<{
                cart: ServerCart;
            }>('cart/', 'POST', { variantId: variant.id, quantity });
            setCart(data.cart);
        }
        else
            setLocalBag(items => { const existing = items.find(p => p.id === id && p.size === size && p.colour === colour); return existing ? items.map(p => p === existing ? { ...p, quantity: Math.min(99, p.quantity + quantity) } : p) : [...items, { id, size, quantity, colour }]; });
    };
    const removeItem = async (id: string, size: string, colour?: string) => {
        if (API) {
            const line = cart?.lines.find(p => p.productId === id && p.size === size && (!colour || p.colour === colour));
            if (line) {
                const result = await request<{
                    cart: ServerCart;
                }>('cart/', 'DELETE', { lineId: line.id });
                setCart(result.cart);
            }
        }
        else
            setLocalBag(items => items.filter(p => !(p.id === id && p.size === size && p.colour === colour)));
    };
    const toggleWish = async (id: string) => { if (!user) {
        setView('account');
        throw Error('Sign in to save your wishlist.');
    } const result = await request<{
        products: ShopProduct[];
    }>('wishlist/', wishlist.some(p => p.id === id) ? 'DELETE' : 'POST', { productId: id }); setWishlist(result.products.map(mapProduct)); };
    const changeQuantity = async (variantId: number, quantity: number) => {
        const result = await request<{ cart: ServerCart }>('cart/', 'POST', { variantId, quantity, replace: true });
        setCart(result.cart);
    };
    const navigateProduct = (p: ShopProduct) => { sessionStorage.setItem('desyr-selected-product', p.id); location.hash = '/brands/' + p.brandId + '/' + p.category; setView(null); window.dispatchEvent(new Event('desyr-product-select')); };
    const bag = API ? (cart?.lines.map(p => ({ id: p.productId, size: p.size, quantity: p.quantity, colour: p.colour })) || []) : localBag;
    return <ShopContext.Provider value={{ products, connected, configured: !!API, loading, user, ordering, emailMode, returnDays, view, open: v => { setError(''); setView(v); }, close: () => setView(null), error, clearError: () => setError(''), request, refresh, authenticate, signOut, cart, bag, addItem, removeItem, changeQuantity, wishlist, toggleWish, navigateProduct, collections }}>{children}</ShopContext.Provider>;
}
export function useShop() { const ctx = useContext(ShopContext); if (!ctx)
    throw Error('ShopProvider is required'); return ctx; }
export function useCategoryProducts(brand: string, category: string) { const shop = useShop(); return shop.products.filter(p => p.brandId === brand && p.category === category); }
export function useShopBrands() {
    const { collections } = useShop();
    const signature = JSON.stringify(collections);
    return useMemo(() => BRANDS.map(brand => ({ ...brand, categories: [...brand.categories.map(category => { const live = collections.find(c => c.brand_id === brand.id && c.slug === category.slug); return live ? { ...category, title: live.title, editorialCaption: live.editorial } : category; }), ...collections.filter(c => c.brand_id === brand.id && !brand.categories.some(old => old.slug === c.slug)).map((c, index) => ({ ...brand.categories[0], id: brand.id + '-' + c.slug, slug: c.slug, title: c.title, number: String(brand.categories.length + index + 1).padStart(2, '0'), editorialCaption: c.editorial, products: [] }))] })), [signature]);
}
export function ShopProductActions({ product }: {
    product: ShoppingProduct;
}) {
    const shop = useShop();
    const [note, setNote] = useState('');
    return <div className="shop-product-actions"><button className="shop-view-cart" onClick={() => shop.open('cart')}>View cart &amp; checkout →</button><button className="shop-save-item" onClick={() => { shop.toggleWish(product.id).then(() => setNote('Wishlist updated.')).catch(e => setNote(e.message)); }}>{shop.wishlist.some(p => p.id === product.id) ? '♥ Saved to wishlist' : '♡ Save to wishlist'}</button><small role="status">{note}</small></div>;
}
