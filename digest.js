// 走行直後のまとめ：何秒だったか、次に何を試すか、どのコーナーに伸びしろがあるか。day.html と garage.html で使う。
'use strict';
// 計算。o：build の結果、cs：コーナー（corners の結果）。速い周（ベストの4%以内）だけを使い、3周に満たなければ rows は null
function digest(o,cs){
  const F=o.laps.filter(q=>q.T<=o.best.T*1.04),mean=a=>a.reduce((x,y)=>x+y,0)/a.length,med=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n%2?s[n>>1]:(s[n/2-1]+s[n/2])/2},r={F,avg:mean(F.map(q=>q.T)),rows:null,theory:null};
  if(F.length<3)return r;
  r.rows=cs.map((c,i)=>{
    const P=F.map(q=>{const p=part(q,c,o.len);return {q,p,x:exitPart(p,c)}}),t=P.map(z=>z.p.t),av=mean(t),b=P.reduce((x,y)=>y.p.t<x.p.t?y:x),some=f=>{const a=P.map(f).filter(v=>v!=null);return a.length*2>P.length?med(a):null},bk=brakeOf(P);
    return {i,c,bk,n:b.q.n,best:b.p.t,avg:av,gain:av-b.p.t,sd:Math.sqrt(mean(t.map(v=>(v-av)**2))),tip:tipOf(c,o.len,b,med(P.map(z=>z.p.low.v)),bk&&bk.rel==='early'?null:some(z=>z.p.brk),some(z=>z.x.on),k=>med(P.map(z=>z.p.r[k].v)))}});
  r.theory=r.rows.reduce((s,q)=>s+q.best,0);return r}
// 減速の始まりの位置と、その区間の速さの関係。P：速い周の [{q:周, p:part の結果}]。はっきり減速する周が半分以下なら null
// 結果：{L:[{n:周, m:位置, t:区間のタイム, v:一番遅い所の車速, lm:その地点}] 速い順, out:外れとして除いた数, md:真ん中, sd, G:[手前の組, 奥の組], rel:'early'|'late'|null 速いほう}
function brakeOf(P){
  const mean=a=>a.reduce((x,y)=>x+y,0)/a.length,med=a=>[...a].sort((x,y)=>x-y)[a.length>>1],A=P.filter(z=>z.p.brk!=null).map(z=>({n:z.q.n,m:z.p.brk,t:z.p.t,v:z.p.low.v,lm:z.p.low.m}));
  if(A.length<3||A.length*2<=P.length)return null;
  // 1周だけ大きく外れた所（前の車に詰まったなど）は除く
  const m0=med(A.map(q=>q.m)),w=Math.max(10,4.5*med(A.map(q=>Math.abs(q.m-m0)))),L=A.filter(q=>Math.abs(q.m-m0)<=w).sort((a,b)=>a.t-b.t),n=L.length,M=L.map(q=>q.m),am=mean(M),r={L,out:A.length-n,md:med(M),sd:Math.sqrt(mean(M.map(m=>(m-am)**2))),G:null,rel:null};
  // 周の数がなるべく同じになる位置で、手前と奥に分ける
  let cut=null,df=1e9;for(const m of new Set(M)){const k=M.filter(x=>x<m).length,e=Math.abs(n-2*k);if(k>=3&&n-k>=3&&e<df){df=e;cut=m}}
  if(cut==null)return r;
  r.G=[L.filter(q=>q.m<cut),L.filter(q=>q.m>=cut)].map(g=>({L:g,t:mean(g.map(q=>q.t)),v:mean(g.map(q=>q.v)),m:mean(g.map(q=>q.m))}));
  // 順位どうしの相関で見る（1周だけの大きな遅れに引きずられないように）。偶然では出にくい強さのときだけ、速いほうを言う
  const rank=k=>L.map(q=>L.filter(x=>x[k]<q[k]).length+L.filter(x=>x[k]===q[k]).length/2),X=rank('m'),Y=rank('t'),xm=mean(X),ym=mean(Y),cv=(a,b)=>mean(X.map((_,i)=>(a[i]-(a===X?xm:ym))*(b[i]-(b===X?xm:ym)))),rho=cv(X,Y)/Math.sqrt(cv(X,X)*cv(Y,Y)||1),d=r.G[1].t-r.G[0].t;
  if(n>=8&&Math.abs(rho)*Math.sqrt((n-2)/Math.max(1e-9,1-rho*rho))>=3&&Math.abs(d)>=.05&&d*rho>0)r.rel=d>0?'early':'late';
  return r}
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
// ブレーキ開始位置の箱。GO(ボタン, 行, 知らせの場所)：「目標にする」につなぐ、go(行)：Log Diff で比べる
function brakeBox(d,s,box,head,GO,go){
  const R=d.rows.filter(r=>r.bk),no=d.rows.filter(r=>!r.bk).map(r=>s.label(r.i));if(!R.length||s.log.rough)return null;
  const fast=b=>Math.min(5,Math.ceil(b.L.length/3)),W=Math.max(8,...R.map(r=>Math.max(...r.bk.L.map(q=>Math.abs(q.m-r.bk.md))))),svg=(h,t,l)=>{const w=el('div');w.innerHTML='<svg viewBox="0 0 320 '+h+'" role="img">'+t+'</svg>';w.firstChild.setAttribute('aria-label',l);return w},
    dots=(b,X,Y)=>b.L.map((q,i)=>{const f=i<fast(b);return [f,'<circle class="'+(f?'f':'o')+'" cx="'+X(q,i).toFixed(1)+'" cy="'+Y(q,i).toFixed(1)+'" r="'+(f?5:4)+'"/>']}).sort((a,b)=>a[0]-b[0]).map(z=>z[1]).join(''),
    tx=(x,y,t,a)=>'<text x="'+x+'" y="'+y+'" text-anchor="'+(a||'middle')+'">'+t+'</text>',ln=(x1,y1,x2,y2)=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'"/>',key=el('div','','bkK small'),B=box(head('ブレーキ開始位置','速い'+d.F.length+'周'),key);B.id='digBk';
  for(const t of ['区間が速い周','ほかの周']){const k=el('span');k.append(el('i'),t);key.append(k)}
  for(const r of R){
    const b=r.bk,nm=s.label(r.i),X=q=>160+(q.m-b.md)/W*142,N={},up=b.L.map(q=>N[q.m]=(N[q.m]||0)+1),hi=Math.max(...up),st=Math.min(6.5,38/hi),H=20+hi*st,w=el('div','','bkR'),x=el('button'),D=el('div','','bkD'),dt=b.G?Math.abs(b.G[1].t-b.G[0].t).toFixed(2):'';
    const say=b.rel?(b.rel==='early'?'手前':'奥')+'から減速した周のほうが '+dt+'秒速い':!b.G||b.L.length<8?(b.L.length<8?'周が少ない':'位置がほとんど同じな')+'ので、速さとの関係は見られない':(b.sd>=4?'位置がばらついている。':'')+'速さとの関係ははっきりしない',y0=H-12;
    x.append(head(nm,'いつも ±'+Math.max(1,Math.round(b.sd))+'m　▾'),svg(H+18,ln(10,H-5,310,H-5)+dots(b,X,(q,i)=>y0-(up[i]-1)*st)+tx(10,H+11,'手前','start')+tx(160,H+11,Math.round(b.md)+'m')+tx(310,H+11,'奥','end'),nm+'の減速の始まりの分布'),el('div',say));x.setAttribute('aria-expanded','false');D.hidden=true;
    x.onclick=()=>{D.hidden=!D.hidden;x.setAttribute('aria-expanded',!D.hidden);if(D.childNodes.length)return;
      D.append(el('span','いつもは計測線から'+Math.round(b.md)+'mで減速が始まる。'+(b.out?'大きく外れた'+b.out+'周は除いています。':''),'small'));if(!b.G)return;
      const two=el('div','','dg2');b.G.forEach((g,i)=>{const c=el('div');c.append(el('span',(i?'奥の':'手前の')+g.L.length+'周・'+Math.round(g.m)+'m','small'),el('b',g.t.toFixed(2)+'秒'),el('span','最低 '+Math.round(g.v)+'km/h','small'));two.append(c)});D.append(two);
      if(!b.rel)D.append(el('span','この差は、たまたま出るくらいの大きさです。','small'));
      // 位置（横）と区間のタイム（縦、上ほど速い）
      const ms=b.L.map(q=>q.m),a=Math.min(...ms),z=Math.max(...ms),t0=b.L[0].t,t1=b.L[b.L.length-1].t,h=Math.max(.05,t1-t0),px=q=>54+(q.m-a)/Math.max(1,z-a)*252,py=t=>14+(t-t0)/h*140,sp=[.02,.05,.1,.2,.5,1,2,5].find(v=>h/v<=4)||10;let g='';
      for(let v=Math.ceil(t0/sp-1e-6)*sp;v<=t0+h+1e-6;v+=sp)g+=ln(48,py(v),312,py(v))+tx(42,py(v)+4,v.toFixed(sp<.1?2:1)+'秒','end');
      D.append(svg(192,g+dots(b,px,q=>py(q.t))+tx(54,172,Math.round(a)+'m','start')+tx(306,172,Math.round(z)+'m','end')+tx(54,188,'手前','start')+tx(306,188,'奥','end'),nm+'の減速の始まりと区間タイム'));
      const fi=b.rel?(b.rel==='early'?0:1):b.G[0].t<=b.G[1].t?0:1,f=b.G[fi],o=b.G[1-fi],f1=f.L[0],o1=o.L[o.L.length>>1],c=el('button',(fi?'奥':'手前')+'の'+f1.n+'周目と'+(fi?'手前':'奥')+'の'+o1.n+'周目を比べる');c.onclick=()=>go({...r,n:f1.n,n2:o1.n});D.append(c);
      if(b.rel&&Math.round(f.v)-Math.round(o.v)>=1){const q=el('div','','dgH'),k=el('button','目標にする'),nt=el('p','','small');nt.setAttribute('role','status');k.setAttribute('aria-label',nm+'の車速を目標にする');q.style.flexWrap='nowrap';q.style.alignItems='center';k.style.whiteSpace='nowrap';k.style.flex='none';q.append(el('span','一番遅い所を '+Math.round(f.v)+'km/h 以上に'),k);D.append(q,nt);GO(k,{...r,tip:{k:'low',v:f.v,u:o.v,m:f1.lm,w:r.c.dip?'':'曲がりの中ほど'}},nt)}};
    w.append(x,D);B.append(w)}
  B.append(el('p',(no.length?no.join('、')+'は、はっきりした減速がありません。':'')+'車速から計算した、減速が始まった所です（ペダルを踏んだ所ではありません）。1周ごとの2〜3mの違いは誤差に入ります。','small'));return B}
function showDigest(s){
  const old=$('dig');if(old)old.remove();
  const d=digest(s.o,s.cs),g=el('dialog'),box=(...x)=>{const b=el('section','','dgB');b.append(...x);return b},head=(a,b)=>{const h=el('div','','dgH');h.append(el('h3',a));if(b)h.append(el('span',b,'small'));return h},w=new Date(s.log.when);
  g.id='dig';g.setAttribute('aria-labelledby','digT');
  const st=el('style');st.textContent=`#dig{width:min(560px,96vw);max-height:94dvh;padding:0;background:var(--bg)}#dig .dgI{display:grid;gap:var(--s12);padding:var(--s12)}#dig h2{font-size:var(--t20);margin:0}#dig h3{font-size:var(--t16);margin:0}
#dig .dgB{background:var(--card);border-radius:var(--r16);padding:var(--s16);margin:0;display:grid;gap:var(--s8)}#dig .dgH{display:flex;justify-content:space-between;align-items:baseline;gap:var(--s8);flex-wrap:wrap}
#dig .dgT{font-size:var(--t44);font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}#dig .dg2{display:grid;grid-template-columns:1fr 1fr;gap:var(--s12);border-top:1px solid var(--line);padding-top:var(--s8)}#dig .dg2 b{font-size:var(--t20);font-variant-numeric:tabular-nums;display:block}
#dig ol{list-style:none;margin:0;padding:0}#dig ol li{border-top:1px solid var(--line);padding:var(--s8) 0;font-size:var(--t16);font-weight:700}#dig ol .small{display:block;font-weight:400}#dig ol li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:var(--s8);align-items:center}#dig ol button{min-height:40px;padding:var(--s4) var(--s12);font-size:var(--t14)}
#digGoal>div:not(.dgH){display:grid;grid-template-columns:1.4em minmax(0,1fr);border-top:1px solid var(--line);padding:var(--s8) 0;font-size:var(--t16)}#digGoal>div .small{grid-column:2}#digGoal b.up,#digGoal b.dn{font-size:var(--t20)}
#dig .dgR{display:grid;grid-template-columns:min(var(--nw,5.2em),42%) minmax(0,1fr) 6.6em;gap:var(--s2) var(--s12);align-items:center;width:100%;text-align:left;border:0;border-top:1px solid var(--line);border-radius:0;background:transparent;padding:var(--s8) 0;min-height:44px;font-variant-numeric:tabular-nums}@media(max-width:599px){#dig .nm .dgR{grid-template-columns:minmax(0,1fr) 6.6em}#dig .nm .dgR>:first-child{grid-column:1/-1}}#dig .dgR i{display:block;height:9px;border-radius:var(--r8);background:var(--acc)}#dig .dgR .small{text-align:right}
#dig .bkR{border-top:1px solid var(--line)}#dig .bkR>button{display:block;width:100%;text-align:left;border:0;border-radius:0;background:transparent;padding:var(--s12) 0 var(--s8);font-size:var(--t16);line-height:1.5}#dig .bkR>button .dgH{flex-wrap:nowrap}#dig svg{display:block;width:100%;height:auto}#dig svg text{font-size:var(--t12);fill:var(--mute)}#dig svg .f{fill:var(--acc)}#dig svg .o{fill:var(--mute);fill-opacity:.5}#dig svg circle{stroke:var(--card)}#dig svg line{stroke:var(--line)}
#dig .bkD{display:grid;gap:var(--s12);padding:var(--s2) 0 var(--s16)}#dig .bkD .dg2{border:0;padding:0}#dig .bkD .dg2>div{background:var(--bg);border-radius:var(--r8);padding:var(--s8) var(--s12)}#dig .bkK{display:flex;gap:var(--s16);flex-wrap:wrap}#dig .bkK i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:var(--s4);background:var(--acc)}#dig .bkK span+span i{background:var(--mute);opacity:.6;width:8px;height:8px}
#dig .small{font-size:var(--t14);color:var(--mute);margin:0}#dig label{display:flex;align-items:center;gap:var(--s8);font-size:var(--t16)}#dig label input{min-height:auto;width:20px;height:20px;flex:none}#dig select{min-height:38px;padding:var(--s4) var(--s8);font-size:var(--t16);max-width:60%}
#dig .dgE{position:sticky;bottom:0;display:flex;justify-content:space-between;align-items:center;gap:var(--s12);padding:var(--s12) var(--s12);background:var(--bg);border-top:1px solid var(--line)}#dig .up{color:var(--good);font-weight:700}#dig .dn{color:var(--acc);font-weight:700}`;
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
    L.classList.toggle('nm',by.some(r=>s.label(r.i).length>6));L.style.setProperty('--nw',Math.max(5.2,...by.map(r=>s.label(r.i).length+.2))+'em'); // 棒の始まりをそろえるため、名前の幅は一番長いものに合わせる
    for(const r of by){const b=el('button','','dgR'),bar=el('span'),i=el('i'),v=el('span');i.style.width=Math.max(2,r.gain/mx*100)+'%';bar.append(i);v.append(el('b',r.gain.toFixed(2)),el('span','　±'+r.sd.toFixed(2),'small'));b.append(el('span',s.label(r.i)),bar,v);b.setAttribute('aria-label',s.label(r.i)+'。伸びしろ '+r.gain.toFixed(2)+'秒、ばらつき '+r.sd.toFixed(2)+'秒。押すと比べる');b.onclick=()=>{g.close();s.go(r,d)};L.append(b)}
    L.append(el('p','押すと、一番速かった周とベストの周をそのコーナーで比べます。'+(s.log.rough?'位置の記録が粗いログなので、コーナーごとの数字は目安です。':'')+(s.o.auto?'計測線は仮の位置です。':''),'small'));I.append(L);
    const bk=brakeBox(d,s,box,head,(b,r,n)=>{goalB.push([b,r,n]);goals(carNow)},r=>{g.close();s.go(r,d)});if(bk)I.append(bk)}
  else I.append(box(el('p','ベストに近い周が3周以上あると、理論ベストと、次に試すこと、コーナーの伸びしろが出ます。','small')));
  // 自分用セクター
  const SC=secOf(s.o);if(SC.length){
    const Z=SC.map(c=>secBest(s.o,c)),F=d.F.length?d.F:[s.o.best],sum=Z.reduce((a,z)=>a+z.t,0),x=box(head('セクタータイム','全部そろえば '+digTm(sum)),secTable(['','最速',...(F.length>1?['平均']:[]),'ベストの周'],SC.map((c,i)=>{const b=secTime(s.o.best,c);return [secLabel(c),(()=>{const v=el('span',Z[i].t.toFixed(2));v.append(el('span',' '+Z[i].n+'周','small'));return v})(),...(F.length>1?[(F.reduce((a,q)=>a+secTime(q,c),0)/F.length).toFixed(2)]:[]),b.toFixed(2)+(Z[i].n===s.o.best.n?' ★':'')]})));
    const dt=el('details'),sm=el('summary','全部の周のセクタータイム');sm.style.cssText='cursor:pointer;padding:var(--s12) 0';dt.append(sm);dt.ontoggle=()=>{if(dt.open&&dt.childNodes.length<2)dt.append(secTable(['周','タイム',...SC.map(c=>'S'+c.sec)],s.o.laps.map(q=>[q.n+(q.n===s.o.best.n?' ★':''),digTm(q.T),...SC.map((c,i)=>el(Z[i].n===q.n?'b':'span',secTime(q,c).toFixed(2),Z[i].n===q.n?'up':''))])))};x.append(dt);x.id='digSec';I.append(x)}
  I.append(memo);const e=el('div','','dgE'),lb=el('label'),cb=el('input'),x=el('button','閉じる','pri');cb.type='checkbox';cb.checked=LS.get('digestAuto')!=='0';cb.onchange=()=>LS.set('digestAuto',cb.checked?'1':'0');lb.append(cb,'読み込んだら自動で開く');x.id='digX';x.onclick=()=>g.close();e.append(lb,x);
  g.append(st,I,e);g.onclose=()=>g.remove();document.body.append(g);g.showModal();I.scrollTop=0;
  // 目標：この走行より前に決めたものの結果と、「目標にする」ボタン
  let carNow='';const goals=c=>{carNow=c;const abs=s.log.abs,rec=goalRec(pl,c),L=(rec?rec.items:[]).filter(q=>q.abs<abs-60).map(q=>[q,goalJudge(s.o,s.cs,d.F,q)]).filter(z=>z[1]);res.hidden=!L.length;
    if(L.length){const n=L.filter(z=>z[1].done).length;res.replaceChildren(head('目標の結果',L.length+'つ中'+n+'つ達成'),...L.map(([q,j])=>{const x=el('div');x.append(el('b',j.done?'✓':'✕',j.done?'up':'dn'),el('span',goalName(q)+'　'+goalText(q)+(j.done?'：達成':'')),el('span',j.near+(j.hit&&!j.done?'（半分以上で達成）':''),'small'));return x}))}
    for(const [b,r,N=goalN] of goalB){const nm=s.label(r.i),rc=goalGeo(s.o,r.c.m),same=q=>q.k===r.tip.k&&goalSame(q,r.i,rc)&&Math.abs(q.abs-abs)<60,has=rec&&rec.items.some(same);b.textContent=has?'✓ 目標':'目標にする';b.setAttribute('aria-pressed',!!has);
      b.onclick=()=>{const it=rec?rec.items:[];if(has)goalSave(pl,c,it.filter(q=>!same(q)));else{const k=it.filter(q=>!goalSame(q,r.i,rc));if(k.length>=GOAL_MAX){N.textContent='目標は'+GOAL_MAX+'つまでです。Log Garageのコースの枠か、Log Diffの「次の目標」から、どれかを外してください。';return}goalSave(pl,c,[...k,goalOf(s.o,r,nm,abs)])}N.textContent='';goals(c);if(s.changed)s.changed()}}};
  goals('');
  // 自分で書いた目標は、できたかどうかを自分で付ける
  const own=box(),owns=()=>{const T=todoOf(pl).filter(t=>!t.ok||own.dataset[t.id]);own.hidden=!T.length;own.replaceChildren(head('自分で書いた目標'),...T.map(t=>{const r=el('div','','dgH'),b=el('button',t.ok?'✓ できた':'できた');r.style.cssText='flex-wrap:nowrap;align-items:center;border-top:1px solid var(--line);padding-top:var(--s8)';b.style.flex='none';b.setAttribute('aria-pressed',!!t.ok);b.setAttribute('aria-label','「'+t.n+'」ができた');b.onclick=()=>{own.dataset[t.id]=1;todoPut({...t,ok:t.ok?0:Date.now(),ed:Date.now()});owns();if(s.changed)s.changed()};const n=el('span',t.n);n.style.overflowWrap='anywhere';r.append(n,b);return r}))};own.id='digOwn';owns();res.after(own);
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
    showDigest({o,cs,log,id,title,changed,label:i=>cornerLabel(o,cs,i),go:async q=>{if(!await dbSet('dayNow',r)){fail('開けませんでした。端末の空き容量を確認してください。');return}LS.set('dayLast','now');LS.set('dayGo',JSON.stringify({m:(q.c.s+q.c.e)/2,n:q.n,n2:q.n2}));location.href='day.html'}})}catch(x){fail('この走行のまとめを作れませんでした。')}}

// ===== 走行をまたいだ集計（トップページの「いつも差が出る所」） =====
// 走行ごとの結果は、要約の dg に残して使い回す：{s:計算したときの条件, rows:[{i:コーナーの番号, c:[経度,緯度], g:伸びしろ, r:その日の順位, t:することといまの値}]}。速い周が足りなければ rows は空
const dgKey=m=>'2|'+m.sig+'|'+m.more.join();
async function dgOf(m){
  if(m.dg&&m.dg.s===dgKey(m))return m.dg;let rows=[];
  try{const r=await garage.get(m.id),{log}=openRec(r),o=build(log,courses.resolve(log).crs),d=digest(o,corners(o));if(d.rows)rows=[...d.rows].sort((a,b)=>b.gain-a.gain).map((q,k)=>({i:q.i,c:goalGeo(o,q.c.m),g:q.gain,r:k+1,t:q.tip&&q.tip.t}))}catch(e){}
  m.dg={s:dgKey(m),rows};await garage.setDg(m.id,m.dg);return m.dg}
// 新しい順の走行（要約）から、差が大きかったコーナー（各走行の3番目まで、0.05秒以上）を場所ごとに集める。半分より多く出たものだけを、効果の大きい順に
function dgSum(L){
  const D=L.map(m=>m.dg).filter(d=>d&&d.rows.length),P=[];
  for(const d of D)for(const q of d.rows){const k=Math.cos(q.c[1]*Math.PI/180);let p=P.find(p=>Math.hypot((p.c[0]-q.c[0])*k,p.c[1]-q.c[1])*111320<40);if(!p)P.push(p={c:q.c,i:q.i,all:[],hit:0,t:null});p.all.push(q.g);if(q.r<=3&&q.g>=.05){p.hit++;p.t=p.t||q.t}}
  return {n:D.length,top:P.filter(p=>p.hit*2>D.length).map(p=>({...p,g:p.all.reduce((a,b)=>a+b,0)/p.all.length})).sort((a,b)=>b.g*b.hit-a.g*a.hit).slice(0,3)}}
