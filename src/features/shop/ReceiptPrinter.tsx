import { useEffect, useState } from 'react';
import type { CheckoutOrder } from './checkout-types';
import { brandName, downloadReceipt, lineTotal, orderStatusLabel, paymentLabel, printReceipt, receiptDate, receiptMoney, receiptNumber, totalLabel } from './receipt';
import './checkout.css';

const teeth = Array.from({ length: 80 }, (_, i) => `${100 - (i + 1) * 100 / 80}% ${i % 2 ? 'calc(100% - 5px)' : '100%'}`).join(',');
const paperClip = `polygon(0 0,100% 0,100% calc(100% - 5px),${teeth})`;

export function ReceiptPrinter({ order, animate = true, onTrack, onContinue }: { order: CheckoutOrder; animate?: boolean; onTrack: () => void; onContinue: () => void }) {
  const [ready, setReady] = useState(() => !animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!animate || media.matches) { setReady(true); return; }
    setReady(false);
    const timer = window.setTimeout(() => setReady(true), 4900);
    const reduced = () => { if (media.matches) setReady(true); };
    media.addEventListener('change', reduced);
    return () => { clearTimeout(timer); media.removeEventListener('change', reduced); };
  }, [order.id, animate]);
  const cancelled = order.status === 'CANCELLED';
  return <section className="checkout-confirmation" aria-label="Saved order and receipt">
    <div className="checkout-confirmation-copy">
      <span className="checkout-eyebrow">YOUR NEXT CHAPTER</span>
      <h3>{cancelled ? 'Your order receipt.' : 'A new story, on its way.'}</h3>
      <div className="receipt-order-status"><strong>{receiptNumber(order)}</strong><span>{orderStatusLabel(order.status)}</span></div>
      <p>{cancelled ? 'This order was cancelled.' : order.paymentStatus === 'COLLECTED' ? 'Cash collection has been recorded for this order.' : 'Cash on delivery. No online payment was taken.'}</p>
      <div className="receipt-order-items">{order.items.map((item, i) => <article key={i}>
        {item.image && <img src={item.image} alt={item.name} />}
        <div><small>{brandName(item.brand_id)}</small><h4>{item.name}</h4><p>{item.size}{item.colour ? ' · ' + item.colour : ''} · Qty {item.quantity} · {receiptMoney(lineTotal(item.unit_price, item.quantity))}</p></div>
      </article>)}</div>
      <div className="checkout-actions"><button className="shop-primary" onClick={onTrack}>Track your order →</button><button className="checkout-text-button" onClick={onContinue}>Continue shopping</button></div>
      <p className="receipt-privacy-note">Keep your full order ID for support: <span>{order.id}</span></p>
    </div>
    <div className="receipt-station" data-stage={ready ? 'ready' : 'printing'}>
      <div className="receipt-machine" aria-hidden="true">
        <div className="receipt-machine-top"><span>DESYR</span><i className="receipt-indicator" /></div>
        <div className="receipt-machine-screen">{ready ? 'Receipt ready' : 'Printing your order receipt…'}<span className="receipt-screen-cursor" /></div>
        <div className="receipt-machine-slot" />
      </div>
      <div className="receipt-output">
        <article className="receipt-paper" style={{ clipPath: paperClip }} onAnimationEnd={e => { if (e.animationName === 'desyr-receipt-feed') setReady(true); }} aria-label="Your order receipt">
          <header><strong>DESYR</strong><span>WEAR THE STORY.</span><b>{receiptNumber(order)}</b><time dateTime={order.createdAt}>{receiptDate(order.createdAt)}</time></header>
          <div className="receipt-lines">{order.items.map((item, i) => <section key={i}><b>{brandName(item.brand_id)}</b><p>{item.name}</p><div><span>{item.size} × {item.quantity}</span><span>{receiptMoney(lineTotal(item.unit_price, item.quantity))}</span></div></section>)}</div>
          <div className="receipt-totals"><div><span>Subtotal</span><span>{receiptMoney(order.subtotal)}</span></div>{order.shipments.map(s => <div key={s.brand_id}><span>{brandName(s.brand_id)} delivery</span><span>{receiptMoney(s.fee)}</span></div>)}<div className="receipt-total"><b>{totalLabel(order)}</b><b>{receiptMoney(order.total)}</b></div></div>
          <footer><b>CASH ON DELIVERY</b><p>{paymentLabel(order)}</p><p>Thank you for shopping DESYR.</p></footer>
        </article>
      </div>
      <p className="receipt-live-status" role="status" aria-live="polite">{ready ? 'Your receipt is ready to download or print.' : 'Your order is saved. Printing your receipt…'}</p>
      <div className="receipt-tools"><button disabled={!ready} onClick={() => downloadReceipt(order)}>Download receipt ↓</button><button disabled={!ready} onClick={() => printReceipt(order)}>Print receipt</button></div>
      <small className="receipt-file-hint">Download an HTML copy, or print / save as PDF.</small>
    </div>
    <ol className="receipt-progress" aria-label="Receipt progress"><li className="is-done"><span>1</span>Order accepted</li><li className={ready ? 'is-done' : 'is-current'}><span>2</span>Printing receipt</li><li className={ready ? 'is-current' : ''}><span>3</span>Receipt ready</li></ol>
  </section>;
}
