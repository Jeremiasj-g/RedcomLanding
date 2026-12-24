-- Use the same multi-branch authorization source as the existing route guards.
-- The primary profile branch is descriptive; it is not a permission grant.
begin;
create or replace function public.project_visible_scope(pid bigint, scope text, creator uuid, owner uuid)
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
      join public.user_branches ub on ub.branch_id=b.branch_id
        or (ub.branch_id is null and lower(btrim(ub.branch))=lower(btrim(br.code)))
      where b.project_id=pid and ub.user_id=auth.uid()
    ))
  );
$$;
commit;
