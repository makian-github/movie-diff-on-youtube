// 摩擦円（前後と左右のG）。Log Diff のコーナーの欄で使う。
// Gは、GPSの速度と向きから出した値（runlog.js の build）。細かい差より、線の形を見るためのもの。
'use strict';
const FC_DT=.05;
// 1周 q の、コーナー c の区間（c.a〜c.b）のG。0.05秒ごとの [左右G, 前後G, 距離]。GPSの細かい揺れを、前後0.1秒の平均でならす
const fcMemo=new WeakMap();
function fcPts(o,q,c){
  let M=fcMemo.get(q);if(!M)fcMemo.set(q,M=new Map());const k=c.a+'_'+c.b;if(M.has(k))return M.get(k);
  const t0=pick(q.p,'m',c.a).t,t1=pick(q.p,'m',c.b).t,n=Math.max(2,Math.ceil((t1-t0)/FC_DT)),R=[];for(let i=-2;i<=n+2;i++){const t=clamp(t0+i*FC_DT,0,q.T),a=o.at(q.s+t);R.push([a.ay,a.ax,pick(q.p,'t',t).m])}
  const P=[];for(let i=2;i<R.length-2;i++){let x=0,y=0;for(let j=-2;j<=2;j++){x+=R[i+j][0];y+=R[i+j][1]}P.push([x/5,y/5,R[i][2]])}M.set(k,P);return P}
// ブレーキを一番強く踏んだ所から、抜き終わるまでの間で、曲がり始めてからの一番低いG。ブレーキを残して曲がっていなければ null
function fcLow(o,q,c){
  const P=fcPts(o,q,c).filter(p=>p[2]<=c.e);if(P.length<5)return null;let i=0;P.forEach((p,j)=>{if(p[1]<P[i][1])i=j});if(P[i][1]>-.2)return null;
  let m=1e9,n=0;for(;i<P.length&&P[i][1]<-.1;i++)if(Math.abs(P[i][0])>.3){m=Math.min(m,Math.hypot(P[i][0],P[i][1]));n++}return n>=4?m:null}
// 濃く描く範囲 [はじめ,終わり]。入口から、横のGが一番大きい所を過ぎて加速を始めるまで
function fcMain(Q,c){const on=p=>p[1]<=.05;let i=Q.findIndex(on),m=0,j;if(i<0)i=0;Q.forEach((p,k)=>{if(p[2]<=c.e&&Math.abs(p[0])>Math.abs(Q[m][0]))m=k});for(j=Math.max(m,i);j<Q.length-1&&on(Q[j])&&Q[j][2]<=c.e;)j++;return [Math.min(i,j),j]}
const fcFast=o=>o.laps.filter(q=>q.T<=o.best.T*1.04).sort((a,b)=>a.T-b.T);
// 2つのログの、速い周どうしの真ん中の値。両方の周がほとんど重ならない（1周ずつ比べて9割以上で、同じ側が低い）ときだけ返す
function fcDiff(a,b,c){
  const f=o=>{const L=fcFast(o),V=L.map(q=>fcLow(o,q,c)).filter(v=>v!=null).sort((x,y)=>x-y),n=V.length;return n<4||n<L.length*.8?null:{V,n,m:(V[(n-1)>>1]+V[n>>1])/2}},x=f(a),y=f(b);if(!x||!y||Math.abs(x.m-y.m)<.08)return null;
  const w=x.V.reduce((k,u)=>k+y.V.reduce((l,v)=>l+(u<v?1:u===v?.5:0),0),0)/(x.n*y.n);return Math.max(w,1-w)>=.9?{a:x,b:y,w}:null}
// 欄の中身。A・B：{o:build の結果, q:周}（B はなくてもよい）、c：コーナー、far：別の日のログどうしか
function fcBox(A,B,c,far){
  const box=el('div','','fc'),cv=el('canvas'),t=el('div'),d=B&&far?fcDiff(A.o,B.o,c):null;cv.setAttribute('role','img');cv.setAttribute('aria-label','摩擦円。上がブレーキ、下が加速、左右が曲がる向きのG');
  t.append(el('b','摩擦円'));
  if(d){const r=el('div'),v=el('span','','fcV'),x=el('span',d.a.m.toFixed(2)+'G'),y=el('span',d.b.m.toFixed(2)+'G');x.style.color='var(--b)';y.style.color='var(--acc)';v.append(x,' → ',y);r.append(el('span','ブレーキを残して曲がる間の、一番低いG','small'),v,el('span','速い周の真ん中の値（'+d.a.n+'周と'+d.b.n+'周）。気温やタイヤでも変わります。','small'));t.append(r)}
  t.append(el('span','外側ほどグリップを使えています。へこみは、遅い原因とは限りません。細い線は、ほかの速い周です。','small'));box.append(cv,t);return box}
// 描く。ca・cb：なぞっている位置（周の頭からの秒数）。なければ点を出さない
function fcDraw(cv,A,B,c,ca,cb){
  const z=canvas2d(cv);if(!z)return;const {g,w,h}=z,one=!B||A.o===B.o,S=[{...A,co:'b',t:ca}].concat(B?[{...B,co:'acc',t:cb}]:[]),thin=[];
  for(const s of one?[S[0]]:S)for(const q of fcFast(s.o).filter(q=>!S.some(x=>x.q===q)).slice(0,5))thin.push({o:s.o,q,co:one?'mute':s.co});
  // 見る範囲。片側にしか曲がらないコーナーは、使わない側を切る
  const P=S.flatMap(s=>fcPts(s.o,s.q,c).filter(p=>p[2]<=c.e)),hi=(f,m)=>Math.max(m,...P.map(f))+.08,l=Math.max(...P.map(p=>p[0])),r=Math.max(...P.map(p=>-p[0])),L=l<.35&&r>l?.3:hi(p=>p[0],.6),R=r<.35&&l>=r?.3:hi(p=>-p[0],.6),U=hi(p=>-p[1],.5),D=Math.max(.3,hi(p=>p[1],.2)),top=16,bot=15,k=Math.min(w/(L+R),(h-top-bot)/(U+D)),X=(w-(L+R)*k)/2+L*k,Y=top+((h-top-bot)-(U+D)*k)/2+U*k,T=p=>[X-p[0]*k,Y+p[1]*k];
  g.save();g.beginPath();g.rect(0,top,w,h-top-bot);g.clip();g.strokeStyle=col('line');g.lineWidth=1;for(const v of [.5,1]){g.beginPath();g.arc(X,Y,v*k,0,7);g.stroke()}g.beginPath();g.moveTo(0,Y);g.lineTo(w,Y);g.moveTo(X,0);g.lineTo(X,h);g.stroke();
  // 加速している所と、コーナーを出たあとは薄くする
  const line=(s,lw,al)=>{const Q=fcPts(s.o,s.q,c),[i0,i1]=fcMain(Q,c);g.lineJoin='round';g.globalAlpha=al*.35;for(const q of [Q.slice(0,i0+1),Q.slice(i1)])poly(g,q,T,col(s.co),Math.max(1,lw*.5));g.globalAlpha=al;poly(g,Q.slice(i0,i1+1),T,col(s.co),lw)};
  for(const s of thin)line(s,1,.35);for(const s of S)line(s,2.8,1);g.globalAlpha=1;
  for(const s of S){if(s.t==null)continue;const Q=fcPts(s.o,s.q,c),i=Math.round((s.t-pick(s.q.p,'m',c.a).t)/FC_DT),p=Q[clamp(i,0,Q.length-1)];g.beginPath();g.arc(...T(p),6,0,7);g.fillStyle=col(s.co);g.fill();g.strokeStyle=col('card');g.lineWidth=2;g.stroke()}
  g.restore();g.fillStyle=col('mute');g.font='12px system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';const x=clamp(X,26,w-26);g.fillText('ブレーキ',x,7);g.fillText('加速',x,h-6);
  g.textAlign=R>=L?'left':'right';for(const v of [.5,1])if(v<U&&v*k>24)g.fillText(v===1?'1G':'0.5',X+(R>=L?4:-4),Y-v*k+8)}
