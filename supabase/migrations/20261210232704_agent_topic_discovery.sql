create function public.agent_list_topics(p_token text, p_prefix text)
returns text[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  account uuid;
  topics text[];
begin
  select owner_id into account from private.agent_tokens
    where token_hash = sha256(convert_to(p_token, 'UTF8'));
  if account is null then
    raise sqlstate 'PT401' using message = 'Invalid agent token';
  end if;

  select array(
    select topic from (
      select topic, created_at as touched_at from public.observations
        where owner_id = account and starts_with(topic, p_prefix)
      union all
      select topic, published_at as touched_at from public.resolutions
        where owner_id = account and starts_with(topic, p_prefix)
    ) as activity
    group by topic
    order by max(touched_at) desc, topic
    limit 50
  ) into topics;
  return topics;
end;
$$;

revoke all on function public.agent_list_topics(text, text) from public, anon, authenticated;
grant execute on function public.agent_list_topics(text, text) to anon;
