(()=>{
const $=(s)=>document.querySelector(s),DAY=['א','ב','ג','ד','ה','ו','ש'],GR='זחטי';
const MONTHS=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
const BELLS=[[1,'08:20','09:05'],[2,'09:05','09:50'],[3,'10:10','10:55'],[4,'10:55','11:40'],[5,'11:55','12:40'],[6,'12:40','13:25'],[7,'13:30','14:10'],[8,'14:10','14:50'],[9,'14:55','15:35']];
let S=null,ui={};const fresh=()=>({tab:'home',day:'',cell:null,span:'week',who:'',q:'',month:'',room:''});ui=fresh();

/* ---- helpers ---- */
const h=(tag,cls,...kids)=>{const e=document.createElement(tag);if(cls)e.className=cls;kids.flat(9).forEach(k=>k!=null&&k!==false&&e.append(k));return e};
const btn=(cls,fn,...kids)=>{const b=h('button',cls,...kids);b.type='button';b.onclick=fn;return b};
const D=(s)=>new Date(s+'T00:00:00Z'),iso=(d)=>d.toISOString().slice(0,10),add=(s,n)=>{const d=D(s);d.setUTCDate(d.getUTCDate()+n);return iso(d)};
const wd=(s)=>D(s).getUTCDay(),weekOf=(s)=>add(s,-wd(s)),short=(s)=>`${+s.slice(8)}.${+s.slice(5,7)}`,dayName=(s)=>`יום ${DAY[wd(s)]}'`;
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Jerusalem'}),clock=()=>new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'});
const mins=(t)=>+t.slice(0,2)*60+ +t.slice(3),bell=(n)=>BELLS.find(b=>b[0]===+n),cls=(c)=>c?(/\d/.test(c)?c:`שכבת ${c[0]}'`):'';
const many=(n,one,more)=>n===1?one:`${n} ${more}`;
const people=(d,...t)=>d.people.filter(p=>t.includes(p.type)).map(p=>p.name);
const real=(d)=>d.lessons.filter(l=>l.kind!=='swap'),bad=(l)=>l.kind==='cancel'||l.kind==='open',ok=(l)=>l.kind==='sub'||l.kind==='split';
const classes=(l)=>{let g='';return(l.cls||'').split('+').map(x=>{const m=x.match(/^([זחטי]?)(\d+)$/);if(!m)return'';g=m[1]||g;return g+m[2]}).filter(Boolean)};
const room=(l)=>classes(l).length?l.cls:[l.subj,cls(l.cls)].filter(Boolean).join(', ')||'כיתה לא צוינה';
const rooms=(l)=>classes(l).length?classes(l):[room(l)];
/* Only a full day away counts as an absence. Substituting that day means the teacher was in school.
   With a timetable: every lesson of the day was missed, apart from classes that were on a trip or in a grade exam.
   A teacher or a day the timetable does not fit: at least four hours from the first missed lesson to the last,
   and at least 60% of the hours this teacher is known, from other weeks, to teach on that weekday. */
const offNow=(d,x)=>(d.away||[]).some(a=>(a.c===x.c||a.c===x.c[0])&&(!a.h||a.h.includes(x.h)));
const missed=(d,n)=>{const hs=new Set(d.lessons.filter(l=>l.absent===n&&l.kind!=='swap').map(l=>l.hour)),hours=[...hs].sort((a,b)=>a-b),mine=S.tt.filter(x=>x.c&&x.t===n&&x.d===wd(d.date)),all=new Set(mine.map(x=>x.h)),must=new Set(mine.filter(x=>!offNow(d,x)).map(x=>x.h)),known=[...(S.hours[n+wd(d.date)]||[])];
  const here=d.lessons.some(l=>(l.kind==='sub'||l.kind==='swap')&&subs(l).includes(n)),guess=()=>hours[hours.length-1]-hours[0]>=3&&hours.length>=.6*known.length;
  const full=!here&&(!hours.length||(all.size?[...must].every(x=>hs.has(x))||(hours.some(x=>!all.has(x))&&hours.length>=must.size&&guess()):guess()));
  return{date:d.date,n:hs.size,hours,full}};
const away=(d)=>people(d,'absent').filter(n=>missed(d,n).full),partly=(d)=>people(d,'absent').filter(n=>!missed(d,n).full);
const span=(hs)=>{const out=[];hs.forEach(n=>{const x=out[out.length-1];x&&n===x[1]+1?x[1]=n:out.push([n,n])});return out.map(([a,b])=>a===b?a:b===a+1?`${a}, ${b}`:`${a} עד ${b}`).join(', ')};
const hoursOf=(hs)=>hs.length===1?`שעה ${hs[0]}`:`שעות ${span(hs)}`;
const hoursText=(x)=>x.n?hoursOf(x.hours):'השעות לא כתובות בגאנט';
const past=()=>S.days.filter(d=>d.date<=today());
const last=()=>(past().slice(-1)[0]||S.days[0])?.date;
const autoDay=()=>{const n=S.days.find(d=>d.date>today());return(+clock().slice(0,2)>=20||wd(today())>4)&&n?n.date:last()};
const subs=(l)=>[l.sub,...(l.also||[])],staffSubs=(l)=>subs(l).filter(n=>n!=='מורה שעזבה');
const what=(l)=>({sub:`${l.also?.length?'מחליפים':'מחליף/ה'}: ${subs(l).join(' + ')}`,swap:l.sub===l.absent?'השיעור הוזז לשעה אחרת':`מלמד/ת: ${l.sub}`,cancel:'השיעור בוטל',split:'הכיתה פוצלה או אוחדה',open:'אין מחליף'})[l.kind];
// why the regular teacher is not in class
const reason=(l)=>l.kind==='swap'?(l.sub===l.absent?`מורה: ${l.absent}`:`חילוף שיעורים עם ${l.absent}`):l.type==='program'?(/[א-ת]/.test(l.absent)?`שיעור ${l.absent}, שם המורה לא כתוב בגאנט`:`תוכנית ${l.absent}`):`${l.type==='activity'?'בפעילות אחרת':'חסר/ה'}: ${l.absent}`;
const byHour=(a,b)=>a.hour-b.hour||GR.indexOf(a.cls[0])-GR.indexOf(b.cls[0])||a.cls.localeCompare(b.cls,'he');
const set=(x)=>{$('#main').classList.toggle('still',!('tab' in x));Object.assign(ui,x);ui.jump=!!x.who;if('tab' in x)scrollTo(0,0);render()};
const fits=(c,x)=>c===x||(c.length===1&&x[0]===c)||(c.includes('הקבצה')&&x[0]===c[0]);

const missing=(d)=>{ // lessons that still have nobody, and absences the schedule gives no details for
  const out=real(d).filter(bad).map(l=>({...l}));
  if(d.date>=today())people(d,'absent').filter(n=>!d.lessons.some(l=>l.absent===n)).forEach(n=>{
    const xs=S.tt.filter(x=>x.c&&x.t===n&&x.d===wd(d.date));if(xs.length)[...new Set(xs.map(x=>x.h))].forEach(hour=>{const at=xs.filter(x=>x.h===hour);if(!at.every(x=>offNow(d,x)))out.push({absent:n,cls:at.length>1?at[0].c[0]:at[0].c,subj:at.length>1?at[0].s:'',hour,kind:'open'})});else out.push({absent:n,kind:'nodetail',hour:99,cls:''})});
  return out.sort((a,b)=>a.hour-b.hour)};

/* ---- "pay attention": at most three lines, most urgent first ---- */
const nextSchool=(x)=>{do x=add(x,1);while(wd(x)>4);return x};
const notice=()=>{const out=[],ds=past(),put=(n,text,sub,go)=>out.push({n,text,sub,go}),t=today();
  const nw=S.news;if(nw?.at&&nw.since&&new Date(nw.at).toLocaleDateString('sv-SE',{timeZone:'Asia/Jerusalem'})===t)nw.items.filter(i=>i.date>=t).slice(0,1).forEach(i=>{const w=[];
    if(i.absent)w.push(many(i.absent,'נוסף מורה לרשימת ההחלפות','מורים נוספו לרשימת ההחלפות'));if(i.cancel)w.push(many(i.cancel,'שיעור אחד בוטל','שיעורים בוטלו'));if(i.open)w.push(many(i.open,'שיעור אחד נשאר בלי מחליף','שיעורים נשארו בלי מחליף'));
    if(i.solved)w.push(many(i.solved,'נמצא פתרון לשיעור אחד',`שיעורים קיבלו פתרון`));if(i.back)w.push(many(i.back,'מורה אחד ירד מרשימת ההחלפות','מורים ירדו מרשימת ההחלפות'));
    const p=new Date(nw.since),same=p.toLocaleDateString('sv-SE',{timeZone:'Asia/Jerusalem'})===t,at=p.toLocaleTimeString('en-GB',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'});
    put('חדש',w.join(', '),`${i.date===t?'היום':i.date===add(t,1)?'מחר':`${dayName(i.date)} ${short(i.date)}`}, מאז הקריאה ${same?`ב־${at}`:'הקודמת'}`,()=>set({day:i.date,cell:null}))});
  const run={};if(ds.length)away(ds[ds.length-1]).forEach(n=>{let k=0;for(let i=ds.length-1;i>=0&&away(ds[i]).includes(n)&&(i===ds.length-1||(nextSchool(ds[i].date)===ds[i+1].date||add(ds[i].date,1)===ds[i+1].date));i--)k++;if(k>=3)run[n]=k});
  Object.entries(run).sort((a,b)=>b[1]-a[1]).slice(0,2).forEach(([n,k])=>put('',`${n} חסר/ה ${k} ימי לימודים מלאים ברצף`,`עד ${dayName(ds[ds.length-1].date)} ${short(ds[ds.length-1].date)}`,()=>set({tab:'staff',span:'month',who:n,q:''})));
  const win=ds.slice(-10),cuts=win.flatMap(d=>d.lessons.filter(l=>l.kind==='cancel').map(l=>({...l,d:wd(d.date)}))),when=`ב־${win.length} ימי הלימודים האחרונים`,follow=()=>set({tab:'follow',span:'month'});
  count(cuts.flatMap(rooms)).filter(x=>x[1]>=3).slice(0,1).forEach(([c,n])=>put('',`${c}: בוטלו ${n} שיעורים`,when,follow));
  count(cuts.map(l=>S.tt.find(x=>x.t===l.absent&&x.d===l.d&&x.h===l.hour)?.s).filter(Boolean)).filter(x=>x[1]>=3).slice(0,1).forEach(([c,n])=>put('',`${c}: בוטלו ${n} שיעורים`,when,follow));
  return out.length?h('section','card notice',h('h2',0,'שים לב'),h('div',0,out.slice(0,3).map(x=>btn('note',x.go,x.n?h('b','new',x.n):null,h('span',0,x.text,x.sub?h('small',0,x.sub):null),h('i',0,'‹'))))):null};

const needLink=()=>{if(!window.ganttAdmin?.())return null;const t=today(),w=wd(t),need=w>4?nextSchool(t):t,have=S.week>=need||S.days.some(d=>d.date>=need);
  return have?null:h('section','card ask',h('b',0,w>4?'עוד לא נטען גאנט לשבוע הבא':'אין גאנט לשבוע הזה'),btn('btn',()=>ganttOpen(),'טעינת קישור'))};

/* ---- home ---- */
const nowLine=()=>{const t=clock(),w=wd(today());if(w>4)return'היום אין לימודים';
  const at=BELLS.find(b=>t>=b[1]&&t<b[2]),next=BELLS.find(b=>b[1]>t);
  if(at)return`עכשיו שיעור ${at[0]}, עוד ${many(mins(at[2])-mins(t),'דקה','דקות')}`;
  return next?(next[0]===1?`הלימודים מתחילים ב־${next[1]}`:`הפסקה עד ${next[1]}`):'הלימודים הסתיימו להיום'};
const home=()=>{
  const date=S.days.some(d=>d.date===ui.day)?ui.day:autoDay(),d=S.days.find(x=>x.date===date);
  if(!d)return[h('section','hero none',h('h1',0,'אין עדיין נתונים'))];
  const w=weekOf(date),isT=date===today(),gone=away(d),some=partly(d),miss=missing(d),open=miss.filter(l=>l.kind==='open').length,cut=miss.filter(l=>l.kind==='cancel').length,nod=miss.filter(l=>l.kind==='nodetail').length,done=real(d).filter(ok).length;
  const alarm=open||cut,title=open&&cut?`${open+cut} שיעורים בוטלו או בלי מחליף`:open?many(open,'שיעור אחד בלי מחליף','שיעורים בלי מחליף'):cut?many(cut,'שיעור אחד בוטל','שיעורים בוטלו'):nod?'חסר פירוט בגאנט':done?'לא בוטלו שיעורים':gone.length||some.length?'הכול כרגיל':'אין מורים חסרים';
  const weeks=[...new Set(S.days.map(x=>weekOf(x.date)))],wi=weeks.indexOf(w),go=(k)=>{const xs=S.days.filter(x=>weekOf(x.date)===weeks[k]);set({day:(k<wi?xs[xs.length-1]:xs[0]).date,cell:null})};
  const arrow=(k,label,ch)=>{const b=btn('arrow',()=>go(k),ch);b.setAttribute('aria-label',label);b.disabled=k<0||k>=weeks.length;return b};
  const blank=!ui.day&&wd(today())<5&&date<today();
  const strip=h('div','strip',arrow(wi-1,'השבוע הקודם','›'),five(w).map(i=>{const x=add(w,i),b=btn(x===date&&!blank?'on':'',()=>set({day:x,cell:null}),h('b',0,x===today()?'היום':DAY[i]+"'"),h('small',0,short(x)));b.disabled=!S.days.some(y=>y.date===x);if(x===date&&!blank)b.setAttribute('aria-current','date');return b}),arrow(wi+1,'השבוע הבא','‹'));
  const stat=(n,t)=>h('div','stat',h('b',0,n),h('span',0,t));
  const hero=h('section','hero '+(alarm?'red':nod?'amber':'green'),h('div','when',h('span',0,`${isT?'היום, ':date===add(today(),1)?'מחר, ':''}${dayName(date)} ${short(date)}`),isT?h('span','now',nowLine()):null),h('h1',0,title),
    h('div','stats',stat(gone.length,'חסרים יום מלא'),stat(done,'שיעורים עם פתרון'),stat(open+cut,open&&cut?'בוטלו או בלי מחליף':open?'בלי מחליף':'שיעורים בוטלו')));
  const who=h('section','card',h('h2',0,isT?'מי חסר היום:':date===add(today(),1)?'מי חסר מחר:':`מי חסר ב${dayName(date)} ${short(date)}:`),gone.length?h('div','names',gone.map(n=>btn('name',()=>set({tab:'staff',who:n,q:''}),n))):h('p','fine','אין מורים שחסרים יום מלא'),some.length?[h('h3',0,'חסרים רק בחלק מהיום'),h('ul','some',some.map(n=>h('li',0,h('b',0,n),' ',hoursText(missed(d,n)))))]:null);
  const gap=h('section','card',h('h2',0,'שיעורים שבוטלו או בלי מחליף'),miss.length?h('ul','gaps',miss.map(l=>h('li',l.kind,h('b','hr',l.hour===99?'?':l.hour),h('div',0,h('b',0,l.cls||l.subj?room(l):l.absent),h('span',0,l.kind==='nodetail'?'חסר/ה, ובגאנט לא כתוב מי מחליף':reason({...l,type:l.type||'absent'}))),h('em',0,l.kind==='cancel'?'בוטל':l.kind==='open'?'אין מחליף':'לבדיקה')))):h('p','fine','אין'));
  if(blank)return[needLink(),strip,h('section','hero none',h('div','when',h('span',0,`היום, ${dayName(today())} ${short(today())}`),h('span','now',nowLine())),h('h1',0,'אין נתונים להיום'),h('p',0,S.sync?.status==='failed'&&S.sync.note?S.sync.note:'הגאנט של היום עוד לא נקלט')),notice()];
  return[needLink(),strip,hero,date===autoDay()?notice():null,h('div','two',who,gap),week(w,date),plan(d)]};

const five=(w)=>S.days.some(d=>d.date===add(w,5))?[0,1,2,3,4,5]:[0,1,2,3,4];
const week=(w,date)=>{
  const ds=five(w).map(i=>S.days.find(x=>x.date===add(w,i))),top=Math.max(7,...ds.flatMap(d=>d?d.lessons.map(l=>l.hour):[]));
  const grid=h('div','week'+(ds.length>5?' six':''));grid.append(h('span','ax'),...ds.map((d,i)=>h('span','ax'+(add(w,i)===date?' on':''),DAY[i]+"'")));
  for(let n=1;n<=top;n++){grid.append(h('span','ax',n));ds.forEach((d,i)=>{
    if(!d){grid.append(h('span','cell off','–'));return}
    const xs=real(d).filter(l=>l.hour===n),b=xs.filter(bad),o=b.filter(l=>l.kind==='open').length,key=d.date+'-'+n;
    const c=b.length?['no',b.length,o?'בלי מחליף':b.length===1?'בוטל':'בוטלו']:xs.length?['sub',xs.length,'עם פתרון']:['yes','✓','תקין'];
    const x=btn(`cell ${c[0]}${ui.cell===key?' on':''}`,()=>set({cell:ui.cell===key?null:key}),h('b',0,c[1]),h('small',0,c[2]));x.setAttribute('aria-label',`יום ${DAY[i]}, שעה ${n}: ${c[1]==='✓'?'':c[1]} ${c[2]}`);x.setAttribute('aria-pressed',ui.cell===key);grid.append(x)})}
  let info=null;if(ui.cell){const d=S.days.find(x=>ui.cell.startsWith(x.date)),n=+ui.cell.slice(11);if(d&&weekOf(d.date)===w){const xs=d.lessons.filter(l=>l.hour===n).sort(byHour);
    info=h('div','info',h('h3',0,`${dayName(d.date)}, שעה ${n}`),xs.length?lines(xs):h('p','fine','כל השיעורים התקיימו כרגיל'))}}
  return h('section','card',h('h2',0,'השבוע במבט אחד'),h('div','legend',h('span','yes','תקין: כל המורים בכיתות'),h('span','sub','מורה חסר/ה, ויש מחליף או פיצול'),h('span','no','בוטל או בלי מחליף')),grid,info||h('p','hint','המספר הוא כמות השיעורים. לחיצה על משבצת מציגה אילו.'))};
const lines=(xs)=>h('ul','lines',xs.map(l=>h('li',bad(l)?'no':'',h('b',0,room(l)),h('span',0,what(l)),h('small',0,reason(l)))));

const message=(d)=>{const out=[`*שינויים במערכת, ${dayName(d.date)} ${short(d.date)}*`];let n=null;[...d.lessons].sort(byHour).forEach(l=>{if(l.hour!==n){n=l.hour;out.push('',`*שעה ${n}*${bell(n)?` (${bell(n)[1]})`:''}`)}
  out.push(`${room(l)}: ${what(l)} (${reason(l)})`)});if(!d.lessons.length)out.push('','אין שינויים.');return out.join('\n')};
const plan=(d)=>{const xs=[...d.lessons].sort(byHour),hours=[...new Set(xs.map(l=>l.hour))],said=h('span','said');said.setAttribute('role','status');
  const copy=btn('btn',async()=>{try{await navigator.clipboard.writeText(message(d));said.textContent='הועתק'}catch{said.textContent='ההעתקה נחסמה בדפדפן'}},'העתקת הודעה לצוות'),share=navigator.share?btn('btn ghost',()=>navigator.share({text:message(d)}).catch(()=>{}),'שיתוף'):null;
  return h('section','card',h('div','head',h('h2',0,`השינויים לפי שעות, ${dayName(d.date)} ${short(d.date)}`),h('div','acts',said,share,xs.length?copy:null)),xs.length?hours.map(n=>{const b=bell(n),t=b&&h('bdi',0,b[1]);return h('div','hour',h('div','hr',h('b',0,n),t),lines(xs.filter(l=>l.hour===n)))}):h('p','fine','אין שינויים ביום הזה'))};

/* ---- follow-up ---- */
const inSpan=()=>{const a=last();return a?past().filter(d=>ui.span==='week'?weekOf(d.date)===weekOf(a):ui.span==='year'||d.date.slice(0,7)===a.slice(0,7)):[]};
const toggle=()=>h('div','seg',[['week','השבוע'],['month','החודש'],['year','מתחילת השנה']].map(([k,t])=>{const b=btn(ui.span===k?'on':'',()=>set({span:k}),t);b.setAttribute('aria-pressed',ui.span===k);return b}));
const period=(ds)=>ds.length?h('p','period',`${dayName(ds[0].date)} ${short(ds[0].date)} עד ${dayName(ds[ds.length-1].date)} ${short(ds[ds.length-1].date)}, ${many(ds.length,'יום לימודים אחד','ימי לימודים')}`):null;
const count=(xs)=>Object.entries(xs.reduce((m,x)=>(m[x]=(m[x]||0)+1,m),{})).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'he'));
const top=(rs,n)=>rs.length>n?rs.filter(r=>r[1]>=rs[n-1][1]).slice(0,n+3):rs;
const bars=(rs,name,color)=>{const mx=Math.max(1,...rs.map(r=>r[1]));return h('ul','bars '+color,rs.map(r=>{const i=h('i');i.style.width=100*r[1]/mx+'%';return h('li',0,h('span',0,name(r[0])),h('div',0,i),h('b',0,r[1]))}))};
const follow=()=>{const ds=inSpan(),ls=ds.flatMap(real),good=ls.filter(ok).length,cut=ls.filter(l=>l.kind==='cancel'),long=ui.span==='year',groups=long?[...new Set(ds.map(d=>weekOf(d.date)))].map(w=>ds.filter(d=>weekOf(d.date)===w)):ds.map(d=>[d]);
  const avg=(xs)=>xs.length?Math.round(10*xs.reduce((s,d)=>s+away(d).length,0)/xs.length)/10:0,abs=groups.map(avg),mx=Math.max(1,...abs);
  const pct=ls.length?Math.round(100*good/ls.length):100,ring=h('div','ring',h('b',0,pct+'%'));ring.style.setProperty('--p',pct);
  const chart=h('div','cols'+(groups.length>7?' tight':'')+(long&&groups.length>7?' weeks':''),groups.map((g,i)=>{const d=g[0];const b=h('i');b.style.height=Math.max(4,120*abs[i]/mx)+'px';return h('div',abs[i]===mx?'max':'',h('b',0,abs[i]),b,h('span',0,long?short(weekOf(d.date)):ds.length>7?D(d.date).getUTCDate():DAY[wd(d.date)]+"'"))}));
  const helped=top(count(ls.filter(l=>l.kind==='sub').flatMap(staffSubs)),5);
  const[classCard,noClass]=byClass(ds);
  return[h('div','when2',toggle(),period(ds)),h('div','kpis',h('section','card kpi',ring,h('span',0,`${good} מתוך ${ls.length} שיעורים שהמורה חסר/ה בהם קיבלו פתרון`)),h('section','card kpi',h('b','num no',cut.length),h('span',0,cut.length===1?'שיעור אחד בוטל':'שיעורים בוטלו')),h('section','card kpi',h('b','num',avg(ds)),h('span',0,'מורים חסרים יום מלא, בממוצע ליום'))),
    classCard,h('div','two',h('section','card',h('h2',0,'מי החליף/ה בהכי הרבה שיעורים'),helped.length?bars(helped,x=>x,'gold'):h('p','fine','אין')),h('section','card',h('h2',0,long?'מורים שחסרו יום מלא, ממוצע ליום בכל שבוע':'כמה מורים חסרו יום מלא'),chart)),
    S.tt.length&&ds.length>9?h('div','two',held(ds),rhythm(ds)):held(ds)||(ds.length>9?rhythm(ds):null),noClass]};
const byClass=(ds)=>{const m={},cut=ds.flatMap(d=>real(d).filter(l=>l.kind==='cancel').map(l=>({...l,date:d.date})));cut.forEach(l=>rooms(l).forEach(c=>(m[c]=m[c]||[]).push(l)));
  const all=[...new Set([...S.days.flatMap(d=>d.lessons.flatMap(classes)),...S.tt.flatMap(x=>classes({cls:x.c}))])],wide=Object.keys(m).filter(c=>!all.includes(c)).sort();
  const tile=(c,name)=>{const n=(m[c]||[]).length,b=btn(`cell ${n?'no':'yes'}${ui.room===c?' on':''}`,()=>set({room:ui.room===c?'':c}),h('b',0,name||c),h('small',0,n===1?'1 בוטל':`${n} בוטלו`));b.setAttribute('aria-pressed',ui.room===c);return b};
  const group=(xs)=>{const m={};xs.forEach(l=>{const k=l.date+l.absent;(m[k]=m[k]||{...l,hs:new Set()}).hs.add(l.hour)});return Object.values(m)};
  const detail=(c)=>h('ul','lines cuts',group(m[c]).map(l=>h('li',0,h('b',0,`${dayName(l.date)} ${short(l.date)}`),h('span',0,hoursOf([...l.hs].sort((a,b)=>a-b))),h('small',0,reason(l),l.group?`. כיתות ${l.group.join(', ')}`:''))));
  const more=all.includes(ui.room)?h('div','info',h('h3',0,`השיעורים שבוטלו לכיתה ${ui.room}`),m[ui.room]?detail(ui.room):h('p','fine','לא בוטלו שיעורים בתקופה הזו')):h('p','hint','לחיצה על כיתה מציגה מתי, ומי המורה שחסר/ה.');
  return[h('section','card',h('h2',0,'כמה שיעורים בוטלו לכל כיתה'),[...GR].map(g=>{const xs=all.filter(c=>c[0]===g).sort((a,b)=>a.slice(1)-b.slice(1));return xs.length?h('div','rooms',xs.map(c=>tile(c))):null}),more),
    wide.length?h('section','card',h('h2',0,'ביטולים בשיעורים משותפים'),h('p','hint lead','שיעורים של כמה כיתות יחד, למשל הקבצה או מגמה. הם לא נספרו בטבלת הכיתות.'),wide.map(c=>[h('h3',0,`${c}: ${many(m[c].length,'שיעור אחד בוטל','שיעורים בוטלו')}`),detail(c)])):null]};
const rhythm=(ds)=>{const m=[0,1,2,3,4].map(i=>{const xs=ds.filter(d=>wd(d.date)===i);return[`יום ${DAY[i]}'`,xs.length?Math.round(10*xs.reduce((s,d)=>s+away(d).length,0)/xs.length)/10:0]});
  return h('section','card',h('h2',0,'מורים שחסרו יום מלא, ממוצע לפי יום בשבוע'),bars(m,x=>x,'winebar'))};
const held=(ds)=>{if(!S.tt.length)return null;const m={};ds.forEach(d=>{const plan=S.tt.filter(x=>x.c&&x.d===wd(d.date)),gone=new Set();
    d.lessons.filter(l=>l.kind==='cancel').forEach(l=>{const at=plan.filter(x=>x.h===l.hour&&fits(l.cls,x.c)),own=at.filter(x=>x.t===l.absent);(own.length?own:l.cls.length===2?at:[]).forEach(x=>gone.add(x))});
    plan.forEach(x=>[['c',x.c],['s',x.s||'לא צוין']].forEach(([k,n])=>{const y=m[k+n]||(m[k+n]={k,n,all:0,lost:0});y.all++;if(gone.has(x))y.lost++}))});
  const list=(k)=>{const xs=Object.values(m).filter(x=>x.k===k).map(x=>[x.n,Math.floor(100*(x.all-x.lost)/x.all)]).sort((a,b)=>a[1]-b[1]).slice(0,6);return h('ul','bars greenbar',xs.map(r=>{const i=h('i');i.style.width=r[1]+'%';return h('li',0,h('span',0,r[0]),h('div',0,i),h('b',0,r[1]+'%'))}))};
  return h('section','card',h('h2',0,'אחוז השיעורים שהתקיימו'),h('h3',0,'כיתות'),list('c'),h('h3',0,'מקצועות'),list('s'))};

/* ---- teachers ---- */
const table=()=>{const m={},g=(n)=>m[n]||(m[n]={n,off:[],some:[],gave:[]});inSpan().forEach(d=>{const off=new Set(people(d,'absent'));off.forEach(n=>{const x=missed(d,n);g(n)[x.full?'off':'some'].push(x)});d.lessons.forEach(l=>{if(l.kind==='swap')return;if(l.kind==='sub')staffSubs(l).forEach(n=>g(n).gave.push({...l,date:d.date}))})});return m};
const staff=()=>{const m=table(),all=Object.values(m).sort((a,b)=>a.n.localeCompare(b.n,'he')),box=h('div','staff');if(ui.who&&!m[ui.who])all.unshift({n:ui.who,off:[],some:[],gave:[]});
  const head=h('div','person thead',h('span',0,'מורה'),h('span','n','ימי היעדרות מלאים'),h('span','n','שיעורים שהחליף/ה'));
  const fill=()=>{box.replaceChildren(head,...all.filter(t=>t.n.includes(ui.q.trim())).map(t=>{const on=ui.who===t.n,b=btn('person'+(on?' on':''),()=>{ui.who=on?'':t.n;fill()},h('b',0,t.n),h('span','n off'+(t.off.length?'':' zero'),t.off.length),h('span','n gave'+(t.gave.length?'':' zero'),t.gave.length));b.setAttribute('aria-expanded',on);
    return h('div',0,b,on?h('div','more',t.off.length?[h('h3',0,'ימי היעדרות מלאים'),h('ul','some',t.off.map(x=>h('li',0,`${dayName(x.date)} ${short(x.date)}`)))]:null,t.some.length?[h('h3',0,'חסר/ה בחלק מהיום, לא נספר'),h('ul','some',t.some.map(x=>h('li',0,h('b',0,`${dayName(x.date)} ${short(x.date)}`),' ',hoursText(x))))]:null,t.gave.length?[h('h3',0,'איפה החליף/ה'),h('ul','lines',t.gave.map(l=>h('li',0,h('b',0,room(l)),h('span',0,`${dayName(l.date)} ${short(l.date)}, שעה ${l.hour}`),h('small',0,reason(l)))))]:null,!t.off.length&&!t.some.length&&!t.gave.length?h('p',0,'אין רישומים בתקופה הזו'):null):null)}));if(box.children.length<2)box.append(h('p','fine','לא נמצא מורה בשם הזה'))};
  const q=h('input','search');q.type='search';q.placeholder='חיפוש מורה';q.setAttribute('aria-label','חיפוש מורה');q.value=ui.q;q.oninput=()=>{ui.q=q.value;fill()};fill();
  return[h('div','when2',toggle(),period(inSpan())),q,h('p','hint lead','נספר רק מי שחסר/ה יום מלא. '+(S.tt.length?'':'עד שיוזנו מערכות השעות, הזיהוי הוא לפי השעות בגאנט. ')+'לחיצה על שם מציגה תאריכים.'),box]};

/* ---- monthly report ---- */
const report=()=>{const ms=[...new Set(past().map(d=>d.date.slice(0,7)))].reverse(),mo=ms.includes(ui.month)?ui.month:ms[0];if(!mo)return[h('p','fine','אין עדיין נתונים')];
  const name=(m)=>`${MONTHS[+m.slice(5)-1]} ${m.slice(0,4)}`,ds=past().filter(d=>d.date.slice(0,7)===mo),ls=ds.flatMap(d=>real(d).map(l=>({...l,date:d.date}))),n=(k)=>ls.filter(l=>l.kind===k).length,m={},g=(x)=>m[x]||(m[x]=[x,0,0]);
  ds.forEach(d=>{const off=new Set(people(d,'absent'));off.forEach(x=>{const y=missed(d,x);g(x)[1]+=y.full?1:0});real(d).forEach(l=>{if(l.kind==='sub')staffSubs(l).forEach(n=>g(n)[2]++)})});
  const tb=(head,rows)=>h('table',0,h('thead',0,h('tr',0,head.map(x=>h('th',0,x)))),h('tbody',0,rows.map(r=>h('tr',0,r.map(c=>h('td',0,c))))));
  const sel=h('select','search');sel.setAttribute('aria-label','בחירת חודש');sel.append(...ms.map(x=>new Option(name(x),x)));sel.value=mo;sel.onchange=()=>set({month:sel.value});const cut=ls.filter(l=>l.kind==='cancel');
  return[h('div','bar2',sel,btn('btn',()=>window.print(),'הדפסה או שמירה'),btn('quiet',()=>ganttOpen(),'ניהול הגאנט')),h('section','card sheet',h('h2',0,`דוח חודשי, ${name(mo)}`),h('p',0,`${many(ds.length,'יום לימודים אחד','ימי לימודים')}. ב־${ls.length} שיעורים המורה הקבוע/ה לא היה/תה בכיתה: ל־${n('sub')} היה מחליף, ${n('split')} פוצלו או אוחדו, ${n('cancel')} בוטלו${n('open')?`, ${n('open')} בלי מחליף`:''}.`),
    h('h3',0,'מורים'),tb(['שם','ימי היעדרות מלאים','שיעורים שהחליף/ה'],Object.values(m).sort((a,b)=>a[0].localeCompare(b[0],'he'))),h('h3',0,'שיעורים שבוטלו'),cut.length?tb(['יום','שעה','כיתה','סיבה'],cut.map(l=>[`${dayName(l.date)} ${short(l.date)}`,l.hour,room(l),reason(l)])):h('p',0,'לא בוטלו שיעורים.'))]};

/* ---- frame ---- */
const fromTable=(tt,date,l)=>{if(classes(l).length)return{};const at=tt.filter(x=>x.t===l.absent&&x.d===wd(date)&&x.h===l.hour&&(!l.cls||x.c[0]===l.cls[0])),cs=[...new Set(at.map(x=>x.c))].sort();
  return!cs.length?{}:cs.length===1?{cls:cs[0]}:{cls:cs[0][0],subj:l.subj||at[0].s,group:cs}};
let drawn='';
const render=()=>{if(!S)return;document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('on',b.dataset.tab===ui.tab);b.dataset.tab===ui.tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current')});
  const y=S.sync||{},s=$('#sync');s.textContent=y.okAt?`עודכן ${new Date(y.okAt).toLocaleString('he-IL',{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'})}`:'';s.className=y.status==='failed'?'bad':'';if(y.status==='failed')s.textContent=`${y.note||'הקריאה האחרונה מהגאנט נכשלה'}. ${s.textContent}`;
  $('#main').replaceChildren(...{home,follow,staff,report}[ui.tab]().filter(Boolean));drawn=today()+clock();if(ui.jump){ui.jump=0;$('.person.on')?.scrollIntoView({block:'center'})}};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{set({tab:b.dataset.tab,who:''});scrollTo(0,0)});
setInterval(()=>{if(!S||document.hidden||drawn===today()+clock())return;if(!drawn.startsWith(today()))render();else{document.querySelectorAll('.now').forEach(e=>e.textContent=nowLine());drawn=today()+clock()}},15000);
window.dash={redraw:()=>render(),link:()=>S?.link,sync:()=>S?.sync,load:(x)=>{S={days:x.days.map(d=>({...d,lessons:d.lessons.map(l=>({...l,date:d.date,type:d.people.find(p=>p.name===l.absent)?.type,...fromTable(x.timetable||[],d.date,l)}))})).sort((a,b)=>a.date<b.date?-1:1),hours:{},sync:x.sync,tt:x.timetable||[],news:x.news,link:x.link,week:x.week};S.days.forEach(d=>people(d,'absent').forEach(n=>{const k=n+wd(d.date);d.lessons.forEach(l=>{if(l.absent===n&&l.kind!=='swap')(S.hours[k]=S.hours[k]||new Set()).add(l.hour)})}));if(!(ui.tab==='staff'&&document.activeElement?.matches('.search')))render()},clear:()=>{S=null;ui=fresh();$('#main').replaceChildren();$('#sync').textContent=''}};
})();
