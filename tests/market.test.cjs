const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {createStore}=require('../db/store');
const {makeServer}=require('../server');

test('QazMarket HTTP API and persistent PostgreSQL database', async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'qazmarket-test-'));
  let db,server,base;
  function adapter(engine) {
    return {query:(q,p)=>engine.query(q,p),transaction:fn=>engine.transaction(fn)};
  }
  async function boot() {
    db=new PGlite(dir);
    const store=await createStore(adapter(db));
    server=makeServer(store);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    base='http://127.0.0.1:'+server.address().port;
  }
  async function stop() {
    if(server){server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));server=null;}
    if(db){await db.close();db=null;}
  }
  async function call(url,{body,cookie}={}) {
    const response=await fetch(base+url,{headers:{...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    return {code:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const delivery={name:'Test customer',phone:'0000000000',address:'Example street',city:'Almaty'};
  const input={requestId:randomUUID(),items:[{id:'backpack',qty:2}],expectedTotal:26980,delivery};
  const listing={name:'Lamp <1>',description:'New lamp',price:4500,stock:3,seller:'Test shop',category:'Home & Living'};
  let guest,other,product,order;
  try {
    await boot();
    await t.test('DB health, static files and initial catalog',async()=>{
      assert.deepEqual((await call('/api/health')).data,{status:'ok',database:'postgresql'});
      assert.match(await (await fetch(base+'/')).text(),/QazMarket/);
      for(const f of ['app.js','style.css','assets/backpack.jpg']) assert.equal((await fetch(base+'/'+f)).status,200);
      const r=await call('/api/products'); guest=r.cookie;assert.ok(guest);
      assert.equal(r.data.length,5);
      other=(await call('/api/products')).cookie;assert.notEqual(guest,other);
    });
    await t.test('Product is persisted and visible from another session',async()=>{
      const r=await call('/api/products',{cookie:guest,body:listing});
      assert.equal(r.code,201);product=r.data;
      assert.ok((await call('/api/products',{cookie:other})).data.some(p=>p.id===product.id&&p.price===4500));
      assert.equal((await call('/api/products',{body:{...listing,price:-1}})).code,400);
    });
    await t.test('Price is checked on the server and stock cannot go negative',async()=>{
      const bad=await call('/api/orders',{cookie:guest,body:{...input,expectedTotal:1}});
      assert.equal(bad.code,409);
      const badStock=await call('/api/orders',{cookie:guest,body:{...input,items:[{id:'backpack',qty:99}]}});
      assert.equal(badStock.code,409);
      assert.equal((await call('/api/products')).data.find(p=>p.id==='backpack').stock,10);
    });
    await t.test('Order and items saved in a transaction, retry is idempotent',async()=>{
      const placed=await call('/api/orders',{cookie:guest,body:input});
      assert.equal(placed.code,201);order=placed.data;
      assert.equal(order.total,26980);assert.equal(order.items[0].qty,2);
      assert.equal((await call('/api/orders',{cookie:guest,body:input})).data.id,order.id);
      assert.equal((await call('/api/products')).data.find(p=>p.id==='backpack').stock,8);
      assert.equal((await call('/api/orders',{cookie:guest})).data.length,1);
      assert.equal((await call('/api/orders',{cookie:other})).data.length,0);
      const receipt=await call('/api/orders/'+order.id,{cookie:other});
      assert.equal(receipt.data.total,26980);assert.equal(receipt.data.address,undefined);assert.equal(receipt.data.phone,undefined);
      assert.equal((await call('/api/orders/'+randomUUID())).code,404);
    });
    await t.test('Products, orders and inventory survive an application/database restart',async()=>{
      await stop();await boot();
      const products=(await call('/api/products',{cookie:guest})).data;
      assert.equal(products.length,6);
      assert.ok(products.some(p=>p.id===product.id));
      assert.equal(products.find(p=>p.id==='backpack').stock,8);
      assert.equal((await call('/api/orders',{cookie:guest})).data[0].id,order.id);
      assert.equal((await call('/api/orders/'+order.id,{cookie:other})).data.total,26980);
    });
    await t.test('Website purchase, payment failure/retry and second-device receipt',async()=>{
      const {JSDOM,CookieJar}=require('jsdom');
      const wait=async fn=>{for(let i=0;i<200;i++){const a=fn();if(a)return a;await new Promise(r=>setTimeout(r,20));}throw Error('UI did not reach the expected state')};
      async function openBrowser(hash){
        const jar=new CookieJar(), markup=await(await fetch(base)).text();
        const dom=new JSDOM(markup,{url:base+'/'+hash,runScripts:'outside-only',cookieJar:jar});
        const w=dom.window;
        w.scrollTo=()=>{};
        w.fetch=async (route,opts={})=>{
          const url=new URL(route,w.location.href).href;
          const cookie=await jar.getCookieString(url);
          const r=await fetch(url,{...opts,headers:{...opts.headers,...(cookie?{Cookie:cookie}:{})}});
          for(const token of r.headers.getSetCookie())await jar.setCookie(token,url);
          return r;
        };
        w.eval(await fs.readFile(path.join(__dirname,'../public/app.js'),'utf8'));
        return dom;
      }
      let buyer,viewer;
      try{
        buyer=await openBrowser('#detail/backpack');const w=buyer.window,d=w.document;
        await wait(()=>d.querySelector('[data-buy="backpack"]')).then(el=>el.click());
        await wait(()=>d.querySelector('a[href="#checkout"]')).then(el=>el.click());
        const f=await wait(()=>d.querySelector('#checkoutForm'));
        for(const [key,v] of Object.entries(delivery))f.elements.namedItem(key).value=v;
        f.querySelector('[data-fail]').click();
        assert.match(d.querySelector('.error').textContent,/Payment unsuccessful/);
        const retry=d.querySelector('#checkoutForm');
        retry.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true}));
        const code=await wait(()=>d.querySelector('.receipt input')?.value);
        assert.equal((await call('/api/orders/'+code)).data.total,13990);
        viewer=await openBrowser('#orders');const w2=viewer.window,d2=w2.document;
        const lookup=await wait(()=>d2.querySelector('#lookupForm'));
        lookup.elements.namedItem('code').value=code;
        lookup.dispatchEvent(new w2.SubmitEvent('submit',{bubbles:true,cancelable:true}));
        await wait(()=>d2.querySelector('.receipt input')?.value===code);
        assert.match(d2.querySelector('.success h2').textContent,/13,990/);
      } finally {buyer?.window.close();viewer?.window.close();}
    });
  } finally {await stop();await fs.rm(dir,{recursive:true,force:true});}
});
