create type public.channel as enum ('dm', 'comment');

create type public.ig_account_status as enum ('active', 'token_expired', 'disconnected');

create type public.event_status as enum ('received', 'processing', 'drafted', 'ignored', 'failed');

create type public.reply_type as enum ('dm', 'comment_reply', 'private_reply');

create type public.draft_status as enum (
  'pending', 'approved', 'edited', 'rejected', 'sent', 'failed', 'expired'
);

create type public.decision_source as enum ('dashboard', 'email', 'slack', 'telegram', 'auto');

create type public.knowledge_kind as enum ('brand_profile', 'product', 'faq', 'policy');

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ig_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ig_user_id text not null unique,
  username text not null,
  display_name text,
  profile_picture_url text,
  access_token_encrypted text not null,
  token_expires_at timestamptz not null,
  status public.ig_account_status not null default 'active',
  connected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ig_accounts_user_id_idx on public.ig_accounts (user_id);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ig_account_id uuid not null references public.ig_accounts (id) on delete cascade,
  channel public.channel not null,
  external_id text not null,
  participant_ig_id text not null,
  participant_username text,
  media_id text,
  last_message_at timestamptz,
  reply_window_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ig_account_id, channel, external_id)
);

create index conversations_user_id_last_message_idx
  on public.conversations (user_id, last_message_at desc);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ig_account_id uuid not null references public.ig_accounts (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  channel public.channel not null,
  ig_event_id text not null,
  sender_ig_id text not null,
  sender_username text,
  text text,
  media_id text,
  parent_comment_id text,
  raw jsonb not null,
  status public.event_status not null default 'received',
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (ig_account_id, ig_event_id)
);

create index events_user_id_received_idx on public.events (user_id, received_at desc);

create index events_conversation_id_idx on public.events (conversation_id);

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ig_account_id uuid not null references public.ig_accounts (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  reply_type public.reply_type not null,
  text text not null,
  edited_text text,
  intent text,
  confidence real check (confidence between 0 and 1),
  needs_human boolean not null default false,
  ai_reason text,
  status public.draft_status not null default 'pending',
  expires_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  decided_via public.decision_source,
  decided_at timestamptz,
  sent_at timestamptz,
  ig_message_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index drafts_user_id_status_created_idx
  on public.drafts (user_id, status, created_at desc);

create index drafts_event_id_idx on public.drafts (event_id);

create table public.settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  require_approval_dms boolean not null default true,
  require_approval_comments boolean not null default true,
  -- Intents that may be sent without approval, e.g. {'price_question'}.
  auto_send_intents text[] not null default '{}',
  tone text not null default 'friendly',
  reply_language text not null default 'match_customer',
  blocked_words text[] not null default '{}',
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text not null default 'UTC',
  notify_email boolean not null default true,
  notify_slack boolean not null default false,
  notify_telegram boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.knowledge_base (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind public.knowledge_kind not null,
  title text not null,
  content text not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index knowledge_base_user_id_kind_idx on public.knowledge_base (user_id, kind);

create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- null when the system or the AI acted.
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index audit_log_user_id_created_idx on public.audit_log (user_id, created_at desc);

create trigger set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.ig_accounts
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.conversations
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.drafts
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.settings
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.knowledge_base
  for each row execute function public.set_updated_at();

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name');

  insert into public.settings (user_id)
  values (new.id);

  return new;
end;
$$;

-- Only the trigger may call it, not API clients.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.ig_accounts enable row level security;
alter table public.conversations enable row level security;
alter table public.events enable row level security;
alter table public.drafts enable row level security;
alter table public.settings enable row level security;
alter table public.knowledge_base enable row level security;
alter table public.audit_log enable row level security;

-- profiles: read and update your own
create policy "Users read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Users update own profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Read-only for users; written by the server
create policy "Users read own ig accounts" on public.ig_accounts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users read own conversations" on public.conversations
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users read own events" on public.events
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users read own drafts" on public.drafts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users read own audit log" on public.audit_log
  for select to authenticated using ((select auth.uid()) = user_id);

-- settings: read and update your own (the row is created on signup)
create policy "Users read own settings" on public.settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users update own settings" on public.settings
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- knowledge_base: full control over your own entries
create policy "Users read own knowledge" on public.knowledge_base
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users add own knowledge" on public.knowledge_base
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own knowledge" on public.knowledge_base
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own knowledge" on public.knowledge_base
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke select on public.ig_accounts from anon, authenticated;
grant select (
  id, user_id, ig_user_id, username, display_name, profile_picture_url,
  token_expires_at, status, connected_at, created_at, updated_at
) on public.ig_accounts to authenticated;
