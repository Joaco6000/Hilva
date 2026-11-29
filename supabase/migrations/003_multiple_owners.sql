begin;
alter table public.ts_invites drop constraint if exists ts_invites_role_check;
alter table public.ts_invites add constraint ts_invites_role_check check(role in ('owner','manager','seller'));

create or replace function public.ts_invite(invite_email text,invite_role text) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.ts_members;t uuid;
begin
 select * into m from public.ts_members where user_id=auth.uid() and role='owner';if not found then raise exception 'Solo el dueño puede invitar';end if;
 if invite_role is null or invite_role not in ('owner','manager','seller') or coalesce(length(trim(invite_email)),0)<3 then raise exception 'Invitación inválida';end if;
 insert into public.ts_invites(business_id,email,role) values(m.business_id,lower(trim(invite_email)),invite_role) returning token into t;
 insert into public.ts_audit(business_id,actor,action,details) values(m.business_id,auth.uid(),'invite',jsonb_build_object('email',lower(trim(invite_email)),'role',invite_role));return t;
end $$;

create or replace function public.ts_set_role(member_id uuid,new_role text) returns void language plpgsql security definer set search_path='' as $$
declare bid uuid;old_role text;
begin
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
