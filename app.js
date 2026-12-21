const DB_NAME='EverydayMemoryLiveDB', STORE='memories';
let db, currentCategory='All', selectedId=null, pendingImages=[], existingImages=[], dateFilterEnabled=false, standardSaveSubmit=null;
const categories=['All','School','Home services','Contacts','Events','Holidays','Shopping','Links','General'];
const $=id=>document.getElementById(id);
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:'id',autoIncrement:true});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
function localDateString(d=new Date()){const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,'0'),day=String(d.getDate()).padStart(2,'0');return `${y}-${m}-${day}`}
function parseRelevantDate(text, savedAt=new Date()){
  const t=(text||'').replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi,'$1');
  const months={jan:0,january:0,feb:1,february:1,mar:2,march:2,apr:3,april:3,may:4,jun:5,june:5,jul:6,july:6,aug:7,august:7,sep:8,sept:8,september:8,oct:9,october:9,nov:10,november:10,dec:11,december:11};
  let m=t.match(/\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i);
  if(m){const month=months[m[2].toLowerCase()];const year=Number(m[3]||savedAt.getFullYear());const d=new Date(year,month,Number(m[1]));if(d.getMonth()===month&&d.getDate()===Number(m[1]))return localDateString(d)}
  m=t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if(m){let day=Number(m[1]),month=Number(m[2])-1,year=Number(m[3]||savedAt.getFullYear());if(year<100)year+=2000;const d=new Date(year,month,day);if(d.getMonth()===month&&d.getDate()===day)return localDateString(d)}
  if(/\btoday\b/i.test(t))return localDateString(savedAt);
  if(/\btomorrow\b/i.test(t)){const d=new Date(savedAt);d.setDate(d.getDate()+1);return localDateString(d)}
  return null;
}
function savedDateOf(x){return x.savedDate||localDateString(new Date(x.created||Date.now()))}
function imagesOf(item){return Array.isArray(item.images)?item.images.filter(Boolean):(item.image?[item.image]:[])}
// Backup and restore: one versioned format, with compatibility for both earlier formats.
function blobToBackup(blob){
  return new Promise((resolve,reject)=>{
    if(!blob){resolve(null);return;}
    const reader=new FileReader();
    reader.onload=()=>resolve({type:blob.type||'application/octet-stream',data:String(reader.result).split(',')[1]||''});
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
function dataUrlToBlob(dataUrl){
  const match=String(dataUrl).match(/^data:([^;,]*)(;base64)?,(.*)$/s);
  if(!match)throw new Error('Invalid photo data URL');
  const mime=match[1]||'application/octet-stream';
  if(match[2]){
    const binary=atob(match[3]),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return new Blob([bytes],{type:mime});
  }
  return new Blob([decodeURIComponent(match[3])],{type:mime});
}
function backupPhotoToBlob(value){
  if(!value)return null;
  if(value instanceof Blob)return value;
  if(typeof value==='string'){
    if(value.startsWith('data:'))return dataUrlToBlob(value);
    return null;
  }
  if(typeof value==='object'&&typeof value.data==='string'){
    const binary=atob(value.data),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return new Blob([bytes],{type:value.type||'application/octet-stream'});
  }
  return null;
}
async function createEverydayMemoryBackup(){
  const items=await allItems(),memories=[];
  for(const item of items){
    const copy={...item};copy.imagesData=[];
    for(const photo of imagesOf(item)){const packed=await blobToBackup(photo);if(packed)copy.imagesData.push(packed)}
    delete copy.images;delete copy.image;delete copy.id;memories.push(copy);
  }
  return {format:'everyday-memory-backup',version:2,exportedAt:new Date().toISOString(),memoryCount:memories.length,memories};
}
window.createEverydayMemoryBackup=createEverydayMemoryBackup;
async function exportBackup(){
  const payload=await createEverydayMemoryBackup();
  const blob=new Blob([JSON.stringify(payload)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`everyday-memory-backup-${localDateString()}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  alert(`Backup created with ${payload.memoryCount} ${payload.memoryCount===1?'memory':'memories'}. Keep this file somewhere safe.`);
}
async function restoreBackup(file){
  if(!file)return;
  let payload;try{payload=JSON.parse(await file.text())}catch{alert('That file could not be read. Please choose an Everyday Memory backup JSON file.');return}
  let savedItems=null;
  if(payload?.format==='everyday-memory-backup'&&Array.isArray(payload.memories))savedItems=payload.memories;
  else if(payload?.app==='Everyday Memory'&&Array.isArray(payload.items))savedItems=payload.items;
  if(!savedItems){alert('This does not look like a supported Everyday Memory backup file.');return}
  if(!confirm(`Add ${savedItems.length} memories from this backup? Existing memories will be kept. Restoring the same backup more than once may create duplicates.`)){$('restoreFile').value='';return}
  let restored=0;
  for(const raw of savedItems){
    const item={...raw};let values=[];
    if(Array.isArray(raw.imagesData))values=raw.imagesData;
    else if(Array.isArray(raw.images)&&raw.images.length)values=raw.images;
    else if(raw.image)values=[raw.image];
    const photos=values.map(backupPhotoToBlob).filter(Boolean);
    delete item.id;delete item.imagesData;item.images=photos;item.image=photos[0]||null;
    if(!item.savedDate)item.savedDate=savedDateOf(item);
    if(!Number.isFinite(Number(item.created)))item.created=Date.now();
    await saveItem(item);restored++;
  }
  window.EverydayMemoryDrive?.queueAutoBackup();
  $('restoreFile').value='';currentCategory='All';dateFilterEnabled=false;renderChips();await render();
  alert(`Restore complete: ${restored} ${restored===1?'memory':'memories'} added. Existing memories were kept.`);
}
window.restoreEverydayMemoryBackup=restoreBackup;
function renderImagePreview(){const all=[...existingImages.map((file,i)=>({file,existing:true,index:i})),...pendingImages.map((file,i)=>({file,existing:false,index:i}))];$('imagePreview').innerHTML=all.map(x=>`<div class="preview-item"><img src="${URL.createObjectURL(x.file)}" alt="Photo preview"><button type="button" class="remove-photo" data-existing="${x.existing}" data-index="${x.index}" aria-label="Remove photo">✕</button></div>`).join('');$('imagePreview').querySelectorAll('.remove-photo').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.index);if(b.dataset.existing==='true')existingImages.splice(i,1);else pendingImages.splice(i,1);renderImagePreview()})}

function allItems(){return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readonly'),r=tx.objectStore(STORE).getAll();r.onsuccess=()=>resolve(r.result.sort((a,b)=>b.created-a.created));r.onerror=()=>reject(r.error)})}
function saveItem(item){return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),r=tx.objectStore(STORE).add(item);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
function updateItem(item){return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),r=tx.objectStore(STORE).put(item);r.onsuccess=resolve;r.onerror=()=>reject(r.error)})}
function deleteItem(id){return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),r=tx.objectStore(STORE).delete(id);r.onsuccess=resolve;r.onerror=()=>reject(r.error)})}
function inferCategory(text,url){const t=(text+' '+url).toLowerCase();if(/school|class|dress.?up|bring|student|child|kid|teacher|uniform/.test(t))return 'School';if(/carpenter|plumber|electrician|tailor|grill|installer|repair|service provider/.test(t))return 'Home services';if(/holiday|closed|closure|vacation/.test(t))return 'Holidays';if(/event|party|celebration|theme day|fest/.test(t))return 'Events';if(/shopping|buy|order|grocery|product/.test(t))return 'Shopping';if(url)return 'Links';if(/phone|contact|call|mobile|number/.test(t))return 'Contacts';return 'General'}
function extract(text){const out=[];const dateMatches=text.match(/\b(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:,\s*)?(?:\d{1,2}\s+\w+)?|\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?))\b/gi);if(dateMatches)out.push('Possible date: '+dateMatches.join(', '));if(/bring|carry|send|pack/i.test(text)){const line=text.split(/[.!?\n]/).find(x=>/bring|carry|send|pack/i.test(x));if(line)out.push('Items/preparation: '+line.trim())}if(/dress|wear|costume|come as/i.test(text)){const line=text.split(/[.!?\n]/).find(x=>/dress|wear|costume|come as/i.test(x));if(line)out.push('Dress requirement: '+line.trim())}if(/holiday|closed|closure/i.test(text))out.push('Possible school holiday/closure');if(/event|day|celebrat|party/i.test(text))out.push('Possible event');return out}
function renderChips(){ $('categoryChips').innerHTML=categories.map(c=>`<button class="chip ${currentCategory===c?'active':''}" data-cat="${c}">${c}</button>`).join('');$('categoryChips').querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{currentCategory=b.dataset.cat;renderChips();render()})}
function safe(s){return (s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function render(){const items=await allItems(),query=$('search').value.toLowerCase().trim(),selectedDate=$('filterDate').value;let filtered=items.filter(x=>(!dateFilterEnabled||(selectedDate&&x.eventDate===selectedDate))&&(currentCategory==='All'||x.category===currentCategory)&&(!query||[x.title,x.content,x.category,x.url,x.phone,(x.extracted||[]).join(' ')].join(' ').toLowerCase().includes(query)));
$('showAll').textContent=dateFilterEnabled?'All memories':'Filter by selected date';const dateLabel=dateFilterEnabled&&selectedDate?new Date(selectedDate+'T00:00:00').toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'}):'All dates';$('summary').textContent=`${filtered.length} ${filtered.length===1?'memory':'memories'} for ${dateLabel} · ${items.length} saved`;if(!filtered.length){$('results').innerHTML=`<div class="empty">${dateFilterEnabled&&selectedDate?'Nothing planned for this date. 💛':'Nothing found yet. Save your first message, screenshot, link, or note.'}</div>`;return} $('results').innerHTML=filtered.map(x=>`<article class="memory" data-id="${x.id}"><h3>${safe(x.title||'Untitled memory')}</h3><div class="meta"><span class="tag">${safe(x.category)}</span>${x.eventDate?`<span class="tag relevant-tag"><img src="calendar-icon.png" alt=""> Relevant: ${safe(new Date(x.eventDate+'T00:00:00').toLocaleDateString())}</span>`:''}<span class="tag">Saved: ${safe(new Date(savedDateOf(x)+'T00:00:00').toLocaleDateString())}</span>${x.phone?`<span class="tag">📞 ${safe(x.phone)}</span>`:''}${x.url?'<span class="tag">🔗 Link</span>':''}</div><div class="snippet">${safe((x.content||'').slice(0,220))}${(x.content||'').length>220?'…':''}</div>${imagesOf(x).length?`<div class="memory-photos">${imagesOf(x).slice(0,4).map(file=>`<img src="${URL.createObjectURL(file)}" alt="Saved photo">`).join('')}</div>`:''}</article>`).join('');$('results').querySelectorAll('[data-id]').forEach(el=>el.onclick=()=>openDetail(Number(el.dataset.id)))}
function clearForm(){ $('saveForm').reset();$('eventDate').value='';pendingImages=[];existingImages=[];$('imagePreview').innerHTML='';$('extraction').style.display='none'}
function showExtract(){const text=$('content').value;const e=extract(text);const detected=parseRelevantDate(text);if(detected&&!$('eventDate').value){$('eventDate').value=detected;e.unshift('Relevant date detected: '+new Date(detected+'T00:00:00').toLocaleDateString())} $('extraction').style.display='block';$('extraction').innerHTML=e.length?'<strong>Suggested details</strong><ul>'+e.map(x=>'<li>'+safe(x)+'</li>').join('')+'</ul>':'No obvious details detected yet. You can still save it.';if($('category').value==='Auto-detect')$('category').value=inferCategory(text,$('url').value)}
$('openSave').onclick=()=>{$('saveDialog').showModal();clearForm();$('eventDate').value=''};$('closeDialog').onclick=()=>{$('saveForm').onsubmit=standardSaveSubmit||$('saveForm').onsubmit;$('saveDialog').close();clearForm()};$('showAll').onclick=()=>{$('search').value='';currentCategory='All';dateFilterEnabled=!dateFilterEnabled;if(dateFilterEnabled&&!$('filterDate').value)$('filterDate').value=localDateString();renderChips();render()};$('search').oninput=render;$('filterDate').onchange=()=>{dateFilterEnabled=true;render()};$('todayBtn').onclick=()=>{$('filterDate').value=localDateString();dateFilterEnabled=true;render()};$('previewExtract').onclick=showExtract;
$('image').onchange=e=>{pendingImages.push(...Array.from(e.target.files||[]));renderImagePreview();e.target.value=''};
$('saveForm').onsubmit=async e=>{e.preventDefault();const content=$('content').value.trim(),url=$('url').value.trim();let category=$('category').value;if(category==='Auto-detect')category=inferCategory(content,url);const title=$('title').value.trim()||content.split(/\n/)[0].slice(0,70)||'Saved item';const created=Date.now(),savedDate=localDateString(new Date(created));const autoDate=parseRelevantDate(content,new Date(created));const item={title,content,url,phone:$('phone').value.trim(),category,eventDate:$('eventDate').value||autoDate||null,savedDate,images:pendingImages.slice(),image:pendingImages[0]||null,extracted:extract(content),created};await saveItem(item);window.EverydayMemoryDrive?.queueAutoBackup();$('saveDialog').close();clearForm();currentCategory='All';dateFilterEnabled=false;renderChips();render()};
standardSaveSubmit=$('saveForm').onsubmit;
async function openDetail(id){selectedId=id;const item=(await allItems()).find(x=>x.id===id);if(!item)return;$('detailBody').innerHTML=`<h2>${safe(item.title)}</h2><div class="meta"><span class="tag">${safe(item.category)}</span>${item.eventDate?`<span class="tag relevant-tag"><img src="calendar-icon.png" alt=""> Relevant: ${safe(new Date(item.eventDate+'T00:00:00').toLocaleDateString())}</span>`:''}<span class="tag">Saved: ${safe(new Date(savedDateOf(item)+'T00:00:00').toLocaleDateString())}</span></div><p class="snippet">${safe(item.content)}</p>${item.phone?`<p><b>Phone:</b> ${safe(item.phone)}</p>`:''}${item.url?`<p><a href="${safe(item.url)}" target="_blank" rel="noopener">${safe(item.url)}</a></p>`:''}${imagesOf(item).length?`<h3>Photos (${imagesOf(item).length})</h3><div class="detail-photos">${imagesOf(item).map(file=>`<img src="${URL.createObjectURL(file)}" alt="Saved photo">`).join('')}</div>`:''}${item.extracted?.length?'<h3>Suggested details</h3><ul>'+item.extracted.map(s=>'<li>'+safe(s)+'</li>').join('')+'</ul>':''}<small>Saved ${new Date(item.created).toLocaleString()}</small>`;$('detailDialog').showModal()}
$('closeDetail').onclick=()=>$('detailDialog').close();$('deleteItem').onclick=async()=>{if(selectedId&&confirm('Delete this saved memory?')){await deleteItem(selectedId);window.EverydayMemoryDrive?.queueAutoBackup();$('detailDialog').close();render()}};$('editItem').onclick=async()=>{const item=(await allItems()).find(x=>x.id===selectedId);if(!item)return;$('detailDialog').close();$('saveDialog').showModal();$('title').value=item.title;$('content').value=item.content;$('url').value=item.url||'';$('phone').value=item.phone||'';$('category').value=item.category;$('eventDate').value=item.eventDate||'';existingImages=imagesOf(item).slice();pendingImages=[];renderImagePreview();const submit=standardSaveSubmit||$('saveForm').onsubmit;$('saveForm').onsubmit=async e=>{e.preventDefault();let cat=$('category').value;if(cat==='Auto-detect')cat=inferCategory($('content').value,$('url').value);const photos=[...existingImages,...pendingImages];await updateItem({...item,title:$('title').value,content:$('content').value,url:$('url').value,phone:$('phone').value,category:cat,eventDate:$('eventDate').value||parseRelevantDate($('content').value)||null,savedDate:item.savedDate||savedDateOf(item),images:photos,image:photos[0]||null,extracted:extract($('content').value)});window.EverydayMemoryDrive?.queueAutoBackup();$('saveDialog').close();clearForm();$('saveForm').onsubmit=submit;render()}};
$('backupBtn').onclick=()=>exportBackup().catch(err=>{console.error(err);alert('Backup could not be created. Please try again.')});$('restoreBtn').onclick=()=>$('restoreFile').click();$('restoreFile').onchange=e=>restoreBackup(e.target.files?.[0]).catch(err=>{console.error(err);alert('Restore could not be completed. Your existing memories have not been intentionally deleted.')});
(async()=>{db=await openDB();$('filterDate').value=localDateString();renderChips();render();if('serviceWorker' in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('sw.js').catch(()=>{});})();
