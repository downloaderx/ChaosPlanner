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
