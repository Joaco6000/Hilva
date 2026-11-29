const roleNames={owner:'Dueño',manager:'Encargado',seller:'Empleado'};
async function showTeam(){
 const panel=$('#teamList');if(!panel)return;panel.innerHTML='<p class="muted">Cargando equipo…</p>';
 try{const team=await Cloud.rpc('ts_team');if(Cloud.business?.role!=='owner'||!$('#teamList'))return;
  panel.innerHTML='<div class="team-heading"><h3>Equipo</h3><span class="muted">'+team.length+' '+(team.length===1?'persona':'personas')+'</span></div>'+team.map(m=>{
   const self=m.id===Cloud.session.user.id;
   return '<article class="team-member"><div class="team-identity"><b>'+esc(m.name||m.email)+'</b>'+(m.name?'<span class="muted">'+esc(m.email)+'</span>':'')+'<span class="muted">'+esc(roleNames[m.role])+(self?' · Tu cuenta':'')+'</span></div>'+(self?'':'<details class="team-manage"><summary>Administrar</summary><div class="team-controls"><label>Rol<select data-role-for="'+esc(m.id)+'">'+Object.entries(roleNames).map(([value,label])=>'<option value="'+value+'" '+(m.role===value?'selected':'')+'>'+label+'</option>').join('')+'</select></label><button data-save-role="'+esc(m.id)+'">Guardar rol</button><div class="team-remove"><button class="secondary" data-revoke="'+esc(m.id)+'">Quitar acceso</button></div></div></details>')+'</article>';
  }).join('');
  panel.querySelectorAll('[data-save-role]').forEach(b=>bindClick(b, async()=>{const id=b.dataset.saveRole,role=panel.querySelector('[data-role-for="'+id+'"]').value;if(!confirm('¿Cambiar el rol a '+roleNames[role]+'?'+(role==='owner'?' Tendrá control completo, incluida la administración del equipo.':'')))return;b.disabled=true;try{await Cloud.rpc('ts_set_role',{member_id:id,new_role:role});await Cloud.refresh();notice('Permisos actualizados.');}catch(e){notice(e.message);b.disabled=false;}}));
  panel.querySelectorAll('[data-revoke]').forEach(b=>bindClick(b, async()=>{if(!confirm('¿Quitar el acceso de esta persona al negocio? Su historial se conserva.'))return;b.disabled=true;try{await Cloud.rpc('ts_remove',{member_id:b.dataset.revoke});await Cloud.refresh();notice('Acceso revocado.');}catch(e){notice(e.message);b.disabled=false;}}));
 }catch(e){panel.textContent='No se pudo cargar el equipo: '+e.message;}
}
