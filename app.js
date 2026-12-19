'use strict';
const $=s=>document.querySelector(s), modal=$('#modal'), cards=$('#cards'), search=$('#query'), shelves=$('#shelves'), sort=$('#sort');
const paths={
grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
shelf:'M3 4v16M21 4v16M3 10h18M3 18h18M7 6v4M10 5v5M14 14v4M17 13v5',
heart:'M12 21S2 15 2 8.5A5.5 5.5 0 0 1 12 5.4 5.5 5.5 0 0 1 22 8.5C22 15 12 21 12 21Z',
gear:'M10 2h4l.7 2.6 2 .9 2.5-1.1 2.1 3.4-1.9 2.1.1 3.6 2 2-2.1 3.6-2.8-1-2 .9-.6 3h-4l-.7-3-2-.9-2.7 1-2.1-3.6 2-2v-3L2.6 8l2.1-3.5 2.6 1 2-.9Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
plus:'M12 4v16M4 12h16',search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
sort:'M7 20V4L3 8M7 4l4 4M17 4v16l-4-4M17 20l4-4',down:'M6 9l6 6 6-6',
close:'M6 6l12 12M18 6 6 18',leaf:'M12 21V10C12 5 17 3 22 3Q22 12 12 12M12 16Q2 16 2 7Q12 7 12 16',
photo:'M3 6h5l2-3h4l2 3h5v14H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0'};
const icon=k=>`<svg width="${k==='down'?16:20}" height="${k==='down'?16:20}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
let db,plants=[],page=0,timer;
const uid=()=>crypto.randomUUID(), nav=[...document.querySelectorAll('nav button')];
const notify=msg=>{
 let t=$('#toast');(modal.open?modal:document.body).append(t); t.textContent=msg;t.hidden=false;
 clearTimeout(timer);timer=setTimeout(()=>t.hidden=true,4000);
};
function transaction(stores,mode,action){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(stores,mode,{durability:mode==='readwrite'?'strict':'default'}),get=s=>tx.objectStore(s);
  tx.onabort=()=>reject(tx.error||Error());tx.oncomplete=()=>resolve();
  try{action(get,tx)}catch(e){tx.abort();reject(e)}
 });
}
function read(store,key){
 return new Promise((resolve,reject)=>{
  const s=db.transaction(store).objectStore(store),r=key===undefined?s.getAll():s.get(key);
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
}
const commit=action=>transaction(['plants','photos','thumbs','meta'],'readwrite',action);
const write=action=>commit((g,tx)=>{
 g('meta').put(uid(),'collectionRevision');
 action(g,tx)
}).then(()=>window.dispatchEvent(new Event('flowers-saved')));
const channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('flower-changes'):null;
let places=[],avatars=new Map();
function displayAvatar(box,blob){
 if(!blob){box.innerHTML=icon('shelf');return}
 const img=new Image(),url=URL.createObjectURL(blob);
 img.alt='';img.onload=img.onerror=()=>URL.revokeObjectURL(url);
 box.replaceChildren(img);img.src=url
}
async function avatarImage(file){
 const img=await createImageBitmap(file);
 const canvas=document.createElement('canvas'),side=Math.min(img.width,img.height);
 canvas.width=canvas.height=Math.min(320,side);
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,canvas.width,canvas.height);
 img.close();
 return new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error()),'image/jpeg',.9))
}
const order=(a,b)=>a.localeCompare(b,'ru',{numeric:true});
const normalize=s=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
function placeNames(saved,rows){
 return [...new Set([...saved,...rows.map(p=>p.shelf).filter(Boolean)])].sort(order)
}
function renderPlaces(groups,q){
 const list=groups.filter(s=>s.toLowerCase().includes(q));
 $('#count').textContent=list.length;
 for(const name of list){
  const rows=plants.filter(p=>shelf(p)===name);
  const el=document.createElement('article');
  el.className='location';
  el.innerHTML='<button class="open-place"><span class="place-icon">'+icon('shelf')+'</span><span><b>'+esc(name)+'</b><small>Растений · '+rows.length+'</small></span></button>';
  displayAvatar(el.querySelector('.place-icon'),avatars.get(name));
  el.firstChild.onclick=()=>switchPage(0,name);
  if(name!=='Без полки'){
   const edit=document.createElement('button');edit.className='round';edit.setAttribute('aria-label','Изменить место «'+name+'»');
   edit.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/></svg>';
   edit.onclick=()=>placeEditor(name);el.append(edit)
  }
  cards.append(el)
 }
 if(!list.length)cards.innerHTML='<div class="empty">'+(q?'Место не найдено':'Добавьте первое место для растений')+'</div>';
}
async function changePlace(old,name,avatar){
 let reason='Не удалось сохранить изменения. Проверьте свободное место.';
 await write((g,tx)=>{
  const pictures=g('meta').get('avatars'),saved=g('meta').get('places'),rows=g('plants').getAll();
  rows.onsuccess=()=>{
   const all=placeNames(saved.result||[],rows.result);
   if(old&&!all.includes(old)){reason='Место уже изменено. Откройте список заново.';tx.abort();return}
   if(name&&(normalize(name)==='без полки'||all.some(v=>v!==old&&normalize(v)===normalize(name)))){
    reason='Выберите другое название. Это уже занято.';tx.abort();return
   }
   const next=(saved.result||[]).filter(s=>s!==old);
   if(name)next.push(name);
   g('meta').put(next,'places');
   const map=pictures.result||new Map();
   const picture=avatar===undefined?map.get(old):avatar;
   if(old)map.delete(old);
   if(name&&picture)map.set(name,picture);
   g('meta').put(map,'avatars');
   if(old)for(const p of rows.result)if(p.shelf===old){
    g('plants').put({...p,shelf:name,rev:uid()},p.id)
   }
  }
 }).catch(()=>{throw Error(reason)});
 await refresh(true)
}
function placeEditor(old=''){
 const count=plants.filter(p=>p.shelf===old).length;
 popup(old?'Изменить место':'Новое место',`<form>
 <div class="avatar-row">
 <span id="avatarPreview" class="place-icon"></span>
 <div><label class="upload">${icon('photo')}<span id="avatarText"></span><input id="avatarFile" type="file" accept="image/*"></label>
 <button type="button" id="clearAvatar">Убрать фото</button></div></div>
 <label>Название места<input name="place" required maxlength="60" placeholder="Например, балкон или стеллаж № 2" value="${esc(old)}"></label>
 <p>${old?'Новое название появится во всех связанных карточках.':'Место можно создать заранее и выбрать позже в карточке растения.'}</p>
 <button class="primary wide">${old?'Сохранить':'Добавить место'}</button>
 ${old?'<button class="danger wide" type="button" id="removePlace">Удалить место</button>':''}</form>`);
 const form=$('form'),file=$('#avatarFile'),clear=$('#clearAvatar'),preview=$('#avatarPreview'),label=$('#avatarText');
 let avatar;
 function drawAvatar(){
  const current=avatar===undefined?avatars.get(old):avatar;
  displayAvatar(preview,current);
  label.textContent=current?'Заменить фото':'Добавить фото';
  clear.style.display=current?'inline-flex':'none'
 }
 drawAvatar();
 clear.onclick=()=>{avatar=null;drawAvatar()};
 file.onchange=async()=>{
  const selected=file.files[0];if(!selected)return;
  form.inert=true;
  try{avatar=await avatarImage(selected);drawAvatar()}
  catch{notify('Не удалось открыть фото. Выберите другой файл.')}
  finally{form.inert=false;file.value=''}
 };
 if(!old)form.elements.place.focus();
 async function submit(name){
  if(form.inert)return;
  form.inert=true;
  try{
   await changePlace(old,name,avatar);
   search.value='';render();if(form.isConnected)modal.close();notify(name?'Место сохранено':'Место удалено')
  }catch(e){notify(e.message)}finally{form.inert=false}
 }
 form.onsubmit=e=>{
  e.preventDefault();const name=form.elements.place.value.trim();
  if(!name)return notify('Введите название места');
  navigator.storage?.persist?.().catch(()=>{});
  return submit(name)
 };
 if(old)$('#removePlace').onclick=()=>{
  if(confirm('Удалить «'+old+'»? Растения ('+count+') останутся в коллекции без полки. Фотографии и заметки сохранятся.'))return submit('')
 }
}
async function digest(blob){
 const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
 return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}
async function checkStorage(){
 const rows=await read('plants');
 let total=0,broken=0,missing=0;
 for(const p of rows)for(const k of p.photos){
  if(demo(k))continue;
  total++;
  try{
   const b=await read('photos',k);
   if(!b?.size)throw Error();
   const picture=await createImageBitmap(b);picture.close();
   if(!(await read('thumbs',k))?.size)missing++
  }catch{broken++}
 }
 return 'Проверено фото: '+total+'. Недоступно оригиналов: '+broken+'. Отсутствует миниатюр: '+missing+'.'
}

async function refresh(broadcast=false){
 let rows,saved,pictures;
 await transaction(['plants','meta'],'readonly',g=>{rows=g('plants').getAll();saved=g('meta').get('places');pictures=g('meta').get('avatars')});
 avatars=pictures.result||new Map();
 plants=rows.result.sort((a,b)=>b.created-a.created);
 places=placeNames(saved.result||[],plants);render();
 if(broadcast)channel?.postMessage(1);
}
if(channel)channel.onmessage=()=>{if(db)refresh()};
async function init(){
 const req=indexedDB.open('flowers',1);
 req.onupgradeneeded=()=>['plants','photos','thumbs','meta'].forEach(s=>req.result.createObjectStore(s));
 db=await new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)});
 await commit(g=>{
  const r=g('meta').get('ready');r.onsuccess=()=>{
   if(r.result)return;
   ['Монстера','Орхидея','Фикус Эластика','Пилея','Спатифиллум','Калатея','Нефролепис','Каланхоэ'].forEach((name,i)=>{
    const id=uid();
    g('plants').put({id,name,shelf:['Верхняя полка','Подоконник','Нижняя полка','Средняя полка'][i%4],date:'2025-0'+(i+1)+'-12',notes:['Протираю листья влажной салфеткой.','Цветёт с начала весны.','Появился новый лист.','Подарок от подруги.','','','',''][i],photos:['demo'+i],demo:true,fav:i===0||i===5,created:8-i},id);
   });g('meta').put(true,'ready')
  }
 });
 await commit(g=>{
  const saved=g('meta').get('places'),rows=g('plants').getAll();
  rows.onsuccess=()=>{if(!saved.result)g('meta').put(placeNames([],rows.result.filter(p=>!p.demo)),'places')}
 });
 await refresh()
}
const demo=k=>/^demo[0-7]$/.test(k),asset=k=>k.at(-1)+'.jpg';
function showPhoto(img,key,small=false){
 if(demo(key)){img.src=asset(key);return}
 read(small?'thumbs':'photos',key).then(b=>{
  if(!img.isConnected||!b)return;
  const url=URL.createObjectURL(b);img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url
 })
}
const observer=new IntersectionObserver(entries=>entries.forEach(e=>{
 if(e.isIntersecting){observer.unobserve(e.target);showPhoto(e.target,e.target.dataset.key,e.target.dataset.size==='small')}
}),{rootMargin:'350px'});
const shelf=p=>p.shelf||'Без полки';
function render(){
 observer.disconnect();cards.replaceChildren();
 nav.forEach((b,i)=>b.classList.toggle('active',i===page));
 $('h1').textContent=['Мои растения','Полки','Избранное'][page];
 const groups=[...new Set([...places,...plants.map(shelf)])].sort(order);
 const isPlaces=page===1;
 cards.classList.toggle('places',isPlaces);
 $('#add').innerHTML=icon('plus')+'Добавить<span>'+(isPlaces?' место':' растение')+'</span>';
 $('#add').setAttribute('aria-label',isPlaces?'Добавить место':'Добавить растение');
 search.placeholder=isPlaces?'Поиск мест':'Поиск растений';
 search.setAttribute('aria-label',search.placeholder);
 let current=shelves.value;
 shelves.replaceChildren(new Option('Все полки',''),...groups.map(s=>new Option(s,s)));
 shelves.value=groups.includes(current)?current:'';
 $('#filter span').textContent=shelves.value||'Все полки';
 $('#filter').hidden=page===1;$('#filter').style.display=page===1?'none':'';
 sort.parentElement.style.display=page===1?'none':'';
 $('#examples').hidden=!plants.some(p=>p.demo);
 const q=search.value.toLowerCase().trim();
 if(isPlaces)return renderPlaces(groups,q);
 let list=plants.filter(p=>(page!==2||p.fav)&&(page===1||!shelves.value||shelf(p)===shelves.value)&&[p.name,p.notes,shelf(p)].join(' ').toLowerCase().includes(q));
 if(sort.selectedIndex===1)list.reverse();
 if(sort.selectedIndex===2)list.sort((a,b)=>a.name.localeCompare(b.name,'ru'));
 if(sort.selectedIndex===3)list.sort((a,b)=>b.date.localeCompare(a.date));

 $('#count').textContent=list.length;
 for(const p of list){
  const el=document.createElement('article'),key=p.photos[0],group=page===1;
  el.innerHTML=`<button class="tile"><span class="cover">${key?'<img alt="">':icon('leaf')}</span><b>${esc(group?shelf(p):p.name)}</b><span class="meta">${group?'Растений · '+plants.filter(v=>shelf(v)===shelf(p)).length:icon('shelf')+esc(shelf(p))}</span></button>`;
  cards.append(el);
  if(key){let img=el.querySelector('img');img.dataset.key=key;img.dataset.size='small';observer.observe(img)}
  el.firstChild.onclick=()=>group?switchPage(0,shelf(p)):details(p);
  if(!group){
   const like=document.createElement('button');like.className='like round'+(p.fav?' liked':'');like.innerHTML=icon('heart');
   like.setAttribute('aria-label',p.fav?'Убрать из избранного':'В избранное');
   like.onclick=async()=>{await write(g=>{const s=g('plants'),r=s.get(p.id);r.onsuccess=()=>{if(r.result)s.put({...r.result,fav:!r.result.fav},p.id)}});await refresh(true)};
   el.append(like)
  }
 }
 if(!list.length)cards.innerHTML='<div class="empty">'+(!q&&shelves.value&&page===0?'Здесь пока нет растений. Нажмите «Добавить».':q||shelves.value?'Ничего не найдено':page===2?'Нажмите на сердечко на фото растения':page===1?'Укажите полку в карточке растения':'Добавьте первое растение')+'</div>';
}
function switchPage(i,s=''){page=i;search.value='';shelves.value=s;render();window.scrollTo(0,0)}
nav.forEach((b,i)=>b.onclick=()=>switchPage(i));
search.oninput=shelves.onchange=sort.onchange=render;
function popup(title,html){
 document.body.append($('#toast'));modal.innerHTML='<div class="row"><h2>'+esc(title)+'</h2><button class="round" aria-label="Закрыть">'+icon('close')+'</button></div>'+html;
 modal.querySelector('button').onclick=()=>modal.close();modal.showModal();modal.scrollTop=0
}
modal.addEventListener('close',()=>{if(!modal.open){document.body.append($('#toast'));modal.replaceChildren()}});
function details(p){
 popup(p.name,`<div class="viewer"></div><p class="meta">${icon('shelf')}${esc(shelf(p))}</p><p>Дата покупки · ${p.date?new Date(p.date+'T12:00').toLocaleDateString('ru',{dateStyle:'long'}):'не указана'}</p><p class="note">${esc(p.notes)}</p><button class="primary wide" id="edit">Изменить</button><button class="danger wide" id="delete">Удалить растение</button>`);
 const viewer=$('.viewer');
 for(const [i,k] of p.photos.entries()){
  const img=new Image();img.alt='Фото '+(i+1);img.dataset.key=k;viewer.append(img);observer.observe(img)
 }
 if(p.photos.length>1){
  viewer.insertAdjacentHTML('afterend','<div class="pager"><button class="round" aria-label="Предыдущее фото">'+icon('down')+'</button><small aria-live="polite"></small><button class="round" aria-label="Следующее фото">'+icon('down')+'</button></div><div class="film"></div>');
  const pager=$('.pager'),strip=$('.film'),prev=pager.firstChild,next=pager.lastChild;
  const go=i=>{viewer.scrollLeft=i*viewer.clientWidth;sync()};
  let current=0;
  function sync(){
   if(!viewer.clientWidth)return;
   current=Math.max(0,Math.min(p.photos.length-1,Math.round(viewer.scrollLeft/viewer.clientWidth)));
   prev.disabled=current===0;next.disabled=current===p.photos.length-1;
   pager.querySelector('small').textContent=(current+1)+' из '+p.photos.length;
   strip.querySelector('[aria-current]')?.removeAttribute('aria-current');
   const active=strip.children[current];active.setAttribute('aria-current','true');
   strip.scrollLeft=active.offsetLeft-(strip.clientWidth-active.offsetWidth)/2
  }
  p.photos.forEach((key,i)=>{
   const button=document.createElement('button'),img=new Image();
   button.setAttribute('aria-label','Показать фото '+(i+1));button.onclick=()=>go(i);
   img.alt='';img.dataset.key=key;img.dataset.size='small';button.append(img);strip.append(button);observer.observe(img)
  });
  prev.onclick=()=>go(current-1);next.onclick=()=>go(current+1);
  viewer.onscroll=sync;sync()
 }
 $('#edit').onclick=()=>editor(p);
 $('#delete').onclick=()=>deletePlant(p)
}
async function thumbnail(file){
 const img=await createImageBitmap(file),scale=Math.min(1,640/Math.max(img.width,img.height)),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,img.width*scale);canvas.height=Math.max(1,img.height*scale);
 canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close();
 return new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error()),'image/jpeg',.84))
}
function remove(g,p,keep=[]){
 for(const k of p.photos)if(!keep.includes(k)){g('photos').delete(k);g('thumbs').delete(k)}
 g('plants').delete(p.id)
}
$('#add').onclick=()=>page===1?placeEditor():editor();
function editor(old){
 const p=old||{id:uid(),name:'',notes:'',date:'',shelf:shelves.value==='Без полки'?'':shelves.value,photos:[],fav:false};
 const knownPlaces=places.slice();let photos=p.photos.slice(),pending=new Map();
 popup(old?'Изменить растение':'Новое растение',`<form>
 <div class="photo-editor">
  <div id="coverSlot"></div>
  <div><strong>Главное фото</strong>
   <label class="upload">${icon('photo')}<span id="photoAction"></span><input type="file" id="files" multiple accept="image/*"></label>
   <small id="photoTip"></small>
  </div>
 </div>
 <div id="extras" hidden><div id="extraTitle"></div><div class="gallery"></div><small>Нажмите на снимок, чтобы сделать его главным.</small></div>
 <label>Название<input name="plant" required maxlength="100" placeholder="Например, монстера" value="${esc(p.name)}"></label>
 <label>Место хранения<select name="shelf" id="plantPlace"><option value="">Без полки</option></select></label>
 <label id="newPlaceRow" hidden>Название нового места<input name="newPlace" disabled maxlength="60" placeholder="Например, балкон"></label>
 <label>Дата покупки<input type="date" name="date" value="${esc(p.date)}"></label>
 <label>Заметки<textarea name="notes" placeholder="Уход, пересадки и наблюдения…">${esc(p.notes)}</textarea></label>
 <button class="primary wide" id="save">Сохранить</button>${old?'<button type="button" class="danger wide" id="delete">Удалить растение</button>':''}</form>`);
 const form=$('form'),gallery=$('.gallery'),files=$('#files'),save=$('#save');
 const picker=form.elements.shelf,newPlace=form.elements.newPlace,row=$('#newPlaceRow');
 for(const name of knownPlaces)picker.add(new Option(name,name));
 const createOption=new Option('＋ Создать место…',uid());
 picker.add(createOption);
 picker.value=p.shelf;
 picker.onchange=()=>{
  const creating=picker.selectedOptions[0]===createOption;
  row.hidden=newPlace.disabled=!creating;
  newPlace.required=creating;
  if(creating)newPlace.focus()
 };
 const slot=$('#coverSlot'),action=$('#photoAction'),tip=$('#photoTip');
 function draw(){
  if(!form.isConnected)return;
  gallery.replaceChildren();slot.innerHTML=photos.length?'':icon('photo');
  action.textContent=photos.length?'Добавить ещё':'Выбрать фото';
  tip.textContent=photos.length?'Новые снимки добавятся к основному.':'Можно выбрать несколько. Первое станет главным.';
  $('#extras').hidden=photos.length<2;
  $('#extraTitle').textContent='Дополнительные фото · '+(photos.length-1);
  photos.forEach((key,i)=>{
   const box=document.createElement('div');box.className='shot';
   const img=new Image();img.alt=i?'Фото '+(i+1):'Главное фото';
   if(i){
    const pick=document.createElement('button');pick.type='button';pick.className='pick';
    pick.setAttribute('aria-label','Сделать фото '+(i+1)+' главным');
    pick.append(img);box.append(pick);
    pick.onclick=()=>{photos=[key,...photos.filter(k=>k!==key)];draw()}
   }else box.append(img);
   const removePhoto=document.createElement('button');
   removePhoto.type='button';removePhoto.className='round';removePhoto.innerHTML=icon('close');
   removePhoto.setAttribute('aria-label',i?'Убрать фото '+(i+1):'Убрать главное фото');
   removePhoto.onclick=()=>{photos=photos.filter(k=>k!==key);pending.delete(key);draw()};
   box.append(removePhoto);(i?gallery:slot).append(box);
   if(pending.has(key)){const u=URL.createObjectURL(pending.get(key).thumb);img.onload=img.onerror=()=>URL.revokeObjectURL(u);img.src=u}else showPhoto(img,key,true)
  })
 }
 draw();
 files.onchange=async()=>{
  save.disabled=files.disabled=true;
  const batch=[...files.files];
  for(const [i,file] of batch.entries()){
   if(!form.isConnected)return;
   action.textContent='Загрузка '+(i+1)+' из '+batch.length;
   try{const thumb=await thumbnail(file),key=uid();pending.set(key,{file,thumb});photos.push(key)}
   catch{notify('Не удалось открыть '+file.name)}
  }
  files.value='';draw();gallery.scrollLeft=gallery.scrollWidth;save.disabled=files.disabled=false
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(save.disabled)return;
  const values=new FormData(form),name=values.get('plant').trim();
  if(!name)return notify('Введите название');
  const chosen=newPlace.disabled?picker.value:newPlace.value.trim();
  if(!newPlace.disabled&&(!chosen||normalize(chosen)==='без полки'))return notify('Укажите другое название места');
  save.disabled=true;
  navigator.storage?.persist?.().catch(()=>{});
  const next={...p,name,notes:values.get('notes'),date:values.get('date'),shelf:chosen,photos,demo:false,created:p.created||Date.now(),rev:uid()};
  try{
   await write((g,tx)=>{
    const saved=g('meta').get('places'),rows=g('plants').getAll();
    const req=g('plants').get(p.id);req.onsuccess=()=>{
     if(next.shelf){
      const available=placeNames(saved.result||[],rows.result);
      if(knownPlaces.includes(next.shelf)&&!available.includes(next.shelf)){tx.abort();return}
      next.shelf=available.find(v=>normalize(v)===normalize(next.shelf))||next.shelf;
      if(normalize(next.shelf)==='без полки')next.shelf='';
      if(next.shelf)g('meta').put([...new Set([...(saved.result||[]),next.shelf])],'places')
     }
     if(old&&(!req.result||req.result.rev!==p.rev)){tx.abort();return}
     if(old){remove(g,req.result,photos);next.fav=req.result.fav}
     for(const [k,v] of pending){g('photos').put(v.file,k);g('thumbs').put(v.thumb,k)}
     g('plants').put(next,p.id)
    }
   });
   const filtered=!!shelves.value;
   modal.close();await refresh(true);
   if(!old||page===1||filtered)switchPage(0,filtered?shelf(next):'');
   notify(next.shelf?'Сохранено · '+next.shelf:'Сохранено')
  }catch{save.disabled=false;notify('Не удалось сохранить. Проверьте свободное место и изменения в других вкладках.')}
 };
 if(old)$('#delete').onclick=()=>deletePlant(p)
}
async function deletePlant(p){
 if(!confirm('Удалить «'+p.name+'» вместе с фотографиями и заметками? Это действие нельзя отменить.'))return;
 const button=$('#delete');button.disabled=true;
 try{
  await write((g,tx)=>{
   const r=g('plants').get(p.id);
   r.onsuccess=()=>{
    if(!r.result||r.result.rev!==p.rev){tx.abort();return}
    remove(g,r.result)
   }
  });
  if(button.isConnected)modal.close();
  await refresh(true);notify('Растение удалено')
 }catch{button.disabled=false;notify('Не удалось удалить. Откройте карточку заново.')}
}
async function snapshot(personalOnly=false){
 const parts=[],sizes=[];
 let list,saved,pictures;
 await transaction(['plants','photos','meta'],'readonly',(g,tx)=>{
  saved=g('meta').get('places');pictures=g('meta').get('avatars');
  const r=g('plants').getAll();
  r.onsuccess=()=>{
   list=personalOnly?r.result.filter(p=>!p.demo):r.result;
   for(const p of list)for(const k of p.photos)if(!demo(k)){
    const req=g('photos').get(k);
    req.onsuccess=()=>{
      if(!req.result?.size)return tx.abort();
     parts.push(req.result);sizes.push([req.result.size,req.result.type])
    }
   }
  }
 });
 for(let i=0;i<parts.length;i++)sizes[i].push(await digest(parts[i]));
 const portraits=[];
 for(const [name,b] of pictures.result||[]){
  portraits.push([name,b.size,await digest(b)]);parts.push(b)
 }
 return {parts,data:JSON.stringify({list,sizes,locations:saved.result||[],portraits})}
}
async function packSnapshot({parts,data}){
 const info=new Blob([JSON.stringify({format:'flowers3',data,hash:await digest(new Blob([data]))})]);
 return new Blob([...parts,info,String(info.size).padStart(12,'0')],{type:'application/octet-stream'})
}
async function archive(){return packSnapshot(await snapshot())}
async function restore(file,cloudCopy=false){
 const n=Number(await file.slice(-12).text()),end=file.size-12-n;
 if(!Number.isSafeInteger(n)||n<=0||end<0||n>64000000)throw Error();
 const payload=JSON.parse(await file.slice(end,end+n).text());
 const modern=['flowers2','flowers3'].includes(payload.format);
 if(modern){
  if(typeof payload.data!=='string'||await digest(new Blob([payload.data]))!==payload.hash)throw Error()
 }else if(payload.format!=='flowers1')throw Error();
 const {list,sizes,locations=[],portraits=[]}=modern?JSON.parse(payload.data):payload;
 if(!Array.isArray(list)||!Array.isArray(sizes)||!Array.isArray(locations)||!locations.every(s=>typeof s==='string'&&s.trim()&&s.length<=60))throw Error();
 if(!cloudCopy&&!confirm('Добавить растения из копии ('+list.length+')? Текущие записи сохранятся. Повторное восстановление создаст дубликаты.'))return;
 const images=[];let offset=0;
 for(const p of list){
  if(![p.name,p.notes,p.date,p.shelf].every(x=>typeof x==='string')||!Array.isArray(p.photos))throw Error();
  const originalId=p.id;
  p.id=uid();p.rev=uid();p.demo=false;p.created=Number(p.created)||Date.now();p.fav=!!p.fav;
  if(cloudCopy)p.sourceId=String(p.sourceId||originalId);
  for(let i=0;i<p.photos.length;i++){
   if(typeof p.photos[i]!=='string')throw Error();
   if(demo(p.photos[i]))continue;
   const [length,type,hash]=sizes[images.length];
   if(!Number.isSafeInteger(length)||length<=0||offset+length>end)throw Error();
   const k=uid(),b=file.slice(offset,offset+length,type);
   if(modern&&await digest(b)!==hash)throw Error();
   images.push([k,b,await thumbnail(b)]);offset+=length;p.photos[i]=k
  }
 }
 const restored=new Map();
 if(!Array.isArray(portraits))throw Error();
 for(const [name,length,hash] of portraits){
  if(!locations.includes(name)||!Number.isSafeInteger(length)||length<=0||offset+length>end)throw Error();
  const b=file.slice(offset,offset+length,'image/jpeg');
  if(await digest(b)!==hash)throw Error();
  const img=await createImageBitmap(b);img.close();
  restored.set(name,b);offset+=length
 }
 if(offset!==end||images.length!==sizes.length)throw Error();
 let addedCount=0;
 await write(g=>{
  const saved=g('meta').get('places');
  const pictures=g('meta').get('avatars');
  pictures.onsuccess=()=>{
   const map=pictures.result||new Map();
   for(const [name,b] of restored)if(!map.has(name))map.set(name,b);
   g('meta').put(map,'avatars')
  };
  saved.onsuccess=()=>g('meta').put(placeNames([...(saved.result||[]),...locations],list),'places');
  const existing=g('plants').getAll();
  existing.onsuccess=()=>{
   const ids=new Set(existing.result.flatMap(p=>[p.id,p.sourceId]).filter(Boolean));
   const added=list.filter(p=>!cloudCopy||!ids.has(p.sourceId));
   const used=new Set(added.flatMap(p=>p.photos));
   for(const [key,b,thumb] of images)if(used.has(key)){g('photos').put(b,key);g('thumbs').put(thumb,key)}
   for(const p of added)g('plants').put(p,p.id);
   addedCount=added.length
  }
 });
 if(!cloudCopy)modal.close();
 switchPage(0);await refresh(true);notify('Добавлено растений · '+addedCount);
 return addedCount
}
async function clearExamples(){
 if(!confirm('Убрать все неизменённые примеры? Ваши растения останутся.'))return;
 await write(g=>{const r=g('plants').getAll();r.onsuccess=()=>r.result.filter(p=>p.demo).forEach(p=>remove(g,p))});
 modal.close();await refresh(true)
}
$('#examples button').onclick=clearExamples;
let install;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e});
$('#settings').onclick=async()=>{
 popup('Настройки',`<strong>Хранилище</strong><p id="usage"></p><p id="persistent"></p><button class="wide" id="protect">Запросить постоянное хранение</button><button class="wide" id="verify">Проверить фотографии</button><p id="report" role="status"></p><p>Данные хранятся в этом браузере на устройстве. Перед очисткой данных сайта или сменой устройства сохраните копию вместе с фотографиями.</p>
 <button class="primary wide" id="export">Скачать резервную копию</button>
 <label class="upload">Восстановить из копии<input type="file" id="restore" accept=".flowers"></label>
 ${plants.some(p=>p.demo)?'<button class="wide" id="clean">Убрать примеры</button>':''}
 <p>Чтобы установить «Цветочки», выберите установку в меню браузера. На iPhone откройте сайт в Safari и выберите «Поделиться» → «На экран Домой».</p>
 ${install?'<button class="wide" id="install">Установить приложение</button>':''}`);
 if(window.flowersCloud)window.flowersCloud.settings();
 if(install)$('#install').onclick=async()=>{await install.prompt();install=null;modal.close()};
 if($('#clean'))$('#clean').onclick=clearExamples;
 $('#export').onclick=async e=>{
  const btn=e.currentTarget;btn.disabled=true;
  try{
   const a=document.createElement('a');a.href=URL.createObjectURL(await archive());a.download='Цветочки-'+new Date().toISOString().slice(0,10)+'.flowers';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  }catch{notify('Не удалось создать копию')}finally{btn.disabled=false}
 };
 $('#restore').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  e.target.disabled=true;const label=e.target.parentElement.firstChild;label.textContent='Восстановление…';
  try{await restore(file)}catch{notify('Проверьте файл копии и свободное место')}finally{e.target.disabled=false;label.textContent='Восстановить из копии'}
 };
 const usage=$('#usage'),status=$('#persistent'),protect=$('#protect'),report=$('#report');
 const showStatus=ok=>{
  status.textContent=ok?'Браузер разрешил постоянное хранение.':'Браузер может очистить данные при нехватке места.';
  protect.style.display=ok||!navigator.storage?.persist?'none':''
 };
 protect.onclick=async()=>{try{showStatus(await navigator.storage.persist());if(protect.style.display!=='none')notify('Браузер не предоставил разрешение')}catch{showStatus(false)}};
 $('#verify').onclick=async e=>{
  const btn=e.currentTarget;btn.disabled=true;report.textContent='Проверяем оригиналы и миниатюры…';
  try{report.textContent=await checkStorage()}catch{report.textContent='Проверка прервана. Попробуйте снова.'}finally{btn.disabled=false}
 };
 showStatus(await navigator.storage?.persisted?.().catch(()=>false));

 if(navigator.storage?.estimate){
  const {usage:used,quota}=await navigator.storage.estimate();
  usage.textContent='Занято '+(used/1048576).toFixed(1)+' МБ из '+(quota/1073741824).toFixed(1)+' ГБ доступной квоты.'
 }
};
if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>notify('Офлайн-режим недоступен'));
const ready=init().catch(()=>{cards.innerHTML='<p class="empty">Не удалось открыть хранилище. Проверьте настройки браузера и обновите страницу.</p>'});
