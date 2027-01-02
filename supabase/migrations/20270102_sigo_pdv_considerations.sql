-- Independent, audited daily PDV exception. Imported visit counts remain intact.
alter table public.category_sigo_daily
  add column if not exists pdv_considered boolean not null default false;
comment on column public.category_sigo_daily.pdv_considered is 'Consideración administrativa: los PDV sin visitar de ese vendedor/día cuentan como cero en cálculos, sin modificar el dato SIGO original.';

CREATE OR REPLACE FUNCTION public.sigo_update_correction(p_date date, p_branch text, p_force text, p_seller text, p_field text, p_expected text, p_value text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare old_value text; v_seller_id integer; actor_role text; actor_name text;
begin
 select p.role,p.full_name into actor_role,actor_name from public.profiles p
 where p.id=auth.uid() and p.is_active=true;
 if actor_role is null or (actor_role<>'admin' and
 (actor_role not in ('supervisor','jdv') or not public.sigo_allowed_team(p_branch,p_force))) then
 raise exception 'No tenés permisos para modificar estos horarios' using errcode='42501';
 end if;
 if p_field='pdv_considered' and actor_role<>'admin' then
  raise exception 'Solo un administrador puede considerar PDV sin visitar' using errcode='42501';
 end if;
 if p_field not in ('corrected_start','corrected_end','reason','comments','pdv_considered') then
 raise exception 'Campo no editable' using errcode='22023'; end if;
 if p_field in ('corrected_start','corrected_end') and p_value is not null and
 (p_value !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$') then
 raise exception 'Horario inválido' using errcode='22023'; end if;
 if p_field='reason' and p_value is not null and p_value not in ('Vacaciones','Desvinculado','Suspendido','Médico','Duelo','Otro') then
 raise exception 'Motivo inválido' using errcode='22023'; end if;
 if p_field='pdv_considered' and (p_value is null or p_value not in ('true','false') or p_expected is null or p_expected not in ('true','false')) then
  raise exception 'Consideración no válida' using errcode='22023'; end if;
 select case p_field when 'pdv_considered' then pdv_considered::text when 'corrected_start' then corrected_start::text
 when 'corrected_end' then corrected_end::text when 'reason' then reason else comments end
 ,seller_id into old_value,v_seller_id
 from public.category_sigo_daily where visit_date=p_date and branch=p_branch and sales_force=p_force and seller_name=p_seller
 for update;
 if not found then raise exception 'Registro no encontrado' using errcode='P0002'; end if;

 -- PostgreSQL time::text can return HH:MM:SS, identical to values normalized in UI.
 if old_value is distinct from p_expected then return false; end if;
 if old_value is not distinct from p_value then return true; end if;
 update public.category_sigo_daily set
 corrected_start=case when p_field='corrected_start' then p_value::time else corrected_start end,
 corrected_end=case when p_field='corrected_end' then p_value::time else corrected_end end,
 reason=case when p_field='reason' then p_value else reason end,
 comments=case when p_field='comments' then p_value else comments end,
 pdv_considered=case when p_field='pdv_considered' then p_value::boolean else pdv_considered end
 where visit_date=p_date and branch=p_branch and sales_force=p_force and seller_name=p_seller;
 insert into public.category_sigo_edit_log(visit_date,branch,sales_force,seller_name,seller_id,column_name,old_value,new_value,actor_id,actor_name)
 values(p_date,p_branch,p_force,p_seller,v_seller_id,p_field,old_value,p_value,auth.uid(),actor_name);
 return true;
end $function$;

CREATE OR REPLACE FUNCTION public.category_effective_visit_rows(p_rows jsonb, p_daily jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  with daily as (
    select case d.value->>'branch'
      when 'CASA CENTRAL' then case d.value->>'sales_force'
        when 'ESQUEMA 1' then 'corrientes_masivos'
        when 'ESQUEMA REGRIGERADOS' then 'corrientes_refrigerados' end
      when 'SUCURSAL RESISTENCIA' then 'chaco'
      when 'SUCURSAL POSADAS' then 'misiones'
      when 'SUCURSAL OBERA' then 'obera'
    end as branch_key,
    d.value->>'seller_id' as seller_id,
    case when d.value->>'pdv_considered'='true' then 0::bigint
      else (d.value->>'unvisited_clients')::bigint end as unvisited
    from jsonb_array_elements(coalesce(p_daily,'[]'::jsonb)) d(value)
  ), totals as (
    select branch_key, seller_id, sum(unvisited)::bigint as unvisited
    from daily where branch_key is not null and seller_id is not null
    group by branch_key, seller_id
  )
  select coalesce(jsonb_agg(r.value || jsonb_build_object(
    'pivot_visitados', coalesce(r.value->'pivot_visitados',r.value->'visitados'),
    'sigo_unvisited', t.unvisited,
    'visitados', case when t.unvisited is null then
      coalesce(r.value->'pivot_visitados',r.value->'visitados')
      else to_jsonb(greatest(0, (r.value->>'visitas_planeadas')::bigint - t.unvisited)) end
    ) order by r.ordinality),'[]'::jsonb)
  from jsonb_array_elements(coalesce(p_rows,'[]'::jsonb)) with ordinality r(value,ordinality)
  left join totals t on t.branch_key=r.value->>'branch_key' and t.seller_id=r.value->>'seller_id';
$function$;

CREATE OR REPLACE FUNCTION public.admin_category_effective_visit_rows(p_month text, p_rows jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rows jsonb;
  v_daily jsonb;
begin
  if not exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin' and p.is_active) then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Mes no válido' using errcode='22023';
  end if;
  if p_rows is null then
    select m.rows into v_rows from public.category_panel_monthly m where m.month=p_month;
  else
    if jsonb_typeof(p_rows) <> 'array' then raise exception 'Filas no válidas' using errcode='22023'; end if;
    v_rows:=p_rows;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('branch',d.branch,'sales_force',d.sales_force,
    'seller_id',d.seller_id,'unvisited_clients',d.unvisited_clients,'pdv_considered',d.pdv_considered)),'[]'::jsonb) into v_daily
  from public.category_sigo_daily d
  where d.visit_date>=to_date(p_month||'-01','YYYY-MM-DD')
    and d.visit_date<(to_date(p_month||'-01','YYYY-MM-DD')+interval '1 month')::date;
  return public.category_effective_visit_rows(v_rows,v_daily);
end;
$function$;

CREATE OR REPLACE FUNCTION public.replace_category_sigo_days(p_rows jsonb, p_confirm_replace boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if auth.uid() is null or public.my_role()<>'admin' then
  raise exception 'Sin permisos para importar horarios' using errcode='42501';
 end if;
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)=0 then
  raise exception 'El reporte debe contener datos' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(p_rows) x
  where nullif(x->>'visit_date','') is null or nullif(x->>'seller_name','') is null
  or nullif(x->>'branch','') is null or nullif(x->>'sales_force','') is null
  or coalesce(x->>'seller_id','') !~ '^[0-9]+$'
  or (x->>'seller_id')::integer<=0 or (x->>'total_clients')::integer<0
  or (x->>'visited_clients')::integer<0 or (x->>'unvisited_clients')::integer<0
  or (x->>'total_clients')::integer<>(x->>'visited_clients')::integer+(x->>'unvisited_clients')::integer
 ) then raise exception 'Datos diarios o ID inválidos' using errcode='22023'; end if;
 if exists (select 1 from jsonb_array_elements(p_rows) x
 where not exists (select 1 from public.category_commercial_personnel c,
 lateral jsonb_array_elements(c.people) p where c.id=1 and p->>'role'='VENDEDOR'
 and p->>'branch'=x->>'branch' and p->>'force'=x->>'sales_force'
 and upper(trim(p->>'name'))=upper(trim(x->>'seller_name'))
 and p->>'id'=x->>'seller_id')) then
 raise exception 'El nombre o ID no coincide con Personal comercial' using errcode='22023'; end if;
 if not coalesce(p_confirm_replace,false) and exists (
 select 1 from public.category_sigo_daily d
 join (select distinct (x->>'visit_date')::date visit_date,x->>'branch' branch,x->>'sales_force' sales_force
 from jsonb_array_elements(p_rows) x) incoming using(visit_date,branch,sales_force)
 ) then raise exception 'Confirmá el reemplazo de fechas ya importadas' using errcode='P0001'; end if;
 -- Lock the full team/date scope before checking for changes.
 perform 1 from public.category_sigo_daily d
 join (select distinct (x->>'visit_date')::date visit_date,x->>'branch' branch,x->>'sales_force' sales_force
 from jsonb_array_elements(p_rows) x) incoming using(visit_date,branch,sales_force) for update of d;
 -- A corrected row omitted or renamed by a new import must be reconciled instead of silently deleted.
 if exists(
 select 1 from public.category_sigo_daily d
 join (select distinct (x->>'visit_date')::date visit_date,x->>'branch' branch,x->>'sales_force' sales_force
 from jsonb_array_elements(p_rows) x) incoming using(visit_date,branch,sales_force)
 where (d.corrected_start is not null or d.corrected_end is not null or d.reason is not null or d.comments is not null or d.pdv_considered)
 and not exists(select 1 from jsonb_array_elements(p_rows) x where (x->>'visit_date')::date=d.visit_date
  and x->>'branch'=d.branch and x->>'sales_force'=d.sales_force
  and x->>'seller_name'=d.seller_name and (x->>'seller_id')::integer=d.seller_id)
 ) then raise exception 'Hay correcciones de vendedores que desaparecieron o cambiaron de nombre. Revisá esos datos antes de reemplazar.' using errcode='P0001'; end if;
 delete from public.category_sigo_daily d using (
 select distinct (x->>'visit_date')::date visit_date,x->>'branch' branch,x->>'sales_force' sales_force
 from jsonb_array_elements(p_rows) x) incoming
 where d.visit_date=incoming.visit_date and d.branch=incoming.branch and d.sales_force=incoming.sales_force
 and not exists(select 1 from jsonb_array_elements(p_rows) x where (x->>'visit_date')::date=d.visit_date
  and x->>'branch'=d.branch and x->>'sales_force'=d.sales_force and x->>'seller_name'=d.seller_name);
 insert into public.category_sigo_daily(visit_date,branch,sales_force,seller_id,seller_name,total_clients,visited_clients,unvisited_clients,first_visit,last_visit,imported_by)
 select (x->>'visit_date')::date,x->>'branch',x->>'sales_force',(x->>'seller_id')::integer,x->>'seller_name',
 (x->>'total_clients')::integer,(x->>'visited_clients')::integer,(x->>'unvisited_clients')::integer,
 nullif(x->>'first_visit','')::time,nullif(x->>'last_visit','')::time,auth.uid()
 from jsonb_array_elements(p_rows) x
 on conflict(visit_date,branch,sales_force,seller_name)
 do update set seller_id=excluded.seller_id,total_clients=excluded.total_clients,
 visited_clients=excluded.visited_clients,unvisited_clients=excluded.unvisited_clients,
 first_visit=excluded.first_visit,last_visit=excluded.last_visit,imported_by=excluded.imported_by,
 imported_at=now();
end $function$;

CREATE OR REPLACE FUNCTION public.replace_category_sigo_days(p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if auth.uid() is null or public.my_role()<>'admin' then
  raise exception 'Sin permisos para importar horarios' using errcode='42501';
 end if;
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)=0 then
  raise exception 'El reporte debe contener datos' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(p_rows) x
  where nullif(x->>'visit_date','') is null or nullif(x->>'seller_name','') is null
   or nullif(x->>'branch','') is null or nullif(x->>'sales_force','') is null
   or (x->>'total_clients')::integer<0 or (x->>'visited_clients')::integer<0 or (x->>'unvisited_clients')::integer<0
   or (x->>'total_clients')::integer<>(x->>'visited_clients')::integer+(x->>'unvisited_clients')::integer
 ) then raise exception 'Datos diarios o sucursal inválidos' using errcode='22023'; end if;
 -- Legacy import must never discard a daily PDV consideration.
 if exists(select 1 from public.category_sigo_daily d
  join (select distinct (x->>'visit_date')::date visit_date,x->>'branch' branch,x->>'sales_force' sales_force
  from jsonb_array_elements(p_rows) x) incoming using(visit_date,branch,sales_force)
  where d.pdv_considered) then
  raise exception 'Hay consideraciones de PDV: usá la importación actual para conservarlas.' using errcode='P0001';
 end if;
 -- Replace only the individual branch/force/days present in this workbook.
 delete from public.category_sigo_daily d
 using (select distinct (x->>'visit_date')::date visit_date, x->>'branch' branch,x->>'sales_force' sales_force
  from jsonb_array_elements(p_rows) x) incoming
 where d.visit_date=incoming.visit_date and d.branch=incoming.branch and d.sales_force=incoming.sales_force;
 insert into public.category_sigo_daily(visit_date,branch,sales_force,seller_name,total_clients,visited_clients,unvisited_clients,first_visit,last_visit,imported_by)
 select (x->>'visit_date')::date,x->>'branch',x->>'sales_force',x->>'seller_name',
 (x->>'total_clients')::integer,(x->>'visited_clients')::integer,(x->>'unvisited_clients')::integer,
 nullif(x->>'first_visit','')::time,nullif(x->>'last_visit','')::time,auth.uid()
 from jsonb_array_elements(p_rows) x;
end $function$;

-- CREATE OR REPLACE preserves existing privileges; explicitly retain the scoped RPC grants.
revoke all on function public.category_effective_visit_rows(jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.sigo_update_correction(date,text,text,text,text,text,text) from public,anon;
grant execute on function public.sigo_update_correction(date,text,text,text,text,text,text) to authenticated;
