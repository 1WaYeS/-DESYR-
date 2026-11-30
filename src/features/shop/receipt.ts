import type { CheckoutOrder } from './checkout-types';

export const brandName = (id: string) => ({ guzel: 'GUZEL', 'gorur-ghash': 'GORUR GHASH', 'wrongs-and-rebels': 'WRONGS & REBELS' }[id] || id);
export const receiptNumber = (order: CheckoutOrder) => 'DESYR-' + order.id.replace(/-/g, '').slice(0, 8).toUpperCase();
export const receiptDate = (value: string) => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' }).format(new Date(value));
export function lineTotal(price: string, quantity: number): string {
  const match = price.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match || !Number.isInteger(quantity) || quantity < 1) throw Error('Invalid saved receipt amount.');
  const cents = (Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))) * quantity;
  if (!Number.isSafeInteger(cents)) throw Error('Receipt amount is outside the supported range.');
  return (cents / 100).toFixed(2);
}
export const receiptMoney = (value: string) => '৳ ' + Number(value).toLocaleString('en-BD', { minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2 });
export function isSavedOrder(value: unknown, expectedRequestId?: string): value is CheckoutOrder {
  if (!value || typeof value !== 'object') return false;
  const order = value as CheckoutOrder;
  const minor = (v: unknown) => typeof v === 'string' && /^\d+(?:\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN;
  if (typeof order.id !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(order.id) || (expectedRequestId && order.requestId !== expectedRequestId) || typeof order.createdAt !== 'string' || !Number.isFinite(Date.parse(order.createdAt))) return false;
  if (!['PLACED','CONFIRMED','SHIPPED','DELIVERED','CANCELLED'].includes(order.status)) return false;
  if (order.paymentMethod !== 'COD' || !['UNPAID', 'COLLECTED', 'REFUNDED'].includes(order.paymentStatus) || !Array.isArray(order.items) || !order.items.length || !Array.isArray(order.shipments)) return false;
  if (!order.items.every(item => !!item && typeof item.name === 'string' && typeof item.brand_id === 'string' && typeof item.size === 'string' && typeof item.colour === 'string' && typeof item.image === 'string' && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 99 && Number.isSafeInteger(minor(item.unit_price)))) return false;
  if (!order.shipments.every(shipment => !!shipment && typeof shipment.brand_id === 'string' && Number.isSafeInteger(minor(shipment.fee)))) return false;
  const subtotal = order.items.reduce((sum, item) => sum + minor(item.unit_price) * item.quantity, 0);
  const shipping = order.shipments.reduce((sum, shipment) => sum + minor(shipment.fee), 0);
  return Number.isSafeInteger(subtotal) && Number.isSafeInteger(shipping) && subtotal === minor(order.subtotal) && shipping === minor(order.shipping) && subtotal + shipping === minor(order.total);
}
export function paymentLabel(order: CheckoutOrder): string {
  if (order.status === 'CANCELLED') return 'Order cancelled — no payment due';
  if (order.paymentStatus === 'REFUNDED') return 'Refund recorded';
  if (order.paymentStatus === 'COLLECTED') return 'Cash collection recorded';
  return 'Payment due on delivery';
}
export const orderStatusLabel = (status: string) => ({ PLACED: 'Awaiting confirmation', CONFIRMED: 'Order confirmed', SHIPPED: 'Dispatched', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' }[status] || status);
export const totalLabel = (order: CheckoutOrder) => order.status === 'CANCELLED' || order.paymentStatus === 'REFUNDED' ? 'ORDER TOTAL' : order.paymentStatus === 'COLLECTED' ? 'TOTAL COLLECTED' : 'TOTAL DUE';
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
}

export function receiptHtml(order: CheckoutOrder): string {
  const h = escapeHtml;
  const items = order.items.map(item => `<section><b>${h(brandName(item.brand_id))}</b><div>${h(item.name)}</div><div class="row"><span>${h(item.size)}${item.colour ? ' / ' + h(item.colour) : ''} × ${item.quantity}</span><span>${h(receiptMoney(lineTotal(item.unit_price, item.quantity)))}</span></div></section>`).join('');
  const shipping = order.shipments.map(s => `<div class="row"><span>${h(brandName(s.brand_id))} delivery</span><span>${h(receiptMoney(s.fee))}</span></div>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(receiptNumber(order))} — DESYR order receipt</title><style>
*{box-sizing:border-box}body{margin:0;padding:30px 12px;background:#eee9df;color:#181a16;font:12px/1.6 'Courier New',monospace}article{width:100%;max-width:370px;margin:auto;padding:26px;background:#fffdf5;box-shadow:0 5px 25px #0001}h1{text-align:center;letter-spacing:.3em;font:28px Georgia,serif;margin:0}header,footer{text-align:center}header p{margin:5px 0}.row{display:flex;justify-content:space-between;gap:14px}.row span:last-child{white-space:nowrap}section{padding:14px 0;border-bottom:1px dashed #aaa}section b{font-size:11px;letter-spacing:.05em}section>div:first-of-type{overflow-wrap:anywhere}.totals{padding:15px 0;border-bottom:1px dashed #aaa}.total{font-weight:bold;font-size:15px;margin-top:10px}footer{margin-top:20px}.id{font-size:9px;overflow-wrap:anywhere;color:#555}.hint{text-align:center;font:12px Arial,sans-serif;color:#555;max-width:370px;margin:20px auto}@media print{@page{margin:8mm}body{background:white;padding:0}article{box-shadow:none;margin:0 auto;max-width:80mm;padding:5mm}.hint{display:none}section{break-inside:avoid}}</style></head><body><article aria-label="Saved DESYR order receipt"><header><h1>DESYR</h1><p>WEAR THE STORY.</p><p><b>${h(receiptNumber(order))}</b><br>${h(receiptDate(order.createdAt))} · Dhaka</p><p>${h(orderStatusLabel(order.status))}</p></header>${items}<div class="totals"><div class="row"><span>Subtotal</span><span>${h(receiptMoney(order.subtotal))}</span></div>${shipping}<div class="row total"><span>${totalLabel(order)}</span><span>${h(receiptMoney(order.total))}</span></div></div><footer><b>CASH ON DELIVERY</b><p>${h(paymentLabel(order))}</p><p>Thank you for shopping DESYR.</p><p class="id">Order ID: ${h(order.id)}</p><small>Order confirmation, not a paid tax invoice.</small></footer></article><p class="hint">Use your browser's Print menu to print or save this receipt as a PDF.</p></body></html>`;
}

export function downloadReceipt(order: CheckoutOrder) {
  const url = URL.createObjectURL(new Blob([receiptHtml(order)], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = receiptNumber(order) + '.html';
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function printReceipt(order: CheckoutOrder) {
  const frame = document.createElement('iframe');
  frame.title = 'Print DESYR order receipt';
  frame.className = 'receipt-print-frame';
  frame.style.cssText = 'position:fixed;width:1px;height:1px;bottom:0;left:0;border:0;';
  frame.onload = () => {
    const target = frame.contentWindow;
    if (!target) { frame.remove(); return; }
    target.addEventListener('afterprint', () => frame.remove(), { once: true });
    target.focus(); target.print();
  };
  frame.srcdoc = receiptHtml(order); document.body.appendChild(frame);
  window.setTimeout(() => frame.remove(), 120000);
}
