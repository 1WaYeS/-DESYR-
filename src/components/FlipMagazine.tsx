import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PageFlip } from '../vendor/page-flip';
import 'page-flip/src/Style/stPageFlip.css';
import { BrandDefinition } from '../data/brands';
import { EditorialInterior } from './EditorialInterior';
import { CategoryShopping, BrandBagProvider } from './CategoryShopping';
import { CompleteLookSpread } from './CompleteLookSpread';
import { type ShoppingProduct } from '../data/shopping-catalog';
import { COMPLETE_LOOK_SUFFIX, supportsCompleteLook } from '../data/outfit-recommendations';
import { PriceAlertsBell } from '../features/price-alerts/PriceAlertsUI';
import './flip-magazine.css';
import { ShopMagazineAccount, ShopMagazineCart } from '../features/shop/ShopUI';
import { useShop } from '../features/shop/ShopContext';
import { lightweightEffects } from '../rendering-performance';

type BookTargets = { host: HTMLElement; pages: HTMLElement[]; toolbar: HTMLElement };
export function FlipMagazine({ brand, categorySlug, onRouteChange, onClose }: {
  brand: BrandDefinition; categorySlug: string | null; onRouteChange: (slug: string | null) => void; onClose: () => void;
}) {
  const shop=useShop();
  const slot = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const engine = useRef<PageFlip | null>(null);
  const callbacks = useRef({ onRouteChange, onClose });
  callbacks.current = { onRouteChange, onClose };
  const initialCategory = useRef(categorySlug);
  initialCategory.current = categorySlug;
  const [targets, setTargets] = useState<BookTargets | null>(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const hasOutfits = supportsCompleteLook(brand.id);
  const stride = hasOutfits ? 4 : 2;
  // Catalog metadata can arrive after opening. Rebuild only if page structure changes.
  const structureKey = JSON.stringify([brand.id, brand.categories.map(category => category.slug), stride]);
  const isOutfit = hasOutfits && !!categorySlug?.endsWith(COMPLETE_LOOK_SUFFIX);
  const baseCategory = isOutfit ? categorySlug!.slice(0, -COMPLETE_LOOK_SUFFIX.length) : categorySlug;
  const [anchors, setAnchors] = useState<Record<string, ShoppingProduct>>({});
  // Only build visited spreads; keep them mounted to preserve user selections.
  const [loaded, setLoaded] = useState(() => new Set(categorySlug ? [categorySlug.replace(COMPLETE_LOOK_SUFFIX, ''), categorySlug] : []));
  const loadSpread = (slug: string | null) => {
    if (!slug) return;
    const base = slug.endsWith(COMPLETE_LOOK_SUFFIX) ? slug.slice(0, -COMPLETE_LOOK_SUFFIX.length) : slug;
    setLoaded(previous => previous.has(base) && previous.has(slug) ? previous : new Set([...previous, base, slug]));
  };
  const loadRef = useRef(loadSpread);
  loadRef.current = loadSpread;
  const indexFor = (slug: string | null) => {
    if (!slug) return 0;
    const outfit = hasOutfits && slug.endsWith(COMPLETE_LOOK_SUFFIX);
    const base = outfit ? slug.slice(0, -COMPLETE_LOOK_SUFFIX.length) : slug;
    const index = brand.categories.findIndex(item => item.slug === base);
    return index < 0 ? 0 : 2 + index * stride + (outfit ? 2 : 0);
  };
  const indexRef = useRef(indexFor);
  indexRef.current = indexFor;

  useLayoutEffect(() => {
    const host = document.createElement('div');
    host.className = 'flip-magazine-engine';
    const pages = Array.from({ length: 2 + brand.categories.length * stride }, (_, index) => {
      const node = document.createElement('div');
      node.className = `flip-magazine-page flip-magazine-page--${brand.id}`;
      node.dataset.density = 'soft';
      node.dataset.page = String(index);
      host.appendChild(node);
      return node;
    });
    slot.current!.appendChild(host);
    setTargets({ host, pages, toolbar: toolbar.current! });
    return () => { host.remove(); };
  }, [structureKey]);

  useEffect(() => {
    if (!targets) return;
    const book = new PageFlip(targets.host, {
      width: 492, height: 600,
      size: 'stretch', minWidth: 260, maxWidth: 1800, minHeight: 1, maxHeight: 1800,
      startPage: indexRef.current(initialCategory.current), usePortrait: true, showCover: false,
      drawShadow: !lightweightEffects(), maxShadowOpacity: .3, flippingTime: lightweightEffects() ? 750 : 1050,
      autoSize: false, mobileScrollSupport: false, clickEventForward: true,
      // No pointer handlers or hover curls. The click gate also blocks the library's
      // programmatic backward flips on centered books, so leave that gate open.
      useMouseEvents: false, showPageCorners: false, disableFlipByClick: false,
    });
    book.on('flip', event => {
      const current = Number(event.data);
      setPage(current);
      const categoryIndex = Math.floor((current - 2) / stride);
      const outfit = hasOutfits && current >= 2 && (current - 2) % stride >= 2;
      const slug = categoryIndex < 0 ? null : brand.categories[categoryIndex].slug + (outfit ? COMPLETE_LOOK_SUFFIX : '');
      loadRef.current(slug);
      callbacks.current.onRouteChange(slug);
    });
    book.on('changeState', event => setBusy(event.data !== 'read'));
    book.loadFromHTML(targets.pages);
    engine.current = book;
    setPage(book.getCurrentPageIndex());
    // Mobile browser bars and font loading can settle after the first layout.
    // Coalesce measurements, and never interrupt a page turn with an update.
    let frame = 0;
    let disposed = false;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (disposed) return;
        if (book.getState() !== 'read') { resize(); return; }
        book.update();
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(slot.current!);
    window.visualViewport?.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    document.fonts.ready.then(() => { if (!disposed) resize(); });
    resize();
    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.visualViewport?.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
      engine.current = null;
      book.destroy();
    };
  }, [targets, structureKey]);

  const turn = (slug: string | null, selectedPage = false) => {
    const book = engine.current;
    if (!book || book.getState() === 'flipping') return;
    loadSpread(slug);
    const portrait = book.getOrientation() === 'portrait';
    const target = indexFor(slug) + (selectedPage && portrait ? 1 : 0);
    if (portrait ? book.getCurrentPageIndex() === target : Math.floor(book.getCurrentPageIndex() / 2) === Math.floor(target / 2)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) book.turnToPage(target);
    else book.flip(target, 'bottom');
  };
  const step = (direction: 'next' | 'previous') => {
    const book = engine.current;
    if (!categorySlug || !book || book.getState() !== 'read') return;
    const width = book.getOrientation() === 'portrait' ? 1 : 2;
    const current = book.getCurrentPageIndex();
    const target = current + (direction === 'next' ? width : -width);
    if (target < 0 || target >= 2 + brand.categories.length * stride) return;
    if (target >= 2) {
      const category = brand.categories[Math.floor((target - 2) / stride)];
      loadSpread(category.slug + (hasOutfits && (target - 2) % stride >= 2 ? COMPLETE_LOOK_SUFFIX : ''));
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) book.turnToPage(target);
    else if (direction === 'next') book.flipNext('bottom');
    else book.flipPrev('bottom');
  };
  useEffect(() => { turn(categorySlug); }, [categorySlug, targets]); // External history / brand navigation stays in sync.
  useEffect(() => {
    const prior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handle = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input,select,textarea,[contenteditable=true]') || document.querySelector('.nawabpur-bag,.size-finder-overlay,.price-alert-overlay,.commerce-overlay')) return;
      if (event.key === 'Escape') isOutfit ? turn(baseCategory, true) : categorySlug ? turn(null) : callbacks.current.onClose();
      if (event.key === 'ArrowRight') { event.preventDefault(); step('next'); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); step('previous'); }
    };
    window.addEventListener('keydown', handle);
    return () => { document.body.style.overflow = prior; window.removeEventListener('keydown', handle); };
  }, [categorySlug]);

  return <BrandBagProvider brand={brand}><div className={`flip-magazine flip-magazine--${brand.id}`} role="dialog" aria-modal="true" aria-label={`${brand.name} interactive magazine`}>
    <header className="flip-magazine-toolbar"><button onClick={() => isOutfit ? turn(baseCategory, true) : categorySlug ? turn(null) : onClose()}>{isOutfit ? '← Back to my item' : categorySlug ? '← Back to categories' : '← All brands'}</button><span className="flip-magazine-title">{brand.name}</span><div ref={toolbar} className="flip-magazine-actions"><ShopMagazineAccount /><PriceAlertsBell /><ShopMagazineCart /></div><button className="magazine-close" onClick={onClose} aria-label="Return to magazine homepage" title="Close magazine and return to all brands"><span aria-hidden="true">×</span> Close</button></header>
    <div ref={slot} className="flip-magazine-slot" />
    <nav className={`flip-magazine-navigation${!categorySlug ? ' flip-magazine-navigation--categories' : ''}`} aria-label="Magazine navigation"><button className="flip-magazine-home" onClick={onClose} aria-label="Return to homepage with three magazines">← All magazines</button>{categorySlug && <button disabled={busy || page === 0} onClick={() => step('previous')}>← Previous page</button>}<button onClick={() => turn(null)}>Categories</button>{brand.categories.map(category => <button key={category.slug} aria-current={baseCategory === category.slug ? 'page' : undefined} onClick={() => turn(category.slug)} disabled={busy}>{category.title}</button>)}{categorySlug && <button disabled={busy || page >= 2 + brand.categories.length * stride - (engine.current?.getOrientation() === 'portrait' ? 1 : 2)} onClick={() => step('next')}>Next page →</button>}</nav>
    <p className="flip-magazine-hint">{categorySlug ? 'Use ← / → keys or Next / Previous page to turn pages.' : 'Choose a category to browse its clothing.'}</p>
    {targets && <>
      {createPortal(<EditorialInterior brand={brand} side="left" onSelect={turn} />, targets.pages[0])}
      {createPortal(<EditorialInterior brand={brand} side="right" onSelect={turn} />, targets.pages[1])}
      {brand.categories.map((category, index) => loaded.has(category.slug) && <CategoryShopping key={category.slug} brand={brand} category={category} active={baseCategory === category.slug} onBack={() => turn(null)} targets={{ left: targets.pages[2 + index * stride], right: targets.pages[3 + index * stride], toolbar: targets.toolbar }} onCompleteLook={hasOutfits ? () => turn(category.slug + COMPLETE_LOOK_SUFFIX) : undefined} onSelection={hasOutfits ? product => setAnchors(previous => previous[category.slug]?.id === product.id ? previous : { ...previous, [category.slug]: product }) : undefined} onChoose={() => { /* Selecting a garment does not turn the page. */ }} />)}
      {hasOutfits && brand.categories.map((category, index) => {
        if (!loaded.has(category.slug + COMPLETE_LOOK_SUFFIX)) return null;
        const anchor = shop.products.find(p=>p.id===anchors[category.slug]?.id) || shop.products.find(p=>p.brandId===brand.id&&p.category===category.slug);
        if(!anchor)return null;
        return <CompleteLookSpread brand={brand} key={category.slug + anchor.id} anchor={anchor} category={category.slug} targets={{ left: targets.pages[4 + index * stride], right: targets.pages[5 + index * stride] }} onBack={() => turn(category.slug, true)} onChoose={() => { /* Selecting a garment does not turn the page. */ }} />;
      })}
    </>}
  </div></BrandBagProvider>;
}
