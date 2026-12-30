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
