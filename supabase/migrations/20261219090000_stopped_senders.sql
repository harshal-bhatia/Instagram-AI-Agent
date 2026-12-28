create table if not exists public.stopped_senders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ig_account_id uuid not null references public.ig_accounts (id) on delete cascade,
  sender_ig_id text not null,
  sender_username text,
  created_at timestamptz not null default now(),
  unique (ig_account_id, sender_ig_id)
);

create index if not exists stopped_senders_user_id_idx
  on public.stopped_senders (user_id, created_at desc);

create index if not exists stopped_senders_username_idx
  on public.stopped_senders (ig_account_id, sender_username)
  where sender_username is not null;

alter table public.stopped_senders enable row level security;

drop policy if exists "Users read own stopped senders" on public.stopped_senders;
create policy "Users read own stopped senders" on public.stopped_senders
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users add own stopped senders" on public.stopped_senders;
create policy "Users add own stopped senders" on public.stopped_senders
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.ig_accounts a
      where a.id = ig_account_id and a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users remove own stopped senders" on public.stopped_senders;
create policy "Users remove own stopped senders" on public.stopped_senders
  for delete to authenticated using ((select auth.uid()) = user_id);

-- No update: a sender is added or removed, never changed.
grant select, insert, delete on public.stopped_senders to authenticated;
grant select, insert, update, delete on public.stopped_senders to service_role;
