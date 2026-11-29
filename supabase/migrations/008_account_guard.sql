-- Opcional para otros despliegues; recomendado para este piloto.
-- Impide inflar auth.users con registros ilimitados o metadatos arbitrarios.
begin;
alter table public.ts_limits add column if not exists max_accounts integer not null default 1000;
create or replace function public.ts_guard_account() returns trigger language plpgsql security definer set search_path='' as $$
declare maximum integer; bytes bigint; old_bytes bigint=0;
begin
 bytes=octet_length(coalesce(new.raw_user_meta_data,'{}'::jsonb)::text)+octet_length(coalesce(new.raw_app_meta_data,'{}'::jsonb)::text);
 if tg_op='UPDATE' then old_bytes=octet_length(coalesce(old.raw_user_meta_data,'{}'::jsonb)::text)+octet_length(coalesce(old.raw_app_meta_data,'{}'::jsonb)::text);end if;
 if bytes>16384 and bytes>old_bytes then raise exception 'Metadatos de cuenta superiores a 16 KB';end if;
 if tg_op='INSERT' then
  select max_accounts into maximum from public.ts_limits where id=true for update;
  if (select count(*) from auth.users)>=maximum then raise exception 'Cupo de cuentas del piloto alcanzado. Contactá al administrador.';end if;
 end if;
 return new;
end $$;
drop trigger if exists ts_account_limit on auth.users;
create trigger ts_account_limit before insert or update of raw_user_meta_data,raw_app_meta_data on auth.users for each row execute function public.ts_guard_account();
revoke all on function public.ts_guard_account() from public,anon,authenticated;
commit;
