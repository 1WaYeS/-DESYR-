import { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ShoppingProduct } from '../data/shopping-catalog';
import type { BrandDefinition } from '../data/brands';
import { outfitSuggestions, outfitReason } from '../data/outfit-recommendations';
import { PriceDropTrigger, AlertProductPrice } from '../features/price-alerts/PriceAlertsUI';
import { SizeFinder } from './SizeFinder';
import { BagContext } from './CategoryShopping';
import { useShop, ShopProductActions } from '../features/shop/ShopContext';

export function CompleteLookSpread({ brand, anchor, category, targets, onBack, onChoose }: {
  brand: BrandDefinition; anchor: ShoppingProduct; category: string; targets: { left: HTMLElement; right: HTMLElement };
  onBack: () => void; onChoose: () => void;
}) {
  const shop=useShop();
  const configuredPairings=shop.products.find(p=>p.id===anchor.id)?.pairings;
  const suggestions = (configuredPairings?.length?configuredPairings:outfitSuggestions(brand.id, category, anchor).map(p=>p.id)).flatMap(id=>{const product=shop.products.find(p=>p.id===id);return product?[product]:[];});
  const pairingBrandId = brand.id === 'wrongs-and-rebels' ? 'gorur-ghash' : 'wrongs-and-rebels';
  const pairingBrand = brand.id === 'wrongs-and-rebels' ? 'GORUR GHASH' : 'WRONGS & REBELS';
  const [selected, setSelected] = useState(suggestions[0]?.id||'');
  const [size, setSize] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState('');
  const { bag, addItem } = useContext(BagContext)!;
  const [adding,setAdding]=useState(false);
  const pairing = suggestions.find(item => item.id === selected)||suggestions[0];
  const canAdd = !shop.configured || (shop.connected && !!pairing?.orderEnabled && !!pairing.variants?.some(v=>v.stock>0));
  const choose = (id: string) => { setSelected(id); setSize(''); setQuantity(1); setNotice(''); onChoose(); };
  const add = async () => {
    if(adding)return;
    if (!size) { setNotice('Choose a size first.'); return; }
    setAdding(true);
    try{await addItem(pairing.id,size,quantity,pairing.colour);setNotice(pairing.name + ' added to your selection bag. Your original piece was not added again.');}catch(e){setNotice(e instanceof Error?e.message:'Could not add this pairing.');}finally{setAdding(false);}
  };
  if(!pairing)return <>{createPortal(<section className="nawabpur-page shop-catalog-empty"><h2>The next style edit is coming.</h2><p>No published pairings are available for this garment yet.</p><button onClick={onBack}>Back to your item</button></section>,targets.left)}</>;
  const theme = 'nawabpur-page shopping-theme shopping-theme--' + brand.id;
  return <>
    {createPortal(<section className={theme + ' nawabpur-reading'} aria-label="Complete the look editorial">
      <div className="nawabpur-running">THE STYLE EDIT<span>{brand.name}</span></div>
      <div className="nawabpur-story-scroll" tabIndex={0}>
        <h1>COMPLETE THE LOOK</h1>
        <article className="nawabpur-story">
          <div className="nawabpur-story-image"><img decoding="async" src={anchor.image} alt={anchor.name} /></div>
          <div className="nawabpur-story-copy"><span className="nawabpur-selected">Your selected piece / {brand.name}</span><h2>{anchor.name}</h2><p>{anchor.description}</p><button className="nawabpur-text-link" onClick={onBack}>← Back to my original item</button></div>
        </article>
        <aside className="nawabpur-passage"><h3>Everyday, together.</h3><p>Pieces from another brand, curated to work with your selection. Choose a pairing below.</p></aside>
        {suggestions.map((item, index) => <article className={'nawabpur-story' + (index % 2 === 0 ? ' is-reversed' : '')} key={item.id}>
          <button className="nawabpur-story-image" onClick={() => choose(item.id)} aria-label={'Pair with ' + item.name} aria-pressed={selected === item.id}><img decoding="async" src={item.image} alt={item.name + ' from ' + pairingBrand} loading="lazy" /></button>
          <div className="nawabpur-story-copy"><span className="nawabpur-selected">{selected === item.id ? '● Viewing this pairing' : pairingBrand}</span><h2>{String(index + 2).padStart(2, '0')} / {item.name}</h2><p>{item.description}</p><button className="nawabpur-text-link" onClick={() => choose(item.id)}>Select this pairing →</button></div>
        </article>)}
      </div>
      <footer className="nawabpur-folio"><span>THE CROSS-BRAND EDIT</span><span>Scroll for more pairings ↓</span></footer>
    </section>, targets.left)}
    {createPortal(<section className={theme + ' nawabpur-buying'} aria-label={'Outfit pairing: ' + pairing.name}>
      <div className="nawabpur-running">OUTFIT SELECTION<span>{pairingBrand}</span></div>
      <div className="nawabpur-product-scroll" key={pairing.id}>
        <div className="nawabpur-product-grid">
          <img decoding="async" className="nawabpur-product-image" src={pairing.image} alt={pairing.name} />
          <div className="nawabpur-product-copy"><h2>{pairing.name}</h2><p className="nawabpur-product-category">{pairingBrand} / SUGGESTED PAIRING</p><p className="nawabpur-price"><AlertProductPrice product={pairing}/></p><PriceDropTrigger product={pairing} themeBrandId={brand.id}/><p>{pairing.description}</p>
            <div className="size-selector-heading"><label className="nawabpur-size-label" htmlFor={'pairing-size-' + category}>1. Choose your size</label><SizeFinder key={pairing.id} product={pairing} brandId={pairingBrandId} themeBrandId={brand.id} onPickSize={value => { setSize(value); setNotice('Suggested size applied. You can still change it.'); }} /></div><select id={'pairing-size-' + category} value={size} onChange={event => { setSize(event.target.value); setNotice(''); }}><option value="">Choose a size</option>{pairing.sizes.map(value => <option key={value}>{value}</option>)}</select><small>Catalog prices and sizes are a snapshot. Confirm current availability on the brand store.</small>
            <div className="nawabpur-quantity"><span>2. Choose quantity</span><div><button disabled={quantity === 1} onClick={() => setQuantity(q => Math.max(1, q - 1))} aria-label="Decrease pairing quantity">−</button><output aria-label="Pairing quantity">{quantity}</output><button disabled={quantity === 99} onClick={() => setQuantity(q => Math.min(99, q + 1))} aria-label="Increase pairing quantity">+</button></div></div>
            <button className="nawabpur-add" disabled={adding || !canAdd} onClick={add}>{adding?'Adding to cart…':!canAdd?'Currently unavailable':'Add matching item to cart →'}</button><ShopProductActions product={pairing}/><p className="nawabpur-notice" role="status">{notice}</p>
            <button className="complete-look-entry" onClick={() => choose(suggestions[(suggestions.findIndex(item => item.id === selected) + 1) % suggestions.length].id)}>Show another match →</button>
            {!shop.connected && <a className="nawabpur-store-link" href={pairing.url} target="_blank" rel="noopener noreferrer">Shop on {pairingBrand} ↗</a>}
          </div>
        </div>
        <p className="nawabpur-product-note">Keep your piece. Complete your outfit.</p><p className="complete-look-note">{bag.some(item => item.id === anchor.id) ? 'Your original item is already in your cart. Only the matching item will be added.' : 'Only the matching item will be added. Go back to add your original item separately.'}</p>
        <details><summary>Why this pairing?</summary><p>{outfitReason(category)} Suggestions are curated from the DESYR catalog.</p></details>
        <details><summary>Delivery &amp; returns</summary><p>{shop.connected ? 'DESYR checkout supports cash on delivery for enabled items. Delivery is calculated per brand; review the final total in your bag.' : 'Purchase and delivery are arranged separately through each item’s brand store. Connect the shop server to use DESYR checkout.'}</p></details>
        <button className="nawabpur-text-link complete-look-back" onClick={onBack}>← Back to my original item</button>
      </div>
      <footer className="nawabpur-folio"><span>Your original selection is saved</span><span>THE STYLE EDIT</span></footer>
    </section>, targets.right)}
  </>;
}
