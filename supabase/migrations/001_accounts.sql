-- TiendaStock piloto v1. Ejecutar completo en SQL Editor de un proyecto vacío.
begin;
create table if not exists public.ts_businesses (
 id uuid primary key default gen_random_uuid(), name text not null,
 state jsonb not null default '{"version":1,"products":[],"movements":[]}', revision bigint not null default 0
);
create table if not exists public.ts_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 business_id uuid not null references public.ts_businesses(id),
 role text not null check(role in ('owner','manager','seller'))
);
create table if not exists public.ts_invites (
 token uuid primary key default gen_random_uuid(), business_id uuid not null references public.ts_businesses(id),
 email text not null, role text not null check(role in ('manager','seller')), expires_at timestamptz not null default now()+interval '2 days'
);
create table if not exists public.ts_audit (
 id bigint generated always as identity primary key, business_id uuid not null references public.ts_businesses(id),
 actor uuid not null, action text not null, created_at timestamptz not null default now(), details jsonb not null
);
alter table public.ts_businesses enable row level security;
alter table public.ts_members enable row level security;
alter table public.ts_invites enable row level security;
alter table public.ts_audit enable row level security;
-- Sin acceso directo desde la app: todas las operaciones pasan por funciones autorizadas.
revoke all on public.ts_businesses,public.ts_members,public.ts_invites,public.ts_audit from anon,authenticated;

create or replace function public.ts_validate(s jsonb) returns void language plpgsql set search_path='' as $$
declare p jsonb;
begin
 if s is null or s->>'version' is distinct from '1' or jsonb_typeof(s->'products') is distinct from 'array' or jsonb_typeof(s->'movements') is distinct from 'array' or octet_length(s::text)>4000000 then raise exception 'Estado inválido o superior a 4 MB'; end if;
 for p in select value from jsonb_array_elements(s->'products') loop
  if coalesce(p->>'id','')='' or coalesce(trim(p->>'name'),'')='' or coalesce(trim(p->>'size'),'')='' or coalesce(trim(p->>'color'),'')='' or coalesce(p->>'stock','')!~'^\d+$' or coalesce(p->>'price','')!~'^\d+$' then raise exception 'Producto inválido'; end if;
  if (p->>'stock')::numeric>1000000000 or (p->>'price')::numeric>1000000000000 then raise exception 'Importe o stock excesivo';end if;
  if p->>'cost' is not null and (p->>'cost')!~'^\d+$' then raise exception 'Costo inválido';end if;
  if p->>'wholesalePrice' is not null and ((p->>'wholesalePrice')!~'^\d+$' or (p->>'wholesalePrice')::numeric<=0) then raise exception 'Precio mayorista inválido';end if;
 end loop;
 if (select count(*) from jsonb_array_elements(s->'products'))<>(select count(distinct value->>'id') from jsonb_array_elements(s->'products')) then raise exception 'Productos duplicados';end if;
end $$;

create or replace function public.ts_get() returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members; b public.ts_businesses; data jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();
 if not found then return null; end if;
 select * into b from public.ts_businesses where id=m.business_id;data=b.state-'undo';
 if m.role='seller' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(value-'cost') from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements','[]'::jsonb);end if;
 return jsonb_build_object('id',b.id,'name',b.name,'role',m.role,'revision',b.revision,'state',data);
end $$;

create or replace function public.ts_create(business_name text) returns jsonb language plpgsql security definer set search_path='' as $$
declare bid uuid;
begin
 if auth.uid() is null then raise exception 'Iniciá sesión';end if;
 if length(trim(business_name)) not between 1 and 100 then raise exception 'Nombre inválido';end if;
 insert into public.ts_businesses(name) values(trim(business_name)) returning id into bid;
 insert into public.ts_members(user_id,business_id,role) values(auth.uid(),bid,'owner');
 insert into public.ts_audit(business_id,actor,action,details) values(bid,auth.uid(),'create','{}');
 return public.ts_get();
end $$;

create or replace function public.ts_invite(invite_email text,invite_role text) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.ts_members;t uuid;
begin
 select * into m from public.ts_members where user_id=auth.uid() and role='owner';if not found then raise exception 'Solo el dueño puede invitar';end if;
 if invite_role not in ('manager','seller') or length(trim(invite_email))<3 then raise exception 'Invitación inválida';end if;
 insert into public.ts_invites(business_id,email,role) values(m.business_id,lower(trim(invite_email)),invite_role) returning token into t;
 insert into public.ts_audit(business_id,actor,action,details) values(m.business_id,auth.uid(),'invite',jsonb_build_object('email',lower(trim(invite_email)),'role',invite_role));return t;
end $$;

create or replace function public.ts_join(invite_token uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.ts_invites;e text;
begin
 select email into e from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if e is null then raise exception 'Confirmá tu correo antes de unirte';end if;
 select * into i from public.ts_invites where token=invite_token and expires_at>now() and email=lower(e) for update;
 if not found then raise exception 'Código inválido, vencido o de otro correo';end if;
 insert into public.ts_members(user_id,business_id,role) values(auth.uid(),i.business_id,i.role);
 delete from public.ts_invites where token=i.token;
 insert into public.ts_audit(business_id,actor,action,details) values(i.business_id,auth.uid(),'join','{}');return public.ts_get();
end $$;

create or replace function public.ts_team() returns jsonb language plpgsql security definer set search_path='' as $$
declare bid uuid;
begin
 select business_id into bid from public.ts_members where user_id=auth.uid() and role='owner';if bid is null then raise exception 'Solo el dueño';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'role',m.role)) from public.ts_members m join auth.users u on u.id=m.user_id where m.business_id=bid),'[]'::jsonb);
end $$;
create or replace function public.ts_remove(member_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare bid uuid;
begin
 select business_id into bid from public.ts_members where user_id=auth.uid() and role='owner';if bid is null then raise exception 'Solo el dueño';end if;
 delete from public.ts_members where user_id=member_id and business_id=bid and role<>'owner';
 insert into public.ts_audit(business_id,actor,action,details) values(bid,auth.uid(),'remove',jsonb_build_object('member',member_id));
end $$;

create or replace function public.ts_save(expected_revision bigint,next_state jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members;b public.ts_businesses;oldm jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid() and role in ('owner','manager');if not found then raise exception 'No tenés permiso para modificar inventario';end if;
 select * into b from public.ts_businesses where id=m.business_id for update;
 if expected_revision is distinct from b.revision then raise exception 'El negocio cambió en otro dispositivo. Actualizá y volvé a intentar.';end if;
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
 if exists(select 1 from public.ts_audit where business_id=b.id and action='sale' and details->>'requestId'=request_id::text) then return public.ts_get();end if;
 if expected_revision is distinct from b.revision then raise exception 'Stock o precios cambiaron. Actualizá antes de cobrar.';end if;
 if payment is null or payment not in ('Efectivo','Transferencia','Tarjeta') or request_id is null or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 200 then raise exception 'Venta inválida';end if;
 products=b.state->'products';
 for i in select value from jsonb_array_elements(items) loop
  if coalesce(i->>'qty','')!~'^[1-9]\d*$' then raise exception 'Cantidad inválida';end if;qty=(i->>'qty')::bigint;mode=coalesce(i->>'mode','retail');
  select value into p from jsonb_array_elements(products) where value->>'id'=i->>'id';
  if p is null or coalesce((p->>'archived')::boolean,false) or (p->>'stock')::bigint<qty then raise exception 'Stock insuficiente';end if;
  if exists(select 1 from jsonb_array_elements(lines) where value->>'id'=p->>'id') then raise exception 'Variante repetida';end if;
  if mode='wholesale' then price=(p->>'wholesalePrice')::bigint; if price is null or price<=0 then raise exception 'Sin precio mayorista';end if;
  elsif mode='retail' then price=(p->>'price')::bigint;else raise exception 'Tipo de precio inválido';end if;
  total=total+price*qty;if total>9007199254740991 then raise exception 'Total excesivo';end if;
  lines=lines||jsonb_build_array(jsonb_build_object('id',p->>'id','delta',-qty,'unitPrice',price,'unitCost',p->'cost','priceMode',mode,'title',(p->>'name')||' · '||(p->>'size')||' · '||(p->>'color')));
  select jsonb_agg(case when value->>'id'=p->>'id' then jsonb_set(value,'{stock}',to_jsonb((p->>'stock')::bigint-qty)) else value end) into products from jsonb_array_elements(products);
 end loop;
 movement=jsonb_build_object('id',request_id::text,'date',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'type','Venta','lines',lines,'amount',total,'payment',payment,'note','Venta con carrito','actor',auth.uid());
 update public.ts_businesses set state=jsonb_build_object('version',1,'products',products,'movements',jsonb_build_array(movement)||(b.state->'movements')),revision=revision+1 where id=b.id;
 insert into public.ts_audit(business_id,actor,action,details) values(b.id,auth.uid(),'sale',jsonb_build_object('requestId',request_id,'movement',movement));return public.ts_get();
end $$;

revoke all on function public.ts_validate(jsonb) from public,anon,authenticated;
revoke all on function public.ts_get(),public.ts_create(text),public.ts_invite(text,text),public.ts_join(uuid),public.ts_team(),public.ts_remove(uuid),public.ts_save(bigint,jsonb),public.ts_sell(bigint,jsonb,text,uuid) from public,anon;
grant execute on function public.ts_get(),public.ts_create(text),public.ts_invite(text,text),public.ts_join(uuid),public.ts_team(),public.ts_remove(uuid),public.ts_save(bigint,jsonb),public.ts_sell(bigint,jsonb,text,uuid) to authenticated;
commit;
