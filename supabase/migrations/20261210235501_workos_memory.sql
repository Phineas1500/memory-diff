-- This endpoint is only callable by the Edge Function after it validates an AuthKit access token.
create function public.workos_memory(p_owner_id uuid, p_action text, p_topic text, p_claim text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  answer jsonb;
begin
  if p_owner_id is null or not exists (select from auth.users where id = p_owner_id) then
    raise insufficient_privilege using message = 'Diffy workspace is unavailable';
  end if;

  case p_action
    when 'agent_remember' then
      insert into public.observations (owner_id, topic, source, claim)
      values (p_owner_id, p_topic, 'ChatGPT', btrim(p_claim))
      returning to_jsonb(id) into answer;
    when 'agent_recall' then
      select jsonb_build_object('topic', topic, 'decision', decision, 'published_at', published_at)
        into answer
        from public.resolutions
        where owner_id = p_owner_id and topic = p_topic and unpublished_at is null;
    when 'agent_list_topics' then
      select to_jsonb(array(
        select topic from (
          select topic, created_at as touched_at from public.observations
            where owner_id = p_owner_id and starts_with(topic, p_topic)
          union all
          select topic, published_at from public.resolutions
            where owner_id = p_owner_id and starts_with(topic, p_topic)
        ) as activity
        group by topic
        order by max(touched_at) desc, topic
        limit 50
      )) into answer;
    else
      raise invalid_parameter_value using message = 'Unknown Diffy memory operation';
  end case;
  return answer;
end;
$$;

revoke all on function public.workos_memory(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.workos_memory(uuid, text, text, text) to service_role;
