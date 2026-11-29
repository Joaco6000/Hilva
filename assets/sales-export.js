(function(root){
'use strict';
const xml=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const enc=s=>new TextEncoder().encode(s);
function zip(files){let offset=0;const chunks=[],central=[];const header=(size)=>new DataView(new ArrayBuffer(size));const push=v=>chunks.push(new Uint8Array(v.buffer||v));
 for(const [name,text] of files){const data=enc(text),n=enc(name);let crc=0xffffffff;for(const b of data){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}crc=(crc^0xffffffff)>>>0;
 const h=header(30);h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,n.length,true);push(h);chunks.push(n,data);
 const c=header(46);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,n.length,true);c.setUint32(42,offset,true);central.push(new Uint8Array(c.buffer),n);offset+=30+n.length+data.length;
 }const centralSize=central.reduce((n,c)=>n+c.length,0);chunks.push(...central);const e=header(22);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);push(e);const result=new Uint8Array(offset+centralSize+22);let p=0;for(const chunk of chunks){result.set(chunk,p);p+=chunk.length;}return result;
}
function rows(state,range=null){const movements=state.movements,products=new Map(state.products.map(p=>[p.id,p]));const voids=new Set(movements.filter(m=>m.type==='Anulación').map(m=>m.saleId)),returns=new Set(movements.filter(m=>m.type==='Devolución').map(m=>m.saleId));
 const result=[['Fecha','Hora (Argentina)','Vendedor','Modelo / talle / color','Unidades','Precio unitario (ARS)','Importe línea (ARS)','Medio de pago','Estado','Venta ID']];
 const format=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 for(const m of movements.filter(m=>m.type==='Venta'&&(!range||dateKey(m.date)>=range.from&&dateKey(m.date)<=range.to)).slice().sort((a,b)=>Date.parse(a.date)-Date.parse(b.date)||a.id.localeCompare(b.id))){const parts=format.formatToParts(new Date(m.date)),part=t=>parts.find(p=>p.type===t).value;for(const l of m.lines){const p=products.get(l.id),qty=-l.delta,known=Number.isSafeInteger(l.unitPrice);result.push([part('year')+'-'+part('month')+'-'+part('day'),part('hour')+':'+part('minute')+':'+part('second'),m.sellerName||m.actorName||m.sellerId||m.actor||'Sin atribución',l.title||(p?[p.name,p.size,p.color].join(' · '):'Variante sin descripción'),qty,known?l.unitPrice/100:'Sin precio histórico',known?qty*l.unitPrice/100:'',m.payment,voids.has(m.id)?'Anulada':returns.has(m.id)?'Con devolución':'Registrada',m.id]);}}
 return result;
}
function workbook(state,range=null){const data=rows(state,range),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';let sheet='<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="3" width="22" customWidth="1"/><col min="4" max="4" width="48" customWidth="1"/><col min="5" max="10" width="24" customWidth="1"/></cols><sheetData>';
 data.forEach((row,i)=>{sheet+='<row r="'+(i+1)+'">'+row.map((v,j)=>{const ref=String.fromCharCode(65+j)+(i+1);return typeof v==='number'?'<c r="'+ref+'" s="'+(j===5||j===6?2:0)+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr" s="'+(i===0?1:0)+'"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';}).join('')+'</row>';});sheet+='</sheetData><autoFilter ref="A1:J'+data.length+'"/></worksheet>';
 return zip([
 ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
 ['_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
 ['xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ventas" sheetId="1" r:id="rId1"/></sheets></workbook>'],
 ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
 ['xl/styles.xml','<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],['xl/worksheets/sheet1.xml',sheet]]);
}
function dateKey(date){const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(date));return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');}
function rangeFor(period,from,to,now=new Date()){
 if(period==='all')return null;
 if(period!=='custom'){if(!['7','30','90'].includes(period))throw Error('Elegí un período válido');to=dateKey(now);from=new Date(Date.parse(to+'T12:00:00Z')-(Number(period)-1)*86400000).toISOString().slice(0,10);}
 const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
 if(!valid(from)||!valid(to)||from>to)throw Error('Revisá las fechas: Desde debe ser anterior o igual a Hasta.');
 return {from,to};
}
const api={rows,workbook,dateKey,rangeFor};if(typeof module!=='undefined')module.exports=api;else root.SalesExport=api;
})(globalThis);
function exportSales(){
 modal('Descargar ventas en Excel','<label>Período<select name="period" id="exportPeriod"><option value="7">Últimos 7 días</option><option value="30" selected>Últimos 30 días</option><option value="90">Últimos 90 días</option><option value="custom">Elegir fechas</option><option value="all">Todo el historial</option></select></label><div id="exportDates" hidden><label>Desde<input type="date" name="from"></label><label>Hasta<input type="date" name="to"></label></div><p class="muted">Incluye ambos días, según la hora de Argentina. No elimina ventas del historial.</p>',async f=>{const range=SalesExport.rangeFor(f.get('period'),f.get('from'),f.get('to'));return downloadSales(range);});
 $('#exportPeriod').onchange=()=>{$('#exportDates').hidden=$('#exportPeriod').value!=='custom';};
 $('#dialog form button:not([type=button])').textContent='Descargar Excel';
}
async function downloadSales(range){
 if(Cloud.session&&Cloud.business?.role!=='owner'){notice('Solo el dueño puede exportar todas las ventas.');return;}
 try{if(Cloud.business){if(Cloud.busy)throw Error('Esperá a que termine la operación actual.');await Cloud.refresh();if(Cloud.business?.role!=='owner')throw Error('No tenés permiso para exportar este negocio.');}
 if(SalesExport.rows(state,range).length===1)throw Error('No hay ventas en el período elegido.');const bytes=SalesExport.workbook(state,range);if(bytes.length>32000000)throw Error('El archivo supera el máximo de 32 MB.');const name='Hilva-ventas-'+new Date().toISOString().slice(0,10)+'.xlsx';let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));const base64=btoa(raw);
 if(typeof NativeExport!=='undefined'){NativeExport.saveExcel(name,base64);notice('Elegí dónde guardar el archivo Excel.');}
 else if(typeof HilvaDesktop!=='undefined'&&HilvaDesktop){chrome.webview.postMessage({type:'exportExcel',name,data:base64});notice('Elegí dónde guardar el archivo Excel.');}
 else {const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 }catch(e){throw Error('No se pudo exportar: '+e.message);}
}
