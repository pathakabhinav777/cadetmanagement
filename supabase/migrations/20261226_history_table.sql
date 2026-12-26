-- The activity log moves out of the shared data into its own table, so phones no longer download all of it
-- with every change. Pages and the server keep adding entries to state.history as before: a trigger copies each
-- entry here and leaves only the newest 60 (and the last "new academic year") in the shared data. Works with
-- pages opened before this change. Additive; run once.
create table if not exists public.cadetflow_history (
  id text primary key,
  at bigint not null,
  action text not null default '',
  cadet_id text,
  event_id text,
  details text not null default '',
  by_name text,
  saved_by uuid,                                  -- the account whose save brought it (null: the server)
  created_at timestamptz not null default now()
);
create index if not exists cadetflow_history_at on public.cadetflow_history (at desc);
alter table public.cadetflow_history enable row level security;
revoke all on public.cadetflow_history from anon, authenticated;
grant select on public.cadetflow_history to authenticated;
grant select, insert, delete on public.cadetflow_history to service_role;
drop policy if exists "Approved members can view the activity log" on public.cadetflow_history;
create policy "Approved members can view the activity log" on public.cadetflow_history
  for select to authenticated using ((select public.cadetflow_my_access()) is not null);

-- Security definer: members may read the table but nobody writes to it except through this trigger.
create or replace function public.cadetflow_state_history() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if jsonb_typeof(new.state -> 'history') is distinct from 'array' then return new; end if;
  insert into public.cadetflow_history (id, at, action, cadet_id, event_id, details, by_name, saved_by)
  select distinct on (h ->> 'id') h ->> 'id', (h ->> 'at')::numeric::bigint, left(coalesce(h ->> 'action', ''), 100),
         left(h ->> 'cadetId', 128), left(h ->> 'eventId', 128), left(coalesce(h ->> 'details', ''), 4000), left(h ->> 'by', 200), auth.uid()
  from jsonb_array_elements(new.state -> 'history') h
  where length(h ->> 'id') between 1 and 128
    and case when jsonb_typeof(h -> 'at') = 'number' then (h ->> 'at')::numeric between 0 and 100000000000000 else false end
  on conflict (id) do nothing;
  if jsonb_array_length(new.state -> 'history') > 60 then
    new.state := jsonb_set(new.state, '{history}', (
      select coalesce(jsonb_agg(x.h order by x.n), '[]'::jsonb) from (
        select e.h, row_number() over (order by case when jsonb_typeof(e.h -> 'at') = 'number' then (e.h ->> 'at')::numeric else 0 end desc, e.o) n
        from jsonb_array_elements(new.state -> 'history') with ordinality e(h, o)
      ) x where x.n <= 60 or x.h ->> 'action' = 'year-promoted'));
  end if;
  return new;
end $$;
revoke all on function public.cadetflow_state_history() from public, anon, authenticated;

-- Runs after cadetflow_state_guard (triggers fire in name order).
drop trigger if exists cadetflow_state_history on public.cadetflow_state;
create trigger cadetflow_state_history before insert or update on public.cadetflow_state
  for each row execute function public.cadetflow_state_history();

-- Move what is there now.
update public.cadetflow_state set state = state where id = 1;
