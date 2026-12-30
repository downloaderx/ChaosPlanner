-- Legacy quote notes share the items table but are not completed tasks.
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
revoke all on function public.goal_day_counts(date,date) from public,anon;
grant execute on function public.goal_day_counts(date,date) to authenticated;
notify pgrst,'reload schema';
