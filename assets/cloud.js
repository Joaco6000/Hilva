const SessionStore={
 read(){return typeof NativeSession!=='undefined'?NativeSession.read():localStorage.getItem('ts-auth-session');},
 save(value){if(typeof NativeSession!=='undefined'){if(!NativeSession.save(value))throw Error('No se pudo guardar la sesión de forma segura');}else localStorage.setItem('ts-auth-session',value);},
 clear(){if(typeof NativeSession!=='undefined'){if(!NativeSession.clear())throw Error('No se pudo borrar la sesión guardada');}else localStorage.removeItem('ts-auth-session');}
};
// Solo URL y clave pública. Nunca incluir claves administrativas aquí.
const Cloud={url:'https://example.invalid',key:'',session:null,business:null,loaded:false,restoring:false,generation:0,busy:false,refreshing:null,pendingSale:null,required:localStorage.getItem('ts-cloud-mode')==='1'};

// Legacy queues have no trustworthy account owner; keep them untouched for manual recovery.
const QueueStore={
 legacyKey:'tiendastock-queue-v1',limit:50,
 scope(url,user,business){if(!url||!user||!business)throw Error('Falta identificar la cuenta y el negocio');return 'hilva-queue-v2:'+JSON.stringify([url,user,business]);},
 valid(q){return q&&typeof q.id==='string'&&typeof q.payment==='string'&&Array.isArray(q.items)&&q.items.length>0&&q.items.length<=200&&q.items.every(i=>i&&typeof i.id==='string'&&Number.isSafeInteger(i.qty)&&i.qty>0);},
 read(scope){const list=JSON.parse(localStorage.getItem(scope)||'[]');if(!Array.isArray(list)||!list.every(q=>this.valid(q)))throw Error('La cola guardada requiere revisión. No se modificó.');return list;},
 save(scope,list){if(!Array.isArray(list)||!list.every(q=>this.valid(q)))throw Error('Venta pendiente inválida');try{localStorage.setItem(scope,JSON.stringify(list));}catch(e){throw Error('No se pudo guardar la venta pendiente en este dispositivo');}}
};
Cloud.queue=[];Cloud.queueScope=null;Cloud.queueUnavailable=false;
Cloud.isOffline=function(e){return !!e?.offline||(typeof navigator!=='undefined'&&navigator.onLine===false)||/failed to fetch|load failed|network ?error|networkrequestfailed|offline/i.test(e?.message||'');};
Cloud.loadQueue=function(){const scope=this.session?.user?.id&&this.business?.id?QueueStore.scope(this.url,this.session.user.id,this.business.id):null;if(scope===this.queueScope&&!this.queueUnavailable)return;this.queue=[];this.queueScope=scope;this.queueUnavailable=false;if(scope)try{this.queue=QueueStore.read(scope);if(this.queue.some(q=>q.business!==this.business.id))throw Error('Cola con negocio incorrecto');}catch(e){this.queue=[];this.queueUnavailable=true;notice('No se pudo leer la cola de ventas. No se modificó; revisá el almacenamiento antes de vender.');}};
Cloud.replaceQueue=function(next){if(!this.queueScope||this.queueUnavailable)throw Error('No se puede guardar la cola de esta cuenta');QueueStore.save(this.queueScope,next);this.queue=next;};
Cloud.enqueue=function(entry){if(this.queue.length>=QueueStore.limit)throw Error('Hay 50 ventas pendientes. Reconectá y sincronizá antes de registrar otra. No se guardó esta venta.');this.replaceQueue([...this.queue,entry]);};
Cloud.request=async function(path,body,authenticated=true,method='POST'){
 if(!this.key)throw Error('Configurá un backend autorizado para usar la cuenta. El modo sin conexión está disponible.');
 if(authenticated&&!this.session)throw Error('Iniciá sesión');
 if(authenticated&&Date.now()>this.session.expires_at*1000-60000){
  if(!this.refreshing){const generation=this.generation;this.refreshing=this.request('/auth/v1/token?grant_type=refresh_token',{refresh_token:this.session.refresh_token},false).then(s=>{if(generation!==this.generation)throw Error('La sesión cambió');this.setSession(s);}).finally(()=>this.refreshing=null);}
  await this.refreshing;
 }
 const requestGeneration=this.generation;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{const headers={apikey:this.key,'Content-Type':'application/json'};if(authenticated)headers.Authorization='Bearer '+this.session.access_token;
  const response=await fetch(this.url+path,{method,headers,body:method==='GET'?undefined:JSON.stringify(body),signal:controller.signal});
  const data=await response.json().catch(()=>null);
  if(authenticated&&requestGeneration!==this.generation)throw Error('La sesión cambió. Volvé a intentar.');
  if(!response.ok){
   const message=data?.msg||data?.error_description||data?.message||'Error de conexión ('+response.status+')';
   const invalidCodes=['refresh_token_not_found','refresh_token_already_used','session_not_found','session_expired','bad_jwt'];
   const refreshing=path==='/auth/v1/token?grant_type=refresh_token';
   const invalid=invalidCodes.some(code=>data?.code===code||data?.error_code===code)||(refreshing&&[400,401].includes(response.status)&&/^Invalid Refresh Token:\s*(Refresh Token Not Found|Already Used)\s*$/i.test(message));
   const current=requestGeneration===this.generation&&(!refreshing||body.refresh_token===this.session?.refresh_token);
   if(invalid&&(authenticated||refreshing)&&current){this.clearSession();render();const explanation='Tu sesión ya no es válida. Iniciá sesión nuevamente con un código de correo.';notice(explanation);throw Error(explanation);}
   throw Error(message);
  }return data;
 }catch(e){if(e&&e.name==='AbortError'){const timeout=Error('La conexión demoró demasiado. Actualizá antes de repetir la operación.');timeout.offline=true;throw timeout;}if(e&&e.name==='TypeError')e.offline=true;throw e;}finally{clearTimeout(timer);}
};
Cloud.setSession=function(s){
 if(!s.access_token||!s.refresh_token||!s.user?.id)throw Error('Confirmá tu correo y luego iniciá sesión');
 const session={access_token:s.access_token,refresh_token:s.refresh_token,expires_at:s.expires_at||Math.floor(Date.now()/1000)+s.expires_in,user:s.user};
 SessionStore.save(JSON.stringify({...session,backend:this.url}));localStorage.setItem('ts-start-choice','account');localStorage.setItem('ts-cloud-mode','1');this.required=true;if(this.session?.user?.id!==session.user?.id){this.generation++;this.business=null;this.loaded=false;this.queue=[];this.queueScope=null;this.queueUnavailable=false;}this.session=session;
};
Cloud.clearSession=function(){SessionStore.clear();this.generation++;this.session=null;this.business=null;this.loaded=false;this.pendingSale=null;this.queue=[];this.queueScope=null;this.queueUnavailable=false;cart=[];state=Stock.empty();page='Cuenta';};
Cloud.restore=async function(){
 let saved;try{saved=JSON.parse(SessionStore.read()||'null');}catch(e){SessionStore.clear();return;}
 if(!saved)return;
 if(saved.backend!==this.url||!saved.user?.id||!saved.access_token||!saved.refresh_token||!Number.isFinite(saved.expires_at)){SessionStore.clear();return;}
 this.session=saved;this.pendingSale=null;this.required=true;this.restoring=true;page='Cuenta';render();const generation=this.generation;
 try{const business=await this.rpc('ts_get');if(generation!==this.generation)return;this.accept(business);if(business)page='Venta';}
 catch(e){notice(this.session?'Tu sesión está guardada. No se pudo cargar el negocio; verificá internet y tocá Actualizar.':e.message);}
 finally{this.restoring=false;render();this.flushQueue();}
};
Cloud.rpc=function(name,args={}){return this.request('/rest/v1/rpc/'+name,args);};
Cloud.accept=function(b){if(b&&this.business?.id===b.id&&b.revision<this.business.revision)return;const next=b?Stock.validate(b.state):Stock.empty();if(this.business?.id!==b?.id){cart=[];}this.loaded=true;this.business=b;this.loadQueue();state=next;if(b)locked=false;if(typeof remindMissingName==='function')remindMissingName();};
Cloud.refresh=async function(){if(this.busy)return;const generation=this.generation;const b=await this.rpc('ts_get');if(this.generation!==generation)return;this.accept(b);if(!b)page='Cuenta';render();if(this.queue.length)this.flushQueue();};
Cloud.save=async function(next){
 if(this.busy)throw Error('Hay una operación en curso');
 if(!this.business)throw Error('Primero conectá tu negocio');
 this.busy=true;
 try{this.accept(await this.rpc('ts_save',{expected_revision:this.business.revision,next_state:{version:1,products:next.products,movements:next.movements}}));}finally{this.busy=false;}
};

Cloud.sell=async function(items,payment,sellerId=null,surchargePercent=0){
 if(this.busy)throw Error('Hay una operación en curso');
 if(!this.session)throw Error('Iniciá sesión para registrar la venta');
 if(!this.business)throw Error('Primero conectá tu negocio');
 if(!Array.isArray(items)||!items.length)throw Error('El carrito está vacío');
 if(this.queueUnavailable||!this.queueScope)throw Error('La cola de ventas no está disponible. Actualizá antes de vender.');
 if(this.queue.length>=QueueStore.limit)throw Error('Hay 50 ventas pendientes. Sincronizá antes de registrar otra.');
 // El identificador se genera una sola vez: el servidor lo usa para no duplicar la venta al reintentar.
 const entry={id:crypto.randomUUID(),business:this.business.id,items:items.map(i=>({...i})),payment,sellerId,surchargePercent,createdAt:new Date().toISOString()};
 // Persist the request before network I/O, so a crash or timeout can retry the same ID.
 this.enqueue(entry);
 if(typeof navigator!=='undefined'&&navigator.onLine===false)return {queued:true,id:entry.id};
 const generation=this.generation,scope=this.queueScope;
 this.busy=true;
 try{
  const updated=await this.rpc(items.some(i=>i.unique)||surchargePercent?'ts_sell_amount':'ts_sell',{expected_revision:this.business.revision,items:entry.items,payment,request_id:entry.id,seller_id:sellerId,...(items.some(i=>i.unique)||surchargePercent?{surcharge_percent:surchargePercent}:{})});
  if(this.generation!==generation||this.queueScope!==scope)return {queued:true,id:entry.id};
  this.accept(updated);
  try{this.replaceQueue(this.queue.filter(q=>q.id!==entry.id));}catch(e){notice('Venta confirmada, pero sigue en la cola local. Se conservará el mismo identificador.');}
  return {queued:false,id:entry.id};
 }catch(e){
  if(this.generation!==generation||this.queueScope!==scope||this.isOffline(e))return {queued:true,id:entry.id};
  // Keep ambiguous or rejected requests available for explicit review, never create a new ID on retry.
  const error=(items.some(i=>i.unique)||surchargePercent)&&/Could not find the function|PGRST202/i.test(e.message)?'Falta aplicar supabase/migrations/016_cart_surcharge.sql en Supabase.':e.message||'No se pudo confirmar la venta';
  try{this.replaceQueue(this.queue.map(q=>q.id===entry.id?{...q,error}:q));}catch(storageError){notice(storageError.message);}
  notice('Venta guardada localmente; requiere revisión en Ventas sin subir. No repitas el cobro.');
  return {queued:true,id:entry.id};
 }finally{this.busy=false;}
};
Cloud.flushBusy=false;
Cloud.flushQueue=async function(force=false){
 if(!force&&typeof document!=='undefined'&&document.querySelector('#dialog')?.open)return;
 if(this.flushBusy||this.busy||!this.session||!this.business||!this.queue.length||(typeof navigator!=='undefined'&&navigator.onLine===false))return;
 const generation=this.generation,businessId=this.business.id;
 this.flushBusy=true;let sent=0,failed=0,blocked=false;
 try{
  for(const entry of [...this.queue]){
   if(this.generation!==generation||this.business?.id!==businessId)return;
   if(entry.business!==businessId||(!force&&entry.error))continue;
   this.busy=true;
   try{
    const updated=await this.rpc(entry.items.some(i=>i.unique)||entry.surchargePercent?'ts_sell_amount':'ts_sell',{expected_revision:this.business.revision,items:entry.items,payment:entry.payment,request_id:entry.id,seller_id:entry.sellerId,...(entry.items.some(i=>i.unique)||entry.surchargePercent?{surcharge_percent:entry.surchargePercent||0}:{})});
    if(this.generation!==generation||this.business?.id!==businessId)return;
    this.accept(updated);
    try{this.replaceQueue(this.queue.filter(q=>q.id!==entry.id));sent++;}catch(storageError){notice('Venta confirmada por el servidor, pero no se pudo actualizar la cola. El mismo identificador evita duplicarla.');break;}
   }catch(e){
    if(this.generation!==generation||this.business?.id!==businessId)return;
    if(this.isOffline(e)){blocked=true;break;}
    const error=(entry.items.some(i=>i.unique)||entry.surchargePercent)&&/Could not find the function|PGRST202/i.test(e.message)?'Falta aplicar supabase/migrations/016_cart_surcharge.sql en Supabase.':e.message||'No se pudo subir';
    try{this.replaceQueue(this.queue.map(q=>q.id===entry.id?{...q,error}:q));}catch(storageError){notice(storageError.message);break;}
    failed++;
   }finally{this.busy=false;}
  }
 }finally{this.flushBusy=false;}
 if(sent){render();notice(sent===1?'Se subió 1 venta pendiente. El inventario se actualizó.':'Se subieron '+sent+' ventas pendientes. El inventario se actualizó.');}
 if(failed)notice(failed===1?'Una venta sin subir fue rechazada: '+this.queue.find(q=>q.error)?.error:'Algunas ventas sin subir fueron rechazadas. Revisalas desde el aviso de ventas pendientes.');
 else if(blocked&&!sent)notice('Sigue sin conexión: '+this.queue.length+' venta(s) esperando para subir.');
};
Cloud.showQueue=function(){
 const errorCount=this.queue.filter(q=>q.error).length;
 const rows=this.queue.map(q=>'<article class="queued-sale"><p><b>'+money(q.items.reduce((n,i)=>{const p=state.products.find(x=>x.id===i.id);return n+(p?cartPrice(p,i)*i.qty:0);},0))+'</b> · '+esc(q.payment)+'</p><p class="muted">'+esc(new Date(q.createdAt).toLocaleString('es-AR'))+' · '+q.items.reduce((n,i)=>n+i.qty,0)+((q.items.reduce((n,i)=>n+i.qty,0)===1)?' prenda</p>':' prendas</p>')+(q.error?'<p class="zero">No se pudo subir: '+esc(q.error)+'</p>':'<p class="muted">Esperando conexión para subir.</p>')+'<button type="button" class="secondary" data-discard="'+esc(q.id)+'">Descartar</button></article>').join('');
 modal('Ventas sin subir','<p class="muted">Se guardaron en este dispositivo y se envían solas al volver la conexión. Usan el mismo identificador, así que no se duplican.</p>'+(rows||'<p>No hay ventas esperando.</p>'),async()=>{await Cloud.flushQueue(true);});
 $('#cancel').hidden=true;$('#dialog form button:not([type=button])').textContent='Reintentar ahora';
 $('#dialog').querySelectorAll('[data-discard]').forEach(b=>bindClick(b, ()=>{
  if(!confirm('¿Retirar esta venta de la cola? Antes verificá el historial: podría haberse registrado si falló la respuesta del servidor.'))return;
  if(Cloud.busy||Cloud.flushBusy)return;try{Cloud.replaceQueue(Cloud.queue.filter(q=>q.id!==b.dataset.discard));}catch(e){notice(e.message);return;}$('#dialog').close();render();notice('Venta retirada de la cola. Si hubo un fallo de red, comprobá el historial antes de repetirla.');
 }));
 if(errorCount)notice(errorCount+' venta(s) sin subir necesitan revisión.');
};
Cloud.persistPending=function(){if(this.session)SessionStore.save(JSON.stringify({...this.session,backend:this.url}));};
function cloudBar(){
 let bar=$('#cloudBar');if(!bar){bar=document.createElement('div');bar.id='cloudBar';bar.className='card row';document.querySelector('main').prepend(bar);}
 bar.innerHTML='<span class="muted">'+(Cloud.business?esc(Cloud.business.name)+' · '+esc({owner:'Dueño',manager:'Encargado',seller:'Empleado'}[Cloud.business.role]):Cloud.session?'Cuenta conectada · sin negocio':'Modo local · sin sincronización')+'</span><button class="secondary" id="accountButton">Cuenta</button>';
 bindClick($('#accountButton'), ()=>{page='Cuenta';render();});
 if(Cloud.queue.length){const pending=document.createElement('button');pending.id='queuedButton';pending.type='button';pending.className='secondary queued-button';pending.textContent=Cloud.queue.length===1?'1 venta sin subir':Cloud.queue.length+' ventas sin subir';bindClick(pending, ()=>Cloud.showQueue());bar.append(pending);}
 if(Cloud.business&&localStorage.getItem(QueueStore.legacyKey)){const legacy=document.createElement('small');legacy.textContent='Hay una cola anterior sin dueño verificable. No se enviará automáticamente. Consultá la guía de recuperación.';bar.append(legacy);}
 if(Cloud.business){const status=document.createElement('small');status.id='liveStatus';status.setAttribute('role','status');status.textContent='Actualización automática cada 5 s · requiere conexión';bar.append(status);}
 const info=$('.local-info');if(info)info.textContent=Cloud.business?'Negocio compartido · requiere internet':'Los datos locales se conservan en este dispositivo';
 const footer=document.querySelector('footer');footer.textContent=Cloud.business?'Las operaciones se confirman en el servidor. Ante un error de red, actualizá para comprobar el resultado.':'Hacé respaldos periódicos. Borrar los datos de la aplicación elimina el inventario local.';
}
function accountScreen(){
 const c=$('#content');
 if(!Cloud.session){c.innerHTML='<h2>Bienvenido a Hilva</h2><div class="card"><p>Conectate al negocio desde distintos dispositivos. Tu inventario local no se sube automáticamente.</p><button class="wide" id="signup">Crear cuenta</button><button class="secondary wide" id="login">Ya tengo cuenta · Iniciar sesión</button><button class="secondary wide" id="confirmEmail">Confirmar correo con código</button><button class="secondary wide" id="resendEmail">Reenviar confirmación</button><p class="muted">Tu cuenta permanecerá iniciada en este dispositivo hasta que cierres sesión o el acceso sea revocado.</p></div><div class="card offline-option"><h3>¿Preferís probar sin cuenta?</h3><p class="muted">Los datos se guardan solo en este dispositivo, sin respaldo en la nube ni conexión con otros empleados. Podés perderlos si desinstalás la app, borrás sus datos o perdés el dispositivo.</p><button class="secondary wide" id="offlineMode">Usar modo sin conexión</button></div>';
  bindClick($('#login'), ()=>loginWithCode(false));bindClick($('#signup'), ()=>loginWithCode(true));bindClick($('#confirmEmail'), confirmEmail);bindClick($('#resendEmail'), resendEmail);bindClick($('#offlineMode'), ()=>modal('Usar sin conexión','<p>Tu inventario y las ventas se guardarán únicamente en este dispositivo. No se subirán a Supabase ni se compartirán con tu negocio.</p><p>Hacé copias desde Respaldo para evitar perderlos. Podés crear una cuenta más adelante.</p>',()=>{localStorage.setItem('ts-start-choice','local');localStorage.removeItem('ts-cloud-mode');Cloud.required=false;page='Venta';notice('Modo sin conexión: datos guardados solo en este dispositivo.');}));return;
 }
 c.innerHTML='<h2>Cuenta y negocio</h2><p>'+esc(Cloud.session.user?.email||'')+'</p><div class="row"><button id="refreshCloud">Actualizar desde el servidor</button><button class="secondary" id="logoutCloud">Cerrar sesión</button></div><div id="businessPanel" class="card" style="margin-top:20px"></div>';
 bindClick($('#refreshCloud'), async()=>{try{await Cloud.refresh();notice('Datos actualizados.');}catch(e){notice(e.message);}});
 bindClick($('#logoutCloud'), ()=>{if(Cloud.busy||Cloud.flushBusy)return;if(Cloud.queue.length)notice('Tenés '+Cloud.queue.length+' venta(s) sin subir: se enviarán cuando vuelvas a entrar con esta misma cuenta y negocio.');modal('Cerrar sesión','<p>¿Querés cerrar tu sesión en este dispositivo?</p><p class="muted">Para volver a entrar necesitarás un código enviado a tu correo. Los datos del negocio se conservan.</p>',async()=>{const token=Cloud.session.access_token;try{Cloud.clearSession();Cloud.required=false;localStorage.removeItem('ts-cloud-mode');cart=[];try{state=Stock.validate(JSON.parse(localStorage.getItem(key)||JSON.stringify(Stock.empty())));locked=false;}catch(e){state=Stock.empty();locked=true;}page='Cuenta';render();}catch(e){notice(e.message);return;}try{await fetch(Cloud.url+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:Cloud.key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});}catch(e){notice('Sesión cerrada en este dispositivo. No se pudo avisar al servidor por falta de conexión.');}});$('#dialog form button:not([type=button])').textContent='Cerrar sesión';});
 const panel=$('#businessPanel');if(!Cloud.loaded){panel.innerHTML='<h3>'+ (Cloud.restoring?'Recuperando tu sesión…':'Sesión guardada')+'</h3><p class="muted">Se necesita internet para cargar el negocio. Podés reintentar con Actualizar desde el servidor.</p>';return;}
 if(!Cloud.business){panel.innerHTML='<h3>Empezar</h3><p>Un correo pertenece a un negocio en esta primera versión.</p><button id="createBusiness">Crear mi negocio</button> <button class="secondary" id="joinBusiness">Unirme con código</button>';
  bindClick($('#createBusiness'), ()=>modal('Crear negocio',field('name','Nombre del negocio'),async f=>{Cloud.accept(await Cloud.rpc('ts_create',{business_name:f.get('name')}));page='Cuenta';}));
  bindClick($('#joinBusiness'), ()=>modal('Unirme a un negocio',field('token','Código de invitación'),async f=>{Cloud.accept(await Cloud.rpc('ts_join',{invite_token:f.get('token').trim()}));page='Venta';}));return;
 }
 panel.innerHTML='<p><b>'+esc(Cloud.business.memberName||'Todavía no agregaste tu nombre')+'</b></p><button class="secondary" id="editMyName">Mi nombre</button><h3>'+esc(Cloud.business.name)+'</h3><p class="muted">'+esc(roleNames[Cloud.business.role])+'</p><details class="account-help"><summary>Sobre el negocio compartido</summary><p>Las ventas se anulan desde Historial y conservan su registro. Deshacer y restaurar respaldos no están disponibles en este modo.</p></details>';
 bindClick($('#editMyName'), ()=>modal('Mi nombre','<label>Nombre<input name="name" maxlength="60" autocomplete="name" required value="'+esc(Cloud.business.memberName||'')+'"></label><p class="muted">Tu nombre aparece en el equipo y en las nuevas operaciones. El correo sigue siendo tu acceso.</p>',async f=>{Cloud.accept(await Cloud.rpc('ts_set_my_name',{new_name:f.get('name').trim()}));notice('Nombre guardado.');}));
 if(Cloud.business.role==='owner'){
  panel.insertAdjacentHTML('beforeend','<div class="team-toolbar"><button id="inviteMember">+ Invitar al equipo</button></div><div id="teamList"></div>');
  if(!state.products.length&&!state.movements.length)panel.insertAdjacentHTML('beforeend','<p><button class="secondary" id="importLocal">Copiar inventario local a este negocio vacío</button></p>');
  bindClick($('#inviteMember'), ()=>modal('Invitar al equipo',field('email','Correo de la persona','email')+'<label>Rol<select name="role"><option value="seller">Empleado</option><option value="manager">Encargado</option><option value="owner">Dueño (control completo)</option></select></label>',async f=>{const token=await Cloud.rpc('ts_invite',{invite_email:f.get('email').trim(),invite_role:f.get('role')});notice('Código de invitación (vence en 48 horas): '+token);}));
  showTeam();showStorageUsage(panel);
  if($('#importLocal'))bindClick($('#importLocal'), ()=>modal('Copiar datos locales','<p>Se copiarán productos e historial de este dispositivo al negocio vacío. El original local se conserva. Incluye costos y fotos.</p>',async()=>{const local=Stock.validate(JSON.parse(localStorage.getItem(key)||JSON.stringify(Stock.empty())));await Cloud.save(local);}));
 }
}
// Lectura pequeña cada 5 s; el estado completo solo se descarga si cambió.
Cloud.liveBusy=false;
Cloud.liveStatus=function(message){const node=typeof document!=='undefined'?document.getElementById('liveStatus'):null;if(node)node.textContent=message;};
Cloud.pollLive=async function(){
 if(this.liveBusy||this.busy||!this.business||!this.session||document.hidden)return;
 this.liveBusy=true;const generation=this.generation,businessId=this.business.id;
 try{
  const version=await this.rpc('ts_watch');
  if(this.generation!==generation||this.business?.id!==businessId)return;
  if(!version){this.accept(null);page='Cuenta';render();notice('Ya no tenés acceso al negocio.');return;}
  const changed=version.revision!==this.business.revision||version.role!==this.business.role;
  if(!changed){this.liveStatus('Conectado · comprobación automática cada 5 s');return;}
  // No sobrescribir un formulario o una compra que todavía está en preparación.
  if(this.busy||$('#dialog').open||cart.length){this.liveStatus('Hay novedades · se mostrarán al terminar la operación actual');return;}
  const previousSales=new Set(state.movements.filter(m=>m.type==='Venta').map(m=>m.id));
  const updated=await this.rpc('ts_get');
  if(this.generation!==generation||this.business?.id!==businessId)return;
  if(this.busy||$('#dialog').open||cart.length){this.liveStatus('Hay novedades · se mostrarán al terminar la operación actual');return;}
  const before=this.business.revision,previousRole=this.business.role;this.accept(updated);
  if(!updated){page='Cuenta';render();return;}
  if(this.business.revision===before&&this.business.role===previousRole)return;
  render();this.liveStatus('Actualizado · comprobación automática cada 5 s');
  if(this.business.role==='owner'){const count=state.movements.filter(m=>m.type==='Venta'&&!previousSales.has(m.id)).length;if(count)notice(count===1?'Nueva venta del equipo. Podés verla en Historial.':count+' ventas nuevas del equipo. Podés verlas en Historial.');}
 }catch(e){if(this.generation===generation)this.liveStatus('Sin actualizar · revisá tu conexión. Se reintentará automáticamente.');}
 finally{this.liveBusy=false;}
};
setInterval(()=>Cloud.pollLive(),5000);
setInterval(()=>Cloud.flushQueue(),15000);
if(typeof window!=='undefined')window.addEventListener('online',()=>Cloud.flushQueue());
if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(!document.hidden)Cloud.pollLive();});


async function verifySignup(email,token){
 const session=await Cloud.request('/auth/v1/verify',{email:email.trim(),token:token.trim(),type:'signup'},false);
 Cloud.setSession(session);cart=[];state=Stock.empty();page='Cuenta';
 try{Cloud.accept(await Cloud.rpc('ts_get'));notice('Correo confirmado. Ya podés crear tu negocio o unirte a uno.');}catch(e){notice('Correo confirmado. No se pudo cargar el negocio: '+e.message);}
}
function confirmEmail(){modal('Confirmar correo',field('email','Correo electrónico','email')+'<label>Código recibido por correo<input name="token" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" minlength="6" maxlength="10" required></label><p class="muted">Usá el código del correo más reciente. No pegues un enlace ni compartas el código con otras personas.</p>',async f=>verifySignup(f.get('email'),f.get('token')));}
function resendEmail(){modal('Reenviar confirmación',field('email','Correo electrónico','email')+'<p class="muted">Se solicitará un nuevo correo para esa cuenta pendiente. Revisá también Spam. Si ya confirmaste tu cuenta, iniciá sesión.</p>',async f=>{await Cloud.request('/auth/v1/resend',{type:'signup',email:f.get('email').trim()},false);notice('Solicitud enviada. Si la cuenta está pendiente, recibirás una nueva confirmación.');});}

async function requestAccessCode(email,createUser=false){
 await Cloud.request('/auth/v1/otp',{email:email.trim(),create_user:createUser},false);
}
async function verifyAccessCode(email,token){
 const session=await Cloud.request('/auth/v1/verify',{email:email.trim(),token:token.trim(),type:'email'},false);
 Cloud.setSession(session);cart=[];state=Stock.empty();page='Cuenta';
 try{Cloud.accept(await Cloud.rpc('ts_get'));if(Cloud.business)page='Venta';}catch(e){notice('Sesión iniciada. No se pudo cargar el negocio; usá Actualizar desde el servidor.');}
}
function loginWithCode(signup){
 let sent=false,email='',nextSend=0;
 modal(signup?'Crear cuenta':'Iniciar sesión',field('email','Correo electrónico','email')+'<p class="muted">Te enviaremos un código para confirmar que el correo es tuyo. No necesitás ingresar una contraseña.</p><div id="accessCodeFields" hidden><label>Código del correo<input name="accessCode" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10"></label><p class="muted">Revisá también Spam y usá el último código recibido.</p><button type="button" class="secondary" id="resendAccess">Reenviar código</button></div>',async f=>{
  if(!sent){email=f.get('email').trim().toLowerCase();await requestAccessCode(email,signup);sent=true;nextSend=Date.now()+60000;$('#dialog [name=email]').readOnly=true;$('#dialog h2').textContent=signup?'Confirmar correo':'Ingresá el código';$('#dialog form button:not([type=button])').textContent=signup?'Confirmar correo':'Iniciar sesión';$('#accessCodeFields').hidden=false;$('#dialog [name=accessCode]').required=true;$('#dialog [name=accessCode]').focus();notice('Código solicitado. Revisá tu correo.');return false;}
  await verifyAccessCode(email,f.get('accessCode'));showAccessSuccess(signup);
 });
 $('#dialog form button:not([type=button])').textContent=signup?'Crear cuenta':'Iniciar sesión';
 bindClick($('#resendAccess'), async()=>{const b=$('#resendAccess');if(Date.now()<nextSend){$('#error').textContent='Esperá un minuto antes de pedir otro código.';return;}b.disabled=true;try{await requestAccessCode(email,signup);nextSend=Date.now()+60000;$('#error').textContent='Nuevo código solicitado. Revisá tu correo.';}catch(e){$('#error').textContent=e.message;}finally{b.disabled=false;}});
}

function showAccessSuccess(signup){
 const previous=document.getElementById('accessToast');if(previous)previous.remove();
 const toast=document.createElement('div');toast.id='accessToast';toast.className='access-toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');toast.textContent=signup?'Cuenta creada':'Sesión iniciada';document.body.append(toast);setTimeout(()=>toast.remove(),4500);
}

async function showStorageUsage(panel){
 const line=document.createElement('p');line.className='muted';panel.append(line);const generation=Cloud.generation,business=Cloud.business.id;
 try{const usage=await Cloud.rpc('ts_storage_usage');if(generation!==Cloud.generation||Cloud.business?.id!==business||!line.isConnected)return;line.textContent='Espacio del negocio: '+(usage.dataBytes/1000000).toFixed(2)+' / '+(usage.dataLimit/1000000)+' MB · Registro de seguridad: '+(usage.auditBytes/1000000).toFixed(2)+' / '+(usage.auditLimit/1000000)+' MB.';if(usage.dataBytes>usage.dataLimit*.9||usage.auditBytes>usage.auditLimit*.9)line.textContent+=' Estás cerca del límite. Contactá al administrador antes de continuar.';}catch(e){line.textContent='No se pudo consultar el espacio disponible.';}
}
