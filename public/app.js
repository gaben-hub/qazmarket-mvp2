"use strict";
const cats=["All","Electronics","Home & Living","Fashion","Accessories"];
const load=(key,fallback)=>{try{return JSON.parse(localStorage.getItem("qm_"+key))??fallback}catch{return fallback}};
let currentUser=null;
let products=[],cart=load("cart",{}),orders=[],receipt=null,ready=false,busy=false,loadEpoch=0;
let pending=load("request",null);
if (!cart || typeof cart!=="object" || Array.isArray(cart)) cart={};
let filter="All",query="",sort="featured",paymentError=false,checkoutDraft={};
const app=document.getElementById("app"),count=document.getElementById("count");
function remember(key,value){try{localStorage.setItem("qm_"+key,JSON.stringify(value))}catch{}}
const save=()=>remember("cart",cart);
async function api(path,body){const response=await fetch("/api/"+path,{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});const data=await response.json();if(!response.ok)throw new Error(data.error||"Request failed");return data}
async function refresh(){
  const epoch=++loadEpoch;
  try{
    const list=await api("products");
    const mine=await api("orders");
    const session=await api("auth/me");
    const [route,id]=location.hash.slice(1).split("/");
    let found=null;
    if(route==="confirm"&&id){
      try{found=mine.find(o=>o.id===id)||await api("orders/"+encodeURIComponent(id))}catch(e){if(e.message!=="Order not found")throw e}
    }
    if(epoch!==loadEpoch)return;
    currentUser=session.user;products=list;orders=mine;receipt=found;ready=true;
    document.getElementById("dbStatus").textContent="PostgreSQL connected";
    render();
  }catch(e){
    if(epoch!==loadEpoch)return;
    ready=false;document.getElementById("dbStatus").textContent="Database connection unavailable";
    app.innerHTML='<div class="empty"><h2>Unable to load marketplace</h2><p>'+esc(e.message)+'</p><button data-refresh>Retry</button></div>';
  }
}
function demoReceiptLink(id){return location.origin+location.pathname+"#confirm/"+id}
function receiptCode(id){return '<div class="receipt"><label>Order receipt code<input readonly value="'+esc(id)+'" aria-label="Order receipt code"></label><p class="meta">Keep this private code to view your demo order from another device.</p><a class="text-btn" href="'+esc(demoReceiptLink(id))+'">Open receipt</a></div>'}

const money=n=>Number(n).toLocaleString("en-US")+" ₸";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const safeImg=s=>/^assets\/[a-z]+\.jpg$/.test(s)||/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
const img=p=>p.img&&safeImg(p.img)?'<img alt="'+esc(p.name)+'" src="'+esc(p.img)+'">':'<div class="no-image">'+esc(p.category)+'</div>';
const get=id=>products.find(p=>p.id===id);
const go=r=>{if(location.hash==="#"+r)render();else location.hash=r};
function toast(s){const n=document.getElementById("toast");n.textContent=s;n.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>n.classList.remove("show"),2200)}
function update(){for(const id of Object.keys(cart)){const p=get(id);if(!p||!Number.isSafeInteger(cart[id])||cart[id]<=0||p.stock<=0)delete cart[id];else cart[id]=Math.min(cart[id],p.stock)}save();count.textContent=Object.values(cart).reduce((a,b)=>a+b,0)}
function add(id){if(busy)return;const p=get(id);if(!p)return;if((cart[id]||0)>=p.stock)return toast("Stock limit reached");cart[id]=(cart[id]||0)+1;save();update();toast(p.name+" added to cart")}
function change(id,d){if(busy)return;const p=get(id);if(!p)return;const q=(cart[id]||0)+d;if(q>p.stock)return toast("Stock limit reached");if(q<=0)delete cart[id];else cart[id]=q;save();render()}
function remove(id){if(busy)return;delete cart[id];save();render()}
const subtotal=()=>Object.entries(cart).reduce((s,[id,q])=>s+(get(id)?.price||0)*q,0);
const shipping=()=>subtotal()>0?1000:0;
const total=()=>subtotal()+shipping();
const card=p=>'<article class="product"><a class="photo" href="#detail/'+esc(p.id)+'">'+img(p)+'</a><span class="meta">'+esc(p.category)+' · '+esc(p.seller)+'</span><a href="#detail/'+esc(p.id)+'"><h3>'+esc(p.name)+'</h3></a><div class="price">'+money(p.price)+'</div><button data-add="'+esc(p.id)+'" '+(p.stock<=0?"disabled":"")+'>'+(p.stock>0?"Add to cart":"Out of stock")+'</button></article>';
const chips=()=>'<div class="chips">'+cats.map(c=>'<button class="chip '+(c===filter?"active":"")+'" data-filter="'+esc(c)+'">'+esc(c)+'</button>').join("")+'</div>';
function summary(action,label){return '<aside class="panel"><h2>Order summary</h2><div class="summary-line"><span>Subtotal</span><strong>'+money(subtotal())+'</strong></div><div class="summary-line"><span>Delivery</span><strong>'+money(shipping())+'</strong></div><div class="summary-line total"><span>Total</span><span>'+money(total())+'</span></div>'+action+'<p class="meta">'+esc(label||"Demo orders only. No real payment.")+'</p></aside>'}
function home(){return '<section class="hero"><div class="hero-copy"><span class="eyebrow">Made for everyday life</span><h1>Shop smarter.<br>Shop local.</h1><p>Discover useful products from Kazakhstan’s local sellers, all in one marketplace.</p><div class="actions"><a class="btn" href="#catalog">Explore catalog</a><a class="btn secondary" href="#detail/headphones">Featured product</a></div></div><img alt="Forest-green wireless headphones" src="assets/headphones.jpg"></section>'+chips()+'<div class="section-head"><div><h2>Featured products</h2><p>Explore our demo collection.</p></div><a class="btn secondary" href="#catalog">View all</a></div><section class="products">'+products.slice(0,4).map(card).join("")+'</section>'}
function catalog(){let list=products.filter(p=>(filter==="All"||p.category===filter)&&(!query||(p.name+" "+p.category+" "+p.seller).toLowerCase().includes(query.toLowerCase())));if(sort==="asc")list.sort((a,b)=>a.price-b.price);if(sort==="desc")list.sort((a,b)=>b.price-a.price);return '<div class="section-head"><div><h1 style="font-size:38px">Catalog</h1><p>'+list.length+' products'+(query?' matching “'+esc(query)+'”':'')+'</p></div><select class="sort" id="sort" aria-label="Sort products"><option value="featured" '+(sort==="featured"?"selected":"")+'>Featured</option><option value="asc" '+(sort==="asc"?"selected":"")+'>Price: low to high</option><option value="desc" '+(sort==="desc"?"selected":"")+'>Price: high to low</option></select></div>'+chips()+(list.length?'<section class="products">'+list.map(card).join("")+'</section>':'<div class="empty"><h2>No products found</h2><p>Try a different search or category.</p><button data-reset>Clear filters</button></div>')}
function detail(id){let p=get(id);if(!p)return '<div class="empty"><h2>Product not found</h2><a class="btn" href="#catalog">Back to catalog</a></div>';return '<div class="crumb"><a href="#catalog">Catalog</a> / '+esc(p.category)+'</div><div class="product-details"><div class="detail-photo">'+img(p)+'</div><div class="panel detail"><span class="eyebrow">'+esc(p.category)+'</span><h1>'+esc(p.name)+'</h1><span class="price">'+money(p.price)+'</span><p>Seller: '+esc(p.seller)+' · '+p.stock+' in stock</p><p>'+esc(p.description)+'</p><div class="notice">Delivery across Kazakhstan · 1,000 ₸ per order</div><div class="actions"><button data-add="'+esc(p.id)+'" '+(p.stock?"":"disabled")+'>Add to cart</button><button class="secondary" data-buy="'+esc(p.id)+'" '+(p.stock?"":"disabled")+'>Buy now</button></div></div></div>'}
function cartView(){return '<h1 style="font-size:38px">Shopping cart</h1>'+(Object.keys(cart).length?'<div class="split"><div class="panel"><h2>Your items</h2>'+Object.entries(cart).map(([id,q])=>{const p=get(id);return '<div class="line-item"><a class="thumb" href="#detail/'+esc(id)+'">'+img(p)+'</a><div class="item-info"><h3><a href="#detail/'+esc(id)+'">'+esc(p.name)+'</a></h3><span class="meta">'+money(p.price)+' each</span><div class="qty"><button aria-label="Decrease quantity" data-change="'+esc(id)+'" data-delta="-1">−</button><strong>'+q+'</strong><button aria-label="Increase quantity" data-change="'+esc(id)+'" data-delta="1">+</button><button class="text-btn" data-remove="'+esc(id)+'">Remove</button></div></div><strong>'+money(p.price*q)+'</strong></div>'}).join("")+'</div>'+summary('<a class="btn full" href="#checkout">Checkout</a>')+'</div>':'<div class="empty"><h2>Your cart is empty</h2><p>Find something you like in the catalog.</p><a class="btn" href="#catalog">Browse products</a></div>')}
function checkout(){if(!Object.keys(cart).length)return cartView();return '<h1 style="font-size:38px">Checkout</h1><div class="split"><form id="checkoutForm" class="panel form"><h2>Delivery details</h2><label>Full name<input name="name" required placeholder="Your full name" value="'+esc(checkoutDraft.name)+'"></label><label>Phone<input type="tel" name="phone" required minlength="7" placeholder="+7 700 000 0000" value="'+esc(checkoutDraft.phone)+'"></label><label>City<input name="city" required placeholder="Almaty" value="'+esc(checkoutDraft.city)+'"></label><label>Street address<input name="address" required placeholder="Street, house, apartment" value="'+esc(checkoutDraft.address)+'"></label><div class="notice">Demo checkout. Enter fictional delivery details only. No real payment.</div>'+(paymentError?'<div class="error" role="alert">Payment unsuccessful. Please retry or return to your cart.</div>':'')+'<button type="submit">Pay '+money(total())+' (demo)</button><button type="button" class="secondary" data-fail>Simulate payment failure</button><a class="text-btn" href="#cart">Return to cart</a></form>'+summary('<span class="meta">Payment is simulated.</span>')+'</div>'}
function confirm(id){let o=orders.find(o=>o.id===id)||((receipt?.id===id)?receipt:null);if(!o)return '<div class="empty"><h2>Order not found</h2><a class="btn" href="#orders">Find an order</a></div>';return '<div class="success"><span class="eyebrow">Order confirmed</span><h1>Order confirmed!</h1><p>Your demo payment was successful.</p><h2>'+money(o.total)+'</h2><p class="meta">Order saved in PostgreSQL</p><div class="notice">Status: '+esc(o.status)+'</div>'+receiptCode(o.id)+'<div class="actions" style="justify-content:center"><a class="btn" href="#orders">View orders</a><a class="btn secondary" href="#catalog">Continue shopping</a></div></div>'}
function ordersView(){return '<h1 style="font-size:38px">My orders</h1><form id="lookupForm" class="panel form lookup"><h2>Find a saved order</h2><label>Receipt code<input name="code" required placeholder="Paste the receipt code"></label><button type="submit">Find order</button></form>'+(orders.length?orders.map(o=>'<div class="order"><div class="section-head" style="margin:0"><strong>Order '+esc(o.id.slice(0,8).toUpperCase())+'</strong><span class="price">'+money(o.total)+'</span></div><p>'+o.items.map(p=>esc(p.name)+" × "+p.qty).join(" · ")+'</p><span class="notice">'+esc(o.status)+' · Demo payment successful</span><p><a class="text-btn" href="#confirm/'+esc(o.id)+'">View saved receipt</a></p></div>').join(""):'<div class="empty"><h2>No orders yet</h2><p>Complete a demo checkout to see it here.</p><a class="btn" href="#catalog">Shop now</a></div>')}
function seller(){return '<h1 style="font-size:38px">Seller dashboard</h1><div class="split"><div class="panel"><h2>Marketplace listings</h2><div class="seller-list">'+products.map(p=>'<div class="seller-row"><div class="thumb">'+img(p)+'</div><div class="item-info"><strong>'+esc(p.name)+'</strong><span class="meta">'+esc(p.seller)+' · Stock '+p.stock+'</span></div><span class="price">'+money(p.price)+'</span></div>').join("")+'</div></div><form class="form panel" id="sellerForm"><h2>Add a product</h2><label>Product name<input name="name" required maxlength="80" placeholder="Product name"></label><label>Price (KZT)<input name="price" type="number" min="1" max="100000000" required placeholder="15000"></label><label>Stock quantity<input type="number" name="stock" min="1" max="9999" value="10" required></label><label>Category<select name="category">'+cats.slice(1).map(c=>'<option>'+esc(c)+'</option>').join("")+'</select></label><label>Seller name<input name="seller" required maxlength="50" placeholder="Your store"></label><label>Description<textarea required name="description" maxlength="500" rows="3"></textarea></label><label>Product photo (optional)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label><button type="submit">Publish product</button><p class="meta">Listings are saved in the shared PostgreSQL catalog. Public demo seller form.</p></form></div>'}
function authView(route){
 const register=route==='register';
 if(route==='account'&&currentUser)return '<div class="panel auth-panel"><h1>My account</h1><p>Welcome, '+esc(currentUser.name)+'</p><p>'+esc(currentUser.email)+'</p><a class="btn" href="#orders">My orders</a><form id="logoutForm"><button class="secondary" type="submit">Log out</button></form></div>';
 return '<form id="authForm" class="panel form auth-panel" novalidate><h1>'+(register?'Create account':'Log in')+'</h1>'+(register?'<label>Name<input name="name" autocomplete="name"></label>':'')+'<label>Email<input name="email" type="email" autocomplete="email"></label><label>Password<input name="password" type="password" autocomplete="'+(register?'new-password':'current-password')+'"></label>'+(register?'<label>Confirm password<input name="confirmPassword" type="password" autocomplete="new-password"></label>':'')+'<label class="show-password"><input type="checkbox" id="showPassword"> Show passwords</label><div id="authError" class="error" role="alert" hidden></div><button type="submit">'+(register?'Register':'Log in')+'</button><a href="#'+(register?'login':'register')+'">'+(register?'Already registered? Log in':'No account? Register')+'</a></form>';
}
function render(){if(!ready)return;update();let [route,id]=location.hash.slice(1).split("/");document.getElementById("accountLink").textContent=currentUser?"Account":"Login";document.getElementById("accountLink").href=currentUser?"#account":"#login";app.innerHTML=["login","register","account"].includes(route)?authView(route):route==="catalog"?catalog():route==="detail"?detail(id):route==="cart"?cartView():route==="checkout"?checkout():route==="confirm"?confirm(id):route==="orders"?ordersView():route==="seller"?seller():home();document.getElementById("search").value=query;document.title="QazMarket | "+(route||"Home");}
document.getElementById("searchForm").addEventListener("submit",e=>{e.preventDefault();query=document.getElementById("search").value.trim();filter="All";go("catalog")});
app.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;if("refresh" in d){refresh();return}if(busy||!ready)return;if(d.add)add(d.add);if(d.buy){add(d.buy);go("cart")}if(d.change)change(d.change,Number(d.delta));if(d.remove)remove(d.remove);if(d.filter){filter=d.filter;go("catalog")}if("reset" in d){filter="All";query="";render()}if("fail" in d){let f=document.getElementById("checkoutForm");if(!f.reportValidity())return;checkoutDraft=Object.fromEntries(new FormData(f));paymentError=true;render()}});
app.addEventListener("change",e=>{if(e.target.id==="showPassword"){app.querySelectorAll("input[name=password],input[name=confirmPassword]").forEach(x=>x.type=e.target.checked?"text":"password");}if(e.target.id==="sort"){sort=e.target.value;render()}});
function setBusy(form,value){busy=value;form.querySelectorAll("button,input,textarea,select").forEach(el=>el.disabled=value)}
app.addEventListener("submit",async e=>{
  e.preventDefault();
  if(busy||!ready)return;
  const f=e.target,fd=new FormData(f);
  if(f.id==='authForm'||f.id==='logoutForm'){
    setBusy(f,true);
    try{
      if(f.id==='logoutForm'){await api('auth/logout',{});currentUser=null;go('login');}
      else {const data=Object.fromEntries(fd),register=location.hash==='#register';
        if(!data.email.trim()||!data.password||(register&&(!data.name.trim()||!data.confirmPassword)))throw Error('All fields are required');
        if(register){await api('auth/register',data);toast('Registration successful. Please log in.');go('login');}
        else {currentUser=(await api('auth/login',data)).user;toast('Login successful');go('account');}
      }
    }catch(err){const box=f.querySelector('#authError');if(box){box.hidden=false;box.textContent=err.message;}else toast(err.message);}
    finally{setBusy(f,false)}return;
  }
  if(f.id==="lookupForm"){
    const id=String(fd.get("code")||"").trim();
    if(!/^[0-9a-f-]{36}$/i.test(id))return toast("Enter a valid receipt code.");
    setBusy(f,true);
    try{receipt=await api("orders/"+encodeURIComponent(id));go("confirm/"+receipt.id)}
    catch(err){toast(err.message)}
    finally{setBusy(f,false)}
    return;
  }
  if(f.id==="checkoutForm"){
    if(!Object.keys(cart).length)return;
    checkoutDraft=Object.fromEntries(fd);
    const items=Object.entries(cart).map(([id,qty])=>({id,qty})).sort((a,b)=>a.id.localeCompare(b.id));
    const signature=JSON.stringify(items);
    if(pending?.signature!==signature){
      pending={signature,id:crypto.randomUUID()};remember("request",pending)
    }
    setBusy(f,true);
    try{
      receipt=await api("orders",{requestId:pending.id,items,expectedTotal:total(),delivery:checkoutDraft});
      cart={};save();pending=null;remember("request",null);
      checkoutDraft={};paymentError=false;
      orders=[receipt,...orders.filter(o=>o.id!==receipt.id)];
      go("confirm/"+receipt.id);
      toast("Order saved in PostgreSQL");
    }catch(err){
      toast(err.message);
      try{products=await api("products");render()}catch{}
    }finally{setBusy(f,false)}
    return;
  }
  if(f.id==="sellerForm"){
    setBusy(f,true);
    try{
      const file=fd.get("photo");let photo="";
      if(file?.size){
        if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>800000)throw Error("Choose a PNG, JPEG or WebP under 800 KB");
        photo=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(file)})
      }
      const p=await api("products",{name:String(fd.get("name")).trim(),price:Number(fd.get("price")),stock:Number(fd.get("stock")),category:fd.get("category"),seller:String(fd.get("seller")).trim(),description:String(fd.get("description")).trim(),img:photo});
      products.unshift(p);filter="All";query="";
      toast("Product saved in PostgreSQL");go("detail/"+p.id);
    }catch(err){toast(err.message)}
    finally{setBusy(f,false)}
  }
});
window.addEventListener("hashchange",()=>{ready=false;app.innerHTML='<div class="empty"><h2>Loading marketplace…</h2></div>';refresh();window.scrollTo(0,0)});
app.innerHTML='<div class="empty"><h2>Loading marketplace…</h2><p>Connecting to database.</p></div>';
refresh();
