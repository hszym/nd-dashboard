-- Prospect meetings: each deal has a tailor-made presentation (one self-contained HTML
-- file, kept in a private bucket); a salesperson plans a meeting with the prospect, picks
-- the approved presentations, presents them, then records interest. Follow-ups are for
-- the support team. Same role model as before (see 20261207000000_roles_and_workspace.sql).

-- 1. Presentations: one per deal ------------------------------------------------
create table if not exists public.case_presentations (
  case_id uuid primary key references public.cases(id) on delete cascade,
  title text not null,
  pitch text,
  -- Only "approved" presentations can be shown in a meeting. Read from the file's
  -- meeting-meta header, so it is set by the person who approves the file.
  status text not null default 'draft' check (status in ('draft', 'approved')),
  approved_by text,
  approved_on date,
  version integer not null default 1,
  html_path text not null,
  size_bytes integer not null default 0,
  warnings text[] not null default '{}',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.case_presentations enable row level security;

-- Sales see only approved presentations; everyone else sees all.
drop policy if exists "case_presentations_select" on public.case_presentations;
create policy "case_presentations_select" on public.case_presentations
  for select to authenticated using (status = 'approved' or not public.is_sales());

drop policy if exists "case_presentations_insert" on public.case_presentations;
create policy "case_presentations_insert" on public.case_presentations
  for insert to authenticated with check (public.can_edit_content());
drop policy if exists "case_presentations_update" on public.case_presentations;
create policy "case_presentations_update" on public.case_presentations
  for update to authenticated using (public.can_edit_content()) with check (public.can_edit_content());
drop policy if exists "case_presentations_delete" on public.case_presentations;
create policy "case_presentations_delete" on public.case_presentations
  for delete to authenticated using (public.can_edit_content());

-- Private bucket. Files are written through signed upload URLs by the server and read
-- through the app's own route, which applies the policy above.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meeting-presentations', 'meeting-presentations', false, 15728640, array['text/html'])
on conflict (id) do nothing;

-- 2. Meetings ---------------------------------------------------------------------
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  prospect_name text not null,
  -- The investor record, when the prospect is already in the LP list.
  nda_id uuid references public.ndas(id) on delete set null,
  sales_id uuid not null default auth.uid() references auth.users(id),
  -- The deals picked for the meeting, in presentation order.
  case_ids uuid[] not null default '{}',
  -- The deals actually opened during the meeting.
  shown_case_ids uuid[] not null default '{}',
  status text not null default 'planned' check (status in ('planned', 'held')),
  held_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists meetings_sales_idx on public.meetings (sales_id, created_at desc);

alter table public.meetings enable row level security;

-- Sales: their own meetings. Everyone else: all.
drop policy if exists "meetings_select" on public.meetings;
create policy "meetings_select" on public.meetings
  for select to authenticated using (not public.is_sales() or sales_id = auth.uid());
drop policy if exists "meetings_insert" on public.meetings;
create policy "meetings_insert" on public.meetings
  for insert to authenticated with check (sales_id = auth.uid() or public.can_edit_content());
drop policy if exists "meetings_update" on public.meetings;
create policy "meetings_update" on public.meetings
  for update to authenticated
  using (sales_id = auth.uid() or public.can_edit_content())
  with check (sales_id = auth.uid() or public.can_edit_content());
drop policy if exists "meetings_delete" on public.meetings;
create policy "meetings_delete" on public.meetings
  for delete to authenticated using (sales_id = auth.uid() or public.can_edit_content());

-- 3. Interest and follow-up, one row per deal per meeting --------------------------
create table if not exists public.meeting_interests (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  level text not null default 'interested' check (level in ('interested', 'maybe', 'not')),
  note text,
  -- Follow-up for the support team (only meaningful for interested / maybe).
  followup_status text not null default 'to_do' check (followup_status in ('to_do', 'in_progress', 'done')),
  assignee_id uuid references auth.users(id) on delete set null,
  followup_note text,
  followup_done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (meeting_id, case_id)
);

create index if not exists meeting_interests_followup_idx
  on public.meeting_interests (followup_status, created_at desc);

alter table public.meeting_interests enable row level security;

drop policy if exists "meeting_interests_select" on public.meeting_interests;
create policy "meeting_interests_select" on public.meeting_interests
  for select to authenticated using (
    exists (select 1 from public.meetings m where m.id = meeting_id)
  );
drop policy if exists "meeting_interests_insert" on public.meeting_interests;
create policy "meeting_interests_insert" on public.meeting_interests
  for insert to authenticated with check (
    exists (select 1 from public.meetings m where m.id = meeting_id)
  );
drop policy if exists "meeting_interests_update" on public.meeting_interests;
create policy "meeting_interests_update" on public.meeting_interests
  for update to authenticated
  using (exists (select 1 from public.meetings m where m.id = meeting_id))
  with check (exists (select 1 from public.meetings m where m.id = meeting_id));
drop policy if exists "meeting_interests_delete" on public.meeting_interests;
create policy "meeting_interests_delete" on public.meeting_interests
  for delete to authenticated using (
    exists (select 1 from public.meetings m where m.id = meeting_id)
  );

-- The follow-up columns belong to the support team: a salesperson can set the
-- interest (level, note) but not take over, assign or close a follow-up.
create or replace function public.guard_followup_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.can_edit_content() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.followup_status := 'to_do';
    new.assignee_id := null;
    new.followup_note := null;
    new.followup_done_at := null;
  else
    new.followup_status := old.followup_status;
    new.assignee_id := old.assignee_id;
    new.followup_note := old.followup_note;
    new.followup_done_at := old.followup_done_at;
  end if;
  return new;
end;
$$;

-- A trigger function: it runs on its own and must not be callable through the API.
revoke all on function public.guard_followup_columns() from public, anon, authenticated;

drop trigger if exists meeting_interests_guard on public.meeting_interests;
create trigger meeting_interests_guard
  before insert or update on public.meeting_interests
  for each row execute function public.guard_followup_columns();
