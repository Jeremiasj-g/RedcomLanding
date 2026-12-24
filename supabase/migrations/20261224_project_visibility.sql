-- Existing records retain their original access until explicitly configured.
begin;
alter table public.projects add column visibility text not null default 'legacy'
  check (visibility in ('legacy','general','branch','private'));
alter table public.projects alter column visibility set default 'private';
alter table public.project_tasks add column visibility text not null default 'legacy'
  check (visibility in ('legacy','project','assigned'));
alter table public.project_tasks alter column visibility set default 'assigned';

create table public.project_visibility_branches (
  project_id bigint not null references public.projects(id) on delete cascade,
  branch_id smallint not null references public.branches(id),
  primary key (project_id, branch_id)
);
alter table public.project_visibility_branches enable row level security;
revoke all on public.project_visibility_branches from anon, authenticated;
grant select on public.project_visibility_branches to authenticated;

-- A profile remains editable by its owner, except for authorization fields.
-- Administrative service/RPC operations and existing commercial identity triggers stay intact.
create function public.guard_project_authorization_profile()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated','anon') and auth.uid()=old.id
    and coalesce(old.role,'') <> 'admin'
    and (new.role is distinct from old.role or new.branch_id is distinct from old.branch_id
      or new.branch is distinct from old.branch or new.is_active is distinct from old.is_active
      or new.user_type_id is distinct from old.user_type_id) then
    raise exception 'Los permisos y la sucursal se administran desde el panel de administrador.' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger aaa_guard_project_authorization_profile before update on public.profiles
  for each row execute function public.guard_project_authorization_profile();

-- Row-value predicates also work when INSERT ... RETURNING evaluates SELECT RLS.
create function public.project_visible_scope(pid bigint, scope text, creator uuid, owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_module_permission('projects') and (
    public.my_role() in ('admin','jdv')
    or auth.uid() in (creator, owner)
    or exists (select 1 from public.project_members m where m.project_id=pid and m.user_id=auth.uid())
    or scope='general'
    or (scope='legacy' and public.my_role()='supervisor')
    or (scope='branch' and exists (
      select 1 from public.project_visibility_branches b
      join public.branches br on br.id=b.branch_id
      join public.profiles p on p.branch_id=b.branch_id
        or (p.branch_id is null and lower(btrim(p.branch))=lower(btrim(br.code)))
      where b.project_id=pid and p.id=auth.uid()
    ))
  );
$$;
create or replace function public.can_view_project(p_project_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.project_visible_scope(p.id,p.visibility,p.created_by,p.owner_id)
    from public.projects p where p.id=p_project_id),false);
$$;
create policy project_visibility_branches_read on public.project_visibility_branches
  for select to authenticated using (public.can_view_project(project_id));

create function public.project_task_visible_scope(tid bigint, pid bigint, scope text, creator uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_module_permission('projects')
    and (pid is null or public.can_view_project(pid))
    and (
      public.my_role() in ('admin','jdv')
      or creator=auth.uid()
      or exists (select 1 from public.projects p where p.id=pid and auth.uid() in (p.owner_id,p.created_by))
      or exists (select 1 from public.project_task_assignees a where a.task_id=tid and a.user_id=auth.uid())
      or (scope='project' and pid is not null)
      or (scope='legacy' and public.my_role()='supervisor')
    );
$$;
create or replace function public.can_view_project_task(p_task_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.project_task_visible_scope(t.id,t.project_id,t.visibility,t.created_by)
    from public.project_tasks t where t.id=p_task_id),false);
$$;

alter policy projects_select_visible on public.projects using
  (public.project_visible_scope(id,visibility,created_by,owner_id));
alter policy project_tasks_select_visible on public.project_tasks using
  (public.project_task_visible_scope(id,project_id,visibility,created_by));
alter policy project_task_comments_insert_visible on public.project_task_comments with check
  (author_id=auth.uid() and public.can_edit_project_task(task_id));

-- Preserve existing actions inside the visible scope; no extra privileges.
create or replace function public.can_edit_project(p_project_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_view_project(p_project_id) and (
    public.my_role() in ('admin','jdv','supervisor')
    or exists(select 1 from public.projects p where p.id=p_project_id and auth.uid() in (p.created_by,p.owner_id))
  );
$$;
create or replace function public.can_manage_project_task(p_task_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_view_project_task(p_task_id) and (
    public.my_role() in ('admin','jdv','supervisor')
    or exists(select 1 from public.project_tasks t where t.id=p_task_id and t.created_by=auth.uid())
  );
$$;
create or replace function public.can_edit_project_task(p_task_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_view_project_task(p_task_id) and (
    public.can_manage_project_task(p_task_id)
    or exists(select 1 from public.project_task_assignees a where a.task_id=p_task_id and a.user_id=auth.uid())
  ) and exists(select 1 from public.project_tasks t where t.id=p_task_id
    and not coalesce(t.is_locked,false)
    and (t.due_date is null or t.due_date >= public.project_task_argentina_today()));
$$;

-- Only owners/creators/global administrators may change the audience.
create function public.can_configure_project_visibility(pid bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_view_project(pid) and (
    public.my_role() in ('admin','jdv')
    or exists(select 1 from public.projects p where p.id=pid and auth.uid() in (p.created_by,p.owner_id))
  );
$$;
create function public.set_project_visibility(pid bigint, scope text, branch_ids smallint[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_configure_project_visibility(pid) then raise exception 'No tenés permiso para configurar este proyecto.'; end if;
  if scope is null or scope not in ('general','branch','private') then raise exception 'Visibilidad inválida.'; end if;
  if scope='branch' and (coalesce(cardinality(branch_ids),0)=0 or array_position(branch_ids,null) is not null) then
    raise exception 'Seleccioná al menos una sucursal.';
  end if;
  perform 1 from public.projects where id=pid for update;
  delete from public.project_visibility_branches where project_id=pid;
  if scope='branch' then
    insert into public.project_visibility_branches(project_id,branch_id)
    select distinct pid, unnest(branch_ids);
  end if;
  update public.projects set visibility=scope where id=pid;
end;
$$;
create function public.create_project_with_visibility(p_name text,p_description text,p_start date,p_due date,
  p_scope text,p_branches smallint[])
returns bigint language plpgsql security invoker set search_path = '' as $$
declare pid bigint;
begin
  if p_scope is null or p_scope not in ('general','branch','private') then raise exception 'Visibilidad inválida.'; end if;
  insert into public.projects(name,description,status,start_date,due_date,owner_id,created_by,visibility)
    values(p_name,p_description,'active',p_start,p_due,auth.uid(),auth.uid(),case when p_scope='branch' then 'private' else p_scope end)
    returning id into pid;
  insert into public.project_members(project_id,user_id,member_role) values(pid,auth.uid(),'owner')
    on conflict(project_id,user_id) do update set member_role='owner';
  if p_scope='branch' then perform public.set_project_visibility(pid,p_scope,p_branches); end if;
  return pid;
end;
$$;
revoke execute on function public.create_project_with_visibility(text,text,date,date,text,smallint[]) from public,anon;
grant execute on function public.create_project_with_visibility(text,text,date,date,text,smallint[]) to authenticated;

-- Direct updates must respect the same authority as the RPC.
create function public.guard_project_visibility_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.visibility is distinct from old.visibility or new.owner_id is distinct from old.owner_id
      or new.created_by is distinct from old.created_by) and auth.uid() is not null
     and not public.can_configure_project_visibility(old.id) then
    raise exception 'No tenés permiso para cambiar la visibilidad.';
  end if;
  if new.visibility='branch' and not exists(select 1 from public.project_visibility_branches b where b.project_id=new.id) then
    raise exception 'Seleccioná al menos una sucursal.';
  end if;
  return new;
end;
$$;
create trigger guard_project_visibility_change before update on public.projects
  for each row execute function public.guard_project_visibility_change();

-- The legacy sync trigger can create membership automatically; reject hidden targets
-- BEFORE that trigger runs, including targets resolved by project name.
create function public.guard_project_task_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target bigint;
begin
  if auth.uid() is null then return new; end if;
  if tg_op='UPDATE' then
    if new.created_by is distinct from old.created_by then
      raise exception 'No se puede cambiar el creador de una tarea.';
    end if;
    if new.visibility is distinct from old.visibility and not public.can_manage_project_task(old.id) then
      raise exception 'No tenés permiso para cambiar la visibilidad de esta tarea.';
    end if;
    if new.project_id is not distinct from old.project_id and new.project is not distinct from old.project then return new; end if;
  end if;
  if tg_op='UPDATE' and new.project is distinct from old.project then
    select id into target from public.projects where lower(btrim(name))=lower(btrim(new.project)) limit 1;
  elsif new.project_id is not null then target := new.project_id;
  else
    select id into target from public.projects where lower(btrim(name))=lower(coalesce(nullif(btrim(new.project),''),'Proyecto general')) limit 1;
  end if;
  if target is not null and not public.can_edit_project(target) then
    raise exception 'No tenés permiso para asignar tareas a ese proyecto.';
  end if;
  return new;
end;
$$;
create trigger aaa_guard_project_task_visibility before insert or update on public.project_tasks
  for each row execute function public.guard_project_task_visibility();

revoke execute on function public.project_visible_scope(bigint,text,uuid,uuid),
  public.project_task_visible_scope(bigint,bigint,text,uuid),
  public.can_configure_project_visibility(bigint),
  public.set_project_visibility(bigint,text,smallint[]) from public, anon;
grant execute on function public.project_visible_scope(bigint,text,uuid,uuid),
  public.project_task_visible_scope(bigint,bigint,text,uuid),
  public.can_configure_project_visibility(bigint),
  public.set_project_visibility(bigint,text,smallint[]) to authenticated;
-- If a responsible person is removed, remove their references from checklist groups
-- atomically; a revoked responsibility must not remain a visibility grant.
create function public.sync_project_group_assignee_removal()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.project_tasks where id=old.task_id) then return old; end if;
  update public.project_task_workspace w set
    todo_groups=(select coalesce(jsonb_agg(
      case when coalesce(g->'assignee_ids','[]'::jsonb) ? old.user_id::text then
        jsonb_set(g,'{assignee_ids}',(g->'assignee_ids')-old.user_id::text)
      else g end order by ord),'[]'::jsonb)
      from jsonb_array_elements(w.todo_groups) with ordinality x(g,ord)),
    updated_by=auth.uid()
  where w.task_id=old.task_id and exists(select 1 from jsonb_array_elements(w.todo_groups) g
    where coalesce(g->'assignee_ids','[]'::jsonb) ? old.user_id::text);
  return old;
end;
$$;
create trigger project_group_assignee_removal after delete on public.project_task_assignees
  for each row execute function public.sync_project_group_assignee_removal();

-- Checklist groups are embedded JSON, so RLS cannot filter individual groups.
-- Keep raw row reads restricted, and expose a scoped projection/merge RPC.
create function public.project_group_admin(tid bigint)
returns boolean language sql stable security definer set search_path='' as $$
  select public.can_view_project_task(tid) and (
    public.my_role() in ('admin','jdv')
    or exists(select 1 from public.project_tasks t left join public.projects p on p.id=t.project_id
         where t.id=tid and auth.uid() in (t.created_by,p.created_by,p.owner_id))
  );
$$;
create function public.project_group_visible(g jsonb, privileged boolean)
returns boolean language sql stable set search_path='' as $$
  select coalesce(privileged,false) or coalesce(g->>'visibility','task') <> 'assigned'
    or coalesce(g->'assignee_ids','[]'::jsonb) ? auth.uid()::text;
$$;
create function public.project_todo_group_name(todo jsonb)
returns text language sql immutable set search_path='' as $$
  select case when left(todo->>'text',2)='§§' and strpos(substring(todo->>'text' from 3),'§§')>0
    then nullif(btrim(split_part(todo->>'text','§§',2)),'') else null end;
$$;
create function public.project_visible_todos(items jsonb, groups jsonb, privileged boolean)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(i order by ord),'[]'::jsonb)
   from jsonb_array_elements(coalesce(items,'[]'::jsonb)) with ordinality as x(i,ord)
   where not exists(select 1 from jsonb_array_elements(coalesce(groups,'[]'::jsonb)) g
     where g->>'name'=public.project_todo_group_name(i) and not public.project_group_visible(g,privileged));
$$;
create function public.project_workspace_has_private(groups jsonb)
returns boolean language sql immutable set search_path='' as $$
  select exists(select 1 from jsonb_array_elements(coalesce(groups,'[]'::jsonb)) g where g->>'visibility'='assigned');
$$;
alter policy project_task_workspace_select_visible on public.project_task_workspace using (
  public.can_view_project_task(task_id) and
  (public.project_group_admin(task_id) or not public.project_workspace_has_private(todo_groups))
);
alter policy project_task_workspace_insert_allowed on public.project_task_workspace with check (
  public.can_edit_project_task(task_id) and
  (public.project_group_admin(task_id) or not public.project_workspace_has_private(todo_groups))
);
alter policy project_task_workspace_update_allowed on public.project_task_workspace using (
  public.can_edit_project_task(task_id) and
  (public.project_group_admin(task_id) or not public.project_workspace_has_private(todo_groups))
) with check (
  public.can_edit_project_task(task_id) and
  (public.project_group_admin(task_id) or not public.project_workspace_has_private(todo_groups))
);
alter policy project_task_workspace_delete_allowed on public.project_task_workspace using (
  public.can_manage_project_task(task_id) and
  (public.project_group_admin(task_id) or not public.project_workspace_has_private(todo_groups))
);

create function public.read_project_task_workspace(tid bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare w public.project_task_workspace%rowtype; privileged boolean;
begin
  if not public.can_view_project_task(tid) then raise exception 'Acceso a tarea no autorizado.' using errcode='42501'; end if;
  select * into w from public.project_task_workspace where task_id=tid;
  if not found then return null; end if;
  privileged := public.project_group_admin(tid);
  return to_jsonb(w) || jsonb_build_object(
    'todos',public.project_visible_todos(w.todos,w.todo_groups,privileged),
    'todo_groups',(select coalesce(jsonb_agg(g order by ord),'[]'::jsonb)
      from jsonb_array_elements(w.todo_groups) with ordinality x(g,ord)
      where public.project_group_visible(g,privileged)));
end;
$$;
create function public.save_project_task_workspace(tid bigint, items jsonb, groups jsonb, links jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.project_task_workspace%rowtype; privileged boolean;
  hidden_groups jsonb; hidden_items jsonb;
begin
  -- Serialize both initial creation and edits on the task.
  perform 1 from public.project_tasks where id=tid for update;
  if not public.can_edit_project_task(tid) then raise exception 'No podés editar esta tarea.' using errcode='42501'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_typeof(groups) is distinct from 'array'
    or jsonb_typeof(links) is distinct from 'array' then raise exception 'Contenido de tarea inválido.'; end if;
  privileged := public.project_group_admin(tid);
  select * into w from public.project_task_workspace where task_id=tid for update;
  if not privileged then
    -- Only administrators of this task may alter a restricted group's definition.
    if exists(select 1 from jsonb_array_elements(groups) g
      where g->>'visibility'='assigned' and not exists(
        select 1 from jsonb_array_elements(coalesce(w.todo_groups,'[]'::jsonb)) old
        where old=g and public.project_group_visible(old,false)))
      or exists(select 1 from jsonb_array_elements(coalesce(w.todo_groups,'[]'::jsonb)) old
        where old->>'visibility'='assigned' and public.project_group_visible(old,false)
          and not exists(select 1 from jsonb_array_elements(groups) g where g=old))
    then raise exception 'Solamente el administrador puede modificar la visibilidad o los responsables de un grupo restringido.'; end if;
    select coalesce(jsonb_agg(g),'[]'::jsonb) into hidden_groups
      from jsonb_array_elements(coalesce(w.todo_groups,'[]'::jsonb)) g
      where not public.project_group_visible(g,false);
    select coalesce(jsonb_agg(i),'[]'::jsonb) into hidden_items
      from jsonb_array_elements(coalesce(w.todos,'[]'::jsonb)) i where exists(
        select 1 from jsonb_array_elements(hidden_groups) g where g->>'name'=public.project_todo_group_name(i));
    if exists(select 1 from jsonb_array_elements(items) i, jsonb_array_elements(hidden_groups) g
         where public.project_todo_group_name(i)=g->>'name')
      or exists(select 1 from jsonb_array_elements(items) i, jsonb_array_elements(hidden_items) h
         where i->>'id'=h->>'id')
    then raise exception 'Contenido de grupo no autorizado.' using errcode='42501'; end if;
    groups:=groups||hidden_groups;
    items:=items||hidden_items;
  end if;
  if exists(select 1 from jsonb_array_elements(groups) g group by lower(btrim(g->>'name')) having count(*)>1)
    or exists(select 1 from jsonb_array_elements(items) i group by i->>'id' having count(*)>1)
    or exists(select 1 from jsonb_array_elements(groups) g where coalesce(g->>'visibility','task') not in ('task','assigned'))
    then raise exception 'Grupos o elementos duplicados o inválidos.'; end if;
  insert into public.project_task_workspace(task_id,todos,todo_groups,resource_links,updated_by)
    values(tid,items,groups,links,auth.uid())
    on conflict(task_id) do update set todos=excluded.todos,todo_groups=excluded.todo_groups,
      resource_links=excluded.resource_links,updated_by=excluded.updated_by;
  return public.read_project_task_workspace(tid);
end;
$$;
revoke execute on function public.project_group_admin(bigint),
  public.read_project_task_workspace(bigint),
  public.save_project_task_workspace(bigint,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.project_group_admin(bigint),
  public.read_project_task_workspace(bigint),
  public.save_project_task_workspace(bigint,jsonb,jsonb,jsonb) to authenticated;

create or replace function public.my_vendor_action_plans()
returns jsonb language plpgsql stable security definer set search_path=''
as $fn$
declare v_user uuid:=auth.uid();v_result jsonb;
begin
 if v_user is null or not public.commercial_vendor_membership_active(v_user)
 then raise exception 'Acceso comercial no autorizado' using errcode='42501';end if;
 select coalesce(jsonb_agg(
   jsonb_build_object(
    'action_plan_id',a.id,'task_id',t.id,'project_name',coalesce(p.name,t.project),
    'task_title',t.title,'task_summary',t.summary,'task_description',t.description,
    'task_status',t.status,'task_priority',t.priority,'task_due_date',t.due_date,
    'project_due_date',p.due_date,'branch_key',a.branch_key,'seller_id',a.seller_id,
    'assigned_holder_name',a.assigned_holder_name,
    'checklist_items',public.project_visible_todos(w.todos,w.todo_groups,false),
    'checklist_total',coalesce((select count(*) from
       jsonb_array_elements(public.project_visible_todos(w.todos,w.todo_groups,false)) i),0),
    'checklist_done',coalesce((select count(*) from
       jsonb_array_elements(public.project_visible_todos(w.todos,w.todo_groups,false)) i
       where coalesce((i->>'done')::boolean,false)),0),
    'updated_at',a.updated_at
   ) order by a.updated_at desc
 ),'[]'::jsonb) into v_result
 from public.project_task_action_plans a
 join public.project_tasks t on t.id=a.task_id
 left join public.projects p on p.id=t.project_id
 left join public.project_task_workspace w on w.task_id=t.id
 join public.commercial_vendor_accounts c on c.auth_user_id=a.viewer_auth_user_id
 join public.profiles me on me.id=c.auth_user_id
 where a.viewer_auth_user_id=v_user and c.auth_user_id=v_user
   and c.needs_review=false and me.is_active=true and me.role='vendedor'
   and a.assigned_holder_name=c.person_name
   and trim(a.seller_id) ~ '^[0-9]+$'
   and trim(a.seller_id)::integer=c.person_code
   and (
     (a.branch_key='corrientes_masivos' and c.branch='CASA CENTRAL' and me.branch='corrientes')
     or (a.branch_key='corrientes_refrigerados' and c.branch='CASA CENTRAL' and me.branch='refrigerados')
     or (a.branch_key='chaco_masivos' and c.branch='SUCURSAL RESISTENCIA' and me.branch='chaco')
     or (a.branch_key='misiones_masivos' and c.branch='SUCURSAL POSADAS' and me.branch='misiones')
     or (a.branch_key='obera_masivos' and c.branch='SUCURSAL OBERA' and me.branch='obera')
   );
 return v_result;
end;
$fn$;

commit;
