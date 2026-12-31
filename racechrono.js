// RaceChrono のデータ（.rcz、CSV v3）の読み取りと、.bon4 との時刻合わせ。log.html と day.html で共通に使う。
'use strict';
// グラフで切り替えられる値。k：グラフの目盛りにするときに割る数
const METRIC={v:{n:'車速',u:'km/h',k:1,st:40},thr:{n:'アクセル',u:'%',k:1,st:50},rpm:{n:'回転数',u:'rpm',k:1000,st:2}};
// アクセル全閉と全開のときの記録値（%）。S2000の値で固定。別の車のデータを使うときは、ここを見直す
const THR=[17/2.55,234/2.55]; // 6.67%と91.76%
// ギア比（1〜6速）と、最終減速比など（4.100×1.160）、タイヤ1周の長さ（約1.97m）。これも S2000 の値
const GEARS=[3.133,2.045,1.481,1.161,.97,.81],PER=4.1*1.16*1000/60/1.97; // GEARS[g]*PER：車速1km/hあたりの回転数
const mText=(m,p)=>p&&isFinite(p[m])?Math.round(p[m]).toLocaleString('ja-JP'):'–';

// ===== ファイルの読み取り。結果は {gps:{t,la,lo,v,hz}, ch:{spd,thr,rpm}, key}。時刻はすべて1970年からの秒 =====
async function unzip(buf){
  const d=new DataView(buf),u=new Uint8Array(buf),out={};let e=buf.byteLength-22,total=0;while(e>=0&&d.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw 'zipとして読み取れません';
  let p=d.getUint32(e+16,true);
  for(let i=d.getUint16(e+10,true);i>0;i--){if(d.getUint32(p,true)!==0x02014b50)break;
    const how=d.getUint16(p+10,true),cs=d.getUint32(p+20,true),us=d.getUint32(p+24,true),n=d.getUint16(p+28,true),name=new TextDecoder().decode(u.subarray(p+46,p+46+n)),o=d.getUint32(p+42,true);
    p+=46+n+d.getUint16(p+30,true)+d.getUint16(p+32,true);total+=us;if(total>200e6)throw 'ファイルが大きすぎます';
    const s=o+30+d.getUint16(o+26,true)+d.getUint16(o+28,true),b=u.subarray(s,s+cs),f=name.split('/').pop();if(!f||f in out)continue;
    out[f]=how===0?b.slice().buffer:how===8?()=>new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer():null}
  return {names:Object.keys(out),get:async f=>{const z=out[f];return typeof z==='function'?z():z||null}}}
// 中のファイル名は channel_種類_機器_項目_1_1（時刻）、_3_1（位置）、channel2_種類_機器_項目_項目_3（値）
async function parseRcz(buf){
  const z=await unzip(buf),ints=async f=>{const b=await z.get(f);return b?Array.from(new BigInt64Array(b.slice(0,b.byteLength>>3<<3)),x=>Number(x)/1000):null};
  let gps=null;
  for(const f of z.names){const m=f.match(/^(channel_\d+_\d+_0)_3_1$/);if(!m)continue;
    const t=await ints(m[1]+'_1_1'),b=await z.get(f);if(!t)continue;const q=new Int32Array(b),s=await z.get(m[1]+'_4_0'),v=s?new Int32Array(s):null,n=Math.min(t.length,q.length>>1);
    if(!gps||n>gps.t.length)gps={t:t.slice(0,n),la:Array.from({length:n},(_,i)=>q[i*2]/6e6),lo:Array.from({length:n},(_,i)=>q[i*2+1]/6e6),v:v?Array.from(v.subarray(0,n),x=>x*.0036):null}}
  if(!gps)throw 'RaceChronoの位置データが見つかりません';
  const ch={};
  for(const [k,id] of [['spd',4],['rpm',10024],['thr',10025]]){const f=z.names.find(f=>new RegExp('^channel2_\\d+_\\d+_'+id+'_'+id+'_3$').test(f));if(!f)continue;
    const t=await ints(f.replace('channel2_','channel_').replace(/_\d+_3$/,'_1_1')),b=await z.get(f);if(t&&b){const v=Array.from(new Float64Array(b.slice(0,b.byteLength>>3<<3)));if(v.length===t.length)ch[k]={t,v}}}
  return tidyRc(gps,ch)}
function parseRcCsv(s){
  const L=s.split(/\r?\n/),h=L.findIndex(l=>l.startsWith('timestamp,'));if(h<0||!/^Format,3/m.test(s.slice(0,400)))throw 'RaceChronoのCSVは「v3」の形式だけ読めます';
  const N=L[h].split(','),S=(L[h+2]||'').split(','),at=(n,q)=>N.findIndex((x,i)=>x===n&&q(S[i]||'')),G=x=>/gps/.test(x),O=x=>!/gps|calc/.test(x);
  const c={la:at('latitude',G),lo:at('longitude',G),gv:at('speed',G),hz:at('device_update_rate',G),spd:at('speed',O),rpm:at('rpm',O),thr:N.includes('accelerator_pos')?at('accelerator_pos',O):at('throttle_pos',O)};
  if(c.la<0||c.lo<0)throw 'RaceChronoの位置データが見つかりません';
  const gps={t:[],la:[],lo:[],v:[]},ch={},hz=[];for(const k of ['spd','rpm','thr'])if(c[k]>=0)ch[k]={t:[],v:[]};
  for(let i=h+3;i<L.length;i++){const a=L[i].split(','),t=+a[0];if(!t||a.length<N.length)continue;
    if(a[c.la]){gps.t.push(t);gps.la.push(+a[c.la]);gps.lo.push(+a[c.lo]);gps.v.push(a[c.gv]?+a[c.gv]*3.6:0);if(a[c.hz])hz.push(+a[c.hz])}
    for(const k in ch)if(a[c[k]]!==''){ch[k].t.push(t);ch[k].v.push(+a[c[k]])}}
  // CSVの位置は、測った点の間を直線でつないで20Hzにしてある。更新が遅い機器では、測った時刻（きりのよい秒）の点だけを使う
  const r=hz.sort((a,b)=>a-b)[hz.length>>1]||20;
  if(r<5){const T=1/r,keep=[];gps.t.forEach((t,i)=>{const k=Math.round(t/T),l=keep[keep.length-1],e=Math.abs(t-k*T);if(!l||l.k!==k)keep.push({k,e,i});else if(e<l.e)Object.assign(l,{e,i})});for(const k of ['t','la','lo','v']){const a=gps[k];gps[k]=keep.map(q=>a[q.i])}}
  return tidyRc(gps,ch)}
function tidyRc(g,ch){
  const d=g.t.slice(1).map((t,i)=>t-g.t[i]).sort((a,b)=>a-b),dt=d[d.length>>1],keep=[];if(g.t.length<30||!(dt>0))throw 'RaceChronoのデータが短すぎます';
  g.t.forEach((t,i)=>{if(isFinite(g.la[i])&&Math.abs(g.la[i])<=90&&(g.la[i]||g.lo[i])&&(!keep.length||t-g.t[keep[keep.length-1]]>dt*.5))keep.push(i)}); // 記録し始めの重複を除く
  const key='rc_'+Math.round(g.t[0]*10)+'_'+keep.length;for(const k of ['t','la','lo','v'])if(g[k])g[k]=keep.map(i=>g[k][i]);g.hz=1/dt;
  if(ch.spd)ch.spd.v=ch.spd.v.map(x=>x*3.6);
  for(const k in ch)if(ch[k].t.length<20)delete ch[k];
  if(ch.thr)ch.thr.v=ch.thr.v.map(x=>clamp((x-THR[0])/(THR[1]-THR[0])*100,0,100));
  return {gps:g,ch,key}}

// 時刻が a〜b（1970年からの秒）の部分だけにする
function cutRc(d,a,b){const f=c=>{const k=[];c.t.forEach((t,i)=>{if(t>=a&&t<=b)k.push(i)});return Object.fromEntries(Object.entries(c).map(([n,v])=>[n,Array.isArray(v)?k.map(i=>v[i]):v]))};
  const g=f(d.gps),ch={};for(const k in d.ch){const c=f(d.ch[k]);if(c.t.length>=20)ch[k]=c}return {gps:g,ch,key:'rc_'+Math.round((g.t[0]||a)*10)+'_'+g.t.length}}

// ===== 時刻合わせ =====
const lerpAt=(t,v,x)=>{let a=0,b=t.length-1;if(x<t[0]||x>t[b])return NaN;while(b-a>1){const m=(a+b)>>1;t[m]<=x?a=m:b=m}return t[b]-t[a]>3?NaN:v[a]+(v[b]-v[a])*(x-t[a])/((t[b]-t[a])||1)}; // 3秒より長く途切れた所は値なし
// cost(ずれ) が一番小さくなるずれを、±w秒の中から探す
function bestShift(cost,w){let o=0,m=1e9;const scan=(a,b,s)=>{for(let x=a;x<=b+1e-9;x+=s){const c=cost(x);if(c<m){m=c;o=x}}};scan(-w,w,.1);scan(o-.1,o+.1,.01);return {off:Math.round(o*100)/100,err:m}}
// log の時刻 = RaceChrono の時刻 + off。車速の波形を重ねて求め、合わなければ null
function syncRc(log,d,w=10,limit=8){
  const s=d.ch.spd,T=log.t,at=x=>x-log.abs,end=T[T.length-1];
  if(s){const P=[];s.t.forEach((t,i)=>{const x=at(t);if(x>w&&x<end-w)P.push([x,s.v[i]])});if(P.filter(p=>p[1]>30).length<40)return null;
    const st=Math.max(1,P.length/900),Q=[];for(let i=0;i<P.length;i+=st)Q.push(P[Math.floor(i)]);
    const r=bestShift(o=>{let e=0,n=0;for(const [x,v] of Q){const y=lerpAt(T,log.v,x+o);if(isFinite(y)){e+=Math.min(60,Math.abs(y-v))**2;n++}}return n>30?Math.sqrt(e/n):1e9},w);return r.err<=limit?r:null}
  // 車速がないときは、位置が一番重なるずれ
  const g=d.gps,k=Math.cos(log.la[0]*Math.PI/180)*111320,Q=[];g.t.forEach((t,i)=>{const x=at(t);if(x>5&&x<end-5&&(!g.v||g.v[i]>30))Q.push([x,g.la[i],g.lo[i]])});if(Q.length<40)return null;
  const r=bestShift(o=>{let e=0;for(const [x,la,lo] of Q)e+=Math.min(60,Math.hypot((lerpAt(T,log.la,x+o)-la)*111320,(lerpAt(T,log.lo,x+o)-lo)*k)||60);return e/Q.length},4);return r.err<25?r:null}
const attach=(log,d,off)=>{for(const k of ['thr','rpm'])if(d.ch[k])log[k]=log.t.map(t=>lerpAt(d.ch[k].t,d.ch[k].v,t+log.abs-off));const g=d.ch.rpm&&gears(log,d.ch.rpm,off);if(g)log.gear=g;return log};
// 回転数と車速の比から、何速かを推定する。補間した値ではなく、回転数を実際に記録した時刻ごとに決める
function gears(log,c,off){
  const n=log.t.length,S=c.t.map((t,i)=>{const x=t-log.abs+off,v=x<0||x>log.t[n-1]?NaN:lerpAt(log.t,log.v,x);return {x,r:v>15&&c.v[i]>1500?Math.log(c.v[i]/v/PER):NaN,g:NaN}}),L=GEARS.map(Math.log),U=S.filter(s=>isFinite(s.r));if(U.length<40)return null;
  // タイヤの減りや銘柄で少し変わるので、全体に一番よく合う倍率を探す
  const near=(r,k)=>{let b=0;for(let i=1;i<L.length;i++)if(Math.abs(r-L[i]-k)<Math.abs(r-L[b]-k))b=i;return [b+1,Math.abs(r-L[b]-k)]};
  let k=0,top=-1;for(let q=-.1;q<=.1;q+=.0025){let s=0;for(const u of U)s+=Math.exp(-((near(u.r,q)[1]/.03)**2));if(s>top){top=s;k=q}}
  if(top<U.length*.45)return null; // ギア比が合わない車
  for(const s of S)if(isFinite(s.r)){const [g,e]=near(s.r,k);if(e<.07)s.g=g} // 合わない点はシフト中かクラッチを切っている
  // 1速は、2速のまま後輪が空転したときと紛らわしいので、比が一定で3回以上続いたときだけ認める
  for(let i=0;i<S.length;){let e=i;while(e<S.length&&S[e].g===1)e++;if(e>i){const r=S.slice(i,e).map(s=>s.r);if(e-i<3||Math.max(...r)-Math.min(...r)>.06)for(let q=i;q<e;q++)S[q].g=NaN}i=Math.max(e,i+1)}
  // 前後が同じギアなのに1回だけ違うものも、誤りとして外す
  const V=S.filter(s=>isFinite(s.g));for(let i=1;i<V.length-1;i++)if(V[i-1].g===V[i+1].g&&V[i].g!==V[i-1].g)V[i].g=NaN;
  // 記録と記録の間は、近いほうの記録に合わせる。間が3秒より長く空いた所は値なし
  const G=S.filter(s=>isFinite(s.g));let j=0;return log.t.map(t=>{while(j<G.length-1&&Math.abs(G[j+1].x-t)<=Math.abs(G[j].x-t))j++;return G.length&&Math.abs(G[j].x-t)<1.5?G[j].g:NaN})}
// 周の中で同じギアが続く範囲：[{g, a:始まりのm, b:終わりのm}]
function gearRuns(p){const r=[];for(const q of p){if(!isFinite(q.gear))continue;const l=r[r.length-1];if(l&&l.g===q.gear)l.b=q.m;else{if(l)l.b=q.m;r.push({g:q.gear,a:q.m,b:q.m})}}return r}
// 回転数のグラフの上に、使っているギアを帯と数字で出す。x0〜x1：グラフに出ている範囲
function gearBand(g,runs,X,x0,x1,y,color){g.font='700 12px system-ui,sans-serif';g.textAlign='center';for(const r of runs){const a=X(Math.max(r.a,x0)),b=X(Math.min(r.b,x1));if(r.b<=x0||r.a>=x1||b-a<3)continue;
  g.fillStyle=color;g.globalAlpha=.25;g.fillRect(a+1,y,b-a-2,14);g.globalAlpha=1;if(b-a>9)g.fillText(r.g,(a+b)/2,y+11)}}
// RaceChrono だけで走行ログを作る。測った点の間はなめらかにつなぐ
function rcLog(d){
  const g=d.gps,n=g.t.length,t0=g.t[0],la0=g.la[0],lo0=g.lo[0],k=Math.cos(la0*Math.PI/180)*111320,X=g.lo.map(x=>(x-lo0)*k),Y=g.la.map(y=>(y-la0)*111320),o={t:[],la:[],lo:[],v:[],key:d.key,abs:t0,when:t0*1000,rough:g.hz<5};
  const sl=(A,i)=>i<=0||i>=n-1?0:(A[i+1]-A[i-1])/(g.t[i+1]-g.t[i-1]);let i=0;
  for(let T=t0;T<=g.t[n-1];T=t0+(o.t.length)*.05){while(i<n-2&&g.t[i+1]<T)i++;const h=g.t[i+1]-g.t[i],s=clamp((T-g.t[i])/h,0,1),q=s*s,c=q*s;
    const f=A=>(2*c-3*q+1)*A[i]+(c-2*q+s)*h*sl(A,i)+(3*q-2*c)*A[i+1]+(c-q)*h*sl(A,i+1),df=A=>((6*q-6*s)*(A[i]-A[i+1])/h+(3*q-4*s+1)*sl(A,i)+(3*q-2*s)*sl(A,i+1));
    o.t.push(T-t0);o.la.push(la0+f(Y)/111320);o.lo.push(lo0+f(X)/k);o.v.push(!o.rough&&g.v?g.v[i]+(g.v[i+1]-g.v[i])*s:Math.min(400,Math.hypot(df(X),df(Y))*3.6))}
  if(o.t.length<100)throw 'RaceChronoのデータが短すぎます';
  // スマホのGPSの時刻と車のデータの時刻もずれるので合わせる。GPSが粗いときは、車速も車のデータを使う
  const s=syncRc(o,d,3,1e6),off=s?s.off:0;if(d.ch.spd&&o.rough)o.v=o.v.map((v,j)=>{const x=lerpAt(d.ch.spd.t,d.ch.spd.v,o.t[j]+t0-off);return isFinite(x)?x:v});
  return attach(o,d,off)}

// ===== 1つの走行にまとめる。保存する形は {name, b:.bon4の中身, rc:{name, d}}（どちらか片方だけでもよい） =====
function openRec(rec){
  if(!rec.b){const log=rcLog(rec.rc.d);log.info=log.rough?'位置が約'+Math.round(1/rec.rc.d.gps.hz)+'秒に1回の記録なので、タイムは0.3秒ほど、位置は5〜20mほどの誤差があります。同じ走行の .bon4 も選ぶと正確になります。':'RaceChronoのGPS（'+Math.round(rec.rc.d.gps.hz)+'Hz）の位置を使っています。';return {name:rec.rc.name,log}}
  const log=parseLog(rec.b),s=rec.rc&&syncRc(log,rec.rc.d);if(s){attach(log,rec.rc.d,s.off);log.info='＋ '+rec.rc.name+'（時計のずれ '+(s.off<0?'−':'+')+Math.abs(s.off).toFixed(2)+'秒を補正）'}
  return {name:rec.name,log}}
// 選んだファイル（inspect の結果）を足す。同じ走行の .bon4 と RaceChrono は組にし、別の走行なら入れ替える
function addToRec(rec,r){
  if(r.kind==='log'){const q={name:r.f.name,b:r.buf};if(rec&&rec.rc&&syncRc(r.data,rec.rc.d))q.rc=rec.rc;return q}
  const rc={name:r.f.name,d:r.data};if(rec&&rec.b){const l=parseLog(rec.b);if(syncRc(l,r.data))return {...rec,rc};
    const g=r.data.gps.t;if(g[0]<l.abs+l.t[l.t.length-1]-60&&g[g.length-1]>l.abs+60)throw '「'+r.f.name+'」は「'+rec.name+'」と時間帯が重なっていますが、車速の波形が合いませんでした。'}
  return {rc}}
const addAll=(rec,list)=>[...list].sort((a,b)=>(a.kind==='rc')-(b.kind==='rc')).reduce(addToRec,rec);
