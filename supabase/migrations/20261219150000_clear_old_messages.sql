alter table public.events add column if not exists cleared_at timestamptz;
alter table public.drafts add column if not exists cleared_at timestamptz;

create index if not exists events_uncleared_received_idx
  on public.events (received_at) where cleared_at is null;

create or replace function public.clear_old_messages(p_days integer default 30)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  cutoff timestamptz := now() - make_interval(days => greatest(p_days, 1));
  messages integer;
  replies integer;
  shop_replies integer;
  threads integer;
  captions integer;
begin
  update public.drafts as d
  set
    text = '',
    edited_text = case when d.edited_text is not null then '' end,
    ai_reason = null,
    knowledge = '{}'::jsonb,
    error = null,
    cleared_at = now()
  from public.events as e
  where d.event_id = e.id
    and e.received_at < cutoff
    and d.cleared_at is null;
  get diagnostics replies = row_count;

  update public.events
  set
    text = null,
    raw = '{}'::jsonb,
    sender_username = null,
    sender_ig_id = 'h:' || md5(ig_account_id::text || ':' || sender_ig_id),
    media_id = null,
    parent_comment_id = null,
    status_reason = null,
    conversation_id = null,
    cleared_at = now()
  where received_at < cutoff
    and cleared_at is null;
  get diagnostics messages = row_count;

  delete from public.owner_replies where sent_at < cutoff;
  get diagnostics shop_replies = row_count;

  delete from public.conversations
  where coalesce(last_message_at, created_at) < cutoff;
  get diagnostics threads = row_count;

  delete from public.posts where fetched_at < cutoff;
  get diagnostics captions = row_count;

  return jsonb_build_object(
    'messages', messages,
    'replies', replies,
    'ownerReplies', shop_replies,
    'conversations', threads,
    'posts', captions
  );
end;
$$;

revoke execute on function public.clear_old_messages(integer)
  from public, anon, authenticated;
grant execute on function public.clear_old_messages(integer) to service_role;

create or replace function public.account_insights(
  p_user_id uuid,
  p_days integer,
  p_timezone text default 'UTC'
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with bounds as (
    select
      d.days,
      (now() at time zone p_timezone)::date as today,
      ((now() at time zone p_timezone)::date - (d.days - 1))::timestamp
        at time zone p_timezone as starts_at
    from (select least(greatest(p_days, 1), 366) as days) as d
  ),
  messages as (
    select
      e.id,
      e.channel,
      case
        when e.cleared_at is null
          then 'h:' || md5(e.ig_account_id::text || ':' || e.sender_ig_id)
        else e.sender_ig_id
      end as customer,
      e.status,
      e.received_at,
      e.received_at at time zone p_timezone as local_at
    from public.events as e
    cross join bounds as b
    where e.received_at >= b.starts_at
      and (
        e.user_id = p_user_id
        or (
          p_user_id is null
          and not exists (
            select 1 from public.ig_accounts as a
            where a.id = e.ig_account_id and a.is_test
          )
        )
      )
  ),
  -- Each message once, with its newest draft if it has one.
  results as (
    select
      m.*,
      d.intent,
      d.confidence,
      d.needs_human,
      d.sent_at,
      case
        when d.id is null and m.status = 'ignored' then 'ignored'
        when d.id is null and m.status = 'failed' then 'failed'
        when d.id is null then 'waiting'
        when d.status = 'sent' and d.decided_via = 'auto' then 'automatic'
        when d.status = 'sent' and d.edited_text is not null then 'edited'
        when d.status = 'sent' then 'as_written'
        when d.status in ('rejected', 'expired', 'failed') then d.status::text
        else 'waiting'
      end as outcome
    from messages as m
    left join lateral (
      select *
      from public.drafts as d
      where d.event_id = m.id
      order by d.created_at desc, d.id
      limit 1
    ) as d on true
  ),
  replied as (
    select extract(epoch from sent_at - received_at) as seconds
    from results
    where outcome in ('automatic', 'edited', 'as_written')
      and sent_at >= received_at
  )
  select jsonb_build_object(
    'messages', (select count(*) from results),
    -- The same length of time just before, up to the same time of day.
    'previousMessages', (
      select count(*)
      from public.events as e
      cross join bounds as b
      where e.received_at >= b.starts_at - make_interval(days => b.days)
        and e.received_at < now() - make_interval(days => b.days)
        and (
          e.user_id = p_user_id
          or (
            p_user_id is null
            and not exists (
              select 1 from public.ig_accounts as a
              where a.id = e.ig_account_id and a.is_test
            )
          )
        )
    ),
    'customers', (select count(distinct customer) from results),
    'days', (
      select jsonb_agg(
        jsonb_build_object(
          'day', g.day::date,
          'dms', coalesce(n.dms, 0),
          'comments', coalesce(n.comments, 0)
        )
        order by g.day
      )
      from bounds as b
      cross join lateral generate_series(
        (b.today - (b.days - 1))::timestamp, b.today::timestamp, interval '1 day'
      ) as g (day)
      left join (
        select
          local_at::date as day,
          count(*) filter (where channel = 'dm') as dms,
          count(*) filter (where channel = 'comment') as comments
        from results
        group by 1
      ) as n on n.day = g.day::date
    ),
    'hours', (
      select jsonb_agg(coalesce(n.total, 0) order by h.hour)
      from generate_series(0, 23) as h (hour)
      left join (
        select extract(hour from local_at)::integer as hour, count(*) as total
        from results
        group by 1
      ) as n on n.hour = h.hour
    ),
    'outcomes', (
      select coalesce(jsonb_object_agg(outcome, total), '{}'::jsonb)
      from (select outcome, count(*) as total from results group by 1) as o
    ),
    'intents', (
      select coalesce(jsonb_agg(to_jsonb(i) order by i.total desc, i.intent), '[]'::jsonb)
      from (
        select
          intent,
          count(*) as total,
          count(*) filter (where outcome = 'as_written') as "asWritten",
          count(*) filter (where outcome = 'edited') as edited,
          count(*) filter (where outcome = 'rejected') as rejected
        from results
        where intent is not null
        group by intent
      ) as i
    ),
    'medianReplySeconds', (
      select percentile_cont(0.5) within group (order by seconds) from replied
    ),
    'withinHour', (select count(*) from replied where seconds <= 3600),
    'flagged', (select count(*) from results where needs_human),
    'averageConfidence', (select avg(confidence) from results)
  );
$$;

revoke execute on function public.account_insights(uuid, integer, text)
  from public, anon;
grant execute on function public.account_insights(uuid, integer, text)
  to authenticated, service_role;
