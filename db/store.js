const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const seed = require('./seed.json');
const productCols = 'id,name,category,price,stock,seller,img,description';
const categories = ['Electronics','Home & Living','Fashion','Accessories'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUUID = v => typeof v === 'string' && UUID.test(v);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function check(ok, message, status = 400) {
  if (!ok) throw new HttpError(status, message);
}
function str(value, min, max, field) {
  check(typeof value === 'string', 'Invalid ' + field);
  const v = value.trim();
  check(v.length >= min && v.length <= max, 'Invalid ' + field);
  return v;
}
function integer(value, min, max, field) {
  check(Number.isSafeInteger(value) && value >= min && value <= max, 'Invalid ' + field);
  return value;
}
function productInput(data) {
  const img = data.img === undefined ? '' : str(data.img, 0, 1100000, 'photo');
  check(!img || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(img), 'Invalid photo');
  check(categories.includes(data.category), 'Invalid category');
  return {
    id: 'seller-' + randomUUID(), name: str(data.name, 1, 80, 'name'),
    category: data.category, price: integer(data.price,1,100000000,'price'),
    stock: integer(data.stock,1,9999,'stock'), seller: str(data.seller,1,50,'seller'),
    img, description: str(data.description,1,500,'description')
  };
}
function orderInput(data) {
  check(isUUID(data.requestId), 'Invalid checkout request');
  check(Array.isArray(data.items) && data.items.length > 0 && data.items.length <= 100, 'Invalid cart');
  const ids = new Set();
  const items = data.items.map(it => {
    check(it && typeof it === 'object', 'Invalid cart item');
    const id = str(it.id, 1, 100, 'product');
    check(!ids.has(id), 'Duplicate product');
    ids.add(id);
    return {id, qty:integer(it.qty,1,9999,'quantity')};
  }).sort((a,b) => a.id.localeCompare(b.id));
  // Validate demo delivery fields, but retain only the city to avoid storing personal data.
  check(data.delivery && typeof data.delivery === 'object', 'Delivery details are required');
  str(data.delivery.name,1,100,'name');
  str(data.delivery.phone,7,40,'phone');
  str(data.delivery.address,1,200,'address');
  return {requestId:data.requestId,items,city:str(data.delivery.city,1,100,'city'),expectedTotal:integer(data.expectedTotal,1,Number.MAX_SAFE_INTEGER,'total')};
}
function pgDatabase(url) {
  const pool = new Pool({connectionString:url,max:5,connectionTimeoutMillis:10000});
  pool.on('error', err => console.error('Database pool error:',err.message));
  return {
    query: (q,params) => pool.query(q,params),
    async transaction(fn) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const result = await fn(c); await c.query('COMMIT'); return result; }
      catch (err) { await c.query('ROLLBACK'); throw err; }
      finally { c.release(); }
    },
    close: () => pool.end()
  };
}
async function createStore(db) {
  const schema = await fs.readFile(path.join(__dirname,'schema.sql'),'utf8');
  await db.transaction(async c => {
    await c.query('SELECT pg_advisory_xact_lock(2413)');
    for (const sql of schema.split(';').map(x=>x.trim()).filter(Boolean)) await c.query(sql);
    for (const p of seed) {
      await c.query('INSERT INTO products ('+productCols+') VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING',
        [p.id,p.name,p.category,p.price,p.stock,p.seller,p.img,p.description]);
    }
  });
  async function getOrder(c,id) {
    const {rows:[o]} = await c.query('SELECT id,total,shipping,city,status,created_at FROM orders WHERE id=$1',[id]);
    if (!o) return null;
    const {rows:items} = await c.query('SELECT product_id AS id,name,unit_price AS price,quantity AS qty FROM order_items WHERE order_id=$1 ORDER BY product_id',[id]);
    return {...o,total:Number(o.total),items};
  }
  return {
    auth: require("./auth").authStore(db,HttpError),
    async health() { await db.query('SELECT 1'); },
    async products() {
      return (await db.query('SELECT '+productCols+' FROM products ORDER BY created_at DESC,id')).rows;
    },
    async addProduct(data) {
      const p = productInput(data);
      await db.query('INSERT INTO products ('+productCols+') VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',[p.id,p.name,p.category,p.price,p.stock,p.seller,p.img,p.description]);
      return p;
    },
    async orders(guest) {
      const {rows} = await db.query('SELECT id FROM orders WHERE guest_id=$1 ORDER BY created_at DESC LIMIT 100',[guest]);
      return Promise.all(rows.map(o=>getOrder(db,o.id)));
    },
    async order(id) {
      check(isUUID(id),'Order not found',404);
      const o = await getOrder(db,id); check(o,'Order not found',404); return o;
    },
    async placeOrder(guest,data) {
      const input = orderInput(data);
      return db.transaction(async c => {
        // Serialize checkout retries for the same guest before touching inventory.
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[guest]);
        const existing = (await c.query('SELECT id FROM orders WHERE guest_id=$1 AND request_id=$2',[guest,input.requestId])).rows[0];
        if (existing) return getOrder(c,existing.id);
        let sum=0;
        const lines=[];
        for (const item of input.items) {
          const p = (await c.query('SELECT id,name,price,stock FROM products WHERE id=$1 FOR UPDATE',[item.id])).rows[0];
          check(p && p.stock >= item.qty,'One of the items is no longer in stock.',409);
          sum += p.price*item.qty;
          lines.push({...item,name:p.name,price:p.price});
        }
        const shipping=1000, total=sum+shipping;
        check(Number.isSafeInteger(total) && total === input.expectedTotal,'The cart price changed. Please review your cart.',409);
        const id=randomUUID();
        await c.query('INSERT INTO orders (id,guest_id,request_id,total,shipping,city) VALUES ($1,$2,$3,$4,$5,$6)',[id,guest,input.requestId,total,shipping,input.city]);
        for (const item of lines) {
          await c.query('INSERT INTO order_items (order_id,product_id,name,unit_price,quantity) VALUES ($1,$2,$3,$4,$5)',[id,item.id,item.name,item.price,item.qty]);
          await c.query('UPDATE products SET stock=stock-$1 WHERE id=$2',[item.qty,item.id]);
        }
        return getOrder(c,id);
      });
    }
  };
}
module.exports={pgDatabase,createStore,HttpError,isUUID};
