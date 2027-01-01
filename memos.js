// メモ。log.html・dual.html・day.html・diff.html で共通に使う（garage.html は書き出しのために読み込む）。
'use strict';
// 端末内の 'memos' に入れる：{id, n:書いたこと, ed:直した時刻, abs:走った時刻, run:ログの番号, lap:周, own:書いたログだけで使うか,
//   c:[経度,緯度], h:進む向き（rad。止まっていたら null）  … ログがあるとき。コース上の場所として、どの周・どの走行でも使う
//   vid, t                                                … ログのない動画。その動画の時刻}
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
// このコースにあるメモを、コーナーと同じ形の区間にする。範囲は、ベストの周で3秒前から3秒後まで。logs：いま見ているログ（「このログだけ」のメモを出すか決める）
function memoPts(o,logs){
  const R=o.ref,n=R.length,B=o.best.p,L=[];
  for(const memo of memoAll()){if(!memo.c||memo.own&&!logs.some(l=>memoMine(memo,l)))continue;const x=(memo.c[0]-o.lo0)*o.kx,y=(memo.c[1]-o.la0)*o.ky;let b=-1,d=30; // コースから30m以上離れていれば、別のコースのもの
    for(let i=0;i<n;i++){const e=Math.hypot(R[i][0]-x,R[i][1]-y);if(e>=d)continue;
      if(memo.h!=null){const p=R[Math.max(0,i-5)],q=R[Math.min(n-1,i+5)],a=Math.atan2(q[1]-p[1],q[0]-p[0])-memo.h;if(Math.cos(a)<0)continue} // 折り返して隣を走る所と間違えない
      d=e;b=i}
    if(b<0)continue;const t=pick(B,'m',b).t,at=s=>pick(B,'t',clamp(s,0,o.best.T)).m,a=at(t-3),e=at(t+3);L.push({a,b:e,m:b,s:a,e,dip:false,memo})}
  return L.sort((a,b)=>a.m-b.m)}
// 並べる順番。C：コーナー、M：メモ。設定が入っていれば、メモをそのコーナーのすぐ後ろに、切ってあれば全部の後ろに置く。結果は [...C,...M] の番号
const memoMix=()=>LS.get('memoMix')!=='0';
function memoOrder(C,M){const n=C.length,I=M.map((_,i)=>n+i);if(!memoMix())return [...C.map((_,i)=>i),...I];const home=M.map(p=>Math.max(0,C.findIndex((c,i)=>p.m>=c.a&&(p.m<c.b||i===n-1))));return C.flatMap((_,i)=>[i,...I.filter((_,k)=>home[k]===i)])}
const memoShort=m=>'✎ '+(m.n.length>14?m.n.slice(0,13)+'…':m.n);
const spotLabel=(o,cs,i)=>cs[i].memo?memoShort(cs[i].memo):cornerLabel(o,cs,i);
// メモの地点に、ひし形の印を描く
function memoMark(g,x,y,r,fill,line){g.beginPath();g.moveTo(x,y-r);g.lineTo(x+r,y);g.lineTo(x,y+r);g.lineTo(x-r,y);g.closePath();g.fillStyle=fill;g.fill();g.strokeStyle=line;g.lineWidth=1.5;g.stroke()}
// コーナーの番号の丸（P：中心の一覧）に重なるときは、一番近い空いた所へずらす
function memoOff(x,y,P,d){const ok=(x,y)=>P.every(([a,b])=>Math.hypot(x-a,y-b)>=d-.1);for(let r=0;r<=d*2;r+=2)for(let k=0;k<16;k++){const u=x+Math.cos(k*Math.PI/8)*r,v=y+Math.sin(k*Math.PI/8)*r;if(ok(u,v))return [u,v]}return [x,y]}
// 書く画面。s：{where:今の場所の説明, make():今の場所の中身（なければ、直すことだけできる）, list:[{m, t:場所の説明}], edit:はじめから直すメモ, can(m):書いた場面へ移れるか, go(m):移る, done():変わったとき}
function memoBox(s){
  const css=(e,c)=>{e.style.cssText=c;return e},g=el('dialog'),h=el('h3','メモ'),w=el('p',s.where,'small'),i=el('input'),e=css(el('p','','small'),'color:var(--acc);margin:0'),ok=el('button','保存','pri'),x=el('button','閉じる'),L=css(el('div'),'display:grid;gap:0;margin-top:14px'),row=css(el('div'),'display:flex;justify-content:space-between;gap:8px;margin-top:10px');let ed=null;const made=s.make?s.make():null,chk=(t,on)=>{const l=css(el('label'),'display:flex;align-items:center;gap:8px;min-height:40px;font-size:15px;color:var(--ink)'),c=css(el('input'),'width:20px;height:20px;min-height:0;flex:none;margin:0;accent-color:var(--acc)');c.type='checkbox';c.checked=on;l.append(c,t);return [l,c]},[ownL,own]=chk('このログだけで使う',LS.get('memoOwn')==='1'),[mixL,mix]=chk('メモをコーナーの間に並べる',memoMix());
  g.id='memoD';h.id='memoH';css(h,'margin:0 0 4px;font-size:18px');g.setAttribute('aria-labelledby','memoH');css(w,'margin:0 0 8px');i.type='text';i.maxLength=MEMO_LEN;i.autocomplete='off';i.placeholder='例：ここで踏みすぎて外へ流れた';i.setAttribute('aria-label','メモの内容');css(i,'width:100%');e.setAttribute('role','alert');
  const day=m=>{const d=new Date(m.abs*1000);return m.abs?d.getFullYear()+'/'+(d.getMonth()+1)+'/'+d.getDate():''};
  const mode=m=>{ed=m;own.checked=m?!!m.own:LS.get('memoOwn')==='1';i.hidden=ownL.hidden=ok.hidden=!m&&!made;i.value=m?m.n:'';w.textContent=m?'「'+m.n+'」を直す':s.where;ok.textContent=m?'直す':'保存'};
  const draw=()=>{const A=memoAll();s.list=s.list.filter(q=>A.some(a=>a.id===q.m.id)).map(q=>({...q,m:A.find(a=>a.id===q.m.id)}));
    L.replaceChildren(...s.list.map(({m,t})=>{const d=css(el('div'),'border-top:1px solid var(--line);padding:10px 0;display:grid;gap:6px'),b=css(el('div'),'display:flex;flex-wrap:wrap;gap:6px'),ch=el('button','直す'),rm=el('button','消す');
      d.append(css(el('b',m.n),'overflow-wrap:anywhere;font-weight:600'),el('span',[t,day(m),m.lap?m.lap+'周目で書いた':'',m.own?'このログだけ':''].filter(Boolean).join('・'),'small'));
      if(s.can&&s.can(m)){const go=el('button','その場面へ');go.onclick=()=>{g.close();s.go(m)};b.append(go)}
      ch.onclick=()=>{mode(m);i.focus()};rm.onclick=()=>{if(!rm.dataset.arm){rm.dataset.arm=1;rm.textContent='もう一度押すと消す';return}memoDel(m.id);if(ed&&ed.id===m.id)mode(null);draw();s.done()};b.append(ch,rm);d.append(b);return d}))};
  ok.onclick=()=>{const n=i.value.trim();if(!n){e.textContent='メモを入れてください。';i.focus();return}
    const now=Date.now();if(!ed)LS.set('memoOwn',own.checked?'1':'0');if(!memoPut(ed?{...ed,n,own:own.checked,ed:now}:{id:now.toString(36)+Math.random().toString(36).slice(2,6),n,own:own.checked,ed:now,...made})){e.textContent='メモを'+NOT_SAVED;return}s.done();g.close()};
  i.onkeydown=k=>{if(k.key==='Enter'&&!k.isComposing)ok.click()};x.onclick=()=>g.close();g.onclose=()=>g.remove();
  mix.onchange=()=>{LS.set('memoMix',mix.checked?'1':'0');s.done()};row.append(x,ok);css(mixL,mixL.style.cssText+';margin-top:12px;border-top:1px solid var(--line);padding-top:8px');g.append(h,w,i,ownL,e,row,L,mixL);mode(s.edit||null);css(g,'max-height:88dvh;overflow:auto;width:min(460px,94vw)');draw();document.body.append(g);g.showModal()}
