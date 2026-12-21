/* Google Drive backup for Everyday Memory. Uses Google Identity Services and drive.file scope. */
(function(){
 const CLIENT_KEY='everydayMemoryGoogleClientId',FOLDER_NAME='Everyday Memory Backups',FILE_NAME='everyday-memory-backup.json',SCOPE='https://www.googleapis.com/auth/drive.file';
 let token=null,expiresAt=0,loadPromise=null,busy=false,queued=false,timer=null;
 const $=id=>document.getElementById(id);
 function status(msg,error=false){const el=$('driveStatus');if(el){el.textContent=msg;el.dataset.state=error?'error':'ok'}}
 function clientId(){return localStorage.getItem(CLIENT_KEY)||''}
 function setButton(connected){const b=$('driveConnect');if(b)b.textContent=connected?'Reconnect Google Drive':'Connect Google Drive'}
 async function loadGIS(){
  if(window.google?.accounts?.oauth2)return;
  if(loadPromise)return loadPromise;
  loadPromise=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.defer=true;s.onload=()=>window.google?.accounts?.oauth2?resolve():reject(Error('Google sign-in did not load.'));s.onerror=()=>reject(Error('Could not load Google sign-in. Check your internet connection.'));document.head.appendChild(s)});
  return loadPromise;
 }
 async function accessToken(interactive){
  if(token&&Date.now()<expiresAt-60000)return token;
  if(!interactive)throw Error('Google connection expired. Tap Reconnect Google Drive to continue backups.');
  let id=clientId();
  if(!id){id=prompt('Paste your Google OAuth Client ID (ends with .apps.googleusercontent.com).');if(!id)return null;id=id.trim();if(!/\.apps\.googleusercontent\.com$/.test(id))throw Error('That does not look like a Google OAuth Client ID.');localStorage.setItem(CLIENT_KEY,id)}
  await loadGIS();
  return new Promise((resolve,reject)=>{const c=google.accounts.oauth2.initTokenClient({client_id:id,scope:SCOPE,callback:r=>{if(r.error){reject(Error(r.error_description||r.error));return}token=r.access_token;expiresAt=Date.now()+(Number(r.expires_in)||3600)*1000;setButton(true);resolve(token)},error_callback:e=>reject(Error(e?.message||'Google sign-in was cancelled.'))});c.requestAccessToken({prompt:''})});
 }
 async function api(path,opts={},interactive=false){
  const t=await accessToken(interactive);if(!t)throw Error('Google sign-in was not completed.');
  const r=await fetch('https://www.googleapis.com/drive/v3/'+path,{...opts,headers:{Authorization:'Bearer '+t,...(opts.headers||{})}});
  if(!r.ok){const body=await r.text();if(r.status===401){token=null;expiresAt=0}throw Error('Google Drive error ('+r.status+'): '+body.slice(0,180))}
  return r.status===204?null:r.json();
 }
 async function folder(interactive){
  const q=encodeURIComponent("name='"+FOLDER_NAME+"' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const r=await api('files?q='+q+'&spaces=drive&fields=files(id)',{},interactive);
  if(r.files?.length)return r.files[0].id;
  return (await api('files?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:FOLDER_NAME,mimeType:'application/vnd.google-apps.folder'})},interactive)).id;
 }
 async function backupFile(folderId,interactive){
  const q=encodeURIComponent("name='"+FILE_NAME+"' and '"+folderId+"' in parents and trashed=false");
  const r=await api('files?q='+q+'&spaces=drive&fields=files(id,modifiedTime)',{},interactive);
  return r.files?.[0]?.id||null;
 }
 async function upload(payload,interactive){
  const folderId=await folder(interactive),fileId=await backupFile(folderId,interactive),boundary='em_'+Date.now();
  const metadata={name:FILE_NAME,mimeType:'application/json'};if(!fileId)metadata.parents=[folderId];
  const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify(payload)+'\r\n--'+boundary+'--';
  const t=await accessToken(interactive),url='https://www.googleapis.com/upload/drive/v3/files'+(fileId?'/'+fileId:'')+'?uploadType=multipart&fields=id,name,modifiedTime';
  const r=await fetch(url,{method:fileId?'PATCH':'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'multipart/related; boundary='+boundary},body});
  if(!r.ok)throw Error('Backup upload failed ('+r.status+'): '+(await r.text()).slice(0,180));
  return r.json();
 }
 async function backupNow(interactive=true){
  if(busy){queued=true;return}busy=true;
  try{if(!window.createEverydayMemoryBackup)throw Error('Backup data is not ready.');const payload=await window.createEverydayMemoryBackup();const result=await upload(payload,interactive);status('Last cloud backup: '+new Date(result.modifiedTime||Date.now()).toLocaleString());}
  catch(e){status(e.message||'Google Drive backup failed.',true);throw e}
  finally{busy=false;if(queued){queued=false;backupNow(false).catch(()=>{})}}
 }
 function queueAutoBackup(){if(!clientId())return;if(timer)clearTimeout(timer);timer=setTimeout(()=>backupNow(false).catch(()=>{}),1800)}
 async function connect(){
  try{const t=await accessToken(true);if(!t)return;status('Google Drive connected. Tap Back up now to upload this device’s memories.');setButton(true)}
  catch(e){status(e.message||'Could not connect Google Drive.',true)}
 }
 async function restore(){
  try{const folderId=await folder(true),id=await backupFile(folderId,true);if(!id){status('No Everyday Memory backup found in your Drive folder.',true);return}
   const payload=await api('files/'+id+'?alt=media',{},true);
   if(!payload||!Array.isArray(payload.memories))throw Error('The Drive file is not a valid Everyday Memory backup.');
   if(!confirm('Restore '+payload.memories.length+' memories from Google Drive? Existing memories will be kept. Restoring more than once may create duplicates.'))return;
   await window.restoreEverydayMemoryBackup(new File([JSON.stringify(payload)],FILE_NAME,{type:'application/json'}));
   status('Google Drive restore completed. Existing memories were kept.');
  }catch(e){status(e.message||'Could not restore from Google Drive.',true)}
 }
 document.addEventListener('DOMContentLoaded',()=>{
  $('driveConnect')?.addEventListener('click',connect);
  $('driveBackupNow')?.addEventListener('click',()=>backupNow(true).catch(()=>{}));
  $('driveRestore')?.addEventListener('click',restore);
  if(clientId())status('Google Client ID saved on this device. Connect or reconnect to enable backups.');
 });
 window.EverydayMemoryDrive={queueAutoBackup,backupNow};
})();