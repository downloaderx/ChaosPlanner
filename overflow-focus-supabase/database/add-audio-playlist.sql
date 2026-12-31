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
