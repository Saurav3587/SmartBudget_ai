
"use strict";
var $=function(s,r){return (r||document).querySelector(s)};
var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function icon(n,cls){return '<svg class="ic '+(cls||"")+'"><use href="#i-'+n+'"/></svg>'}
function todayYmd(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
function monthKey(offset){var d=new Date();d.setDate(1);d.setMonth(d.getMonth()-offset);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")}
var MONTHS=[0,1,2,3].map(function(o){var k=monthKey(o),d=new Date(k+"-02T00:00:00");return{k:k,label:d.toLocaleDateString("en-IN",{month:"long",year:"numeric"}),short:d.toLocaleDateString("en-IN",{month:"short"})}}).concat([{k:"all",label:"All Time",short:"All Time"}]);
var EXP_CATS=[["Food","food","t-red"],["Transport","car","t-amber"],["Shopping","bag","t-accent"],["Bills","receipt","t-dark"],["Health","heart","t-green"],["Fun","film","t-accent"],["Education","book2","t-amber"],["Other","dots","t-dark"]];
var INC_CATS=[["Salary","brief","t-green"],["Business","trend","t-accent"],["Freelance","zap","t-amber"],["Interest","wallet","t-green"],["Gift","gift","t-red"],["Refund","refresh","t-dark"],["Rental","home","t-accent"],["Other","dots","t-dark"]];
var CAT_COLORS=["#FF6A3D","#D92D20","#FFB25E","#12805C","#E64F22","#DB2777","#B54708","#8A6D5C","#93370D","#0B6E57"];
var uid=100;
function E(date,type,cat,note,amount){return{id:++uid,date:date,type:type,cat:cat,note:note,amount:amount}}
var state={
 tab:"home",month:monthKey(0),hidden:false,filter:"all",search:"",visible:6,
 updateBanner:false,keepSignedIn:true,goal:"Track UPI spends",terms:false,
 user:{name:"",email:"",phone:"",emailVerified:false,phoneVerified:false,pendingEmail:"",pendingPhone:"",photo:null},
 entries:[],
 customCats:[],budgets:{overall:0,cats:{},custom:[]},
 trendSeed:[],
 auto:{enabled:false,alerts:true,trusted:"",captured:[]},
 chat:[{from:"bot",text:"Ask me about your spending, savings or budgets — I answer from your ledger."}],
 resendCooldown:0
};
function monthLabel(k){for(var i=0;i<MONTHS.length;i++)if(MONTHS[i].k===k)return MONTHS[i].label;return k}
function inMonth(e,k){return k==="all"||e.date.slice(0,7)===k}
function entriesFor(k){return state.entries.filter(function(e){return inMonth(e,k)}).sort(function(a,b){return b.date.localeCompare(a.date)||b.id-a.id})}
function totals(k){var t={income:0,expense:0};entriesFor(k).forEach(function(e){t[e.type==="income"?"income":"expense"]+=e.amount});t.net=t.income-t.expense;t.savings=t.net;t.rate=t.income?Math.round(t.net/t.income*100):0;return t}
function money(n){if(state.hidden)return "₹ ••••";var neg=n<0;return (neg?"−₹":"₹")+Math.abs(Math.round(n)).toLocaleString("en-IN")}
function moneySigned(e){return (e.type==="income"?"+":"−")+money(e.amount).replace("−","")}
function catMeta(cat,type){var list=type==="income"?INC_CATS:EXP_CATS;for(var i=0;i<list.length;i++)if(list[i][0]===cat)return list[i];return[cat,"dots","t-accent"]}
function fmtDate(d){var p=d.split("-");var m=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];return parseInt(p[2],10)+" "+m[parseInt(p[1],10)-1]+" "+p[0]}
function dayLabel(d){if(d===todayYmd())return "Today";var y=new Date();y.setDate(y.getDate()-1);if(d===y.getFullYear()+"-"+String(y.getMonth()+1).padStart(2,"0")+"-"+String(y.getDate()).padStart(2,"0"))return "Yesterday";return fmtDate(d)}

/* loader + toast queue */
var toastQueue=[],toastBusy=false;
function showLoader(text,ms,cb){$("#loaderText").textContent=text||"Loading…";$("#loader").classList.add("on");setTimeout(function(){$("#loader").classList.remove("on");if(cb)cb()},ms||900)}
function toast(msg,undoFn){toastQueue.push({msg:msg,undoFn:undoFn});pumpToast()}
function pumpToast(){if(toastBusy||!toastQueue.length)return;toastBusy=true;var t=toastQueue.shift();$("#toastText").textContent=t.msg;var b=$("#toastBtn");b.style.display=t.undoFn?"":"none";b.onclick=function(){hideToast();if(t.undoFn)t.undoFn()};$("#toast").classList.add("show");setTimeout(hideToast,t.undoFn?4200:2800)}
function hideToast(){if(!toastBusy)return;$("#toast").classList.remove("show");setTimeout(function(){toastBusy=false;pumpToast()},460)}

/* sheet */
function openSheet(title,sub,html){$("#sheetTitle").textContent=title;var s=$("#sheetSub");s.textContent=sub||"";s.style.display=sub?"":"none";$("#sheetBody").innerHTML=html;$("#sheet").scrollTop=0;$("#scrim").classList.add("open");$("#sheet").classList.add("open")}
function closeSheet(){$("#scrim").classList.remove("open");$("#sheet").classList.remove("open")}
$("#scrim").addEventListener("click",closeSheet);
$("#sheetClose").addEventListener("click",closeSheet);
(function(){var startY=null,sheet=$("#sheet");$("#grabZone").addEventListener("pointerdown",function(e){startY=e.clientY;sheet.style.transition="none"});
 document.addEventListener("pointermove",function(e){if(startY===null)return;var dy=Math.max(0,e.clientY-startY);sheet.style.transform="translateY("+dy+"px)"});
 document.addEventListener("pointerup",function(e){if(startY===null)return;var dy=e.clientY-startY;startY=null;sheet.style.transition="";sheet.style.transform="";if(dy>90)closeSheet()})})();


/* ---------- REAL BACKEND WIRING ---------- */
var accessToken=null;
function cleanPhone(v){var d=String(v||"").replace(/\D/g,"");return d.length>10?d.slice(-10):d}
function apiError(data,fallback){if(!data)return fallback;var m=data.detail||data.message||data.error;if(Array.isArray(m))m=m.map(function(x){return x.msg||x.message||JSON.stringify(x)}).join(", ");return typeof m==="string"&&m?m:fallback}
async function rawFetch(path,opts){opts=opts||{};var headers=Object.assign({"Content-Type":"application/json"},opts.headers||{});
 if(accessToken&&!opts.public)headers.Authorization="Bearer "+accessToken;
 if(state.hidden)headers["X-Kuberix-Hide-Balances"]="1";
 var res=await fetch(path,{method:opts.method||"GET",credentials:"include",headers:headers,body:opts.body});
 return res}
async function refreshToken(){try{var res=await fetch("/api/auth/refresh",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:"{}"});
 if(!res.ok)return false;var d=await res.json().catch(function(){return{}});if(d.access_token){accessToken=d.access_token;return true}return false}catch(e){return false}}
async function api(path,opts){opts=opts||{};var res=await rawFetch(path,opts);
 if(res.status===401&&!opts.public&&await refreshToken())res=await rawFetch(path,opts);
 var data=await res.json().catch(function(){return{}});
 if(!res.ok)throw new Error(apiError(data,"Something went wrong. Please try again."));
 return data}
async function apiDownload(path,name){var res=await rawFetch(path,{});
 if(res.status===401&&await refreshToken())res=await rawFetch(path,{});
 if(!res.ok){var d=await res.json().catch(function(){return{}});throw new Error(apiError(d,"Export failed. Verify your email first."))}
 var blob=await res.blob();var url=URL.createObjectURL(blob);var a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url)},1500)}
function busy(text){$("#loaderText").textContent=text||"Loading…";$("#loader").classList.add("on")}
function unbusy(){$("#loader").classList.remove("on")}
async function runBusy(text,fn){busy(text);try{return await fn()}finally{unbusy()}}
function mapUser(u){if(!u)return;state.user={name:u.name||"",email:u.email||"",phone:u.phone||"",emailVerified:!!u.email_verified,phoneVerified:!!u.phone_verified,pendingEmail:u.pending_email||"",pendingPhone:u.pending_phone||"",photo:u.profile_photo||null}}
function titleCat(c){c=String(c||"Other");var low=c.toLowerCase();
 if(low==="travel")return "Transport";if(low==="entertainment")return "Fun";
 return c.charAt(0).toUpperCase()+c.slice(1)}
function mapTx(t){var date=String(t.date||t.created_at||todayYmd()).slice(0,10);
 return{id:t.id,date:date,type:t.type,cat:titleCat(t.category||t.source||t.title||"Other"),note:t.note||t.description||t.title||"",amount:Number(t.amount)||0}}
async function loadData(){
 var me=await api("/api/auth/me");mapUser(me.user||me);
 var results=await Promise.all([api("/api/transactions?limit=500&offset=0"),api("/api/budgets")]);
 var tx=results[0],b=results[1];
 state.entries=(tx.transactions||tx.items||[]).map(mapTx).sort(function(a,b2){return b2.date.localeCompare(a.date)});
 var _cats={};Object.keys(b.category_limits||{}).forEach(function(k){_cats[titleCat(k)]=b.category_limits[k]});state.budgets={overall:Number(b.overall_limit)||0,cats:_cats,custom:(b.custom_categories||[]).map(function(n){return{name:n,limit:Number((b.category_limits||{})[n])||0}})};
 state.customCats=b.custom_categories||[];
 // trend from entries, last 6 months
 state.trendSeed=[5,4,3,2,1].map(function(o){var k=monthKey(o),d=new Date(k+"-02T00:00:00");
  return{m:d.toLocaleDateString("en-IN",{month:"short"}),exp:state.entries.filter(function(e){return e.type==="expense"&&e.date.slice(0,7)===k}).reduce(function(s,e){return s+e.amount},0)}});
 renderAll();
}
async function saveEntryApi(draft,amt,note){
 var body=draft.type==="expense"?{amount:amt,category:draft.cat,description:note,date:draft.date}:{amount:amt,source:draft.cat,note:note,date:draft.date};
 var path="/api/"+(draft.type==="income"?"income":"expenses")+(draft.id?"/"+encodeURIComponent(draft.id):"");
 return api(path,{method:draft.id?"PUT":"POST",body:JSON.stringify(body),headers:{"Idempotency-Key":(window.crypto&&crypto.randomUUID)?crypto.randomUUID():"kb-"+Date.now()}});
}
function fileDataUrl(f){return new Promise(function(resolve,reject){var r=new FileReader();r.onload=function(){resolve(String(r.result))};r.onerror=reject;r.readAsDataURL(f)})}
if("serviceWorker" in navigator){window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})})}

/* ---------- AUTH ---------- */
var authMode="login";
function fieldHTML(id,label,iconName,type,placeholder,extra){return '<p class="label">'+label+'</p><div class="field" id="f-'+id+'">'+icon(iconName)+'<input id="'+id+'" type="'+type+'" placeholder="'+placeholder+'" '+(extra||"")+'/></div>'}
function pwField(id,label,placeholder){return '<p class="label">'+label+'</p><div class="field" id="f-'+id+'">'+icon("lock")+'<input id="'+id+'" type="password" placeholder="'+placeholder+'" autocomplete="current-password"/><button class="eye-toggle" data-eye="'+id+'" aria-label="Show or hide password">'+icon("eye")+'</button></div>'}

function authHero(title,sub){
 return '<div class="viz" aria-hidden="true"><div class="ccard"><div class="row1"><span class="brand"><b><svg viewBox="-14 -8 128 128"><defs><linearGradient id="gHero" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB25E"/><stop offset="1" stop-color="#FF6A3D"/></linearGradient></defs><path d="M62 18a34 34 0 1 0 12 42" fill="none" stroke="url(#gHero)" stroke-width="17" stroke-linecap="round"/><path d="M34 48a30 30 0 1 0 34 28" fill="none" stroke="url(#gHero)" stroke-width="17" stroke-linecap="round"/></svg></b>Kuberix</span><span class="upi">UPI</span></div>'
 +'<div class="bal"><small>Total balance</small><strong>\u20B948,250</strong></div>'
 +'<div class="foot"><span class="num">\u2022\u2022\u2022\u2022 4021</span><svg class="spark" viewBox="0 0 104 30" fill="none"><path d="M2,24 C14,22 20,14 32,15 C44,16 50,7 64,8 C78,9 88,3 102,2" stroke="rgba(255,255,255,.28)" stroke-width="2" stroke-linecap="round"/><path class="line" d="M2,24 C14,22 20,14 32,15 C44,16 50,7 64,8 C78,9 88,3 102,2" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/><circle cx="102" cy="2" r="3" fill="#fff"/></svg></div></div>'
 +'<div class="txn t1"><span class="amt in">+ \u20B92,400</span><small>UPI \u00B7 Salary</small></div>'
 +'<div class="txn t2"><span class="amt out">\u2212 \u20B9349</span><small>Food delivery</small></div>'
 +'<div class="txn t3"><span class="amt in">+ \u20B9850</span><small>Cashback</small></div></div>'
 +'<div class="hero-copy"><h2>'+title+'</h2><p>'+sub+'</p></div>'
 +'<div class="trust"><span>'+icon("shield","sm")+'Secure sign-in</span><span>'+icon("lock","sm")+'Your data stays yours</span><span>'+icon("zap","sm")+'30-second setup</span></div>';
}
function renderAuth(){
 var h="";
 if(authMode==="login"){
  h='<div class="auth-screen on">'+authHero('Every rupee.<br/><span class="hl">Fully tracked.</span>','Sign in to see your UPI ledger, budgets and insights \u2014 all in one place.')
  +'<div class="auth-sheet">'
  +fieldHTML("loginId","EMAIL OR MOBILE NUMBER","mail","text","you@example.com or 98765 43210",'autocomplete="username"')
  +pwField("loginPw","PASSWORD","Your password")
  +'<p class="hint" id="authHint"></p>'
  +'<p class="link-row" style="text-align:right;margin:0"><button id="forgotLink">Forgot password?</button></p>'
  +'<button class="btn" id="loginBtn">Sign In</button>'
  +'<button class="toggle-row" id="keepToggle"><span><b>Keep me signed in</b><small>Stay signed in on this device for 30 days</small></span><span class="switch '+(state.keepSignedIn?"on":"")+'"><i></i></span></button>'
  +'<p class="link-row">New to Kuberix? <button id="registerLink">Create account</button></p>'
  +'<p class="terms">By continuing you agree to Kuberix\'s <b>Terms</b> and <b>Privacy Policy</b>.</p></div></div>';
 }else if(authMode==="register"){
  var goals=["Track UPI spends","Save more","Split bills easily"];
  h='<div class="auth-screen on">'+authHero('Start your<br/><span class="hl">ledger.</span>','Tell us who you are. Your budgets and insights will feel like yours from day one.')
  +'<div class="auth-sheet">'
  +fieldHTML("regName","FULL NAME","user","text","e.g. Saurav Kumar",'autocomplete="name"')
  +fieldHTML("regEmail","EMAIL ADDRESS","mail","email","you@example.com",'autocomplete="email"')
  +fieldHTML("regPhone","MOBILE NUMBER","phone","tel","98765 43210",'autocomplete="tel"')
  +pwField("regPw","CREATE A PASSWORD","At least 8 characters")
  +'<p class="label">YOUR FIRST GOAL</p><div class="chips" id="goalChips">'+goals.map(function(g){return '<button class="chip accent-on '+(state.goal===g?"on":"")+'" data-goal="'+g+'">'+g+'</button>'}).join("")+'</div>'
  +'<button class="check-row" id="termsCheck"><span class="check-box '+(state.terms?"on":"")+'">'+icon("check")+'</span><span>I agree to the <b>Terms of Service</b> and <b>Privacy Policy</b>.</span></button>'
  +'<p class="hint" id="authHint"></p>'
  +'<button class="btn" id="registerBtn">Create my account</button>'
  +'<p class="link-row">Already have an account? <button id="loginLink">Sign In</button></p></div></div>';
 }else if(authMode==="forgot"){
  h='<div class="auth-screen on">'+authHero('Locked out?<br/><span class="hl">No stress.</span>','Enter your email and we will send you a one-time code to set a new password.')+'<div class="auth-sheet">'
  +fieldHTML("forgotEmail","EMAIL","mail","email","you@example.com",'autocomplete="email"')
  +'<p class="hint" id="authHint"></p>'
  +'<button class="btn" id="forgotBtn" style="margin-top:8px">Send reset code</button>'
  +'<p class="link-row">Remembered it? <button id="loginLink">Back to Sign In</button></p></div></div>';
 }else if(authMode==="otp"){
  h='<div class="auth-screen on">'+authHero('Enter the<br/><span class="hl">code.</span>','We sent a 6-digit code to '+esc(state.resetEmail||"your email")+'.')+'<div class="auth-sheet">'
  +'<p class="label">ONE-TIME CODE</p><div class="otp-row" id="otpRow"><input inputmode="numeric" maxlength="1" aria-label="Code digit 1"/><input inputmode="numeric" maxlength="1" aria-label="Code digit 2"/><input inputmode="numeric" maxlength="1" aria-label="Code digit 3"/><input inputmode="numeric" maxlength="1" aria-label="Code digit 4"/><input inputmode="numeric" maxlength="1" aria-label="Code digit 5"/><input inputmode="numeric" maxlength="1" aria-label="Code digit 6"/></div>'
  +'<p class="hint" id="authHint"></p>'
  +'<button class="btn" id="otpBtn" style="margin-top:8px">Verify code</button>'
  +'<p class="link-row">Did not get it? <button id="resendOtp">Resend code</button></p>'
  +'<p class="link-row" style="margin-top:2px"><button id="loginLink">Back to Sign In</button></p></div></div>';
 }else if(authMode==="newpass"){
  h='<div class="auth-screen on">'+authHero('One last<br/><span class="hl">step.</span>','Choose a strong password you will remember this time.')+'<div class="auth-sheet">'
  +pwField("newPw","NEW PASSWORD","At least 8 characters")
  +pwField("newPw2","CONFIRM PASSWORD","Type it again")
  +'<p class="hint" id="authHint"></p>'
  +'<button class="btn" id="newPassBtn" style="margin-top:8px">Reset password</button></div></div>';
 }else if(authMode==="success"){
  h='<div class="auth-screen on"><div class="success-wrap"><div class="success-disc"><svg viewBox="0 0 24 24"><path d="m4.5 12.5 5 5 10-11"/></svg></div>'
  +'<h2 style="margin-top:26px">You\'re in, '+esc(state.user.name.split(" ")[0])+'.</h2><p class="sub" style="max-width:300px;margin-left:auto;margin-right:auto">Your Kuberix ledger is ready.</p>'
  +'<div class="mini-ledger"><div><span>UPI Ledger</span><b>Synced</b></div><div><span>Smart Budgets</span><b>Ready</b></div><div><span>First goal</span><b>'+esc(state.goal)+'</b></div></div>'
  +'<button class="btn" id="enterBtn" style="margin-top:18px">Open my Kuberix</button></div></div>';
 }
 $("#authBody").innerHTML=h;
 $$("[data-eye]").forEach(function(b){b.addEventListener("click",function(){var i=$("#"+b.getAttribute("data-eye"));i.type=i.type==="password"?"text":"password";b.innerHTML=icon(i.type==="password"?"eye":"eyeoff")})});
 var go=function(m){var order=["login","register","forgot","otp","newpass","success"];var dir=order.indexOf(m)>=order.indexOf(authMode)?"from-right":"from-left";authMode=m;renderAuth();var sc=$("#authBody .auth-screen");if(sc)sc.classList.add(dir);$("#auth").scrollTop=0};
 var hint=function(msg,fieldId){var el=$("#authHint");if(el)el.textContent=msg;if(fieldId){var f=$("#f-"+fieldId);if(f){f.classList.remove("err");void f.offsetWidth;f.classList.add("err")}}};
 if($("#loginBtn"))$("#loginBtn").addEventListener("click",function(){
   var id=$("#loginId").value.trim(),pw=$("#loginPw").value;
   if(!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)||/^\+?[\d\s-]{10,15}$/.test(id)))return hint("Enter a valid email or phone number.","loginId");
   if(pw.length<4)return hint("Enter your password.","loginPw");
   runBusy("Signing you in…",async function(){try{
      var body=id.indexOf("@")>-1?{email:id,password:pw,remember_me:state.keepSignedIn}:{phone:cleanPhone(id),password:pw,remember_me:state.keepSignedIn};
      var d=await api("/api/auth/login",{method:"POST",public:true,body:JSON.stringify(body)});
      accessToken=d.access_token||accessToken;mapUser(d.user);await loadData();go("success");
    }catch(e){hint(e.message,"loginId")}})});
 if($("#keepToggle"))$("#keepToggle").addEventListener("click",function(){state.keepSignedIn=!state.keepSignedIn;renderAuth()});
 if($("#forgotLink"))$("#forgotLink").addEventListener("click",function(){go("forgot")});
 if($("#registerLink"))$("#registerLink").addEventListener("click",function(){go("register")});
 if($("#loginLink"))$("#loginLink").addEventListener("click",function(){go("login")});
 $$("#goalChips .chip").forEach(function(c){c.addEventListener("click",function(){state.goal=c.getAttribute("data-goal");renderAuth()})});
 if($("#termsCheck"))$("#termsCheck").addEventListener("click",function(){state.terms=!state.terms;renderAuth()});
 if($("#registerBtn"))$("#registerBtn").addEventListener("click",function(){
   var name=$("#regName").value.trim(),email=$("#regEmail").value.trim(),phone=$("#regPhone").value.trim(),pw=$("#regPw").value;
   if(name.length<2)return hint("Enter your full name.","regName");
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return hint("Enter a valid email address.","regEmail");
   if(phone.replace(/\D/g,"").length<10)return hint("Enter a valid phone number.","regPhone");
   if(pw.length<8)return hint("Password must be at least 8 characters.","regPw");
   if(!state.terms)return hint("Please agree to the Terms and Privacy Policy.");
   runBusy("Creating your account…",async function(){try{
      var d=await api("/api/auth/register",{method:"POST",public:true,body:JSON.stringify({name:name,email:email,phone:cleanPhone(phone),password:pw,remember_me:true})});
      accessToken=d.access_token||accessToken;mapUser(d.user);try{localStorage.setItem("kuberix_goal",state.goal)}catch(e){}
      await loadData();go("success");
    }catch(e){hint(e.message,"regEmail")}})});
 if($("#forgotBtn"))$("#forgotBtn").addEventListener("click",function(){
   var email=$("#forgotEmail").value.trim();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return hint("Enter a valid email address.","forgotEmail");
   state.resetEmail=email;runBusy("Sending reset code…",async function(){try{
      await api("/api/auth/forgot-password",{method:"POST",public:true,body:JSON.stringify({identifier:email})});go("otp");
    }catch(e){hint(e.message,"forgotEmail")}})});
 var otpInputs=$$("#otpRow input");
 otpInputs.forEach(function(inp,i){inp.addEventListener("input",function(){inp.value=inp.value.replace(/\D/g,"");if(inp.value&&i<otpInputs.length-1)otpInputs[i+1].focus()});
  inp.addEventListener("keydown",function(e){if(e.key==="Backspace"&&!inp.value&&i>0)otpInputs[i-1].focus()})});
 if($("#otpBtn"))$("#otpBtn").addEventListener("click",function(){
   var code=otpInputs.map(function(i){return i.value}).join("");
   if(code.length<6)return hint("Enter the full 6-digit code.");
   state.resetCode=code;go("newpass")});
 if($("#resendOtp"))$("#resendOtp").addEventListener("click",function(){runBusy("Resending code…",async function(){try{await api("/api/auth/forgot-password",{method:"POST",public:true,body:JSON.stringify({identifier:state.resetEmail})});toast("A new code was sent to "+(state.resetEmail||"your email"))}catch(e){hint(e.message)}})});
 if($("#newPassBtn"))$("#newPassBtn").addEventListener("click",function(){
   if($("#newPw").value.length<8)return hint("Password must be at least 8 characters.","newPw");
   if($("#newPw").value!==$("#newPw2").value)return hint("Passwords do not match.","newPw2");
   runBusy("Resetting password…",async function(){try{
      await api("/api/auth/reset-password",{method:"POST",public:true,body:JSON.stringify({identifier:state.resetEmail,otp:state.resetCode,new_password:$("#newPw").value})});
      go("login");toast("Password reset. Sign in with your new password.");
    }catch(e){hint(e.message,"newPw")}})});
 if($("#enterBtn"))$("#enterBtn").addEventListener("click",function(){enterApp()});
}
function washTo(cb){var w=$("#pageWash");w.classList.remove("run");void w.offsetWidth;w.classList.add("run");setTimeout(cb,340);setTimeout(function(){w.classList.remove("run")},900)}
function enterApp(){washTo(function(){$("#auth").classList.add("gone");$("#app").classList.add("on");renderAll();requestAnimationFrame(movePill)})}
function signOutToLogin(){washTo(function(){$("#app").classList.remove("on");$("#auth").classList.remove("gone");authMode="login";renderAuth();$("#auth").scrollTop=0})}

/* ---------- shared bits ---------- */
function monthChips(){return '<div class="month-row" role="group" aria-label="Select month">'+MONTHS.map(function(m){return '<button class="chip '+(state.month===m.k?"on":"")+'" data-month="'+m.k+'">'+m.short+'</button>'}).join("")+'</div>'}
function bindMonthChips(root){$$("[data-month]",root).forEach(function(c){c.addEventListener("click",function(){state.month=c.getAttribute("data-month");state.visible=6;renderAll()})})}
function entryRow(e,isNew){var m=catMeta(e.cat,e.type);
 return '<button class="entry'+(isNew?" new":"")+'" data-entry="'+e.id+'"><span class="tile '+m[2]+'">'+icon(m[1])+'</span><span class="meta"><b>'+esc(e.note||e.cat)+'</b><small>'+esc(e.cat)+' · '+dayLabel(e.date)+'</small></span><span class="amt '+(e.type==="income"?"in":"")+'">'+moneySigned(e)+'</span></button>'}
function bindEntries(root){$$("[data-entry]",root).forEach(function(r){r.addEventListener("click",function(){openAddSheet(r.getAttribute("data-entry"))})})}
function budgetSpent(cat){var k=state.month==="all"?monthKey(0):state.month;return entriesFor(k).filter(function(e){return e.type==="expense"&&(!cat||e.cat===cat)}).reduce(function(s,e){return s+e.amount},0)}
function barHTML(spent,limit){var pct=limit?Math.min(100,Math.round(spent/limit*100)):0;var cls=spent>limit?"over":pct>=80?"warn":"";return '<div class="bar"><i class="'+cls+'" data-w="'+pct+'"></i></div>'}
function animateBars(root){requestAnimationFrame(function(){setTimeout(function(){$$(".bar i[data-w]",root||document).forEach(function(b){b.style.width=b.getAttribute("data-w")+"%"});
 $$(".trend .colbar",root||document).forEach(function(b,i){b.style.transitionDelay=(i*70)+"ms";b.style.transform="scaleY(1)"});
 $$(".growth",root||document).forEach(function(g){g.classList.add("go")})},60)})}
function avatarHTML(cls){return '<div class="avatar '+(cls||"")+'">'+(state.user.photo?'<img src="'+state.user.photo+'" alt="Profile photo"/>':esc(state.user.name.trim().charAt(0).toUpperCase()||"K"))+'</div>'}

/* ---------- HOME ---------- */
function renderHome(){
 var t=totals(state.month),recent=entriesFor(state.month).slice(0,5);
 var spent=budgetSpent(null),limit=state.budgets.overall,left=limit-spent;
 var qa=[["Add","plus","t-accent","add-expense"],["Scan","scan","t-amber","scan"],["Import","upload","t-green","import"]];
 var qa2=[["Income","down","t-green","add-income"],["Voice","mic","t-accent","voice"],["Advisor","spark","t-amber","advisor"],["Auto-Track","zap","t-dark","autotrack"],["Invest","trend","t-amber","invest"]];
 $("#scr-home").innerHTML=
 '<div class="topbar"><div class="brand-row"><div class="logo"><svg class="loop-logo" viewBox="-14 -8 128 128" aria-hidden="true"><defs><linearGradient id="gHome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB25E"/><stop offset="1" stop-color="#FF6A3D"/></linearGradient></defs><path d="M62 18a34 34 0 1 0 12 42" fill="none" stroke="url(#gHome)" stroke-width="17" stroke-linecap="round"/><path d="M34 48a30 30 0 1 0 34 28" fill="none" stroke="url(#gHome)" stroke-width="17" stroke-linecap="round"/></svg></div><span class="wordmark">kuber<em>ix</em></span></div>'
 +'<button class="icon-btn" id="homeMap" aria-label="Feature map">'+icon("map")+'</button>'
 +'<button class="icon-btn" id="homeBell" aria-label="Notifications">'+icon("bell")+'<span class="dot"></span></button></div>'
 +'<div class="stagger">'
 +(state.updateBanner?'<div class="update-banner">'+icon("refresh")+'<p><b>Update available.</b> A newer version of Kuberix is ready.</p><button id="updRefresh">Refresh</button><button class="dismiss" id="updDismiss" aria-label="Dismiss update">'+icon("x","sm")+'</button></div>':"")
 +monthChips()
 +'<div class="balance-card"><div class="btop"><span class="blbl">TOTAL BALANCE</span><button class="eye-btn" id="eyeBtn" aria-label="'+(state.hidden?"Show balances":"Hide balances")+'">'+icon(state.hidden?"eyeoff":"eye")+'</button></div>'
 +'<div class="bamt">'+money(t.net)+'</div><div class="bcard-num">•••• 3587</div>'
 +'<div class="bcard-row"><div><small>Income</small><b>'+money(t.income)+'</b></div><div><small>Expense</small><b>'+money(t.expense)+'</b></div><div><small>Saved</small><b>'+money(t.savings)+'</b></div></div></div>'
 +'<div class="row-between" style="margin-top:14px"><span style="font-size:13px;font-weight:700;color:var(--muted)">Last synced just now</span><button class="btn soft small" id="refreshBtn">'+icon("refresh","sm")+'Refresh</button></div>'
 +'<div class="sec-head"><h3>Quick actions</h3></div>'
 +'<div class="qa-grid">'+qa.map(function(q){return '<button class="qa" data-qa="'+q[3]+'"><span class="tile '+q[2]+'">'+icon(q[1])+'</span>'+q[0]+'</button>'}).join("")+'</div>'
 +'<div class="sec-head"><h3>Budgets</h3><button data-qa="budgets">Manage '+icon("chev","sm")+'</button></div>'
 +'<div class="card" style="padding:18px"><div class="row-between"><div><b style="font-size:15.5px">Monthly budget</b><div style="font-size:12.5px;font-weight:700;color:var(--muted);margin-top:2px">'+(state.hidden?"Hidden":money(spent)+" spent of "+money(limit))+'</div></div><b style="font-size:16px;color:'+(left<0?"var(--red)":"var(--green)")+'">'+(state.hidden?"₹ ••••":money(Math.abs(left))+(left<0?" over":" left"))+'</b></div>'
 +barHTML(spent,limit)
 +(left<0&&!state.hidden?'<div style="margin-top:10px;font-size:12.5px;font-weight:800;color:var(--red)">Over budget — time to slow down.</div>':"")
 +'</div>'
 +'<div class="sec-head"><h3>Recent</h3><button id="seeAll">See all '+icon("chev","sm")+'</button></div>'
 +'<div class="card ledger">'+(recent.length?recent.map(function(e){return entryRow(e)}).join(""):'<div class="empty"><span class="tile">'+icon("book")+'</span>No entries in '+monthLabel(state.month)+' yet.<br/>Tap + to add your first one.</div>')+'</div>'
 +'<div class="sec-head"><h3>More tools</h3></div>'
 +'<div class="qa-grid more-grid">'+qa2.map(function(q){return '<button class="qa" data-qa="'+q[3]+'"><span class="tile '+q[2]+'">'+icon(q[1])+'</span>'+q[0]+'</button>'}).join("")+'</div>'
 +'</div>';
 bindMonthChips($("#scr-home"));bindEntries($("#scr-home"));animateBars($("#scr-home"));
 $("#eyeBtn").addEventListener("click",function(){state.hidden=!state.hidden;renderAll();toast(state.hidden?"Balances hidden":"Balances visible")});
 $("#refreshBtn").addEventListener("click",function(){runBusy("Refreshing your ledger…",async function(){try{await loadData();toast("Ledger is up to date")}catch(e){toast(e.message)}})});
 $("#homeBell").addEventListener("click",function(){openNotifications()});
 $("#homeMap").addEventListener("click",openFeatureMap);
 $("#seeAll").addEventListener("click",function(){switchTab("activity")});
 if($("#updDismiss"))$("#updDismiss").addEventListener("click",function(){state.updateBanner=false;renderHome()});
 if($("#updRefresh"))$("#updRefresh").addEventListener("click",function(){showLoader("Updating Kuberix…",1100,function(){state.updateBanner=false;renderHome();toast("You are on the latest version")})});
 $$("[data-qa]",$("#scr-home")).forEach(function(b){b.addEventListener("click",function(){runQuickAction(b.getAttribute("data-qa"))})});
}
function runQuickAction(a){
 if(a==="add-expense")openAddSheet(null,"expense");
 else if(a==="add-income")openAddSheet(null,"income");
 else if(a==="scan")openScan();
 else if(a==="import")openImport();
 else if(a==="voice")openVoice();
 else if(a==="advisor")openAdvisor();
 else if(a==="autotrack")openAutoTrack();
 else if(a==="budgets")openBudgets();
 else if(a==="invest")switchTab("invest");
}
function openNotifications(){
 openSheet("Notifications","Budget alerts and Auto-Track confirmations land here.",
 '<div class="mini-row"><span class="tile t-amber">'+icon("target")+'</span><span class="meta"><b>Budget check</b><small>You have used '+Math.round(budgetSpent(null)/state.budgets.overall*100)+'% of your December budget.</small></span></div>'
 +'<div class="mini-row"><span class="tile t-green">'+icon("zap")+'</span><span class="meta"><b>Auto-Track recorded ₹640</b><small>Swiggy via Google Pay · Today</small></span></div>'
 +'<div class="mini-row"><span class="tile t-accent">'+icon("spark")+'</span><span class="meta"><b>Advisor tip</b><small>Food is your top category this month.</small></span></div>'
 +'<button class="btn soft" id="notifOk" style="margin-top:18px">Got it</button>');
 $("#notifOk").addEventListener("click",closeSheet);
}

/* ---------- ACTIVITY ---------- */
function filteredActivity(){
 var list=entriesFor(state.month);
 if(state.filter!=="all")list=list.filter(function(e){return e.type===state.filter});
 if(state.search){var q=state.search.toLowerCase();list=list.filter(function(e){return (e.note+" "+e.cat).toLowerCase().indexOf(q)>-1})}
 return list;
}
function renderActivity(){
 var list=filteredActivity(),shown=list.slice(0,state.visible);
 var groups={},order=[];
 shown.forEach(function(e){if(!groups[e.date]){groups[e.date]=[];order.push(e.date)}groups[e.date].push(e)});
 var body=order.map(function(d){var dayNet=groups[d].reduce(function(s,e){return s+(e.type==="income"?e.amount:-e.amount)},0);
  return '<div class="day-head"><b>'+dayLabel(d)+'</b><i></i><small>'+(dayNet>=0?"+":"−")+money(Math.abs(dayNet)).replace("−","")+'</small></div>'+groups[d].map(function(e){return entryRow(e)}).join("")}).join("");
 $("#scr-activity").innerHTML=
 '<div class="topbar"><div class="page-title"><h2>Activity</h2><small>Every entry, searchable</small></div>'
 +'<button class="icon-btn" id="actMap" aria-label="Feature map">'+icon("map")+'</button></div>'
 +monthChips()
 +'<div class="search" style="margin-top:14px">'+icon("search")+'<input id="actSearch" placeholder="Search note or category…" value="'+esc(state.search)+'"/></div>'
 +'<div class="chips" style="margin-top:14px">'+[["all","All"],["expense","Expenses"],["income","Income"]].map(function(f){return '<button class="chip '+(state.filter===f[0]?"on":"")+'" data-filter="'+f[0]+'">'+f[1]+'</button>'}).join("")+'</div>'
 +'<p class="count-note">'+list.length+' matching '+(list.length===1?"entry":"entries")+' · '+monthLabel(state.month)+'</p>'
 +'<div class="card ledger">'+(shown.length?body:'<div class="empty"><span class="tile">'+icon("search")+'</span>Nothing matches.<br/>Try a different search or month.</div>')+'</div>'
 +(list.length>state.visible?'<button class="btn ghost" id="loadMore" style="margin-top:16px">Load more ('+(list.length-state.visible)+' remaining)</button>':"")
 +'<div class="export-row"><button class="btn soft" id="expMonth">'+icon("download","sm")+'Export month CSV</button><button class="btn soft" id="expFull">'+icon("download","sm")+'Export full CSV</button></div>';
 bindMonthChips($("#scr-activity"));bindEntries($("#scr-activity"));
 $("#actMap").addEventListener("click",openFeatureMap);
 var search=$("#actSearch");
 search.addEventListener("input",function(){state.search=search.value;state.visible=6;var pos=search.selectionStart;renderActivity();var s2=$("#actSearch");s2.focus();s2.setSelectionRange(pos,pos)});
 $$("[data-filter]",$("#scr-activity")).forEach(function(c){c.addEventListener("click",function(){state.filter=c.getAttribute("data-filter");state.visible=6;renderActivity()})});
 if($("#loadMore"))$("#loadMore").addEventListener("click",function(){state.visible+=6;renderActivity()});
 $("#expMonth").addEventListener("click",function(){exportCSV(state.month)});
 $("#expFull").addEventListener("click",function(){exportCSV("all")});
}

/* ---------- ANALYTICS ---------- */
function renderAnalytics(){
 var t=totals(state.month);
 var prevKey=state.month===monthKey(0)?"2026-11":state.month==="2026-11"?"2026-10":state.month==="2026-10"?"2026-09":null;
 var prev=prevKey?totals(prevKey):null;
 var cats={};entriesFor(state.month).filter(function(e){return e.type==="expense"}).forEach(function(e){cats[e.cat]=(cats[e.cat]||0)+e.amount});
 var catList=Object.keys(cats).map(function(c){return{cat:c,amt:cats[c]}}).sort(function(a,b){return b.amt-a.amt});
 var top=catList[0];
 var circ=2*Math.PI*54,offset=0;
 var arcs=catList.map(function(c,i){var frac=t.expense?c.amt/t.expense:0;var len=frac*circ;var a='<circle cx="66" cy="66" r="54" fill="none" stroke="'+CAT_COLORS[i%CAT_COLORS.length]+'" stroke-width="17" stroke-dasharray="'+Math.max(0,len-2)+' '+circ+'" stroke-dashoffset="'+(-offset)+'"/>';offset+=len;return a}).join("");
 var trend=state.trendSeed.concat([{m:"Dec",exp:totals(monthKey(0)).expense}]);
 var maxTrend=Math.max.apply(null,trend.map(function(x){return x.exp}).concat([1]));
 var deltaHTML="";
 if(prev&&state.month!=="all"){var diff=t.expense-prev.expense;var pct=prev.expense?Math.round(Math.abs(diff)/prev.expense*100):0;
  deltaHTML='<span class="delta '+(diff<=0?"good":"bad")+'">'+icon(diff<=0?"down":"up","sm")+(diff<=0?"Spent ":"Spent ")+money(Math.abs(diff))+(prev.expense?" ("+pct+"%)":"")+' vs '+monthLabel(prevKey).split(" ")[0]+'</span>'}
 $("#scr-analytics").innerHTML=
 '<div class="topbar"><div class="page-title"><h2>Analytics</h2><small>Where the money goes</small></div>'
 +'<button class="icon-btn" id="anaMap" aria-label="Feature map">'+icon("map")+'</button></div>'
 +monthChips()
 +(t.income===0&&t.expense===0
   ?'<div class="card" style="margin-top:16px"><div class="empty"><span class="tile">'+icon("chart")+'</span>No data for '+monthLabel(state.month)+' yet.<br/>Add an entry and your charts will appear here.</div></div>'
   :'<div class="stagger">'
   +'<div class="trio" style="margin-top:16px"><div class="box in"><small>'+icon("down","sm")+'Income</small><b>'+money(t.income)+'</b></div>'
   +'<div class="box out"><small>'+icon("up","sm")+'Expenses</small><b>'+money(t.expense)+'</b></div>'
   +'<div class="box save"><small>'+icon("wallet","sm")+'Savings</small><b>'+money(t.savings)+'</b></div></div>'
   +'<div class="card" style="padding:18px;margin-top:12px"><div class="row-between"><div><b style="font-size:15.5px">Savings rate</b><div style="font-size:12.5px;font-weight:700;color:var(--muted);margin-top:2px">Share of income kept</div></div><b style="font-size:22px;color:var(--accent-dark)">'+(state.hidden?"••%":t.rate+"%")+'</b></div>'+barHTML(Math.max(0,t.rate),100)
   +(deltaHTML?'<div style="margin-top:14px">'+deltaHTML+'</div>':"")+'</div>'
   +(top?'<div class="sec-head"><h3>Spending by category</h3></div>'
   +'<div class="card donut-wrap"><div class="donut"><svg width="132" height="132" viewBox="0 0 132 132"><circle cx="66" cy="66" r="54" fill="none" stroke="#F7E4D2" stroke-width="17"/>'+arcs+'</svg><div class="center"><small>Total spent</small><b>'+money(t.expense)+'</b></div></div>'
   +'<div class="legend">'+catList.slice(0,5).map(function(c,i){return '<div><i style="background:'+CAT_COLORS[i%CAT_COLORS.length]+'"></i><span>'+esc(c.cat)+'</span><b>'+(state.hidden?"••%":Math.round(c.amt/t.expense*100)+"%")+'</b></div>'}).join("")+'</div></div>'
   +'<div class="card" style="padding:16px 18px;margin-top:12px;display:flex;gap:13px;align-items:center"><span class="tile t-red">'+icon(catMeta(top.cat,"expense")[1])+'</span><div style="flex:1;min-width:0"><b style="font-size:15.5px">Top category: '+esc(top.cat)+'</b><div style="font-size:13px;font-weight:600;color:var(--muted);margin-top:2px">'+money(top.amt)+' · '+(state.hidden?"••":Math.round(top.amt/t.expense*100))+'% of spending</div></div></div>'
   +'<div class="sec-head"><h3>Category breakdown</h3></div>'
   +'<div class="card" style="padding:6px 18px">'+catList.map(function(c){var m=catMeta(c.cat,"expense");return '<div class="cat-row"><span class="tile '+m[2]+'">'+icon(m[1])+'</span><span class="cmeta"><b>'+esc(c.cat)+'</b>'+barHTML(c.amt,top.amt)+'</span><span class="camt"><b>'+money(c.amt)+'</b><small>'+(state.hidden?"••%":Math.round(c.amt/t.expense*100)+"%")+'</small></span></div>'}).join("")+'</div>':"")
   +'<div class="sec-head"><h3>6-month spending trend</h3></div>'
   +'<div class="card trend">'+trend.map(function(x,i){var h=Math.max(4,Math.round(x.exp/maxTrend*92));return '<div class="col'+(i===trend.length-1?" today":"")+'"><span class="v">'+(state.hidden?"••":"₹"+Math.round(x.exp/1000)+"k")+'</span><div class="colbar" style="height:'+h+'px"></div><span class="d">'+x.m+'</span></div>'}).join("")+'</div>'
   +'</div>');
 bindMonthChips($("#scr-analytics"));animateBars($("#scr-analytics"));
 $("#anaMap").addEventListener("click",openFeatureMap);
}

/* ---------- INVEST ---------- */
function renderInvest(){
 $("#scr-invest").innerHTML=
 '<div class="topbar"><div class="page-title"><h2>Invest</h2><small>Grow what you save</small></div></div>'
 +'<div class="stagger"><div class="invest-hero"><span class="soon">'+icon("zap","sm")+'COMING SOON</span>'
 +'<h3>Investing,<br/><em>the Kuberix way.</em></h3>'
 +'<p>We are building a simple way to put your savings to work, right from the ledger you already keep. No clutter, no jargon.</p>'
 +'<svg class="growth" viewBox="0 0 340 110" aria-hidden="true"><path class="fillpath" d="M0 96 C60 88 90 70 140 66 C190 62 220 40 270 30 L340 12 L340 110 L0 110 Z"/><path class="line" d="M0 96 C60 88 90 70 140 66 C190 62 220 40 270 30 L340 12"/></svg></div>'
 +'<button class="btn" id="investBack" style="margin-top:18px">'+icon("home","sm")+'Back to Home</button></div>';
 animateBars($("#scr-invest"));
 $("#investBack").addEventListener("click",function(){switchTab("home")});
}

/* ---------- PROFILE ---------- */
function menuRow(action,icn,tile,title,sub,tag,danger){
 return '<button class="menu-row'+(danger?" danger":"")+'" data-menu="'+action+'"><span class="tile '+tile+'">'+icon(icn)+'</span><span class="mmeta"><b>'+title+'</b><small>'+sub+'</small></span>'+(tag||"")+'<span class="chev">'+icon("chev","sm")+'</span></button>';
}
function renderProfile(){
 var u=state.user;
 $("#scr-profile").innerHTML=
 '<div class="cover"><div class="who-row">'+avatarHTML()+'<div style="flex:1;min-width:0"><b class="name">'+esc(u.name)+'</b><small>'+esc(u.email)+'</small><small>'+esc(u.phone)+'</small></div>'
 +'<button class="eye-btn" id="profMap" aria-label="Feature map">'+icon("map")+'</button></div></div>'
 +'<div class="stagger">'
 +'<div class="sec-head"><h3>Account</h3></div><div class="card menu-card">'
 +menuRow("photo","camera","t-accent","Profile photo",u.photo?"Photo set — tap to change or remove":"Add a photo so it feels like yours")
 +menuRow("edit","user","t-accent","Edit profile","Name, email and phone",
   u.emailVerified?'<span class="tag green">Email verified</span>':'<span class="tag amber">Email pending</span>')
 +menuRow("password","lock","t-dark","Change password","Keep your account secure")
 +menuRow("hide","eye","t-dark","Hide balances",state.hidden?"Balances are hidden everywhere":"Mask amounts across the app",
   '<span class="switch '+(state.hidden?"on":"")+'"><i></i></span>')
 +'</div>'
 +'<div class="sec-head"><h3>Your data</h3></div><div class="card menu-card">'
 +menuRow("export-csv","download","t-green","Export CSV","This month or full history"+(u.emailVerified?"":" · email verification needed"))
 +menuRow("export-json","download","t-green","JSON backup","Full backup of your ledger"+(u.emailVerified?"":" · email verification needed"))
 +menuRow("import","upload","t-amber","Import statement","CSV, TXT or PDF from your bank")
 +menuRow("autotrack","zap","t-amber","Auto-Track","UPI notifications, recorded for you",
   state.auto.enabled?'<span class="tag green">On</span>':'<span class="tag amber">Paused</span>')
 +'</div>'
 +'<div class="sec-head"><h3>App</h3></div><div class="card menu-card">'
 +menuRow("invest","trend","t-amber","Invest","Grow what you save",'<span class="tag soon">Coming soon</span>')
 +menuRow("featuremap","map","t-accent","Feature map","Where every Kuberix feature lives")
 +menuRow("pwa","phone","t-dark","Install app","Add Kuberix to your home screen (PWA)")
 +menuRow("legal","shield","t-dark","Terms & Privacy","The details, in plain words")
 +'</div>'
 +'<div class="sec-head"><h3>Session</h3></div><div class="card menu-card">'
 +menuRow("signout-all","shield","t-amber","Sign out all devices","Revoke every active session")
 +menuRow("signout","logout","t-dark","Sign out","Sign out on this device")
 +menuRow("delete","trash","t-red","Delete account","Permanently remove your data","",true)
 +'</div>'
 +'<p class="version">Kuberix · v1.0<br/>Your ledger, synced securely.</p>'
 +'</div>';
 $("#profMap").addEventListener("click",openFeatureMap);
 $$("[data-menu]",$("#scr-profile")).forEach(function(b){b.addEventListener("click",function(){profileAction(b.getAttribute("data-menu"))})});
}
function profileAction(a){
 if(a==="photo")openPhoto();
 else if(a==="edit")openEditProfile();
 else if(a==="password")openChangePassword();
 else if(a==="hide"){state.hidden=!state.hidden;renderAll();toast(state.hidden?"Balances hidden":"Balances visible")}
 else if(a==="export-csv")openExportChoice();
 else if(a==="export-json")exportJSON();
 else if(a==="import")openImport();
 else if(a==="autotrack")openAutoTrack();
 else if(a==="invest")switchTab("invest");
 else if(a==="featuremap")openFeatureMap();
 else if(a==="pwa")installPWA();
 else if(a==="legal")openLegal();
 else if(a==="signout-all")askSheet("Sign out all devices?","Every phone and browser signed in to your account will be signed out, including this one.","Sign out everywhere",function(){runBusy("Revoking sessions…",async function(){try{await api("/api/auth/logout-all",{method:"POST",body:"{}"})}catch(e){}accessToken=null;signOutToLogin();toast("Signed out on all devices")})});
 else if(a==="signout")askSheet("Sign out?","You can sign back in anytime with your email or phone and password.","Sign out",function(){runBusy("Signing out…",async function(){try{await api("/api/auth/logout",{method:"POST",body:"{}"})}catch(e){}accessToken=null;signOutToLogin()})});
 else if(a==="delete")openDeleteAccount();
}
function askSheet(title,sub,cta,fn){
 openSheet(title,sub,'<button class="btn danger" id="askYes" style="margin-top:16px">'+cta+'</button><button class="btn ghost" id="askNo" style="margin-top:10px">Cancel</button>');
 $("#askYes").addEventListener("click",function(){closeSheet();fn()});
 $("#askNo").addEventListener("click",closeSheet);
}


"use strict";
/* ---------- ADD / EDIT ENTRY ---------- */
var addDraft=null;
function openAddSheet(editId,type){
 var e=editId?state.entries.filter(function(x){return String(x.id)===String(editId)})[0]:null;
 addDraft={id:e?e.id:null,type:e?e.type:(type||"expense"),cat:e?e.cat:null,amount:e?e.amount:"",note:e?e.note:"",date:e?e.date:todayYmd()};
 renderAddSheet();
}
function renderAddSheet(){
 var d=addDraft,cats=(d.type==="income"?INC_CATS:EXP_CATS).concat(state.customCats.map(function(c){return[c,"spark","t-accent"]}));
 if(!d.cat||!cats.some(function(c){return c[0]===d.cat}))d.cat=cats[0][0];
 openSheet(d.id?"Edit entry":"Add entry",d.id?"Change anything, or delete it below.":"Amount, category, done.",
 '<div class="segmented '+(d.type==="income"?"income":"")+'"><span class="thumb"></span>'
 +'<button data-type="expense" class="'+(d.type==="expense"?"on":"")+'">'+icon("up","sm")+'Expense</button>'
 +'<button data-type="income" class="'+(d.type==="income"?"on":"")+'">'+icon("down","sm")+'Income</button></div>'
 +'<div class="amount-field"><span class="rs">₹</span><input id="addAmount" inputmode="numeric" placeholder="0" value="'+esc(d.amount)+'" aria-label="Amount"/></div>'
 +'<p class="label">'+(d.type==="income"?"SOURCE":"CATEGORY")+'</p>'
 +'<div class="cat-grid">'+cats.map(function(c){return '<button data-cat="'+esc(c[0])+'" class="'+(d.cat===c[0]?"on":"")+'"><span class="tile '+c[2]+'">'+icon(c[1])+'</span>'+esc(c[0])+'</button>'}).join("")+'</div>'
 +(d.type==="expense"?'<div class="inline-add"><div class="field">'+icon("plus")+'<input id="customCat" placeholder="Custom category name"/></div><button class="btn soft small" id="addCustomCat" style="height:58px">Add</button></div>':"")
 +'<p class="label">NOTE</p><div class="field">'+icon("book")+'<input id="addNote" placeholder="What was this for?" value="'+esc(d.note)+'"/></div>'
 +'<p class="label">DATE</p><div class="field">'+icon("calendar")+'<input id="addDate" type="date" value="'+d.date+'" max=todayYmd()/></div>'
 +'<p class="hint" id="addHint"></p>'
 +'<button class="btn" id="addSave">'+(d.id?"Save changes":"Add "+d.type)+'</button>'
 +(d.id?'<button class="btn ghost" id="addDelete" style="margin-top:10px;color:var(--red)">'+icon("trash","sm")+'Delete entry</button>':""));
 $$("[data-type]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){syncDraft();addDraft.type=b.getAttribute("data-type");addDraft.cat=null;renderAddSheet()})});
 $$("[data-cat]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){syncDraft();addDraft.cat=b.getAttribute("data-cat");renderAddSheet()})});
 function syncDraft(){addDraft.amount=$("#addAmount").value;addDraft.note=$("#addNote").value;addDraft.date=$("#addDate").value}
 if($("#addCustomCat"))$("#addCustomCat").addEventListener("click",function(){
   var name=$("#customCat").value.trim();if(!name)return;
   if(state.customCats.indexOf(name)===-1)state.customCats.push(name);
   syncDraft();addDraft.cat=name;renderAddSheet();toast("Category “"+name+"” added")});
 $("#addSave").addEventListener("click",function(){
   syncDraft();var amt=parseFloat(String(addDraft.amount).replace(/[^0-9.]/g,""));
   if(!amt||amt<=0){$("#addHint").textContent="Enter an amount above ₹0.";return}
   if(!addDraft.date){$("#addHint").textContent="Pick a date.";return}
   var note=addDraft.note.trim()||addDraft.cat;
   var draft=Object.assign({},addDraft);
   runBusy("Saving entry…",async function(){try{
     await saveEntryApi(draft,amt,note);closeSheet();await loadData();
     toast(draft.id?"Entry updated":(draft.type==="income"?"Income":"Expense")+" of "+money(amt)+" added");
   }catch(e){$("#addHint").textContent=e.message}})});
 if($("#addDelete"))$("#addDelete").addEventListener("click",function(){
   var id=addDraft.id;
   openSheet("Delete this entry?","This removes it from your ledger. You can undo right after.",
   '<button class="btn danger" id="delYes" style="margin-top:16px">Delete entry</button><button class="btn ghost" id="delNo" style="margin-top:10px">Keep it</button>');
   $("#delNo").addEventListener("click",function(){renderAddSheet()});
   $("#delYes").addEventListener("click",function(){
     var removed=state.entries.filter(function(x){return String(x.id)===String(id)})[0];
     runBusy("Deleting entry…",async function(){try{
       var r=await api("/api/"+(removed.type==="income"?"income":"expenses")+"/"+encodeURIComponent(id),{method:"DELETE"});
       closeSheet();await loadData();
       toast("Entry deleted",r.undo_token?async function(){try{await api("/api/transactions/undo",{method:"POST",body:JSON.stringify({undo_token:r.undo_token})});await loadData();toast("Entry restored")}catch(e){toast(e.message)}}:null);
     }catch(e){toast(e.message)}})});
 });
}

/* ---------- BUDGETS ---------- */
function openBudgets(){
 if(state.hidden){
  openSheet("Budgets","Budgets are blocked while balances are hidden.",
  '<div class="note-box amber" style="margin-top:14px"><b>Balances are hidden.</b><br/>Turn off Hide balances (eye icon on Home, or Profile) to see and edit budgets.</div>'
  +'<button class="btn" id="unhideBtn" style="margin-top:16px">Show balances</button>');
  $("#unhideBtn").addEventListener("click",function(){state.hidden=false;renderAll();openBudgets()});
  return;
 }
 var k=state.month==="all"?monthKey(0):state.month;
 var spent=budgetSpent(null),limit=state.budgets.overall;
 var catRows=Object.keys(state.budgets.cats).map(function(cat){
   var s=budgetSpent(cat),l=state.budgets.cats[cat],m=catMeta(cat,"expense");
   return '<div class="mini-row" style="align-items:flex-start"><span class="tile '+m[2]+'">'+icon(m[1])+'</span><span class="meta"><b>'+esc(cat)+'</b><small>'+money(s)+' of '+money(l)+(s>l?' · <span style="color:var(--red);font-weight:800">over by '+money(s-l)+'</span>':"")+'</small>'+barHTML(s,l)+'</span>'
   +'<input class="mini-select" style="width:96px;text-align:right" inputmode="numeric" data-budget-cat="'+esc(cat)+'" value="'+l+'" aria-label="'+esc(cat)+' budget limit"/></div>'}).join("");
 var customRows=state.budgets.custom.map(function(c,i){
   return '<div class="mini-row"><span class="tile t-green">'+icon("target")+'</span><span class="meta"><b>'+esc(c.name)+'</b><small>Limit '+money(c.limit)+' · custom budget</small>'+barHTML(0,c.limit)+'</span>'
   +'<button class="btn ghost small" data-remove-custom="'+i+'">Remove</button></div>'}).join("");
 openSheet("Budgets","Limits for "+monthLabel(k)+". Edit a number, then save.",
 '<div class="card" style="padding:18px;margin-top:14px;box-shadow:none"><div class="row-between"><div><b style="font-size:16px">Overall monthly limit</b><div style="font-size:12.5px;font-weight:700;color:var(--muted);margin-top:2px">'+money(spent)+' spent · '+(spent>limit?'<span style="color:var(--red)">over by '+money(spent-limit)+'</span>':money(limit-spent)+' left')+'</div></div>'
 +'<input class="mini-select" style="width:110px;text-align:right" inputmode="numeric" id="overallBudget" value="'+limit+'" aria-label="Overall monthly budget"/></div>'+barHTML(spent,limit)+'</div>'
 +'<p class="label">PER-CATEGORY LIMITS</p>'+catRows
 +'<p class="label">CUSTOM BUDGETS</p>'+(customRows||'<p style="font-size:13.5px;font-weight:600;color:var(--muted)">No custom budgets yet.</p>')
 +'<div class="inline-add"><div class="field">'+icon("target")+'<input id="customBudgetName" placeholder="Name, e.g. Goa trip"/></div></div>'
 +'<div class="inline-add"><div class="field">'+icon("wallet")+'<input id="customBudgetLimit" inputmode="numeric" placeholder="Limit ₹"/></div><button class="btn soft small" id="addCustomBudget" style="height:58px">Create</button></div>'
 +'<p class="hint" id="budgetHint"></p>'
 +'<button class="btn" id="saveBudgets">Save budgets</button>');
 animateBars($("#sheetBody"));
 $$("[data-remove-custom]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){
   var removed=state.budgets.custom.splice(parseInt(b.getAttribute("data-remove-custom"),10),1)[0];
   renderAll();openBudgets();toast("Custom budget removed",function(){state.budgets.custom.push(removed);renderAll()})})});
 $("#addCustomBudget").addEventListener("click",function(){
   var name=$("#customBudgetName").value.trim(),lim=parseFloat($("#customBudgetLimit").value);
   if(!name||!lim||lim<=0){$("#budgetHint").textContent="Give the custom budget a name and a limit above ₹0.";return}
   if(state.customCats.indexOf(name)===-1)state.customCats.push(name);
   state.budgets.cats[name]=lim;state.budgets.custom.push({name:name,limit:lim});renderAll();openBudgets();toast("Custom budget “"+name+"” created — tap Save budgets")});
 $("#saveBudgets").addEventListener("click",function(){
   var overall=parseFloat($("#overallBudget").value);
   if(!overall||overall<=0){$("#budgetHint").textContent="Overall limit must be above ₹0.";return}
   state.budgets.overall=overall;
   $$("[data-budget-cat]",$("#sheetBody")).forEach(function(inp){var v=parseFloat(inp.value);if(v>0)state.budgets.cats[inp.getAttribute("data-budget-cat")]=v});
   var cats={};Object.keys(state.budgets.cats).forEach(function(k){if(Number(state.budgets.cats[k])>0)cats[k]=Number(state.budgets.cats[k])});
   runBusy("Saving budgets…",async function(){try{
     await api("/api/budgets",{method:"PUT",body:JSON.stringify({overall_limit:overall,category_limits:cats,custom_categories:state.customCats})});
     closeSheet();await loadData();toast("Budgets saved");
   }catch(e){$("#budgetHint").textContent=e.message}})});
}

/* ---------- EXPORT ---------- */
function downloadFile(name,content,type){
 var blob=new Blob([content],{type:type});var url=URL.createObjectURL(blob);
 var a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
 setTimeout(function(){URL.revokeObjectURL(url)},1500);
}
function exportGate(cb){
 if(state.hidden){openSheet("Export blocked","Balances are hidden.","<div class=\"note-box amber\" style=\"margin-top:14px\"><b>Turn off Hide balances first.</b><br/>Exports are blocked while amounts are masked, so nothing leaks by accident.</div><button class=\"btn\" id=\"gateUnhide\" style=\"margin-top:16px\">Show balances</button>");
  $("#gateUnhide").addEventListener("click",function(){state.hidden=false;renderAll();closeSheet();toast("Balances visible — export again")});return}
 if(!state.user.emailVerified){openSheet("Verify your email first","Exports need a verified email.",
  '<div class="note-box amber" style="margin-top:14px">We sent a verification link to <b>'+esc(state.user.pendingEmail||state.user.email)+'</b>. Verify it, then export.</div>'
  +'<button class="btn" id="gateVerify" style="margin-top:16px">Send verification code</button>');
  $("#gateVerify").addEventListener("click",function(){runBusy("Sending code…",async function(){try{await api("/api/auth/verify-contact/request",{method:"POST",body:"{}"});closeSheet();openEditProfile();toast("Code sent — confirm it in Edit profile")}catch(e){toast(e.message)}})});return}
 cb();
}
function exportCSV(k){
 exportGate(function(){
  runBusy("Preparing CSV…",async function(){try{
   await apiDownload("/api/transactions/export.csv"+(k==="all"?"":"?month="+k),"kuberix-"+(k==="all"?"full-history":k)+".csv");
   toast("CSV exported — check your downloads")}catch(e){toast(e.message)}})});
}
function exportJSON(){
 exportGate(function(){
  runBusy("Preparing JSON backup…",async function(){try{
   await apiDownload("/api/auth/export","kuberix-backup.json");toast("JSON backup downloaded")}catch(e){toast(e.message)}})});
}
function openExportChoice(){
 openSheet("Export CSV","Pick a range. CSV opens in Excel or Sheets.",
 '<button class="btn soft" id="expChoiceMonth" style="margin-top:14px">'+icon("download","sm")+'This month ('+monthLabel(state.month==="all"?monthKey(0):state.month)+')</button>'
 +'<button class="btn soft" id="expChoiceFull" style="margin-top:10px">'+icon("download","sm")+'Full history (all months)</button>');
 $("#expChoiceMonth").addEventListener("click",function(){closeSheet();exportCSV(state.month==="all"?monthKey(0):state.month)});
 $("#expChoiceFull").addEventListener("click",function(){closeSheet();exportCSV("all")});
}

/* ---------- IMPORT ---------- */
var importRows=null,importStats=null;
function openImport(){
 importRows=null;importStats=null;renderImport();
}
function renderImport(){
 var preview="";
 if(importRows){
  var selCount=importRows.filter(function(r){return r.sel&&!r.dup}).length;
  preview='<p class="label">PREVIEW · '+importRows.length+' ROWS FOUND</p>'
  +'<div class="note-box" style="margin-top:0"><b>'+importStats.dup+' duplicate</b> skipped · <b>'+importStats.invalid+' invalid</b> skipped · <b>'+importStats.quota+' over monthly quota</b> skipped. Duplicates are never imported twice.</div>'
  +'<div class="row-between" style="margin-top:14px"><button class="btn soft small" id="impAll">Select all</button><button class="btn ghost small" id="impClear">Clear selection</button></div>'
  +importRows.map(function(r,i){
    var cats=r.type==="income"?INC_CATS:EXP_CATS;
    return '<div class="import-row"><div class="top"><button class="sel-toggle '+(r.sel?"on":"")+'" data-imp-sel="'+i+'" aria-label="Select row">'+icon("check","sm")+'</button>'
    +'<span class="meta" style="flex:1;min-width:0"><b style="display:block;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+esc(r.note)+'</b><small style="font-size:12.5px;font-weight:600;color:var(--muted)">'+fmtDate(r.date)+(r.dup?' · <span style="color:var(--amber);font-weight:800">duplicate — will skip</span>':"")+'</small></span>'
    +'<b style="font-variant-numeric:tabular-nums;color:'+(r.type==="income"?"var(--green)":"var(--ink)")+'">'+(r.type==="income"?"+":"−")+money(r.amount)+'</b></div>'
    +'<div class="controls"><select class="mini-select" data-imp-type="'+i+'" aria-label="Row type"><option value="expense"'+(r.type==="expense"?" selected":"")+'>Expense</option><option value="income"'+(r.type==="income"?" selected":"")+'>Income</option></select>'
    +'<select class="mini-select" data-imp-cat="'+i+'" aria-label="Row category">'+cats.map(function(c){return '<option'+(c[0]===r.cat?" selected":"")+'>'+c[0]+'</option>'}).join("")+'</select></div></div>'}).join("")
  +'<button class="btn" id="impGo" style="margin-top:16px">Import '+selCount+' selected</button>';
 }
 openSheet("Import statement","Bank or UPI statement — CSV, TXT or PDF. You preview everything before it lands.",
 '<button class="drop" id="impDrop"><span class="tile">'+icon("upload")+'</span><b>Choose statement file</b><small>CSV, TXT or PDF · duplicates are skipped automatically</small></button>'
 +'<input type="file" id="impFile" accept=".csv,.txt,.pdf" style="display:none"/>'
 +'<button class="btn ghost" id="impSample" style="margin-top:12px">Try with a sample statement</button>'
 +preview);
 $("#impDrop").addEventListener("click",function(){$("#impFile").click()});
 $("#impSample").addEventListener("click",function(){toast("Choose your statement file to preview it")});
 $("#impFile").addEventListener("change",function(ev){
   var f=ev.target.files[0];if(!f)return;
   runBusy("Reading statement…",async function(){try{
     var data=await fileDataUrl(f);
     var r=await api("/api/imports/parse-statement",{method:"POST",body:JSON.stringify({file_name:f.name,file_data:data})});
     var rows=r.transactions||r.rows||[];
     importRows=rows.map(function(t){return{date:String(t.date||todayYmd()).slice(0,10),note:t.description||t.note||t.category||"Imported entry",amount:Number(t.amount)||0,type:t.type||"expense",cat:t.category||t.source||"Other",sel:t.selected!==false,dup:!!t.duplicate}});
     importStats={dup:r.duplicates||r.duplicate_count||0,invalid:r.invalid||r.invalid_count||0,quota:r.quota||r.quota_skipped||0};
     renderImport();if(!importRows.length)toast("No transactions could be extracted");
   }catch(e){toast(e.message)}});
 });
 if(importRows){
  $("#impAll").addEventListener("click",function(){importRows.forEach(function(r){r.sel=true});renderImport()});
  $("#impClear").addEventListener("click",function(){importRows.forEach(function(r){r.sel=false});renderImport()});
  $$("[data-imp-sel]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){var r=importRows[parseInt(b.getAttribute("data-imp-sel"),10)];r.sel=!r.sel;renderImport()})});
  $$("[data-imp-type]",$("#sheetBody")).forEach(function(s){s.addEventListener("change",function(){var r=importRows[parseInt(s.getAttribute("data-imp-type"),10)];r.type=s.value;r.cat=(r.type==="income"?INC_CATS:EXP_CATS)[0][0];renderImport()})});
  $$("[data-imp-cat]",$("#sheetBody")).forEach(function(s){s.addEventListener("change",function(){importRows[parseInt(s.getAttribute("data-imp-cat"),10)].cat=s.value})});
  $("#impGo").addEventListener("click",function(){
    var chosen=importRows.filter(function(r){return r.sel&&!r.dup});
    if(!chosen.length){toast("Select at least one row to import");return}
    runBusy("Importing "+chosen.length+" entries…",async function(){try{
      var txs=chosen.map(function(r){return{date:r.date,type:r.type,amount:r.amount,category:r.cat,description:r.note}});
      var res=await api("/api/imports/commit",{method:"POST",body:JSON.stringify({transactions:txs}),headers:{"Idempotency-Key":(window.crypto&&crypto.randomUUID)?crypto.randomUUID():"kb-"+Date.now()}});
      closeSheet();await loadData();
      toast((res.message)||((res.imported!=null?res.imported:chosen.length)+" entries imported · duplicates skipped"));
    }catch(e){toast(e.message)}});
  });
 }
}

/* ---------- SCAN ---------- */
var scanDraft=null;
function openScan(){scanDraft=null;renderScan()}
function renderScan(){
 var form="";
 if(scanDraft){
  form='<p class="label">CHECK THE DETAILS</p>'
  +'<div class="field">'+icon("bag")+'<input id="scanMerchant" value="'+esc(scanDraft.merchant)+'" aria-label="Merchant"/></div>'
  +'<div class="inline-add"><div class="field">'+icon("wallet")+'<input id="scanAmount" inputmode="numeric" value="'+scanDraft.amount+'" aria-label="Amount"/></div>'
  +'<select class="mini-select" id="scanCat" style="height:58px" aria-label="Category">'+EXP_CATS.map(function(c){return '<option'+(c[0]===scanDraft.cat?" selected":"")+'>'+c[0]+'</option>'}).join("")+'</select></div>'
  +'<div class="inline-add"><div class="field">'+icon("calendar")+'<input id="scanDate" type="date" value="'+scanDraft.date+'" max=todayYmd()/></div></div>'
  +'<p class="hint" id="scanHint"></p>'
  +'<button class="btn" id="scanSave">Save expense</button>';
 }
 openSheet("Scan bill","Photo of a receipt or UPI success screen — we read the amount for you.",
 '<div class="scan-preview" id="scanPreview">'+(scanDraft&&scanDraft.img?'<img src="'+scanDraft.img+'" alt="Scanned receipt"/>':"Your receipt photo will appear here")+'</div>'
 +'<button class="drop" id="scanDrop"><span class="tile">'+icon("camera")+'</span><b>Upload receipt image</b><small>Image only — JPG or PNG. For PDF statements, use Import.</small></button>'
 +'<input type="file" id="scanFile" accept="image/*" style="display:none"/>'
 +'<button class="btn ghost" id="scanSample" style="margin-top:12px">Try a sample receipt</button>'+form);
 $("#scanDrop").addEventListener("click",function(){$("#scanFile").click()});
 $("#scanSample").addEventListener("click",function(){toast("Upload a receipt image to scan it")});
 $("#scanFile").addEventListener("change",function(ev){
   var f=ev.target.files[0];if(!f)return;
   var url=URL.createObjectURL(f);
   runBusy("Reading receipt…",async function(){try{
     var data=await fileDataUrl(f);
     var r=await api("/api/imports/scan-receipt",{method:"POST",body:JSON.stringify({image_data:data})});
     var rec=r.receipt||r;
     scanDraft={merchant:rec.merchant||rec.description||"Receipt",amount:rec.amount||"",cat:rec.category||"Other",date:String(rec.transaction_date||rec.date||todayYmd()).slice(0,10),img:url,type:rec.type||"expense"};
     renderScan();toast("Details read — check and save");
   }catch(e){toast(e.message)}});
 });
 if(scanDraft)$("#scanSave").addEventListener("click",function(){
   var amt=parseFloat($("#scanAmount").value);
   if(!amt||amt<=0){$("#scanHint").textContent="Enter an amount above ₹0.";return}
   var draft={type:scanDraft.type||"expense",cat:$("#scanCat").value,date:$("#scanDate").value||todayYmd()};
   runBusy("Saving expense…",async function(){try{
     await saveEntryApi(draft,amt,$("#scanMerchant").value.trim()||"Scanned bill");
     closeSheet();await loadData();toast("Scanned expense of "+money(amt)+" saved");
   }catch(e){$("#scanHint").textContent=e.message}});
 });
}

/* ---------- VOICE ---------- */
var voiceDraft=null;
function parseCommand(text){
 var m=text.replace(/,/g,"").match(/(\d+(?:\.\d+)?)/);if(!m)return null;
 var amount=parseFloat(m[1]),low=text.toLowerCase();
 var income=/salary|received|credited|income|got paid/.test(low);
 var cat=income?"Salary":"Other";
 var map=[["Food",/food|swiggy|zomato|cafe|coffee|restaurant|grocer|dinner|lunch/],["Transport",/cab|uber|ola|petrol|metro|bus|auto|fuel/],["Shopping",/shop|amazon|flipkart|clothes|shoes/],["Bills",/bill|electricity|rent|recharge|broadband/],["Health",/medicine|pharmacy|doctor|hospital/],["Fun",/movie|netflix|game|concert/],["Education",/course|book|class|tuition/]];
 if(!income)for(var i=0;i<map.length;i++)if(map[i][1].test(low)){cat=map[i][0];break}
 return{type:income?"income":"expense",amount:amount,cat:cat,note:text.trim(),date:todayYmd()};
}
function openVoice(){voiceDraft=null;renderVoice("")}
function renderVoice(typed){
 var preview="";
 if(voiceDraft){
  var cats=voiceDraft.type==="income"?INC_CATS:EXP_CATS;
  preview='<p class="label">PARSED PREVIEW</p><div class="note-box" style="margin-top:0"><b>'+(voiceDraft.type==="income"?"Income":"Expense")+' · '+money(voiceDraft.amount)+'</b><br/>'+esc(voiceDraft.note)+'</div>'
  +'<div class="inline-add"><select class="mini-select" id="voiceCat" style="height:58px;flex:1" aria-label="Category">'+cats.map(function(c){return '<option'+(c[0]===voiceDraft.cat?" selected":"")+'>'+c[0]+'</option>'}).join("")+'</select>'
  +'<div class="field" style="flex:1">'+icon("calendar")+'<input id="voiceDate" type="date" value="'+voiceDraft.date+'" max=todayYmd()/></div></div>'
  +'<button class="btn" id="voiceSave" style="margin-top:14px">Add entry</button>';
 }
 openSheet("Voice add","Say it like “Spent 450 on cab” — or type the command below.",
 '<div style="text-align:center;padding:18px 0 6px"><button class="mic-btn" id="micBtn" style="width:84px;height:84px;border-radius:28px;margin:0 auto" aria-label="Start voice input">'+icon("mic")+'</button>'
 +'<p style="font-size:13.5px;font-weight:700;color:var(--muted);margin:12px 0 0" id="micStatus">Tap the mic and speak</p></div>'
 +'<div class="chat-input"><div class="field">'+icon("book")+'<input id="voiceText" placeholder="e.g. Spent 450 on cab" value="'+esc(typed)+'"/></div><button class="mic-btn" id="voiceParse" aria-label="Parse command">'+icon("send")+'</button></div>'
 +'<div class="chips" style="margin-top:14px">'+["Spent 450 on cab","Paid 1200 electricity bill","Received 5000 freelance"].map(function(s){return '<button class="chip" data-voice-sample="'+s+'">'+s+'</button>'}).join("")+'</div>'
 +preview);
 function doParse(text){
   var parsed=parseCommand(text);
   if(!parsed){toast("Could not find an amount — try “Spent 450 on cab”");return}
   voiceDraft=parsed;renderVoice(text);
 }
 $("#voiceParse").addEventListener("click",function(){doParse($("#voiceText").value)});
 $("#voiceText").addEventListener("keydown",function(e){if(e.key==="Enter")doParse($("#voiceText").value)});
 $$("[data-voice-sample]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){doParse(b.getAttribute("data-voice-sample"))})});
 $("#micBtn").addEventListener("click",function(){
   var SR=window.SpeechRecognition||window.webkitSpeechRecognition;
   if(!SR){toast("Speech recognition is not available here — type the command");return}
   var rec=new SR();rec.lang="en-IN";$("#micBtn").classList.add("listening");$("#micStatus").textContent="Listening… speak now";
   rec.onresult=function(ev){var text=ev.results[0][0].transcript;$("#micBtn").classList.remove("listening");doParse(text)};
   rec.onerror=function(){$("#micBtn").classList.remove("listening");$("#micStatus").textContent="Could not hear that — type it instead"};
   rec.onend=function(){$("#micBtn").classList.remove("listening")};
   rec.start();
 });
 if(voiceDraft)$("#voiceSave").addEventListener("click",function(){
   var draft={type:voiceDraft.type,cat:$("#voiceCat").value,date:$("#voiceDate").value||todayYmd()};
   runBusy("Adding entry…",async function(){try{
     await saveEntryApi(draft,voiceDraft.amount,voiceDraft.note);
     closeSheet();await loadData();toast("Entry added from voice");
   }catch(e){toast(e.message)}});
 });
}

/* ---------- ADVISOR ---------- */
function advisorReply(q){
 if(state.hidden)return "Balances are hidden right now, so I will keep this general: track every UPI payment, set a monthly budget you can actually keep, and review your top category once a week. Unhide balances for personal numbers.";
 var t=totals(state.month),low=q.toLowerCase();
 var cats={};entriesFor(state.month).filter(function(e){return e.type==="expense"}).forEach(function(e){cats[e.cat]=(cats[e.cat]||0)+e.amount});
 var top=Object.keys(cats).sort(function(a,b){return cats[b]-cats[a]})[0];
 if(/save|saving/.test(low))return "You kept "+money(t.savings)+" of "+money(t.income)+" income in "+monthLabel(state.month)+" — a "+t.rate+"% savings rate. "+(t.rate>=20?"That is a healthy pace.":"Pushing toward 20% would add about "+money(Math.max(0,t.income*0.2-t.savings))+" a month.");
 if(/budget|left|spend more/.test(low)){var left=state.budgets.overall-budgetSpent(null);return left>=0?"You have "+money(left)+" left of your "+money(state.budgets.overall)+" monthly budget. That is roughly "+money(left/13)+" a day for the rest of December.":"You are "+money(-left)+" over your "+money(state.budgets.overall)+" budget. Pause "+(top||"discretionary")+" spending for a few days to recover."}
 if(/food|eat|restaurant/.test(low))return "Food spending is "+money(cats.Food||0)+" in "+monthLabel(state.month)+(state.budgets.cats.Food?" against a "+money(state.budgets.cats.Food)+" limit":"")+". Cooking twice more a week usually cuts this by a fifth.";
 if(/top|biggest|where/.test(low))return top?("Your biggest category is "+top+" at "+money(cats[top])+", which is "+Math.round(cats[top]/t.expense*100)+"% of all spending in "+monthLabel(state.month)+"."):"No spending recorded yet this period.";
 return "In "+monthLabel(state.month)+" you earned "+money(t.income)+", spent "+money(t.expense)+" and kept "+money(t.savings)+". Ask me about savings, budget left, or your top category.";
}
function openAdvisor(){
 openSheet("AI Advisor","Answers from your own ledger — not generic gyaan.",
 '<div class="chat" id="chatBox">'+state.chat.map(function(m){return '<div class="bubble '+m.from+'">'+esc(m.text)+'</div>'}).join("")+'</div>'
 +'<div class="chips" style="margin-top:16px">'+["How much did I save?","How much budget is left?","Where does my money go?","Food spending check"].map(function(s){return '<button class="chip" data-ask="'+s+'">'+s+'</button>'}).join("")+'</div>'
 +'<div class="chat-input"><div class="field">'+icon("spark")+'<input id="askInput" placeholder="Ask about your money…"/></div><button class="mic-btn" id="askSend" aria-label="Send question">'+icon("send")+'</button></div>'
 +'<div class="note-box" style="margin-top:16px"><b>Disclaimer:</b> Guidance only, based on your entries. Not financial advice. '+(state.hidden?"Balances are hidden, so answers stay general.":"")+'</div>');
 function ask(q){
   if(!q.trim())return;
   state.chat.push({from:"me",text:q});openAdvisor();
   runBusy("Advisor is thinking…",async function(){try{
     var hist=state.chat.map(function(m){return{role:m.from==="me"?"user":"assistant",text:m.text}});
     var r=await api("/api/insights/advisor/chat",{method:"POST",body:JSON.stringify({message:q,month:state.month,history:hist})});
     state.chat.push({from:"bot",text:r.reply||r.answer||r.message||advisorReply(q)});
   }catch(e){state.chat.push({from:"bot",text:e.message})}
   openAdvisor();var sheet=$("#sheet");sheet.scrollTop=sheet.scrollHeight});
 }
 $$("[data-ask]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){ask(b.getAttribute("data-ask"))})});
 $("#askSend").addEventListener("click",function(){ask($("#askInput").value)});
 $("#askInput").addEventListener("keydown",function(e){if(e.key==="Enter")ask($("#askInput").value)});
 var sheet=$("#sheet");sheet.scrollTop=sheet.scrollHeight;
}

/* ---------- AUTO-TRACK ---------- */
var simText="",simResult=null;
function openAutoTrack(){
 var a=state.auto;
 if(!a._loaded){a._loaded=true;api("/api/notifications/logs").then(function(r){
   a.captured=(r.logs||r.items||[]).map(function(l){return{id:l.id,app:l.app_name||"Notification",text:l.counterparty||l.category||l.status||"",amount:Number(l.amount)||0,cat:l.category||"Other",status:l.status||"Recorded",revealed:false}});
   if($("#sheet").classList.contains("open"))openAutoTrack();
 }).catch(function(){});}
 var captured=a.captured.map(function(c){
  return '<div class="mini-row" style="align-items:flex-start"><span class="tile '+(c.status==="Recorded"?"t-green":"t-amber")+'">'+icon("zap")+'</span><span class="meta"><b>'+esc(c.app)+' · '+money(c.amount)+'</b><small>'+(c.revealed?esc(c.text):"Notification text hidden")+'<br/><span class="tag '+(c.status==="Recorded"?"green":"amber")+'" style="margin-top:5px;display:inline-block">'+c.status+'</span></small></span>'
  +'<span style="display:flex;flex-direction:column;gap:8px"><button class="btn ghost small" data-reveal="'+c.id+'">'+(c.revealed?"Hide":"Reveal")+'</button><button class="btn ghost small" data-remove-cap="'+c.id+'" style="color:var(--red)">Remove</button></span></div>'}).join("");
 openSheet("Auto-Track","UPI payment notifications become ledger entries — OTPs never do.",
 '<div class="card" style="padding:6px 18px;margin-top:14px;box-shadow:none">'
 +'<button class="toggle-row" id="autoToggle"><span><b>'+(a.enabled?"Auto-Track is on":"Auto-Track is paused")+'</b><small>'+(a.enabled?"New UPI payments are recorded automatically":"Nothing is captured while paused")+'</small></span><span class="switch '+(a.enabled?"on":"")+'"><i></i></span></button>'
 +'<button class="toggle-row" id="alertToggle"><span><b>Confirmation alerts</b><small>Ask before recording amounts above ₹2,000</small></span><span class="switch '+(a.alerts?"on":"")+'"><i></i></span></button>'
 +'</div>'
 +'<div class="note-box green"><b>Android listener:</b> '+(a.enabled?"Connected and listening for payment notifications from trusted apps.":"Paused — enable Auto-Track to resume listening.")+'<br/><b>Trusted origin:</b> '+esc(a.trusted)+'<br/>Works across your signed-in devices; signing out revokes the Auto-Track token.</div>'
 +'<button class="btn ghost" id="listenerSettings" style="margin-top:12px">'+icon("phone","sm")+'Open Android listener settings</button>'
 +'<p class="label">CAPTURED HISTORY</p>'+(captured||'<p style="font-size:13.5px;font-weight:600;color:var(--muted)">Nothing captured yet.</p>')
 +'<p class="label">PARSER SIMULATOR</p>'
 +'<div class="chips">'+[["UPI payment","Paid ₹450 to Uber via UPI from HDFC Bank"],["Salary credit","Salary ₹65,000 credited to your account"],["OTP message","Your OTP is 482913. Do not share it with anyone."]].map(function(p){return '<button class="chip" data-sim="'+esc(p[1])+'">'+p[0]+'</button>'}).join("")+'</div>'
 +'<div class="field" style="margin-top:12px;height:auto;padding:6px 8px 6px 17px">'+icon("bell")+'<input id="simInput" placeholder="Paste a notification or SMS text…" value="'+esc(simText)+'"/></div>'
 +(simResult?'<div class="note-box '+(simResult.ok?"green":"amber")+'">'+simResult.html+'</div>':"")
 +'<div class="export-row"><button class="btn soft" id="simDry">Dry-run parse</button><button class="btn" id="simRecord" style="flex:1">Parse & record</button></div>');
 $("#autoToggle").addEventListener("click",function(){var next=!a.enabled;
   runBusy(next?"Enabling Auto-Track…":"Pausing Auto-Track…",async function(){try{
     if(next){await api("/api/auth/autotrack-token",{method:"POST",body:"{}"});try{localStorage.setItem("kuberix_autotrack","1")}catch(e){}}
     else{await api("/api/auth/autotrack-token",{method:"DELETE"});try{localStorage.removeItem("kuberix_autotrack")}catch(e){}}
     a.enabled=next;renderAll();openAutoTrack();toast(next?"Auto-Track enabled":"Auto-Track paused");
   }catch(e){toast(e.message)}})});
 $("#alertToggle").addEventListener("click",function(){a.alerts=!a.alerts;openAutoTrack()});
 $("#listenerSettings").addEventListener("click",function(){toast("Open Android Settings → Notification access → Kuberix")});
 $$("[data-reveal]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){var c=a.captured.filter(function(x){return x.id==b.getAttribute("data-reveal")})[0];c.revealed=!c.revealed;openAutoTrack()})});
 $$("[data-remove-cap]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){
   var id=parseInt(b.getAttribute("data-remove-cap"),10);
   var removed=a.captured.filter(function(x){return x.id===id})[0];
   a.captured=a.captured.filter(function(x){return x.id!==id});openAutoTrack();
   toast("Captured item removed",function(){a.captured.push(removed);openAutoTrack()})})});
 $$("[data-sim]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){simText=b.getAttribute("data-sim");simResult=null;openAutoTrack()})});
 function runSim(record){
   simText=$("#simInput").value.trim();
   if(!simText){toast("Pick a preset or paste a message first");return}
   runBusy(record?"Recording…":"Parsing…",async function(){try{
     var r=await api("/api/notifications/ingest",{method:"POST",body:JSON.stringify({app_name:"Simulator",package_name:"com.kuberix.simulator",title:"UPI",text:simText,dry_run:!record})});
     simResult={ok:true,html:"<b>"+esc(r.message||(record?"Recorded.":"Dry-run complete."))+"</b>"};
     a._loaded=false;await loadData();openAutoTrack();
   }catch(e){simResult={ok:false,html:"<b>"+esc(e.message)+"</b>"};openAutoTrack()}});
 }
 $("#simDry").addEventListener("click",function(){runSim(false)});
 $("#simRecord").addEventListener("click",function(){runSim(true)});
}

/* ---------- PROFILE SHEETS ---------- */
function openPhoto(){
 var u=state.user;
 openSheet("Profile photo","Shown on Home and Profile.",
 '<div style="text-align:center;padding:16px 0 4px"><div class="avatar" style="width:96px;height:96px;border-radius:30px;font-size:40px;margin:0 auto">'+(u.photo?'<img src="'+u.photo+'" alt="Profile photo"/>':esc(u.name.charAt(0).toUpperCase()))+'</div></div>'
 +'<button class="btn" id="photoUpload" style="margin-top:16px">'+icon("camera","sm")+(u.photo?"Change photo":"Upload photo")+'</button>'
 +'<input type="file" id="photoFile" accept="image/*" style="display:none"/>'
 +(u.photo?'<button class="btn ghost" id="photoRemove" style="margin-top:10px;color:var(--red)">Remove photo</button>':""));
 $("#photoUpload").addEventListener("click",function(){$("#photoFile").click()});
 $("#photoFile").addEventListener("change",function(ev){
   var f=ev.target.files[0];if(!f)return;
   var reader=new FileReader();
   reader.onload=function(){runBusy("Updating photo…",async function(){try{
     await api("/api/auth/profile-photo",{method:"PUT",body:JSON.stringify({profile_photo:reader.result})});
     u.photo=reader.result;renderAll();closeSheet();toast("Profile photo updated");
   }catch(e){toast(e.message)}})};
   reader.readAsDataURL(f)});
 if($("#photoRemove"))$("#photoRemove").addEventListener("click",function(){runBusy("Removing photo…",async function(){try{
   await api("/api/auth/profile-photo",{method:"DELETE"});u.photo=null;renderAll();closeSheet();toast("Profile photo removed");
 }catch(e){toast(e.message)}})});
}
function openEditProfile(){
 var u=state.user;
 openSheet("Edit profile","Email or phone changes need verification before they apply.",
 '<p class="label">FULL NAME</p><div class="field">'+icon("user")+'<input id="editName" value="'+esc(u.name)+'"/></div>'
 +'<p class="label">EMAIL '+(u.emailVerified?'<span class="tag green">Verified</span>':'<span class="tag amber">Pending verification</span>')+'</p>'
 +'<div class="field">'+icon("mail")+'<input id="editEmail" value="'+esc(u.pendingEmail||u.email)+'"/></div>'
 +(u.pendingEmail?'<div class="note-box amber">Verification pending for <b>'+esc(u.pendingEmail)+'</b>. Exports stay locked until verified.</div>':"")
 +'<div class="row-between" style="margin-top:12px"><button class="btn soft small" id="resendVerify" '+(state.resendCooldown>0?"disabled style='opacity:.5'":"")+'>'+(state.resendCooldown>0?"Resend in "+state.resendCooldown+"s":"Resend verification")+'</button>'
 +(u.emailVerified?"":'<button class="btn small" id="verifyNow">I verified it</button>')+'</div>'
 +'<p class="label">PHONE '+(u.phoneVerified?'<span class="tag green">Verified</span>':'<span class="tag amber">Not verified</span>')+'</p>'
 +'<div class="field">'+icon("phone")+'<input id="editPhone" value="'+esc(u.pendingPhone||u.phone)+'"/></div>'
 +(u.pendingPhone?'<div class="note-box amber">Phone change to <b>'+esc(u.pendingPhone)+'</b> is confirmed by email code, not SMS.</div>':"")
 +'<p class="hint" id="editHint"></p>'
 +'<button class="btn" id="editSave">Save profile</button>');
 $("#resendVerify").addEventListener("click",function(){
   if(state.resendCooldown>0)return;
   runBusy("Sending verification email…",async function(){try{await api("/api/auth/verify-contact/request",{method:"POST",body:"{}"})}catch(e){toast(e.message);return}
     state.resendCooldown=30;toast("Verification code sent to your email");
     var iv=setInterval(function(){state.resendCooldown--;if(state.resendCooldown<=0){clearInterval(iv);state.resendCooldown=0}
       var b=$("#resendVerify");if(b){b.textContent=state.resendCooldown>0?"Resend in "+state.resendCooldown+"s":"Resend verification";b.disabled=state.resendCooldown>0;b.style.opacity=state.resendCooldown>0?.5:1}},1000);
     openEditProfile()})});
 if($("#verifyNow"))$("#verifyNow").addEventListener("click",function(){
   var code=prompt("Enter the 6-digit verification code sent to your email");if(!code)return;
   runBusy("Verifying…",async function(){try{
     await api("/api/auth/verify-contact/confirm",{method:"POST",body:JSON.stringify({otp:code.trim()})});
     await loadData();renderAll();openEditProfile();toast("Email verified");
   }catch(e){toast(e.message)}})});
 $("#editSave").addEventListener("click",function(){
   var name=$("#editName").value.trim(),email=$("#editEmail").value.trim(),phone=$("#editPhone").value.trim();
   if(name.length<2){$("#editHint").textContent="Enter your full name.";return}
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){$("#editHint").textContent="Enter a valid email address.";return}
   if(phone.replace(/\D/g,"").length<10){$("#editHint").textContent="Enter a valid phone number.";return}
   var curPw="";
   if(email!==u.email||cleanPhone(phone)!==cleanPhone(u.phone)){curPw=prompt("Enter your current password to change email/phone")||"";if(!curPw){$("#editHint").textContent="Current password is required for email/phone change.";return}}
   runBusy("Saving profile…",async function(){try{
     await api("/api/auth/profile",{method:"PUT",body:JSON.stringify({name:name,email:email,phone:cleanPhone(phone),current_password:curPw})});
     await loadData();closeSheet();renderAll();
     toast(state.user.pendingEmail?"Profile saved — verify your new email":"Profile saved");
   }catch(e){$("#editHint").textContent=e.message}})});
}
function openChangePassword(){
 openSheet("Change password","You stay signed in on this device.",
 '<p class="label">CURRENT PASSWORD</p><div class="field">'+icon("lock")+'<input id="curPw" type="password" placeholder="Current password"/></div>'
 +'<p class="label">NEW PASSWORD</p><div class="field">'+icon("lock")+'<input id="chgPw" type="password" placeholder="At least 8 characters"/></div>'
 +'<p class="label">CONFIRM NEW PASSWORD</p><div class="field">'+icon("lock")+'<input id="chgPw2" type="password" placeholder="Type it again"/></div>'
 +'<p class="hint" id="pwHint"></p>'
 +'<button class="btn" id="pwSave">Change password</button>');
 $("#pwSave").addEventListener("click",function(){
   if(!$("#curPw").value){$("#pwHint").textContent="Enter your current password.";return}
   if($("#chgPw").value.length<8){$("#pwHint").textContent="New password must be at least 8 characters.";return}
   if($("#chgPw").value!==$("#chgPw2").value){$("#pwHint").textContent="Passwords do not match.";return}
   runBusy("Changing password…",async function(){try{
     await api("/api/auth/password",{method:"PUT",body:JSON.stringify({current_password:$("#curPw").value,new_password:$("#chgPw").value})});
     closeSheet();toast("Password changed. Other sessions were signed out.");
   }catch(e){$("#pwHint").textContent=e.message}})});
}
function openDeleteAccount(){
 openSheet("Delete account","This permanently removes your ledger, budgets and profile. It cannot be undone.",
 '<p class="label">YOUR PASSWORD</p><div class="field">'+icon("lock")+'<input id="delPw" type="password" placeholder="Confirm with your password"/></div>'
 +'<p class="label">TYPE DELETE TO CONFIRM</p><div class="field">'+icon("trash")+'<input id="delWord" placeholder="DELETE" autocapitalize="characters"/></div>'
 +'<p class="hint" id="delHint"></p>'
 +'<button class="btn danger" id="delGo">Delete my account</button>'
 +'<button class="btn ghost" id="delCancel" style="margin-top:10px">Keep my account</button>');
 $("#delCancel").addEventListener("click",closeSheet);
 $("#delGo").addEventListener("click",function(){
   if(!$("#delPw").value){$("#delHint").textContent="Enter your password to continue.";return}
   if($("#delWord").value.trim()!=="DELETE"){$("#delHint").textContent="Type DELETE exactly to confirm.";return}
   runBusy("Deleting your account…",async function(){try{
     await api("/api/auth/me",{method:"DELETE",body:JSON.stringify({password:$("#delPw").value,confirm:"DELETE"})});
     accessToken=null;closeSheet();signOutToLogin();toast("Account deleted");
   }catch(e){$("#delHint").textContent=e.message}})});
}
var deferredInstall=null;
window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();deferredInstall=e});
function installPWA(){
 if(deferredInstall){deferredInstall["prompt"]();deferredInstall=null;return}
 openSheet("Install Kuberix","Kuberix works as a PWA — no app store needed.",
 '<div class="note-box" style="margin-top:14px"><b>On Android Chrome:</b> tap the ⋮ menu, then “Add to Home screen”.<br/><br/><b>On iPhone Safari:</b> tap Share, then “Add to Home Screen”.<br/><br/>It opens full-screen like a real app and keeps your session.</div>'
 +'<button class="btn" id="pwaOk" style="margin-top:16px">Got it</button>');
 $("#pwaOk").addEventListener("click",closeSheet);
}
function openLegal(){
 openSheet("Terms & Privacy","Plain words, no legalese games.",
 '<div class="legal"><h4>Terms of Service</h4><p>Kuberix helps you record and understand your own money. Entries you add are yours. Auto-Track reads payment notifications only with your permission, and you can pause or revoke it anytime. The Advisor gives guidance from your ledger, not regulated financial advice.</p>'
 +'<h4>Privacy Policy</h4><p>Your ledger is private to your account. OTP messages are never stored. Notification text is hidden in Auto-Track history until you reveal it. Exports require a verified email, and deleting your account removes your data permanently.</p></div>'
 +'<button class="btn soft" id="legalOk" style="margin-top:16px">Close</button>');
 $("#legalOk").addEventListener("click",closeSheet);
}

/* ---------- FEATURE MAP ---------- */
var FEATURE_MAP=[
 ["Account",[
  ["Splash screen","App launch — tap to skip","splash"],
  ["Sign in (email/phone + password)","Login screen, with show/hide password","login"],
  ["Keep signed in 30 days","Login screen toggle","login"],
  ["Forgot password (email code)","Login → Forgot password → code → new password","forgot"],
  ["Register + goal picker + Terms","Login → Create account","register"],
  ["Success screen","Right after registering","register"]]],
 ["Home",[
  ["Net balance, income, expenses, savings","Home balance card + stat boxes","home"],
  ["Hide balances (eye)","Home balance card · also Profile → Hide balances","home"],
  ["Month selector incl. All Time","Home, Activity and Analytics chips","home"],
  ["Refresh ledger","Home → Refresh button","home"],
  ["Quick actions","Home grid: Add Expense/Income, Scan, Import, Voice, Advisor, Auto-Track, Budgets","home"],
  ["Budgets preview","Home budget card → Manage","budgets"],
  ["Recent ledger","Home → Recent activity (tap an entry to edit)","home"],
  ["Update banner","Top of Home when a new version is ready","home"],
  ["Notifications","Home bell icon","notifications"]]],
 ["Ledger & Activity",[
  ["Add / edit / delete entry + Undo","Center + button, or tap any entry; Undo in the toast","add"],
  ["8 expense categories + custom","Add sheet category grid + custom category box","add"],
  ["8 income sources","Add sheet → Income tab","add-income"],
  ["Note + backdating","Add sheet note and date fields","add"],
  ["Search + All/Expenses/Income filter","Activity tab","activity"],
  ["Matching count + Load More","Activity tab, under the filters","activity"],
  ["Export CSV (month / full)","Activity export buttons · also Profile → Export CSV","activity"]]],
 ["Analytics",[
  ["Income, expenses, savings, savings rate","Analytics stat boxes + rate card","analytics"],
  ["Month comparison","Analytics delta chip vs previous month","analytics"],
  ["Donut + top category + breakdown","Analytics category section","analytics"],
  ["6-month trend","Analytics trend chart","analytics"],
  ["Empty state","Pick September — no data, honest empty state","analytics"]]],
 ["Budgets",[
  ["Overall monthly limit","Home → Budgets, top card","budgets"],
  ["Per-category limits + progress","Budgets sheet rows","budgets"],
  ["Custom budgets create/remove","Budgets sheet bottom","budgets"],
  ["Over-budget state","Red bar + “over by” note when a limit breaks","budgets"],
  ["Blocked while balances hidden","Hide balances, then open Budgets","budgets"]]],
 ["Import, Scan, Voice",[
  ["Statement import CSV/TXT/PDF","Home → Import, with preview","import"],
  ["Select all/clear, edit type/category","Import preview rows","import"],
  ["Duplicate/invalid/quota skipped counts","Import preview summary box","import"],
  ["Receipt / UPI scan (image only)","Home → Scan Bill, edit fields, save","scan"],
  ["Voice + typed command","Home → Voice Add, parsed preview with date","voice"]]],
 ["Advisor & Auto-Track",[
  ["Advisor chat + suggestions + disclaimer","Home → Advisor","advisor"],
  ["Hidden-mode generic guidance","Hide balances, then ask the Advisor","advisor"],
  ["Enable/pause + Android listener status","Home → Auto-Track top card","autotrack"],
  ["Confirmation alerts","Auto-Track toggle (above ₹2,000)","autotrack"],
  ["Captured history: recorded/deduped, reveal/remove","Auto-Track history list","autotrack"],
  ["Simulator: UPI / salary / OTP ignored, dry-run vs record","Auto-Track parser simulator","autotrack"],
  ["Trusted origin + multi-device note","Auto-Track info box","autotrack"]]],
 ["Invest",[
  ["Coming Soon + Back to Home","Invest tab — nothing else, by design","invest"]]],
 ["Profile & App",[
  ["Photo upload/remove","Profile → Profile photo","photo"],
  ["Edit name/email/phone, verified/pending","Profile → Edit profile","edit"],
  ["Resend verification + cooldown","Edit profile → Resend verification","edit"],
  ["Change password","Profile → Change password","password"],
  ["CSV export + JSON backup (email gate)","Profile → Your data","export"],
  ["Terms & Privacy","Profile → Terms & Privacy","legal"],
  ["Install app (PWA)","Profile → Install app","pwa"],
  ["Sign out / sign out all devices","Profile → Session","profile"],
  ["Delete account (password + DELETE)","Profile → Delete account","delete"],
  ["Toasts with Undo queue","Every save/delete/import shows one","home"],
  ["Center-screen logo loader","Runs on sign-in, save, import, refresh and more","home"]]]
];
function openFeatureMap(){
 var html='<div class="note-box" style="margin-top:14px">Every feature from the real app, and exactly where it sits in this app. Tap any row to jump straight to it.</div>'
 +FEATURE_MAP.map(function(g){
   return '<div class="fm-group"><h4>'+g[0]+'</h4>'+g[1].map(function(f){
     return '<button class="fm-item" data-fm="'+f[2]+'"><span class="meta"><b>'+f[0]+'</b><small>'+f[1]+'</small></span><span class="chev">'+icon("chev","sm")+'</span></button>'}).join("")+'</div>'}).join("");
 openSheet("Feature map","Placement of every Kuberix feature in this app.",html);
 $$("[data-fm]",$("#sheetBody")).forEach(function(b){b.addEventListener("click",function(){jumpToFeature(b.getAttribute("data-fm"))})});
}
function jumpToFeature(key){
 closeSheet();
 setTimeout(function(){
  if(key==="splash"){var sp=$("#splash");sp.style.display="flex";sp.classList.remove("gone","play");void sp.offsetWidth;sp.classList.add("play");setTimeout(function(){sp.classList.add("gone");setTimeout(function(){sp.style.display="none"},700)},4600)}
  else if(key==="login"||key==="register"||key==="forgot"){signOutToLogin();authMode=key==="login"?"login":key;renderAuth()}
  else if(key==="home")switchTab("home");
  else if(key==="activity")switchTab("activity");
  else if(key==="analytics")switchTab("analytics");
  else if(key==="invest")switchTab("invest");
  else if(key==="profile")switchTab("profile");
  else if(key==="add")openAddSheet(null,"expense");
  else if(key==="add-income")openAddSheet(null,"income");
  else if(key==="budgets")openBudgets();
  else if(key==="import")openImport();
  else if(key==="scan")openScan();
  else if(key==="voice")openVoice();
  else if(key==="advisor")openAdvisor();
  else if(key==="autotrack")openAutoTrack();
  else if(key==="notifications")openNotifications();
  else if(key==="photo"){switchTab("profile");openPhoto()}
  else if(key==="edit"){switchTab("profile");openEditProfile()}
  else if(key==="password"){switchTab("profile");openChangePassword()}
  else if(key==="export"){switchTab("profile");openExportChoice()}
  else if(key==="legal")openLegal();
  else if(key==="pwa")installPWA();
  else if(key==="delete"){switchTab("profile");openDeleteAccount()}
 },380);
}

/* ---------- NAV + INIT ---------- */
var TAB_ORDER=["home","activity","analytics","invest","profile"];
function switchTab(tab){
 if(tab===state.tab&&$("#app").classList.contains("on"))return;
 var from=TAB_ORDER.indexOf(state.tab),to=TAB_ORDER.indexOf(tab);
 state.tab=tab;
 TAB_ORDER.forEach(function(t){
   var scr=$("#scr-"+t);scr.classList.toggle("active",t===tab);
   scr.classList.toggle("from-left",t===tab&&to<from);
   if(t===tab)scr.scrollTop=0;
 });
 $$("#nav [data-tab]").forEach(function(b){b.classList.toggle("on",b.getAttribute("data-tab")===tab)});
 movePill();animateBars($("#scr-"+tab));
}
function movePill(){
 var active=$("#nav [data-tab].on"),pill=$("#navPill"),nav=$("#nav");
 if(!active||!pill)return;
 var navRect=nav.getBoundingClientRect(),r=active.getBoundingClientRect();
 pill.style.width=r.width+"px";
 pill.style.transform="translateX("+(r.left-navRect.left)+"px)";
}
function renderAll(){renderHome();renderActivity();renderAnalytics();renderInvest();renderProfile();requestAnimationFrame(movePill)}
$$("#nav [data-tab]").forEach(function(b){b.addEventListener("click",function(){switchTab(b.getAttribute("data-tab"))})});
$("#fab").addEventListener("click",function(){openAddSheet(null,"expense")});
window.addEventListener("resize",movePill);
renderAuth();renderAll();
var splashDone=false;
function dismissSplash(){if(splashDone)return;splashDone=true;var sp=$("#splash");sp.classList.add("leaving");var au=$("#auth");setTimeout(function(){au.classList.add("entered")},110);setTimeout(function(){au.classList.remove("entered")},1600);setTimeout(function(){sp.style.display="none"},1300);
 (async function(){try{if(await refreshToken()){await loadData();enterApp()}}catch(e){}})()}
$("#splash").addEventListener("click",dismissSplash);
setTimeout(dismissSplash,3800);
