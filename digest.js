// 走行直後のまとめ：何秒だったか、次に何を試すか、どのコーナーに伸びしろがあるか。day.html と garage.html で使う。
'use strict';
// 計算。o：build の結果、cs：コーナー（corners の結果）。速い周（ベストの4%以内）だけを使い、3周に満たなければ rows は null
function digest(o,cs){
  const F=o.laps.filter(q=>q.T<=o.best.T*1.04),mean=a=>a.reduce((x,y)=>x+y,0)/a.length,med=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n%2?s[n>>1]:(s[n/2-1]+s[n/2])/2},r={F,avg:mean(F.map(q=>q.T)),rows:null,theory:null};
  if(F.length<3)return r;
  r.rows=cs.map((c,i)=>{
    const P=F.map(q=>{const p=part(q,c,o.len);return {q,p,x:exitPart(p,c)}}),t=P.map(z=>z.p.t),av=mean(t),b=P.reduce((x,y)=>y.p.t<x.p.t?y:x),some=f=>{const a=P.map(f).filter(v=>v!=null);return a.length*2>P.length?med(a):null};
    return {i,c,n:b.q.n,best:b.p.t,avg:av,gain:av-b.p.t,sd:Math.sqrt(mean(t.map(v=>(v-av)**2))),tip:tipOf(c,o.len,b,med(P.map(z=>z.p.low.v)),some(z=>z.p.brk),some(z=>z.x.on),k=>med(P.map(z=>z.p.r[k].v)))}});
  r.theory=r.rows.reduce((s,q)=>s+q.best,0);return r}
// その日一番速かったときと、いつもの走りとの違いを1つ選ぶ。はっきりした違いがなければ null
// 結果：{t:[すること, いまの値]、目標にするときの k:種類, v:目標の値, u:いつもの値, m:見る地点, d:縮める距離, w:場所の言葉}
function tipOf(c,len,b,low,brk,on,usual){
  const v=b.p.low.v,k5=x=>Math.round(x/5)*5;
  if(v-low>=1.5){const w=c.dip?'':'曲がりの中ほどを';return {t:[(w?w+' ':'')+v.toFixed(0)+'km/hで','いつもは'+low.toFixed(0)+'km/h'],k:'low',v,u:low,m:b.p.low.m,w:c.dip?'':'曲がりの中ほど'}}
  if(brk!=null&&b.p.brk!=null&&b.p.brk-brk>=8){const x=k5(b.p.brk-brk);return {t:['減速を約'+x+'m遅らせる','いつもは計測線から'+Math.round(brk)+'mあたりで減速'],k:'brk',v:b.p.brk,u:brk,m:b.p.brk,d:x}}
  if(on!=null&&b.x.on!=null&&on-b.x.on>=12){const x=k5(on-b.x.on);return {t:['アクセルを約'+x+'m早く開ける','いつもは計測線から'+Math.round(on)+'mあたりで半分まで開く'],k:'on',v:b.x.on,u:on,m:b.x.on,d:x}}
  let w=null;b.p.r.forEach((p,i)=>{const u=usual(i),g=p.v-u;if(!w||g>w.g)w={g,m:p.m,v:p.v,u}});if(w.g<2.5)return null;
  const at=w.m>len-60?'計測線の手前で':w.m-b.p.low.m>120?'その先の'+w.m+'mで':w.m>b.p.low.m?'立ち上がりで':'進入で';return {t:[at+' '+w.v.toFixed(0)+'km/hに','いつもは'+w.u.toFixed(0)+'km/h'],k:'at',v:w.v,u:w.u,m:w.m,w:at}}

// 画面。s：{o, cs, log, title, label(i):コーナーの名前, id:走行の番号, ready:保管庫に入り終わるのを待つ約束, go(行):コーナーを押したとき}
const digTm=t=>t<60?t.toFixed(2):Math.floor(t/60)+':'+(t%60).toFixed(2).padStart(5,'0');
function showDigest(s){
  const old=$('dig');if(old)old.remove();
  const d=digest(s.o,s.cs),g=el('dialog'),box=(...x)=>{const b=el('section','','dgB');b.append(...x);return b},head=(a,b)=>{const h=el('div','','dgH');h.append(el('h3',a));if(b)h.append(el('span',b,'small'));return h},w=new Date(s.log.when);
  g.id='dig';g.setAttribute('aria-labelledby','digT');
  const st=el('style');st.textContent=`#dig{width:min(560px,96vw);max-height:94dvh;padding:0;background:var(--bg)}#dig .dgI{display:grid;gap:10px;padding:12px}#dig h2{font-size:19px;margin:0}#dig h3{font-size:16px;margin:0}
#dig .dgB{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:0;display:grid;gap:6px}#dig .dgH{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
#dig .dgT{font-size:40px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}#dig .dg2{display:grid;grid-template-columns:1fr 1fr;gap:10px;border-top:1px solid var(--line);padding-top:8px}#dig .dg2 b{font-size:22px;font-variant-numeric:tabular-nums;display:block}
#dig ol{list-style:none;margin:0;padding:0}#dig ol li{border-top:1px solid var(--line);padding:8px 0;font-size:17px;font-weight:700}#dig ol .small{display:block;font-weight:400}#dig ol li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center}#dig ol button{min-height:40px;padding:4px 10px;font-size:14px}
#digGoal>div:not(.dgH){display:grid;grid-template-columns:1.4em minmax(0,1fr);border-top:1px solid var(--line);padding:8px 0;font-size:16px}#digGoal>div .small{grid-column:2}#digGoal b.up,#digGoal b.dn{font-size:18px}
#dig .dgR{display:grid;grid-template-columns:minmax(5.2em,auto) minmax(0,1fr) auto;gap:2px 10px;align-items:center;width:100%;text-align:left;border:0;border-top:1px solid var(--line);border-radius:0;background:transparent;padding:8px 0;min-height:44px;font-variant-numeric:tabular-nums}#dig .dgR i{display:block;height:9px;border-radius:4px;background:var(--acc)}#dig .dgR .small{text-align:right}
#dig .small{font-size:14px;color:var(--mute);margin:0}#dig label{display:flex;align-items:center;gap:8px;font-size:15px}#dig label input{min-height:auto;width:20px;height:20px;flex:none}#dig select{min-height:38px;padding:4px 8px;font-size:16px;max-width:60%}
#dig .dgE{position:sticky;bottom:0;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;background:var(--bg);border-top:1px solid var(--line)}#dig .up{color:var(--good);font-weight:700}#dig .dn{color:var(--acc);font-weight:700}`;
  const h=el('h2',s.title||'まとめ'),I=el('div','','dgI'),top=el('div','','dgH'),pb=el('p','','small'),car=el('select'),goalB=[],res=box(),memo=box(),pl=goalPlace(s.o);res.id='digGoal';memo.id='digMemo';res.hidden=memo.hidden=true;h.id='digT';pb.id='digPb';car.setAttribute('aria-label','車');car.hidden=true;
  top.append(h,el('span',w.getMonth()+1+'/'+w.getDate()+' '+w.getHours()+':'+String(w.getMinutes()).padStart(2,'0')+'・'+s.o.laps.length+'周','small'));
  // タイム
  const two=el('div','','dg2'),cell=(n,v)=>{const x=el('div');x.append(el('span',n,'small'),el('b',v));return x};if(d.theory)two.append(cell('理論ベスト',digTm(d.theory)));if(d.F.length>1)two.append(cell('平均（速い'+d.F.length+'周）',digTm(d.avg)));
  const T=box(head('ベスト（'+s.o.best.n+'周目）'),el('div',digTm(s.o.best.T),'dgT'),pb);if(two.childNodes.length)T.append(two);
  const ch=el('div','','dgH');ch.append(el('span','車','small'),car);ch.hidden=true;T.append(ch);I.append(top,T,res);
  const goalN=el('p','','small');goalN.id='digGoalN';goalN.setAttribute('role','status');
  if(d.rows){
    const by=[...d.rows].sort((a,b)=>b.gain-a.gain),tips=by.filter(r=>r.tip&&r.gain>=.05).slice(0,3),ol=el('ol');
    for(const r of tips){const li=el('li'),x=el('div'),b=el('button','目標にする');x.append(s.label(r.i)+'：'+r.tip.t[0],el('span',r.n+'周目にできていた。'+r.tip.t[1],'small'));b.setAttribute('aria-label',s.label(r.i)+'を目標にする');goalB.push([b,r]);li.append(x,b);ol.append(li)}
    I.append(box(head('次に試すこと'),...(tips.length?[ol,goalN]:[el('p','どのコーナーも、いつも通りに走れています。大きく変えるなら、過去のベストの周と比べてみてください。','small')])));
    const L=box(head('コーナーの伸びしろ','平均−その日の最速。±は毎周のばらつき')),mx=Math.max(.05,by[0].gain);
    for(const r of by){const b=el('button','','dgR'),bar=el('span'),i=el('i'),v=el('span');i.style.width=Math.max(2,r.gain/mx*100)+'%';bar.append(i);v.append(el('b',r.gain.toFixed(2)),el('span','　±'+r.sd.toFixed(2),'small'));b.append(el('span',s.label(r.i)),bar,v);b.setAttribute('aria-label',s.label(r.i)+'。伸びしろ '+r.gain.toFixed(2)+'秒、ばらつき '+r.sd.toFixed(2)+'秒。押すと比べる');b.onclick=()=>{g.close();s.go(r,d)};L.append(b)}
    L.append(el('p','押すと、一番速かった周とベストの周をそのコーナーで比べます。'+(s.log.rough?'位置の記録が粗いログなので、コーナーごとの数字は目安です。':'')+(s.o.auto?'計測線は仮の位置です。':''),'small'));I.append(L)}
  else I.append(box(el('p','ベストに近い周が3周以上あると、理論ベストと、次に試すこと、コーナーの伸びしろが出ます。','small')));
  I.append(memo);const e=el('div','','dgE'),lb=el('label'),cb=el('input'),x=el('button','閉じる','pri');cb.type='checkbox';cb.checked=LS.get('digestAuto')!=='0';cb.onchange=()=>LS.set('digestAuto',cb.checked?'1':'0');lb.append(cb,'読み込んだら自動で開く');x.id='digX';x.onclick=()=>g.close();e.append(lb,x);
  g.append(st,I,e);g.onclose=()=>g.remove();document.body.append(g);g.showModal();I.scrollTop=0;
  // 目標：この走行より前に決めたものの結果と、「目標にする」ボタン
  const goals=c=>{const abs=s.log.abs,rec=goalRec(pl,c),L=(rec?rec.items:[]).filter(q=>q.abs<abs-60).map(q=>[q,goalJudge(s.o,s.cs,d.F,q)]).filter(z=>z[1]);res.hidden=!L.length;
    if(L.length){const n=L.filter(z=>z[1].done).length;res.replaceChildren(head('目標の結果',L.length+'つ中'+n+'つ達成'),...L.map(([q,j])=>{const x=el('div');x.append(el('b',j.done?'✓':'✕',j.done?'up':'dn'),el('span',q.n+'　'+goalText(q)+(j.done?'：達成':'')),el('span',j.near+(j.hit&&!j.done?'（半分以上で達成）':''),'small'));return x}))}
    for(const [b,r] of goalB){const nm=s.label(r.i),same=q=>q.k===r.tip.k&&q.n===nm&&Math.abs(q.abs-abs)<60,has=rec&&rec.items.some(same);b.textContent=has?'✓ 目標':'目標にする';b.setAttribute('aria-pressed',!!has);
      b.onclick=()=>{const it=rec?rec.items:[];if(has)goalSave(pl,c,it.filter(q=>!same(q)));else{const k=it.filter(q=>q.n!==nm);if(k.length>=GOAL_MAX){goalN.textContent='目標は'+GOAL_MAX+'つまでです。Log Garageのコースの枠か、Log Diffの「次の目標」から、どれかを外してください。';return}goalSave(pl,c,[...k,goalOf(s.o,r,nm,abs)])}goalN.textContent='';goals(c);if(s.changed)s.changed()}}};
  goals('');
  // 自己ベストとの差。保管庫から、同じコース・同じ車の、自分の走行を探す
  let asked=false;const compare=async()=>{const E=garageEntries(await garage.list()),me=E.find(q=>q.m&&(q.m.id===s.id||(q.m.alt||[]).some(a=>a.k===s.id)));if(!me||!g.isConnected)return;
    const c=garageCourses(E).find(q=>q.E.includes(me)),oth=c.E.filter(q=>q!==me&&q.best&&q.mine&&(!me.car||q.car===me.car)),b=oth.length?oth.reduce((p,q)=>q.best<p.best?q:p):null,cars=garageCars(E.map(q=>({car:q.car,carAt:q.m&&q.m.carAt||0})));
    if(c.name&&!s.title)h.textContent=c.name;
    if(b){const r2=v=>Math.round(v*100)/100,f=r2(s.o.best.T)-r2(b.best),z=el('span',(f<0?'−':'+')+Math.abs(f).toFixed(2),f<=0?'up':'dn');pb.replaceChildren(...(f<0?['★ 自己ベスト。ほかの走行の '+digTm(b.best)+' より ',z]:['自己ベスト '+digTm(b.best)+' より ',z]),me.car||!cars.length?'':'（車を選ぶと、同じ車だけと比べます）')}
    else pb.textContent=me.car&&c.E.length>1?'この車では、このコースの最初の記録です。':'このコースの最初の記録です。';
    goals(me.car);memo.hidden=false;const wx=el('p','','small');wx.append(...(me.m.wx?[wxText(me.m.wx)+'（推定）　',wxCredit()]:['天気は、通信できるときに自動で入ります']));wx.id='digWx';if(!memo.contains(document.activeElement))memo.replaceChildren(head('メモ'),wx,setBox(me.m,prevSet(E,me)));
    if(!me.m.wx&&!asked){asked=true;wxFill().then(h=>{if(h&&g.isConnected)compare()})}
    if(cars.length){ch.hidden=car.hidden=false;car.replaceChildren(new Option('未設定',''),...cars.map(v=>new Option(v,v)));car.value=me.car;car.onchange=async()=>{const from=goalRec(pl,me.car),mine=from?from.items.filter(q=>Math.abs(q.abs-s.log.abs)<60):[],to=goalRec(pl,car.value);
      if(mine.length&&!(to&&to.items.length)){goalSave(pl,car.value,mine);goalSave(pl,me.car,from.items.filter(q=>!mine.includes(q)))} // この走行から決めた目標は、車と一緒に移す
      await garage.setCar([me.m.id],car.value);compare();if(s.changed)s.changed()}}};
  Promise.resolve(s.ready).then(compare).catch(()=>{});return g}

// 保管庫の走行のまとめを開く。コーナーを押したら、Log Diff の今日に入れて、そのコーナーを開く
async function digestRun(id,{title,changed,fail}){
  try{const r=await garage.get(id),{log}=openRec(r),o=build(log,courses.resolve(log).crs),cs=corners(o);
    showDigest({o,cs,log,id,title,changed,label:i=>cornerLabel(o,cs,i),go:async q=>{if(!await dbSet('dayNow',r)){fail('開けませんでした。端末の空き容量を確認してください。');return}LS.set('dayLast','now');LS.set('dayGo',JSON.stringify({m:(q.c.s+q.c.e)/2,n:q.n}));location.href='day.html'}})}catch(x){fail('この走行のまとめを作れませんでした。')}}

// ===== 走行をまたいだ集計（トップページの「いつも差が出る所」） =====
// 走行ごとの結果は、要約の dg に残して使い回す：{s:計算したときの条件, rows:[{i:コーナーの番号, c:[経度,緯度], g:伸びしろ, r:その日の順位, t:することといまの値}]}。速い周が足りなければ rows は空
const dgKey=m=>'1|'+m.sig+'|'+m.more.join();
async function dgOf(m){
  if(m.dg&&m.dg.s===dgKey(m))return m.dg;let rows=[];
  try{const r=await garage.get(m.id),{log}=openRec(r),o=build(log,courses.resolve(log).crs),d=digest(o,corners(o));if(d.rows)rows=[...d.rows].sort((a,b)=>b.gain-a.gain).map((q,k)=>({i:q.i,c:goalGeo(o,q.c.m),g:q.gain,r:k+1,t:q.tip&&q.tip.t}))}catch(e){}
  m.dg={s:dgKey(m),rows};await garage.setDg(m.id,m.dg);return m.dg}
// 新しい順の走行（要約）から、差が大きかったコーナー（各走行の3番目まで、0.05秒以上）を場所ごとに集める。半分より多く出たものだけを、効果の大きい順に
function dgSum(L){
  const D=L.map(m=>m.dg).filter(d=>d&&d.rows.length),P=[];
  for(const d of D)for(const q of d.rows){const k=Math.cos(q.c[1]*Math.PI/180);let p=P.find(p=>Math.hypot((p.c[0]-q.c[0])*k,p.c[1]-q.c[1])*111320<40);if(!p)P.push(p={c:q.c,i:q.i,all:[],hit:0,t:null});p.all.push(q.g);if(q.r<=3&&q.g>=.05){p.hit++;p.t=p.t||q.t}}
  return {n:D.length,top:P.filter(p=>p.hit*2>D.length).map(p=>({...p,g:p.all.reduce((a,b)=>a+b,0)/p.all.length})).sort((a,b)=>b.g*b.hit-a.g*a.hit).slice(0,3)}}
