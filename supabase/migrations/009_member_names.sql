begin;
alter table public.ts_members add column if not exists display_name text not null default '';
create or replace function public.ts_set_my_name(new_name text) returns jsonb language plpgsql security definer set search_path='' as $$
declare bid uuid;
begin
 if new_name is null or length(trim(new_name)) not between 1 and 60 or new_name ~ '[[:cntrl:]]' then raise exception 'Ingresá un nombre de 1 a 60 caracteres';end if;
 select business_id into bid from public.ts_members where user_id=auth.uid();if bid is null then raise exception 'Primero unite a un negocio';end if;
 perform 1 from public.ts_businesses where id=bid for update;
 update public.ts_members set display_name=trim(new_name) where user_id=auth.uid() and business_id=bid;if not found then raise exception 'Acceso revocado';end if;
 insert into public.ts_audit(business_id,actor,action,details) values(bid,auth.uid(),'profile',jsonb_build_object('name',trim(new_name)));
 return public.ts_get();
end $$;
create or replace function public.ts_team() returns jsonb language plpgsql security definer set search_path='' as $$
declare bid uuid;
begin
 select business_id into bid from public.ts_members where user_id=auth.uid() and role='owner';if bid is null then raise exception 'Solo el dueño';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'role',m.role,'name',m.display_name) order by m.display_name,u.email) from public.ts_members m join auth.users u on u.id=m.user_id where m.business_id=bid),'[]'::jsonb);
end $$;
create or replace function public.ts_stamp_actor_name() returns trigger language plpgsql security definer set search_path='' as $$
declare person text;
begin
 select nullif(display_name,'') into person from public.ts_members where user_id=auth.uid() and business_id=new.id;
 if auth.uid() is null then return new;end if;
 new.state=jsonb_set(new.state,'{movements}',coalesce((select jsonb_agg(case when exists(select 1 from jsonb_array_elements(old.state->'movements') o where o->>'id'=m->>'id') then m else m||jsonb_build_object('actor',auth.uid(),'actorName',coalesce(person,'Integrante del equipo')) end) from jsonb_array_elements(new.state->'movements') m),'[]'::jsonb));
 return new;
end $$;
drop trigger if exists ts_stamp_name on public.ts_businesses;
create trigger ts_stamp_name before update of state on public.ts_businesses for each row execute function public.ts_stamp_actor_name();
revoke all on function public.ts_stamp_actor_name() from public,anon,authenticated;
revoke all on function public.ts_set_my_name(text) from public,anon;
grant execute on function public.ts_set_my_name(text) to authenticated;
create or replace function public.ts_get() returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.ts_members; b public.ts_businesses; data jsonb;
begin
 select * into m from public.ts_members where user_id=auth.uid();
 if not found then return null; end if;
 select * into b from public.ts_businesses where id=m.business_id;data=b.state-'undo';
 if m.role='manager' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(public.ts_public_product(value)) from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements',coalesce((select jsonb_agg(jsonb_set(v.value,'{lines}',coalesce((select jsonb_agg(l.value-'unitCost') from jsonb_array_elements(v.value->'lines') l),'[]'::jsonb))) from jsonb_array_elements(data->'movements') v where v.value->>'type' in ('Venta','Anulación','Devolución','Ingreso','Ajuste','Cambio')),'[]'::jsonb));end if;
 if m.role='seller' then data=jsonb_build_object('version',1,'products',coalesce((select jsonb_agg(public.ts_public_product(value)) from jsonb_array_elements(data->'products')),'[]'::jsonb),'movements',coalesce((select jsonb_agg(jsonb_set(v.value,'{lines}',coalesce((select jsonb_agg(l.value-'unitCost') from jsonb_array_elements(v.value->'lines') l),'[]'::jsonb))) from jsonb_array_elements(data->'movements') v where (v.value->>'type'='Venta' and v.value->>'actor'=auth.uid()::text) or (v.value->>'type'='Anulación' and exists(select 1 from jsonb_array_elements(data->'movements') orig where orig.value->>'id'=v.value->>'saleId' and orig.value->>'actor'=auth.uid()::text))),'[]'::jsonb));end if;
 return jsonb_build_object('id',b.id,'name',b.name,'role',m.role,'memberName',m.display_name,'revision',b.revision,'state',data);
end $$;

commit;
