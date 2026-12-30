-- Daily targets are effective from a date onward. No past targets are invented.
create table if not exists public.user_settings (
 user_id uuid primary key references auth.users(id) on delete cascade,
 daily_goal int not null default 3 check (daily_goal between 1 and 20),
 daily_goal_changed_on date,
 period_focus_text text,
 period_focus_months int not null default 3 check (period_focus_months in (3,6,9,12)),
 period_focus_started_on date,
 period_focus_change_count int not null default 0 check (period_focus_change_count between 0 and 2),
 updated_at timestamptz not null default now()
);
alter table public.user_settings add column if not exists goal_timezone text;
alter table public.user_settings enable row level security;
revoke all on public.user_settings from public, anon, authenticated;
grant select,insert,update on public.user_settings to authenticated;
drop policy if exists "Users can view their own settings" on public.user_settings;
drop policy if exists "Users can insert their own settings" on public.user_settings;
drop policy if exists "Users can update their own settings" on public.user_settings;
create policy "Users can view their own settings" on public.user_settings for select to authenticated using ((select auth.uid())=user_id);
create policy "Users can insert their own settings" on public.user_settings for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Users can update their own settings" on public.user_settings for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

create table if not exists public.daily_goal_history (
 user_id uuid not null references auth.users(id) on delete cascade,
 effective_on date not null,
 goal int not null check (goal between 1 and 20),
 recorded_at timestamptz not null default now(),
 primary key(user_id,effective_on)
);
alter table public.daily_goal_history enable row level security;
revoke all on public.daily_goal_history from public,anon,authenticated;
grant select,insert,update on public.daily_goal_history to authenticated;
drop policy if exists "Read own daily goal history" on public.daily_goal_history;
drop policy if exists "Record own current daily goal" on public.daily_goal_history;
drop policy if exists "Update own current daily goal" on public.daily_goal_history;
create policy "Read own daily goal history" on public.daily_goal_history for select to authenticated using ((select auth.uid())=user_id);
create policy "Record own current daily goal" on public.daily_goal_history for insert to authenticated with check (
 (select auth.uid())=user_id and effective_on=(now() at time zone coalesce((select s.goal_timezone from public.user_settings s where s.user_id=(select auth.uid())),'UTC'))::date
);
create policy "Update own current daily goal" on public.daily_goal_history for update to authenticated using (
 (select auth.uid())=user_id and effective_on=(now() at time zone coalesce((select s.goal_timezone from public.user_settings s where s.user_id=(select auth.uid())),'UTC'))::date
) with check (
 (select auth.uid())=user_id and effective_on=(now() at time zone coalesce((select s.goal_timezone from public.user_settings s where s.user_id=(select auth.uid())),'UTC'))::date
);

create or replace function public.ensure_daily_goal_history(p_timezone text default 'UTC') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare settings public.user_settings%rowtype;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone) then raise exception 'Invalid time zone'; end if;
 insert into public.user_settings(user_id,goal_timezone) values(auth.uid(),p_timezone) on conflict(user_id) do nothing;
 select * into settings from public.user_settings where user_id=auth.uid() for update;
 if settings.goal_timezone is null then
  update public.user_settings set goal_timezone=p_timezone where user_id=auth.uid() returning * into settings;
 end if;
 if not exists(select 1 from public.daily_goal_history where user_id=auth.uid()) then
  insert into public.daily_goal_history(user_id,effective_on,goal) values(auth.uid(),(now() at time zone settings.goal_timezone)::date,settings.daily_goal) on conflict do nothing;
 end if;
 return to_jsonb(settings);
end $$;

create or replace function public.record_daily_goal_change() returns trigger
language plpgsql security invoker set search_path='' as $$
declare goal_day date;
begin
 goal_day:=(now() at time zone coalesce(new.goal_timezone,'UTC'))::date;
 if old.daily_goal_changed_on=goal_day then raise exception 'Daily goal can be changed again tomorrow'; end if;
 insert into public.daily_goal_history(user_id,effective_on,goal) values(new.user_id,goal_day,new.daily_goal)
 on conflict(user_id,effective_on) do update set goal=excluded.goal,recorded_at=now();
 return new;
end $$;
drop trigger if exists record_daily_goal_change on public.user_settings;
create trigger record_daily_goal_change after update of daily_goal on public.user_settings
for each row when (old.daily_goal is distinct from new.daily_goal) execute function public.record_daily_goal_change();

create or replace function public.goal_day_counts(p_from date,p_to date) returns table(day date,completed int)
language plpgsql stable security invoker set search_path='' as $$
declare tz text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Invalid date range'; end if;
 select coalesce(s.goal_timezone,'UTC') into tz from public.user_settings s where s.user_id=auth.uid();
 tz:=coalesce(tz,'UTC');
 return query select (i.finished_at at time zone tz)::date,count(*)::int from public.items i
 where i.user_id=auth.uid() and i.column='log' and i.deleted_at is null
 and not starts_with(coalesce(i.text,''),'[[quote-note]]')
 and i.finished_at >= (p_from::timestamp at time zone tz)
 and i.finished_at < ((p_to+1)::timestamp at time zone tz)
 group by 1;
end $$;
revoke all on function public.ensure_daily_goal_history(text) from public,anon,authenticated;
revoke all on function public.record_daily_goal_change() from public,anon,authenticated;
revoke all on function public.goal_day_counts(date,date) from public,anon,authenticated;
grant execute on function public.ensure_daily_goal_history(text) to authenticated;
grant execute on function public.goal_day_counts(date,date) to authenticated;
create index if not exists items_goal_finished_idx on public.items(user_id,finished_at) where "column"='log' and deleted_at is null;
notify pgrst,'reload schema';
