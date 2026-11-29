'use strict';
const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const APP_VERSION='0.2.1 · compilación 3';
const money=c=>(c/100).toLocaleString('es-AR',{style:'currency',currency:'ARS'}),key='tiendastock-v1',SALES_MODE_KEY='tiendastock-sales-mode';
function salesMode(){try{return localStorage.getItem(SALES_MODE_KEY)==='model'?'model':'variant';}catch(e){return 'variant';}}
let state=Stock.empty(),page='Venta',query='',locked=false;
try{const raw=localStorage.getItem(key);if(raw)state=Stock.validate(JSON.parse(raw));}catch(e){locked=true;notice('No se pudo leer el inventario. No se sobrescribirán los datos. Revisá un respaldo.');}
function reveal(element){
 if(!element?.animate||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)return;
 element.getAnimations().forEach(animation=>animation.cancel());
 element.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'ease-out'});
}
function notice(t){
 clearTimeout(notice.timer);const banner=$('#notice');banner.hidden=false;banner.textContent=t;
 if(banner.animate&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){
  banner.getAnimations().forEach(animation=>animation.cancel());
  banner.animate([{opacity:0,transform:'translateY(-6px)',offset:0},{opacity:1,transform:'translateY(0)',offset:.05},{opacity:1,transform:'translateY(0)',offset:.95},{opacity:0,transform:'translateY(-4px)',offset:1}],{duration:5000});
 }
 notice.timer=setTimeout(()=>{banner.hidden=true;banner.textContent='';},5000);
}
function remindMissingName(){
 const user=Cloud.session?.user?.id,business=Cloud.business;
 if(!user||!business||String(business.memberName||'').trim())return;
 const key=user+':'+business.id;
 if(!remindMissingName.seen)remindMissingName.seen=new Set();
 if(remindMissingName.seen.has(key))return;
 remindMissingName.seen.add(key);const generation=Cloud.generation;
 setTimeout(()=>{
  if(Cloud.generation!==generation||Cloud.session?.user?.id!==user||Cloud.business?.id!==business.id||String(Cloud.business.memberName||'').trim())return;
  notice('Agregá tu nombre en Cuenta → Mi nombre para identificar tus ventas y aparecer en el equipo.');
 },4800);
}
async function commit(fn){if(Cloud.required&&!Cloud.session)throw Error('Iniciá sesión para trabajar con tu negocio');if(Cloud.session&&!Cloud.business)throw Error('Primero conectá tu negocio');if(Cloud.business){await Cloud.save(Stock.change(state,fn));return;}if(locked)throw Error('Almacenamiento bloqueado por un error de lectura');const copy=Stock.change(state,fn);if(new TextEncoder().encode(JSON.stringify({version:copy.version,products:copy.products,movements:copy.movements})).length>4000000)throw Error('El negocio supera el límite de 4 MB de datos');localStorage.setItem(key,JSON.stringify(copy));state=copy;}
function undoLast(){if(Cloud.session){notice('Deshacer no está disponible en el negocio compartido.');return;}
 if(locked||!state.undo)return;
 modal('Deshacer último cambio','<p>Se restaurarán el inventario y los movimientos al estado anterior a la última operación guardada. Solo se puede deshacer un paso.</p>',()=>{
  if(locked)throw Error('Los datos cambiaron. Recargá la app.');
  const previous=Stock.undo(state);localStorage.setItem(key,JSON.stringify(previous));state=previous;notice('Último cambio deshecho.');
 });
 $('#dialog form button:not([type=button])').textContent='Deshacer';
}
function label(p){return salesMode()==='model'?p.name:`${p.name} · ${p.size} · ${p.color}`;}
function variantText(p){return p.size===p.color?`${p.name} · ${p.size}`:`${p.name} · ${p.size} · ${p.color}`;}
function searchText(p){return `${p.name} ${p.size} ${p.color}`.toLowerCase();}
function cartLabel(p){return state.products.filter(x=>!x.archived&&x.name.trim().toLowerCase()===p.name.trim().toLowerCase()).length>1?variantText(p):label(p);}
function options(){return state.products.map(p=>`<option value="${esc(p.id)}">${esc(variantText(p))} (${p.stock})</option>`).join('');}
function field(name,title,type='text',value=''){const zero=type==='number'&&Number(value)===0;return `<label>${title}<input name="${name}" type="${type}" value="${esc(zero?'':value)}" ${type==='number'?'min="0" step="1" placeholder="0"':''} ${zero?'':'required'}></label>`;}
function modal(title,body,submit){const d=$('#dialog');if(d.open)d.close();d.innerHTML=`<form><h2>${title}</h2>${body}<div class="row modal-actions"><button type="button" class="secondary" id="cancel">Cancelar</button><button>Guardar</button></div><p id="error" role="alert" class="zero"></p></form>`;const form=d.querySelector('form'),error=d.querySelector('#error'),submitButton=form.querySelector('button:not([type=button])');let busy=false;const current=()=>d.open&&d.querySelector('form')===form;const release=()=>{busy=false;if(submitButton.isConnected)submitButton.disabled=false;};bindClick(d.querySelector('#cancel'), ()=>d.close());form.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;submitButton.disabled=true;const watchdog=setTimeout(()=>{if(busy&&current()){error.textContent='La operación tardó demasiado. Comprobá la conexión; si era una venta, actualizá antes de repetirla para no duplicarla.';}},25000);try{if(await submit(new FormData(form))!==false){if(current())d.close();render();}}catch(err){if(current())error.textContent=err.message;else notice(err.message);}finally{clearTimeout(watchdog);release();}};d.showModal();}
function createModelOnly(){
 modal('Nuevo modelo','<p class="muted">Con la forma de ventas «solo modelo» se guarda un registro por modelo. No se piden talle ni color.</p>'+field('name','Nombre del modelo')+'<label>Precio por unidad ($)<input name="price" type="number" min="0" step="0.01" placeholder="0" required></label>'+pricingFields({cost:null,wholesalePrice:null})+field('qty','Unidades iniciales','number',1),f=>commit(s=>{
  const name=f.get('name').trim(),price=Math.round(Number(f.get('price'))*100),qty=Number(f.get('qty'));
  if(!name)throw Error('Ingresá el nombre del modelo');
  if(!Number.isSafeInteger(price)||price<0)throw Error('Revisá el precio');
  if(!Number.isSafeInteger(qty)||qty<0)throw Error('Revisá las unidades');
  if(s.products.some(p=>p.name.trim().toLowerCase()===name.toLowerCase()))throw Error('Ese modelo ya existe. Sumá unidades con «+» en Inventario.');
  const p=Stock.product(s,{name,size:'Único',color:'Único',price,cost:optionalMoney(f.get('cost')),wholesalePrice:optionalMoney(f.get('wholesalePrice'))});
  if(qty)Stock.move(s,'Ingreso',[{id:p.id,delta:qty}],0,'','Carga inicial de modelo');
 }));
}
function createQuickModel(){
 modal('Modelo único','<p class="muted">Cargá solo el nombre y el precio. El color y el talle se completan al vender.</p><label>Nombre<input name="name" maxlength="150" required></label><label>Precio ($)<input name="price" type="number" min="0" step="0.01" required placeholder="0"></label>',f=>commit(s=>{
  const name=f.get('name').trim(),price=Math.round(Number(f.get('price'))*100);
  if(!name||name.length>150||!Number.isSafeInteger(price)||price<0)throw Error('Revisá nombre y precio.');
  if(s.products.some(p=>p.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('Ya existe un modelo con ese nombre.');
  Stock.product(s,{name,size:'Sin especificar',color:'Sin especificar',price});
 }));
}
function create(existing){
 if(!existing&&salesMode()==='model')return createModelOnly();
 const p=existing||{name:'',color:'',price:0},colors=[];
 modal(existing?'Añadir colores y talles':'Nuevo modelo',
 '<p class="muted">Agregá los colores y cargá los talles de cada uno. Las cantidades se conservan al cambiar de color.</p>'+field('name','Nombre del modelo','text',p.name)+
 '<label>Precio por unidad ($)<input name="price" type="number" min="0" step="0.01" value="'+(p.price===0?'':p.price/100)+'" placeholder="0"></label>'+pricingFields(p)+
 '<h3>Colores disponibles</h3><label>Nuevo color<input name="color" maxlength="60" placeholder="Ej. Negro · presioná Enter" enterkeyhint="done" autocomplete="off"></label><button type="button" class="secondary" id="addColor">+ Añadir color</button><p id="colorStatus" class="muted" role="status">Todavía no agregaste colores.</p>'+ 
 '<h3>Talles y cantidades</h3><label>Color de estos talles<select id="sizeColor" aria-label="Color de estos talles"><option value="">Agregá un color primero</option></select></label><div id="colorActions" class="color-actions" hidden><button type="button" class="secondary" id="removeColor" disabled>Quitar color</button><button type="button" class="secondary" id="addSize" disabled>+ Añadir talle</button></div><div id="sizes"></div><p class="muted">Las unidades corresponden solo al color seleccionado. Podés usar S, M, L, 38, 40 o Único.</p>',
 f=>{if($('#dialog [name=color]').value.trim())throw Error('Presioná Enter o Añadir color para incluir el color que escribiste.');if(!colors.length)throw Error('Agregá al menos un color');return commit(s=>{for(const entry of colors){const rows=Array.from(entry.panel.children).map(row=>({size:row.querySelector('[name=size]').value,qty:Number(row.querySelector('[name=qty]').value)}));try{Stock.model(s,{name:f.get('name'),color:entry.name,price:Math.round(Number(f.get('price'))*100),cost:optionalMoney(f.get('cost')),wholesalePrice:optionalMoney(f.get('wholesalePrice'))},rows);}catch(e){throw Error(entry.name+': '+e.message);}}});});
 const select=$('#sizeColor');
 const selectColor=()=>{colors.forEach((entry,i)=>{entry.panel.hidden=String(i)!==select.value;entry.panel.querySelectorAll('input').forEach(input=>input.disabled=entry.panel.hidden);});$('#addSize').disabled=!colors.length;$('#removeColor').disabled=!colors.length;$('#colorActions').hidden=!colors.length;};
 const addSize=entry=>{const row=document.createElement('div');row.className='size-entry';row.innerHTML='<label>Talle<input name="size" maxlength="30" placeholder="Ej. M"></label><label>Unidades<input name="qty" type="number" min="0" max="1000000" step="1" placeholder="0"></label><button type="button" class="remove secondary" aria-label="Quitar talle">×</button>';bindClick(row.querySelector('button'), ()=>row.remove());entry.panel.append(row);};
 const addColor=()=>{const input=$('#dialog [name=color]'),name=input.value.trim();if(!name){$('#error').textContent='Escribí un color';return;}if(name.length>60){$('#error').textContent='El color admite hasta 60 caracteres';return;}let index=colors.findIndex(c=>c.name.toLocaleLowerCase()===name.toLocaleLowerCase());if(index<0){const panel=document.createElement('div');panel.dataset.color=name;$('#sizes').append(panel);colors.push({name,panel});index=colors.length-1;addSize(colors[index]);}select.innerHTML=colors.map((c,i)=>'<option value="'+i+'">'+esc(c.name)+'</option>').join('');select.value=String(index);selectColor();input.value='';$('#error').textContent='';$('#colorStatus').textContent='Colores: '+colors.map(c=>c.name).join(', ');};
 bindClick($('#removeColor'), ()=>{const index=Number(select.value),entry=colors[index];if(!entry)return;if(Array.from(entry.panel.querySelectorAll('input')).some(input=>input.value.trim())&&!confirm('¿Quitar '+entry.name+' y sus talles de esta carga?'))return;entry.panel.remove();colors.splice(index,1);select.innerHTML=colors.length?colors.map((c,i)=>'<option value="'+i+'">'+esc(c.name)+'</option>').join(''):'<option value="">Agregá un color primero</option>';selectColor();$('#colorStatus').textContent=colors.length?'Colores: '+colors.map(c=>c.name).join(', '):'Todavía no agregaste colores.';});
 select.onchange=selectColor;bindClick($('#addSize'), ()=>addSize(colors[Number(select.value)]));bindClick($('#addColor'), addColor);
 $('#dialog [name=color]').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();addColor();}};
 if(existing){$('#dialog [name=name]').readOnly=true;$('#dialog [name=color]').value=p.color;addColor();}
}
function transaction(type,id){if(type==='Cambio'){notice('La función de cambios no está disponible.');return;}if(type==='Venta'){if(id)addCart(id);else{page='Venta';render();}return;}if(!state.products.length){notice('Primero cargá una variante.');return;}
 const select=(name,title)=>`<label>${title}<select name="${name}">${options()}</select></label>`;
 let body=select('product',type==='Cambio'?'Prenda que vuelve':'Prenda')+field('qty',type==='Ajuste'?'Cantidad física contada':'Unidades','number',1);
 if(type==='Cambio')body+=select('out','Prenda que sale')+field('outqty','Unidades que salen','number',1);
 if(['Venta','Cambio','Devolución'].includes(type))body+='<label>Medio de pago<select name="payment"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option><option>QR</option></select></label><p class="muted">Se usa el precio actual. En cambios, un importe negativo indica dinero devuelto. Las devoluciones deben verificarse contra la venta original.</p>';
 body+='<label>Motivo / referencia<input name="note" maxlength="300"></label>';
 modal(type,body,f=>commit(s=>{const p=s.products.find(x=>x.id===f.get('product')),q=Number(f.get('qty'));if(!Number.isSafeInteger(q)||q<0||(type!=='Ajuste'&&q===0))throw Error('Ingresá una cantidad válida');let delta=type==='Venta'?-q:type==='Ajuste'?q-p.stock:q,amount=type==='Venta'?p.price*q:type==='Devolución'?-p.price*q:0,lines=[{id:p.id,delta}];if(type==='Cambio'){const out=s.products.find(x=>x.id===f.get('out')),oq=Number(f.get('outqty'));if(!Number.isSafeInteger(oq)||oq<=0)throw Error('Cantidad de salida inválida');lines.push({id:out.id,delta:-oq});amount=out.price*oq-p.price*q;}Stock.move(s,type,lines,amount,f.get('payment')||'',f.get('note')||'');}));if(id)$('#dialog select').value=id;
}

function salesModeScreen(){
 const mode=salesMode(),legacy=state.products.filter(p=>p.size!=='Único'||p.color!=='Único').length;
 const option=(value,title,text)=>'<label class="mode-option"><input type="radio" name="salesMode" value="'+value+'" '+(mode===value?'checked':'')+'><span><b>'+title+'</b><small>'+text+'</small></span></label>';
 $('#content').innerHTML='<h2>Forma de ventas</h2><div class="card"><p>Cómo cargás y vendés la mercadería en este dispositivo.</p>'+option('variant','Modelo, talle y color','La forma actual: cada prenda se identifica por modelo, talle y color.')+option('model','Solo modelo','Al cargar pedís únicamente el modelo y las unidades. No se piden talle ni color.')+'<p class="muted">Cambiar de modo no borra ni modifica lo ya cargado. Si un modelo tiene talles, en modo solo modelo elegís la variante al venderlo. La elección se guarda en este dispositivo.</p>'+(legacy?'<p class="muted">Hay '+legacy+' variante(s) con talle o color cargados.</p>':'')+'</div>';
 $('#content').querySelectorAll('[name=salesMode]').forEach(input=>input.onchange=()=>{
  try{localStorage.setItem(SALES_MODE_KEY,input.value==='model'?'model':'variant');}catch(e){notice('No se pudo guardar la preferencia en este dispositivo.');return;}
  render();notice(input.value==='model'?'Forma de ventas: solo modelo.':'Forma de ventas: modelo, talle y color.');
 });
}
function render(){const welcome=!Cloud.session&&(localStorage.getItem('ts-start-choice')!=='local'||Cloud.required);if(welcome)page='Cuenta';cloudBar();$('#cloudBar').hidden=welcome;$('#nav').hidden=welcome;if(Cloud.required&&!Cloud.session)page='Cuenta';if(Cloud.session&&!Cloud.business)page='Cuenta';if(Cloud.business&&!cloudTabs().includes(page)&&!settingsTabs().includes(page))page='Venta';
 let bar=$('#undoBar');if(!bar){bar=document.createElement('div');bar.id='undoBar';bar.className='row';document.querySelector('main').append(bar);}
 bar.innerHTML='<span class="muted">'+(state.undo?'Podés revertir la última operación guardada.':'No hay cambios para deshacer.')+'</span><button id="undoLast" class="secondary" '+(!state.undo||locked?'disabled':'')+'>↶ Deshacer último cambio</button>';
 bindClick($('#undoLast'), undoLast);bar.hidden=!!Cloud.session||welcome;
 $('#nav').innerHTML=cloudTabs().map(p=>`<button class="${(page===p||p==='Ajustes'&&settingsTabs().includes(page))?'active':''}" data-page="${p}" ${(page===p||p==='Ajustes'&&settingsTabs().includes(page))?'aria-current="page"':''}>${p}</button>`).join('');$('#nav').querySelectorAll('button').forEach(b=>bindClick(b, ()=>{page=b.dataset.page==='Ajustes'?'Cuenta':b.dataset.page;render();}));requestAnimationFrame(()=>{
 const nav=$('#nav'),active=nav.querySelector('[aria-current="page"]');
 if(active&&!nav.hidden){const bounds=nav.getBoundingClientRect(),item=active.getBoundingClientRect();if(item.left<bounds.left)nav.scrollLeft-=bounds.left-item.left;else if(item.right>bounds.right)nav.scrollLeft+=item.right-bounds.right;}
 updateTabScroll();
 });const c=$('#content');if(render.lastPage!==page){reveal(c);render.lastPage=page;}
 if(page==='Nosotros'){
 c.innerHTML='<article class="card about-app"><h2>Tu tienda, en orden</h2><p>Esta app nació de una necesidad cotidiana: encontrar cada modelo, saber qué talles quedan y registrar las ventas mientras atendés.</p><p>Reúne inventario, ventas y caja para acompañar el trabajo de pequeños comercios. Podés organizar productos por modelo, talle y color, consultar su disponibilidad y registrar varias prendas en una sola venta.</p><h3>Hecha para el día a día</h3><p>Usala en el celular o en la computadora. Con una cuenta y conexión a internet, el equipo puede trabajar sobre el mismo negocio según sus permisos. El modo local permite probarla con datos guardados en un solo dispositivo.</p><h3>Seguimos mejorando</h3><p>La experiencia de quienes atienden el negocio guía las mejoras: menos pasos al cargar mercadería, información clara y herramientas prácticas para vender.</p></article>';
 }
 if(page==='Cuenta')accountScreen();if(page==='Ventas')salesModeScreen();if(page==='Venta')saleScreen();
 if(page==='Inventario'){c.innerHTML=`<div class="row"><h2>Tu inventario</h2><button id="new">+ Nuevo modelo</button><button id="newQuick" class="secondary">+ Modelo único</button><button id="importCsv" class="secondary">Importar catálogo CSV</button><input id="catalogCsv" type="file" accept=".csv,text/csv" hidden></div><label>Buscar modelo, talle o color<input id="search" placeholder="Ej.: remera negra M" value="${esc(query)}"></label><div id="products"></div>`;bindClick($('#new'), ()=>create());$('#newQuick').hidden=salesMode()==='model';bindClick($('#newQuick'), createQuickModel);bindClick($('#importCsv'), ()=>{$('#catalogCsv').value='';$('#catalogCsv').click();});$('#catalogCsv').onchange=async e=>{try{await importCatalogCsv(e.target.files[0]);}catch(err){notice('No se pudo leer el CSV: '+err.message);}};$('#search').oninput=e=>{query=e.target.value;products();};products();}
 if(page==='Stock'){c.innerHTML='<button id="startSale" class="wide">Nueva venta con carrito →</button><h2>Otras operaciones</h2><p class="muted">Cada operación actualiza el stock y conserva su historial.</p><div class="grid">'+(Cloud.business?.role==='manager'?['Ingreso','Ajuste']:['Ingreso','Devolución','Ajuste']).map(t=>`<button data-op="${t}" class="card operation-card">${t}</button>`).join('')+'</div>';c.querySelectorAll('[data-op]').forEach(b=>{bindClick(b, ()=>transaction(b.dataset.op));});bindClick($('#startSale'), ()=>{page='Venta';render();});}
 if(page==='Ranking')rankingScreen();
 if(page==='Historial')historyScreen();
 if(page==='Gastos')expenseScreen();
 if(page==='Resumen')summaryScreen();
 if(page==='Respaldo'){c.innerHTML='<h2>Copias de seguridad</h2><div class="card"><p>Copiá este texto completo y guardalo en un archivo. Incluye todo el inventario y su historial.</p><textarea id="backup" readonly aria-label="Respaldo"></textarea><button id="select">Seleccionar respaldo</button></div><div class="card"><h3>Restaurar una copia</h3><p>Reemplaza los datos actuales de este dispositivo. Guardá primero una copia.</p><button type="button" id="loadBackupFile" class="secondary">Cargar archivo de respaldo</button><input type="file" id="backupFile" accept=".txt,.json,text/plain,application/json" hidden><p id="backupFileStatus" class="muted" role="status"></p><textarea id="restore" placeholder="Pegá aquí el respaldo o cargá un archivo" aria-label="Respaldo para restaurar"></textarea><button id="import">Restaurar</button></div>';bindBackupFile();if(Cloud.session){$('#import').textContent='Importar catálogo al negocio';const card=$('#import').closest('.card');card.querySelector('h3').textContent='Importar catálogo';card.querySelector('p').textContent='Agrega variantes nuevas con fotos y precios, con stock inicial 0. Conserva las variantes existentes y el historial. Los movimientos del archivo no se importan.';}$('#backup').value=locked?(localStorage.getItem(key)||''):JSON.stringify(state);bindClick($('#select'), ()=>{$('#backup').focus();$('#backup').select();});bindClick($('#import'), async()=>{if(Cloud.session){await importSharedCatalog();return;}try{if(new TextEncoder().encode($('#restore').value).length>8000000)throw Error('El respaldo supera 8 MB');const s=Stock.validate(JSON.parse($('#restore').value));if(!confirm('¿Reemplazar todo el inventario e historial por esta copia?'))return;if(locked){localStorage.setItem(key,JSON.stringify({version:s.version,products:s.products,movements:s.movements}));state={version:s.version,products:s.products,movements:s.movements};locked=false;}else{await commit(next=>{next.products=s.products;next.movements=s.movements;});}render();notice('Respaldo restaurado.');}catch(e){notice('No se pudo restaurar: '+e.message);}});}
 if(!welcome&&settingsTabs().includes(page)){
  const tabs=document.createElement('div');tabs.className='settings-nav';tabs.setAttribute('aria-label','Secciones de ajustes');
  tabs.innerHTML='<h2>Ajustes</h2>'+settingsTabs().map(p=>'<button class="'+(page===p?'':'secondary')+'" data-setting="'+p+'" aria-pressed="'+(page===p)+'">'+p+'</button>').join('');
  const version=document.createElement('p');version.className='muted';version.textContent='Hilva · versión '+APP_VERSION;c.append(version);
  c.prepend(tabs);tabs.querySelectorAll('[data-setting]').forEach(b=>bindClick(b, ()=>{page=b.dataset.setting;render();}));
 }
}
function parseCatalogCsv(text){
 const delimiter=(text.split(/\r?\n/,1)[0].match(/;/g)||[]).length>(text.split(/\r?\n/,1)[0].match(/,/g)||[]).length?';':',';
 const rows=[],row=[];let cell='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"')quoted=true;else if(c===delimiter){row.push(cell.trim());cell='';}else if(c==='\n'){row.push(cell.trim());if(row.some(Boolean))rows.push(row.splice(0));else row.length=0;cell='';}else if(c!=='\r')cell+=c;}
 if(quoted)throw Error('CSV con comillas sin cerrar');row.push(cell.trim());if(row.some(Boolean))rows.push(row);
 if(rows.length<2||rows.length>2001)throw Error('El CSV debe contener encabezado y hasta 2000 variantes');
 const header=rows.shift().map(x=>x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\s-]+/g,'_'));
 const col=(...names)=>header.findIndex(x=>names.includes(x));const nameCol=col('modelo','nombre','producto'),priceCol=col('precio','precio_minorista');if(nameCol<0||priceCol<0)throw Error('El CSV necesita columnas Modelo y Precio');
 const sizeCol=col('talle','size'),colorCol=col('color'),costCol=col('costo'),wholesaleCol=col('mayorista','precio_mayorista');
 const value=(r,i)=>i<0?'':(r[i]||'').trim();const moneyValue=(v,optional=false)=>{if(!v&&optional)return null;const clean=v.replace(/[$\s]/g,'');const normalized=clean.includes(',')?clean.replace(/\./g,'').replace(',','.'):clean;const cents=Math.round(Number(normalized)*100);if(!normalized||!Number.isSafeInteger(cents)||cents<0)throw Error('Precio o costo inválido: '+v);return cents;};
 const products=rows.map((r,index)=>{try{const name=value(r,nameCol),size=value(r,sizeCol)||'Único',color=value(r,colorCol)||'Único';if(!name||name.length>150||size.length>30||color.length>60)throw Error('Nombre, talle o color inválido');return {id:crypto.randomUUID(),name,size,color,price:moneyValue(value(r,priceCol)),cost:moneyValue(value(r,costCol),true),wholesalePrice:moneyValue(value(r,wholesaleCol),true),stock:0};}catch(e){throw Error('Fila '+(index+2)+': '+e.message);}});
 return Stock.validate({version:1,products,movements:[]});
}
async function importCatalogCsv(file){
 if(!file)return;if(file.size>8000000)throw Error('El CSV supera 8 MB');
 const source=parseCatalogCsv((await file.text()).replace(/^\uFEFF/,''));
 const first=mergeCatalog(state,source);if(!first.added){notice('Todas las variantes del CSV ya existen.');return;}
 modal('Importar catálogo CSV','<p>'+first.added+' variantes nuevas con stock 0. Los productos y ventas actuales se conservan.</p><p class="muted">Revisá el nombre y precio antes de guardar.</p>',async()=>{
  if(Cloud.business){if(Cloud.business.role!=='owner')throw Error('Solo el dueño puede importar catálogos');await Cloud.refresh();if(Cloud.business?.role!=='owner')throw Error('Se perdió el acceso al negocio');}
  const preview=mergeCatalog(state,source);if(!preview.added){notice('Estas variantes ya estaban cargadas.');return;}
  await commit(s=>{const merged=mergeCatalog(s,source);s.products=merged.next.products;});notice(preview.added+' variantes importadas con stock 0.');
 });
}
function mergeCatalog(current,source){
 const next=JSON.parse(JSON.stringify(current));
 const variantKey=p=>JSON.stringify([p.name,p.size,p.color].map(value=>value.trim().toLowerCase()));
 const known=new Set(next.products.map(variantKey));let added=0;
 for(const p of source.products){
  const key=variantKey(p);if(known.has(key))continue;
  const product=Stock.product(next,p);
  if(p.photo)product.photo=p.photo;
  if(Number.isSafeInteger(p.minimum)&&p.minimum>=0)product.minimum=p.minimum;
  known.add(key);added++;
 }
 Stock.validate(next);return {next,added};
}
async function importSharedCatalog(){
 const button=$('#import'),target=$('#restore');
 if(button.disabled)return;
 button.disabled=true;
 try{
  if(!Cloud.business||Cloud.business.role!=='owner')throw Error('Solo el dueño puede importar un catálogo al negocio');
  if(Cloud.busy||Cloud.pendingSale)throw Error('Terminá o comprobá la operación pendiente antes de importar');
  if(new TextEncoder().encode(target.value).length>8000000)throw Error('El archivo supera 8 MB');
  const source=Stock.validate(JSON.parse(target.value));
  const preview=mergeCatalog(state,source);
  if(!preview.added){notice('Todas las variantes del catálogo ya existen.');return;}
  if(!confirm('¿Agregar hasta '+preview.added+' variantes nuevas al negocio con stock 0? Se conservarán las existencias, precios e historial actuales.'))return;
  const businessId=Cloud.business.id,generation=Cloud.generation;
  const latest=await Cloud.rpc('ts_get');
  if(Cloud.generation!==generation||Cloud.business?.id!==businessId||latest?.id!==businessId)throw Error('La sesión o el negocio cambió. Volvé a cargar el catálogo.');
  if(latest.role!=='owner')throw Error('Solo el dueño puede importar un catálogo');
  Cloud.accept(latest);
  const result=mergeCatalog(state,source);
  if(!result.added){notice('Todas las variantes del catálogo ya existen.');return;}
  await Cloud.save(result.next);
  render();notice(result.added+' variantes importadas al negocio con stock 0.');
 }catch(error){notice('No se pudo importar: '+error.message);}
 finally{button.disabled=false;}
}
function bindBackupFile(){
 const input=$('#backupFile'),button=$('#loadBackupFile'),target=$('#restore'),status=$('#backupFileStatus');
 bindClick(button, ()=>{input.value='';input.click();});
 input.onchange=async()=>{
  const file=input.files[0];if(!file)return;
  button.disabled=true;status.textContent='Leyendo archivo…';
  try{
   if(file.size>8000000)throw Error('El respaldo supera 8 MB');
   const text=(await file.text()).replace(/^\uFEFF/,'');
   Stock.validate(JSON.parse(text));
   if(!target.isConnected)return;
   target.value=text;status.textContent=file.name+' cargado. '+(Cloud.session?'Tocá Importar catálogo al negocio para continuar.':'Tocá Restaurar para continuar.');
  }catch(error){if(status.isConnected)status.textContent='No se pudo cargar el archivo: '+error.message;}
  finally{button.disabled=false;}
 };
}
function products(){
 const groups=new Map();
 for(const p of state.products){const k=p.name.trim().toLowerCase();if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p);}
 const visible=[...groups.values()].filter(group=>group.some(p=>query.toLowerCase().split(/\s+/).every(w=>searchText(p).includes(w))));
 const units=state.products.reduce((n,p)=>n+p.stock,0);
 $('#products').innerHTML='<div class="inventory-stats"><span><strong>'+groups.size+'</strong> modelos</span><span><strong>'+units+'</strong> unidades</span><span><strong>'+state.products.filter(p=>!p.archived&&!p.stock).length+'</strong> variantes agotadas</span></div>'+(visible.length?'<div class="model-grid">'+visible.map(group=>{
  const first=group[0],total=group.reduce((n,p)=>n+p.stock,0),prices=group.map(p=>p.price);
  return '<article class="card model-card"><div class="model-heading">'+photo(first)+'<div><h3>'+esc(first.name)+'</h3><span class="muted">'+(Math.min(...prices)===Math.max(...prices)?money(first.price):money(Math.min(...prices))+' – '+money(Math.max(...prices)))+'</span></div><span class="stock-total">'+total+' uds.</span></div><div class="variants">'+group.map(p=>'<div class="variant-row"><div>'+(p.size===p.color?'<b>'+esc(p.size)+'</b>':'<b>'+esc(p.size)+'</b><span class="muted">'+esc(p.color)+'</span>')+'</div><span class="stock-pill '+(p.stock?'':'sold-out')+'">'+(p.archived?'Archivado':p.stock?(p.stock<=(p.minimum??2)?'Poco stock · ':'')+p.stock+' disponibles':'Agotado')+'</span><button class="sell-small" data-id="'+esc(p.id)+'" data-type="Venta" '+(!p.stock||p.archived?'disabled':'')+'>Vender</button><button class="secondary" data-id="'+esc(p.id)+'" data-type="Ingreso" aria-label="Ingresar stock de '+esc(label(p))+'">+</button></div>').join('')+'</div><button class="add-sizes secondary" data-edit="'+esc(first.id)+'">Editar · Foto · Alertas</button>'+(salesMode()==='model'?'':'<button class="add-sizes secondary" data-model="'+esc(first.id)+'">+ Añadir talles / color</button>')+'</article>';
 }).join('')+'</div>':'<div class="card empty-state"><div class="model-icon">＋</div><h3>'+ (state.products.length?'No encontramos ese modelo':'Tu colección empieza acá')+'</h3><p class="muted">'+(state.products.length?'Probá con otro nombre, talle o color.':'Creá un modelo y cargá todos sus talles en un solo paso.')+'</p></div>');
 $('#products').querySelectorAll('[data-edit]').forEach(b=>bindClick(b, ()=>editModel(b.dataset.edit)));
 $('#products').querySelectorAll('[data-type]').forEach(b=>bindClick(b, ()=>transaction(b.dataset.type,b.dataset.id)));
 $('#products').querySelectorAll('[data-model]').forEach(b=>bindClick(b, ()=>create(state.products.find(p=>p.id===b.dataset.model))));
}
function updateTabScroll(){
 const nav=$('#nav'),track=$('#tabScroll'),thumb=$('#tabScrollThumb');
 const overflow=nav.scrollWidth-nav.clientWidth;
 track.hidden=nav.hidden||overflow<=1;
 if(track.hidden)return;
 const width=track.clientWidth*nav.clientWidth/nav.scrollWidth;
 thumb.style.width=width+'px';
 thumb.style.transform='translateX('+((track.clientWidth-width)*nav.scrollLeft/overflow)+'px)';
}
$('#nav').addEventListener('scroll',updateTabScroll,{passive:true});
window.addEventListener('resize',updateTabScroll);
document.fonts.ready.then(updateTabScroll);
window.addEventListener('storage',e=>{if(e.key===key){locked=true;notice('Los datos cambiaron en otra pestaña. Recargá esta ventana antes de continuar.');}});render();







Cloud.restore();

bindClick($('#backToTop'), ()=>window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}));
