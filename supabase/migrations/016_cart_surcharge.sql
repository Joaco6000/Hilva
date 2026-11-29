-- 016: carrito mixto y recargo porcentual. Aplicar después de 013; no requiere 014 ni 015.
begin;
create or replace function public.ts_sell_amount(expected_revision bigint,items jsonb,payment text,request_id uuid,seller_id uuid,surcharge_percent numeric) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;i jsonb;p jsonb;products jsonb;lines jsonb='[]';qty bigint;price bigint;total bigint=0;mode text;movement jsonb;attributed uuid;seller_name text;variant jsonb;variant_id text;sale_size text;sale_color text;surcharge bigint;
begin
 select * into m from public.ts_members where user_id=auth.uid();if not found then raise exception 'No pertenecés a este negocio';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 select * into m from public.ts_members where user_id=auth.uid() and business_id=b.id;if not found then raise exception 'Acceso revocado';end if;
 attributed=coalesce(seller_id,auth.uid());
 if attributed<>auth.uid() and m.role not in ('owner','manager') then raise exception 'Solo dueño o encargado pueden atribuir ventas a otra persona';end if;
 select display_name into seller_name from public.ts_members where user_id=attributed and business_id=b.id;if not found then raise exception 'La persona no pertenece a este negocio';end if;
 if exists(select 1 from jsonb_array_elements(b.state->'movements') where value->>'id'=request_id::text) then
  if not exists(select 1 from public.ts_audit where business_id=b.id and actor=auth.uid() and action='sale' and details->>'requestId'=request_id::text and details->'items'=items and details->>'payment'=payment and coalesce(details->>'sellerId',actor::text)=attributed::text and coalesce((details->>'surchargePercent')::numeric,0)=surcharge_percent) then raise exception 'El identificador de venta ya fue utilizado';end if;
  return public.ts_get();
 end if;
 if expected_revision is distinct from b.revision then raise exception 'Stock o precios cambiaron. Actualizá antes de cobrar.';end if;
 if surcharge_percent is null or surcharge_percent<0 or surcharge_percent>100 or surcharge_percent<>round(surcharge_percent,2) then raise exception 'Recargo inválido';end if;
 if payment is null or payment not in ('Efectivo','Transferencia','Tarjeta','QR') or request_id is null or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 200 then raise exception 'Venta inválida';end if;
 products=b.state->'products';
 for i in select value from jsonb_array_elements(items) loop
  if coalesce(i->>'qty','')!~'^[1-9]\d*$' then raise exception 'Cantidad inválida';end if;qty=(i->>'qty')::bigint;if qty>1000000 then raise exception 'Cantidad excesiva';end if;mode=coalesce(i->>'mode','retail');
  select value into p from jsonb_array_elements(products) where value->>'id'=i->>'id';
  if i ? 'unique' then
   if jsonb_typeof(i->'unique') is distinct from 'object' or qty<>1 or mode<>'retail' or p is null or coalesce((p->>'archived')::boolean,false) then raise exception 'Talle único inválido';end if;
   sale_size=trim(coalesce(i->'unique'->>'size',''));sale_color=trim(coalesce(i->'unique'->>'color',''));
   if length(sale_size) not between 1 and 20 or length(sale_color) not between 1 and 40 then raise exception 'Talle o color inválido';end if;
   price=(p->>'price')::bigint;total=total+price;if total>9007199254740991 then raise exception 'Total excesivo';end if;
   variant_id=gen_random_uuid()::text;
   variant=jsonb_build_object('id',variant_id,'name',p->>'name','size',sale_size,'color',sale_color,'stock',0,'price',p->'price','archived',true,'minimum',coalesce(p->'minimum','2'::jsonb));
   if p ? 'cost' then variant=variant||jsonb_build_object('cost',p->'cost');end if;
   if p ? 'wholesalePrice' then variant=variant||jsonb_build_object('wholesalePrice',p->'wholesalePrice');end if;
   if p ? 'photo' then variant=variant||jsonb_build_object('photo',p->'photo');end if;
   products=products||jsonb_build_array(variant);
   lines=lines||jsonb_build_array(jsonb_build_object('id',variant_id,'delta',-1,'unitPrice',price,'unitCost',p->'cost','priceMode','retail','title',(p->>'name')||' · '||sale_size||' · '||sale_color));
   continue;
  end if;
  if p is null or coalesce((p->>'archived')::boolean,false) or (p->>'stock')::bigint<qty then raise exception 'Stock insuficiente';end if;
  if exists(select 1 from jsonb_array_elements(lines) where value->>'id'=p->>'id') then raise exception 'Variante repetida';end if;
  if mode='wholesale' then price=(p->>'wholesalePrice')::bigint; if price is null or price<=0 then raise exception 'Sin precio mayorista';end if;
  elsif mode='retail' then price=(p->>'price')::bigint;else raise exception 'Tipo de precio inválido';end if;
  if price::numeric*qty>9007199254740991 then raise exception 'Total excesivo';end if;total=total+price*qty;if total>9007199254740991 then raise exception 'Total excesivo';end if;
  lines=lines||jsonb_build_array(jsonb_build_object('id',p->>'id','delta',-qty,'unitPrice',price,'unitCost',p->'cost','priceMode',mode,'title',(p->>'name')||' · '||(p->>'size')||' · '||(p->>'color')));
  select jsonb_agg(case when value->>'id'=p->>'id' then jsonb_set(value,'{stock}',to_jsonb((p->>'stock')::bigint-qty)) else value end) into products from jsonb_array_elements(products);
 end loop;
 surcharge=round(total::numeric*surcharge_percent/100)::bigint;
 if total::numeric+surcharge>9007199254740991 then raise exception 'Total excesivo';end if;
 movement=jsonb_build_object('id',request_id::text,'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'type','Venta','lines',lines,'amount',total+surcharge,'surcharge',surcharge,'surchargePercent',surcharge_percent,'payment',payment,'note','Venta con carrito','actor',auth.uid(),'sellerId',attributed,'sellerName',coalesce(nullif(seller_name,''),'Integrante del equipo'));
 perform public.ts_validate(jsonb_set(jsonb_set(b.state-'undo','{products}',products),'{movements}',jsonb_build_array(movement)||(b.state->'movements')));
 update public.ts_businesses set state=jsonb_set(jsonb_set(b.state-'undo','{products}',products),'{movements}',jsonb_build_array(movement)||(b.state->'movements')),revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'sale',jsonb_build_object('requestId',request_id,'movement',movement,'items',items,'payment',payment,'sellerId',attributed,'surchargePercent',surcharge_percent));return public.ts_get();
end $$;

revoke all on function public.ts_sell_amount(bigint,jsonb,text,uuid,uuid,numeric) from public,anon;
grant execute on function public.ts_sell_amount(bigint,jsonb,text,uuid,uuid,numeric) to authenticated;
commit;
