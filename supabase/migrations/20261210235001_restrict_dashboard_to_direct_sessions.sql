-- OAuth clients use the authenticated role. Reserve dashboard privileges for
-- direct sessions even when additional permissive policies are added later.
create policy "Direct sessions only"
  on public.observations as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

create policy "Direct sessions only"
  on public.resolutions as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

create or replace function public.issue_agent_token(p_source text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  raw_token text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  if auth.jwt() ->> 'client_id' is not null then
    raise insufficient_privilege using message = 'Agent tokens are managed in the Diffy dashboard';
  end if;
  insert into private.agent_tokens (token_hash, owner_id, source)
    values (sha256(convert_to(raw_token, 'UTF8')), auth.uid(), btrim(p_source))
    on conflict (owner_id, source) do update
    set token_hash = excluded.token_hash, created_at = now();
  return raw_token;
end;
$$;

create or replace function public.revoke_agent_token(p_source text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.jwt() ->> 'client_id' is not null then
    raise insufficient_privilege using message = 'Agent tokens are managed in the Diffy dashboard';
  end if;
  delete from private.agent_tokens where owner_id = auth.uid() and source = btrim(p_source);
end;
$$;

-- Register approved OAuth clients explicitly after staging the grant flow.
create table private.oauth_mcp_clients (
  client_id uuid primary key,
  issuer text not null,
  audience text not null,
  source text not null check (char_length(btrim(source)) between 1 and 60)
);

alter table private.oauth_mcp_clients enable row level security;
revoke all on table private.oauth_mcp_clients from public, anon, authenticated;

create function private.oauth_mcp_source()
returns text
language sql stable security definer set search_path = ''
as $$
  select source from private.oauth_mcp_clients
    where client_id::text = auth.jwt() ->> 'client_id'
      and issuer = auth.jwt() ->> 'iss'
      and audience = auth.jwt() ->> 'aud'
      and auth.uid() is not null;
$$;

revoke all on function private.oauth_mcp_source() from public, anon, authenticated;

create function public.oauth_agent_remember(p_topic text, p_claim text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  client_source text := private.oauth_mcp_source();
  observation_id bigint;
begin
  if client_source is null then
    raise insufficient_privilege using message = 'Unapproved OAuth client for Diffy';
  end if;
  insert into public.observations (owner_id, topic, source, claim)
    values (auth.uid(), p_topic, client_source, btrim(p_claim))
    returning id into observation_id;
  return observation_id;
end;
$$;

create function public.oauth_agent_recall(p_topic text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  approved jsonb;
begin
  if private.oauth_mcp_source() is null then
    raise insufficient_privilege using message = 'Unapproved OAuth client for Diffy';
  end if;
  select jsonb_build_object('topic', topic, 'decision', decision, 'published_at', published_at)
    into approved
    from public.resolutions
    where owner_id = auth.uid() and topic = p_topic and unpublished_at is null;
  return approved;
end;
$$;

create function public.oauth_agent_list_topics(p_prefix text)
returns text[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  topics text[];
begin
  if private.oauth_mcp_source() is null then
    raise insufficient_privilege using message = 'Unapproved OAuth client for Diffy';
  end if;
  select array(
    select topic from (
      select topic, created_at as touched_at from public.observations
        where owner_id = auth.uid() and starts_with(topic, p_prefix)
      union all
      select topic, published_at as touched_at from public.resolutions
        where owner_id = auth.uid() and starts_with(topic, p_prefix)
    ) as activity
    group by topic
    order by max(touched_at) desc, topic
    limit 50
  ) into topics;
  return topics;
end;
$$;

revoke all on function public.oauth_agent_remember(text, text), public.oauth_agent_recall(text),
  public.oauth_agent_list_topics(text) from public, anon, authenticated;
grant execute on function public.oauth_agent_remember(text, text), public.oauth_agent_recall(text),
  public.oauth_agent_list_topics(text) to authenticated;
