(function(root){
'use strict';
const empty=()=>({version:1,products:[],movements:[]});
const int=(v)=>Number.isSafeInteger(v)&&v>=0;
function validate(s){
 if(!s||s.version!==1||!Array.isArray(s.products)||!Array.isArray(s.movements))throw Error('Respaldo inválido');
 const ids=new Set();const mids=new Set();
 if(s.products.length>2000||s.movements.length>20000)throw Error('Máximo de 2000 variantes y 20000 movimientos');
 for(const p of s.products){if(!p||typeof p.id!=='string'||p.id.length>128||p.name?.length>150||p.size?.length>30||p.color?.length>60)throw Error('Producto inválido');if(p.photo&& (typeof p.photo!=='string'||p.photo.length>100000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.photo)))throw Error('Foto inválida o superior a 100 KB');}
 for(const m of s.movements){if(!m||typeof m.id!=='string'||m.id.length>128||mids.has(m.id)||m.note?.length>500||m.lines?.length>200)throw Error('Movimiento inválido o duplicado');mids.add(m.id);for(const l of m.lines||[]){if(!l||l.title!=null&&typeof l.title!=='string'||l.title?.length>300)throw Error('Línea inválida');for(const k of ['unitCost','unitPrice'])if(l[k]!=null&&!int(l[k]))throw Error('Costo/precio histórico inválido');}}

 for(const p of s.products){if(!p.id||ids.has(p.id)||!['name','size','color'].every(k=>typeof p[k]==='string'&&p[k].trim())||!int(p.stock)||!int(p.price))throw Error('Producto inválido');for(const k of ['cost','wholesalePrice'])if(p[k]!=null&&(!int(p[k])||(k==='wholesalePrice'&&p[k]===0)))throw Error('Costo o precio mayorista inválido');ids.add(p.id);}
 for(const m of s.movements)if(!m.id||!Array.isArray(m.lines)||!Number.isSafeInteger(m.amount)||typeof m.date!=='string'||!Number.isFinite(Date.parse(m.date))||typeof m.type!=='string'||typeof m.note!=='string'||typeof m.payment!=='string'||m.lines.some(l=>!ids.has(l.id)||!Number.isSafeInteger(l.delta)))throw Error('Movimiento inválido');
 for(const m of s.movements){
  if(m.type==='Configuración de caja'&&(!int(m.opening)||!int(m.reserve)||m.amount!==0||m.lines.length))throw Error('Configuración de caja inválida');
  if(m.type==='Gasto'&&(m.amount>=0||m.lines.length||!m.note.trim()||!['Efectivo','Transferencia','Tarjeta','QR'].includes(m.payment)))throw Error('Gasto inválido');
  if(m.type==='Arqueo'&&(!int(m.counted)||!int(m.expected)||!Number.isSafeInteger(m.difference)||m.amount!==0||m.lines.length))throw Error('Arqueo de caja inválido');
 }
 return s;
}
const uid=()=>root.crypto?.randomUUID?root.crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
function product(s,p){
 const n={id:uid(),name:p.name.trim(),size:p.size.trim(),color:p.color.trim(),price:p.price,stock:0,cost:p.cost??null,wholesalePrice:p.wholesalePrice??null};
 if(!n.name||!n.size||!n.color||!int(n.price))throw Error('Completá modelo, talle, color y un precio válido');
 if(s.products.some(x=>['name','size','color'].every(k=>x[k].toLowerCase()===n[k].toLowerCase())))throw Error('Esa variante ya existe. Usá ingreso de mercadería.');
 for(const k of ['cost','wholesalePrice'])if(n[k]!=null&&(!int(n[k])||(k==='wholesalePrice'&&n[k]===0)))throw Error('Costo o precio mayorista inválido');s.products.push(n);return n;
}
function move(s,type,lines,amount,payment,note){
 if(!['Ingreso','Venta','Cambio','Devolución','Ajuste'].includes(type)||!lines.length||!Number.isSafeInteger(amount))throw Error('Movimiento inválido');
 const sums=Object.create(null);for(const l of lines){if(!s.products.some(p=>p.id===l.id)||!Number.isSafeInteger(l.delta)||l.delta===0)throw Error('Cantidad inválida');sums[l.id]=(sums[l.id]||0)+l.delta;}
 for(const [id,d] of Object.entries(sums))if(!int(s.products.find(p=>p.id===id).stock+d))throw Error('No hay stock suficiente');
 if(type==='Ajuste'&&!note.trim())throw Error('Indicá el motivo del ajuste');
 for(const [id,d] of Object.entries(sums))s.products.find(p=>p.id===id).stock+=d;
 s.movements.unshift({id:uid(),date:new Date().toISOString(),type,lines,amount,payment,note});
}
function model(s,details,rows){
 if(!rows.length)throw Error('Agregá al menos un talle');
 const draft=JSON.parse(JSON.stringify(s)),lines=[];
 for(const row of rows){
  if(!int(row.qty))throw Error('La cantidad debe ser un número entero positivo o cero');
  const p=product(draft,{...details,size:row.size});
  if(row.qty)lines.push({id:p.id,delta:row.qty});
 }
 if(lines.length)move(draft,'Ingreso',lines,0,'','Carga de talles');
 s.products=draft.products;s.movements=draft.movements;
}
function change(s,fn){
 const previous=JSON.parse(JSON.stringify({version:s.version,products:s.products,movements:s.movements}));
 const next=JSON.parse(JSON.stringify(previous));fn(next);validate(next);
 next.undo=previous;return next;
}
function undo(s){
 if(!s.undo)throw Error('No hay cambios para deshacer');
 return JSON.parse(JSON.stringify(validate({version:s.undo.version,products:s.undo.products,movements:s.undo.movements})));
}
function checkout(s,items,payment,surchargePercent=0){
 if(!Array.isArray(items)||!items.length||items.length>200)throw Error('El carrito está vacío o tiene demasiadas prendas');
 const modes=new Map(),quantities=new Map(),uniqueItems=[];
 for(const i of items){
  const mode=i.mode||'retail';if(!['retail','wholesale'].includes(mode)||!Number.isSafeInteger(i.qty)||i.qty<=0)throw Error('Cantidad o precio inválido');
  if(i.unique){if(mode!=='retail'||i.qty!==1||typeof i.unique.size!=='string'||typeof i.unique.color!=='string'||!i.unique.size.trim()||!i.unique.color.trim()||i.unique.size.trim().length>20||i.unique.color.trim().length>40)throw Error('Talle único inválido');uniqueItems.push(i);continue;}
  if(modes.has(i.id)&&modes.get(i.id)!==mode)throw Error('Seleccioná un solo tipo de precio por variante');modes.set(i.id,mode);quantities.set(i.id,(quantities.get(i.id)||0)+i.qty);
 }
 let amount=0;const lines=[];
 for(const [id,qty] of quantities){const p=s.products.find(p=>p.id===id);if(!p||p.archived||p.stock<qty)throw Error('Stock insuficiente');const priceMode=modes.get(id),unitPrice=priceMode==='wholesale'?p.wholesalePrice:p.price;if(!int(unitPrice)||(priceMode==='wholesale'&&unitPrice===0))throw Error('Esta prenda no tiene precio mayorista');amount+=unitPrice*qty;lines.push({id,delta:-qty,unitPrice,unitCost:p.cost??null,priceMode,title:p.name+' · '+p.size+' · '+p.color});}
 const created=[];
 for(const i of uniqueItems){const base=s.products.find(p=>p.id===i.id&&!p.archived);if(!base)throw Error('Modelo no disponible');const id=uid(),size=i.unique.size.trim(),color=i.unique.color.trim();const p={...base,id,size,color,stock:1,archived:false};s.products.push(p);created.push(p);amount+=p.price;lines.push({id,delta:-1,unitPrice:p.price,unitCost:p.cost??null,priceMode:'retail',title:p.name+' · '+size+' · '+color});}
 if(!Number.isSafeInteger(amount)||!['Efectivo','Transferencia','Tarjeta','QR'].includes(payment))throw Error('Venta inválida');
 if(!Number.isFinite(surchargePercent)||surchargePercent<0||surchargePercent>100)throw Error('Recargo inválido');
 const surcharge=Math.round(amount*surchargePercent/100);if(!Number.isSafeInteger(amount+surcharge))throw Error('Total excesivo');
 move(s,'Venta',lines,amount+surcharge,payment,'Venta con carrito');
 for(const p of created)p.archived=true;
 if(surcharge){s.movements[0].surcharge=surcharge;s.movements[0].surchargePercent=surchargePercent;}
}
function refund(s,saleId,id,qty){
 if(s.movements.some(m=>m.type==='Anulación'&&m.saleId===saleId))throw Error('La venta está anulada');const sale=s.movements.find(m=>m.id===saleId&&m.type==='Venta');const line=sale&&sale.lines.find(l=>l.id===id);
 if(!line||!int(line.unitPrice))throw Error('Esta venta antigua no tiene precio original guardado');
 const returned=s.movements.filter(m=>m.saleId===saleId).reduce((n,m)=>n+m.lines.filter(l=>l.id===id&&l.delta>0).reduce((n,l)=>n+l.delta,0),0);
 if(!Number.isSafeInteger(qty)||qty<=0||qty>-line.delta-returned)throw Error('La cantidad supera las unidades pendientes de devolver');
 const totalUnits=sale.lines.reduce((n,l)=>n-Math.min(0,l.delta),0);
 const alreadyReturned=s.movements.filter(m=>m.saleId===saleId&&m.type==='Devolución').reduce((n,m)=>n+m.lines.reduce((a,l)=>a+Math.max(0,l.delta),0),0);
 const totalSurcharge=Number.isSafeInteger(sale.surcharge)&&sale.surcharge>0?sale.surcharge:0;
 const surchargeRefund=totalSurcharge&&totalUnits?Math.round(totalSurcharge*(alreadyReturned+qty)/totalUnits)-Math.round(totalSurcharge*alreadyReturned/totalUnits):0;
 move(s,'Devolución',[{id,delta:qty,unitPrice:line.unitPrice,unitCost:line.unitCost??null,priceMode:line.priceMode||'retail'}],-qty*line.unitPrice-surchargeRefund,sale.payment,'Devolución de venta');s.movements[0].saleId=saleId;if(surchargeRefund)s.movements[0].surchargeRefund=surchargeRefund;
}
function dayKey(date=new Date()){return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');}
function expense(s,amount,payment,note){
 if(!int(amount)||amount===0||!note.trim()||!['Efectivo','Transferencia','Tarjeta','QR'].includes(payment))throw Error('Ingresá un importe positivo, un motivo y el medio de pago');
 s.movements.unshift({id:uid(),date:new Date().toISOString(),type:'Gasto',lines:[],amount:-amount,payment,note:note.trim()});
}
function cashSummary(s,day=dayKey()){
 const ms=s.movements.filter(m=>dayKey(new Date(m.date))===day),config=ms.find(m=>m.type==='Configuración de caja');
 const opening=config?.opening??0,reserve=config?.reserve??0;
 const cash=ms.filter(m=>m.payment==='Efectivo');
 const income=cash.filter(m=>m.amount>0).reduce((n,m)=>n+m.amount,0);
 const refunds=-cash.filter(m=>m.amount<0&&m.type!=='Gasto').reduce((n,m)=>n+m.amount,0);
 const expenses=-cash.filter(m=>m.type==='Gasto').reduce((n,m)=>n+m.amount,0);
 const expected=opening+income-refunds-expenses;
 return {ms,configured:!!config,opening,reserve,income,refunds,expenses,expected,withdraw:expected-reserve,closed:ms.find(m=>m.type==='Arqueo')||null};
}
function cashConfig(s,opening,reserve){
 if(!int(opening)||!int(reserve))throw Error('Ingresá importes válidos, sin valores negativos');
 const summary=cashSummary(s),available=opening+summary.income-summary.refunds-summary.expenses;
 if(reserve>Math.max(0,available))throw Error('La reserva supera el efectivo esperado en caja');
 s.movements.unshift({id:uid(),date:new Date().toISOString(),type:'Configuración de caja',lines:[],amount:0,payment:'',opening,reserve,note:'Fondo inicial: '+(opening/100)+' · Reserva: '+(reserve/100)});
}

function cashClose(s,counted,note){
 if(!int(counted))throw Error('Ingresá el efectivo contado, sin valores negativos');
 const summary=cashSummary(s),difference=counted-summary.expected,text=String(note||'').trim();
 if(text.length>300)throw Error('La nota del arqueo admite hasta 300 caracteres');
 s.movements.unshift({id:uid(),date:new Date().toISOString(),type:'Arqueo',lines:[],amount:0,payment:'',counted,expected:summary.expected,difference,note:text||'Arqueo de caja'});
}

function profitSummary(s,day=dayKey()){
 let revenue=0,cost=0,missing=0;const ms=s.movements.filter(m=>dayKey(new Date(m.date))===day);
 for(const m of ms.filter(m=>['Venta','Devolución','Cambio','Anulación'].includes(m.type))){for(const l of m.lines){if(!int(l.unitCost)||!int(l.unitPrice)){missing+=Math.abs(l.delta);continue;}revenue+=-l.delta*l.unitPrice;cost+=-l.delta*l.unitCost;}}
 const expenses=-ms.filter(m=>m.type==='Gasto').reduce((n,m)=>n+m.amount,0);
 return {revenue,cost,gross:revenue-cost,expenses,afterExpenses:revenue-cost-expenses,missing};
}

function cancel(s,id,reason){
 const sale=s.movements.find(m=>m.type==='Venta'&&m.id===id);
 if(!sale||reason.trim().length<3)throw Error('Indicá una venta y un motivo de al menos 3 caracteres');
 if(s.movements.some(m=>m.saleId===id))throw Error('La venta ya tiene una devolución o anulación');
 for(const l of sale.lines){if(!s.products.some(p=>p.id===l.id))throw Error('Falta la prenda del inventario');}
 for(const l of sale.lines)s.products.find(p=>p.id===l.id).stock-=l.delta;
 s.movements.unshift({id:uid(),date:new Date().toISOString(),type:'Anulación',lines:sale.lines.map(l=>({...l,delta:-l.delta})),amount:-sale.amount,payment:sale.payment,note:reason.trim(),saleId:id});
}
const api={cancel,profitSummary,empty,validate,product,move,model,change,undo,checkout,refund,dayKey,expense,cashSummary,cashConfig,cashClose};if(typeof module!=='undefined')module.exports=api;else root.Stock=api;
})(globalThis);


