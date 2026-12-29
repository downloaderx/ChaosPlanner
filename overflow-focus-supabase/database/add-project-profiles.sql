-- Run once in the existing Supabase project's SQL editor.
-- Adds project metadata only; does not modify tasks or user_settings.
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
