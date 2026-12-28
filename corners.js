// コーナーの自動検出と名前。day.html と dual.html で共通に使う。
'use strict';
// ===== コーナーの自動検出：速い周の平均の「曲がり方」で分ける =====
// 車速の落ち込みで分けると、同じコースでもログによって数が変わるため、形で決める
function corners(o){
  const F=o.laps.filter(q=>q.T<o.best.T*1.04),N=Math.floor(o.len/2),V=[],K=[],W=8;
  for(let i=0;i<=N;i++){const m=clamp(i*2,W,o.len-W);let v=0,k=0;
    for(const q of F){v+=pick(q.p,'m',i*2).v;const a=pick(q.p,'m',m-W),b=pick(q.p,'m',m),c=pick(q.p,'m',m+W),h=Math.atan2(c.y-b.y,c.x-b.x)-Math.atan2(b.y-a.y,b.x-a.x);k+=Math.atan2(Math.sin(h),Math.cos(h))/W}
    V.push(v/F.length);K.push(k/F.length)}
  const S=K.map((_,i)=>{let a=0,n=0;for(let j=Math.max(0,i-3);j<=Math.min(N,i+3);j++){a+=K[j];n++}return a/n});
  // 半径200mよりきつく曲がり続ける範囲を1つのコーナーとし、向きが同じで30m以内なら1つにまとめる
  let L=[];for(let i=0;i<=N;i++){const d=Math.abs(S[i])>.005?Math.sign(S[i]):0,l=L[L.length-1];if(!d)continue;if(l&&l.d===d&&i-l.e<=15)l.e=i;else L.push({d,s:i,e:i})}
  L=L.filter(l=>{let a=0;for(let i=l.s;i<=l.e;i++)a+=Math.abs(S[i])*2;l.top=l.s;for(let i=l.s;i<=l.e;i++)if(Math.abs(S[i])>Math.abs(S[l.top]))l.top=i;return a>.26}); // 向きが15度以上変わるものだけ
  if(!L.length)return [{a:0,b:o.len,m:o.len/2,s:0,e:o.len,dip:false}];
  // 区間の境目：間に直線があれば一番速い所、続けて曲がるなら切り返しの真ん中
  const cut=[0];for(let i=1;i<L.length;i++){const p=L[i-1].e,q=L[i].s;let c=Math.round((p+q)/2);if(q-p>15){c=p;for(let j=p;j<=q;j++)if(V[j]>V[c])c=j}cut.push(c*2)}cut.push(o.len);
  return L.map((l,i)=>{let n=l.s;for(let j=l.s;j<=l.e;j++)if(V[j]<V[n])n=j;const dip=n-l.s>3&&l.e-n>3; // 中で車速が底になるか。ならないなら一番きつく曲がる所で比べる
    return {a:cut[i],b:cut[i+1],s:l.s*2,e:l.e*2,m:(dip?n:l.top)*2,dip}})}
// 付けた名前は場所（緯度・経度）と一緒に端末に保存し、同じ場所のコーナーに出す
const cornerNames=()=>{try{return JSON.parse(LS.get('corners')||'[]')}catch(e){return []}};
const cornerPos=(o,c)=>{const p=pick(o.best.p,'m',c.m);return [o.lo0+p.x/o.kx,o.la0+p.y/o.ky]};
const cornerNear=(o,n,c)=>{const [lo,la]=cornerPos(o,c);return Math.hypot((n.lo-lo)*o.kx,(n.la-la)*o.ky)<40};
const cornerLabel=(o,cs,i)=>{const n=cornerNames().find(n=>cornerNear(o,n,cs[i]));return (i+1)+'コーナー'+(n?'（'+n.n+'）':'')};
