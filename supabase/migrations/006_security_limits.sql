-- Ejecutar después de 001..005. No borra inventario ni auditoría existente.
begin;
create table if not exists public.ts_limits (
 id boolean primary key default true check(id), total_bytes bigint not null default 0,
 max_total_bytes bigint not null default 200000000
);
create table if not exists public.ts_usage (
 business_id uuid primary key references public.ts_businesses(id),
 state_bytes bigint not null default 0, audit_bytes bigint not null default 0,
 audit_count bigint not null default 0, window_start timestamptz not null default now(), writes integer not null default 0
);
create table if not exists public.ts_creators (
 user_id uuid primary key, business_id uuid unique not null references public.ts_businesses(id)
);
alter table public.ts_limits enable row level security;
alter table public.ts_usage enable row level security;
alter table public.ts_creators enable row level security;
revoke all on public.ts_limits,public.ts_usage,public.ts_creators from public,anon,authenticated;
insert into public.ts_usage(business_id,state_bytes,audit_bytes,audit_count)
 select b.id,octet_length(b.state::text),coalesce(sum(octet_length(a.details::text)+256),0),count(a.id)
 from public.ts_businesses b left join public.ts_audit a on a.business_id=b.id group by b.id on conflict do nothing;
insert into public.ts_limits(id,total_bytes) select true,coalesce(sum(state_bytes+audit_bytes),0) from public.ts_usage on conflict do nothing;
insert into public.ts_creators(user_id,business_id)
 select distinct on (actor) actor,business_id from public.ts_audit where action='create' and actor is not null order by actor,created_at,id on conflict do nothing;

create or replace function public.ts_guard_state() returns trigger language plpgsql security definer set search_path='' as $$
declare bytes bigint; previous_bytes bigint=0; used bigint; maximum bigint;
begin
 bytes=octet_length(new.state::text);
 if tg_op='UPDATE' then previous_bytes=octet_length(old.state::text);end if;
 if bytes>4000000 and bytes>previous_bytes then raise exception 'Límite de datos del negocio: 4 MB. Exportá un respaldo y consultá al administrador.';end if;
 if tg_op='INSERT' then
  if auth.uid() is not null then
   if not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then raise exception 'Confirmá tu correo';end if;
   insert into public.ts_creators(user_id,business_id) values(auth.uid(),new.id);
  end if;
 end if;
 select total_bytes,max_total_bytes into used,maximum from public.ts_limits where id=true for update;
 if tg_op='INSERT' and (select count(*) from public.ts_businesses)>100 then raise exception 'Cupo piloto de 100 negocios alcanzado';end if;
 if used+bytes-previous_bytes>maximum and bytes>previous_bytes then raise exception 'El servicio alcanzó su cupo de datos. Contactá al administrador.';end if;
 update public.ts_limits set total_bytes=total_bytes+bytes-previous_bytes where id=true;
 if tg_op='UPDATE' then update public.ts_usage set state_bytes=bytes where business_id=new.id;
 else insert into public.ts_usage(business_id,state_bytes) values(new.id,bytes);end if;
 return new;
end $$;
-- AFTER para que existan las referencias del negocio nuevo; una excepción revierte toda la operación.
drop trigger if exists ts_state_limit on public.ts_businesses;
create trigger ts_state_limit after insert or update of state on public.ts_businesses for each row execute function public.ts_guard_state();

create or replace function public.ts_guard_audit() returns trigger language plpgsql security definer set search_path='' as $$
declare u public.ts_usage; bytes bigint; used bigint; maximum bigint;
begin
 perform 1 from public.ts_businesses where id=new.business_id for update;
 select * into u from public.ts_usage where business_id=new.business_id for update;
 -- Evita multiplicar fotos/inventario en cada entrada de auditoría.
 if new.action='save' then
  new.details=jsonb_build_object('revision',(select revision from public.ts_businesses where id=new.business_id),
   'products',jsonb_array_length(new.details->'after'->'products'),'movements',jsonb_array_length(new.details->'after'->'movements'),
   'changedProducts',coalesce((select jsonb_agg(jsonb_build_object('id',n.value->>'id','beforeStock',o.value->'stock','afterStock',n.value->'stock','beforePrice',o.value->'price','afterPrice',n.value->'price')) from jsonb_array_elements(new.details->'after'->'products') n left join lateral (select value from jsonb_array_elements(new.details->'before'->'products') where value->>'id'=n.value->>'id') o on true where n.value is distinct from o.value),'[]'::jsonb));
 end if;
 bytes=octet_length(new.details::text)+256;
 if bytes>262144 or u.audit_bytes+bytes>16000000 or u.audit_count>=20000 then raise exception 'Límite de auditoría del negocio alcanzado. Contactá al administrador; el historial se conserva.';end if;
 if u.window_start>now()-interval '1 minute' and u.writes>=120 then raise exception 'Demasiadas operaciones. Esperá un minuto.';end if;
 select total_bytes,max_total_bytes into used,maximum from public.ts_limits where id=true for update;
 if used+bytes>maximum then raise exception 'El servicio alcanzó su cupo de datos. Contactá al administrador.';end if;
 update public.ts_usage set audit_bytes=audit_bytes+bytes,audit_count=audit_count+1,writes=case when window_start<=now()-interval '1 minute' then 1 else writes+1 end,window_start=case when window_start<=now()-interval '1 minute' then now() else window_start end where business_id=new.business_id;
 update public.ts_limits set total_bytes=total_bytes+bytes where id=true;
 return new;
end $$;
drop trigger if exists ts_audit_limit on public.ts_audit;
create trigger ts_audit_limit before insert on public.ts_audit for each row execute function public.ts_guard_audit();

create or replace function public.ts_guard_member() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.ts_businesses where id=new.business_id for update;
 if (select count(*) from public.ts_members where business_id=new.business_id)>=20 then raise exception 'Máximo de 20 integrantes por negocio';end if;
 return new;
end $$;
drop trigger if exists ts_member_limit on public.ts_members;
create trigger ts_member_limit before insert on public.ts_members for each row execute function public.ts_guard_member();

create or replace function public.ts_guard_invite() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.ts_businesses where id=new.business_id for update;
 if not exists(select 1 from public.ts_members where user_id=auth.uid() and business_id=new.business_id and role='owner') then raise exception 'Solo un dueño puede invitar';end if;
 if length(new.email)>254 or new.email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Correo inválido';end if;
 delete from public.ts_invites where business_id=new.business_id and (expires_at<now() or email=new.email);
 if (select count(*) from public.ts_invites where business_id=new.business_id)>=20 then raise exception 'Máximo de 20 invitaciones pendientes';end if;
 return new;
end $$;
drop trigger if exists ts_invite_limit on public.ts_invites;
create trigger ts_invite_limit before insert on public.ts_invites for each row execute function public.ts_guard_invite();

create or replace function public.ts_storage_usage() returns jsonb language plpgsql security definer set search_path='' as $$
declare bid uuid;result jsonb;
begin
 select business_id into bid from public.ts_members where user_id=auth.uid();if bid is null then raise exception 'Sin acceso';end if;
 select jsonb_build_object('dataBytes',state_bytes,'dataLimit',4000000,'auditBytes',audit_bytes,'auditLimit',16000000,'membersLimit',20) into result from public.ts_usage where business_id=bid;
 return result;
end $$;
revoke all on function public.ts_guard_state(),public.ts_guard_audit(),public.ts_guard_member(),public.ts_guard_invite() from public,anon,authenticated;
revoke all on function public.ts_storage_usage() from public,anon;
grant execute on function public.ts_storage_usage() to authenticated;
commit;
