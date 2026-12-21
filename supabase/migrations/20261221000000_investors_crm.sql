-- Investors CRM: one record per investor (a company or an individual), with its contacts,
-- its interest per deal, and private links to complete its details.
-- `ndas` stays the per-deal NDA record (a snapshot of the investor's details at drafting time)
-- and now points at its investor. Same role model as 20261207000000_roles_and_workspace.sql.

-- 1. Investors and contacts ----------------------------------------------------
create table if not exists public.investors (
  id uuid primary key default gen_random_uuid(),
  counterparty_type text not null default 'company' check (counterparty_type in ('individual', 'company')),
  first_name text,
  last_name text,
  company_name text,
  legal_form text,
  jurisdiction text,
  place_address text,
  registration_agency text,
  registration_number text,
  tax_id text,
  email text,
  tier smallint check (tier between 1 and 3),
  -- The salesperson in charge; sales only ever see their own investors.
  sales_id uuid references auth.users(id) on delete set null,
  notes text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists investors_sales_idx on public.investors (sales_id);

create table if not exists public.investor_contacts (
  id uuid primary key default gen_random_uuid(),
  investor_id uuid not null references public.investors(id) on delete cascade,
  name text not null,
  position text,
  email text,
  phone text,
  -- Signs the NDA for the investor (the first two, oldest first, go on the NDA).
  is_signatory boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists investor_contacts_investor_idx on public.investor_contacts (investor_id);

alter table public.investors enable row level security;
alter table public.investor_contacts enable row level security;

drop policy if exists "investors_select" on public.investors;
create policy "investors_select" on public.investors
  for select to authenticated using (not public.is_sales() or sales_id = auth.uid());
drop policy if exists "investors_insert" on public.investors;
create policy "investors_insert" on public.investors
  for insert to authenticated with check (
    public.can_edit_content() or (public.is_sales() and sales_id = auth.uid())
  );
drop policy if exists "investors_update" on public.investors;
create policy "investors_update" on public.investors
  for update to authenticated
  using (public.can_edit_content() or (public.is_sales() and sales_id = auth.uid()))
  with check (public.can_edit_content() or (public.is_sales() and sales_id = auth.uid()));
drop policy if exists "investors_delete" on public.investors;
create policy "investors_delete" on public.investors
  for delete to authenticated using (public.can_edit_content());

drop policy if exists "investor_contacts_select" on public.investor_contacts;
create policy "investor_contacts_select" on public.investor_contacts
  for select to authenticated using (
    exists (select 1 from public.investors i where i.id = investor_id)
  );
drop policy if exists "investor_contacts_write" on public.investor_contacts;
create policy "investor_contacts_write" on public.investor_contacts
  for all to authenticated
  using (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  )
  with check (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  );

-- 2. Interest per deal -----------------------------------------------------------
-- No row = "Never discussed". Filled by hand, or by a meeting's recap (source = 'meeting').
create table if not exists public.investor_interests (
  investor_id uuid not null references public.investors(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  level text not null check (level in ('discussed', 'interested', 'maybe', 'not_interested')),
  note text,
  source text not null default 'manual' check (source in ('manual', 'meeting')),
  meeting_id uuid references public.meetings(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (investor_id, case_id)
);

alter table public.investor_interests enable row level security;

drop policy if exists "investor_interests_select" on public.investor_interests;
create policy "investor_interests_select" on public.investor_interests
  for select to authenticated using (
    exists (select 1 from public.investors i where i.id = investor_id)
  );
drop policy if exists "investor_interests_write" on public.investor_interests;
create policy "investor_interests_write" on public.investor_interests
  for all to authenticated
  using (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  )
  with check (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  );

-- 3. NDAs point at their investor --------------------------------------------------
alter table public.ndas add column if not exists investor_id uuid references public.investors(id) on delete set null;
create index if not exists ndas_investor_idx on public.ndas (investor_id);

-- Finds (same name, same salesperson) or creates the investor an NDA row belongs to.
create or replace function public.investor_for_nda(n public.ndas)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  nm text;
  found uuid;
begin
  nm := lower(trim(case
    when n.counterparty_type = 'individual' then concat_ws(' ', n.first_name, n.last_name)
    else coalesce(n.company_name, '')
  end));
  if nm = '' then
    return null;
  end if;

  select i.id into found
  from public.investors i
  where i.counterparty_type = n.counterparty_type
    and lower(trim(case
      when i.counterparty_type = 'individual' then concat_ws(' ', i.first_name, i.last_name)
      else coalesce(i.company_name, '')
    end)) = nm
    and i.sales_id is not distinct from n.sales_id
  limit 1;
  if found is not null then
    return found;
  end if;

  insert into public.investors (
    counterparty_type, first_name, last_name, company_name, legal_form, jurisdiction,
    place_address, registration_agency, registration_number, tax_id, email, tier, sales_id
  ) values (
    n.counterparty_type, n.first_name, n.last_name, n.company_name, n.legal_form, n.jurisdiction,
    n.place_address, n.registration_agency, n.registration_number, n.tax_id, n.email, n.tier, n.sales_id
  ) returning id into found;

  if n.representative_name is not null and trim(n.representative_name) <> '' then
    insert into public.investor_contacts (investor_id, name, position, email, is_signatory)
    values (found, trim(n.representative_name), n.representative_position, n.email, true);
  end if;
  if n.representative_name_2 is not null and trim(n.representative_name_2) <> '' then
    insert into public.investor_contacts (investor_id, name, position, is_signatory)
    values (found, trim(n.representative_name_2), n.representative_position_2, true);
  end if;
  if n.counterparty_type = 'company' and n.email is not null
     and (n.representative_name is null or trim(n.representative_name) = '') then
    insert into public.investor_contacts (investor_id, name, email) values (found, n.email, n.email);
  end if;

  return found;
end;
$$;

revoke all on function public.investor_for_nda(public.ndas) from public, anon, authenticated;

-- Every NDA row gets an investor, whichever page created it (a deal's Add LP, a link, the API).
create or replace function public.ndas_link_investor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.investors;
begin
  if new.investor_id is null then
    new.investor_id := public.investor_for_nda(new);
  else
    select * into inv from public.investors where id = new.investor_id;
    if found then
      new.sales_id := coalesce(new.sales_id, inv.sales_id);
      new.tier := coalesce(new.tier, inv.tier);
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.ndas_link_investor() from public, anon, authenticated;

drop trigger if exists ndas_link_investor_trg on public.ndas;
create trigger ndas_link_investor_trg
  before insert on public.ndas
  for each row execute function public.ndas_link_investor();

-- The investor owns the salesperson and tier; the deal's NDA rows follow (sales visibility on
-- a deal's tracker is decided by ndas.sales_id).
create or replace function public.investors_push_to_ndas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sales_id is distinct from old.sales_id or new.tier is distinct from old.tier then
    update public.ndas set sales_id = new.sales_id, tier = new.tier where investor_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.investors_push_to_ndas() from public, anon, authenticated;

drop trigger if exists investors_push_to_ndas_trg on public.investors;
create trigger investors_push_to_ndas_trg
  after update on public.investors
  for each row execute function public.investors_push_to_ndas();

-- Existing rows.
update public.ndas set investor_id = public.investor_for_nda(ndas) where investor_id is null;

-- 4. Meetings feed the interest matrix ----------------------------------------------
alter table public.meetings add column if not exists investor_id uuid references public.investors(id) on delete set null;
update public.meetings m set investor_id = n.investor_id from public.ndas n where n.id = m.nda_id and m.investor_id is null;

-- A rated deal in a meeting's recap sets the investor's interest in that deal.
create or replace function public.sync_interest_from_meeting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inv uuid;
begin
  select investor_id into inv from public.meetings where id = new.meeting_id;
  if inv is null then
    return new;
  end if;
  insert into public.investor_interests (investor_id, case_id, level, note, source, meeting_id, updated_by, updated_at)
  values (
    inv, new.case_id,
    case new.level when 'interested' then 'interested' when 'maybe' then 'maybe' else 'not_interested' end,
    new.note, 'meeting', new.meeting_id, auth.uid(), now()
  )
  on conflict (investor_id, case_id) do update set
    level = excluded.level,
    note = coalesce(excluded.note, public.investor_interests.note),
    source = 'meeting',
    meeting_id = excluded.meeting_id,
    updated_by = excluded.updated_by,
    updated_at = now();
  return new;
end;
$$;

revoke all on function public.sync_interest_from_meeting() from public, anon, authenticated;

drop trigger if exists meeting_interests_sync on public.meeting_interests;
create trigger meeting_interests_sync
  after insert or update of level, note on public.meeting_interests
  for each row execute function public.sync_interest_from_meeting();

-- A deal opened in a meeting counts as discussed (never overrides an answer already given).
create or replace function public.sync_discussed_from_meeting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.investor_id is not null and new.shown_case_ids is distinct from old.shown_case_ids then
    insert into public.investor_interests (investor_id, case_id, level, source, meeting_id, updated_by)
    select new.investor_id, c, 'discussed', 'meeting', new.id, auth.uid()
    from unnest(new.shown_case_ids) as c
    on conflict (investor_id, case_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_discussed_from_meeting() from public, anon, authenticated;

drop trigger if exists meetings_sync_discussed on public.meetings;
create trigger meetings_sync_discussed
  after update of shown_case_ids on public.meetings
  for each row execute function public.sync_discussed_from_meeting();

-- 5. Links are per investor, valid for a week --------------------------------------------
alter table public.lp_requests alter column case_id drop not null;
alter table public.lp_requests add column if not exists investor_id uuid references public.investors(id) on delete cascade;
alter table public.lp_requests add column if not exists opened_at timestamptz;
alter table public.lp_requests alter column expires_at set default (now() + interval '7 days');
create index if not exists lp_requests_investor_idx on public.lp_requests (investor_id);

-- A salesperson can send a link for their own investors.
drop policy if exists "lp_requests_select_editors" on public.lp_requests;
create policy "lp_requests_select_editors" on public.lp_requests
  for select to authenticated using (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  );
drop policy if exists "lp_requests_insert_editors" on public.lp_requests;
create policy "lp_requests_insert_editors" on public.lp_requests
  for insert to authenticated with check (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  );
drop policy if exists "lp_requests_update_editors" on public.lp_requests;
create policy "lp_requests_update_editors" on public.lp_requests
  for update to authenticated
  using (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  )
  with check (
    public.can_edit_content()
    or exists (select 1 from public.investors i where i.id = investor_id and i.sales_id = auth.uid())
  );
