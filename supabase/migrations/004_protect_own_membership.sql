begin;
create or replace function public.ts_set_role(member_id uuid,new_role text) returns void language plpgsql security definer set search_path='' as $$
declare bid uuid;old_role text;
begin
 if member_id=auth.uid() then raise exception 'No podés cambiar tus propios permisos ni quitarte del negocio';end if;
 select business_id into bid from public.ts_members where user_id=auth.uid();if bid is null then raise exception 'Sin acceso';end if;
 perform 1 from public.ts_businesses where id=bid for update;
 if not exists(select 1 from public.ts_members where user_id=auth.uid() and business_id=bid and role='owner') then raise exception 'Solo un dueño puede cambiar permisos';end if;
 if new_role is null or new_role not in ('owner','manager','seller') then raise exception 'Rol inválido';end if;
 select role into old_role from public.ts_members where user_id=member_id and business_id=bid;
 if old_role is null then raise exception 'Usuario ajeno al negocio';end if;
 if old_role='owner' and new_role<>'owner' and (select count(*) from public.ts_members where business_id=bid and role='owner')<=1 then raise exception 'El negocio debe conservar al menos un dueño';end if;
 update public.ts_members set role=new_role where user_id=member_id and business_id=bid;
 insert into public.ts_audit(business_id,actor,action,details) values(bid,auth.uid(),'role',jsonb_build_object('member',member_id,'previous',old_role,'role',new_role));
end $$;

create or replace function public.ts_remove(member_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare bid uuid;old_role text;
begin
 if member_id=auth.uid() then raise exception 'No podés cambiar tus propios permisos ni quitarte del negocio';end if;
 select business_id into bid from public.ts_members where user_id=auth.uid();if bid is null then raise exception 'Sin acceso';end if;
 perform 1 from public.ts_businesses where id=bid for update;
 if not exists(select 1 from public.ts_members where user_id=auth.uid() and business_id=bid and role='owner') then raise exception 'Solo un dueño puede quitar acceso';end if;
 select role into old_role from public.ts_members where user_id=member_id and business_id=bid;
 if old_role is null then raise exception 'Usuario ajeno al negocio';end if;
 if old_role='owner' and (select count(*) from public.ts_members where business_id=bid and role='owner')<=1 then raise exception 'No se puede quitar al último dueño';end if;
 delete from public.ts_members where user_id=member_id and business_id=bid;
 insert into public.ts_audit(business_id,actor,action,details) values(bid,auth.uid(),'remove',jsonb_build_object('member',member_id));
end $$;
revoke all on function public.ts_set_role(uuid,text) from public,anon;
grant execute on function public.ts_set_role(uuid,text) to authenticated;
commit;
