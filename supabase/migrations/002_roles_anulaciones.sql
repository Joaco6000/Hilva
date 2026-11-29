begin;
create or replace function public.ts_get() returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members; b public.ts_businesses; data jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();
 if not found then return null; end if;
 select * into b from public.ts_businesses where id=m.business_id;data=b.state-'undo';
 if m.role='seller' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(value-'cost') from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements',coalesce((select jsonb_agg(jsonb_set(v.value,'{lines}',coalesce((select jsonb_agg(l.value-'unitCost') from jsonb_array_elements(v.value->'lines') l),'[]'::jsonb))) from jsonb_array_elements(data->'movements') v where (v.value->>'type'='Venta' and v.value->>'actor'=auth.uid()::text) or (v.value->>'type'='Anulación' and exists(select 1 from jsonb_array_elements(data->'movements') orig where orig.value->>'id'=v.value->>'saleId' and orig.value->>'actor'=auth.uid()::text))),'[]'::jsonb));end if;
 return jsonb_build_object('id',b.id,'name',b.name,'role',m.role,'revision',b.revision,'state',data);
end $$;

create or replace function public.ts_save(expected_revision bigint,next_state jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;oldm jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid() and role in ('owner','manager');if not found then raise exception 'No tenés permiso para modificar inventario';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 if expected_revision is distinct from b.revision then raise exception 'El negocio cambió en otro dispositivo. Actualizá y volvé a intentar.';end if;
 perform public.ts_validate(next_state);
 if m.role='manager' then
  for oldm in select value from jsonb_array_elements(next_state->'movements') loop
   if not exists(select 1 from jsonb_array_elements(b.state->'movements') x where x.value=oldm) and (coalesce(oldm->>'type','') not in ('Ingreso','Ajuste') or oldm->>'amount' is distinct from '0' or coalesce(oldm->>'payment','')<>'') then raise exception 'El encargado solo puede registrar ingresos y ajustes por esta vía';end if;
  end loop;
 end if;
 -- El historial confirmado no se borra ni se edita, tampoco por restore/deshacer.
 for oldm in select value from jsonb_array_elements(b.state->'movements') loop
  if not exists(select 1 from jsonb_array_elements(next_state->'movements') x where x.value=oldm) then raise exception 'No se permite borrar o editar movimientos confirmados';end if;
 end loop;
 update public.ts_businesses set state=next_state-'undo',revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'save',jsonb_build_object('before',b.state,'after',next_state-'undo'));
 return public.ts_get();
end $$;

create or replace function public.ts_cancel(sale_id text,reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;sale jsonb;movement jsonb;products jsonb;lines jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();if not found then raise exception 'Sin acceso al negocio';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 select value into sale from jsonb_array_elements(b.state->'movements') where value->>'id'=sale_id and value->>'type'='Venta';
 if sale is null then raise exception 'Venta inexistente';end if;
 if m.role='seller' and sale->>'actor' is distinct from auth.uid()::text then raise exception 'Solo podés anular tus propias ventas';end if;
 if coalesce(length(trim(reason)),0) not between 3 and 500 then raise exception 'Ingresá el motivo de anulación (3 a 500 caracteres)';end if;
 if exists(select 1 from jsonb_array_elements(b.state->'movements') where value->>'type'='Anulación' and value->>'saleId'=sale_id) then return public.ts_get();end if;
 if exists(select 1 from jsonb_array_elements(b.state->'movements') where value->>'saleId'=sale_id) then raise exception 'Esta venta ya tiene devoluciones. Revisala con el dueño.';end if;
 select jsonb_agg(jsonb_set(value,'{delta}',to_jsonb(-(value->>'delta')::bigint))) into lines from jsonb_array_elements(sale->'lines');
 select jsonb_agg(jsonb_set(p.value,'{stock}',to_jsonb((p.value->>'stock')::bigint+coalesce((select sum((l.value->>'delta')::bigint) from jsonb_array_elements(lines) l where l.value->>'id'=p.value->>'id'),0)::bigint))) into products from jsonb_array_elements(b.state->'products') p;
 movement=jsonb_build_object('id',gen_random_uuid()::text,'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'type','Anulación','lines',lines,'amount',-(sale->>'amount')::bigint,'payment',sale->>'payment','note',trim(reason),'saleId',sale_id,'actor',auth.uid());
 update public.ts_businesses set state=jsonb_build_object('version',1,'products',products,'movements',jsonb_build_array(movement)||(b.state->'movements')),revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'cancel',movement);return public.ts_get();
end $$;
revoke all on function public.ts_cancel(text,text) from public,anon;
grant execute on function public.ts_cancel(text,text) to authenticated;

commit;
