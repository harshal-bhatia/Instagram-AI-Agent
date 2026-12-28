alter type public.draft_status add value if not exists 'sending' after 'edited';

-- The inbox lists a user's drafts by status, newest first.
create index if not exists drafts_user_id_status_created_at_idx
  on public.drafts (user_id, status, created_at desc);

