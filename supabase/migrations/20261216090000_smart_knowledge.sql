  create extension if not exists vector with schema extensions;

  alter table public.knowledge_base
    add column if not exists embedding extensions.vector(768),
    -- The model that made the vector. A different model means re-embedding.
    add column if not exists embedding_model text,
    add column if not exists search_text tsvector generated always as (
      to_tsvector(
        'simple',
        title || ' ' || content || ' ' || coalesce(metadata ->> 'price', '')
      )
    ) stored,
    -- Characters this item adds to the prompt.
    add column if not exists chars integer generated always as (
      length(title) + length(content) + coalesce(length(metadata ->> 'price'), 0)
    ) stored;

  create index if not exists knowledge_base_search_text_idx
    on public.knowledge_base using gin (search_text);

  -- Rows still waiting for a vector, for the background job.
  create index if not exists knowledge_base_needs_embedding_idx
    on public.knowledge_base (user_id)
    where embedding is null;

  create or replace function public.clear_stale_embedding()
  returns trigger
  language plpgsql
  set search_path = ''
  as $$
  begin
    if (new.title, new.content, new.metadata ->> 'price')
        is distinct from (old.title, old.content, old.metadata ->> 'price')
      and new.embedding::text is not distinct from old.embedding::text then
      new.embedding := null;
      new.embedding_model := null;
    end if;
    return new;
  end;
  $$;

  drop trigger if exists clear_stale_embedding on public.knowledge_base;
  create trigger clear_stale_embedding before update on public.knowledge_base
    for each row execute function public.clear_stale_embedding();

  create or replace function public.knowledge_overview(p_user_id uuid)
  returns jsonb
  language sql
  stable
  set search_path = ''
  as $$
    with items as (
      select
        kind,
        title,
        metadata ->> 'price' as price,
        chars,
        embedding is not null as embedded
      from public.knowledge_base
      where user_id = p_user_id
    ),
    priced as (
      select
        title,
        price,
        replace((regexp_match(price, '\d[\d,]*(?:\.\d+)?'))[1], ',', '')::numeric
          as amount
      from items
      where kind = 'product' and price is not null
    )
    select jsonb_build_object(
      'items', (select count(*) from items),
      'chars', (select coalesce(sum(chars), 0) from items),
      'searchable', (select count(*) from items where kind <> 'brand_profile'),
      'embedded',
        (select count(*) from items where kind <> 'brand_profile' and embedded),
      'counts', (
        select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb)
        from (select kind, count(*) as n from items group by kind) as k
      ),
      'priceMin', (select min(amount) from priced),
      'priceMax', (select max(amount) from priced),
      'cheapest', (
        select coalesce(
          jsonb_agg(jsonb_build_object('title', title, 'price', price)
                    order by amount),
          '[]'::jsonb
        )
        from (
          select title, price, amount from priced
          where amount is not null
          order by amount
          limit 3
        ) as c
      )
    );
  $$;

  create or replace function public.match_knowledge(
    p_user_id uuid,
    p_kinds public.knowledge_kind[],
    p_keywords text[],
    p_embedding extensions.vector(768) default null,
    p_exclude uuid[] default '{}',
    p_count integer default 20
  )
  returns table (
    id uuid,
    kind public.knowledge_kind,
    title text,
    content text,
    metadata jsonb,
    chars integer,
    semantic_rank integer,
    keyword_rank integer
  )
  language sql
  stable
  set search_path = ''
  as $$
    with pool as (
      select k.id, k.kind, k.title, k.content, k.metadata, k.chars,
            k.embedding, k.search_text
      from public.knowledge_base as k
      where k.user_id = p_user_id
        and k.kind = any (p_kinds)
        and not (k.id = any (coalesce(p_exclude, '{}')))
    ),
    query as (
      select case
        when coalesce(cardinality(p_keywords), 0) > 0
          then to_tsquery('simple', array_to_string(p_keywords, ' | '))
      end as q
    ),
    semantic as (
      select p.id,
            row_number() over (
              order by p.embedding operator(extensions.<=>) p_embedding
            ) as rank
      from pool as p
      where p_embedding is not null and p.embedding is not null
      order by p.embedding operator(extensions.<=>) p_embedding
      limit p_count
    ),
    keyword as (
      select p.id,
            row_number() over (
              order by ts_rank_cd(p.search_text, query.q) desc
            ) as rank
      from pool as p, query
      where query.q is not null and p.search_text @@ query.q
      order by ts_rank_cd(p.search_text, query.q) desc
      limit p_count
    )
    select p.id, p.kind, p.title, p.content, p.metadata, p.chars,
          s.rank::integer, kw.rank::integer
    from pool as p
    left join semantic as s on s.id = p.id
    left join keyword as kw on kw.id = p.id
    where s.id is not null or kw.id is not null;
  $$;

  revoke execute on function public.knowledge_overview(uuid) from public, anon;
  revoke execute on function public.match_knowledge(
    uuid, public.knowledge_kind[], text[], extensions.vector, uuid[], integer
  ) from public, anon;
  grant execute on function public.knowledge_overview(uuid)
    to authenticated, service_role;
  grant execute on function public.match_knowledge(
    uuid, public.knowledge_kind[], text[], extensions.vector, uuid[], integer
  ) to authenticated, service_role;
  revoke execute on function public.clear_stale_embedding() from public, anon, authenticated;

  alter table public.drafts
    add column if not exists knowledge jsonb not null default '{}'::jsonb;

  insert into storage.buckets (id, name, public, file_size_limit)
  values ('knowledge-uploads', 'knowledge-uploads', false, 10485760)
  on conflict (id) do update set file_size_limit = excluded.file_size_limit;

  -- Each user works only inside their own folder: <user id>/<file>.
  drop policy if exists "Users upload knowledge files to their own folder" on storage.objects;
  create policy "Users upload knowledge files to their own folder"
    on storage.objects for insert to authenticated
    with check (
      bucket_id = 'knowledge-uploads'
      and (storage.foldername(name))[1] = (select auth.uid())::text
    );

  drop policy if exists "Users read their own knowledge uploads" on storage.objects;
  create policy "Users read their own knowledge uploads"
    on storage.objects for select to authenticated
    using (
      bucket_id = 'knowledge-uploads'
      and (storage.foldername(name))[1] = (select auth.uid())::text
    );

  drop policy if exists "Users delete their own knowledge uploads" on storage.objects;
  create policy "Users delete their own knowledge uploads"
    on storage.objects for delete to authenticated
    using (
      bucket_id = 'knowledge-uploads'
      and (storage.foldername(name))[1] = (select auth.uid())::text
    );