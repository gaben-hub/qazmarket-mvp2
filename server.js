const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pgDatabase, createStore, HttpError, isUUID } = require('./db/store');
const publicDir = path.join(__dirname,'public');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.jpg':'image/jpeg','.png':'image/png'};
const CSP="default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
function send(res,status,body) {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
  res.end(JSON.stringify(body));
}
async function json(req) {
  if (!(req.headers['content-type']||'').startsWith('application/json')) throw new HttpError(415,'JSON required');
  const chunks=[]; let bytes=0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes>1200000) throw new HttpError(413,'Request too large');
    chunks.push(chunk);
  }
  try { const v=JSON.parse(Buffer.concat(chunks).toString()); if (!v || typeof v!=='object' || Array.isArray(v)) throw Error(); return v; }
  catch { throw new HttpError(400,'Invalid JSON'); }
}
function guest(req,res) {
  let id=(req.headers.cookie||'').match(/(?:^|;\s*)qm_guest=([^;]+)/)?.[1];
  if (!isUUID(id)) {
    id=randomUUID();
    res.setHeader('Set-Cookie','qm_guest='+id+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000'+(process.env.RENDER==='true'||process.env.NODE_ENV==='production'?'; Secure':''));
  }
  return id;
}
function authCookie(res,token){
 res.setHeader('Set-Cookie','qm_auth='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+(token?604800:0)+(process.env.RENDER==='true'||process.env.NODE_ENV==='production'?'; Secure':''));
}
function makeServer(store) {
 const attempts=new Map();
  return http.createServer(async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',CSP);
    try {
      const url = new URL(req.url,'http://localhost');
      const pathname=url.pathname, method=req.method;
      if (pathname==='/api/health' && method==='GET') {
        await store.health(); return send(res,200,{status:'ok',database:'postgresql'});
      }
      if (pathname.startsWith('/api/')) {
        const token=(req.headers.cookie||'').match(/(?:^|;\s*)qm_auth=([^;]+)/)?.[1];
        if(pathname==='/api/auth/me' && method==='GET') return send(res,200,{user:await store.auth.session(token)});
        if(pathname==='/api/auth/logout' && method==='POST'){await store.auth.logout(token);authCookie(res,'');return send(res,200,{ok:true});}
        if((pathname==='/api/auth/register'||pathname==='/api/auth/login') && method==='POST'){
          const now=Date.now(), key=req.socket.remoteAddress;
          for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);
          const a=attempts.get(key)||{count:0,until:now+60000};
          if(a.count>=30)throw new HttpError(429,'Too many attempts. Try again in one minute.');
          a.count++;attempts.set(key,a);
          const data=await json(req);
          if(pathname.endsWith('/register'))return send(res,201,{user:await store.auth.register(data)});
          const result=await store.auth.login(data);await store.auth.logout(token);authCookie(res,result.token);return send(res,200,{user:result.user});
        }
        const user=token?await store.auth.session(token):null;
        const id=user?user.id:guest(req,res);
        if (pathname==='/api/products' && method==='GET') return send(res,200,await store.products());
        if (pathname==='/api/products' && method==='POST') return send(res,201,await store.addProduct(await json(req)));
        if (pathname==='/api/orders' && method==='GET') return send(res,200,await store.orders(id));
        if (pathname==='/api/orders' && method==='POST') return send(res,201,await store.placeOrder(id,await json(req)));
        // UUID is a private receipt code. The shared receipt omits personal delivery details.
        if (pathname.startsWith('/api/orders/') && method==='GET') return send(res,200,await store.order(pathname.slice('/api/orders/'.length)));
        return send(res,404,{error:'API route not found'});
      }
      if (method!=='GET' && method!=='HEAD') return send(res,405,{error:'Method not allowed'});
      const relative=pathname==='/'?'index.html':decodeURIComponent(pathname.slice(1));
      const full=path.resolve(publicDir,relative);
      if (!full.startsWith(publicDir+path.sep) || !mime[path.extname(full)]) return send(res,404,{error:'Not found'});
      let body;
      try {body=await fs.readFile(full);} catch {return send(res,404,{error:'Not found'});}
      res.writeHead(200,{'content-type':mime[path.extname(full)],'cache-control':relative==='index.html'?'no-cache':'public, max-age=300'});
      res.end(method==='HEAD'?undefined:body);
    } catch (err) {
      if (err instanceof HttpError) return send(res,err.status,{error:err.message});
      console.error('Request error:',err.message);
      if (!res.headersSent) return send(res,503,{error:'Service temporarily unavailable. Please retry.'});
      res.end();
    }
  });
}
async function main() {
  if (!process.env.DATABASE_URL) throw Error('DATABASE_URL is required. Connect a PostgreSQL database.');
  const db=pgDatabase(process.env.DATABASE_URL);
  try {
    const store=await createStore(db), server=makeServer(store);
    server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('QazMarket connected to PostgreSQL, HTTP server ready.'));
    const stop=()=>server.close(()=>db.close().then(()=>process.exit(0)));
    process.on('SIGTERM',stop); process.on('SIGINT',stop);
  } catch (err) { await db.close(); throw err; }
}
if (require.main===module) main().catch(err=>{console.error('Startup failed:',err.message);process.exitCode=1;});
module.exports={makeServer};
