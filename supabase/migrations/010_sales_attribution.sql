begin;
drop function if exists public.ts_sell(bigint,jsonb,text,uuid);
create or replace function public.ts_sell(expected_revision bigint,items jsonb,payment text,request_id uuid,seller_id uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;i jsonb;p jsonb;products jsonb;lines jsonb='[]';qty bigint;price bigint;total bigint=0;mode text;movement jsonb;attributed uuid;seller_name text;
begin
 select * into m from public.ts_members where user_id=auth.uid();if not found then raise exception 'No pertenecés a este negocio';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 select * into m from public.ts_members where user_id=auth.uid() and business_id=b.id;if not found then raise exception 'Acceso revocado';end if;
 attributed=coalesce(seller_id,auth.uid());
 if attributed<>auth.uid() and m.role not in ('owner','manager') then raise exception 'Solo dueño o encargado pueden atribuir ventas a otra persona';end if;
 select display_name into seller_name from public.ts_members where user_id=attributed and business_id=b.id;if not found then raise exception 'La persona no pertenece a este negocio';end if;
 if exists(select 1 from jsonb_array_elements(b.state->'movements') where value->>'id'=request_id::text) then
  if not exists(select 1 from public.ts_audit where business_id=b.id and actor=auth.uid() and action='sale' and details->>'requestId'=request_id::text and details->'items'=items and details->>'payment'=payment and coalesce(details->>'sellerId',actor::text)=attributed::text) then raise exception 'El identificador de venta ya fue utilizado';end if;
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
 movement=jsonb_build_object('id',request_id::text,'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'type','Venta','lines',lines,'amount',total,'payment',payment,'note','Venta con carrito','actor',auth.uid(),'sellerId',attributed,'sellerName',coalesce(nullif(seller_name,''),'Integrante del equipo'));
 update public.ts_businesses set state=jsonb_set(jsonb_set(b.state-'undo','{products}',products),'{movements}',jsonb_build_array(movement)||(b.state->'movements')),revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'sale',jsonb_build_object('requestId',request_id,'movement',movement,'items',items,'payment',payment,'sellerId',attributed));return public.ts_get();
end $$;


revoke all on function public.ts_sell(bigint,jsonb,text,uuid,uuid) from public,anon;
grant execute on function public.ts_sell(bigint,jsonb,text,uuid,uuid) to authenticated;
create or replace function public.ts_sales_people() returns jsonb language plpgsql security definer set search_path='' as $$
declare bid uuid;
begin
 select business_id into bid from public.ts_members where user_id=auth.uid() and role in ('owner','manager');if bid is null then raise exception 'Solo dueño o encargado';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'name',coalesce(nullif(display_name,''),'Sin nombre · '||right(user_id::text,6))) order by display_name,user_id) from public.ts_members where business_id=bid),'[]'::jsonb);
end $$;
create or replace function public.ts_ranking() returns jsonb language plpgsql security definer set search_path='' as $$
declare bid uuid; data jsonb;first_day date=(now() at time zone 'America/Argentina/Buenos_Aires')::date-6;last_day date=(now() at time zone 'America/Argentina/Buenos_Aires')::date; rows jsonb;
begin
 select business_id into bid from public.ts_members where user_id=auth.uid() and role in ('owner','manager');if bid is null then raise exception 'Solo dueño o encargado';end if;
 select state into data from public.ts_businesses where id=bid;
 with sales as (
  select s.value v from jsonb_array_elements(data->'movements') s where s.value->>'type'='Venta' and ((s.value->>'date')::timestamptz at time zone 'America/Argentina/Buenos_Aires')::date between first_day and last_day
  and not exists(select 1 from jsonb_array_elements(data->'movements') c where c->>'type'='Anulación' and c->>'saleId'=s.value->>'id')
 ), net as (
  select coalesce(v->>'sellerId',v->>'actor','unassigned') person,coalesce(v->>'sellerName',v->>'actorName','Sin atribución') label,
   greatest(0,coalesce((select sum(-(l->>'delta')::bigint) from jsonb_array_elements(v->'lines') l),0)-coalesce((select sum((l->>'delta')::bigint) from jsonb_array_elements(data->'movements') r cross join lateral jsonb_array_elements(r->'lines') l where r->>'type'='Devolución' and r->>'saleId'=v->>'id' and (l->>'delta')::bigint>0),0)) units from sales
 ), totals as (select person,max(label) label,sum(units) units from net group by person),
 people as (select coalesce(m.user_id::text,t.person) person,coalesce(nullif(m.display_name,''),t.label,'Sin nombre · '||right(m.user_id::text,6)) name,coalesce(t.units,0) units from (select * from public.ts_members where business_id=bid) m full join totals t on t.person=m.user_id::text)
 select coalesce(jsonb_agg(jsonb_build_object('id',person,'name',name,'units',units,'rank',rank) order by rank,name),'[]'::jsonb) into rows from (select *,dense_rank() over(order by units desc) rank from people) ranked;
 return jsonb_build_object('from',first_day,'to',last_day,'timezone','America/Argentina/Buenos_Aires','rows',rows);
end $$;
revoke all on function public.ts_sales_people(),public.ts_ranking() from public,anon;
grant execute on function public.ts_sales_people(),public.ts_ranking() to authenticated;
commit;
