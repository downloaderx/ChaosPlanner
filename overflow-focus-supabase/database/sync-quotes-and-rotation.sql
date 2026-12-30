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

-- Preserve the existing IDs so cached server quotes are not imported twice.
insert into public.quote_notes (id,user_id,text,created_at)
select id,user_id,left(btrim(substring(text from length('[[quote-note]]')+1)),220),started_at
from public.items
where text like '[[quote-note]]%' and "column"='log' and deleted_at is null
  and length(btrim(substring(text from length('[[quote-note]]')+1)))>0
on conflict (id) do nothing;

notify pgrst, 'reload schema';
