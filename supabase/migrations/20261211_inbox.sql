-- 2026-12-11: the notification inbox (cadetflow-api inbox, inboxRead). Every notification the server sends is also
-- kept here for each person it is for, for 30 days (the reminders job deletes older rows), so it can be read from
-- the bell in the header even when it was swiped away or notifications were off. Additive. Only the server
-- (service role) uses it, so it is granted to service_role explicitly.
create table if not exists public.cadetflow_inbox (
  id text primary key,                 -- made by the server (random UUID)
  user_id uuid not null,
  title text not null,
  body text not null default '',
  url text not null default '',        -- ./?parade=<id> or ./?page=<page>
  tag text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists cadetflow_inbox_user_created on public.cadetflow_inbox (user_id, created_at desc);
create index if not exists cadetflow_inbox_created on public.cadetflow_inbox (created_at);
alter table public.cadetflow_inbox enable row level security;
revoke all on public.cadetflow_inbox from anon, authenticated;
grant select, insert, update, delete on public.cadetflow_inbox to service_role;
