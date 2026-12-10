create view public.latest_observations
with (security_invoker = true)
as
select distinct on (owner_id, topic, source) id, owner_id, topic, source, claim
from public.observations
order by owner_id, topic, source, id desc;

revoke all on public.latest_observations from public, anon, authenticated;
grant select on public.latest_observations to authenticated;

create function public.publish_decision(p_topic text, p_decision text)
returns timestamptz
language sql security invoker set search_path = ''
as $$
  insert into public.resolutions (owner_id, topic, decision)
  values (auth.uid(), p_topic, btrim(p_decision))
  on conflict (owner_id, topic)
  do update set decision = excluded.decision, published_at = now()
  returning published_at;
$$;

revoke all on function public.publish_decision(text, text) from public, anon, authenticated;
grant execute on function public.publish_decision(text, text) to authenticated;
