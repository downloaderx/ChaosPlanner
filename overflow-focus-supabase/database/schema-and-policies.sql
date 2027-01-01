-- Use this only if you are creating the Supabase table from scratch.
-- If you already created the `items` table and policies, you do not need to run this again.

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  column text not null check (column in ('thoughts', 'setaside', 'focus', 'log')),
  text text not null,
  project_tag text null,
  image_url text null,
  image_alt text null,
  started_at timestamptz not null default now(),
  finished_at timestamptz null,
  deleted_at timestamptz null
);

alter table public.items
add column if not exists project_tag text null;

alter table public.items
add column if not exists deleted_at timestamptz null;

alter table public.items
add column if not exists image_url text null;

alter table public.items
add column if not exists image_alt text null;

alter table public.items enable row level security;

drop policy if exists "Users can view their own items" on public.items;
drop policy if exists "Users can insert their own items" on public.items;
drop policy if exists "Users can update their own items" on public.items;
drop policy if exists "Users can delete their own items" on public.items;

create policy "Users can view their own items"
on public.items for select
using (auth.uid() = user_id);

create policy "Users can insert their own items"
on public.items for insert
with check (auth.uid() = user_id);

create policy "Users can update their own items"
on public.items for update
using (auth.uid() = user_id);

create policy "Users can delete their own items"
on public.items for delete
using (auth.uid() = user_id);

-- Quotes are separate from completed tasks. Keep legacy rows as a backup.
create table if not exists public.quote_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists quote_notes_owner_created_idx on public.quote_notes (user_id, created_at desc, id desc);
alter table public.quote_notes enable row level security;
revoke all on public.quote_notes from public, anon, authenticated;
grant select,insert,update,delete on public.quote_notes to authenticated;
drop policy if exists "Users can view their own quote notes" on public.quote_notes;
drop policy if exists "Users can insert their own quote notes" on public.quote_notes;
drop policy if exists "Users can update their own quote notes" on public.quote_notes;
drop policy if exists "Users can delete their own quote notes" on public.quote_notes;
create policy "Users can view their own quote notes" on public.quote_notes for select to authenticated using ((select auth.uid())=user_id);
create policy "Users can insert their own quote notes" on public.quote_notes for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Users can update their own quote notes" on public.quote_notes for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy "Users can delete their own quote notes" on public.quote_notes for delete to authenticated using ((select auth.uid())=user_id);

create table if not exists public.quote_rotation_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rotation_minutes integer not null default 5 check (rotation_minutes in (1,3,5,10,15,30)),
  rotation_started_at timestamptz not null default now(),
  rotation_offset integer not null default 0 check (rotation_offset>=0),
  updated_at timestamptz not null default now()
);
alter table public.quote_rotation_settings enable row level security;
revoke all on public.quote_rotation_settings from public, anon, authenticated;
grant select,insert,update on public.quote_rotation_settings to authenticated;
drop policy if exists quote_rotation_select_own on public.quote_rotation_settings;
drop policy if exists quote_rotation_insert_own on public.quote_rotation_settings;
drop policy if exists quote_rotation_update_own on public.quote_rotation_settings;
create policy quote_rotation_select_own on public.quote_rotation_settings for select to authenticated using ((select auth.uid())=user_id);
create policy quote_rotation_insert_own on public.quote_rotation_settings for insert to authenticated with check ((select auth.uid())=user_id);
create policy quote_rotation_update_own on public.quote_rotation_settings for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);



create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_goal int not null default 3 check (daily_goal between 1 and 20),
  daily_goal_changed_on date null,
  period_focus_text text null,
  period_focus_months int not null default 3 check (period_focus_months in (3, 6, 9, 12)),
  period_focus_started_on date null,
  period_focus_change_count int not null default 0 check (period_focus_change_count between 0 and 2),
  updated_at timestamptz not null default now()
);

alter table public.user_settings
add column if not exists period_focus_text text null;

alter table public.user_settings
add column if not exists period_focus_months int not null default 3 check (period_focus_months in (3, 6, 9, 12));

alter table public.user_settings
add column if not exists period_focus_started_on date null;

alter table public.user_settings
add column if not exists period_focus_change_count int not null default 0 check (period_focus_change_count between 0 and 2);

alter table public.user_settings enable row level security;

drop policy if exists "Users can view their own settings" on public.user_settings;
drop policy if exists "Users can insert their own settings" on public.user_settings;
drop policy if exists "Users can update their own settings" on public.user_settings;

create policy "Users can view their own settings"
on public.user_settings for select
using (auth.uid() = user_id);

create policy "Users can insert their own settings"
on public.user_settings for insert
with check (auth.uid() = user_id);

create policy "Users can update their own settings"
on public.user_settings for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create table if not exists public.project_profiles (
  user_id uuid not null references auth.users(id) on delete cascade,
  project_tag text not null check (char_length(project_tag) between 1 and 40),
  description text not null default '' check (char_length(description) <= 320),
  keywords text[] not null default '{}' check (cardinality(keywords) <= 12),
  motivation text not null default '' check (char_length(motivation) <= 500),
  quote text not null default '' check (char_length(quote) <= 300),
  image_url text not null default '' check (char_length(image_url) <= 600000),
  updated_at timestamptz not null default now(),
  primary key (user_id, project_tag)
);

alter table public.project_profiles enable row level security;
revoke all on public.project_profiles from public, anon, authenticated;
grant select, insert, update, delete on public.project_profiles to authenticated;

drop policy if exists "Users manage their own project profiles" on public.project_profiles;
create policy "Users manage their own project profiles"
on public.project_profiles for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- Private account audio. Existing tasks and project profiles are unchanged.
insert into storage.buckets (id, name, public, file_size_limit)
values ('focus-audio', 'focus-audio', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

create table if not exists public.user_audio_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  file_path text,
  original_name text not null default '' check (char_length(original_name) <= 255),
  file_size integer check (file_size between 1 and 52428800),
  mime_type text not null default '' check (char_length(mime_type) <= 120),
  updated_at timestamptz not null default now(),
  constraint audio_path_owned_by_user check (
    file_path is null or file_path ~ ('^' || user_id::text || '/[a-f0-9-]{36}[.][a-z0-9]{1,8}$')
  ),
  constraint audio_default_has_no_file check (
    (file_path is null and original_name = '' and file_size is null and mime_type = '')
    or (file_path is not null and original_name <> '' and file_size is not null)
  )
);
alter table public.user_audio_settings enable row level security;
revoke all on public.user_audio_settings from public, anon, authenticated;
grant select, insert, update on public.user_audio_settings to authenticated;
drop policy if exists "Users manage their own audio selection" on public.user_audio_settings;
create policy "Users manage their own audio selection"
on public.user_audio_settings for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their own focus audio files" on storage.objects;
create policy "Users manage their own focus audio files"
on storage.objects for all to authenticated
using (bucket_id = 'focus-audio' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'focus-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);

notify pgrst, 'reload schema';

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

-- Keep task ownership rules while avoiding per-row auth lookups and excess grants.
revoke all on public.items from public, anon, authenticated;
grant select,insert,update,delete on public.items to authenticated;
alter policy "Users can view their own items" on public.items to authenticated using ((select auth.uid())=user_id);
alter policy "Users can insert their own items" on public.items to authenticated with check ((select auth.uid())=user_id);
alter policy "Users can update their own items" on public.items to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
alter policy "Users can delete their own items" on public.items to authenticated using ((select auth.uid())=user_id);
do $$ begin
 if to_regprocedure('public.rls_auto_enable()') is not null then
  revoke execute on function public.rls_auto_enable() from public,anon,authenticated;
 end if;
end $$;
notify pgrst,'reload schema';

-- Keep uploaded tracks independently from the currently selected audio.
create table if not exists public.user_audio_tracks (
  file_path text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  original_name text not null check (char_length(original_name) between 1 and 255),
  file_size integer not null check (file_size between 1 and 52428800),
  mime_type text not null default '' check (char_length(mime_type) <= 120),
  created_at timestamptz not null default now(),
  constraint playlist_path_owned_by_user check (
    file_path ~ ('^' || user_id::text || '/[a-f0-9-]{36}[.][a-z0-9]{1,8}$')
  )
);
create index if not exists user_audio_tracks_owner_created_idx
  on public.user_audio_tracks (user_id, created_at desc, file_path);
alter table public.user_audio_tracks enable row level security;
revoke all on public.user_audio_tracks from public, anon, authenticated;
grant select, insert on public.user_audio_tracks to authenticated;
drop policy if exists "Users read their own audio tracks" on public.user_audio_tracks;
create policy "Users read their own audio tracks"
  on public.user_audio_tracks for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users add their own audio tracks" on public.user_audio_tracks;
create policy "Users add their own audio tracks"
  on public.user_audio_tracks for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Preserve the existing upload and selection without moving or downloading files.
insert into public.user_audio_tracks (file_path, user_id, original_name, file_size, mime_type, created_at)
select file_path, user_id, original_name, file_size, mime_type, updated_at
from public.user_audio_settings where file_path is not null
on conflict (file_path) do nothing;

-- Older open tabs can still write the single-track settings. Keep those uploads too.
create or replace function public.remember_selected_audio_track()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.file_path is not null then
    insert into public.user_audio_tracks (file_path, user_id, original_name, file_size, mime_type)
    values (new.file_path, new.user_id, new.original_name, new.file_size, new.mime_type)
    on conflict (file_path) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.remember_selected_audio_track() from public, anon;
grant execute on function public.remember_selected_audio_track() to authenticated;
drop trigger if exists remember_selected_audio_track on public.user_audio_settings;
create trigger remember_selected_audio_track after insert or update on public.user_audio_settings
  for each row execute function public.remember_selected_audio_track();

-- A legacy client used to delete the previous file when choosing default music.
-- Playlist tracks must survive that request; unrelated Storage buckets are unaffected.
drop policy if exists "Keep saved playlist files" on storage.objects;
create policy "Keep saved playlist files" on storage.objects as restrictive
  for delete to authenticated
  using (bucket_id <> 'focus-audio' or not exists (
    select 1 from public.user_audio_tracks where file_path = storage.objects.name
  ));

notify pgrst, 'reload schema';

-- User-saved links only. No Spotify tokens, media, or playlist contents are stored.
create table if not exists public.user_spotify_playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  playlist_id text not null check (playlist_id ~ '^[A-Za-z0-9]{22}$'),
  created_at timestamptz not null default now(),
  unique (user_id, playlist_id)
);
create index if not exists user_spotify_playlists_owner_created_idx
  on public.user_spotify_playlists (user_id, created_at desc, id desc);
alter table public.user_spotify_playlists enable row level security;
revoke all on public.user_spotify_playlists from public, anon, authenticated;
grant select, insert, delete on public.user_spotify_playlists to authenticated;
drop policy if exists "Users read their own Spotify links" on public.user_spotify_playlists;
create policy "Users read their own Spotify links" on public.user_spotify_playlists
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users add their own Spotify links" on public.user_spotify_playlists;
create policy "Users add their own Spotify links" on public.user_spotify_playlists
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users delete their own Spotify links" on public.user_spotify_playlists;
create policy "Users delete their own Spotify links" on public.user_spotify_playlists
  for delete to authenticated using ((select auth.uid()) = user_id);
notify pgrst, 'reload schema';

-- Album metadata is optional; existing standalone tracks remain unchanged.
alter table public.user_audio_tracks
  add column if not exists album_id uuid,
  add column if not exists album_name text not null default '',
  add column if not exists track_number integer;
alter table public.user_audio_tracks drop constraint if exists audio_track_album_metadata;
alter table public.user_audio_tracks add constraint audio_track_album_metadata check (
  (album_id is null and album_name = '' and track_number is null)
  or (album_id is not null and char_length(btrim(album_name)) between 1 and 120 and track_number is not null and track_number between 1 and 1000000)
);
create unique index if not exists user_audio_tracks_album_position_idx
  on public.user_audio_tracks (user_id, album_id, track_number);
notify pgrst, 'reload schema';
