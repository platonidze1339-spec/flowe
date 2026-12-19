const prefix='flowers:'+self.registration.scope+':',version=prefix+'6.2',files=['./','index.html','app.js','cloud.js','style.css','app.webmanifest','icon192.png','icon512.png',...Array.from({length:8},(_,i)=>i+'.jpg')];
self.oninstall=e=>e.waitUntil(caches.open(version).then(c=>c.addAll(files)));
self.onactivate=e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==version).map(k=>caches.delete(k)))).then(()=>clients.claim()));
self.onfetch=e=>{if(e.request.method==='GET'&&e.request.url.startsWith(self.registration.scope))e.respondWith(caches.open(version).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)))};

