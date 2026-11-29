-- Lectura de versión para sincronización automática sin descargar todo el inventario.
begin;
create or replace function public.ts_watch() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('revision',b.revision,'role',m.role) from public.ts_members m join public.ts_businesses b on b.id=m.business_id where m.user_id=auth.uid()
$$;
revoke all on function public.ts_watch() from public,anon;
grant execute on function public.ts_watch() to authenticated;
commit;
