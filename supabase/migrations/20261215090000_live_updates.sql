drop policy if exists "Users receive their own live updates" on realtime.messages;
create policy "Users receive their own live updates"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'user:' || (select auth.uid())::text
  );

create or replace function public.broadcast_inbox_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed jsonb;
begin
  if tg_op = 'DELETE' then
    changed := to_jsonb(old);
  else
    changed := to_jsonb(new);
  end if;

  begin
    perform realtime.send(
      jsonb_build_object(
        'table', tg_table_name,
        'op', lower(tg_op),
        'id', changed -> 'id',
        'status', changed -> 'status',
        -- For drafts, the message they reply to; for events, the event itself.
        'eventId', coalesce(changed -> 'event_id', changed -> 'id')
      ),
      'changed',
      'user:' || (changed ->> 'user_id'),
      true
    );
  exception when others then
    -- A live update is a nicety: never fail the write because of it.
    raise warning 'broadcast_inbox_change: %', sqlerrm;
  end;

  return null;
end;
$$;

revoke execute on function public.broadcast_inbox_change() from public, anon, authenticated;

drop trigger if exists broadcast_event_change on public.events;
create trigger broadcast_event_change
  after insert or update of status on public.events
  for each row execute function public.broadcast_inbox_change();

drop trigger if exists broadcast_draft_change on public.drafts;
create trigger broadcast_draft_change
  after insert or update or delete on public.drafts
  for each row execute function public.broadcast_inbox_change();

create or replace function public.broadcast_draft_progress(
  user_id uuid,
  event_id uuid,
  reply_text text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('eventId', event_id, 'reply', left(reply_text, 2000)),
    'draft-progress',
    'user:' || user_id::text,
    true
  );
end;
$$;

revoke execute on function public.broadcast_draft_progress(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.broadcast_draft_progress(uuid, uuid, text)
  to service_role;

create index if not exists events_conversation_id_received_at_idx
  on public.events (conversation_id, received_at);
