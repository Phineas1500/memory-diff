alter table public.observations add column dismissed_at timestamptz;
alter table public.resolutions add column unpublished_at timestamptz;

create index observations_owner_dismissed
  on public.observations (owner_id, id desc) where dismissed_at is not null;

grant update (dismissed_at) on public.observations to authenticated;
grant update (unpublished_at) on public.resolutions to authenticated;

create policy "Review own observations" on public.observations for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create or replace view public.latest_observations
with (security_invoker = true)
as
select distinct on (owner_id, topic, source) id, owner_id, topic, source, claim, dismissed_at
from public.observations
order by owner_id, topic, source, id desc;

create function public.set_observation_dismissed(p_observation_id bigint, p_dismissed boolean)
returns boolean
language sql security invoker set search_path = ''
as $$
  with updated as (
    update public.observations
    set dismissed_at = case when p_dismissed then coalesce(dismissed_at, now()) end
    where id = p_observation_id
      and owner_id = (select auth.uid())
      and p_dismissed is not null
    returning id
  )
  select exists (select 1 from updated);
$$;

create function public.unpublish_decision(p_topic text, p_published_at timestamptz)
returns boolean
language sql security invoker set search_path = ''
as $$
  with updated as (
    update public.resolutions
    set unpublished_at = coalesce(unpublished_at, now())
    where owner_id = (select auth.uid())
      and topic = p_topic
      and published_at = p_published_at
    returning topic
  )
  select exists (select 1 from updated);
$$;

create or replace function public.publish_decision(p_topic text, p_decision text)
returns timestamptz
language sql security invoker set search_path = ''
as $$
  insert into public.resolutions (owner_id, topic, decision)
  values (auth.uid(), p_topic, btrim(p_decision))
  on conflict (owner_id, topic)
  do update set decision = excluded.decision, published_at = now(), unpublished_at = null
  returning published_at;
$$;

create or replace function public.agent_recall(p_token text, p_topic text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account uuid;
  approved jsonb;
begin
  select owner_id into account from private.agent_tokens
    where token_hash = sha256(convert_to(p_token, 'UTF8'));
  if account is null then
    raise sqlstate 'PT401' using message = 'Invalid agent token';
  end if;
  select jsonb_build_object('topic', topic, 'decision', decision, 'published_at', published_at)
    into approved
    from public.resolutions
    where owner_id = account and topic = p_topic and unpublished_at is null;
  return approved;
end;
$$;

revoke all on function public.set_observation_dismissed(bigint, boolean),
  public.unpublish_decision(text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_observation_dismissed(bigint, boolean),
  public.unpublish_decision(text, timestamptz) to authenticated;
