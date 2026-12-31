// 目標カード、走行ごとの空気圧・減衰のメモ、当日の天気。day.html と garage.html で使う。
'use strict';
// ===== 目標：コースと車ごとに3つまで =====
// 'goals' に [{la,lo,len,car,ed,abs:もとの走行の時刻,items:[…]}]。items：{id, n:コーナーの名前, k:種類, v:目標の値, u:いつもの値, d:縮める距離, w:場所の言葉, c:[経度,緯度]コーナーの位置, p:[経度,緯度]見る地点, abs}
// k … low：一番遅い所の車速、at：ある地点の車速、brk：減速を始める位置、on：アクセルを半分まで開ける位置
const GOAL_MAX=3;
const goalAll=()=>{try{const a=JSON.parse(LS.get('goals')||'[]');return Array.isArray(a)?a.filter(g=>g&&isFinite(g.la)&&isFinite(g.lo)&&isFinite(g.len)&&Array.isArray(g.items)):[]}catch(e){return []}};
const goalPlace=o=>({la:o.la0,lo:o.lo0,len:o.len});
const goalRec=(pl,car)=>{const L=goalAll().filter(g=>sameCourse(g,pl));return L.find(g=>g.car===(car||''))||null};
function goalSave(pl,car,items){const L=goalAll().filter(g=>!(sameCourse(g,pl)&&g.car===(car||'')));L.push({la:pl.la,lo:pl.lo,len:pl.len,car:car||'',ed:Date.now(),items});LS.set('goals',JSON.stringify(L));return goalAll().length===L.length}
const goalGeo=(o,m)=>{const r=o.ref[clamp(Math.round(m),0,o.ref.length-1)];return [o.lo0+r[0]/o.kx,o.la0+r[1]/o.ky]};
// 緯度・経度から、このログでの計測線からの距離。40mより離れていれば null
function goalM(o,p){const x=(p[0]-o.lo0)*o.kx,y=(p[1]-o.la0)*o.ky;let b=1e9,m=0;o.ref.forEach((r,i)=>{const e=(r[0]-x)**2+(r[1]-y)**2;if(e<b){b=e;m=i}});return b<1600?m:null}
const goalOf=(o,r,name,abs)=>({id:Date.now().toString(36)+r.i,n:name,k:r.tip.k,v:Math.round(r.tip.v),u:Math.round(r.tip.u),d:r.tip.d||0,w:r.tip.w||'',c:goalGeo(o,r.c.m),p:goalGeo(o,r.tip.m),abs});
const goalFar=(a,b)=>Math.hypot((a[0]-b[0])*Math.cos(a[1]*Math.PI/180),a[1]-b[1])*111320;
// 同じコーナーの目標か。名前はあとから変わるので、番号と場所で見る
const goalSame=(g,i,c)=>parseInt(g.n)===i+1&&goalFar(g.c,c)<80;
// 出すときのコーナーの名前。目標を決めたあとに付けた名前や変えた名前も反映する
const goalName=g=>{const n=cornerNames().map(n=>[goalFar(g.c,[n.lo,n.la]),n.n]).sort((a,b)=>a[0]-b[0])[0];return g.n.replace(/（.*$/,'')+(n&&n[0]<40?'（'+n[1]+'）':'')};
const goalText=g=>g.k==='brk'?'減速を約'+g.d+'m遅らせる':g.k==='on'?'アクセルを約'+g.d+'m早く開ける':(g.w?g.w+' ':'')+g.v+'km/h 以上';
const goalWas=g=>g.k==='low'||g.k==='at'?'前はいつも'+g.u+'km/h':'前はいつも計測線から'+g.u+'mあたり';
// 速い周（F）のうち何周でできたか。半分以上なら達成。このログで場所が見つからなければ null
function goalJudge(o,cs,F,g){
  const cm=goalM(o,g.c),pm=goalM(o,g.p);if(cm==null||pm==null)return null;const c=cs.find(c=>cm>=c.a&&cm<=c.b);if(!c||!F.length)return null;
  const V=F.map(q=>{if(g.k==='at')return pick(q.p,'m',pm).v;const p=part(q,c,o.len);return g.k==='low'?p.low.v:g.k==='brk'?p.brk:exitPart(p,c).on}).filter(v=>v!=null);
  const ok=v=>g.k==='brk'?v>=pm-3:g.k==='on'?v<=pm+3:v>=g.v-.5,hit=V.filter(ok).length,best=V.length?(g.k==='on'?Math.min(...V):Math.max(...V)):null,kmh=g.k==='low'||g.k==='at';
  return {hit,n:F.length,done:hit*2>=F.length,best,near:best==null?'':hit?F.length+'周のうち'+hit+'周でできた'+(kmh?'。最高'+Math.round(best)+'km/h':''):kmh?'あと'+Math.max(1,Math.round(g.v-best))+'km/h。最高'+Math.round(best)+'km/h':'あと約'+Math.max(5,Math.round(Math.abs(best-pm)/5)*5)+'m'}}

// 走る前に見るカード。押すと大きく出て、数字を直したり外したりできる
function goalCard(rec,changed){
  if(!rec||!rec.items.length)return null;const b=el('button','','goalC');b.append(el('span','次の目標'+(rec.car?'（'+rec.car+'）':''),'small'));for(const g of rec.items){const s=el('span');s.append(el('b',goalName(g)),'　'+goalText(g));b.append(s)}b.onclick=()=>goalShow(rec,changed);return b}
function goalShow(rec,changed){
  const g=el('dialog');g.id='goalD';g.setAttribute('aria-labelledby','goalH');const h=el('h2','次の目標'+(rec.car?'（'+rec.car+'）':''));h.id='goalH';const L=el('div');
  const save=()=>{goalSave(rec,rec.car,rec.items);changed()},list=()=>{L.replaceChildren(...rec.items.map(q=>{
    const d=el('div','','goalI'),t=el('div','','goalT'),w=el('div','','row'),x=el('button','外す');t.append(el('span',goalName(q)),el('b',goalText(q)),el('span',goalWas(q),'small'));
    if(q.k==='low'||q.k==='at')for(const [n,a] of [['−1',-1],['＋1',1]]){const b=el('button',n);b.setAttribute('aria-label',goalName(q)+'の目標を'+n+'km/h');b.onclick=()=>{q.v=clamp(q.v+a,10,350);save();list()};w.append(b)}
    x.setAttribute('aria-label',goalName(q)+'の目標を外す');x.onclick=()=>{rec.items=rec.items.filter(y=>y!==q);save();rec.items.length?list():g.close()};w.append(x);d.append(t,w);return d}))};
  const e=el('div','','row'),c=el('button','閉じる','pri');e.style.cssText='justify-content:flex-end;margin-top:12px';c.id='goalX';c.onclick=()=>g.close();e.append(c);list();g.append(h,L,e);g.onclose=()=>g.remove();document.body.append(g);g.showModal()}

// ===== 空気圧と減衰のメモ =====
// 減衰は「何段戻し」で持つ。0段戻しが一番硬く、20段戻しが一番柔らかい
const SETS=[['pf','空気圧 前'],['pr','空気圧 後'],['df','減衰 前'],['dr','減衰 後']];
const setText=s=>s?[s.pf||s.pr?'空気圧 '+(s.pf||'–')+'/'+(s.pr||'–'):'',s.df||s.dr?'減衰 '+(s.df||'–')+'/'+(s.dr||'–')+'段戻し':''].filter(Boolean).join('・'):'';
// 入力欄。prev：前の走行のメモ（薄く出し、「前回と同じ」で入れられる）。入れたらすぐ保存する
function setBox(m,prev){
  const d=el('div','','setB'),G=el('div','','setG'),I={},st=el('span','','small'),now=m.set||{};st.setAttribute('role','status');
  const save=async()=>{const s=Object.fromEntries(SETS.map(([k])=>[k,I[k].value.trim()]));if(SETS.every(([k])=>s[k]===((m.set||{})[k]||'')))return;m.set=s;st.textContent=await garage.setNote(m.id,s)?'保存しました':'保存できませんでした'};
  for(const [k,n] of SETS){const l=el('label',n),damp=k[0]==='d',i=I[k]=el(damp?'select':'input'),old=prev&&prev[k]||'';
    if(damp){const z=[...Array(21).keys()].map(String);for(const v of [now[k],old])if(v&&!z.includes(v))z.push(v); // 前に自由に入れた値も残す
      i.append(new Option(old?'前回 '+old+'段戻し':'未入力',''),...z.map(v=>new Option(v+'段戻し'+(v==='0'?' 硬':v==='20'?' 柔':''),v)))}
    else{i.type='text';i.inputMode='decimal';i.maxLength=20;i.autocomplete='off';i.placeholder=old}
    i.value=now[k]||'';i.setAttribute('aria-label',n);i.onchange=save;l.append(i);G.append(l)}
  d.append(G);const w=el('div','','row');if(prev&&setText(prev)&&!setText(now)){const b=el('button','前回と同じ');b.onclick=()=>{for(const [k] of SETS)I[k].value=prev[k]||'';save();b.remove()};w.append(b)}w.append(st);d.append(w);return d}
// 同じ車の、1つ前の走行のメモ
const prevSet=(E,e)=>{const p=E.filter(x=>x.m&&x.abs<e.abs&&x.car===e.car&&setText(x.m.set)).sort((a,b)=>b.abs-a.abs)[0];return p?p.m.set:null};

// ===== 当日の天気（Open-Meteo）=====
// 送るのは、約1kmに丸めた位置と日付だけ。観測ではなく、その場所・その時刻の推定値
const WXN=c=>c===0?'快晴':c===1?'晴れ':c===2?'晴れ時々くもり':c===3?'くもり':c===45||c===48?'霧':c>=51&&c<=57?'霧雨':c>=61&&c<=67?'雨':c>=71&&c<=77||c===85||c===86?'雪':c>=80&&c<=82?'にわか雨':c>=95?'雷雨':'';
const wxText=w=>w?[WXN(w.c),Math.round(w.t)+'℃'].filter(Boolean).join(' '):'';
const wxCredit=()=>{const a=el('a','天気：Open-Meteo.com');a.href='https://open-meteo.com/';a.target='_blank';a.rel='noopener';return a};
let wxBusy=null;
// まだ天気のない走行の分を調べる。1つでも入ったら true。圏外や、まだ出ていないときは、次に開いたときにまた試す
function wxFill(){return wxBusy||(wxBusy=(async()=>{
  if(navigator.onLine===false)return false;const Q=new Map();let hit=false;
  for(const m of await garage.list()){if(m.wx||!isFinite(m.la)||!isFinite(m.lo))continue;const t=(m.abs+m.end)/2,k=[m.la.toFixed(2),m.lo.toFixed(2),new Date(t*1000).toISOString().slice(0,10)].join();Q.has(k)?Q.get(k).push([m.id,t]):Q.set(k,[[m.id,t]])}
  for(const [k,L] of [...Q].slice(0,40)){const [la,lo,d]=k.split(','),old=Date.now()-Date.parse(d)>80*864e5;let j;
    try{const r=await fetch('https://'+(old?'archive-api.open-meteo.com/v1/archive':'api.open-meteo.com/v1/forecast')+'?latitude='+la+'&longitude='+lo+'&start_date='+d+'&end_date='+d+'&hourly=temperature_2m,weather_code&timeformat=unixtime&timezone=GMT');if(r.status===429)break;if(!r.ok)continue;j=(await r.json()).hourly}catch(e){break}
    if(!j||!Array.isArray(j.time))continue;for(const [id,t] of L){let b=0;j.time.forEach((x,i)=>{if(Math.abs(x-t)<Math.abs(j.time[b]-t))b=i});const v=j.temperature_2m[b];if(typeof v==='number'&&await garage.setWx(id,{t:v,c:j.weather_code[b]}))hit=true}}
  return hit})().finally(()=>{wxBusy=null}))}
