// 圏外でも開けるように、ページを端末に保存しておく仕組み。
// 電波があるときは必ずサイトの最新版を取りにいき、取れないときだけ保存した版を出す。
// ファイルを増やしたら FILES に足す。
const CACHE='runlog-pages';
const FILES=['./','index.html','log.html','day.html','runlog.js','manifest.webmanifest','apple-touch-icon.png','favicon.png','icon-512.png'];
const WAIT=4000; // 電波が弱いとき、最新版を待つ時間（ミリ秒）

self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(CACHE);
  await c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})));
  await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));

self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url),root=new URL('./',self.registration.scope);
  // 自分のサイトのページだけを扱う（YouTubeなどには触らない）
  if(e.request.method!=='GET'||u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return;
  const name=u.pathname.slice(root.pathname.length)||'./';
  if(!FILES.includes(name))return;
  const key=new URL(name,root).href;
  const net=(async()=>{const r=await fetch(key,{cache:'no-cache'});if(r.ok)await(await caches.open(CACHE)).put(key,r.clone());return r})();
  e.waitUntil(net.catch(()=>{}));
  e.respondWith((async()=>{
    const saved=await(await caches.open(CACHE)).match(key);
    if(!saved)return net;
    const late=new Promise(r=>setTimeout(()=>r(null),WAIT));
    try{const r=await Promise.race([net,late]);return r&&r.ok?r:saved}catch(x){return saved}})())});
