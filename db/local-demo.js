// Local demonstration backed by PostgreSQL compiled to WebAssembly.
// Render always uses server.js and the managed DATABASE_URL.
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {createStore}=require('./store');
const {makeServer}=require('../server');
(async()=>{
  const engine=new PGlite(path.join(__dirname,'..','.local-db'));
  const store=await createStore({query:(q,p)=>engine.query(q,p),transaction:fn=>engine.transaction(fn)});
  const server=makeServer(store);
  server.listen(3000,'127.0.0.1',()=>console.log('QazMarket local PostgreSQL demonstration: http://localhost:3000'));
  const stop=()=>server.close(()=>engine.close().then(()=>process.exit(0)));
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
})().catch(e=>{console.error(e.message);process.exitCode=1});
