create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ig_account_id uuid not null references public.ig_accounts (id) on delete cascade,
  media_id text not null,
  -- Null when the post has no caption or Instagram couldn't be asked.
  caption text,
  media_type text,
  permalink text,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (ig_account_id, media_id)
);

create index if not exists posts_user_id_idx on public.posts (user_id);

create table if not exists public.owner_replies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ig_account_id uuid not null references public.ig_accounts (id) on delete cascade,
  channel public.channel not null,
  thread_id text not null,
  ig_message_id text not null,
  -- Null for a photo, video or sticker.
  text text,
  raw jsonb not null default '{}',
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (ig_account_id, ig_message_id)
);

create index if not exists owner_replies_thread_idx
  on public.owner_replies (ig_account_id, channel, thread_id, sent_at desc);

create index if not exists owner_replies_user_id_idx
  on public.owner_replies (user_id);

-- Matching owner replies to the drafts this app sent.
create index if not exists drafts_ig_message_id_idx
  on public.drafts (ig_message_id) where ig_message_id is not null;

alter table public.posts enable row level security;
alter table public.owner_replies enable row level security;

drop policy if exists "Users read own posts" on public.posts;
create policy "Users read own posts" on public.posts
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users read own owner replies" on public.owner_replies;
create policy "Users read own owner replies" on public.owner_replies
  for select to authenticated using ((select auth.uid()) = user_id);

grant select on public.posts, public.owner_replies to authenticated;
grant select, insert, update, delete on public.posts, public.owner_replies
  to service_role;
