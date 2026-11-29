begin;
create or replace function public.ts_get() returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members; b public.ts_businesses; data jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();
 if not found then return null; end if;
 select * into b from public.ts_businesses where id=m.business_id;data=b.state-'undo';
 if m.role='manager' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(value-'cost') from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements',coalesce((select jsonb_agg(jsonb_set(v.value,'{lines}',coalesce((select jsonb_agg(l.value-'unitCost') from jsonb_array_elements(v.value->'lines') l),'[]'::jsonb))) from jsonb_array_elements(data->'movements') v where v.value->>'type' in ('Venta','Anulación','Devolución','Ingreso','Ajuste','Cambio')),'[]'::jsonb));end if;
 if m.role='seller' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(value-'cost') from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements',coalesce((select jsonb_agg(jsonb_set(v.value,'{lines}',coalesce((select jsonb_agg(l.value-'unitCost') from jsonb_array_elements(v.value->'lines') l),'[]'::jsonb))) from jsonb_array_elements(data->'movements') v where (v.value->>'type'='Venta' and v.value->>'actor'=auth.uid()::text) or (v.value->>'type'='Anulación' and exists(select 1 from jsonb_array_elements(data->'movements') orig where orig.value->>'id'=v.value->>'saleId' and orig.value->>'actor'=auth.uid()::text))),'[]'::jsonb));end if;
 return jsonb_build_object('id',b.id,'name',b.name,'role',m.role,'revision',b.revision,'state',data);
end $$;

create or replace function public.ts_save(expected_revision bigint,next_state jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;oldm jsonb; incoming jsonb; original jsonb; added jsonb; restored_products jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid() and role in ('owner','manager');if not found then raise exception 'No tenés permiso para modificar inventario';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 if expected_revision is distinct from b.revision then raise exception 'El negocio cambió en otro dispositivo. Actualizá y volvé a intentar.';end if;
 perform public.ts_validate(next_state);
 if m.role='manager' then
  added='[]'::jsonb;
  for incoming in select value from jsonb_array_elements(next_state->'movements') loop
   select value into original from jsonb_array_elements(b.state->'movements') where value->>'id'=incoming->>'id';
   if original is not null then
    if jsonb_set(original,'{lines}',coalesce((select jsonb_agg(value-'unitCost') from jsonb_array_elements(original->'lines')),'[]'::jsonb)) is distinct from jsonb_set(incoming,'{lines}',coalesce((select jsonb_agg(value-'unitCost') from jsonb_array_elements(incoming->'lines')),'[]'::jsonb)) then raise exception 'No se permite editar movimientos confirmados';end if;
   else
    if coalesce(incoming->>'type','') not in ('Ingreso','Ajuste') or incoming->>'amount' is distinct from '0' or coalesce(incoming->>'payment','')<>'' then raise exception 'El encargado solo puede registrar ingresos y ajustes por esta vía';end if;
    incoming=jsonb_set(incoming,'{lines}',coalesce((select jsonb_agg(value-'unitCost') from jsonb_array_elements(incoming->'lines')),'[]'::jsonb));
    added=added||jsonb_build_array(incoming);
   end if;
  end loop;
  select coalesce(jsonb_agg((n.value-'cost') || case when old.value ? 'cost' then jsonb_build_object('cost',old.value->'cost') else '{}'::jsonb end),'[]'::jsonb) into restored_products from jsonb_array_elements(next_state->'products') n left join lateral (select value from jsonb_array_elements(b.state->'products') where value->>'id'=n.value->>'id') old on true;
  next_state=jsonb_set(jsonb_set(b.state-'undo','{products}',restored_products),'{movements}',added||(b.state->'movements'));
 end if;
 -- El historial confirmado no se borra ni se edita, tampoco por restore/deshacer.
 for oldm in select value from jsonb_array_elements(b.state->'movements') loop
  if not exists(select 1 from jsonb_array_elements(next_state->'movements') x where x.value=oldm) then raise exception 'No se permite borrar o editar movimientos confirmados';end if;
 end loop;
 update public.ts_businesses set state=next_state-'undo',revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'save',jsonb_build_object('before',b.state,'after',next_state-'undo'));
 return public.ts_get();
end $$;

commit;
