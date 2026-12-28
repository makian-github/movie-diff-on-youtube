// 走行ログ（.bon4）とコース図の読み取り・ラップの切り出し。log.html と day.html で共通に使う。
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// ===== 端末内の保存 =====
// 端末が接続を切ることがあるので、失敗したら1回だけつなぎ直す
const dbOpen=()=>new Promise(r=>{try{const q=indexedDB.open('runlog',1);q.onupgradeneeded=()=>q.result.createObjectStore('f');q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}catch(e){r(null)}});
let db=dbOpen();
const dbDo=async(mode,f)=>{for(let i=0;i<2;i++){const d=await db,z=d&&await new Promise(r=>{try{const t=d.transaction('f',mode),q=f(t.objectStore('f'));t.oncomplete=()=>r({v:q.result});t.onerror=t.onabort=()=>r(null)}catch(e){r(null)}});if(z)return z;db=dbOpen()}return null};
const dbGet=async k=>{const z=await dbDo('readonly',s=>s.get(k));return z?z.v:null};
const dbSet=async(k,v)=>!!await dbDo('readwrite',s=>v==null?s.delete(k):s.put(v,k)); // 保存できたら true

// ===== ログの読み取り（.bon4：先頭8バイト＋26バイト×記録数） =====
function parseLog(buf){
  const d=new DataView(buf),n=Math.floor((buf.byteLength-8)/26);if(n<100)throw 'ログが短すぎるか、形式が違います';
  const t=[],la=[],lo=[],v=[];let day=0,prev=-1,when=0,abs=0;
  for(let i=0;i<n;i++){const o=8+i*26,yr=d.getUint16(o+18,true),h=d.getUint8(o+22),mi=d.getUint8(o+23),s=d.getUint8(o+24),c=d.getUint8(o+25);
    if(yr<2000||yr>2100||h>23||mi>59||s>60||c>99){if(i<50)throw 'この形式のログは読み取れません（.bon4を選んでください）';continue}
    let T=h*3600+mi*60+s+c/100+day;if(prev>=0&&T<prev-43200){day+=86400;T+=86400}if(T<=prev)continue;prev=T;
    if(!when){when=Date.UTC(yr,d.getUint8(o+20)-1,d.getUint8(o+21),h,mi,s);abs=when/1000+c/100} // ログの時刻は世界標準時
    t.push(T);v.push(d.getUint16(o+2,true)*.036);la.push(d.getInt32(o+4,true)/1e7);lo.push(d.getInt32(o+8,true)/1e7)}
  if(t.length<100)throw 'この形式のログは読み取れません';
  const t0=t[0];return {t:t.map(q=>q-t0),la,lo,v,key:buf.byteLength+'_'+t0.toFixed(2),when,abs}
}
const parsePth=s=>[...s.matchAll(/<path>([\s\S]*?)<\/path>/g)].map(m=>m[1].trim().split(/\r?\n/).map(l=>l.split(',').map(Number)).filter(p=>p.length>1&&isFinite(p[0])&&isFinite(p[1]))).filter(p=>p.length>1);
// 計測線の .cln は「本数」のあとに、1本につき緯度・経度×2点が1行ずつ並ぶ
const parseCln=s=>{if(s.includes(','))return null;const a=s.trim().split(/\s+/).map(Number),k=a[0];if(!a.every(isFinite)||!Number.isInteger(k)||k<1||a.length<1+k*4)return null;const p=[[a[2],a[1]],[a[4],a[3]]];return p.every(q=>Math.abs(q[1])<=90&&Math.abs(q[0])<=180)?p:null};

// base を渡すと、別のログを base と同じ座標・計測線・距離の基準で組み立てる
function build(log,crs,base){
  const n=log.t.length,la0=base?base.la0:log.la.reduce((a,b)=>a+b)/n,lo0=base?base.lo0:log.lo.reduce((a,b)=>a+b)/n,R=Math.PI/180,w=1-.00669438*Math.sin(la0*R)**2;
  const kx=R*6378137*Math.cos(la0*R)/Math.sqrt(w),ky=R*6335439/w**1.5,X=lo=>(lo-lo0)*kx,Y=la=>(la-la0)*ky;
  const o={t:log.t,v:log.v,x:log.lo.map(X),y:log.la.map(Y),key:log.key,la0,lo0,kx,ky,edges:[],cl:null,auto:true},more=['thr','rpm'].filter(k=>log[k]);for(const k of more)o[k]=log[k]; // more：RaceChronoの値
  if(crs&&crs.pth)o.edges=crs.pth.map(p=>p.map(q=>[X(q[0]),Y(q[1])])).filter(p=>p.every(q=>Math.hypot(q[0],q[1])<8000));
  // G：0.5秒幅の最小二乗で速度と位置を微分
  o.ax=new Float32Array(n);o.ay=new Float32Array(n);
  for(let i=0;i<n;i++){const a=Math.max(0,i-5),b=Math.min(n-1,i+5);if(b-a<6||o.t[b]-o.t[a]>1)continue;
    let sw=0,st=0,sv=0,stt=0,stv=0;for(let j=a;j<=b;j++){const T=o.t[j]-o.t[i];sw++;st+=T;sv+=o.v[j];stt+=T*T;stv+=T*o.v[j]}
    o.ax[i]=(sw*stv-st*sv)/(sw*stt-st*st)/3.6/9.81;
    if(o.v[i]>10){const h1=Math.atan2(o.y[i]-o.y[a],o.x[i]-o.x[a]),h2=Math.atan2(o.y[b]-o.y[i],o.x[b]-o.x[i]);let dh=h2-h1;dh=Math.atan2(Math.sin(dh),Math.cos(dh));o.ay[i]=-dh/((o.t[b]-o.t[a])/2)*o.v[i]/3.6/9.81}}
  const cut=(P,Q)=>{const ex=Q[0]-P[0],ey=Q[1]-P[1],e2=ex*ex+ey*ey,s=i=>-(o.x[i]-P[0])*ey+(o.y[i]-P[1])*ex,l=i=>((o.x[i]-P[0])*ex+(o.y[i]-P[1])*ey)/e2,c=[];
    let a=s(0);for(let i=1;i<n;i++){const b=s(i);if((a<0)!==(b<0)&&l(i)>=0&&l(i)<=1&&o.v[i]>25)c.push({t:o.t[i-1]+a/(a-b)*(o.t[i]-o.t[i-1]),d:Math.sign(b-a)});a=b}
    const up=c.filter(q=>q.d>0).length*2>=c.length?1:-1;return c.filter(q=>q.d===up).map(q=>q.t).filter((q,i,z)=>!i||q-z[i-1]>10)};
  let c=[];
  if(base){o.cl=base.cl;c=cut(...o.cl);o.auto=false;if(c.length<2)throw 'もう1つのログと同じ計測線を通る周が見つかりませんでした'}
  else if(crs&&crs.cln){o.cl=crs.cln.map(q=>[X(q[0]),Y(q[1])]);c=cut(...o.cl);o.auto=c.length<2}
  if(o.auto){ // 最高速の地点に、進行方向と直角に置く
    let m=0;for(let i=5;i<n-5;i++)if(o.v[i]>o.v[m])m=i;m=clamp(m,5,n-6);const hx=o.x[m+4]-o.x[m-4],hy=o.y[m+4]-o.y[m-4],h=Math.hypot(hx,hy)||1;
    o.cl=[-1,1].map(q=>[o.x[m]-hy/h*15*q,o.y[m]+hx/h*15*q]);c=cut(...o.cl)}
  if(c.length<2)throw '周回を見つけられませんでした';
  const idx=T=>{let a=0,b=n-1;while(a<b){const m=(a+b)>>1;o.t[m]<T?a=m+1:b=m}return a};
  o.at=T=>{T=clamp(T,o.t[0],o.t[n-1]);const j=Math.max(1,idx(T)),i=j-1,f=clamp((T-o.t[i])/(o.t[j]-o.t[i]),0,1),g=k=>o[k][i]+(o[k][j]-o[k][i])*f;const r={x:g('x'),y:g('y'),v:g('v'),ax:g('ax'),ay:g('ay')};for(const k of more)r[k]=g(k);if(log.gear)r.gear=log.gear[f<.5?i:j];return r};
  o.more=more;
  o.laps=c.slice(1).map((e,i)=>({n:i+1,s:c[i],e,T:e-c[i]}));
  for(const q of o.laps){q.p=[];for(let T=q.s;T<q.e;T+=.1)q.p.push({t:T-q.s,...o.at(T)});q.p.push({t:q.T,...o.at(q.e)});let s=0;q.p.forEach((p,i)=>{if(i)s+=Math.hypot(p.x-q.p[i-1].x,p.y-q.p[i-1].y);p.s=s})}
  o.best=o.laps.reduce((a,b)=>b.T<a.T?b:a);
  // 各周の位置を、ベストの走行ラインに沿った距離へ投影
  let ref=base&&base.ref;
  if(!ref){ref=[];const B=o.best.p;for(let s=0,i=1;s<B.at(-1).s;s++){while(B[i].s<s)i++;const f=(s-B[i-1].s)/((B[i].s-B[i-1].s)||1);ref.push([B[i-1].x+(B[i].x-B[i-1].x)*f,B[i-1].y+(B[i].y-B[i-1].y)*f])}}
  o.ref=ref;o.len=ref.length;
  for(const q of o.laps){let cur=0,last=0;q.p.forEach((p,i)=>{let m=1e9,k=cur;for(let j=Math.max(0,cur-5);j<Math.min(ref.length,cur+40);j++){const e=(ref[j][0]-p.x)**2+(ref[j][1]-p.y)**2;if(e<m){m=e;k=j}}
    cur=k;const a=ref[Math.max(0,k-1)],b=ref[Math.min(ref.length-1,k+1)],h=Math.hypot(b[0]-a[0],b[1]-a[1])||1;last=p.m=clamp(Math.max(last,k+((p.x-ref[k][0])*(b[0]-a[0])+(p.y-ref[k][1])*(b[1]-a[1]))/h),0,o.len)});q.p[0].m=0;q.p.at(-1).m=o.len}
  return o}
function pick(p,key,val){let a=0,b=p.length-1;while(a<b){const m=(a+b)>>1;p[m][key]<val?a=m+1:b=m}const j=Math.max(1,a),i=j-1,f=clamp((val-p[i][key])/((p[j][key]-p[i][key])||1),0,1),r={};for(const k of ['t','x','y','v','m'])r[k]=p[i][k]+(p[j][k]-p[i][k])*f;for(const k of ['thr','rpm'])if(k in p[i])r[k]=p[i][k]+(p[j][k]-p[i][k])*f;if('gear'in p[i])r.gear=p[f<.5?i:j].gear;return r}

// ===== 選んだファイルの確認 =====
const KIND={log:{n:'走行ログ',x:'bon4'},pth:{n:'コース図',x:'pth'},cln:{n:'計測線',x:'cln'},rc:{n:'RaceChronoのデータ',x:'rcz'}};
const extOf=n=>{const m=n.match(/\.([^.]+)$/);return m?m[1].toLowerCase():''};
const extTxt=x=>x?'拡張子が .'+x:'拡張子がないファイル';
// 中身から種類を見分ける
async function inspect(f){
  const r={f,x:extOf(f.name),kind:null,data:null};if(f.size>60e6)return r;const b=await f.arrayBuffer();
  try{r.data=parseLog(b);r.kind='log';r.buf=b;return r}catch(e){}
  const u=new Uint8Array(b,0,Math.min(40,b.byteLength)),rcz=u[0]===80&&u[1]===75;
  if(rcz||new TextDecoder().decode(u).includes('RaceChrono')){r.data=await(rcz?parseRcz(b):parseRcCsv(new TextDecoder().decode(b)));r.kind='rc';return r}
  if(b.byteLength<5e6){const t=new TextDecoder().decode(b);
    if(t.includes('<path>')){const d=parsePth(t);if(d.length){r.kind='pth';r.data=d;return r}}
    const l=parseCln(t);if(l){r.kind='cln';r.data=l}}
  return r}
// ログの走行ラインから、いちばん近い点までの距離（m）
function awayFrom(log,pts){let m=1e12;const k=Math.cos(log.la[0]*Math.PI/180),st=Math.max(1,Math.floor(log.la.length/3000)),sp=Math.max(1,Math.floor(pts.length/300));
  for(let j=0;j<pts.length;j+=sp)for(let i=0;i<log.la.length;i+=st)m=Math.min(m,((pts[j][0]-log.lo[i])*k)**2+(pts[j][1]-log.la[i])**2);return Math.sqrt(m)*111320}
const FAR=60,farTxt=m=>m>=1000?'約'+(m/1000).toFixed(m<10000?1:0)+'km':'約'+Math.round(m)+'m';
const clnPts=l=>[l[0],[(l[0][0]+l[1][0])/2,(l[0][1]+l[1][1])/2],l[1]];
