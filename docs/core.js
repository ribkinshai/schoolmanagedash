/* Small runtime: calculations, drawings and filters over the loaded data. */
(()=>{
const raw={days:[],sync:[],timetable:[]},calcs={},draws={},subs=[],start={period:'',teacher:'',day:'',report:''};
let params={...start},cache={},ready=false;
const data=(id)=>{
  if(id in raw)return{status:ready?'ok':'loading',data:raw[id]};
  if(!ready)return{status:'loading',data:null};
  return{status:'ok',data:cache[id]??=calcs[id].fn(...calcs[id].inputs.map(k=>data(k).data))};
};
const run=()=>{cache={};subs.forEach(f=>f());document.querySelectorAll('[data-draw]').forEach(e=>draws[e.dataset.draw](e))};
window.dash={data,params:()=>params,setParams:(p)=>{Object.assign(params,p);run()},onData:(f)=>subs.push(f),calc:(id,c)=>{calcs[id]=c},draw:(n,f)=>{if(f)draws[n]=f;else document.querySelectorAll(`[data-draw="${n}"]`).forEach(draws[n])},
  load:(s)=>{raw.days=s.days;raw.sync=[s.sync];raw.timetable=s.timetable||[];ready=true;run()},clear:()=>{raw.days=[];raw.sync=[];raw.timetable=[];params={...start};run()}};
window.d3={range:(a,b)=>Array.from({length:b-a},(_,i)=>a+i),max:(a,f)=>Math.max(...a.map(f)),
  groups:(a,f)=>[...a.reduce((m,x)=>{const k=f(x);m.has(k)?m.get(k).push(x):m.set(k,[x]);return m},new Map())]};
})();
