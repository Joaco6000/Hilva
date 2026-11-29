begin;
create or replace function public.ts_number(v jsonb,lo numeric,hi numeric) returns boolean language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(v)='number' and v::text ~ '^-?[0-9]{1,16}$' and (v::text)::numeric between lo and hi,false)
$$;
create or replace function public.ts_validate(s jsonb) returns void language plpgsql set search_path='' as $$
declare p jsonb;m jsonb;l jsonb;
begin
 if s is null or s->>'version' is distinct from '1' or jsonb_typeof(s->'products') is distinct from 'array' or jsonb_typeof(s->'movements') is distinct from 'array' or octet_length(s::text)>4000000 then raise exception 'Datos inválidos o superiores a 4 MB';end if;
 if jsonb_array_length(s->'products')>2000 or jsonb_array_length(s->'movements')>20000 then raise exception 'Máximo de 2000 variantes y 20000 movimientos por negocio';end if;
 for p in select value from jsonb_array_elements(s->'products') loop
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p->'id') is distinct from 'string' or coalesce(length(p->>'id'),0) not between 1 and 128 or coalesce(length(trim(p->>'name')),0) not between 1 and 150 or coalesce(length(trim(p->>'size')),0) not between 1 and 30 or coalesce(length(trim(p->>'color')),0) not between 1 and 60 or not public.ts_number(p->'stock',0,1000000) or not public.ts_number(p->'price',0,1000000000000) then raise exception 'Producto inválido';end if;
  if (p->>'cost' is not null and not public.ts_number(p->'cost',0,1000000000000)) or (p->>'wholesalePrice' is not null and not public.ts_number(p->'wholesalePrice',1,1000000000000)) then raise exception 'Costo/precio inválido';end if;
  if p->>'photo' is not null and p->>'photo'<>'' and (length(p->>'photo')>100000 or p->>'photo'!~'^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$') then raise exception 'Foto inválida o superior a 100 KB';end if;
  if p ? 'archived' and jsonb_typeof(p->'archived')<>'boolean' then raise exception 'Estado de archivo inválido';end if;
  if p ? 'minimum' and not public.ts_number(p->'minimum',0,1000000) then raise exception 'Alerta de stock inválida';end if;
 end loop;
 if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(s->'products')) then raise exception 'Productos duplicados';end if;
 if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(s->'movements')) then raise exception 'Movimientos duplicados';end if;
 for m in select value from jsonb_array_elements(s->'movements') loop
  if jsonb_typeof(m) is distinct from 'object' or jsonb_typeof(m->'id') is distinct from 'string' or coalesce(length(m->>'id'),0) not between 1 and 128 or coalesce(m->>'type','') not in ('Ingreso','Ajuste','Venta','Devolución','Cambio','Anulación','Gasto','Configuración de caja') or jsonb_typeof(m->'lines') is distinct from 'array' or not public.ts_number(m->'amount',-9007199254740991,9007199254740991) or jsonb_typeof(m->'note') is distinct from 'string' or length(m->>'note')>500 or coalesce(m->>'payment','?') not in ('','Efectivo','Transferencia','Tarjeta') then raise exception 'Movimiento inválido';end if;
  if coalesce(m->>'date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T' or length(m->>'date')>40 then raise exception 'Fecha inválida';end if;
  perform (m->>'date')::timestamptz;
  if jsonb_array_length(m->'lines')>200 then raise exception 'Máximo 200 líneas por movimiento';end if;
  for l in select value from jsonb_array_elements(m->'lines') loop
   if not exists(select 1 from jsonb_array_elements(s->'products') prod where prod->>'id'=l->>'id') or not public.ts_number(l->'delta',-1000000,1000000) or (l->>'unitPrice' is not null and not public.ts_number(l->'unitPrice',0,1000000000000)) or (l->>'unitCost' is not null and not public.ts_number(l->'unitCost',0,1000000000000)) or coalesce(length(l->>'title'),0)>300 then raise exception 'Línea inválida';end if;
  end loop;
  if m->>'type'='Gasto' and ((m->>'amount')::numeric>=0 or jsonb_array_length(m->'lines')<>0 or trim(m->>'note')='' or m->>'payment'='') then raise exception 'Gasto inválido';end if;
  if m->>'type'='Configuración de caja' and (not public.ts_number(m->'opening',0,9007199254740991) or not public.ts_number(m->'reserve',0,9007199254740991) or m->>'amount'<>'0' or jsonb_array_length(m->'lines')<>0) then raise exception 'Caja inválida';end if;
 end loop;
end $$;
revoke all on function public.ts_number(jsonb,numeric,numeric) from public,anon,authenticated;
create or replace function public.ts_save(expected_revision bigint,next_state jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;oldm jsonb; incoming jsonb; original jsonb; added jsonb; restored_products jsonb; delta_sum numeric; old_stock numeric;
begin
 select * into m from public.ts_members where user_id=auth.uid() and role in ('owner','manager');if not found then raise exception 'No tenés permiso para modificar inventario';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 select * into m from public.ts_members where user_id=auth.uid() and business_id=b.id and role in ('owner','manager');if not found then raise exception 'Acceso revocado';end if;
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
    incoming=incoming||jsonb_build_object('actor',auth.uid(),'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
    added=added||jsonb_build_array(incoming);
   end if;
  end loop;
  select coalesce(jsonb_agg((n.value-'cost') || case when old.value ? 'cost' then jsonb_build_object('cost',old.value->'cost') else '{}'::jsonb end),'[]'::jsonb) into restored_products from jsonb_array_elements(next_state->'products') n left join lateral (select value from jsonb_array_elements(b.state->'products') where value->>'id'=n.value->>'id') old on true;
  for incoming in select value from jsonb_array_elements(restored_products) loop
   select (value->>'stock')::numeric into old_stock from jsonb_array_elements(b.state->'products') where value->>'id'=incoming->>'id';
   select coalesce(sum((l->>'delta')::numeric),0) into delta_sum from jsonb_array_elements(added) mov cross join lateral jsonb_array_elements(mov->'lines') l where l->>'id'=incoming->>'id';
   if (incoming->>'stock')::numeric<>coalesce(old_stock,0)+delta_sum then raise exception 'Todo cambio de stock debe tener su ingreso o ajuste';end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(b.state->'products') old where not exists(select 1 from jsonb_array_elements(restored_products) n where n->>'id'=old->>'id')) then raise exception 'Archivá los productos en lugar de borrarlos';end if;
  next_state=jsonb_set(jsonb_set(b.state-'undo','{products}',restored_products),'{movements}',added||(b.state->'movements'));
 end if;
 if m.role='owner' and jsonb_array_length(b.state->'movements')>0 then
  if exists(select 1 from jsonb_array_elements(next_state->'movements') n where not exists(select 1 from jsonb_array_elements(b.state->'movements') o where o->>'id'=n->>'id') and n->>'type' in ('Venta','Anulación','Cambio')) then raise exception 'Usá las operaciones autorizadas de venta y anulación';end if;
  next_state=jsonb_set(next_state,'{movements}',coalesce((select jsonb_agg(case when exists(select 1 from jsonb_array_elements(b.state->'movements') o where o->>'id'=n->>'id') then n else n||jsonb_build_object('actor',auth.uid(),'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) end) from jsonb_array_elements(next_state->'movements') n),'[]'::jsonb));
 end if;
 perform public.ts_validate(next_state);
 -- El historial confirmado no se borra ni se edita, tampoco por restore/deshacer.
 for oldm in select value from jsonb_array_elements(b.state->'movements') loop
  if not exists(select 1 from jsonb_array_elements(next_state->'movements') x where x.value=oldm) then raise exception 'No se permite borrar o editar movimientos confirmados';end if;
 end loop;
 update public.ts_businesses set state=next_state-'undo',revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'save',jsonb_build_object('before',b.state,'after',next_state-'undo'));
 return public.ts_get();
end $$;

create or replace function public.ts_sell(expected_revision bigint,items jsonb,payment text,request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;i jsonb;p jsonb;products jsonb;lines jsonb='[]';qty bigint;price bigint;total bigint=0;mode text;movement jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();if not found then raise exception 'No pertenecés a este negocio';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 select * into m from public.ts_members where user_id=auth.uid() and business_id=b.id;if not found then raise exception 'Acceso revocado';end if;
 if exists(select 1 from jsonb_array_elements(b.state->'movements') where value->>'id'=request_id::text) then
  if not exists(select 1 from public.ts_audit where business_id=b.id and actor=auth.uid() and action='sale' and details->>'requestId'=request_id::text and details->'items'=items and details->>'payment'=payment) then raise exception 'El identificador de venta ya fue utilizado';end if;
  return public.ts_get();
 end if;
 if expected_revision is distinct from b.revision then raise exception 'Stock o precios cambiaron. Actualizá antes de cobrar.';end if;
 if payment is null or payment not in ('Efectivo','Transferencia','Tarjeta') or request_id is null or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 200 then raise exception 'Venta inválida';end if;
 products=b.state->'products';
 for i in select value from jsonb_array_elements(items) loop
  if coalesce(i->>'qty','')!~'^[1-9]\d*$' then raise exception 'Cantidad inválida';end if;qty=(i->>'qty')::bigint;if qty>1000000 then raise exception 'Cantidad excesiva';end if;mode=coalesce(i->>'mode','retail');
  select value into p from jsonb_array_elements(products) where value->>'id'=i->>'id';
  if p is null or coalesce((p->>'archived')::boolean,false) or (p->>'stock')::bigint<qty then raise exception 'Stock insuficiente';end if;
  if exists(select 1 from jsonb_array_elements(lines) where value->>'id'=p->>'id') then raise exception 'Variante repetida';end if;
  if mode='wholesale' then price=(p->>'wholesalePrice')::bigint; if price is null or price<=0 then raise exception 'Sin precio mayorista';end if;
  elsif mode='retail' then price=(p->>'price')::bigint;else raise exception 'Tipo de precio inválido';end if;
  if price::numeric*qty>9007199254740991 then raise exception 'Total excesivo';end if;total=total+price*qty;if total>9007199254740991 then raise exception 'Total excesivo';end if;
  lines=lines||jsonb_build_array(jsonb_build_object('id',p->>'id','delta',-qty,'unitPrice',price,'unitCost',p->'cost','priceMode',mode,'title',(p->>'name')||' · '||(p->>'size')||' · '||(p->>'color')));
  select jsonb_agg(case when value->>'id'=p->>'id' then jsonb_set(value,'{stock}',to_jsonb((p->>'stock')::bigint-qty)) else value end) into products from jsonb_array_elements(products);
 end loop;
 movement=jsonb_build_object('id',request_id::text,'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'type','Venta','lines',lines,'amount',total,'payment',payment,'note','Venta con carrito','actor',auth.uid());
 update public.ts_businesses set state=jsonb_set(jsonb_set(b.state-'undo','{products}',products),'{movements}',jsonb_build_array(movement)||(b.state->'movements')),revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'sale',jsonb_build_object('requestId',request_id,'movement',movement,'items',items,'payment',payment));return public.ts_get();
end $$;

create or replace function public.ts_cancel(sale_id text,reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;sale jsonb;movement jsonb;products jsonb;lines jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();if not found then raise exception 'Sin acceso al negocio';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 select * into m from public.ts_members where user_id=auth.uid() and business_id=b.id;if not found then raise exception 'Acceso revocado';end if;
 select value into sale from jsonb_array_elements(b.state->'movements') where value->>'id'=sale_id and value->>'type'='Venta';
 if sale is null then raise exception 'Venta inexistente';end if;
 if m.role='seller' and sale->>'actor' is distinct from auth.uid()::text then raise exception 'Solo podés anular tus propias ventas';end if;
 if coalesce(length(trim(reason)),0) not between 3 and 500 then raise exception 'Ingresá el motivo de anulación (3 a 500 caracteres)';end if;
 if exists(select 1 from jsonb_array_elements(b.state->'movements') where value->>'type'='Anulación' and value->>'saleId'=sale_id) then return public.ts_get();end if;
 if exists(select 1 from jsonb_array_elements(b.state->'movements') where value->>'saleId'=sale_id) then raise exception 'Esta venta ya tiene devoluciones. Revisala con el dueño.';end if;
 select jsonb_agg(jsonb_set(value,'{delta}',to_jsonb(-(value->>'delta')::bigint))) into lines from jsonb_array_elements(sale->'lines');
 select jsonb_agg(jsonb_set(p.value,'{stock}',to_jsonb((p.value->>'stock')::bigint+coalesce((select sum((l.value->>'delta')::bigint) from jsonb_array_elements(lines) l where l.value->>'id'=p.value->>'id'),0)::bigint))) into products from jsonb_array_elements(b.state->'products') p;
 movement=jsonb_build_object('id',gen_random_uuid()::text,'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'type','Anulación','lines',lines,'amount',-(sale->>'amount')::bigint,'payment',sale->>'payment','note',trim(reason),'saleId',sale_id,'actor',auth.uid());
 update public.ts_businesses set state=jsonb_set(jsonb_set(b.state-'undo','{products}',products),'{movements}',jsonb_build_array(movement)||(b.state->'movements')),revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'cancel',movement);return public.ts_get();
end $$;
create or replace function public.ts_validate_write() returns trigger language plpgsql security definer set search_path='' as $$
begin perform public.ts_validate(new.state);return new;end $$;
drop trigger if exists ts_validate_write on public.ts_businesses;
create trigger ts_validate_write before insert or update of state on public.ts_businesses for each row execute function public.ts_validate_write();
revoke all on function public.ts_validate_write() from public,anon,authenticated;

create or replace function public.ts_public_product(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) from jsonb_each(p) where key in ('id','name','size','color','stock','price','wholesalePrice','photo','minimum','archived')
$$;
revoke all on function public.ts_public_product(jsonb) from public,anon,authenticated;
create or replace function public.ts_get() returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members; b public.ts_businesses; data jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();
 if not found then return null; end if;
 select * into b from public.ts_businesses where id=m.business_id;data=b.state-'undo';
 if m.role='manager' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(public.ts_public_product(value)) from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements',coalesce((select jsonb_agg(jsonb_set(v.value,'{lines}',coalesce((select jsonb_agg(l.value-'unitCost') from jsonb_array_elements(v.value->'lines') l),'[]'::jsonb))) from jsonb_array_elements(data->'movements') v where v.value->>'type' in ('Venta','Anulación','Devolución','Ingreso','Ajuste','Cambio')),'[]'::jsonb));end if;
 if m.role='seller' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(public.ts_public_product(value)) from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements',coalesce((select jsonb_agg(jsonb_set(v.value,'{lines}',coalesce((select jsonb_agg(l.value-'unitCost') from jsonb_array_elements(v.value->'lines') l),'[]'::jsonb))) from jsonb_array_elements(data->'movements') v where (v.value->>'type'='Venta' and v.value->>'actor'=auth.uid()::text) or (v.value->>'type'='Anulación' and exists(select 1 from jsonb_array_elements(data->'movements') orig where orig.value->>'id'=v.value->>'saleId' and orig.value->>'actor'=auth.uid()::text))),'[]'::jsonb));end if;
 return jsonb_build_object('id',b.id,'name',b.name,'role',m.role,'revision',b.revision,'state',data);
end $$;

commit;
