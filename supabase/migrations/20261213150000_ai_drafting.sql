alter table public.drafts add column if not exists model text;
alter table public.drafts add column if not exists prompt_version text;

-- The language the AI detected, e.g. "en", "hi-Latn" for Hinglish.
alter table public.drafts add column if not exists language text;

-- Why an event wasn't drafted (spam, no text, AI unavailable, ...).
alter table public.events add column if not exists status_reason text;

