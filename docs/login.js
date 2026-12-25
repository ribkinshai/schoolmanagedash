/* The data file is encrypted. It is opened here, in the browser, with the password. */
(()=>{
const $=(id)=>document.getElementById(id),KEY='school-dashboard',dec=(s)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const enc=(b)=>btoa(String.fromCharCode(...new Uint8Array(b)));
let key=null,last='';
const tidy=(s)=>s.replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\r\n]/g,'').trim().normalize('NFC');
const keep={get:()=>{try{return JSON.parse(localStorage.getItem(KEY))}catch{return null}},set:(v)=>{try{v?localStorage.setItem(KEY,JSON.stringify(v)):localStorage.removeItem(KEY)}catch{}}};
const box=async()=>{const r=await fetch('data.enc.json',{cache:'no-store'});if(!r.ok)throw Error('nodata');return r.json()};
const load=(k)=>crypto.subtle.importKey('raw',k,'AES-GCM',true,['decrypt']);
const derive=async(pw,b)=>{const m=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveBits']);
  return load(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:dec(b.salt),iterations:b.iter},m,256))};
const show=async(b,k)=>{const p=await crypto.subtle.decrypt({name:'AES-GCM',iv:dec(b.iv)},k,dec(b.data));
  key=k;last=b.iv;$('login').hidden=true;$('app').hidden=false;document.body.classList.remove('locked');dash.load(JSON.parse(new TextDecoder().decode(p)))};
const lock=()=>{key=null;last='';keep.set(null);dash.clear();$('app').hidden=true;$('login').hidden=false;document.body.classList.add('locked');$('pw').value='';scrollTo(0,0)};
$('form').onsubmit=async(e)=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;$('msg').textContent='פותח…';
  try{const f=await box(),k=await derive(tidy($('pw').value),f);await show(f,k);$('msg').textContent='';
    if($('keep').checked)keep.set({salt:f.salt,key:enc(await crypto.subtle.exportKey('raw',k))});$('pw').value=''}
  catch(x){$('msg').textContent=x.message==='nodata'?'הנתונים עדיין לא נטענו לאתר.':x.name==='OperationError'?'הסיסמה שגויה. כדאי להציג אותה ולבדוק שפת מקלדת ואותיות גדולות.':'לא הצלחנו לטעון את הנתונים. כדאי לנסות שוב.'}
  b.disabled=false};
$('see').onchange=(e)=>{$('pw').type=e.target.checked?'text':'password'};
$('out').onclick=lock;
const refresh=async()=>{if(!key||document.hidden)return;try{const b=await box();if(b.iv!==last)await show(b,key)}catch(x){if(x.name==='OperationError')lock()}};
setInterval(refresh,300000);document.addEventListener('visibilitychange',refresh);
(async()=>{const s=keep.get();if(!s)return;try{const b=await box();if(b.salt!==s.salt)return keep.set(null);await show(b,await load(dec(s.key)))}catch(x){if(x.name==='OperationError')keep.set(null)}})();
})();
