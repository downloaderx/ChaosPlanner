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

create table if not exists public.quote_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);

alter table public.quote_notes enable row level security;

drop policy if exists "Users can view their own quote notes" on public.quote_notes;
drop policy if exists "Users can insert their own quote notes" on public.quote_notes;
drop policy if exists "Users can update their own quote notes" on public.quote_notes;
drop policy if exists "Users can delete their own quote notes" on public.quote_notes;

create policy "Users can view their own quote notes"
on public.quote_notes for select
using (auth.uid() = user_id);

create policy "Users can insert their own quote notes"
on public.quote_notes for insert
with check (auth.uid() = user_id);

create policy "Users can update their own quote notes"
on public.quote_notes for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "Users can delete their own quote notes"
on public.quote_notes for delete
using (auth.uid() = user_id);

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
