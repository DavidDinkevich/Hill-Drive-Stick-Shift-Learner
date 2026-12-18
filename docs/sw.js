const CACHE='gear-practice-v17';
const FILES=['./','./index.html','./style.css?v=17','./engine.js?v=17','./drive.js?v=17','./stall-audio.js?v=17','./app.js?v=17','./engine-loop-v2.wav','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('gear-practice-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
 event.respondWith(fetch(event.request).catch(()=>caches.match(event.request).then(result=>result||(event.request.mode==='navigate'?caches.match('./index.html'):Response.error()))));
});
