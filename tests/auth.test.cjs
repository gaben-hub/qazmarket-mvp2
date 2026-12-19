const test=require('node:test');const assert=require('node:assert/strict');const {authStore}=require('../db/auth');
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
test('registration and login validation, hashing and sessions',async()=>{
 const users=new Map(),sessions=new Map();
 const db={async query(q,p){if(q.startsWith('INSERT INTO users')){if(users.has(p[2]))throw Object.assign(Error(),{code:'23505'});users.set(p[2],{id:p[0],name:p[1],email:p[2],password_hash:p[3]});}else if(q.startsWith('SELECT *'))return {rows:[users.get(p[0])].filter(Boolean)};else if(q.startsWith('INSERT INTO auth_sessions'))sessions.set(p[0],p[1]);else if(q.startsWith('SELECT u.id'))return {rows:[...users.values()].filter(u=>u.id===sessions.get(p[0])).map(({id,name,email})=>({id,name,email}))};else if(q.startsWith('DELETE'))sessions.delete(p[0]);return {rows:[]};}};
 const a=authStore(db,HttpError),data={name:'Demo',email:'demo@example.com',password:'Password123',confirmPassword:'Password123'};
 await assert.rejects(a.register({...data,confirmPassword:'wrong'}),/Passwords do not match/);
 await assert.rejects(a.register({...data,email:'bad'}),/Invalid email/);
 await assert.rejects(a.register({...data,password:'short'}),/8–128/);
 const u=await a.register(data);assert.notEqual(users.get(data.email).password_hash,data.password);
 await assert.rejects(a.register(data),/Email already exists/);
 await assert.rejects(a.login({...data,password:'wrong'}),/Invalid email or password/);
 const l=await a.login(data);assert.deepEqual(l.user,u);assert.deepEqual(await a.session(l.token),u);await a.logout(l.token);assert.equal(await a.session(l.token),null);
});
