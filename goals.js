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

// ===== 自分で書く目標・課題 =====
// 'todos' に [{id, n:書いたこと, ed, ok:できた時刻（まだなら0）, la,lo,len:コース（なければ全体の課題）}]
const TODO_LEN=80;
const todoAll=()=>{try{const a=JSON.parse(LS.get('todos')||'[]');return Array.isArray(a)?a.filter(t=>t&&typeof t.id==='string'&&typeof t.n==='string'):[]}catch(e){return []}};
const todoSet=L=>{const s=JSON.stringify(L);LS.set('todos',s);return LS.get('todos')===s};
const todoPut=t=>{const L=todoAll(),i=L.findIndex(x=>x.id===t.id);i<0?L.push(t):L[i]=t;return todoSet(L)};
// pl：コース（null なら全体の課題）
const todoOf=pl=>todoAll().filter(t=>pl?t.la!=null&&sameCourse(t,pl):t.la==null);
// 書く・直す・できた・消す をまとめた部品
function todoEdit(pl,changed){
  const d=el('div','','todo'),L=el('div'),old=el('details'),f=el('div','','row'),i=el('input'),a=el('button','追加','pri'),er=el('p','','small');er.setAttribute('role','alert');er.style.color='var(--acc)';let ed=null;
  i.type='text';i.maxLength=TODO_LEN;i.autocomplete='off';i.placeholder=pl?'例：1コーナーは縁石の手前でブレーキを抜く':'例：目線を遠くに置く';i.setAttribute('aria-label',pl?'このコースの目標':'全体の課題・目標');i.style.cssText='flex:1 1 200px;font-size:var(--t16);width:auto';
  const put=t=>{const ok=todoPut(t);er.textContent=ok?'':'端末の空き容量が足りず、保存できませんでした。';if(ok){list();changed()}return ok};
  const add=()=>{const n=i.value.trim();if(!n){i.focus();return}const now=Date.now();if(put({id:now.toString(36)+Math.random().toString(36).slice(2,6),n,ed:now,ok:0,...(pl?{la:pl.la,lo:pl.lo,len:pl.len}:{})}))i.value=''};
  a.onclick=add;i.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)add()};
  const row=t=>{const r=el('div','','goalI'),w=el('div','','row'),btn=(n,f)=>{const b=el('button',n);b.setAttribute('aria-label','「'+t.n+'」を'+n);b.onclick=()=>f(b);w.append(b)};
    if(ed===t.id){const q=el('input');q.type='text';q.maxLength=TODO_LEN;q.value=t.n;q.setAttribute('aria-label','内容を直す');q.style.cssText='width:100%;font-size:var(--t16);margin-bottom:var(--s8)';const save=()=>{const n=q.value.trim();if(!n)return;ed=null;put({...t,n,ed:Date.now()})};q.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)save()};r.append(q);btn('保存',save);btn('やめる',()=>{ed=null;list()});setTimeout(()=>q.focus(),0)}
    else{const b=el('b',t.n);b.style.cssText='display:block;margin-bottom:var(--s8);overflow-wrap:anywhere;font-size:var(--t16)';r.append(b);if(t.ok){const z=new Date(t.ok);b.append(el('span','　'+z.getFullYear()+'/'+(z.getMonth()+1)+'/'+z.getDate()+' にできた','small'))}
      btn(t.ok?'戻す':'できた',()=>put({...t,ok:t.ok?0:Date.now(),ed:Date.now()}));if(!t.ok)btn('直す',()=>{ed=t.id;list()});btn('消す',b=>{if(!b.dataset.arm){b.dataset.arm=1;b.textContent='もう一度押すと消す';return}todoSet(todoAll().filter(x=>x.id!==t.id));list();changed()})}
    r.append(w);return r};
  function list(){const T=todoOf(pl),D=T.filter(t=>t.ok).sort((a,b)=>b.ok-a.ok);L.replaceChildren(...T.filter(t=>!t.ok).map(row));old.hidden=!D.length;old.replaceChildren(el('summary','できたもの（'+D.length+'）'),...D.map(row))}
  f.append(i,a);list();d.append(L,f,er,old);return d}
// 全体の課題のカード（トップページ）
function lifeCard(changed){
  const T=todoOf(null).filter(t=>!t.ok),b=el('button','','lifeC');b.append(el('span','全体の課題・目標','small'));for(const t of T.slice(0,5))b.append(el('span','・'+t.n));
  if(!T.length)b.append(el('span','＋ 課題や目標を書いておけます'));if(T.length>5)b.append(el('span','ほか'+(T.length-5)+'つ','small'));
  b.onclick=()=>goalDlg('全体の課題・目標',todoEdit(null,changed));return b}
function goalDlg(t,...x){const g=el('dialog');g.id='goalD';g.setAttribute('aria-labelledby','goalH');const h=el('h2',t);h.id='goalH';const e=el('div','','row'),c=el('button','閉じる');e.style.cssText='justify-content:flex-end;margin-top:var(--s12)';c.id='goalX';c.onclick=()=>g.close();e.append(c);g.append(h,...x,e);g.style.maxHeight='90dvh';g.style.overflow='auto';g.onclose=()=>g.remove();document.body.append(g);g.showModal();return g}

// 走る前に見るカード。押すと大きく出て、数字を直したり外したりできる。pl：コース、rec：数字の目標（なければ null）、always：何もなくても、書くためのボタンを出す
function goalCard(pl,car,rec,changed,always){
  const I=rec?rec.items:[],T=todoOf(pl).filter(t=>!t.ok);if(!I.length&&!T.length&&!always)return null;
  const b=el('button','',I.length||T.length?'goalC':'goalC0');if(!I.length&&!T.length)b.append(el('span','＋ このコースの目標を書く'));
  else{b.append(el('span','次の目標'+(I.length&&rec.car?'（'+rec.car+'）':''),'small'));for(const g of I){const s=el('span');s.append(el('b',goalName(g)),'　'+goalText(g));b.append(s)}for(const t of T)b.append(el('span','・'+t.n))}
  b.onclick=()=>goalShow(pl,rec,changed);return b}
function goalShow(pl,rec,changed){
  const L=el('div'),I=()=>rec?rec.items:[],h=el('h3','自分で書いた目標');h.style.margin='var(--s16) 0 0';
  const save=()=>{goalSave(rec,rec.car,rec.items);changed()},list=()=>{h.hidden=!I().length;L.replaceChildren(...I().map(q=>{
    const d=el('div','','goalI'),t=el('div','','goalT'),w=el('div','','row'),x=el('button','外す');t.append(el('span',goalName(q)),el('b',goalText(q)),el('span',goalWas(q),'small'));
    if(q.k==='low'||q.k==='at')for(const [n,a] of [['−1',-1],['＋1',1]]){const b=el('button',n);b.setAttribute('aria-label',goalName(q)+'の目標を'+n+'km/h');b.onclick=()=>{q.v=clamp(q.v+a,10,350);save();list()};w.append(b)}
    x.setAttribute('aria-label',goalName(q)+'の目標を外す');x.onclick=()=>{rec.items=rec.items.filter(y=>y!==q);save();list()};w.append(x);d.append(t,w);return d}))};
  list();goalDlg('次の目標'+(I().length&&rec.car?'（'+rec.car+'）':''),L,h,todoEdit(pl,changed))}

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
