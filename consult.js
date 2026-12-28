// 比べている2周の内容を、Claude などに相談するための文にまとめる。緯度・経度は入れない。
'use strict';
/* d：{course, base(基準の解析結果), cs(コーナー), label(i), A, B(なければnull)}
   A・B：{q:周, O:そのログの解析結果, name:'過去 16周', when:日時, rough:位置が粗いか, parts:[コーナーごとの part + exit]} */
function adviceText(d,ask){
  const {base,cs,A,B}=d,N=(x,n=0)=>x==null||!isFinite(x)?'-':x.toFixed(n),W=B?[A,B]:[A],pair=(f,n=0)=>W.map(w=>N(f(w),n)).join('→'),sg=(x,n)=>(x<0?'-':'+')+Math.abs(x).toFixed(n);
  const has=k=>W.some(w=>w.O.more.includes(k)),thr=has('thr'),rpm=has('rpm'),gear=W.some(w=>w.q.p.some(p=>isFinite(p.gear))),out=[];
  const day=t=>{const x=new Date(t);return x.getFullYear()+'/'+(x.getMonth()+1)+'/'+x.getDate()+' '+x.getHours()+':'+String(x.getMinutes()).padStart(2,'0')};
  out.push('サーキット走行のログを見て、ドライバーとしてのアドバイスをください。',
    '# 聞きたいこと',ask||(B?'比べる周のどこで差が付いているか、次の走行で試すことを効果の大きい順に教えてください。':'この周で伸ばせそうな所と、次の走行で試すことを効果の大きい順に教えてください。'),
    '# 走行',"コース："+(d.course||'不明')+'（1周 約'+Math.round(base.len)+'m）');
  W.forEach((w,i)=>out.push((B?(i?'比べる周：':'基準の周：'):'この周：')+w.name+' '+w.q.T.toFixed(2)+'秒（'+day(w.when)+'の走行、全'+w.O.laps.length+'周、ベスト'+w.O.best.T.toFixed(2)+'秒）'));
  if(B)out.push('差：'+sg(B.q.T-A.q.T,2)+'秒。以下、差は「比べる周−基準の周」で、＋は比べる周が遅い。「→」は「基準→比べる周」。');
  out.push('位置は計測線からの距離（基準のログのベストの走行ラインに沿ったm）。');
  const logs=[...new Set(W.map(w=>w.O))];logs.forEach(o=>{const w=W.find(w=>w.O===o);out.push('全周のタイム（'+day(w.when)+'）：'+o.laps.map(q=>q.n+'周'+q.T.toFixed(2)).join('、'))});
  out.push('# コーナーごとの比較（走る順）');
  cs.forEach((c,i)=>{
    const h=(a,b)=>{const p=pick(base.best.p,'m',a),q=pick(base.best.p,'m',b);return Math.atan2(q.y-p.y,q.x-p.x)},t=h(c.m,Math.min(base.len,c.m+8))-h(Math.max(0,c.m-8),c.m),left=Math.atan2(Math.sin(t),Math.cos(t))>0;
    const f=k=>w=>k(w.parts[i]),l=['【'+d.label(i)+'】'+(left?'左':'右')+'、区間'+Math.round(c.a)+'〜'+Math.round(c.b)+'m','区間タイム '+pair(f(p=>p.t),2)+'秒'+(B?'（'+sg(B.parts[i].t-A.parts[i].t,2)+'）':''),
      '入り '+pair(f(p=>p.r[0].v))+'km/h',(c.dip?'最低速 ':'曲がりの中ほど ')+pair(f(p=>p.low.v))+'km/h（'+pair(f(p=>p.low.m))+'m地点）','出口 '+pair(f(p=>p.r[p.r.length-1].v))+'km/h'];
    const any=k=>W.some(w=>k(w.parts[i])!=null);if(any(p=>p.brk))l.push('減速開始 '+pair(f(p=>p.brk))+'m地点');
    if(any(p=>p.exit.on))l.push('アクセルを半分まで開けた所 '+pair(f(p=>p.exit.on))+'m地点');
    if(any(p=>p.exit.thr))l.push('立ち上がりの平均開度 '+pair(f(p=>p.exit.thr))+'%');
    if(any(p=>p.exit.rpm))l.push('立ち上がりの平均回転数 '+pair(f(p=>p.exit.rpm==null?null:Math.round(p.exit.rpm/50)*50)));
    if(any(p=>p.exit.gear))l.push('立ち上がりのギア '+pair(f(p=>p.exit.gear))+'速');
    out.push(l.join('、'))});
  if(gear){out.push('# シフトの位置（推定）');for(const w of W){const r=gearRuns(w.q.p);if(r.length)out.push(w.name+'：'+r[0].g+'速で通過'+r.slice(1).map(x=>'、'+Math.round(x.a/5)*5+'mで'+x.g+'速').join(''))}}
  // その日の全周の中で、区間ごとの一番速いタイム
  for(const o of logs){const w=W.find(w=>w.O===o),T=o.laps.filter(q=>q.T<o.best.T*1.3).map(q=>({n:q.n,t:cs.map(c=>pick(q.p,'m',c.b).t-pick(q.p,'m',c.a).t)})),b=cs.map((_,i)=>T.reduce((a,x)=>x.t[i]<a.t[i]?x:a));
    if(T.length>1)out.push('# 区間ごとの一番速いタイム（'+day(w.when)+'の全周から）',cs.map((_,i)=>(i+1)+'コーナー'+b[i].t[i].toFixed(2)+'秒（'+b[i].n+'周）').join('、')+'。合計すると'+b.reduce((s,x,i)=>s+x.t[i],0).toFixed(2)+'秒')}
  const st=[10,20,25,50,100].find(s=>base.len/s<=130)||200;
  out.push('# '+st+'mごとの値',['位置m',...W.flatMap((w,i)=>{const n=B?(i?'比':'基'):'';return [n+'車速',...(thr?[n+'アクセル%']:[]),...(rpm?[n+'回転数']:[]),...(gear?[n+'ギア']:[])]}),...(B?['ここまでの差(秒)']:[])].join(','));
  for(let m=0;m<=base.len;m+=st){const P=W.map(w=>pick(w.q.p,'m',m));out.push([m,...P.flatMap(p=>[N(p.v),...(thr?[N(p.thr)]:[]),...(rpm?[p.rpm>0?N(Math.round(p.rpm/50)*50):'-']:[]),...(gear?[N(p.gear)]:[])]),...(B?[sg(P[1].t-P[0].t,2)]:[])].join(','))}
  const note=['位置と車速はGPS、減速開始は車速から計算した推定です。ブレーキの踏力や舵角のデータはありません。'];
  if(thr||rpm)note.push('アクセルと回転数は約0.7秒おきの記録で、間は直線でつないでいます。アクセルの位置は±10mほどの誤差があります。'+(W.some(w=>!w.O.more.length)?'データのない周は「-」です。':''));
  if(gear)note.push('ギアは、S2000のギア比と「回転数÷車速」からの推定です。シフトの位置は±10mほどの誤差があります。');
  if(W.some(w=>w.rough))note.push('位置が1秒に1回の粗い記録のログが入っています。');
  if(logs.length>1)note.push('別の日の走行なので、気温・路面・タイヤの違いも含みます。');
  if(B)note.push('きついコーナーの途中では、走るラインの内外の違いで「ここまでの差」が一時的に増減します。区間の終わりの値で見てください。');
  note.push('混雑で詰まった影響が入っていることもあります。');out.push('# データについて',note.join(''));return out.join('\n')}
