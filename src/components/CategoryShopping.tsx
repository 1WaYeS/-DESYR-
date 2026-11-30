import { useContext, useEffect, useState, createContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BrandDefinition, BrandCategory } from '../data/brands';
import { ShoppingProduct } from '../data/shopping-catalog';
import { useShop, useCategoryProducts, ShopProductActions, type BagItem } from '../features/shop/ShopContext';
import { PriceDropTrigger, AlertProductPrice } from '../features/price-alerts/PriceAlertsUI';
import { SizeFinder } from './SizeFinder';
import { supportsCompleteLook } from '../data/outfit-recommendations';
import './nawabpur-shopping.css';
import './category-shopping.css';

export const BagContext = createContext<{ bag: BagItem[]; addItem:(id:string,size:string,quantity:number,colour?:string)=>Promise<void>; removeItem:(id:string,size:string,colour?:string)=>Promise<void> } | null>(null);
export function BrandBagProvider({ children }: { brand: BrandDefinition; children: ReactNode }) {
 const shop=useShop();
 return <BagContext.Provider value={{bag:shop.bag,addItem:shop.addItem,removeItem:shop.removeItem}}>{children}</BagContext.Provider>;
}

export function CategoryShopping({ brand, category, targets, onBack, onChoose, active, onCompleteLook, onSelection }: { brand: BrandDefinition; category: BrandCategory; targets: { left: HTMLElement; right: HTMLElement; toolbar: HTMLElement }; onBack: () => void; onChoose: () => void; active: boolean; onCompleteLook?: () => void; onSelection?: (product: ShoppingProduct) => void }) {
 const shop=useShop();
 const products = useCategoryProducts(brand.id,category.slug);
 const { addItem } = useContext(BagContext)!;
  const [selected, setSelected] = useState(products[0]?.id||'');
  const [size, setSize] = useState('');
  const [variantColour,setVariantColour]=useState('');
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState('');
  const [adding,setAdding]=useState(false);
  const look = products.find(item => item.id === selected)||products[0];
  const chosenColour=variantColour||look?.colour||'';
  const canAdd = !shop.configured || (shop.connected && !!look?.orderEnabled && !!look.variants?.some(v=>v.colour===chosenColour&&v.stock>0));
  useEffect(() => { if(look)onSelection?.(look); }, [look, onSelection]);
  useEffect(()=>{const chooseSaved=()=>{const id=sessionStorage.getItem('desyr-selected-product');if(id&&products.some(p=>p.id===id)){setSelected(id);setSize('');setQuantity(1);sessionStorage.removeItem('desyr-selected-product');}};chooseSaved();window.addEventListener('desyr-product-select',chooseSaved);return()=>window.removeEventListener('desyr-product-select',chooseSaved);},[products.map(p=>p.id).join(',')]);
  function choose(id: string) { setSelected(id); setSize(''); setVariantColour(''); setQuantity(1); setNotice(''); onChoose(); }
  async function add() {
    if(adding)return;
    if (!size) { setNotice('Choose a size before adding this item to your cart.'); return; }
    setAdding(true);
    try{await addItem(look.id,size,quantity,chosenColour);setNotice(`${look.name} added to your cart. You can keep shopping or go to checkout.`);}catch(e){setNotice(e instanceof Error?e.message:'Could not add this item.');}finally{setAdding(false);}
  }
  if(!look)return <>{createPortal(<section className="nawabpur-page shop-catalog-empty"><h2>{category.title}</h2><p>This collection is being prepared. Explore another collection.</p><button onClick={onBack}>Back to collections</button></section>,targets.left)}</>;
  const readingPage = (<section className={`nawabpur-page nawabpur-reading shopping-theme shopping-theme--${brand.id}`} aria-label={`Scroll through ${category.title} looks`}>
        <div className="nawabpur-running">THE COLLECTION<span>{brand.name}</span></div>
        <div className="nawabpur-story-scroll" tabIndex={0} aria-label={`${category.title} editorial - scroll for more looks`}>
          <h1>{category.title}</h1>
          {products.map((item, index) => <div key={item.id}>
            <article className={`nawabpur-story ${index % 2 ? 'is-reversed' : ''}`}>
              <button className="nawabpur-story-image" onClick={() => choose(item.id)} aria-label={`Select ${item.name}`} aria-pressed={selected === item.id}><img decoding="async" src={item.image} alt={`${item.name} from ${brand.name}`} loading={index === 0 ? 'eager' : 'lazy'} /></button>
              <div className="nawabpur-story-copy"><span className="nawabpur-selected">{selected === item.id ? '● Viewing this look' : `LOOK 0${index + 1}`}</span><h2>0{index + 1} / {item.name}</h2><p>{item.description}</p><button className="nawabpur-text-link" onClick={() => choose(item.id)}>View item details →</button></div>
            </article>
            {index === 0 && <aside className="nawabpur-passage"><h3>{brand.id === 'guzel' ? 'A quieter kind of statement.' : brand.id === 'gorur-ghash' ? 'Everyday, your way.' : 'Own your everyday.'}</h3><p>{category.editorialCaption}</p></aside>}
          </div>)}
          <p className="nawabpur-end">The end of this edit. <button onClick={onBack}>Explore the collections →</button></p>
        </div>
        <footer className="nawabpur-folio"><span>{String(2 + Number(category.number) * 2).padStart(2, '0')}</span><span>Scroll for more clothes ↓</span></footer>
      </section>);
  const buyingPage = (<section className={`nawabpur-page nawabpur-buying shopping-theme shopping-theme--${brand.id}`} aria-label={`Selected look: ${look.name}`}>
        <div className="nawabpur-running">SELECTED LOOK / {look.name.toUpperCase()}<span>{brand.name}</span></div>
        <div className="nawabpur-product-scroll" key={look.id}>
          <div className="nawabpur-product-grid">
            <img decoding="async" className="nawabpur-product-image" src={look.image} alt={`${look.name}, selected piece`} />
            <div className="nawabpur-product-copy"><h2>{look.name}</h2><p className="nawabpur-product-category">{category.title}</p><p className="nawabpur-price"><AlertProductPrice product={look}/></p><PriceDropTrigger product={look} themeBrandId={brand.id}/><p>{look.description}</p>
              <div className="size-selector-heading"><label className="nawabpur-size-label" htmlFor={`size-${category.slug}`}>{look.sizes.length ? '1. Choose your size' : '1. Choose a size preference'}</label><SizeFinder key={look.id} product={{...look,colour:chosenColour}} brandId={brand.id} active={active} onPickSize={value => { setSize(value); setNotice('Suggested size applied. You can still change it.'); }} /></div><select id={`size-${category.slug}`} value={size} onChange={event => { setSize(event.target.value); setNotice(''); }}><option value="">Choose a size</option>{(look.sizes.length ? look.sizes : ['S', 'M', 'L', 'XL', 'Confirm with studio']).map(value => <option key={value} disabled={shop.connected && !look.variants?.some(v=>v.size===value&&v.colour===chosenColour&&v.stock>0)}>{value}{shop.connected&&!look.variants?.some(v=>v.size===value&&v.colour===chosenColour&&v.stock>0)?' — unavailable':''}</option>)}</select><small>{look.sizes.length ? (shop.connected ? 'Choose an available size. See size information for fit details.' : 'Catalog sizes; current availability needs confirmation.') : 'Size preference only. Confirm final sizing with the studio.'}</small>
              {look.variants && new Set(look.variants.map(v=>v.colour)).size>1 ? <label className="nawabpur-size-label">Colour<select value={chosenColour} onChange={e=>{setVariantColour(e.target.value);setSize('');}}>{Array.from(new Set(look.variants.map(v=>v.colour))).map(c=><option key={c}>{c}</option>)}</select></label> : <p className="nawabpur-colour">Colour: {look.colour || 'See photographs'}</p>}
              <div className="nawabpur-quantity"><span>2. Choose quantity</span><div><button onClick={() => setQuantity(value => Math.max(1, value - 1))} disabled={quantity === 1} aria-label="Decrease quantity">−</button><output aria-label="Quantity">{quantity}</output><button onClick={() => setQuantity(value => Math.min(99, value + 1))} disabled={quantity === 99} aria-label="Increase quantity">+</button></div></div>
              <button className="nawabpur-add" disabled={adding || !canAdd} onClick={add}>{adding ? "Adding to cart…" : !canAdd ? "Currently unavailable" : "Add to cart"}</button>{!canAdd && <button className="nawabpur-text-link unavailable-alternative" onClick={onBack}>Choose another item →</button>}<ShopProductActions product={look}/><p className="nawabpur-notice" role="status">{notice}</p>{supportsCompleteLook(brand.id) && onCompleteLook && <button className="complete-look-entry" onClick={onCompleteLook}>Complete the look →<small>Find matching pieces from other brands</small></button>}{!shop.connected && <a className="nawabpur-store-link" href={look.url} target="_blank" rel="noopener noreferrer">Shop on {brand.name} ↗</a>}
            </div>
          </div>
          <p className="nawabpur-product-note">{brand.id === 'guzel' ? 'Considered detail. Quiet presence.' : brand.id === 'gorur-ghash' ? 'Comfort, character and everyday ease.' : 'Built for your everyday rotation.'}</p>
          <details><summary>Details</summary><p>{look.description} Photographs and listed prices come from {brand.name}. Confirm measurements, current price and availability on the brand store.</p></details>
          <details><summary>Delivery &amp; returns</summary><p>{shop.connected ? `Order eligible items through DESYR with cash on delivery. Shipping is calculated per brand at checkout. Return requests can be submitted within ${shop.returnDays} days of delivery, subject to review.` : `Delivery and returns are arranged through ${brand.name}. Review the current terms on the product page before purchasing.`}</p></details>
        </div>
        <footer className="nawabpur-folio"><span>Your selected look</span><span>{String(3 + Number(category.number) * 2).padStart(2, '0')}</span></footer>
      </section>);
  return <div className={`category-shopping-controller shopping-theme--${brand.id}`} aria-label={`${brand.name} ${category.title} shopping`}>
    {createPortal(readingPage, targets.left)}{createPortal(buyingPage, targets.right)}

  </div>;
}
