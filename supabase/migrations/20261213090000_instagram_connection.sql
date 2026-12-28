alter table public.ig_accounts
  alter column access_token_encrypted drop not null;

alter table public.ig_accounts
  add column ig_app_scoped_id text;

alter table public.ig_accounts
  add column is_test boolean not null default false;

create index ig_accounts_app_scoped_id_idx on public.ig_accounts (ig_app_scoped_id);

grant select (ig_app_scoped_id, is_test) on public.ig_accounts to authenticated;

create table public.data_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  confirmation_code text not null unique,
  instagram_user_id text not null,
  accounts_deleted integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.data_deletion_requests enable row level security;
