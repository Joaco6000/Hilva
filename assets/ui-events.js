'use strict';
// Bind exactly one click handler per element, even when a screen is rendered again.
const hilvaClickHandlers = new WeakMap();
function bindClick(element, callback) {
 if (!element || typeof callback !== 'function') throw new TypeError('Invalid click binding');
 const previous = hilvaClickHandlers.get(element);
 if (previous) element.removeEventListener('click', previous);
 const handler = function(event) {
  const result = callback.call(this, event);
  if (result === false) event.preventDefault();
  return result;
 };
 hilvaClickHandlers.set(element, handler);
 element.addEventListener('click', handler);
 return callback;
}

// Local, temporary diagnostics. Never capture email addresses, input values, tokens,
// business identifiers, requests, or the text of error messages.
(function () {
 if (typeof document === 'undefined') return;
 let clicks=0, pointers=0, last='ninguno', lastPointer='ninguno', failure='ninguno';
 function describe(target) {
  const button=target instanceof Element ? target.closest('button') : null;
  if (!button) return 'fuera de un botón';
  const section=button.closest('#nav')?'navegación':button.closest('.settings-nav')?'ajustes':button.closest('#dialog')?'diálogo':'contenido';
  return section+' / '+(hilvaClickHandlers.has(button)?'evento registrado':'sin evento registrado')+(button.disabled?' / deshabilitado':'');
 }
 document.addEventListener('pointerdown', e=>{pointers++;lastPointer=describe(e.target);}, true);
 document.addEventListener('click', e=>{clicks++;last=describe(e.target);}, true);
 const recordError=(name,location)=>{failure=String(name||'Error').replace(/[^A-Za-z0-9_]/g,'').slice(0,40)+(location?' / '+location:'');};
 window.addEventListener('error', e=>{
  const match=String(e.filename||'').match(/(?:^|\/)([a-z-]+\.js)$/i);
  recordError(e.error?.name,match?match[1]+':'+Number(e.lineno||0):'');
 });
 window.addEventListener('unhandledrejection', e=>{
  const match=String(e.reason?.stack||'').match(/\/([a-z-]+\.js):(\d+):\d+/i);
  recordError(e.reason?.name,match?match[1]+':'+match[2]:'');
 });
 document.addEventListener('keydown', e=>{
  if(e.key!=='F8'||e.repeat)return;
  e.preventDefault();
  const buttons=Array.from(document.querySelectorAll('button')).filter(b=>!b.disabled&&b.getClientRects().length);
  const report=['Hilva: diagnóstico local','Pulsaciones: '+pointers,'Clics: '+clicks,'Última pulsación: '+lastPointer,'Último clic: '+last,'Botones visibles: '+buttons.length,'Botones con evento: '+buttons.filter(b=>hilvaClickHandlers.has(b)).length,'Diálogo abierto: '+Boolean(document.querySelector('#dialog')?.open),'Último error JS: '+failure].join('\n');
  // A native WebView alert is accessible even when the HUD is not responding.
  window.alert(report);
 },true);
})();
