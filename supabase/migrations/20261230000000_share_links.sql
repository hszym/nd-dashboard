-- Short public links to meeting presentations (/s/<code>), valid for 48 hours.

create table if not exists public.share_links (
  code text primary key,
  case_ids uuid[] not null,
  prepared_for text not null,
  expires_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- No policies on purpose: only the server (service role) reads and writes these.
alter table public.share_links enable row level security;
