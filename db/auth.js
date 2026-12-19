const {randomUUID,randomBytes,scrypt,timingSafeEqual,createHash}=require('node:crypto');
const {promisify}=require('node:util');
const derive=promisify(scrypt);
const digest=v=>createHash('sha256').update(v).digest('hex');
function authStore(db,HttpError){
 const fail=(status,message)=>{throw new HttpError(status,message)};
 const emailOf=v=>typeof v==='string'?v.trim().toLowerCase():'';
 const validEmail=v=>v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
 const safe=u=>({id:u.id,name:u.name,email:u.email});
 return {
 async register(data){
 const name=typeof data.name==='string'?data.name.trim():''; const email=emailOf(data.email); const p=data.password;
 if(!name||name.length>100)fail(400,'Enter a valid name');
 if(!validEmail(email))fail(400,'Invalid email address');
 if(typeof p!=='string'||p.length<8||p.length>128)fail(400,'Password must contain 8–128 characters');
 if(p!==data.confirmPassword)fail(400,'Passwords do not match');
 const salt=randomBytes(16).toString('hex'); const hash=(await derive(p,salt,64)).toString('hex');
 const u={id:randomUUID(),name,email};
 try{await db.query('INSERT INTO users(id,name,email,password_hash) VALUES ($1,$2,$3,$4)',[u.id,name,email,salt+':'+hash]);}catch(e){if(e.code==='23505')fail(409,'Email already exists');throw e;}
 return u;
 },
 async login(data){
 const email=emailOf(data.email),p=data.password;
 if(typeof p!=='string'||p.length>128||!validEmail(email))fail(401,'Invalid email or password');
 const {rows:[u]}=await db.query('SELECT * FROM users WHERE email=$1',[email]);
 const [salt,hash]=(u?.password_hash||('0'.repeat(32)+':'+ '0'.repeat(128))).split(':');
 const actual=await derive(p,salt,64);
 if(!timingSafeEqual(actual,Buffer.from(hash,'hex'))||!u)fail(401,'Invalid email or password');
 const token=randomBytes(32).toString('hex');
 await db.query('INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval \'7 days\')',[digest(token),u.id]);
 return {user:safe(u),token};
 },
 async session(token){if(!/^[a-f0-9]{64}$/.test(token||''))return null; const {rows:[u]}=await db.query('SELECT u.id,u.name,u.email FROM users u JOIN auth_sessions s ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now()',[digest(token)]);return u||null;},
 async logout(token){if(token)await db.query('DELETE FROM auth_sessions WHERE token_hash=$1',[digest(token)]);}
 };
}
module.exports={authStore};
