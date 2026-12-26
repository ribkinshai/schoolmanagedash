/* Loading a new weekly document. Shown only on a device that was set up for it (open the site once with #gantt at the end). */
(()=>{
const $=(id)=>document.getElementById(id),SLOT='school-dashboard-key',box=$('gantt'),say=(t,c='')=>{$('g-msg').textContent=t;$('g-msg').className=c;$('g-list').replaceChildren()};
const LINK=/https:\/\/(?:docs|drive)\.google\.com\/(?:document|file)\/(?:u\/\d+\/)?d\/([\w-]{20,})/g;
const row=(t,sub)=>{const li=document.createElement('li');li.append(t);if(sub){const s=document.createElement('small');s.textContent=' '+sub;li.append(s)}$('g-list').append(li)};
const saved=()=>{try{return JSON.parse(localStorage.getItem(SLOT))}catch{return null}},on=()=>!!saved()||location.hash==='#gantt';
const owner=location.hostname.split('.')[0],repo=location.pathname.split('/')[1],api=`https://api.github.com/repos/${owner}/${repo}/contents/link.enc.json`;
const show=()=>{$('g-open').hidden=!on()},wait=(ms)=>new Promise(r=>setTimeout(r,ms)),short=(s)=>`${+s.slice(8)}.${+s.slice(5,7)}`;
const token=async()=>{const s=saved();if(!s)return'';try{return await vault.open(s)}catch{return''}};
const view=async()=>{const has=!!await token();$('g-setup').hidden=has;$('g-key').required=!has;$('g-forget').hidden=!has};
window.ganttOpen=async()=>{if(!vault.ready())return;say('');$('g-url').value='';$('g-key').value='';await view();box.showModal()};
$('g-open').onclick=ganttOpen;$('g-close').onclick=()=>box.close();
$('g-forget').onclick=async()=>{localStorage.removeItem(SLOT);await view();say('המפתח נמחק מהמכשיר הזה.')};
const call=async(t,opt={})=>fetch(api,{...opt,cache:'no-store',headers:{Authorization:`Bearer ${t}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}});
const send=async(t,text)=>{for(let i=0;i<2;i++){const r=await call(t);if(r.status===401)throw Error('key');if(!r.ok&&r.status!==404)throw Error(r.status===403?'key':'net');
    const sha=r.ok?(await r.json()).sha:undefined,p=await call(t,{method:'PUT',body:JSON.stringify({message:'New weekly link',content:btoa(text),sha,branch:'main'})});
    if(p.ok)return;if([401,403,404].includes(p.status))throw Error('key');if(p.status!==409&&p.status!==422)throw Error('net')}throw Error('net')};
$('g-form').onsubmit=async(e)=>{e.preventDefault();const go=$('g-go'),urls=[...new Map([...$('g-url').value.matchAll(LINK)].map(m=>[m[1],m[0]])).values()],typed=$('g-key').value.trim();
  if(!urls.length)return say('זה לא קישור למסמך של גוגל.','no-text');
  go.disabled=true;say('שולח…');
  try{const t=typed||await token(),ref=[...crypto.getRandomValues(new Uint8Array(8))].map(x=>x.toString(16).padStart(2,'0')).join('');
    await send(t,JSON.stringify(await vault.seal(JSON.stringify({urls,ref}))));
    if(typed){localStorage.setItem(SLOT,JSON.stringify(await vault.seal(typed)));$('g-key').value='';await view();show()}
    say(urls.length>1?`${urls.length} קישורים נשלחו. קורא אותם, בדרך כלל עד שלוש דקות…`:'הקישור נשלח. קורא את הגאנט, בדרך כלל עד שתי דקות…');
    let k=null;for(let i=0;i<40&&vault.ready();i++){await wait(window.GANTT_WAIT||8000);await vault.refresh();k=dash.link();if(k?.ref===ref)break;k=null}
    if(!k)say('הקישור נשמר, אבל הקריאה עוד לא הסתיימה. כדאי לרענן בעוד כמה דקות.');
    else{const good=k.items.filter(x=>x.ok),bad=k.items.filter(x=>!x.ok);
      if(k.items.length===1)good.length?say(`הגאנט של ${short(good[0].from)} עד ${short(good[0].to)} ${good[0].past?'נוסף להיסטוריה':'נטען'}.`,'fine'):say(`${bad[0].note}. ממשיכים עם הגאנט הקודם.`,'no-text');
      else{say(`${good.length} מתוך ${k.items.length} גאנטים נטענו.`,bad.length?'no-text':'fine');good.sort((a,b)=>a.from<b.from?-1:1).forEach(x=>row(`${short(x.from)} עד ${short(x.to)}`));bad.forEach(x=>row(`לא נטען: ${x.note}`,x.end&&`הקישור מסתיים ב־${x.end}`))}
      if(k.lost?.length){row(`${k.lost.length} שורות לא הובנו ולא נספרו:`);k.lost.forEach(x=>row(x))}
      if(!bad.length)$('g-url').value=''}}
  catch(x){say(x.message==='key'?'המפתח לא מתאים או שפג תוקפו. צריך להזין מפתח חדש.':'השליחה נכשלה. כדאי לבדוק את החיבור ולנסות שוב.','no-text');if(x.message==='key'){localStorage.removeItem(SLOT);await view()}}
  go.disabled=false};
window.ganttAdmin=on;const both=()=>{show();dash.redraw()};addEventListener('hashchange',both);both();
})();
