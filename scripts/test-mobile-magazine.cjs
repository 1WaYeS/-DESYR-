// Run against a served build with an isolated Chrome CDP port (default 9444).
const assert = require('node:assert/strict');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const debuggerUrl = `http://127.0.0.1:${process.env.CDP_PORT || 9444}`;
const site = process.env.TEST_URL || 'http://localhost:5173/';
(async () => {
  const target = await (await fetch(debuggerUrl + '/json/new?about:blank', { method: 'PUT' })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  let id = 0;
  const pending = new Map(), errors = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
    if (message.id) {
      const request = pending.get(message.id); pending.delete(message.id);
      message.error ? request.reject(message.error) : request.resolve(message.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id; pending.set(key, { resolve, reject });
    socket.send(JSON.stringify({ id: key, method, params }));
  });
  const read = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const metrics = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  const tap = async text => {
    const point = await read(`(() => { const b=[...document.querySelectorAll('.flip-magazine-navigation button')].find(b=>b.textContent.includes(${JSON.stringify(text)})); if(!b || b.disabled) throw Error('Unavailable control: '+${JSON.stringify(text)}); const r=b.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const visiblePage = () => read(`document.querySelector('.stf__item[style*="display: block"]').dataset.page`);
  const checkBounds = async () => {
    const bounds = await read(`(() => {const r=s=>{const b=document.querySelector(s).getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom}};return {w:innerWidth,h:innerHeight,book:r('.stf__parent'),slot:r('.flip-magazine-slot'),nav:r('.flip-magazine-navigation'),buttons:[...document.querySelectorAll('.flip-magazine-navigation button')].map(b=>{const r=b.getBoundingClientRect();return {x:r.x,right:r.right,bottom:r.bottom}})}})()`);
    assert.ok(bounds.book.bottom <= bounds.slot.bottom + 1, 'Book must not overlap controls');
    assert.ok(bounds.nav.bottom <= bounds.h + 1, 'Navigation must fit the visible height');
    for (const button of bounds.buttons) assert.ok(button.x >= -1 && button.right <= bounds.w + 1 && button.bottom <= bounds.h + 1, 'Every navigation button must be visible');
  };
  try {
    await send('Runtime.enable'); await send('Page.enable'); await send('Page.bringToFront');
    if (process.env.DELAY_CATALOG === '1') {
      await send('Page.addScriptToEvaluateOnNewDocument', { source: `const realFetch=window.fetch.bind(window);window.fetch=async(...args)=>{const response=await realFetch(...args);if(String(args[0]).endsWith('/api/shop/catalog/'))await new Promise(resolve=>setTimeout(resolve,3500));return response};` });
    }
    if (process.env.LOW_SPEC === '1') {
      await send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await send('Emulation.setHardwareConcurrencyOverride', { hardwareConcurrency: 2 });
      await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator,'deviceMemory',{get:()=>2});` });
    }
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.activeFrames=new Set(); const request=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window); window.requestAnimationFrame=cb=>{let id=request(t=>{activeFrames.delete(id);cb(t)});activeFrames.add(id);return id};window.cancelAnimationFrame=id=>{activeFrames.delete(id);cancel(id)};` });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    for (const brand of ['gorur-ghash', 'guzel', 'wrongs-and-rebels']) {
      await metrics(390, 844);
      await send('Page.navigate', { url: site + '#/brands/' + brand }); await wait(1800);
      await checkBounds(); assert.equal(await visiblePage(), '0');
      if (process.env.LOW_SPEC === '1') assert.ok(await read(`document.documentElement.classList.contains('desyr-lightweight')`), 'Lower-spec devices should use the lighter effects');
      assert.equal(await read(`!![...document.querySelectorAll('.flip-magazine-navigation button')].find(b=>b.textContent.includes('Next page'))`), false, 'Categories must not have a Next shortcut');
      assert.equal(await read(`document.querySelectorAll('.nawabpur-reading').length`), 0, 'Unvisited product spreads must not mount');
      await send('Input.dispatchKeyEvent', { type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39 });
      await wait(150); assert.equal(await visiblePage(), '0', 'Arrow keys must not bypass category selection');
      await tap(brand==='guzel'?'ETHNIC':brand==='gorur-ghash'?'T-SHIRTS':'TOPS');
      await wait(1400); assert.equal(await visiblePage(), '2');
      assert.equal(await read(`document.querySelectorAll('.nawabpur-reading').length`), 1, 'Only the chosen product spread should mount');
      await read(`window.idleMutations=0;window.idleObserver=new MutationObserver(m=>idleMutations+=m.length);idleObserver.observe(document.querySelector('.stf__block'),{subtree:true,attributes:true,attributeFilter:['style']});`);
      await wait(250); assert.equal(await read('idleMutations'), 0, 'Resting pages must not repaint continuously');
      assert.equal(await read('activeFrames.size'), 0, 'Resting books must not schedule animation frames');
      await tap('Next page'); await wait(230);
      assert.ok(await read(`!![...document.querySelectorAll('.stf__item')].find(e=>e.style.display==='block'&&e.style.clipPath.includes('polygon'))`), 'Touch navigation must produce a visible page-curl animation');
      await wait(1250); assert.equal(await visiblePage(), '3');
      await tap('Previous page'); await wait(1400); assert.equal(await visiblePage(), '2');
      for (const [width, height] of [[844,390], [320,568], [430,780], [390,700]]) {
        await metrics(width,height); await wait(350); await checkBounds();
      }
      // Reduced motion still changes the actual rendered page, without a curl.
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await tap('Next page'); await wait(100); assert.equal(await visiblePage(), '3');
      const selectedSize = await read(`(() => {const select=document.querySelector('[data-page="3"] select');const option=[...select.options].find(o=>o.value&&!o.disabled);if(!option)return '';Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,option.value);select.dispatchEvent(new Event('change',{bubbles:true}));return option.value;})()`);
      await tap('Categories'); await wait(150);
      assert.equal(await visiblePage(), '0');
      assert.equal(await read(`document.querySelectorAll('.nawabpur-reading').length`), 1, 'Returning to categories should retain visited spreads');
      await tap(brand==='guzel'?'ETHNIC':brand==='gorur-ghash'?'T-SHIRTS':'TOPS'); await wait(150);
      await tap('Next page'); await wait(150);
      if (selectedSize) assert.equal(await read(`document.querySelector('[data-page="3"] select').value`), selectedSize, 'Selected size should survive returning to categories');
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      await tap('All magazines'); await wait(1600);
      assert.equal(await read(`document.querySelectorAll('.flip-magazine').length`), 0);
      assert.equal(await read('activeFrames.size'), 0, 'Closing the book must cancel its render loop');
      console.log('PASS', brand, 'portrait first load, touch turns, rotation, narrow screens, reduced motion and cleanup');
    }
    // Exercise the homepage-to-book animation with actual touch input as well.
    const cover = await read(`(() => {const r=document.querySelector('.stage .magazine--gorur-ghash').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    const touchCover = async () => {
      await send('Input.dispatchTouchEvent', { type:'touchStart',touchPoints:[cover] });
      await send('Input.dispatchTouchEvent', { type:'touchEnd',touchPoints:[] });
    };
    await touchCover(); await wait(100);
    if (!await read(`!!document.querySelector('.magazine-viewer,.flip-magazine')`)) { await touchCover(); await wait(100); }
    assert.ok(await read(`!!document.querySelector('.magazine-viewer.is-lifting')`), 'Opening must show its lift phase');
    await wait(650);
    assert.ok(await read(`!!document.querySelector('.magazine-viewer.is-opening')`), 'Opening must show its cover-turn phase');
    await wait(1100); await checkBounds();
    // Desktop keeps keyboard turns and deliberately has no hover curl.
    await metrics(1440,900); await wait(350);
    await tap('T-SHIRTS'); await wait(1400);
    const before = await visiblePage();
    await send('Input.dispatchMouseEvent', { type:'mouseMoved',x:1400,y:700 }); await wait(150);
    assert.equal(await visiblePage(), before);
    await send('Input.dispatchKeyEvent', { type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39 });
    await send('Input.dispatchKeyEvent', { type:'keyUp',key:'ArrowRight',code:'ArrowRight' });
    await wait(1400); assert.notEqual(await visiblePage(), before, 'Desktop arrow key must turn a spread');
    assert.deepEqual(errors, []); console.log('Mobile magazine checks passed, including cover opening and desktop keyboard navigation.');
  } finally {
    socket.close(); await fetch(debuggerUrl + '/json/close/' + target.id);
  }
})().catch(error => { console.error(error); process.exit(1); });
