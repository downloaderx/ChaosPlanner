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
