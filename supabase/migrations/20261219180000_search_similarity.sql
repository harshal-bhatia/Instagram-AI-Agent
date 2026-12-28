drop function if exists public.match_knowledge(
  uuid, public.knowledge_kind[], text[], extensions.vector, uuid[], integer
);

create function public.match_knowledge(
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
  keyword_rank integer,
  -- Null without a message vector or an item vector.
  similarity double precision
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
         s.rank::integer, kw.rank::integer,
         case
           when p_embedding is not null and p.embedding is not null
             then 1 - (p.embedding operator(extensions.<=>) p_embedding)
         end
  from pool as p
  left join semantic as s on s.id = p.id
  left join keyword as kw on kw.id = p.id
  where s.id is not null or kw.id is not null;
$$;

revoke execute on function public.match_knowledge(
  uuid, public.knowledge_kind[], text[], extensions.vector, uuid[], integer
) from public, anon;
grant execute on function public.match_knowledge(
  uuid, public.knowledge_kind[], text[], extensions.vector, uuid[], integer
) to authenticated, service_role;
