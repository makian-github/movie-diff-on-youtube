// タイムの推移。Log Home のコースの欄に出す小さなグラフと、押すと重ねて開く画面。index.html で使う（garage.js と goals.js のあとに読み込む）。
'use strict';
const trTm=t=>t>=60?Math.floor(t/60)+':'+(t%60).toFixed(2).padStart(5,'0'):t.toFixed(2),trDay=a=>{const w=new Date(a*1000);return w.getFullYear()+'/'+(w.getMonth()+1)+'/'+w.getDate()};
// 天気を1文字で。日付の下に並べるため
const trWx=c=>{const n=WXN(c);return !n?'':c>=95?'雷':n.includes('雪')?'雪':n.includes('雨')?'雨':n.includes('霧')?'霧':c<=2?'晴':'曇'},trWet=w=>!!w&&w.c>=51;
// R：同じコース・同じ車の走行（garageEntries の形）。結果：{runs, days} どちらも古い順の [{e, n:その日の何本目か（1本だけなら0）, c:本数}]。days は、その日に一番速かった走行
function trendOf(R){
  const D=new Map();for(const e of R.filter(e=>e.best&&e.abs!=null).sort((a,b)=>a.abs-b.abs)){const k=trDay(e.abs);D.has(k)?D.get(k).push(e):D.set(k,[e])}
  const runs=[...D.values()].flatMap(L=>L.map((e,i)=>({e,n:L.length>1?i+1:0,c:L.length}))),days=[...D.values()].map(L=>({e:L.reduce((a,b)=>b.best<a.best?b:a),n:0,c:L.length}));return {runs,days}}
// 縦の位置。上ほど速い。ベストより1割を超えて遅い走行は、下の端に置く（入れると、速い走行どうしの差がつぶれるため）。雨や雪の日も、目盛りを決めるのには使わない
function trScale(L,y0,y1,avg){
  const B=Math.min(...L.map(p=>p.e.best)),ok=p=>p.e.best<=B*1.1,F=L.filter(p=>ok(p)&&!trWet(p.e.m&&p.e.m.wx)),V=(F.length>1?F:L.filter(ok)).flatMap(p=>[p.e.best,avg&&p.e.m&&p.e.m.avg]).filter(v=>v&&v<=B*1.1),hi=Math.max(...V,B+.1);return {B,hi,ok,Y:v=>y0+(Math.min(v,hi)-B)/(hi-B)*(y1-y0)}}
// コースの欄に出すボタン。2日以上走っていなければ null
function trendCard(R,name,car,fail){
  const t=trendOf(R),L=t.days;if(L.length<2)return null;
  const b=el('button','','trC'),s=el('span'),c=el('canvas'),B=Math.min(...L.map(p=>p.e.best)),up=L[0].e.best-B;c.setAttribute('aria-hidden','true');
  s.append(el('b','タイムの推移'),el('span',L.length+'日・'+t.runs.length+'本で '+(up>=.005?up.toFixed(2)+'秒 速く':'はじめの日がベスト'),'small'));b.append(s,c);b.onclick=()=>trendOpen(t,name,car,fail);
  const draw=()=>{const z=canvas2d(c);if(!z)return;const {g,w,h}=z,{Y}=trScale(L,7,h-6),P=L.map((p,i)=>[6+i/(L.length-1)*(w-13),Y(p.e.best)]),k=L.findIndex(p=>p.e.best===B);poly(g,P,p=>p,col('ink'),2);g.beginPath();g.arc(...P[k],4.5,0,7);g.fillStyle=col('good');g.fill()};
  new ResizeObserver(draw).observe(c);return b}
function trendOpen(t,name,car,fail){
  let by=LS.get('trendBy')==='r'?'runs':'days',L=t[by],sel=L.length-1,pts=[];
  const d=el('dialog'),hd=el('div','','trH'),h=el('h2','タイムの推移'),x=el('button','閉じる'),seg=el('div','','cars'),lg=el('p','','small'),c=el('canvas'),bx=el('div','','trB'),nav=el('div','','row'),pv=el('button','‹ 前'),nx=el('button','次 ›'),go=el('button','Log Diffで前と比べる','pri'),er=el('p','','small');
  d.id='trD';h.id='trT';d.setAttribute('aria-labelledby','trT');hd.append(h,x);x.id='trX';x.onclick=()=>d.close();d.onclose=()=>{ro.disconnect();d.remove()};d.onclick=e=>{if(e.target===d)d.close()};er.setAttribute('role','alert');er.style.color='var(--acc)';bx.setAttribute('aria-live','polite');c.setAttribute('role','img');go.id='trGo';
  seg.setAttribute('role','group');seg.setAttribute('aria-label','まとめ方');
  for(const [k,n] of [['days','日ごと'],['runs','走行ごと']]){const b=el('button',n);b.dataset.by=k;b.onclick=()=>{const was=L[sel].e;by=k;LS.set('trendBy',k==='runs'?'r':'');L=t[k];sel=Math.max(0,L.findIndex(p=>p.e===was||k==='days'&&trDay(p.e.abs)===trDay(was.abs)));show()};seg.append(b)}
  const graph=()=>{
    const z=canvas2d(c);if(!z)return;const {g,w,h}=z,n=L.length,x0=50,x1=w-16,y0=14,y1=h-76,{B,hi,ok,Y}=trScale(L,y0,y1-10,true),X=i=>n<2?(x0+x1)/2:x0+i/(n-1)*(x1-x0),mu=col('mute'),ink=col('ink'),good=col('good'),blue=col('b'),card=col('card');
    g.font='12px system-ui,sans-serif';g.textBaseline='middle';
    const st=[.1,.2,.5,1,2,5,10].find(s=>(hi-B)/s<=4)||20;g.textAlign='right';g.lineWidth=1;for(let v=Math.ceil((B-1e-6)/st)*st;v<=hi+1e-6;v+=st){g.strokeStyle=col('line');g.beginPath();g.moveTo(x0,Y(v));g.lineTo(x1,Y(v));g.stroke();g.fillStyle=mu;g.fillText(v>=60?Math.floor(v/60)+':'+(v%60).toFixed(1).padStart(4,'0'):v.toFixed(1),x0-8,Y(v))}
    g.strokeStyle=mu;g.beginPath();g.moveTo(X(sel),y0-8);g.lineTo(X(sel),y1);g.stroke();
    // 平均（点線）とベスト
    g.setLineDash([5,4]);poly(g,L.map((p,i)=>[X(i),ok(p)&&p.e.m&&p.e.m.avg&&p.e.best<=hi?Y(p.e.m.avg):NaN]),p=>p,blue,1.5);g.setLineDash([]);poly(g,L.map((p,i)=>[X(i),Y(p.e.best)]),p=>p,ink,2);
    let pb=1e9;pts=L.map((p,i)=>{const up=i>0&&p.e.best<pb,q=[X(i),Y(p.e.best)],r=(i===sel?7:5)-(n>24?1.5:0),f=up?good:ink;pb=Math.min(pb,p.e.best);g.beginPath();if(ok(p))g.arc(...q,r,0,7);else{g.moveTo(q[0]-r,q[1]-2);g.lineTo(q[0]+r,q[1]-2);g.lineTo(q[0],q[1]+r);g.closePath()}
      const wet=trWet(p.e.m&&p.e.m.wx);g.fillStyle=ok(p)&&!wet?f:card;g.fill();g.strokeStyle=ok(p)&&!wet?card:f;g.lineWidth=ok(p)&&!wet?1.5:2;g.stroke();return q});
    // 日付・天気・気温・年。詰まるときは間引く。選んでいる点は必ず出し、重なる隣を消す
    g.textAlign='center';let end=-99,yr='';const sh=new Set([sel]),day=i=>trDay(L[i].e.abs);
    for(let i=0;i<n;i++){if(i&&day(i)===day(i-1))continue;if(X(i)-end<38||Math.abs(X(i)-X(sel))<38)continue;sh.add(i);end=X(i)}
    for(const i of [...sh].sort((a,b)=>a-b)){const {e}=L[i],[y,m,dd]=day(i).split('/'),wx=e.m&&e.m.wx,a=clamp(X(i),x0-12,w-18);g.font=(i===sel?'700 ':'')+'12px system-ui,sans-serif';g.fillStyle=i===sel?ink:mu;[m+'/'+dd,wx?trWx(wx.c):'',wx?Math.round(wx.t)+'℃':'',y!==yr?y:''].forEach((s,k)=>s&&g.fillText(s,a,y1+12+k*17));yr=y}};
  const show=()=>{
    press('#trD [data-by]','by',by);const p=L[sel],e=p.e,q=L[sel-1],m=e.m,df=q?e.best-q.e.best:0,B=Math.min(...L.map(p=>p.e.best)),tm=el('div','','trR');
    tm.append(el('b',trDay(e.abs)+(p.n?'（'+p.n+'本目）':'')),el('b',(e.best===B?'★ ':'')+trTm(e.best),'t'));
    bx.replaceChildren(tm,...[[q?'前より '+(df<0?'−':'+')+Math.abs(df).toFixed(2)+'秒':'',m&&m.avg?'平均 '+trTm(m.avg):'',by==='days'&&p.c>1?p.c+'本のうち一番速い走行':''],[m?wxText(m.wx):'動画だけの走行',m?setText(m.set):'']].map(a=>a.filter(Boolean).join('・')).filter(Boolean).map(s=>el('p',s,'small')));
    const wet=L.some(p=>trWet(p.e.m&&p.e.m.wx)),slow=L.some(p=>p.e.best>B*1.1);lg.replaceChildren(...[['','','上ほど速い'],['●','var(--good)','自己ベスト更新'],['┄','var(--b)','平均'],wet&&['○','var(--ink)','雨・雪'],slow&&['▽','var(--ink)','大きく遅い走行']].filter(Boolean).map(([m,k,n])=>{const s=el('span');s.style.cssText='display:inline-block;margin-right:var(--s12)';if(m)s.append(css2(m,k),' ');s.append(n);return s}));
    pv.disabled=!sel;nx.disabled=sel===L.length-1;go.hidden=!(m&&q&&q.e.m);c.setAttribute('aria-label','ベストの推移。'+L.map(p=>trDay(p.e.abs)+' '+trTm(p.e.best)).join('、'));graph()};
  const css2=(t,k)=>{const s=el('span',t);s.style.cssText='color:'+k+';font-weight:700';return s};
  pv.onclick=()=>{if(sel)sel--;show()};nx.onclick=()=>{if(sel<L.length-1)sel++;show()};
  c.onclick=ev=>{const u=ev.clientX-c.getBoundingClientRect().left;sel=pts.reduce((a,p,i)=>Math.abs(p[0]-u)<Math.abs(pts[a][0]-u)?i:a,0);show()};
  // 選んだ走行を「今日」、その1つ前を「過去」に入れて開く
  go.onclick=async()=>{er.textContent='';go.disabled=true;const [a,b]=await Promise.all([L[sel],L[sel-1]].map(p=>garage.get(p.e.m.id)));
    if(!a||!b||!await dbSet('dayNow',a)||!await dbSet('dayPast',b)){er.textContent='開けませんでした。端末の空き容量を確認してください。';go.disabled=false;return}LS.set('dayLast','now');LS.set('dayGo','');location.href='day.html'};
  nav.append(pv,nx);const cr=el('p','','small');if(t.runs.some(p=>p.e.m&&p.e.m.wx)){const a=wxCredit();a.style.color='inherit';cr.append(a)}
  d.append(hd,el('p',[name,car].filter(Boolean).join('・'),'small'),seg,lg,c,bx,nav,go,er,cr);document.body.append(d);d.showModal();
  const ro=new ResizeObserver(graph);ro.observe(c);show()}
