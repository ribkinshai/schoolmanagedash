(()=>{
const DAY=['א','ב','ג','ד','ה','ו','ש'];
const D=(s)=>new Date(s+'T00:00:00Z');
const iso=(d)=>d.toISOString().slice(0,10);
const weekOf=(s)=>{const d=D(s);d.setUTCDate(d.getUTCDate()-d.getUTCDay());return iso(d)};
const short=(s)=>`${+s.slice(8)}.${+s.slice(5,7)}`;
const arr=(v)=>typeof v==='string'?JSON.parse(v):(v||[]);
const round1=(x)=>Math.round(x*10)/10;
const MONTHS=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];

dash.calc('scope',{inputs:['days'],title:'ימי התקופה שנבחרה',description:'הימים בשבוע או בחודש שנבחרו, והתקופה שלפניהם.',fn:(days)=>{
  const all=past(days).map(d=>({date:d.date,people:arr(d.people),lessons:arr(d.lessons)})).sort((a,b)=>a.date<b.date?-1:1);
  if(!all.length)return{rows:[],prev:[]};
  const p=dash.params().period||'w:'+weekOf(all[all.length-1].date);
  if(p==='all')return{rows:all,prev:[]};
  const key=(d)=>p[0]==='w'?weekOf(d.date):d.date.slice(0,7),cur=p.slice(2);
  const before=[...new Set(all.map(key))].filter(k=>k<cur).pop();
  return{rows:all.filter(d=>key(d)===cur),prev:all.filter(d=>key(d)===before)};
}});
const todayIL=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Jerusalem'});
const past=(days)=>{const t=todayIL();return days.filter(d=>d.date<=t)};
const nextIL=(s)=>{const d=D(s);d.setUTCDate(d.getUTCDate()+1);return iso(d)};
const showDay=(days)=>{const t=todayIL(),h=+new Date().toLocaleString('en-GB',{timeZone:'Asia/Jerusalem',hour:'2-digit',hour12:false}),n=days.map(d=>d.date).filter(x=>x>t).sort()[0];
  return h>=20&&n?n:lastDay(days)};
const lastDay=(days)=>{const a=days.map(d=>d.date).sort(),t=todayIL();return a.filter(x=>x<=t).pop()||a[0]};
dash.calc('board',{inputs:['days'],title:'תמונת מצב ליום שנבחר',description:'נעדרים ושיעורים בלי מחליף ביום אחד.',fn:(days)=>{
  if(!days.length)return[];
  const date=dash.params().day||showDay(days),d=days.find(x=>x.date===date);if(!d)return[];
  const ps=arr(d.people),ls=arr(d.lessons),of=(t)=>ps.filter(x=>x.type===t).map(x=>x.name);
  return[{date,absent:of('absent').length,names:of('absent').join(', '),activity:of('activity').join(', '),
    cancelled:ls.filter(l=>l.kind==='cancel').length,split:ls.filter(l=>l.kind==='split').length}];
}});
dash.calc('gaps',{inputs:['days','board'],title:'שיעורים בלי מחליף ביום שנבחר',description:'שיעורים שבוטלו, פוצלו או אוחדו.',fn:(days,board)=>{
  const d=board.length&&days.find(x=>x.date===board[0].date);if(!d)return[];
  return arr(d.lessons).filter(l=>['cancel','split','open'].includes(l.kind)).map(l=>({hour:l.hour,cls:l.cls,absent:l.absent,kind:l.kind})).sort((a,b)=>a.hour-b.hour);
}});
dash.calc('cancelled',{inputs:['scope'],title:'שיעורים שבוטלו',description:'שיעורים שנרשמו כמבוטלים בתקופה שנבחרה.',fn:(scope)=>
  scope.rows.flatMap(d=>d.lessons.filter(l=>l.kind==='cancel').sort((a,b)=>a.hour-b.hour).map((l,i)=>({key:d.date+'-'+i,day:label(d.date),hour:l.hour,cls:l.cls,absent:l.absent}))).reverse()});
dash.calc('leaders',{inputs:['days'],title:'מובילי מילוי מקום',description:'חמשת המקומות הראשונים בשבוע ובחודש של היום האחרון שנקלט, כולל שוויון.',fn:(days)=>{
  if(!days.length)return[];
  const at=lastDay(days),out=[];
  [['week',(s)=>weekOf(s)===weekOf(at)],['month',(s)=>s.slice(0,7)===at.slice(0,7)]].forEach(([k,ok])=>{
    const m={},ds=past(days).filter(d=>ok(d.date));
    ds.forEach(d=>arr(d.lessons).forEach(l=>{if(l.kind==='sub'&&l.sub)m[l.sub]=(m[l.sub]||0)+1}));
    const r=Object.entries(m).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'he')),cut=r.length?r[Math.min(4,r.length-1)][1]:0;
    r.filter(x=>x[1]>=cut).slice(0,8).forEach(([name,lessons])=>out.push({key:k+':'+name,span:k,name,lessons,at,days:ds.length}))});
  return out;
}});
dash.calc('daily',{inputs:['scope'],title:'נעדרים לפי יום',description:'ספירת המורים שהוחלפו או נרשמו כלא נמצאים בכל יום.',fn:(scope)=>scope.rows.map(d=>({
  date:d.date,absent:d.people.filter(x=>x.type==='absent').length,
  names:d.people.filter(x=>x.type==='absent').map(x=>x.name).join(', '),
  activity:d.people.filter(x=>x.type==='activity').map(x=>x.name).join(', ')}))});
dash.calc('loads',{inputs:['scope'],title:'מילויי מקום לפי מורה',description:'מספר השיעורים שכל מורה מילא. חילופי שיעורים הדדיים לא נספרים.',fn:(scope)=>{
  const m={};scope.rows.forEach(d=>d.lessons.forEach(l=>{if(l.kind==='sub')m[l.sub]=(m[l.sub]||0)+1}));
  return Object.entries(m).map(([name,lessons])=>({name,lessons})).sort((a,b)=>b.lessons-a.lessons||a.name.localeCompare(b.name,'he'));
}});
dash.calc('absents',{inputs:['scope'],title:'ימי היעדרות לפי מורה',description:'ימים שבהם המורה הוחלף או נרשם כלא נמצא. פעילות בית ספרית לא נספרת.',fn:(scope)=>{
  const m={};scope.rows.forEach(d=>d.people.forEach(x=>{if(x.type==='absent')m[x.name]=(m[x.name]||0)+1}));
  return Object.entries(m).map(([name,days])=>({name,days,of:scope.rows.length})).sort((a,b)=>b.days-a.days||a.name.localeCompare(b.name,'he'));
}});
dash.calc('teachers',{inputs:['scope','loads','absents'],title:'סיכום לפי מורה',description:'מילויי מקום, ימי היעדרות ושיעורים שהוחלפו.',fn:(scope,loads,absents)=>{
  const m={},g=(n)=>m[n]||(m[n]={name:n,covers:0,absentDays:0,replaced:0});
  loads.forEach(x=>g(x.name).covers=x.lessons);absents.forEach(x=>g(x.name).absentDays=x.days);
  scope.rows.forEach(d=>{const ab=new Set(d.people.filter(x=>x.type==='absent').map(x=>x.name));d.lessons.forEach(l=>{if(ab.has(l.absent)&&l.kind!=='swap')g(l.absent).replaced++})});
  return Object.values(m).sort((a,b)=>a.name.localeCompare(b.name,'he'));
}});
dash.calc('grades',{inputs:['scope'],title:'שיעורים לפי שכבה',description:'המענה שניתן לשיעורים בכל שכבה.',fn:(scope)=>['ז','ח','ט','י'].map(g=>{
  const ls=scope.rows.flatMap(d=>d.lessons).filter(l=>l.kind!=='swap'&&l.cls[0]===g),n=(k)=>ls.filter(l=>l.kind===k).length;
  return{grade:g,total:ls.length,sub:n('sub'),split:n('split'),cancel:n('cancel'),open:n('open')};})});
dash.calc('summary',{inputs:['scope','daily','loads'],title:'סיכום התקופה',description:'המספרים הראשיים של התקופה שנבחרה.',fn:(scope,daily,loads)=>{
  if(!daily.length)return[];
  const ls=scope.rows.flatMap(d=>d.lessons).filter(l=>l.kind!=='swap'),sub=ls.filter(l=>l.kind==='sub').length;
  const max=daily.reduce((a,b)=>b.absent>a.absent?b:a),min=daily.reduce((a,b)=>b.absent<a.absent?b:a);
  const pa=scope.prev.map(d=>d.people.filter(x=>x.type==='absent').length);
  return[{last:daily[daily.length-1].date,days:daily.length,avgAbsent:round1(daily.reduce((s,d)=>s+d.absent,0)/daily.length),
    prevAvg:pa.length?round1(pa.reduce((a,b)=>a+b,0)/pa.length):null,
    lessons:ls.length,covered:sub,uncovered:ls.length-sub,cancelled:ls.filter(l=>l.kind==='cancel').length,coverPct:ls.length?Math.round(100*sub/ls.length):0,
    subs:loads.length,top5:loads.slice(0,5).reduce((s,x)=>s+x.lessons,0),top5Pct:sub?Math.round(100*loads.slice(0,5).reduce((s,x)=>s+x.lessons,0)/sub):0,
    once:loads.filter(x=>x.lessons===1).length,topName:loads.length?loads.filter(x=>x.lessons===loads[0].lessons).map(x=>x.name).join(', '):'',topN:loads.length?loads[0].lessons:0,
    maxDate:max.date,maxN:max.absent,minDate:min.date,minN:min.absent}];
}});
dash.calc('weeks',{inputs:['days'],title:'ממוצע נעדרים לפי שבוע',description:'ממוצע יומי בכל שבוע שנאסף.',fn:(days)=>{
  const m={};past(days).forEach(d=>(m[weekOf(d.date)]??=[]).push(arr(d.people).filter(x=>x.type==='absent').length));
  return Object.keys(m).sort().map(w=>({week:w,avg:round1(m[w].reduce((a,b)=>a+b,0)/m[w].length)}));
}});
dash.calc('weekday',{inputs:['days'],title:'ממוצע נעדרים לפי יום בשבוע',description:'ממוצע על פני כל השבועות שנאספו.',fn:(days)=>{
  const m={};past(days).forEach(d=>(m[D(d.date).getUTCDay()]??=[]).push(arr(d.people).filter(x=>x.type==='absent').length));
  return Object.keys(m).sort().map(k=>({day:'יום '+DAY[k]+"'",avg:round1(m[k].reduce((a,b)=>a+b,0)/m[k].length)}));
}});

dash.calc('slots',{inputs:['scope'],title:'שיעורים לפי יום ושעה',description:'שיעורים שדרשו מענה, לפי יום בשבוע ושעה, ומהם אלה שלא קיבלו מחליף.',fn:(scope)=>{
  const m={};scope.rows.forEach(d=>d.lessons.forEach(l=>{if(l.kind==='swap')return;const day=D(d.date).getUTCDay(),slot=day+'-'+l.hour;
    const s=m[slot]||(m[slot]={slot,day,hour:l.hour,total:0,uncovered:0});s.total++;if(l.kind!=='sub')s.uncovered++}));
  return Object.values(m);
}});
dash.calc('profile',{inputs:['scope','teachers','loads'],title:'כרטיס מורה',description:'הנתונים של המורה שנבחר, בתקופה שנבחרה.',fn:(scope,teachers,loads)=>{
  const name=dash.params().teacher||(loads[0]||teachers[0]||{}).name;if(!name)return[];
  const t=teachers.find(x=>x.name===name)||{covers:0,absentDays:0,replaced:0};
  return[{name,covers:t.covers,absentDays:t.absentDays,replaced:t.replaced,
    absentDates:scope.rows.filter(d=>d.people.some(x=>x.name===name&&x.type==='absent')).map(d=>d.date).join(','),
    given:scope.rows.flatMap(d=>d.lessons.filter(l=>l.kind==='sub'&&l.sub===name).map(l=>`${label(d.date)}, שעה ${l.hour}, ${l.cls}: במקום ${l.absent}`)).join('\n')}];
}});

const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const mark=(e,src,f,where)=>{e.dataset.source=src;e.dataset.field=f;if(where)e.dataset.where=where;else e.dataset.row='0';return e};
const w=(k,v)=>`${k}=${encodeURIComponent(v)}`;
const label=(s)=>`יום ${DAY[D(s).getUTCDay()]}' ${short(s)}`;
const S=()=>{const r=dash.data('summary');return r.status==='ok'&&r.data[0]||null};
const P=()=>{const r=dash.data('profile');return r.status==='ok'&&r.data[0]||null};
const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const chip=(name,c)=>{const b=el('button','chip'+(c||'')+(P()?.name===name?' on':''),name);b.type='button';
  b.onclick=()=>{dash.setParams({teacher:name});for(const p of document.querySelectorAll('#profile'))p.scrollIntoView({behavior:calm()?'auto':'smooth',block:'start'})};return b};
const split=(s)=>s?s.split(', '):[];

dash.onData(()=>{const r=dash.data('days'),n=dash.data('weeks').data?.length||0;
  document.querySelectorAll('.failed').forEach(e=>e.hidden=r.status!=='error');
  document.querySelectorAll('.early').forEach(e=>e.hidden=n>=3);
  document.querySelectorAll('.late').forEach(e=>e.hidden=n<3)});

dash.onData(()=>{const b=dash.data('board').data?.[0],c=dash.data('cancelled');
  document.querySelectorAll('.notoday').forEach(e=>e.hidden=!b||!!dash.params().day||b.date>=todayIL());
  document.querySelectorAll('.nextday').forEach(e=>e.hidden=!b||!!dash.params().day||b.date<=todayIL());
  const when=!b||b.date===todayIL()?'wtoday':b.date===nextIL(todayIL())?'wtomorrow':'wother';
  ['wtoday','wtomorrow','wother'].forEach(c=>document.querySelectorAll('.'+c).forEach(e=>e.hidden=c!==when));
  document.querySelectorAll('.nocancel').forEach(e=>e.hidden=c.status!=='ok'||c.data.length>0);
  document.querySelectorAll('#cancelled .scroll').forEach(e=>e.hidden=c.status==='ok'&&!c.data.length)});
dash.draw('day',(sel)=>{const r=dash.data('days'),b=dash.data('board').data?.[0];
  const ds=r.status==='ok'?r.data.map(d=>d.date).sort().reverse():[];
  sel.replaceChildren(...ds.map(d=>new Option(label(d)+(d===todayIL()?' (היום)':''),d)));
  if(b)sel.value=b.date;sel.onchange=()=>dash.setParams({day:sel.value})});
dash.draw('bd',(e)=>{const b=dash.data('board').data?.[0];e.textContent=b?b[e.dataset.f]:'—'});
dash.draw('dayNames',(box)=>{const b=dash.data('board').data?.[0];box.replaceChildren();if(!b)return;
  box.append(...split(b.names).map(n=>chip(n)),...split(b.activity).map(n=>chip(n,' duty')));if(!box.children.length)box.textContent='אין מורים חסרים'});
dash.draw('dayGaps',(ul)=>{const r=dash.data('gaps');ul.replaceChildren();if(r.status!=='ok')return;
  r.data.forEach(l=>ul.append(el('li',l.kind==='split'?'':'cut',`שעה ${l.hour}, ${l.cls}, במקום ${l.absent}: ${{cancel:'בוטל',split:'פוצל או אוחד',open:'טרם נמצא מחליף'}[l.kind]}`)));
  if(!r.data.length)ul.append(el('li','','לכל השיעורים נמצא מחליף'))});
dash.draw('cancelled',(tb)=>{const r=dash.data('cancelled');tb.replaceChildren();if(r.status!=='ok')return;
  r.data.forEach(d=>{const tr=el('tr');tr.dataset.key=d.key;tr.append(el('td',0,d.day),el('td',0,d.hour),el('td',0,d.cls),el('td',0,d.absent));tb.append(tr)})});
dash.draw('lead-when',(e)=>{const r=dash.data('leaders'),x=r.status==='ok'&&r.data.find(d=>d.span===e.dataset.k);
  e.textContent=x?(x.span==='week'?'מ־'+short(weekOf(x.at)):MONTHS[+x.at.slice(5,7)-1])+`, ${x.days} ימים שנקלטו`:''});
dash.draw('lead',(box)=>{const r=dash.data('leaders');box.replaceChildren();if(r.status!=='ok')return;
  const xs=r.data.filter(d=>d.span===box.dataset.k),mx=Math.max(1,...xs.map(d=>d.lessons));
  xs.forEach(d=>{const row=el('div','lead-row'),t=el('div','track'),i=el('i');i.style.width=100*d.lessons/mx+'%';t.append(i);
    row.append(chip(d.name),t,mark(el('b',0,d.lessons),'leaders','lessons',w('key',d.key)));box.append(row)})});

dash.draw('period',(sel)=>{const r=dash.data('days');const ds=r.status==='ok'?past(r.data).map(d=>d.date).sort():[];
  const ws=[...new Set(ds.map(weekOf))].reverse(),ms=[...new Set(ds.map(d=>d.slice(0,7)))].reverse();
  const end=(s)=>{const d=D(s);d.setUTCDate(d.getUTCDate()+4);return iso(d)};
  const g=(t,o)=>{const x=document.createElement('optgroup');x.label=t;x.append(...o);return x};
  sel.replaceChildren(g('שבועי',ws.map(x=>new Option(`שבוע ${short(x)} עד ${short(end(x))}`,'w:'+x))),g('חודשי',ms.map(x=>new Option(`${MONTHS[+x.slice(5)-1]} ${x.slice(0,4)}`,'m:'+x))),new Option('כל הנתונים','all'));
  sel.value=dash.params().period||(ws[0]?'w:'+ws[0]:'all');
  sel.onchange=()=>dash.setParams({period:sel.value})});
dash.onData(()=>{const r=dash.data('sync'),s=r.status==='ok'&&r.data[0];
  document.querySelectorAll('.syncbad').forEach(e=>e.hidden=!s||s.status==='ok')});
dash.draw('sync',(e)=>{const r=dash.data('sync'),s=r.status==='ok'&&r.data[0];
  e.textContent=s&&s.okAt?new Date(s.okAt).toLocaleString('he-IL',{timeZone:'Asia/Jerusalem',weekday:'long',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):'—'});
dash.draw('last',(e)=>{const s=S();e.textContent=s?label(s.last):'—'});
dash.draw('k',(e)=>{const s=S();e.textContent=s?s[e.dataset.f]:'—'});
dash.draw('pf',(e)=>{const p=P();e.textContent=p?p[e.dataset.f]:'—'});
dash.draw('donut',(e)=>{const s=S(),t=el('span');e.style.setProperty('--p',s?s.coverPct:0);
  if(s){const x=el('span');x.append(mark(el('span',0,s.coverPct),'summary','coverPct'),'%');t.append(x)}else t.textContent='—';e.replaceChildren(t)});
dash.draw('prev',(e)=>{const s=S();e.replaceChildren();if(!s||s.prevAvg==null)return;
  e.append('בתקופה הקודמת: ',mark(el('span',0,s.prevAvg),'summary','prevAvg'))});
dash.draw('insights',(ul)=>{const s=S(),a=dash.data('absents');ul.replaceChildren();if(!s)return;
  const n=(f,c)=>mark(el('b',c||0,s[f]),'summary',f);
  const li=(alert,big,...x)=>{const i=el('li',alert?'alert':'');i.append(big,...x);ul.append(i)};
  const pct=()=>{const b=el('span','big');b.append(n('top5Pct'),'%');return b};
  const rep=(a.data||[]).filter(x=>x.days>=2&&x.days/x.of>=.4);
  if(rep.length){const f=rep[0],full=f.of>=5&&f.days===f.of;
    li(true,mark(el('b','big',f.days),'absents','days',w('name',f.name)),`ימי היעדרות של ${f.name}, מתוך ${f.of}.`,full?' כדאי לשקול מחליף קבוע.':'',
      ...(rep.length>1?[' היעדרות חוזרת גם אצל ',...rep.slice(1,5).flatMap((x,i)=>[i?', ':'',x.name+' (',mark(el('b',0,x.days),'absents','days',w('name',x.name)),')']),'.']:[]))}
  if(s.uncovered)li(true,n('uncovered','big'),'שיעורים בלי מחליף, מהם ',n('cancelled'),' בוטלו או שהתלמידים נשלחו הביתה.');
  if(s.subs>5)li(false,pct(),'ממילויי המקום נפלו על חמישה מתוך ',n('subs'),' מחליפים. ',n('once'),' נכנסו פעם אחת בלבד.');
  li(false,n('maxN','big'),'נעדרים ביום העמוס ביותר, ',label(s.maxDate),'.')});
dash.draw('daily',(box)=>{const r=dash.data('daily');box.replaceChildren();if(r.status!=='ok')return;
  const mx=Math.max(1,...r.data.map(d=>d.absent));
  r.data.forEach(d=>{const c=el('div','col'+(d.absent===mx?' max':'')),i=el('i');i.style.height=Math.max(4,140*d.absent/mx)+'px';
    const t=el('span',0,DAY[D(d.date).getUTCDay()]+"'");t.append(el('br'),short(d.date));
    c.append(mark(el('b',0,d.absent),'daily','absent',w('date',d.date)),i,t);box.append(c)})});
dash.draw('names',(box)=>{const r=dash.data('daily');box.replaceChildren();if(r.status!=='ok')return;
  r.data.forEach(d=>{const row=el('div','row'),c=el('div','chips');
    c.append(...split(d.names).map(n=>chip(n)),...split(d.activity).map(n=>chip(n,' duty')));if(!c.children.length)c.textContent='אין נעדרים';
    row.append(el('b',0,label(d.date)),c);box.append(row)})});
dash.draw('heat',(box)=>{const r=dash.data('slots');box.replaceChildren();if(r.status!=='ok'||!r.data.length)return;
  const seen=new Set((dash.data('daily').data||[]).map(x=>D(x.date).getUTCDay()));
  const days=[0,1,2,3,4],hs=d3.range(1,Math.max(7,d3.max(r.data,x=>x.hour))+1),mx=d3.max(r.data,x=>x.total);
  box.style.gridTemplateColumns=`44px repeat(${days.length},minmax(0,1fr))`;
  box.append(el('span','ax','שעה'),...days.map(d=>el('span','ax',DAY[d]+"'")));
  hs.forEach(h=>{box.append(el('span','ax',h));days.forEach(d=>{const s=r.data.find(x=>x.slot===d+'-'+h),c=el('span',s?'':seen.has(d)?'ok':'na');
    const q=s?15+85*s.total/mx:0;
    if(!s&&seen.has(d)){c.textContent='✓';c.setAttribute('role','img');c.setAttribute('aria-label','לא נדרש מחליף')}
    if(s){c.style.background=`color-mix(in srgb,var(--main) ${q}%,var(--color-panel))`;c.style.color=q>55?'#fff':'var(--color-fg)';c.append(mark(el('b',0,s.total),'slots','total',w('slot',s.slot)));if(s.uncovered)c.append(el('u'))}
    box.append(c)})})});
dash.draw('who',(sel)=>{const r=dash.data('teachers');sel.replaceChildren(...(r.status==='ok'?r.data:[]).map(t=>new Option(t.name)));
  const p=P();if(p){if(![...sel.options].some(o=>o.value===p.name))sel.append(new Option(p.name));sel.value=p.name}
  sel.onchange=()=>dash.setParams({teacher:sel.value})});
dash.draw('log',(ul)=>{const p=P();ul.replaceChildren();if(!p)return;
  if(p.absentDates)ul.append(el('li',0,'נעדר/ה: '+p.absentDates.split(',').map(label).join(' · ')));
  if(p.given)p.given.split('\n').forEach(x=>ul.append(el('li',0,x)));
  if(!ul.children.length)ul.append(el('li','mut','אין רישומים בתקופה הזאת.'))});
dash.draw('loads',(box)=>{const r=dash.data('loads');box.replaceChildren();if(r.status!=='ok')return;
  d3.groups(r.data,d=>d.lessons).forEach(([n,ts])=>{const row=el('div','row'),b=el('b','lv',n),c=el('div','chips');
    b.append(el('small',0,n===1?'שיעור':'שיעורים'));c.append(...ts.map(t=>chip(t.name)));row.append(b,c);box.append(row)})});
dash.draw('absents',(box)=>{const r=dash.data('absents'),dd=dash.data('daily');box.replaceChildren();if(r.status!=='ok'||dd.status!=='ok')return;
  r.data.forEach(t=>{const row=el('div','strip'),q=el('div','sq');dd.data.forEach(d=>q.append(el('i',split(d.names).includes(t.name)?'x':'')));
    row.append(chip(t.name),q,mark(el('b',0,t.days),'absents','days',w('name',t.name)));box.append(row)})});
const bars=(name,key,lab)=>dash.draw(name,(box)=>{const r=dash.data(name);box.replaceChildren();if(r.status!=='ok')return;
  const mx=Math.max(1,...r.data.map(d=>d.avg));
  r.data.forEach(d=>{const b=el('div','bar'),t=el('div','track'),i=el('i');i.style.width=100*d.avg/mx+'%';t.append(i);
    b.append(el('span',0,lab?lab(d[key]):d[key]),t,mark(el('b',0,d.avg),name,'avg',w(key,d[key])));box.append(b)})});
bars('weekday','day');bars('weeks','week',(x)=>'שבוע '+short(x));
dash.draw('grades',(box)=>{const r=dash.data('grades');box.replaceChildren();if(r.status!=='ok')return;
  const mx=Math.max(1,...r.data.map(d=>d.total));
  r.data.forEach(d=>{const b=el('div','bar'),t=el('div','track');
    [['sub',''],['split','c2'],['cancel','c3'],['open','c4']].forEach(([k,c])=>{if(!d[k])return;const i=el('i',c,d[k]);i.style.width=100*d[k]/mx+'%';t.append(mark(i,'grades',k,w('grade',d.grade)))});
    b.append(el('span',0,`שכבת ${d.grade}'`),t,mark(el('b',0,d.total),'grades','total',w('grade',d.grade)));box.append(b)})});
dash.draw('teachers',(tb)=>{const r=dash.data('teachers');tb.replaceChildren();if(r.status!=='ok')return;
  r.data.forEach(d=>{const tr=el('tr');tr.dataset.key=d.name;tr.append(el('td',0,d.name),el('td',0,d.covers),el('td',0,d.absentDays),el('td',0,d.replaced));tb.append(tr)})});
})();
