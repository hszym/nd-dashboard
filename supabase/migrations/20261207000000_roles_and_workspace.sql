-- Five roles instead of admin/team, and a Workspace link per deal.
--   admin       everything, the only one who creates or deletes deals
--   management  same rights as support (different label)
--   support     edits all content, manages non-admin users
--   nd          the principal: reads everything, money included
--   sales       high-level deals, client documents, only their own investors
-- Sales restrictions live here, in RLS, so they hold whatever calls the API.

-- 1. Roles ------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
update public.profiles set role = 'nd' where role = 'team';
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin', 'management', 'support', 'nd', 'sales'));

-- New accounts start with the least access; the Users page sets the real role.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, role, display_name)
  values (new.id, 'sales', initcap(replace(split_part(coalesce(new.email, ''), '@', 1), '.', ' ')))
  on conflict (id) do nothing;
  return new;
end;
$$;

-- The caller's role ('sales' when there is no profile: least access).
create or replace function public.app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'sales');
$$;

create or replace function public.can_edit_content()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.app_role() in ('admin', 'management', 'support');
$$;

create or replace function public.is_sales()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.app_role() = 'sales';
$$;

-- 2. Deals ------------------------------------------------------------------
-- Internal Workspace (a Claude artifact). Hidden from sales in the app; the real
-- protection is the artifact's share group.
alter table public.cases add column if not exists workspace_url text;
alter table public.cases drop constraint if exists cases_workspace_url_check;
alter table public.cases add constraint cases_workspace_url_check
  check (workspace_url is null or workspace_url like 'https://claude.ai/%');

drop policy if exists "admin update cases" on public.cases;
create policy "editors update cases" on public.cases
  for update to authenticated using (public.can_edit_content()) with check (public.can_edit_content());

drop policy if exists "case_rounds_insert" on public.case_rounds;
drop policy if exists "case_rounds_update" on public.case_rounds;
drop policy if exists "case_rounds_delete" on public.case_rounds;
create policy "case_rounds_insert" on public.case_rounds
  for insert to authenticated with check (public.can_edit_content());
create policy "case_rounds_update" on public.case_rounds
  for update to authenticated using (public.can_edit_content()) with check (public.can_edit_content());
create policy "case_rounds_delete" on public.case_rounds
  for delete to authenticated using (public.can_edit_content());

-- 3. Documents --------------------------------------------------------------
-- The Case Review is internal: sales never see it.
drop policy if exists "select documents" on public.documents;
create policy "select documents" on public.documents
  for select to authenticated using (not public.is_sales() or type <> 'Case Review');

drop policy if exists "admin insert documents" on public.documents;
drop policy if exists "admin update documents" on public.documents;
drop policy if exists "admin delete documents" on public.documents;
create policy "editors insert documents" on public.documents
  for insert to authenticated with check (public.can_edit_content());
create policy "editors update documents" on public.documents
  for update to authenticated using (public.can_edit_content()) with check (public.can_edit_content());
create policy "editors delete documents" on public.documents
  for delete to authenticated using (public.can_edit_content());

-- A mirrored PDF is readable only if its documents row is (so no Case Review for sales).
drop policy if exists "deal_documents_read_authenticated" on storage.objects;
create policy "deal_documents_read_visible" on storage.objects
  for select to authenticated using (
    bucket_id = 'deal-documents'
    and exists (select 1 from public.documents d where d.mirror_path = storage.objects.name)
  );

drop policy if exists "case_files_insert_admin" on storage.objects;
drop policy if exists "case_files_update_admin" on storage.objects;
drop policy if exists "case_files_delete_admin" on storage.objects;
create policy "case_files_insert_editors" on storage.objects
  for insert to authenticated with check (bucket_id = 'case-files' and public.can_edit_content());
create policy "case_files_update_editors" on storage.objects
  for update to authenticated using (bucket_id = 'case-files' and public.can_edit_content());
create policy "case_files_delete_editors" on storage.objects
  for delete to authenticated using (bucket_id = 'case-files' and public.can_edit_content());

drop policy if exists "case_logos_insert_admin" on storage.objects;
drop policy if exists "case_logos_update_admin" on storage.objects;
drop policy if exists "case_logos_delete_admin" on storage.objects;
create policy "case_logos_insert_editors" on storage.objects
  for insert to authenticated with check (bucket_id = 'case-logos' and public.can_edit_content());
create policy "case_logos_update_editors" on storage.objects
  for update to authenticated using (bucket_id = 'case-logos' and public.can_edit_content());
create policy "case_logos_delete_editors" on storage.objects
  for delete to authenticated using (bucket_id = 'case-logos' and public.can_edit_content());

-- 4. Investors (ndas) -------------------------------------------------------
-- Sales see and change only the investors they are in charge of.
drop policy if exists "select ndas" on public.ndas;
create policy "select ndas" on public.ndas
  for select to authenticated using (not public.is_sales() or sales_id = auth.uid());

drop policy if exists "admin insert ndas" on public.ndas;
create policy "insert ndas" on public.ndas
  for insert to authenticated with check (
    public.can_edit_content() or (public.is_sales() and sales_id = auth.uid())
  );

drop policy if exists "update ndas" on public.ndas;
create policy "update ndas" on public.ndas
  for update to authenticated
  using (public.can_edit_content() or (public.is_sales() and sales_id = auth.uid()))
  with check (public.can_edit_content() or (public.is_sales() and sales_id = auth.uid()));

drop policy if exists "admin delete ndas" on public.ndas;
create policy "editors delete ndas" on public.ndas
  for delete to authenticated using (public.can_edit_content());

drop policy if exists "lp_requests_select_admin" on public.lp_requests;
drop policy if exists "lp_requests_insert_admin" on public.lp_requests;
drop policy if exists "lp_requests_update_admin" on public.lp_requests;
drop policy if exists "lp_requests_delete_admin" on public.lp_requests;
create policy "lp_requests_select_editors" on public.lp_requests
  for select to authenticated using (public.can_edit_content());
create policy "lp_requests_insert_editors" on public.lp_requests
  for insert to authenticated with check (public.can_edit_content());
create policy "lp_requests_update_editors" on public.lp_requests
  for update to authenticated using (public.can_edit_content()) with check (public.can_edit_content());
create policy "lp_requests_delete_editors" on public.lp_requests
  for delete to authenticated using (public.can_edit_content());

-- "Is this investor already covered?": similar names across all deals, with only
-- the deal and the salesperson (no contact details, no status).
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

create or replace function public.find_investor_coverage(q text)
returns table (investor text, deal text, deal_slug text, covered_by text, score real)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with needle as (
    select lower(extensions.unaccent(trim(q))) as n
  ), named as (
    select
      case when x.counterparty_type = 'individual'
        then nullif(trim(concat_ws(' ', x.first_name, x.last_name)), '')
        else nullif(trim(x.company_name), '')
      end as name,
      x.case_id,
      x.sales_id
    from public.ndas x
  )
  select
    v.name,
    c.name,
    c.slug,
    p.display_name,
    extensions.similarity(lower(extensions.unaccent(v.name)), needle.n)
  from named v
  cross join needle
  join public.cases c on c.id = v.case_id
  left join public.profiles p on p.id = v.sales_id
  where auth.uid() is not null
    and length(needle.n) >= 2
    and v.name is not null
    and (
      lower(extensions.unaccent(v.name)) like '%' || needle.n || '%'
      or extensions.similarity(lower(extensions.unaccent(v.name)), needle.n) > 0.3
    )
  order by 5 desc, 1
  limit 20;
$$;

revoke all on function public.find_investor_coverage(text) from public, anon;
grant execute on function public.find_investor_coverage(text) to authenticated;

-- 5. Open questions, inbox, tracker: not for sales --------------------------
drop policy if exists "case_questions_select" on public.case_questions;
drop policy if exists "case_questions_insert" on public.case_questions;
drop policy if exists "case_questions_update" on public.case_questions;
drop policy if exists "case_questions_delete_admin" on public.case_questions;
create policy "case_questions_select" on public.case_questions
  for select to authenticated using (not public.is_sales());
create policy "case_questions_insert" on public.case_questions
  for insert to authenticated with check (not public.is_sales());
create policy "case_questions_update" on public.case_questions
  for update to authenticated using (not public.is_sales()) with check (not public.is_sales());
create policy "case_questions_delete_editors" on public.case_questions
  for delete to authenticated using (public.can_edit_content());

drop policy if exists "case_inbox_select" on public.case_inbox_items;
drop policy if exists "case_inbox_update_admin" on public.case_inbox_items;
drop policy if exists "case_inbox_delete_admin" on public.case_inbox_items;
create policy "case_inbox_select" on public.case_inbox_items
  for select to authenticated using (public.can_edit_content() or created_by = auth.uid());
create policy "case_inbox_update_editors" on public.case_inbox_items
  for update to authenticated using (public.can_edit_content()) with check (public.can_edit_content());
create policy "case_inbox_delete_editors" on public.case_inbox_items
  for delete to authenticated using (public.can_edit_content());

drop policy if exists "case_inbox_files_select_admin" on storage.objects;
drop policy if exists "case_inbox_files_delete" on storage.objects;
create policy "case_inbox_files_select_editors" on storage.objects
  for select to authenticated using (bucket_id = 'case-inbox' and public.can_edit_content());
create policy "case_inbox_files_delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'case-inbox' and (public.can_edit_content() or owner_id = auth.uid()::text)
  );

-- Tracker tables (kept, data untouched): readable and writable by everyone but sales.
do $$
declare
  t text;
begin
  foreach t in array array[
    'tracker_workspaces', 'tracker_projects', 'tracker_topics', 'tracker_statuses',
    'tracker_people', 'tracker_items', 'tracker_events', 'tracker_templates'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_admin', t);
    execute format('create policy %I on public.%I for select to authenticated using (not public.is_sales())', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (not public.is_sales())', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (not public.is_sales()) with check (not public.is_sales())', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_edit_content())', t || '_delete', t);
  end loop;
end
$$;

drop policy if exists "tracker_item_assignees_select" on public.tracker_item_assignees;
drop policy if exists "tracker_item_assignees_insert" on public.tracker_item_assignees;
drop policy if exists "tracker_item_assignees_delete" on public.tracker_item_assignees;
create policy "tracker_item_assignees_select" on public.tracker_item_assignees
  for select to authenticated using (not public.is_sales());
create policy "tracker_item_assignees_insert" on public.tracker_item_assignees
  for insert to authenticated with check (not public.is_sales());
create policy "tracker_item_assignees_delete" on public.tracker_item_assignees
  for delete to authenticated using (not public.is_sales());
