// コース図（.pth）と計測線（.cln）の保管と、ログに合うものの自動選択。log.html と day.html で共通に使う。
'use strict';
const hash=t=>{let a=2166136261,b=5381;for(let i=0;i<t.length;i++){const c=t.charCodeAt(i);a=Math.imul(a^c,16777619)>>>0;b=(Math.imul(b,33)+c)>>>0}return a.toString(36)+b.toString(36)};
const courseId=data=>hash(JSON.stringify(data)); // 中身が同じなら、名前が違っても同じ番号になる

// ログの近くの地点を原点にした、メートル単位の座標
const metric=log=>{const la=log.la[0],lo=log.lo[0],k=Math.cos(la*Math.PI/180)*111320;return p=>[(p[0]-lo)*k,(p[1]-la)*111320]};
const every=(a,n)=>{const s=Math.max(1,a.length/n),r=[];for(let i=0;i<a.length;i+=s)r.push(a[Math.floor(i)]);return r};
// コース図とログの合い具合（小さいほど合う）。走った所にコースがあるか、コースのある所を走ったかの両方を見るので、
// 同じサーキットの別レイアウトも見分けられる。1か所の外れは60mまでで数える
function courseFit(log,pth){
  const M=metric(log),run=log.la.map((la,i)=>[log.lo[i],la]).filter((_,i)=>log.v[i]>25).map(M),E=pth.map(p=>p.map(M)),segs=[],even=[];
  for(const p of E)for(let i=1;i<p.length;i++){const [a,b]=[p[i-1],p[i]],L=Math.hypot(b[0]-a[0],b[1]-a[1]);segs.push([a[0],a[1],b[0]-a[0],b[1]-a[1],L*L||1]);for(let s=0;s<L;s+=10)even.push([a[0]+(b[0]-a[0])*s/L,a[1]+(b[1]-a[1])*s/L])}
  const mean=(P,f)=>P.reduce((s,p)=>s+Math.min(60,Math.sqrt(f(p))),0)/(P.length||1),dense=every(run,3000);
  return mean(every(run,250),p=>{let m=1e9;for(const [x,y,ex,ey,l] of segs){const t=clamp(((p[0]-x)*ex+(p[1]-y)*ey)/l,0,1);m=Math.min(m,(x+ex*t-p[0])**2+(y+ey*t-p[1])**2)}return m})
    +mean(every(even,250),p=>{let m=1e9;for(const q of dense)m=Math.min(m,(q[0]-p[0])**2+(q[1]-p[1])**2);return m})}
// ログが計測線を横切った回数（多いほうの向きだけ）
function crossings(log,cln){
  const M=metric(log),[P,Q]=cln.map(M),ex=Q[0]-P[0],ey=Q[1]-P[1],l=ex*ex+ey*ey||1,n=[0,0];let a=null;
  log.la.forEach((la,i)=>{const p=M([log.lo[i],la]),x=p[0]-P[0],y=p[1]-P[1],s=y*ex-x*ey,t=(x*ex+y*ey)/l;if(a!=null&&(a<0)!==(s<0)&&t>=0&&t<=1&&log.v[i]>25)n[+(s>0)]++;a=s});return Math.max(...n)}

const courses={
  list:[], // {id, kind:'pth'か'cln', name, data, at:保存した時刻}
  async load(){
    const l=await dbGet('lib');if(Array.isArray(l)){this.list=l;return}
    // 1つしか保存できなかった頃のデータを引き継ぐ
    const o=await dbGet('crs'),c=o&&o.c;if(!c)return;const old=(o.name||'').split('、');
    if(await this.add(['pth','cln'].filter(k=>c[k]).map(k=>({kind:k,name:c[k+'Name']||old.find(n=>extOf(n)===k)||KIND[k].n+'.'+k,data:c[k]}))))dbSet('crs',null)},
  has(id){return this.list.some(c=>c.id===id)},
  async save(change){const l=await dbGet('lib');if(Array.isArray(l))this.list=[...l,...this.list.filter(c=>!l.some(q=>q.id===c.id))];this.list=change(this.list);return await dbSet('lib',this.list)!==false},
  // セクター情報は、マーカーとして memos.js に入れる
  add(items){const S=items.filter(c=>c.kind==='sci');if(S.length){const ok=S.map(c=>sciAdd(c.data)).every(Boolean);items=items.filter(c=>c.kind!=='sci');if(!ok||!items.length)return Promise.resolve(ok)}const at=Date.now(),n=new Map(items.map((c,i)=>{const id=courseId(c.data);return [id,{id,kind:c.kind,name:c.name,data:c.data,at:at+i}]}));return this.save(l=>[...l.filter(c=>!n.has(c.id)),...n.values()])},
  remove(id){return this.save(l=>l.filter(c=>c.id!==id))},
  // ログに合うものを選ぶ。want：{pth,cln} の番号で指定があれば、それを優先する
  resolve(log,want={}){
    const r={log,crs:{},auto:{},pick:{},near:{}},pref=courses.pref();
    for(const k of ['pth','cln']){
      const c=this.list.filter(c=>c.kind===k&&awayFrom(log,k==='pth'?c.data.flat():clnPts(c.data))<=FAR).map(c=>({c,s:k==='pth'?courseFit(log,c.data):-crossings(log,c.data)}));
      const top=Math.min(...c.map(q=>q.s));c.sort((a,b)=>k==='pth'?a.s-b.s:(a.s>top*.9)-(b.s>top*.9)||b.c.at-a.c.at); // 計測線は、横切った回数がほぼ同じなら新しいほう
      r.near[k]=c.map(q=>q.c);const a=r.near[k][0],p=a&&pref[a.id],w=this.list.find(c=>c.id===want[k]);r.auto[k]=a?a.id:'';
      const sel=w||(p===''?null:r.near[k].find(c=>c.id===p)||a);r.pick[k]=sel?sel.id:'';if(sel){r.crs[k]=sel.data;r.crs[k+'Name']=sel.name;if(!r.near[k].includes(sel))r.near[k].push(sel)}}
    return r},
  // 自動の選択を手で変えたら、次に同じものが自動で選ばれたときも、変えたほうを使う
  pref(){try{return JSON.parse(LS.get('crsPref')||'{}')||{}}catch(e){return {}}},
  prefer(auto,id){const p=this.pref();if(auto===id)delete p[auto];else p[auto]=id;LS.set('crsPref',JSON.stringify(p))},
  // 選んだファイルを保管する。ok：保管したもの、notes：伝えること
  async take(files){
    const ok=[],notes=[];
    for(const f of files){const r=await inspect(f,null).catch(()=>({x:extOf(f.name)})),q='「'+f.name+'」';
      if(r.kind==='log'||r.kind==='rc')notes.push(q+'は走行ログです。走行ログの欄で選んでください。');
      else if(!r.kind)notes.push(q+(['pth','cln','sci'].includes(r.x)?'は .'+r.x+' ですが、中身を'+KIND[r.x].n+'として読み取れません。壊れているか、別の形式かもしれません。':'は'+extTxt(r.x)+'です。'+'ここで選ぶのは、コース図の .pth と計測線の .cln、セクター情報の .sci です。'));
      else{ok.push({kind:r.kind,name:f.name,data:r.data});if(r.kind==='sci')notes.push(q+'の区切り'+r.data.length+'本を、マーカーとして入れました。そのコースのログを開くと、セクタータイムが出ます。');if(r.x!==KIND[r.kind].x)notes.push(q+'は'+extTxt(r.x)+'ですが、中身から'+KIND[r.kind].n+'として保存しました。')}}
    if(ok.length&&!await this.add(ok))notes.push('コース図を'+NOT_SAVED);
    return {ok,notes}},
  // 読み込み画面の中の表示。r：resolve の結果（ログがなければ null）、line：仮の計測線を使っているか、change：選び直したとき
  show(box,r,line,change){
    const n=this.list.length,p=t=>el('p',t,'small'),out=[];
    if(!r)out.push(p(n?n+'件を保存済みです。走行ログを読み込むと、走った場所に合うものを自動で選びます。':'まとめて選べます。一度選べば保存され、次からは走った場所に合うものを自動で選びます。'));
    else for(const k of ['pth','cln']){const c=r.near[k];
      if(!c.length){out.push(p(KIND[k].n+'：'+(this.list.some(q=>q.kind===k)?'保存済みの中に、この場所のものはありません':'まだありません')+(k==='cln'?'（仮の計測線を使います）':'')));continue}
      const s=el('select'),l=el('label',KIND[k].n,'crsPick');s.dataset.k=k;for(const q of c)s.append(new Option(q.name+(c.length>1&&q.id===r.auto[k]?'（自動）':''),q.id));s.append(new Option('使わない',''));s.value=r.pick[k];s.onchange=()=>{this.prefer(r.auto[k],s.value);change()};l.append(s);out.push(l)}
    if(r&&line&&r.pick.cln)out.push(p('この計測線を通る周が見つからないため、仮の計測線を使っています。'));
    if(n){const d=el('details'),u=el('ul','','crsList');d.open=!!(box.querySelector('details')||{}).open;d.append(el('summary','保存済みのコース図と計測線（'+n+'件）'),u);
      for(const c of [...this.list].sort((a,b)=>a.name.localeCompare(b.name,'ja'))){const li=el('li'),b=el('button','消す');b.type='button';b.setAttribute('aria-label',c.name+'を消す');
        b.onclick=async()=>{if(!b.dataset.arm){b.dataset.arm=1;b.textContent='もう一度押すと消す';setTimeout(()=>{delete b.dataset.arm;b.textContent='消す'},3000);return}await this.remove(c.id);change()};li.append(el('span',c.name),b);u.append(li)}out.push(d)}
    box.replaceChildren(...out)}};
