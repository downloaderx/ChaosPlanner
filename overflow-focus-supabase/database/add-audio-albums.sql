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
