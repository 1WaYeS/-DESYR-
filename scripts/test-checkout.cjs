const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, filename);
const { receiptHtml, receiptNumber, receiptDate, paymentLabel, totalLabel, lineTotal, downloadReceipt, printReceipt, isSavedOrder } = require(path.resolve(__dirname, '../src/features/shop/receipt.ts'));

const order = {
  id: '01234567-89ab-4cde-8fab-0123456789ab', requestId: '12345678-1234-4321-8888-123456789abc',
  status: 'PLACED', paymentMethod: 'COD', paymentStatus: 'UNPAID', email: 'customer@example.invalid',
  address: { name: 'Sample customer', phone: '01700000000', line: 'Test address', city: 'Dhaka', country: 'BD', postal_code: '' },
  subtotal: '3399.00', shipping: '160.00', total: '3559.00', createdAt: '2026-11-27T10:00:00Z',
  items: [
    { name: 'Diamond Knit Polo in Maroon', size: 'M', colour: 'Maroon', quantity: 1, unit_price: '1500.00', brand_id: 'gorur-ghash', image: '' },
    { name: 'W&R Yard Baggy Pants', size: 'M', colour: 'Blue', quantity: 1, unit_price: '1899.00', brand_id: 'wrongs-and-rebels', image: '' },
  ],
  shipments: [{ brand_id: 'gorur-ghash', fee: '80.00' }, { brand_id: 'wrongs-and-rebels', fee: '80.00' }], return: null,
};

(async () => {
  assert.equal(receiptNumber(order), 'DESYR-01234567');
  assert.ok(isSavedOrder(order, order.requestId));
  assert.ok(!isSavedOrder({}, order.requestId));
  assert.ok(!isSavedOrder(order, 'another-request'));
  assert.ok(!isSavedOrder({ ...order, total: '1.00' }, order.requestId));
  assert.ok(!isSavedOrder({ ...order, items: [] }, order.requestId));
  assert.ok(!isSavedOrder({ ...order, items: [null] }, order.requestId));
  assert.ok(!isSavedOrder({ ...order, shipments: [null] }, order.requestId));
  assert.match(receiptDate(order.createdAt), /27 Nov 2026.*16:00/);
  assert.equal(lineTotal('1899.99', 3), '5699.97');
  assert.equal(lineTotal('0.10', 3), '0.30');
  for (const value of ['-1', 'NaN', '1.001', 'abc']) assert.throws(() => lineTotal(value, 1));
  const html = receiptHtml(order);
  for (const text of ['GORUR GHASH', 'WRONGS &amp; REBELS', 'Diamond Knit Polo', 'W&amp;R Yard Baggy Pants', '3,399', '3,559', order.id, 'Payment due on delivery', 'TOTAL DUE']) assert.ok(html.includes(text), text);
  assert.ok(!html.includes('Paid with'));
  const collected = { ...order, paymentStatus: 'COLLECTED' };
  assert.equal(totalLabel(collected), 'TOTAL COLLECTED');
  assert.match(paymentLabel(collected), /collection recorded/);
  assert.equal(totalLabel({ ...order, status: 'CANCELLED' }), 'ORDER TOTAL');
  assert.match(paymentLabel({ ...order, status: 'CANCELLED' }), /no payment due/);
  assert.equal(totalLabel({ ...order, paymentStatus: 'REFUNDED' }), 'ORDER TOTAL');
  assert.equal(paymentLabel({ ...order, paymentStatus: 'REFUNDED' }), 'Refund recorded');
  const malicious = { ...order, items: [{ ...order.items[0], name: '<script>alert("x")</script><img src=x onerror=alert(1)>' }] };
  assert.ok(!/<script\b/i.test(receiptHtml(malicious)));
  assert.ok(receiptHtml(malicious).includes('&lt;script&gt;'));

  // Verify actual download/print helpers use escaped saved data and never submit
  // checkout again. Printing is stubbed here so tests cannot trigger a real job.
  let capturedBlob, clicked = false, removed = false, printed = false, afterPrint;
  const original = { document: global.document, window: global.window, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  const anchor = { click: () => { clicked = true; }, remove: () => { removed = true; } };
  const frame = { style: {}, contentWindow: { addEventListener: (_name, fn) => { afterPrint = fn; }, focus: () => {}, print: () => { printed = true; } }, remove: () => { removed = true; } };
  global.window = { setTimeout: () => 0 };
  global.document = { createElement: tag => tag === 'a' ? anchor : frame, body: { appendChild: () => {} } };
  URL.createObjectURL = blob => { capturedBlob = blob; return 'blob:receipt'; };
  URL.revokeObjectURL = () => {};
  try {
    downloadReceipt(order);
    assert.ok(clicked && removed);
    assert.equal(anchor.download, 'DESYR-01234567.html');
    assert.equal(await capturedBlob.text(), html);
    removed = false;
    printReceipt(malicious);
    assert.ok(frame.srcdoc.includes('&lt;script&gt;'));
    assert.ok(!/<script\b/i.test(frame.srcdoc));
    frame.onload(); assert.ok(printed);
    afterPrint(); assert.ok(removed);
  } finally {
    global.document = original.document; global.window = original.window;
    URL.createObjectURL = original.create; URL.revokeObjectURL = original.revoke;
  }
  console.log('PASS: snapshot receipt amounts/brands, exact line totals, Dhaka dates, COD/cancel/refund wording, HTML escaping, download and print cleanup.');
})().catch(error => { console.error(error); process.exit(1); });
