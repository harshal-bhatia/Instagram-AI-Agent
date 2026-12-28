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
