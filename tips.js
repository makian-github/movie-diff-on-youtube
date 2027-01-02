// Log Diff のコーナーごとの「試すこと」。減速の始まり・一番遅い所の車速・アクセル・摩擦円のGを組み合わせて、1つだけ選ぶ。
// 実際のログで、Gが低いこと自体は区間の遅さとほとんど関係がなかった。そのため、Gだけで遅い理由とは言わず、車速が落ちているときの見分けに使う。
'use strict';
// 一番遅い所の前後15mの、横のG（平均）。周ごとのぶれは、だいたい0.03〜0.13G
function sideG(o,q,c,m){const P=fcPts(o,q,c).filter(p=>Math.abs(p[2]-m)<=15);return P.length?P.reduce((s,p)=>s+Math.abs(p[0]),0)/P.length:null}
// その日の速い周の中で、手前と奥のどちらから減速したほうが速いか（digest.js の brakeOf）。偶然では出にくいときだけ 'early' か 'late'
const tipMemo=new WeakMap();
function brakeRel(o,c,len){let M=tipMemo.get(o);if(!M)tipMemo.set(o,M=new Map());const k=c.a+'_'+c.b;if(!M.has(k)){const r=brakeOf(fcFast(o).map(q=>({q,p:part(q,c,len)})));M.set(k,r&&r.rel)}return M.get(k)}
// 2周の違いをまとめる。into：区間に入る所の車速、pre：一番遅い所の25m手前までで、車速の差が一番大きい所の [A, B]。
// A・B：{o:build の結果, q:周, p:part の結果, k:減速の始まり（m。なければ null）}。差は B−A で、データがなければ null
function tipFacts(A,B,c){
  const x=exitPart(A.p,c),y=exitPart(B.p,c),sub=(a,b)=>a!=null&&b!=null?b-a:null,end=p=>p.r[p.r.length-1].v;let pre=null;
  A.p.r.forEach((p,i)=>{const v=B.p.r[i].v;if(p.m<A.p.low.m-25&&(!pre||v-p.v<pre[1]-pre[0]))pre=[p.v,v]});
  return {into:[A.p.r[0].v,B.p.r[0].v],pre,brk:sub(A.k,B.k),low:B.p.low.v-A.p.low.v,v:[A.p.low.v,B.p.low.v],out:end(B.p)-end(A.p),on:sub(x.on,y.on),thr:sub(x.thr,y.thr),g:[sideG(A.o,A.q,c,A.p.low.m),sideG(B.o,B.q,c,B.p.low.m)],dip:[fcLow(A.o,A.q,c),fcLow(B.o,B.q,c)]}}
// f：tipFacts の結果、d：タイム差（＋は B が遅い）、c：コーナー、rel：brakeRel の結果。{t:試すこと（速いときは、効いたこと）, w:理由} か null
function tipText(f,d,c,rel){
  if(Math.abs(d)<.05)return null;
  const into=f.into[1]-f.into[0],lo=c.dip?'一番遅い所':'曲がりの中ほど',kmh=f.v[0].toFixed(0)+'km/h',
    // 入ってくる車速が違えば、減速の位置も変わって当たり前なので、そのときは位置のせいにしない
    early=f.brk!=null&&f.brk<=-5&&into<3,late=f.brk!=null&&f.brk>=5&&into>-3,slow=f.low<=-1.5,fast=f.low>=1.5,
    gd=f.g[0]!=null&&f.g[1]!=null&&f.g[0]>.5?f.g[1]-f.g[0]:null,gs='横のG '+(f.g[0]||0).toFixed(2)+'→'+(f.g[1]||0).toFixed(2),
    lag=f.on!=null&&f.on>=14||f.thr!=null&&f.thr<=-10,lead=f.on!=null&&f.on<=-14||f.thr!=null&&f.thr>=10,hole=f.dip[0]!=null&&f.dip[1]!=null&&f.dip[1]-f.dip[0]<=-.12,
    from='基準より約'+Math.round(Math.abs(f.brk||0))+'m'+(early?'手前':'奥')+'から減速',R=(t,...w)=>({t,w:w.filter(Boolean).map(s=>s+'。').join('')});
  if(d<0){ // 速いほう：何が効いたか
    const G=gd==null?'':gd>=.12?'グリップを多く使えています（'+gs+'）':gd<.06&&fast?'グリップの使い方は近いので、大きく曲がれています（'+gs+'）':'';
    if(early&&(fast||lead))return R('手前から減速したのが効いた',from+'して、'+(fast?lo+'の車速が上がりました':'アクセルを早く開けられました'),G);
    if(late&&f.low>-1.5)return R('奥から減速しても、曲がりで遅れていない',from+'して、'+lo+'の車速も落ちていません',G);
    if(fast)return R(lo+'の車速を保てた',lead?'アクセルも早めです':'',G);
    if(lead)return R('アクセルを早く、大きく開けられた',lo+'の車速はほぼ同じです');
    if(f.out>=2)return R('出口の車速を伸ばせた','区間の終わりで '+f.out.toFixed(0)+'km/h 速くなっています');
    return null}
  const no=rel==='early'?'ただし、この日のほかの周では、手前から減速したほうが速い傾向です':'',
    // 車速が落ちているとき、グリップが余っているのか、小さく曲がっているのか
    room=gd==null?'':gd<=-.12?'グリップにはまだ余裕がありそうです（'+gs+'）':Math.abs(gd)<.06?'グリップは基準と同じくらい使えているので、小さく曲がっている可能性があります（'+gs+'）':'',
    gap=hole?'ブレーキから曲がりに移る間に、Gが一度抜けています（'+f.dip[0].toFixed(2)+'→'+f.dip[1].toFixed(2)+'G）':'',tail=lag?'アクセルも遅れています':'',
    run=into<=-3?'入ってくる車速も '+f.into[0].toFixed(0)+'→'+f.into[1].toFixed(0)+'km/h と遅いので、前のコーナーの立ち上がりも見直す所です':'';
  if(late&&slow)return R('減速を少し手前から（まず5m）',from+'したぶん、'+lo+'の車速が落ちています',tail,rel==='late'?'ただし、この日のほかの周では、奥から減速したほうが速い傾向です':'');
  if(late&&(lag||f.out<=-2))return R('減速を少し手前から（まず5m）',from+'したぶん、立ち上がりが遅れています',rel==='late'?'ただし、この日のほかの周では、奥から減速したほうが速い傾向です':'');
  if(early&&slow)return R(no?'ブレーキを早めに抜いて '+kmh+' で曲がる':'減速を少し奥から（まず5m）、'+kmh+' で曲がる',from+'していて、'+lo+'でも落としすぎています',room,tail,run,no);
  if(slow){
    if(gd!=null&&Math.abs(gd)<.06)return R('大きく曲がって '+kmh+' を保つ',room,tail,run);
    return R(hole?'ブレーキを少しずつ抜きながら曲がる':'ブレーキを早めに抜いて '+kmh+' で曲がる',f.brk!=null&&Math.abs(f.brk)<5?'減速の始まりはほぼ同じなので、落としすぎています':lo+'で '+Math.abs(f.low).toFixed(0)+'km/h 遅くなっています',room,gap,tail,run)}
  if(fast&&(lag||f.out<=-2))return R('向きを変えてから、早くアクセルを開ける',lo+'は速いのに、'+(lag?'アクセルが遅れています':'出口で '+Math.abs(f.out).toFixed(0)+'km/h 遅くなっています')+'。入りで速すぎる可能性があります',early?from+'しています':'',run);
  if(early&&!no)return R('減速を少し奥から（まず5m）',from+'しています',lo+'の車速は'+(fast?'足りています':'ほぼ同じです'),tail);
  if(lag)return R('アクセルを早めに、大きく開ける',lo+'の車速は'+(fast?'足りています':'ほぼ同じです')+'。遅れは立ち上がりです',run);
  if(f.pre&&f.pre[1]-f.pre[0]<=-3){const s='進入で '+f.pre[0].toFixed(0)+'→'+f.pre[1].toFixed(0)+'km/h';return into<=-3?R('前のコーナーの立ち上がりを先に直す',run.replace('も ','が ').replace('前のコーナーの立ち上がりも見直す所です','その分がここに出ています')):R('進入で車速を落としすぎない',s+' ですが、'+lo+'の車速は'+(fast?'足りています':'ほぼ同じです'))}
  if(f.out<=-2)return R('立ち上がりで早く加速に移る','出口で '+Math.abs(f.out).toFixed(0)+'km/h 遅くなっています',run);
  return null}
