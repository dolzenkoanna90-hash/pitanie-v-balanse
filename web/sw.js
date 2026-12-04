/* Only the public static application files are cached. Diary data is never captured here. */
importScripts('./offline-assets.js');
const {version,core}=self.PITANIE_OFFLINE;
const scope=self.registration.scope;
const prefix='pitanie-offline:'+scope+':';
const release=prefix+version;
const abs=(path)=>new URL(path,scope).href;
const offlineUrls=new Set(core.map(abs));

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(release);
    await cache.addAll(core.map(path=>new Request(abs(path),{cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys()){
      if(name.startsWith(prefix)&&name!==release)await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message',event=>{
  if(event.data!=='PITANIE_OFFLINE_STATUS'||!event.ports?.[0])return;
  event.waitUntil((async()=>{
    try{
      const cache=await caches.open(release);
      const urls=new Set((await cache.keys()).map(req=>req.url));
      event.ports[0].postMessage({ready:core.every(name=>urls.has(abs(name)))});
    }catch{event.ports[0].postMessage({ready:false});}
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||!req.url.startsWith(scope))return;
  if(req.mode==='navigate'){
    const exact=new URL(req.url);
    exact.search='';exact.hash='';
    if(![scope,abs('index.html')].includes(exact.href))return;
    event.respondWith((async()=>{
      const cache=await caches.open(release);
      return (await cache.match(abs('index.html')))||fetch(req);
    })());
  }else if(offlineUrls.has(req.url)){
    event.respondWith((async()=>{
      const cache=await caches.open(release);
      return (await cache.match(req))||fetch(req);
    })());
  }
});
