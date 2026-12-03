-- Group identity preserves existing per-seller read contracts and historical snapshots.
alter table public.category_seller_considerations add column if not exists group_id uuid;
create index if not exists category_seller_considerations_group_idx on public.category_seller_considerations(group_id) where group_id is not null;
create or replace function public.admin_save_seller_consideration_group(
 p_members jsonb,p_original jsonb,p_group_id uuid,p_reason text,p_metric_rules jsonb,p_gate_rules jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare
 v_member record;
 v_group uuid:=coalesce(p_group_id,gen_random_uuid());
 v_existing uuid;
 v_found boolean;
begin
 if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role='admin') then
 raise exception 'Solo administradores activos pueden editar consideraciones' using errcode='42501'; end if;
 if jsonb_typeof(p_members) is distinct from 'array' or jsonb_typeof(p_original) is distinct from 'array' then raise exception 'Selección inválida'; end if;
 if jsonb_array_length(p_members)=0 then raise exception 'Seleccioná al menos un vendedor'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('category_seller_consideration_group'));
 if p_group_id is not null and exists(
 select 1 from public.category_seller_considerations c where c.group_id=p_group_id and not exists(
 select 1 from jsonb_to_recordset(p_original) as o("branchKey" text,"sellerId" integer) where o."branchKey"=c.branch_key and o."sellerId"=c.seller_id)
 ) then raise exception 'El grupo cambió. Volvé a abrirlo'; end if;
 if p_group_id is null and jsonb_array_length(p_original)>1 then raise exception 'Grupo inválido'; end if;
 for v_member in select * from jsonb_to_recordset(p_original) as o("branchKey" text,"sellerId" integer) loop
 select c.group_id into v_existing from public.category_seller_considerations c where c.branch_key=v_member."branchKey" and c.seller_id=v_member."sellerId" for update;
 if not found or v_existing is distinct from p_group_id then raise exception 'La consideración cambió. Volvé a abrirla'; end if;
 end loop;
 if exists(select 1 from jsonb_to_recordset(p_members) as m("branchKey" text,"sellerId" integer) where m."branchKey" not in ('corrientes_masivos','corrientes_refrigerados','chaco','misiones','obera') or m."branchKey" is null or m."sellerId" is null or m."sellerId"<=0) then raise exception 'Vendedor inválido'; end if;
 if (select count(distinct (m."branchKey"='corrientes_refrigerados')) from jsonb_to_recordset(p_members) as m("branchKey" text,"sellerId" integer))>1 then raise exception 'No se pueden mezclar escalas generales y refrigerados'; end if;
 for v_member in select distinct * from jsonb_to_recordset(p_members) as m("branchKey" text,"sellerId" integer) loop
 select c.group_id into v_existing from public.category_seller_considerations c where c.branch_key=v_member."branchKey" and c.seller_id=v_member."sellerId" for update;
 v_found:=found;
 if v_found and not exists(select 1 from jsonb_to_recordset(p_original) as o("branchKey" text,"sellerId" integer) where o."branchKey"=v_member."branchKey" and o."sellerId"=v_member."sellerId") then raise exception 'Un vendedor ya tiene otra consideración'; end if;
 perform public.admin_save_seller_consideration(v_member."branchKey",v_member."sellerId",p_reason,p_metric_rules,p_gate_rules);
 update public.category_seller_considerations set group_id=v_group where branch_key=v_member."branchKey" and seller_id=v_member."sellerId";
 end loop;
 delete from public.category_seller_considerations c using jsonb_to_recordset(p_original) as o("branchKey" text,"sellerId" integer)
 where c.branch_key=o."branchKey" and c.seller_id=o."sellerId" and not exists(select 1 from jsonb_to_recordset(p_members) as m("branchKey" text,"sellerId" integer) where m."branchKey"=c.branch_key and m."sellerId"=c.seller_id);
end; $$;
revoke all on function public.admin_save_seller_consideration_group(jsonb,jsonb,uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.admin_save_seller_consideration_group(jsonb,jsonb,uuid,text,jsonb,jsonb) to authenticated;
