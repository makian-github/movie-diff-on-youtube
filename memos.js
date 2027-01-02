// メモ。log.html・dual.html・day.html・diff.html で共通に使う（garage.html は書き出しのために読み込む）。
'use strict';
// 端末内の 'memos' に入れる：{id, n:書いたこと, ed:直した時刻, abs:走った時刻, run:ログの番号, lap:周, own:書いたログだけで使うか,
//   c:[経度,緯度], h:進む向き（rad。止まっていたら null）  … ログがあるとき。コース上の場所として、どの周・どの走行でも使う
//   vid, t                                                … ログのない動画。その動画の時刻
//   ln:[[経度,緯度],[経度,緯度]]                          … デジスパイスのセクター情報（.sci）の線。c は線の真ん中。コースと交わる所を区切りにする
//   k:'sec'                                               … メモではなく、自分用セクターの区切り（マーカー）。n は空でもよい}
const MEMO_LEN=60;
const memoAll=()=>{try{const a=JSON.parse(LS.get('memos')||'[]');return Array.isArray(a)?a.filter(m=>m&&typeof m.n==='string'&&(Array.isArray(m.c)||m.vid)):[]}catch(e){return []}};
const memoPut=m=>{const s=JSON.stringify([...memoAll().filter(x=>x.id!==m.id),m]);LS.set('memos',s);return LS.get('memos')===s};
const memoDel=id=>LS.set('memos',JSON.stringify(memoAll().filter(x=>x.id!==id)));
// 場所の中身を作る。o：build の結果、p・q：その地点の少し前と少し後
const memoPlace=(o,x,y,p,q)=>({c:[o.lo0+x/o.kx,o.la0+y/o.ky],h:Math.hypot(q.x-p.x,q.y-p.y)<.5?null:Math.atan2(q.y-p.y,q.x-p.x)});
// ログの時刻 T の場所のメモの中身
const memoAt=(o,log,T)=>{const p=o.at(T),q=o.laps.find(l=>T>=l.s&&T<l.e);return {...memoPlace(o,p.x,p.y,o.at(T-.3),o.at(T+.3)),run:log.key,lap:q?q.n:0,abs:log.abs+T}};
// そのログで書いたメモか。あとで周で分けたり、別の記録と組にしたりして番号が変わっても、書いた時刻にその場所を走っていれば同じとみなす
const memoMine=(m,l)=>{if(m.run===l.key)return true;const t=m.abs-l.abs,n=l.t.length;if(!m.abs||!(t>=0&&t<=l.t[n-1]))return false;const q=c=>lerpAt(l.t,l[c],t);return Math.hypot((q('la')-m.c[1])*111320,(q('lo')-m.c[0])*111320*Math.cos(m.c[1]*Math.PI/180))<30};
// 動画の時刻で書いたメモを、同期したログの場所に直す。off：動画の時刻 − ログの時刻。直したら true
function memoLift(vid,off,o,log){let hit=false;for(const m of memoAll()){if(m.c||m.vid!==vid)continue;const a=memoAt(o,log,m.t-off);if(!a.lap)continue;memoPut({...m,...a,ed:Date.now()});hit=true}return hit}
// その場所の、計測線からの距離。このコースになければ -1
function memoM(o,memo){if(memo.ln)return lineM(o,memo.ln);const R=o.ref,n=R.length,x=(memo.c[0]-o.lo0)*o.kx,y=(memo.c[1]-o.la0)*o.ky;let b=-1,d=30; // コースから30m以上離れていれば、別のコースのもの
  for(let i=0;i<n;i++){const e=Math.hypot(R[i][0]-x,R[i][1]-y);if(e>=d)continue;
    if(memo.h!=null){const p=R[Math.max(0,i-5)],q=R[Math.min(n-1,i+5)],a=Math.atan2(q[1]-p[1],q[0]-p[0])-memo.h;if(Math.cos(a)<0)continue} // 折り返して隣を走る所と間違えない
    d=e;b=i}
  return b}
// 線がコースと交わる所の、計測線からの距離。何か所もあれば、線の真ん中に一番近い所。交わらなければ -1
function lineM(o,ln){const R=o.ref,[A,B]=ln.map(p=>[(p[0]-o.lo0)*o.kx,(p[1]-o.la0)*o.ky]),ex=B[0]-A[0],ey=B[1]-A[1],l=ex*ex+ey*ey;if(!l)return -1;const e=3/Math.sqrt(l);let b=-1,d=1e9,a=null; // 線の端は、3mまで外れてもよい
  for(let i=0;i<R.length;i++){const x=R[i][0]-A[0],y=R[i][1]-A[1],s=y*ex-x*ey,t=(x*ex+y*ey)/l;if(a!=null&&(a<0)!==(s<0)&&t>=-e&&t<=1+e&&Math.abs(t-.5)<d){d=Math.abs(t-.5);b=i}a=s}return b}
// セクター情報の線をマーカーにする。番号は線の位置で決めるので、同じファイルをもう一度入れても増えない。保存できなければ false
const sciAdd=L=>L.map(ln=>memoPut({id:'s'+hash(ln.flat().map(v=>v.toFixed(6)).join()).slice(0,16),n:'',ed:Date.now(),abs:0,run:'',lap:0,own:false,k:'sec',c:[0,1].map(i=>(ln[0][i]+ln[1][i])/2),h:null,ln})).every(Boolean);
// ===== 自分用セクター：計測線とマーカーで、1周を区切る =====
const SEC_GAP=10; // 計測線や、ほかのマーカーとの一番短い間隔（m）
const secAll=o=>memoAll().filter(m=>m.k==='sec'&&m.c).map(memo=>({m:memoM(o,memo),memo})).filter(p=>p.m>=SEC_GAP&&p.m<=o.len-SEC_GAP).sort((a,b)=>a.m-b.m);
// 自分で付けたマーカーのすぐ近くに、セクター情報の線があれば、自分で付けたほうを使う
const secPts=o=>{const P=secAll(o);return P.filter((p,i)=>!p.memo.ln||!P.some((q,j)=>j!==i&&Math.abs(q.m-p.m)<SEC_GAP&&(!q.memo.ln||j<i)))};
// コーナーと同じ形の区間。マーカーがなければ空
function secOf(o){const P=secPts(o);if(!P.length)return [];const E=[0,...P.map(p=>p.m),o.len];return E.slice(1).map((b,i)=>({a:E[i],b,m:(E[i]+b)/2,s:E[i],e:b,dip:false,sec:i+1,n:i?P[i-1].memo.n:''}))}
const secTime=(q,c)=>pick(q.p,'m',c.b).t-pick(q.p,'m',c.a).t;
// 全部の周の中で、そのセクターが一番速い周
// その区間（コーナー・セクター・メモ）が一番速かった周。off：動画の時刻＝ログの時刻＋off、dur：動画の長さ。動画に映っていない周は選ばない
const spotBest=(o,c,off,dur)=>{const L=okLaps(o),l=off==null?L:L.filter(q=>{const t=m=>q.s+pick(q.p,'m',m).t+off;return t(c.a)>=0&&(!dur||t(c.b)<=dur)});return secBest({laps:l.length?l:L,best:o.best},c)};
// 最速を探す周。ピットを通った周などは、区間の区切りが合わず、ありえない速さになることがあるので、ベストより1割を超えて遅い周は除く
const okLaps=o=>o.laps.filter(q=>q.T<=o.best.T*1.1);
const secBest=(o,c)=>okLaps(o).map(q=>({n:q.n,t:secTime(q,c)})).reduce((a,b)=>b.t<a.t?b:a);
const secLabel=c=>'S'+c.sec+(c.n?'（'+(c.n.length>8?c.n.slice(0,7)+'…':c.n)+'〜）':'');
// コース図に、区切りの線を描く。T：コースの位置を画面の位置にする関数
function secMark(g,o,c,T,ink){if(!c.a)return;const R=o.ref,i=clamp(Math.round(c.a),3,R.length-4),[x,y]=T(...R[i]),p=T(...R[i-3]),q=T(...R[i+3]),l=Math.hypot(q[0]-p[0],q[1]-p[1])||1,u=-(q[1]-p[1])/l*9,v=(q[0]-p[0])/l*9;g.save();g.strokeStyle=ink;g.lineWidth=3;g.setLineDash([]);g.beginPath();g.moveTo(x-u,y-v);g.lineTo(x+u,y+v);g.stroke();g.restore()}
// グラフに、区切りの線と名前を描く
function secLine(g,x,y0,y1,c,ink){if(!c.a)return;g.save();g.strokeStyle=g.fillStyle=ink;g.lineWidth=1;g.setLineDash([3,3]);g.beginPath();g.moveTo(x,y0);g.lineTo(x,y1);g.stroke();g.font='11px system-ui,sans-serif';g.textAlign='left';g.textBaseline='alphabetic';g.fillText('S'+c.sec,x+3,y1-3);g.restore()}
// 表。H：見出し、R：行（文字か要素の並び）。はじめの列だけ左にそろえる
function secTable(H,R){const w=el('div'),t=el('table'),cell=(k,v,i)=>{const c=el(k);c.append(v);c.style.cssText='padding:var(--s8) '+(i?'0 var(--s8) var(--s12)':'0')+';text-align:'+(i?'right;white-space:nowrap;':'left;overflow-wrap:anywhere;min-width:2.5em;')+(k==='th'?'font-weight:400;font-size:var(--t14);color:var(--mute)':'border-top:1px solid var(--line)');return c},row=(k,r)=>{const e=el('tr');e.append(...r.map((v,i)=>cell(k,v,i)));return e};
  w.style.overflowX='auto';t.style.cssText='width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:var(--t16)';t.append(row('th',H),...R.map(r=>row('td',r)));w.append(t);return w}
// このコースにあるもの全部。書く画面の一覧に使う
const memoList=(o,logs,near)=>[...memoPts(o,logs),...secAll(o)].sort((a,b)=>a.m-b.m).map(c=>({m:c.memo,t:near(c.m)}));
// このコースにあるメモを、コーナーと同じ形の区間にする。範囲は、ベストの周で3秒前から3秒後まで。logs：いま見ているログ（「このログだけ」のメモを出すか決める）
function memoPts(o,logs){
  const B=o.best.p,L=[];
  for(const memo of memoAll()){if(!memo.c||memo.k==='sec'||memo.own&&!logs.some(l=>memoMine(memo,l)))continue;const b=memoM(o,memo);
    if(b<0)continue;const t=pick(B,'m',b).t,at=s=>pick(B,'t',clamp(s,0,o.best.T)).m,a=at(t-3),e=at(t+3);L.push({a,b:e,m:b,s:a,e,dip:false,memo})}
  return L.sort((a,b)=>a.m-b.m)}
// 並べる順番。C：コーナー、M：メモ。設定が入っていれば、メモをそのコーナーのすぐ後ろに、切ってあれば全部の後ろに置く。結果は [...C,...M] の番号
const memoMix=()=>LS.get('memoMix')!=='0';
function memoOrder(C,M){const n=C.length,I=M.map((_,i)=>n+i);if(!memoMix())return [...C.map((_,i)=>i),...I];const home=M.map(p=>Math.max(0,C.findIndex((c,i)=>p.m>=c.a&&(p.m<c.b||i===n-1))));return C.flatMap((_,i)=>[i,...I.filter((_,k)=>home[k]===i)])}
const memoShort=m=>'✎ '+(m.n.length>14?m.n.slice(0,13)+'…':m.n);
const spotLabel=(o,cs,i)=>cs[i].sec?secLabel(cs[i]):cs[i].memo?memoShort(cs[i].memo):cornerLabel(o,cs,i);
// メモの地点に、ひし形の印を描く
function memoMark(g,x,y,r,fill,line){g.beginPath();g.moveTo(x,y-r);g.lineTo(x+r,y);g.lineTo(x,y+r);g.lineTo(x-r,y);g.closePath();g.fillStyle=fill;g.fill();g.strokeStyle=line;g.lineWidth=1.5;g.stroke()}
// コーナーの番号の丸（P：中心の一覧）に重なるときは、一番近い空いた所へずらす
function memoOff(x,y,P,d){const ok=(x,y)=>P.every(([a,b])=>Math.hypot(x-a,y-b)>=d-.1);for(let r=0;r<=d*2;r+=2)for(let k=0;k<16;k++){const u=x+Math.cos(k*Math.PI/8)*r,v=y+Math.sin(k*Math.PI/8)*r;if(ok(u,v))return [u,v]}return [x,y]}
// 書く画面。s：{o:build の結果（あれば、マーカーも付けられる）, where:今の場所の説明, make():今の場所の中身（なければ、直すことだけできる）, list:[{m, t:場所の説明}], edit:はじめから直すメモ, can(m):書いた場面へ移れるか, go(m):移る, done():変わったとき}
function memoBox(s){
  const css=(e,c)=>{e.style.cssText=c;return e},g=el('dialog'),h=el('h3','メモ'),w=el('p',s.where,'small'),i=el('input'),e=css(el('p','','small'),'color:var(--acc);margin:0'),ok=el('button','保存','pri'),x=el('button','閉じる'),L=css(el('div'),'display:grid;gap:0;margin-top:var(--s16)'),row=css(el('div'),'display:flex;justify-content:space-between;gap:var(--s8);margin-top:var(--s12)');let ed=null;const made=s.make?s.make():null,chk=(t,on)=>{const l=css(el('label'),'display:flex;align-items:center;gap:var(--s8);min-height:40px;font-size:var(--t16);color:var(--ink)'),c=css(el('input'),'width:20px;height:20px;min-height:0;flex:none;margin:0;accent-color:var(--acc)');c.type='checkbox';c.checked=on;l.append(c,t);return [l,c]},[ownL,own]=chk('このログだけで使う',LS.get('memoOwn')==='1'),[mixL,mix]=chk('メモをコーナーの間に並べる',memoMix());
  g.id='memoD';h.id='memoH';css(h,'margin:0 0 var(--s4);font-size:var(--t20)');g.setAttribute('aria-labelledby','memoH');css(w,'margin:0 0 var(--s8)');i.type='text';i.maxLength=MEMO_LEN;i.autocomplete='off';i.placeholder='例：ここで踏みすぎて外へ流れた';i.setAttribute('aria-label','メモの内容');css(i,'width:100%');e.setAttribute('role','alert');
  const day=m=>{const d=new Date(m.abs*1000);return m.abs?d.getFullYear()+'/'+(d.getMonth()+1)+'/'+d.getDate():''};
  // 種類。マーカーは、コース上の場所が分かるときだけ
  const kd=css(el('div'),'display:flex;gap:var(--s8);margin:0 0 var(--s8)'),kn=el('p','マーカーは、この場所でコースを区切ります。計測線と合わせて、S1・S2…のセクタータイムが出ます。','small');let kind='';css(kn,'margin:0 0 var(--s8)');kd.setAttribute('role','group');kd.setAttribute('aria-label','種類');
  for(const [k,n] of [['','✎ メモ'],['sec','┃ マーカー']]){const b=el('button',n);b.dataset.kind=k;b.onclick=()=>{kind=k;look()};kd.append(b)}
  const look=()=>{const no=!ed&&!made;kd.hidden=no||!!ed||!s.o;for(const b of kd.children){const on=b.dataset.kind===kind;b.setAttribute('aria-pressed',on);css(b,'flex:1;'+(on?'background:var(--ink);color:var(--bg);font-weight:700':''))}kn.hidden=no||kind!=='sec'||!!ed;ownL.hidden=no||kind==='sec';i.placeholder=kind==='sec'?'名前（なくてもよい）　例：登り':'例：ここで踏みすぎて外へ流れた';i.setAttribute('aria-label',kind==='sec'?'マーカーの名前':'メモの内容');e.textContent=''};
  const mode=m=>{ed=m;kind=m&&m.k||'';own.checked=m?!!m.own:LS.get('memoOwn')==='1';i.hidden=ok.hidden=!m&&!made;look();i.value=m?m.n:'';w.textContent=m?(m.n?'「'+m.n+'」':'マーカー')+'を直す':s.where;ok.textContent=m?'直す':'保存'};
  const draw=()=>{const A=memoAll();s.list=s.list.filter(q=>A.some(a=>a.id===q.m.id)).map(q=>({...q,m:A.find(a=>a.id===q.m.id)}));
    L.replaceChildren(...s.list.map(({m,t})=>{const d=css(el('div'),'border-top:1px solid var(--line);padding:var(--s12) 0;display:grid;gap:var(--s8)'),b=css(el('div'),'display:flex;flex-wrap:wrap;gap:var(--s8)'),ch=el('button','直す'),rm=el('button','消す');
      const sec=m.k==='sec',at=sec&&s.o?memoM(s.o,m):0;d.append(css(el('b',sec?'┃ '+(m.n||'マーカー'):m.n),'overflow-wrap:anywhere;font-weight:600'),el('span',(sec?[t,at>=0?'計測線から'+at+'m':'',m.ln?'デジスパイスのセクター情報':'']:[t,day(m),m.lap?m.lap+'周目で書いた':'',m.own?'このログだけ':'']).filter(Boolean).join('・'),'small'));
      if(sec&&s.o)for(const k of [-5,-1,1,5]){const q=el('button',(k<0?'−':'＋')+Math.abs(k)+'m');q.onclick=()=>{const R=s.o.ref,z=clamp(memoM(s.o,m)+k,SEC_GAP,R.length-1-SEC_GAP),f=j=>({x:R[z+j][0],y:R[z+j][1]});if(secPts(s.o).some(p=>p.memo.id!==m.id&&Math.abs(p.m-z)<SEC_GAP))return;memoPut({...m,ln:undefined,...memoPlace(s.o,...R[z],f(-5),f(5)),ed:Date.now()});draw();s.done()};b.append(q)}
      if(!sec&&s.can&&s.can(m)){const go=el('button','その場面へ');go.onclick=()=>{g.close();s.go(m)};b.append(go)}
      ch.onclick=()=>{mode(m);i.focus()};rm.onclick=()=>{if(!rm.dataset.arm){rm.dataset.arm=1;rm.textContent='もう一度押すと消す';return}memoDel(m.id);if(ed&&ed.id===m.id)mode(null);draw();s.done()};b.append(ch,rm);d.append(b);return d}))};
  ok.onclick=()=>{const n=i.value.trim(),sec=kind==='sec';if(!n&&!sec){e.textContent='メモを入れてください。';i.focus();return}
    if(sec&&!ed){const z=memoM(s.o,made);if(z<SEC_GAP||z>s.o.len-SEC_GAP){e.textContent='計測線に近すぎます。'+SEC_GAP+'m以上離れた所に付けてください。';return}if(secPts(s.o).some(p=>Math.abs(p.m-z)<SEC_GAP)){e.textContent='すぐ近くに、もうマーカーがあります。';return}}
    const now=Date.now();if(!ed&&!sec)LS.set('memoOwn',own.checked?'1':'0');if(!memoPut(ed?{...ed,n,own:own.checked,ed:now}:{id:now.toString(36)+Math.random().toString(36).slice(2,6),n,own:!sec&&own.checked,...(sec?{k:'sec'}:{}),ed:now,...made})){e.textContent=(sec?'マーカー':'メモ')+'を'+NOT_SAVED;return}s.done();g.close()};
  i.onkeydown=k=>{if(k.key==='Enter'&&!k.isComposing)ok.click()};x.onclick=()=>g.close();g.onclose=()=>g.remove();
  mix.onchange=()=>{LS.set('memoMix',mix.checked?'1':'0');s.done()};row.append(x,ok);css(mixL,mixL.style.cssText+';margin-top:var(--s12);border-top:1px solid var(--line);padding-top:var(--s8)');g.append(h,w,kd,kn,i,ownL,e,row,L,mixL);mode(s.edit||null);css(g,'max-height:88dvh;overflow:auto;width:min(460px,94vw)');draw();document.body.append(g);g.showModal()}
