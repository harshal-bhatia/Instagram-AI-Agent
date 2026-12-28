create table if not exists public.account_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null check (status in ('approved', 'stopped')),
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null
);

alter table public.account_access enable row level security;

drop policy if exists "Users read own access" on public.account_access;
create policy "Users read own access" on public.account_access
  for select to authenticated using ((select auth.uid()) = user_id);

grant select on public.account_access to authenticated;
grant select, insert, update, delete on public.account_access to service_role;

-- accounts that existed before approvals keep working
insert into public.account_access (user_id, status)
select id, 'approved' from auth.users
on conflict (user_id) do nothing;
