// 全部のページで共通に使う小さな部品。
'use strict';
const $=i=>document.getElementById(i);
// 端末内の小さな記録。使えない環境（プライベートブラウズなど）でも止まらないようにする
const LS={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e};
// 切り替えボタンのうち、data-<key> が val のものだけを押した状態にする
const press=(q,key,val)=>document.querySelectorAll(q).forEach(b=>b.setAttribute('aria-pressed',b.dataset[key]===val));
const NOT_SAVED='この端末に保存できませんでした。今は使えますが、閉じると消えます。端末の空き容量を確認してください。';
// 共有リンク用の文字列変換
const b64e=t=>btoa(String.fromCharCode(...new TextEncoder().encode(t))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const b64d=c=>new TextDecoder().decode(Uint8Array.from(atob(c.replace(/-/g,'+').replace(/_/g,'/')),q=>q.charCodeAt(0)));

// タイムの一覧から、速い順の印（★、2nd〜5th）を作る。タイムがないもの（null など）と6番目以降は空
const ranks=T=>{const o=T.map((t,i)=>i).filter(i=>T[i]>0).sort((a,b)=>T[a]-T[b]);return T.map((_,i)=>['★','2nd','3rd','4th','5th'][o.indexOf(i)]||'')};

// ===== ラップ表（raceLive などからコピーした「周の番号とタイム」）=====
// 結果は1周ずつの {n:周の番号, t:秒}。番号とタイムが別の行に分かれていても読める。読めないときは理由を投げる
function parseLaps(s){
  const w=s.normalize('NFKC').replace(/['′]/g,':').split(/[\s,|]+/).filter(Boolean),L=[],sec=x=>{const m=x.match(/^(?:(?:(\d+):)?(\d+):)?(\d+\.\d+)$/);return m?(m[1]||0)*3600+(m[2]||0)*60+ +m[3]:0};
  w.forEach((x,i)=>{const t=sec(x);if(t>=5)L.push({n:/^\d{1,4}$/.test(w[i-1]||'')?+w[i-1]:0,t})});
  const R=L.some(q=>q.n)?L.filter(q=>q.n).sort((a,b)=>a.n-b.n):L.map((q,i)=>({n:i+1,t:q.t}));
  if(!R.length)throw 'ラップタイムが見つかりません。周の番号とタイムの表を貼り付けてください。';
  for(let i=1;i<R.length;i++){if(R[i].n===R[i-1].n)throw R[i].n+'周目が2つあります。1台分だけを貼り付けてください。';if(R[i].n!==R[i-1].n+1)throw (R[i-1].n+1)+'周目がありません。途中の周が抜けると位置がずれるので、続けてコピーしてください。'}
  return R}

// ===== 動画の記録（Log Garage の「動画」）=====
// 'vid_'+動画ID に {t:題名, ch:チャンネル, date, crs:コース, car:車, drv:ドライバー, at:入れた時刻, ed:情報を直した時刻, mk:基準点を変えた時刻, out:書き出し済みか}。基準点は 'marks_'、貼ったラップ表は 'laps_'
const videos={
  get(id){try{const o=JSON.parse(LS.get('vid_'+id)||'null');return o&&typeof o==='object'?o:null}catch(e){return null}},
  set(id,o){LS.set('vid_'+id,JSON.stringify(o));return !!LS.get('vid_'+id)},
  marks(id){try{const a=JSON.parse(LS.get('marks_'+id)||'[]');return Array.isArray(a)?a.filter(t=>typeof t==='number').sort((x,y)=>x-y):[]}catch(e){return []}},
  ids(p){try{return Object.keys(localStorage).filter(k=>k.startsWith(p)&&k.length===p.length+11).map(k=>k.slice(p.length))}catch(e){return []}},
  // 基準点を変えたとき。初めて基準点を付けた動画は、ここで一覧に入る
  keep(id,p){const o=this.get(id);if(!o&&!this.marks(id).length)return;const now=Date.now();this.set(id,{at:now,ed:0,...o,t:o&&o.t||p&&p.title||'',ch:o&&o.ch||p&&p.by||'',mk:now,out:false})},
  title(id,t,ch){const o=this.get(id);if(o&&!o.t&&t)this.set(id,{...o,t:String(t).slice(0,200),ch:String(ch||'').slice(0,100)})}};

const lapTm=s=>{s=Math.round(s*100)/100;const m=Math.floor(s/60);return m?m+':'+(s%60).toFixed(2).padStart(5,'0'):s.toFixed(2)};
// ラップ表から基準点を作る画面。o：{name:見出しに付ける名前, vid:動画ID, t:動画の今の位置, dur:動画の長さ（わからなければ0）, had:今ある基準点の数, done(基準点の時刻, 合わせた基準点の番号, 伝えること)}
function lapTable(o){
  const css=(e,c)=>{e.style.cssText=c;return e},g=el('dialog'),h=el('h3',(o.name||'')+'基準点をラップ表から作る'),t=el('textarea'),s=css(el('p'),'margin:var(--s8) 0'),q=el('div'),l=el('select'),lb=el('label'),ok=el('button','基準点を作る','pri'),no=el('button','やめる'),row=css(el('div'),'display:flex;justify-content:space-between;gap:var(--s8);margin-top:var(--s12)'),b=el('b',Math.floor(o.t/60)+':'+(o.t%60).toFixed(1).padStart(4,'0'));let L=null;
  g.id='tblDlg';h.id='tblH';g.setAttribute('aria-labelledby','tblH');t.id='tblT';t.rows=7;t.setAttribute('aria-label','ラップ表');t.placeholder='1\t1:20.500\n2\t1:11.250\n…';s.id='tblS';s.setAttribute('role','status');l.id='tblL';l.style.marginTop='var(--s4)';ok.id='tblOk';no.id='tblX';no.onclick=()=>g.close();
  lb.append('動画の今の位置（',b,'）は',el('br'),l);q.append(lb,css(el('p','先に、コントロールラインを通過する瞬間で動画を止めておいてください。1周目はピットやグリッドから始まることがあるので、2周目以降で合わせるのが確実です。','small'),'margin:var(--s8) 0 0'));
  if(o.had){const w=css(el('p','今ある基準点（'+o.had+'個）は、新しいものに置き換わります。'),'margin:var(--s8) 0 0');w.id='tblW';q.append(w)}
  const read=()=>{L=null;s.textContent='';if(t.value.trim())try{L=parseLaps(t.value)}catch(e){s.textContent=typeof e==='string'?e:'読み取れませんでした'}
    q.hidden=ok.hidden=!L;if(!L)return;const f=L.reduce((a,x)=>x.t<a.t?x:a),was=l.value;s.textContent=L.length+'周を読み取りました。ベストは'+f.n+'周目の '+lapTm(f.t);
    l.replaceChildren(...L.map(x=>new Option(x.n+'周目の始まり',x.n)));l.value=L.some(x=>x.n===+was)?was:(L[1]||L[0]).n};
  ok.onclick=()=>{const i=L.findIndex(x=>x.n===+l.value),M=[o.t];for(let j=i;j<L.length;j++)M.push(M[M.length-1]+L[j].t);for(let j=i-1;j>=0;j--)M.unshift(M[0]-L[j].t);
    const on=M.map((x,j)=>({t:Math.round(x*1000)/1000,n:L[0].n+j})).filter(x=>x.t>=0&&x.t<=(o.dur||1e9)); // 動画に写っていない周は作らない
    LS.set('laps_'+o.vid,t.value.slice(0,20000));g.close();
    o.done(on.map(x=>x.t),on.findIndex(x=>x.n===L[i].n),'基準点を'+on.length+'個作りました。'+(on.length&&on[0].n!==1?'動画に写っているのは'+on[0].n+'周目からなので、L1が'+on[0].n+'周目です。':'')+'この動画はLog Garageにも入りました。最後のほうの基準点を押して、ラインの通過と合っているか確かめてください。ずれていたら、ラインの所で止めて、もう一度「ラップ表から作る」で合わせ直せます。')};
  g.append(h,css(el('p','raceLiveなどの、周の番号とラップタイムの表をコピーして貼り付けてください（1台分）。','small'),'margin:0 0 var(--s8)'),t,s,q,row);row.append(no,ok);t.oninput=read;t.value=LS.get('laps_'+o.vid)||'';read();g.onclose=()=>g.remove();document.body.append(g);g.showModal()}

// ===== 描画 =====
function canvas2d(c){const r=devicePixelRatio||1,w=c.clientWidth,h=c.clientHeight,W=Math.round(w*r),H=Math.round(h*r);if(!w||!h)return null;
  if(c.width!==W||c.height!==H){c.width=W;c.height=H}const g=c.getContext('2d');g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);return {g,w,h}}
// CSSの色（--ink など）を、描画に使える値で取り出す
const probe=el('i');probe.hidden=true;document.body.append(probe);
const col=k=>{probe.style.color='var(--'+k+')';return getComputedStyle(probe).color};
// 折れ線。T は点を画面の [x,y] に直す関数。値のない所は線を切る
function poly(g,pts,T,color,width,close){g.beginPath();let on=false;for(const p of pts){const [x,y]=T(p);if(!isFinite(y)){on=false;continue}on?g.lineTo(x,y):g.moveTo(x,y);on=true};if(close)g.closePath();g.strokeStyle=color;g.lineWidth=width;g.stroke()}
// グラフの横の目盛り線と数字（v0から、v1未満まで）
function gridY(g,left,right,Y,v0,v1,step,line,mute){g.font='12px system-ui,sans-serif';g.fillStyle=mute;g.strokeStyle=line;g.lineWidth=1;g.textAlign='right';
  for(let v=v0;v<v1;v+=step){g.beginPath();g.moveTo(left,Y(v));g.lineTo(right,Y(v));g.stroke();g.fillText(v,left-5,Y(v)+4)}}

// ===== YouTube（埋め込みを postMessage で直接操作する。外部スクリプトは使わない） =====
// URLか動画IDから {id, t:開始秒} を取り出す
function ytId(u){u=u.trim();if(/^[\w-]{11}$/.test(u))return {id:u,t:0};
  try{const x=new URL(u);let id='';if(x.hostname.includes('youtu.be'))id=x.pathname.slice(1,12);else if(x.searchParams.get('v'))id=x.searchParams.get('v');else{const m=x.pathname.match(/\/(shorts|live|embed)\/([\w-]{11})/);if(m)id=m[2]}
    const m=(x.searchParams.get('t')||x.searchParams.get('start')||'0').match(/^(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?$/);return /^[\w-]{11}$/.test(id)?{id,t:m?(+(m[1]||0))*3600+(+(m[2]||0))*60+(+(m[3]||0)):0}:null}catch(e){return null}}
// box の中に動画を出す。giveUp：約18秒つながらないときに呼ぶ（省略可）
function ytPlayer(box,v,tag,giveUp){
  box.querySelectorAll('iframe').forEach(e=>e.remove());
  const f=el('iframe');f.src='https://www.youtube.com/embed/'+v.id+'?enablejsapi=1&playsinline=1&rel=0&start='+v.t+(/^https?:/.test(location.protocol)?'&origin='+encodeURIComponent(location.origin):'');
  f.title='YouTubeの動画';f.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';f.allowFullscreen=true;box.append(f);
  const p={f,id:v.id,title:'',by:'',t:v.t,ts:performance.now(),state:-1,rate:1,alive:false,hold:0,sent:0,pend:null,
    send(o){try{f.contentWindow.postMessage(JSON.stringify(o),'*')}catch(e){}},cmd(func,args=[]){this.send({event:'command',func,args})},
    now(){return this.state===1?this.t+(performance.now()-this.ts)/1000*this.rate:this.t},
    mark(){this.t=this.now();this.ts=performance.now()}, // 時計を今の時刻で打ち直す
    setState(s){if(s===this.state)return;this.mark();this.state=s},
    setRate(r){this.mark();this.rate=r;this.cmd('setPlaybackRate',[r])},
    // 頭出し。続けて呼ばれたら指示を間引く。直後に届く古い時刻は使わない
    seek(s){s=Math.max(0,s);this.t=s;this.ts=performance.now();this.hold=this.ts+500;clearTimeout(this.pend);
      const go=()=>{this.sent=performance.now();this.cmd('seekTo',[s,true])},w=180-(performance.now()-this.sent);w>0?this.pend=setTimeout(go,w):go()},
    // 動画から届いた知らせ（ytMessage の結果）を取り込む
    // YouTubeが知らせる時刻は少し前に測った値のことがあるので、測ってからの経過（最大1秒）を足す。公式の部品（getCurrentTime）と同じ計算
    take(d){this.alive=true;const n=d.now;if(d.video&&!this.title){this.title=d.video.title;this.by=d.video.author;videos.title(this.id,this.title,this.by)}if(d.state!=null)this.setState(d.state);if(n.duration>0)this.dur=n.duration;if(typeof n.playbackRate==='number'&&n.playbackRate!==this.rate){this.mark();this.rate=n.playbackRate}
      if(typeof n.currentTime==='number'&&performance.now()>this.hold){const m=n.currentTimeLastUpdated_,late=typeof m==='number'?Math.min(1000,Math.max(0,Date.now()-m*1000)):0;this.t=n.currentTime;this.ts=performance.now()-late}}};
  // 返事が来るまで呼びかける
  const hi=()=>p.send({event:'listening',id:tag,channel:'widget'});let tries=0;
  const h=setInterval(()=>{if(p.alive||!f.isConnected){clearInterval(h);return}if(giveUp&&document.visibilityState==='visible'&&++tries>45){clearInterval(h);giveUp();return}hi()},400);
  f.addEventListener('load',hi);return p}
// 動画から届いた知らせを読む。event：種類、info：中身、state：再生状態、video：題名とチャンネル（届いたときだけ）、now：いまの状態の一覧
function ytMessage(e){let host='',d;try{host=new URL(e.origin).hostname;if(!/(^|\.)youtube(-nocookie)?\.com$/.test(host))return null;d=typeof e.data==='string'?JSON.parse(e.data):e.data}catch(_){return null}
  if(!d)return null;const num=v=>typeof v==='number'?v:null,now=d.event==='infoDelivery'&&d.info&&typeof d.info==='object'?d.info:{};
  const q=d.info&&typeof d.info==='object'&&d.info.videoData;
  return {event:d.event,info:d.info,now,video:q&&typeof q.title==='string'&&q.title?{title:q.title,author:typeof q.author==='string'?q.author:''}:null,state:num(d.event==='onStateChange'?d.info:now.playerState)}}

// ===== 圏外でも開けるように、ページを端末に保存 =====
// page を渡すと、保存できたことを #offMsg に出す
function saveOffline(page){
  if(!('serviceWorker'in navigator)||!/^https?:/.test(location.protocol))return;
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(async()=>{if(!page)return;
    await navigator.serviceWorker.ready;if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
    if(await caches.match(new URL(page,location.href).href)){$('offMsg').hidden=false;$('offMsg').textContent='✓ このページは端末に保存済みで、圏外でも開けます。'}}).catch(()=>{})}
// ホーム画面から開いたとき：上端の帯（#edge）は、画面を回したあとなどに iOS に見落とされ、内容がぼけることがある。置き直して気づかせる
if(document.documentElement.classList.contains('app')){let h=0;const again=()=>{clearTimeout(h);h=setTimeout(()=>{const e=document.getElementById('edge');if(!e)return;e.style.display='none';requestAnimationFrame(()=>requestAnimationFrame(()=>{e.style.display=''}))},400)};
  for(const n of ['load','pageshow','resize'])addEventListener(n,again)}
