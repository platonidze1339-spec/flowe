'use strict';
// Копии Supabase не участвуют в локальной транзакции сохранения растения.
window.flowersCloud=(()=>{
 const bucket='/storage/v1/object/flowers-v6/', table='/rest/v1/flower_backups';
 const validHash=/^[a-f0-9]{64}$/;
 const load=()=>read('meta','flowersCloudV6');
 const save=c=>transaction(['meta'],'readwrite',g=>c?g('meta').put(c,'flowersCloudV6'):g('meta').delete('flowersCloudV6'));
 const revision=async()=>await read('meta','collectionRevision')||'v5';
 const date=s=>new Date(s).toLocaleString('ru',{dateStyle:'short',timeStyle:'short'});
 const mb=n=>(n/1e6).toLocaleString('ru',{maximumFractionDigits:1})+' МБ';
 const fail=msg=>{throw new Error(msg)};
 // Public client configuration. Access to data requires a user session and RLS.
 const defaults={url:'https://zikolqbqqlollggsrazf.supabase.co',key:'sb_publishable_NNIGqZz7mzcNIX1B1oNj0Q_HOiARiCX'};
 let busy=false,progress='',timer,retry=0;
 function validate(c){
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(c.url))fail('Укажите Project URL вида https://xxxx.supabase.co');
  if(!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(c.key))fail('Нужен публичный ключ sb_publishable_… из API Keys.');
 }
 function status(s){
  progress=s;
  const line=$('#cloudProgress');
  if(line)line.textContent=s;
 }
 async function request(c,path,{body,auth=true,raw=false,headers={},method}={}){
  validate(c);
  if(auth&&Date.now()+60000>=c.expires){
   const next=await token(c,'refresh_token',{refresh_token:c.refresh});
   if(next.user.id!==c.id)fail('Войдите снова.');
   await save(c);
  }
  const binary=body instanceof Blob;
  const h={apikey:c.key,...headers};
  if(auth)h.Authorization='Bearer '+c.access;
  if(body!==undefined)h['Content-Type']=binary?'application/octet-stream':'application/json';
  const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),90000);
  try{
   const r=await fetch(c.url+path,{method:method||(body===undefined?'GET':'POST'),headers:h,
    body:binary?body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal});
   if(!r.ok){
    const err=await r.json().catch(()=>({}));
    if(binary&&(r.status===409||err.error==='Duplicate'||err.statusCode==='409'))return false;
    if(path.startsWith('/auth/v1/token?grant_type=password'))fail('Не удалось войти. Проверьте почту и пароль пользователя приложения.');
    if(r.status===401||path.includes('grant_type=refresh_token'))fail('Сеанс истёк. Отключите облако и войдите снова.');
    if(r.status===413||r.status===507)fail('Проверьте лимиты и свободное место в Supabase.');
    if(r.status===403||r.status===404||err.code==='42501')fail('Нет доступа. Проверьте проект и выполнение supabase.sql.');
    fail('Supabase не завершил операцию ('+r.status+'). Проверьте квоту и настройки проекта.');
   }
   if(raw)return await r.blob();
   if(binary||r.status===204)return true;
   const text=await r.text();
   return text?JSON.parse(text):null
  }finally{clearTimeout(timeout)}
 }
 async function token(c,grant,body){
  const res=await request(c,'/auth/v1/token?grant_type='+grant,{body,auth:false});
  if(!res?.access_token||!res.refresh_token||!res.user?.id||!res.expires_in)fail('Не удалось открыть сеанс.');
  c.access=res.access_token;c.refresh=res.refresh_token;c.expires=Date.now()+res.expires_in*1000;
  return res
 }
 async function getPiece(c,h){
  if(!validHash.test(h))fail('Неверный адрес фотографии.');
  const blob=await request(c,bucket+c.id+'/'+h,{raw:true});
  if(await digest(blob)!==h)fail('Фотография повреждена. Попробуйте другую версию.');
  return blob
 }
 const maxPhotoBytes=500000;
 async function compressPhoto(file){
  if(file.size<=maxPhotoBytes)return file;
  const image=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  try{
   const longest=Math.max(image.width,image.height);
   let edge=Math.min(longest,2048);
   for(;;){
    canvas.width=Math.max(1,Math.round(image.width*edge/longest));
    canvas.height=Math.max(1,Math.round(image.height*edge/longest));
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.87,.79,.70]){
     const out=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
     if(!out?.size||out.type!=='image/jpeg')fail('Ошибка сжатия JPEG.');
     if(out.size<=maxPhotoBytes)return out
    }
    if(edge<=512)fail('Не удалось уменьшить фотографию.');
    edge=Math.floor(edge*.8)
   }
  }finally{image.close();canvas.width=canvas.height=1}
 }
 async function missingParts(c,hashes){
  if(!hashes.length)return [];
  const result=await request(c,'/rest/v1/rpc/flower_missing',{body:{hashes}});
  if(!Array.isArray(result))fail('Не удалось проверить файлы в облаке.');
  return result
 }
 async function backup(c,automatic){
  const rev=await revision();
  if(automatic&&rev===c.done)return;
  status('Проверяем фотографии…');
  const snap=await snapshot(true).catch(()=>fail('Не удалось прочитать коллекцию. Проверьте фотографии в настройках.'));
  const meta=JSON.parse(snap.data);
  const {list,locations,sizes,portraits}=meta;
  if(!list.length&&!locations.length)fail('Коллекция пуста. Предыдущие копии сохранены.');
  // Keep only the mapping of original hashes to verified cloud JPEGs.
  const index={},chunks=[],files=new Map(),known=new Set();
  for(const [size,,hash] of sizes){
   const prior=c.jpegIndex?.[hash];
   if(size>maxPhotoBytes&&prior?.[0]>0&&prior[0]<=maxPhotoBytes&&validHash.test(prior[2]))known.add(prior[2])
  }
  for(const h of await missingParts(c,[...known]))known.delete(h);
  let bytes=0;
  for(const [i,source] of snap.parts.entries()){
   let info=sizes[i]||portraits[i-sizes.length];
   if(i<sizes.length&&source.size>maxPhotoBytes){
    const original=info[2],previous=c.jpegIndex?.[original];
    if(!index[original]&&!known.has(previous?.[2])){
     status('Сжимаем фото · '+(i+1)+' из '+sizes.length);
     const jpeg=await compressPhoto(source).catch(()=>fail('Не удалось сжать фото № '+(i+1)+'. Проверьте снимок на устройстве.'));
     const hash=await digest(jpeg);
     index[original]=[jpeg.size,jpeg.type,hash];files.set(hash,jpeg)
    }
    index[original]??=previous; sizes[i]=info=index[original]
   }else{
    files.set(info[2],source)
   }
   bytes+=i<sizes.length?info[0]:info[1];
   chunks.push(info[2])
  }
  const data=JSON.stringify(meta);
  const manifest=JSON.stringify({data,chunks}),blob=new Blob([manifest]);
  if(blob.size>12000000)fail('Слишком много записей для одной версии. Скачайте локальную копию.');
  const checksum=await digest(blob);
  const missing=await missingParts(c,[...files.keys()]);
  let count=0;
  for(const h of missing){
   if(!files.has(h))fail('Не удалось проверить список файлов.');
   status('Загрузка в облако · '+(++count)+' из '+missing.length);
   const ok=await request(c,bucket+c.id+'/'+h,{body:files.get(h),headers:{'x-upsert':'false'}});
   if(!ok)await getPiece(c,h)
  }
  const [last]=await request(c,table+'?select=checksum,created_at&order=created_at.desc&limit=1');
  let saved=last;
  if(last?.checksum!==checksum){
   status('Сохраняем версию…');
   [saved]=await request(c,table+'?select=created_at',{body:{manifest,checksum,bytes,plant_count:list.length},headers:{Prefer:'return=representation'}})
  }
  if(!saved?.created_at)fail('Облако не подтвердило запись.');
  c.last=saved.created_at;c.done=rev;c.bytes=bytes;c.jpegIndex=index;
  c.error='';
  await save(c);
  if(await revision()!==rev)schedule();
  return 'Копия сохранена · '+mb(bytes)
 }
 async function recover(c,id){
  status('Проверяем копию…');
  const [row]=await request(c,table+'?select=manifest,checksum&id=eq.'+encodeURIComponent(id));
  if(!row||await digest(new Blob([row.manifest]))!==row.checksum)fail('Копия недоступна или повреждена.');
  const {data,chunks}=JSON.parse(row.manifest);
  const parts=[],seen=new Map();
  for(const h of chunks){
   status('Получаем фотографии · '+(parts.length+1)+' из '+chunks.length);
   if(!seen.has(h))seen.set(h,await getPiece(c,h));
   parts.push(seen.get(h))
  }
  status('Проверяем снимки и создаём миниатюры…');
  const count=await restore(await packSnapshot({data,parts}),true).catch(()=>fail('Проверьте свободное место или выберите другую копию.'));
  return 'Добавлено растений · '+count+'. Существующие карточки сохранены.'
 }
 function summary(c){
  if(!c)return 'Локальное хранение · подключить облако';
  return (c.auto?'Автокопирование включено':'Копирование вручную')+(c.last?' · '+date(c.last):'')
 }
 function badge(c){
  $('#settings').classList.toggle('cloudWarn',!!c?.error);
  if($('#cloudSummary'))$('#cloudSummary').textContent=c?.error||summary(c)
 }
 function settings(){
  const b=document.createElement('button');b.id='cloudOpen';
  b.innerHTML='<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6 19a5 5 0 0 1-1-9.9 7 7 0 0 1 13.5 1.1A4.5 4.5 0 0 1 18 19Z"/></svg><span>Supabase<small id="cloudSummary"></small></span><span aria-hidden="true">›</span>';
  modal.querySelector('.row').after(b);b.onclick=()=>panel();
  load().then(badge)
 }
 async function panel(message=''){
  const c=await load(),rev=await revision();
  if(!modal.open)return;
  const connected=c?`<div class="cloudInfo"><strong>${esc(c.email)}</strong><small>${esc(c.url)}</small></div>
   <p>${c.last?'Последняя копия с этого устройства · '+date(c.last)+' · '+mb(c.bytes):'С этого устройства ещё нет копий.'}</p>
   <p>${c.done===rev?'Все изменения сохранены в облаке.':'Есть изменения без подтверждённой облачной копии.'}</p>
   <label class="cloudSwitch"><input type="checkbox" id="cloudAuto" ${c.auto?'checked':''}>Автокопирование</label>
   <small>Копирование после изменений и при возвращении в приложение с интернетом. Для облака фото больше 500 КБ уменьшаются до 500 КБ. Оригиналы остаются на устройстве. После восстановления из облака будут доступны сжатые снимки.</small>
   <button class="primary wide" id="cloudNow">Создать копию</button>
   <button class="wide" id="cloudHistory">Восстановить из облака</button>
   <div id="cloudVersions"></div>
   <button class="wide" id="cloudLogout">Отключить на этом устройстве</button>`:
   `<form id="cloudLogin">
   <p>Войдите, чтобы сохранить коллекцию в облаке или восстановить её на другом устройстве.</p>
   <label>Электронная почта<input required type="email" name="email" autocomplete="username" autocapitalize="none" placeholder="mail@example.com"></label>
   <label>Пароль<input required name="password" type="password" autocomplete="current-password"></label>
   <small>Используйте учётную запись приложения «Цветочки». Копирование включается отдельно после входа.</small>
   <button class="primary wide">Войти</button></form>`;
  popup('Облако Supabase','<section id="cloudPanel">'+connected+'<p id="cloudProgress" role="status"></p><button class="wide" id="cloudBack">К настройкам</button></section>');
  $('#cloudProgress').textContent=message||progress||c?.error||'';
  $('#cloudBack').onclick=()=>$('#settings').click();
  if(!c){
   $('#cloudLogin').onsubmit=e=>{
    e.preventDefault();
    const f=new FormData(e.target);
    run(async current=>{
     if(current)fail('Облако уже подключено в другой вкладке.');
     const config={...defaults,email:f.get('email').trim(),auto:false};
     const session=await token(config,'password',{email:config.email,password:f.get('password')});
     config.id=session.user.id;
     await request(config,table+'?select=id&limit=1');
     await request(config,'/rest/v1/rpc/flower_missing',{body:{hashes:[]}});
     await save(config);
     return 'Вход выполнен. Выберите создание или восстановление копии.'
    },null)
   }
  }else{
   const account=c.url+'/'+c.id;
   $('#cloudNow').onclick=()=>run(active=>backup(active,false),account);
   $('#cloudAuto').onchange=e=>{
    const checked=e.target.checked;
    run(async active=>{
     active.auto=checked;active.error='';await save(active);
     if(checked)return await backup(active,true)||'Автокопирование включено.';
     return 'Автокопирование выключено.'
    },account)
   };
   $('#cloudHistory').onclick=()=>historyPage(account,0);
   $('#cloudLogout').onclick=()=>run(async active=>{
    try{if(navigator.onLine&&active.expires>Date.now()+60000)await request(active,'/auth/v1/logout?scope=local',{method:'POST'})}catch{}
    await save(null);return 'Сеанс удалён с устройства. Локальная коллекция и облачные копии остались.'
   },account)
  }
  setBusy(busy)
 }
 function historyPage(account,offset){
  run(async c=>{
   const rows=await request(c,table+'?select=id,created_at,plant_count,bytes&order=created_at.desc,id.desc&limit=11&offset='+offset);
   const target=$('#cloudVersions');
   if(!target)return;
   target.replaceChildren();
   function button(text,click){
    const b=document.createElement('button');b.className='wide';b.textContent=text;b.onclick=click;target.append(b)
   }
   if(offset)button('Более новые',()=>historyPage(account,offset-10));
   for(const r of rows.slice(0,10))button(date(r.created_at)+' · '+r.plant_count+' раст. · '+mb(r.bytes),()=>{
    if(confirm('Загрузить копию от '+date(r.created_at)+'? Добавятся недостающие растения и места. Существующие карточки и аватарки останутся без изменений.'))run(active=>recover(active,r.id),account)
   });
   if(rows.length>10)button('Более ранние',()=>historyPage(account,offset+10));
   return rows.length?'Выберите дату для восстановления.':'Нет сохранённых версий.'
  },account,false,true)
 }
 function setBusy(flag){
  document.querySelectorAll('#cloudPanel button:not(#cloudBack),#cloudPanel input').forEach(el=>el.disabled=flag)
 }
 async function run(action,account,automatic=false,historyOnly=false){
  if(busy){if(automatic)schedule();return}
  busy=true;setBusy(true);status('Подключение…');
  let message='',failed=false,started=false;
  async function work(){
   const c=await load();
   if(automatic&&!c?.auto)return;
   try{
    if(account&&(!c||account!==c.url+'/'+c.id))fail('Аккаунт изменился в другой вкладке.');
    if(automatic&&c.done===await revision())return;
    started=true;
    if(c&&navigator.onLine===false&&automatic)fail('Нет интернета. Копирование продолжится после подключения.');
    message=await action(c)||'';
    retry=0
   }catch(e){
    failed=true;
    message=e instanceof TypeError||e.name==='AbortError'?'Проверьте интернет и адрес Supabase.':e.message||'Операция прервана. Проверьте фото и свободное место.';
    if(c&&(automatic||c.auto&&c.done!==await revision())){
     c.error=message;await save(c);
     if(navigator.onLine&&retry++<3)schedule(60000*retry)
    }
   }
  }
  try{
   if(navigator.locks)await navigator.locks.request('flowers-cloud-v6',work);
   else await work()
  }catch{message='Не удалось открыть хранилище.';failed=true}
  finally{busy=false;setBusy(false);status(message)}
  const current=await load();badge(current);
  if((started||failed)&&$('#cloudPanel')&&modal.open&&!historyOnly&&(!failed||!$('#cloudLogin')))await panel(message);
  if(!$('#cloudPanel')&&!automatic&&message)notify(message)
 }
 function schedule(delay=3500){
  clearTimeout(timer);
  timer=setTimeout(async()=>{
   try{
    const c=await load();
    if(c?.auto&&c.done!==await revision())run(active=>backup(active,true),c.url+'/'+c.id,true)
   }catch{}
  },delay)
 }
 window.addEventListener('flowers-saved',()=>{retry=0;schedule()});
 window.addEventListener('online',()=>{retry=0;schedule(500)});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(1000)});
 ready.then(async()=>{if(db){badge(await load());schedule(1000)}}).catch(()=>{});
 return {settings}
})();

