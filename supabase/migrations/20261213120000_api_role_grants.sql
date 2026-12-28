grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;

-- Signed-in users: matches the RLS policies in the earlier migrations.
grant select, update on public.profiles to authenticated;
grant select, update on public.settings to authenticated;
grant select, insert, update, delete on public.knowledge_base to authenticated;
grant select on public.conversations to authenticated;
grant select on public.events to authenticated;
grant select on public.drafts to authenticated;
grant select on public.audit_log to authenticated;
