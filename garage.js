// 走行の保管庫（Log Garage）。garage.html のほか、ログを読み込む3ページでも使う。
'use strict';
// 端末内の保存先：'gr:'+番号 に走行そのもの（racechrono.js の {name,b,rc}）、'gm:'+番号 に一覧用の要約を入れる。
// 要約：{id, name, abs, end, la, lo, best, bestN, avg, len, laps:[秒], crs:コース図の名前, more:['thr','rpm'], sig, out:書き出し済みか, at, car:車, drv:ドライバー（未設定なら空）, vid:付けた動画, carAt:これらを入れた時刻, cut:[番号]：周で分ける前の走行, alt:[{k,d}]：同じ走行の別のログの番号と、時刻の差（この走行の時刻 = 別のログの時刻 + d）}
const garage={
  busy:Promise.resolve(),
  // 続けて呼ばれても1つずつ処理する
  run(f){const p=this.busy.then(f);this.busy=p.catch(()=>{});return p},
  async list(){const z=await dbDo('readonly',s=>s.getAll(IDBKeyRange.bound('gm:','gm:\uffff')));const L=z?z.v.sort((a,b)=>a.abs-b.abs):[];for(const m of L)this.adopt(m);return L},
  get:id=>dbGet('gr:'+id),
  async put(m,rec,oldId){return !!await dbDo('readwrite',s=>{if(oldId&&oldId!==m.id){s.delete('gr:'+oldId);s.delete('gm:'+oldId)}if(rec)s.put(rec,'gr:'+m.id);return s.put(m,'gm:'+m.id)})},
  remove:id=>dbDo('readwrite',s=>{s.delete('gr:'+id);return s.delete('gm:'+id)}),
  // 走った場所の近く（約5km）にあるコース図の顔ぶれ。変わったらタイムを計算し直す
  sig(la,lo){const k=Math.cos(la*Math.PI/180),n=courses.list.filter(c=>{const p=c.kind==='pth'?c.data[0][0]:c.data[0];return Math.hypot((p[0]-lo)*k,p[1]-la)<.045});return hash(n.map(c=>c.id).sort().join()+JSON.stringify(courses.pref()))},
  sum(log){
    const n=log.t.length,avg=a=>a.reduce((x,y)=>x+y,0)/a.length,m={id:log.key,abs:log.abs,end:log.abs+log.t[n-1],la:avg(log.la),lo:avg(log.lo),best:null,bestN:0,avg:null,len:0,laps:[],crs:'',more:['thr','rpm'].filter(k=>log[k])};
    m.sig=this.sig(m.la,m.lo);
    try{const r=courses.resolve(log),o=build(log,r.crs),f=o.laps.filter(q=>q.T<=o.best.T*1.04);Object.assign(m,{la:o.la0,lo:o.lo0,best:o.best.T,bestN:o.best.n,avg:avg(f.map(q=>q.T)),len:o.len,laps:o.laps.map(q=>q.T),crs:r.crs.pthName||''})}catch(e){} // 周回がなくても、走行としては残す
    return m},
  // 時間帯が重なる2つの記録が、同じ車の同じ走行か
  same(a,la,b){
    if(!a.b&&!b.b)return false;if(!a.b)return !!syncRc(parseLog(b.b),a.rc.d);const x=parseLog(a.b);if(!b.b)return !!syncRc(x,b.rc.d);
    const y=parseLog(b.b),k=Math.cos(x.la[0]*Math.PI/180)*111320,s=Math.max(x.abs,y.abs),e=Math.min(x.abs+x.t[x.t.length-1],y.abs+y.t[y.t.length-1]);let d=0,n=0;
    for(let t=s;t<e;t+=(e-s)/200){const q=(l,c)=>lerpAt(l.t,l[c],t-l.abs),g=Math.hypot((q(x,'la')-q(y,'la'))*111320,(q(x,'lo')-q(y,'lo'))*k);if(isFinite(g)){d+=g;n++}}return n>50&&d/n<15},
  // 同じ走行の2つのログの、時刻の差（M の時刻 = A の時刻 + 結果）。A の時計のずれも含む
  gap(M,A){const t=A.t.map(x=>x+A.abs),s=syncRc(M,{ch:{},gps:{t,la:A.la,lo:A.lo,v:A.v}})||syncRc(M,{ch:{spd:{t,v:A.v}},gps:{t}});return A.abs-M.abs+(s?s.off:0)},
  // 別のログの番号で動画と同期してあれば、この走行に引き継ぐ。前に引き継いだものと同じなら何もしない
  adopt(m){for(const {k,d} of m.alt||[]){const v=this.synced(k)||this.before(k);if(!v)continue;const o=+LS.get('sync_'+v+'_'+k),g='got_'+m.id+'_'+k,now=v+'_'+o,was=LS.get(g);if(was===now||!isFinite(o))continue;
    if(was!=null||!this.synced(m.id)&&!this.before(m.id)){LS.set('sync_'+v+'_'+m.id,(o-d).toFixed(3));LS.set('logVid_'+m.id,v)}LS.set(g,now)}},
  // 走行を入れる。結果：'new'（追加）、'more'（すでにある走行に、足りないデータを足した）、'same'（すでにある）、null（保存できない）
  // tag：書き出したファイルに入っていた車。両方にあるときは、新しく入れたほうを残す
  keep(rec,out=false,tag={}){return this.run(async()=>{
    const log=openRec(rec).log,L=await this.list(),end=log.abs+log.t[log.t.length-1];
    // 周で分けた走行と、分ける前の走行を、両方は持たない。分ける前のものが来たら入れず、分けたものが来たら（別の端末からの書き出し）入れ替える
    if(L.some(m=>(m.cut||[]).includes(log.key)))return 'same';
    for(const m of (tag.cut||[]).length?[...L]:[])if(tag.cut.includes(m.id)){await this.remove(m.id);L.splice(L.indexOf(m),1)}
    let hit=L.find(m=>m.id===log.key),old=hit&&await this.get(hit.id);
    if(!old)for(const m of L){if(Math.min(end,m.end)-Math.max(log.abs,m.abs)<30)continue;const r=await this.get(m.id);if(r&&this.same(rec,log,r)){hit=m;old=r;break}}
    const car=(tag.carAt||0)>(old&&hit.carAt||0)?{car:tag.car,drv:tag.drv,...(tag.vid==null?{}:{vid:tag.vid,vlog:tag.vlog}),...(tag.set?{set:tag.set}:{}),carAt:tag.carAt}:{};if(tag.wx&&!(old&&hit.wx))car.wx=tag.wx;if((tag.cut||[]).length&&!old)car.cut=tag.cut;
    // 別の番号のログとして入ってきたら、番号を覚えておく
    const has=(l,k)=>l.some(a=>a.k===k);let alt=old&&hit.alt||[];
    let r=rec;if(old){const nb=!old.b&&rec.b,nr=rec.rc&&(!old.rc||old.rc.d.key!==rec.rc.d.key)&&(old.b||rec.b);if(!nb&&!nr){const add=log.key!==hit.id&&!has(alt,log.key);if(add)alt=[...alt,{k:log.key,d:this.gap(openRec(old).log,log)}];if((car.carAt||car.wx||add)&&!await this.put({...hit,...car,alt}))return null;return 'same'}r=old.b?{...old,rc:rec.rc}:{...rec,rc:rec.rc||old.rc}}
    const M=old?openRec(r).log:log;
    if(old&&M.key!==hit.id){const d=this.gap(M,openRec(old).log);alt=[...alt.map(a=>({k:a.k,d:a.d+d})),{k:hit.id,d}]}
    if(M.key!==log.key&&!has(alt,log.key))alt=[...alt,{k:log.key,d:this.gap(M,log)}];
    alt=this.rcAlt(r,M,alt);
    const m={...(old?hit:{}),...this.sum(M),alt,name:r.name||r.rc.name,out,at:Date.now(),...car};
    return await this.put(m,r,old&&hit.id)?(old?'more':'new'):null})},
  // 組にしてある RaceChrono を単独で開いたときの番号
  rcAlt(r,M,alt){if(r.b&&r.rc&&!alt.some(a=>a.k===r.rc.d.key))try{return [...alt,{k:r.rc.d.key,d:this.gap(M,rcLog(r.rc.d))}]}catch(e){}return alt},
  // この仕組みができる前に入れた走行にも、番号を覚えさせる
  async link(){for(const m of await this.list())if(!m.alt)await this.run(async()=>{const r=await this.get(m.id),n=await dbGet('gm:'+m.id);if(r&&n)await this.put({...n,alt:this.rcAlt(r,openRec(r).log,[])})});
    const L=await this.list();for(const k of ['log','duoA','duoB']){const r=await dbGet(k);if(!r)continue;const id=openRec(r).log.key;if(!L.some(m=>m.id===id||(m.alt||[]).some(a=>a.k===id))&&(this.synced(id)||this.before(id)||LS.get('pair_'+id)))await this.keep(r)}},
  // コース図が増えたり選び直されたりした走行だけ、タイムを計算し直す
  async refresh(step){for(const m of await this.list())if(m.sig!==this.sig(m.la,m.lo))await this.run(async()=>{const r=await this.get(m.id);if(!r)return;const n={...(await dbGet('gm:'+m.id)||m),...this.sum(openRec(r).log)};if(n.sig!==this.sig(n.la,n.lo))n.sig=this.sig(n.la,n.lo);n.id=m.id;await this.put(n);if(step)step()})},
  // 1本に何人かの走りが入った走行を、周で分ける。S：[{from:始まりの周, drv}]。結果：元に戻すためのもの、保存できなければ null
  split(id,S){return this.run(async()=>{
    const r=await this.get(id),m=await dbGet('gm:'+id);if(!r||!m)return null;const log=openRec(r).log,q=build(log,courses.resolve(log).crs).laps,P=[],end=log.t[log.t.length-1];
    // 計測線を通った瞬間がどちらにも入るように、境目の前後2秒は両方に入れる
    for(let i=0;i<S.length;i++){const a=i?q[S[i].from-1].s-2:0,b=i<S.length-1?q[S[i+1].from-1].s+2:end,no='（'+(i+1)+'/'+S.length+'）',n={name:(r.name||r.rc.name)+no};
      if(r.b)n.b=cutBon4(r.b,a,b);if(r.rc)n.rc={name:r.rc.name+(r.b?'':no),d:cutRc(r.rc.d,log.abs+a-(r.b?20:0),log.abs+b+(r.b?20:0))};
      const l=openRec(n).log,d=l.abs-log.abs,M={...m,...this.sum(l),name:n.name,drv:S[i].drv,cut:[...(m.cut||[]),id],alt:[...(m.alt||[]).map(x=>({k:x.k,d:x.d-d})),{k:id,d:-d}],out:false,at:Date.now(),carAt:Date.now()};delete M.dg;P.push([M,n])}
    return await dbDo('readwrite',s=>{s.delete('gr:'+id);s.delete('gm:'+id);let z;for(const [M,n] of P){s.put(n,'gr:'+M.id);z=s.put(M,'gm:'+M.id)}return z})?{ids:P.map(p=>p[0].id),r,m}:null})},
  unsplit({ids,r,m}){return this.run(async()=>!!await dbDo('readwrite',s=>{for(const i of ids){s.delete('gr:'+i);s.delete('gm:'+i)}s.put(r,'gr:'+m.id);return s.put(m,'gm:'+m.id)}))},
  // 走行に車を付ける
  setCar(ids,car){return this.run(async()=>{let ok=true;for(const id of ids){const m=await dbGet('gm:'+id);if(m&&(m.car||'')!==car)ok=await this.put({...m,car,carAt:Date.now(),out:false})&&ok}return ok})},
  // 空気圧と減衰のメモ、当日の天気
  setNote(id,set){return this.run(async()=>{const m=await dbGet('gm:'+id);return m?this.put({...m,set,carAt:Date.now(),out:false}):false})},
  setWx(id,wx){return this.run(async()=>{const m=await dbGet('gm:'+id);return m?this.put({...m,wx}):false})},
  setDg(id,dg){return this.run(async()=>{const m=await dbGet('gm:'+id);return m?this.put({...m,dg}):false})}, // トップページ用の、コーナーごとの集計
  // 車・ドライバー・動画を付ける。vid を渡さなければ、動画は変えない
  setInfo(id,{car,drv,vid}){return this.run(async()=>{const m=await dbGet('gm:'+id);if(!m)return false;return this.put({...m,car,drv,...(vid==null?{}:{vid,vlog:this.known(m)||'-'}),carAt:Date.now(),out:false})})},
  // Log Player などで同期した動画
  synced(id){const v=LS.get('logVid_'+id);return /^[\w-]{11}$/.test(v||'')&&LS.get('sync_'+v+'_'+id)?v:''},
  // その走行の動画。手で付けたもの（vid）を使い、そのあと別の動画と同期したら（vlog と違うなら）、同期したほうを使う
  video(m){const s=this.known(m),w=m.vlog==='-'?'':m.vlog;return m.vid!=null&&(w===s||!m.vlog&&!this.synced(m.id))?m.vid:s},
  // 'logVid_' を記録する前（2026-12-28 より前）に同期した動画。複数あれば、最後に Log Player で開いた動画を優先する
  before(id){let l=[];try{l=Object.keys(localStorage).filter(k=>k.startsWith('sync_')&&k.slice(16)==='_'+id).map(k=>k.slice(5,16))}catch(e){}const u=ytId(LS.get('logUrl')||'');return u&&l.includes(u.id)?u.id:l[l.length-1]||''},
  // その走行の動画としてわかっているもの：同期した動画、なければ Log Player で一緒に開いた動画（'pair_'。まだ同期していない）
  known(m){return this.synced(m.id)||this.before(m.id)||[m.id,...(m.alt||[]).map(a=>a.k)].map(k=>LS.get('pair_'+k)).find(v=>/^[\w-]{11}$/.test(v||''))||''}};

// 一度入れた車の一覧（新しく使った順）。どの走行にも付いていない車は出さない
const garageCars=list=>{const c=new Map();for(const m of list)if(m.car)c.set(m.car,Math.max(c.get(m.car)||0,m.carAt||0));return [...c].sort((a,b)=>b[1]-a[1]).map(q=>q[0])};
// 全角・半角や大文字・小文字だけが違う名前は、すでにある車と同じとみなす
const carName=(s,cars)=>{const n=x=>x.normalize('NFKC').toLowerCase().replace(/\s+/g,'');s=s.trim().slice(0,40);return cars.find(c=>n(c)===n(s))||s};

// ===== コース分け：走った場所が近く、1周の長さがほぼ同じ走行を、同じコースとみなす =====
const garageNames=()=>{try{const a=JSON.parse(LS.get('garageNames')||'[]');return Array.isArray(a)?a.filter(n=>n&&typeof n.n==='string'&&isFinite(n.la)&&isFinite(n.lo)&&isFinite(n.len)):[]}catch(e){return []}};
const sameCourse=(a,b)=>Math.hypot((a.la-b.la)*111320,(a.lo-b.lo)*111320*Math.cos(a.la*Math.PI/180))<900&&(!a.len||!b.len||Math.abs(a.len/b.len-1)<.07);
const fileCourse=s=>s.replace(/\.[^.]+$/,'').replace(/^cd_/i,'').replace(/_DS\d$/i,'').replace(/_/g,' ').trim();
function garageGroups(list){
  const G=[];for(const m of [...list].sort((a,b)=>(b.len>0)-(a.len>0)||a.abs-b.abs)){const g=G.find(g=>sameCourse(g,m));g?g.runs.push(m):G.push({la:m.la,lo:m.lo,len:m.len,runs:[m]})}
  for(const g of G){g.runs.sort((a,b)=>b.abs-a.abs);const n=garageNames().find(n=>sameCourse(n,g)),c=g.runs.find(m=>m.crs);g.name=n?n.n:c?fileCourse(c.crs):''}
  return G.sort((a,b)=>b.runs[0].abs-a.runs[0].abs)}

const GARAGE_ME='自分';
// ===== 走行の一覧を作る =====
// 1つの走行：{m:ログの要約（なければ null）, v:動画ID（なければ空）, q:動画の記録, abs, best, car, drv, mine:自分の走行か, out}
function garageEntries(L){
  for(const id of videos.ids('marks_'))if(!videos.get(id))videos.keep(id); // 一覧ができる前に基準点を付けた動画
  const used=new Set(),R=L.map(m=>{const v=garage.video(m),q=v?videos.get(v)||{}:{},drv=m.drv||q.drv||'';if(v)used.add(v);return {m,v,q,abs:m.abs,best:m.best,car:m.car||q.car||'',drv,mine:!drv||drv===GARAGE_ME,out:m.out&&q.out!==false}});
  for(const v of videos.ids('vid_'))if(!used.has(v)){const q=videos.get(v)||{},k=videos.marks(v),T=k.slice(1).map((t,i)=>t-k[i]);
    // ログがない動画は、人の走行かもしれないので、ドライバーが「自分」のときだけ自己ベストに数える
    R.push({m:null,v,q,n:k.length,abs:q.date?new Date(q.date+'T00:00').getTime()/1000:null,best:T.length>1?Math.min(...T):null,car:q.car||'',drv:q.drv||'',mine:q.drv===GARAGE_ME,out:!!q.out})}
  return R}
// ログは走った場所で、動画だけの走行はコースの名前で、同じコースにまとめる
function garageCourses(E){
  const Z=garageGroups(E.filter(e=>e.m).map(e=>e.m)).map(g=>({...g,k:String(g.runs[g.runs.length-1].id),E:E.filter(e=>g.runs.includes(e.m))}));
  for(const e of E)if(!e.m){const n=e.q.crs||'';let g=Z.find(g=>n?g.name===n:g.none);if(!g)Z.push(g={name:n,none:!n,k:'v:'+n,E:[]});g.E.push(e)}
  for(const g of Z)g.E.sort((a,b)=>(b.abs||0)-(a.abs||0));
  return Z.sort((a,b)=>!!a.none-!!b.none||(b.E[0].abs||0)-(a.E[0].abs||0))}

// 「保存済みから選ぶ」の中身を、コースごとに作る。vid：動画の付いた走行だけにして、値を動画IDにする（ふつうは 'gr:'+走行の番号）
async function garageOptions(vid){
  return garageCourses(garageEntries(await garage.list()).filter(e=>vid?e.v:e.m)).map(g=>{const o=el('optgroup');o.label=g.none?'コース未設定':g.name||'名前のないコース';
    o.append(...g.E.map(e=>{const w=new Date((e.abs||0)*1000);return new Option([e.abs==null?'日付なし':w.getFullYear()+'/'+md(e.abs)+(e.m?' '+hm(e.abs):''),e.best?lapTm(e.best):'',e.car,e.mine?'':e.drv,e.m?'':e.q.t||e.v].filter(Boolean).join('　'),e.m&&!vid?'gr:'+e.m.id:e.v)}));return o})}
// 選ぶ欄に入れる。選べるものがなければ、欄ごと隠す
async function savedList(sel,label,vid){const g=await garageOptions(vid);sel.replaceChildren(new Option(label,''),...g);sel.hidden=!g.length}

// ===== 書き出しと読み込み =====
// 形式：'LGARAGE1'、見出しの長さ（4バイト）、見出し（JSON）、数字の並びとログの中身。全体を gzip で縮める
const MAGIC='LGARAGE1',keepKey=k=>/^(sync_[\w-]{11}_[\w.]+|(logVid|pair)_[\w.]+|(marks|laps|vid)_[\w-]{11})$/.test(k);
async function garageExport(step){
  const parts=[];let at=0;const bin=b=>{parts.push(new Blob([b]));const r=[at,b.byteLength];at+=b.byteLength;return r};
  const nums=x=>Array.isArray(x)&&x.length>8&&x.every(v=>typeof v==='number')?{$n:bin(new Float64Array(x).buffer)}:Array.isArray(x)?x.map(nums):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,nums(v)])):x;
  const L=await garage.list(),runs=[],ids=[];for(const m of L){const r=await garage.get(m.id);if(!r)continue;runs.push({name:r.name,car:m.car||'',drv:m.drv||'',vid:m.vid,vlog:m.vlog,set:m.set,wx:m.wx,cut:m.cut,carAt:m.carAt||0,b:r.b?bin(r.b):null,rc:r.rc?{name:r.rc.name,d:nums(r.rc.d)}:null});ids.push(m.id);if(step)step(runs.length,L.length)}
  const ls={};try{for(const k of Object.keys(localStorage))if(keepKey(k))ls[k]=localStorage.getItem(k)}catch(e){}
  const head=new TextEncoder().encode(JSON.stringify({v:1,at:Date.now(),runs,courses:courses.list.map(({kind,name,data})=>({kind,name,data})),corners:LS.get('corners'),names:garageNames(),goals:goalAll(),todos:todoAll(),memos:memoAll(),ls}));
  let f=new Blob([MAGIC,new Uint32Array([head.length]),head,...parts]);
  if('CompressionStream'in window)f=await new Response(f.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const w=new Date(),p=n=>String(n).padStart(2,'0');return {file:new File([f],'LogGarage_'+w.getFullYear()+p(w.getMonth()+1)+p(w.getDate())+'.garage',{type:'application/octet-stream'}),ids}}
async function garageOut(ids){for(const id of videos.ids('vid_')){const o=videos.get(id);if(o&&!o.out)videos.set(id,{...o,out:true})}
  for(const m of await garage.list())if(ids.includes(m.id)&&!m.out)await garage.put({...m,out:true})}
// 書き出したファイルなら中身を返す。違うファイルなら null
async function garageRead(b){
  let u=new Uint8Array(b,0,Math.min(12,b.byteLength));if(u[0]===0x1f&&u[1]===0x8b){b=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();u=new Uint8Array(b,0,Math.min(12,b.byteLength))}
  if(b.byteLength<12||new TextDecoder().decode(u.subarray(0,8))!==MAGIC)return null;
  const n=new DataView(b).getUint32(8,true),h=JSON.parse(new TextDecoder().decode(new Uint8Array(b,12,n)));if(h.v!==1)throw 'このファイルは新しい版で書き出されています。ページを開き直してから、もう一度試してください。';
  const cut=([a,l])=>b.slice(12+n+a,12+n+a+l),nums=x=>Array.isArray(x)?x.map(nums):x&&typeof x==='object'?x.$n?Array.from(new Float64Array(cut(x.$n))):Object.fromEntries(Object.entries(x).map(([k,v])=>[k,nums(v)])):x;
  return {h,run:r=>({...(r.b?{name:String(r.name),b:cut(r.b)}:{}),...(r.rc?{rc:{name:String(r.rc.name),d:nums(r.rc.d)}}:{})})}}
// 今あるデータに足す。すでにあるものは変えない
async function garageImport({h,run},step){
  const n={new:0,more:0,same:0,bad:0},pt=p=>Array.isArray(p)&&p.length>1&&isFinite(p[0])&&isFinite(p[1]);
  const c=(h.courses||[]).filter(c=>KIND[c.kind]&&Array.isArray(c.data)&&(c.kind==='pth'?c.data.length&&c.data.every(l=>l.length>1&&l.every(pt)):c.data.length===2&&c.data.every(pt))&&!courses.has(courseId(c.data)));if(c.length)await courses.add(c.map(c=>({kind:c.kind,name:String(c.name),data:c.data})));
  // 動画：情報も基準点も、後から直したほうを残す
  const S=h.ls||{},added=[],isVid=x=>typeof x==='string'&&/^[\w-]{11}$/.test(x),str=(x,m)=>typeof x==='string'?x.slice(0,m):'',num=x=>typeof x==='number'&&isFinite(x)?x:0;for(const k of Object.keys(S)){if(!/^vid_[\w-]{11}$/.test(k))continue;let q;try{q=JSON.parse(S[k])}catch(e){}if(!q||typeof q!=='object')continue;
    const id=k.slice(4),o=videos.get(id),c={t:str(q.t,200),ch:str(q.ch,100),date:/^\d{4}-\d\d-\d\d$/.test(q.date)?q.date:'',crs:str(q.crs,40),car:str(q.car,40),drv:str(q.drv,40),at:num(q.at),ed:num(q.ed),mk:num(q.mk)};
    const info=!o||c.ed>num(o.ed),mk=!o||c.mk>num(o.mk);if(!o)added.push(id);if(!info&&!mk)continue;
    if(mk)for(const x of ['marks_','laps_'])if(typeof S[x+id]==='string')LS.set(x+id,S[x+id]);
    if(!videos.set(id,{...(info?{...c,t:c.t||o&&o.t||''}:o),mk:mk?c.mk:o.mk,out:o?!!o.out:true}))throw NOT_SAVED}
  for(const [k,v] of Object.entries(S))if(keepKey(k)&&typeof v==='string'&&LS.get(k)==null)LS.set(k,v);
  const far=(l,x)=>!l.some(q=>Math.hypot((q.la-x.la)*111320,(q.lo-x.lo)*111320*Math.cos(x.la*Math.PI/180))<40);
  try{const l=JSON.parse(LS.get('corners')||'[]'),a=JSON.parse(h.corners||'[]').filter(q=>q&&typeof q.n==='string'&&isFinite(q.la)&&isFinite(q.lo)&&far(l,q));if(a.length)LS.set('corners',JSON.stringify([...l,...a]))}catch(e){}
  const l=garageNames(),a=(h.names||[]).filter(q=>q&&typeof q.n==='string'&&!l.some(x=>sameCourse(x,q)));if(a.length)LS.set('garageNames',JSON.stringify([...l,...a]));
  // 目標：コースと車ごとに、後から直したほうを残す
  if(Array.isArray(h.goals)){const L=goalAll(),pos=p=>Array.isArray(p)&&p.length===2&&p.every(x=>typeof x==='number'&&isFinite(x));for(const g of h.goals){if(!g||![g.la,g.lo,g.len].every(isFinite)||!Array.isArray(g.items))continue;const k=L.findIndex(x=>x.car===str(g.car,40)&&sameCourse(x,g));if(k>=0&&num(L[k].ed)>=num(g.ed))continue;if(k>=0)L.splice(k,1);
      L.push({la:+g.la,lo:+g.lo,len:+g.len,car:str(g.car,40),ed:num(g.ed),items:g.items.filter(q=>q&&['low','at','brk','on'].includes(q.k)&&pos(q.c)&&pos(q.p)).slice(0,GOAL_MAX).map(q=>({id:str(q.id,20),n:str(q.n,60),k:q.k,v:num(q.v),u:num(q.u),d:num(q.d),w:str(q.w,40),c:q.c,p:q.p,abs:num(q.abs)}))})}LS.set('goals',JSON.stringify(L))}
  // 自分で書いた目標：後から直したほうを残す
  if(Array.isArray(h.todos)){const T=todoAll();for(const t of h.todos){if(!t||typeof t.id!=='string'||typeof t.n!=='string')continue;const o=T.findIndex(x=>x.id===t.id);if(o>=0&&num(T[o].ed)>=num(t.ed))continue;
    const v={id:str(t.id,20),n:str(t.n,TODO_LEN),ed:num(t.ed),ok:num(t.ok),...([t.la,t.lo,t.len].every(x=>typeof x==='number'&&isFinite(x))?{la:t.la,lo:t.lo,len:t.len}:{})};o<0?T.push(v):T[o]=v}todoSet(T)}
  // メモ：後から直したほうを残す
  if(Array.isArray(h.memos)){const H=memoAll();for(const m of h.memos){if(!m||typeof m.id!=='string'||typeof m.n!=='string'||!(pt(m.c)||isVid(m.vid)))continue;const o=H.find(x=>x.id===m.id);if(o&&num(o.ed)>=num(m.ed))continue;
    memoPut({id:str(m.id,20),n:str(m.n,MEMO_LEN),ed:num(m.ed),abs:num(m.abs),run:str(m.run,40),lap:num(m.lap),own:m.own===true,...(m.k==='sec'&&pt(m.c)?{k:'sec',...(Array.isArray(m.ln)&&m.ln.length===2&&m.ln.every(pt)?{ln:m.ln.map(p=>[+p[0],+p[1]])}:{})}:{}),...(pt(m.c)?{c:[+m.c[0],+m.c[1]],h:typeof m.h==='number'?m.h:null}:{}),...(isVid(m.vid)?{vid:m.vid,t:num(m.t)}:{})})}}
  let i=0;for(const r of h.runs){let s='bad';try{s=await garage.keep(run(r),true,{car:str(r.car,40),drv:str(r.drv,40),...(r.vid===''||isVid(r.vid)?{vid:r.vid,vlog:isVid(r.vlog)||r.vlog==='-'?r.vlog:''}:{}),...(r.set&&typeof r.set==='object'?{set:Object.fromEntries(['pf','pr','df','dr'].map(k=>[k,str(r.set[k],20)]))}:{}),...(r.wx&&typeof r.wx.t==='number'?{wx:{t:r.wx.t,c:num(r.wx.c)}}:{}),cut:(Array.isArray(r.cut)?r.cut:[]).filter(k=>typeof k==='string'&&/^[\w.]{1,40}$/.test(k)),carAt:num(r.carAt)})}catch(e){}if(s===null)throw NOT_SAVED;n[s]++;if(step)step(++i,h.runs.length);await new Promise(q=>setTimeout(q))}
  const used=new Set((await garage.list()).map(m=>garage.video(m)));n.vid=added.filter(id=>!used.has(id)).length; // 走行に付いている動画は、走行として数える
  return n}
// ほかのページで読み込んだログを、表示を待たせずに保管庫にも入れる
const toGarage=(rec,say)=>new Promise(q=>setTimeout(q,300)).then(()=>garage.keep(rec)).then(r=>{if(r===null)say('この走行のLog Garageへの保存ができませんでした。端末の空き容量を確認してください。')},()=>{});
