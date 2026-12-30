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
// その日一番速かったときと、いつもの走りとの違いを1つ選ぶ。はっきりした違いがなければ null。結果：[すること, いまの値]
function tipOf(c,len,b,low,brk,on,usual){
  const v=b.p.low.v,k5=x=>Math.round(x/5)*5;
  if(v-low>=1.5)return [(c.dip?'':'曲がりの中ほどを ')+v.toFixed(0)+'km/hで','いつもは'+low.toFixed(0)+'km/h'];
  if(brk!=null&&b.p.brk!=null&&b.p.brk-brk>=8)return ['減速を約'+k5(b.p.brk-brk)+'m遅らせる','いつもは計測線から'+Math.round(brk)+'mあたりで減速'];
  if(on!=null&&b.x.on!=null&&on-b.x.on>=12)return ['アクセルを約'+k5(on-b.x.on)+'m早く開ける','いつもは計測線から'+Math.round(on)+'mあたりで半分まで開く'];
  let w=null;b.p.r.forEach((p,i)=>{const u=usual(i),g=p.v-u;if(!w||g>w.g)w={g,m:p.m,v:p.v,u}});
  return w.g>=2.5?[(w.m>len-60?'計測線の手前で ':w.m-b.p.low.m>120?'その先の'+w.m+'mで ':w.m>b.p.low.m?'立ち上がりで ':'進入で ')+w.v.toFixed(0)+'km/hに','いつもは'+w.u.toFixed(0)+'km/h']:null}

// 画面。s：{o, cs, log, title, label(i):コーナーの名前, id:走行の番号, ready:保管庫に入り終わるのを待つ約束, go(行):コーナーを押したとき}
const digTm=t=>t<60?t.toFixed(2):Math.floor(t/60)+':'+(t%60).toFixed(2).padStart(5,'0');
function showDigest(s){
  const old=$('dig');if(old)old.remove();
  const d=digest(s.o,s.cs),g=el('dialog'),box=(...x)=>{const b=el('section','','dgB');b.append(...x);return b},head=(a,b)=>{const h=el('div','','dgH');h.append(el('h3',a));if(b)h.append(el('span',b,'small'));return h},w=new Date(s.log.when);
  g.id='dig';g.setAttribute('aria-labelledby','digT');
  const st=el('style');st.textContent=`#dig{width:min(560px,96vw);max-height:94dvh;padding:0;background:var(--bg)}#dig .dgI{display:grid;gap:10px;padding:12px}#dig h2{font-size:19px;margin:0}#dig h3{font-size:16px;margin:0}
#dig .dgB{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:0;display:grid;gap:6px}#dig .dgH{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
#dig .dgT{font-size:40px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}#dig .dg2{display:grid;grid-template-columns:1fr 1fr;gap:10px;border-top:1px solid var(--line);padding-top:8px}#dig .dg2 b{font-size:22px;font-variant-numeric:tabular-nums;display:block}
#dig ol{list-style:none;margin:0;padding:0}#dig ol li{border-top:1px solid var(--line);padding:8px 0;font-size:17px;font-weight:700}#dig ol .small{display:block;font-weight:400}
#dig .dgR{display:grid;grid-template-columns:minmax(5.2em,auto) minmax(0,1fr) auto;gap:2px 10px;align-items:center;width:100%;text-align:left;border:0;border-top:1px solid var(--line);border-radius:0;background:transparent;padding:8px 0;min-height:44px;font-variant-numeric:tabular-nums}#dig .dgR i{display:block;height:9px;border-radius:4px;background:var(--acc)}#dig .dgR .small{text-align:right}
#dig .small{font-size:14px;color:var(--mute);margin:0}#dig label{display:flex;align-items:center;gap:8px;font-size:15px}#dig label input{min-height:auto;width:20px;height:20px;flex:none}#dig select{min-height:38px;padding:4px 8px;font-size:16px;max-width:60%}
#dig .dgE{position:sticky;bottom:0;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;background:var(--bg);border-top:1px solid var(--line)}#dig .up{color:var(--good);font-weight:700}#dig .dn{color:var(--acc);font-weight:700}`;
  const h=el('h2',s.title||'まとめ'),I=el('div','','dgI'),top=el('div','','dgH'),pb=el('p','','small'),car=el('select');h.id='digT';pb.id='digPb';car.setAttribute('aria-label','車');car.hidden=true;
  top.append(h,el('span',w.getMonth()+1+'/'+w.getDate()+' '+w.getHours()+':'+String(w.getMinutes()).padStart(2,'0')+'・'+s.o.laps.length+'周','small'));
  // タイム
  const two=el('div','','dg2'),cell=(n,v)=>{const x=el('div');x.append(el('span',n,'small'),el('b',v));return x};if(d.theory)two.append(cell('理論ベスト',digTm(d.theory)));if(d.F.length>1)two.append(cell('平均（速い'+d.F.length+'周）',digTm(d.avg)));
  const T=box(head('ベスト（'+s.o.best.n+'周目）'),el('div',digTm(s.o.best.T),'dgT'),pb);if(two.childNodes.length)T.append(two);
  const ch=el('div','','dgH');ch.append(el('span','車','small'),car);ch.hidden=true;T.append(ch);I.append(top,T);
  if(d.rows){
    const by=[...d.rows].sort((a,b)=>b.gain-a.gain),tips=by.filter(r=>r.tip&&r.gain>=.05).slice(0,2),ol=el('ol');
    for(const r of tips){const li=el('li',s.label(r.i)+'：'+r.tip[0]);li.append(el('span',r.n+'周目にできていた。'+r.tip[1],'small'));ol.append(li)}
    I.append(box(head('次に試すこと'),tips.length?ol:el('p','どのコーナーも、いつも通りに走れています。大きく変えるなら、過去のベストの周と比べてみてください。','small')));
    const L=box(head('コーナーの伸びしろ','平均−その日の最速。±は毎周のばらつき')),mx=Math.max(.05,by[0].gain);
    for(const r of by){const b=el('button','','dgR'),bar=el('span'),i=el('i'),v=el('span');i.style.width=Math.max(2,r.gain/mx*100)+'%';bar.append(i);v.append(el('b',r.gain.toFixed(2)),el('span','　±'+r.sd.toFixed(2),'small'));b.append(el('span',s.label(r.i)),bar,v);b.setAttribute('aria-label',s.label(r.i)+'。伸びしろ '+r.gain.toFixed(2)+'秒、ばらつき '+r.sd.toFixed(2)+'秒。押すと比べる');b.onclick=()=>{g.close();s.go(r,d)};L.append(b)}
    L.append(el('p','押すと、一番速かった周とベストの周をそのコーナーで比べます。'+(s.log.rough?'位置の記録が粗いログなので、コーナーごとの数字は目安です。':'')+(s.o.auto?'計測線は仮の位置です。':''),'small'));I.append(L)}
  else I.append(box(el('p','ベストに近い周が3周以上あると、理論ベストと、次に試すこと、コーナーの伸びしろが出ます。','small')));
  const e=el('div','','dgE'),lb=el('label'),cb=el('input'),x=el('button','閉じる','pri');cb.type='checkbox';cb.checked=LS.get('digestAuto')!=='0';cb.onchange=()=>LS.set('digestAuto',cb.checked?'1':'0');lb.append(cb,'読み込んだら自動で開く');x.id='digX';x.onclick=()=>g.close();e.append(lb,x);
  g.append(st,I,e);g.onclose=()=>g.remove();document.body.append(g);g.showModal();I.scrollTop=0;
  // 自己ベストとの差。保管庫から、同じコース・同じ車の、自分の走行を探す
  const compare=async()=>{const E=garageEntries(await garage.list()),me=E.find(q=>q.m&&(q.m.id===s.id||(q.m.alt||[]).some(a=>a.k===s.id)));if(!me||!g.isConnected)return;
    const c=garageCourses(E).find(q=>q.E.includes(me)),oth=c.E.filter(q=>q!==me&&q.best&&q.mine&&(!me.car||q.car===me.car)),b=oth.length?oth.reduce((p,q)=>q.best<p.best?q:p):null,cars=garageCars(E.map(q=>({car:q.car,carAt:q.m&&q.m.carAt||0})));
    if(c.name&&!s.title)h.textContent=c.name;
    if(b){const r2=v=>Math.round(v*100)/100,f=r2(s.o.best.T)-r2(b.best),z=el('span',(f<0?'−':'+')+Math.abs(f).toFixed(2),f<=0?'up':'dn');pb.replaceChildren(...(f<0?['★ 自己ベスト。ほかの走行の '+digTm(b.best)+' より ',z]:['自己ベスト '+digTm(b.best)+' より ',z]),me.car||!cars.length?'':'（車を選ぶと、同じ車だけと比べます）')}
    else pb.textContent=me.car&&c.E.length>1?'この車では、このコースの最初の記録です。':'このコースの最初の記録です。';
    if(cars.length){ch.hidden=car.hidden=false;car.replaceChildren(new Option('未設定',''),...cars.map(v=>new Option(v,v)));car.value=me.car;car.onchange=async()=>{await garage.setCar([me.m.id],car.value);compare()}}};
  Promise.resolve(s.ready).then(compare).catch(()=>{});return g}
