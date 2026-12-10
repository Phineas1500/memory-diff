create schema if not exists private;

create table public.observations (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users on delete cascade,
  topic text not null check (topic ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  source text not null check (char_length(source) between 1 and 60),
  claim text not null check (char_length(btrim(claim)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index observations_owner_topic_latest
  on public.observations (owner_id, topic, id desc);

create table public.resolutions (
  owner_id uuid not null references auth.users on delete cascade,
  topic text not null check (topic ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  decision text not null check (char_length(btrim(decision)) between 1 and 2000),
  published_at timestamptz not null default now(),
  primary key (owner_id, topic)
);

create table private.agent_tokens (
  token_hash bytea primary key,
  owner_id uuid not null references auth.users on delete cascade,
  source text not null check (char_length(btrim(source)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (owner_id, source)
);

alter table public.observations enable row level security;
alter table public.resolutions enable row level security;
alter table private.agent_tokens enable row level security;

revoke all on public.observations, public.resolutions from public, anon, authenticated;
grant select on public.observations, public.resolutions to authenticated;
grant insert (owner_id, topic, decision), update (decision, published_at)
  on public.resolutions to authenticated;

create policy "Read own observations" on public.observations for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "Read own resolutions" on public.resolutions for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "Publish own resolutions" on public.resolutions for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "Update own resolutions" on public.resolutions for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

alter publication supabase_realtime add table public.observations, public.resolutions;

create function public.issue_agent_token(p_source text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  raw_token text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  insert into private.agent_tokens (token_hash, owner_id, source)
    values (sha256(convert_to(raw_token, 'UTF8')), auth.uid(), btrim(p_source))
    on conflict (owner_id, source) do update
    set token_hash = excluded.token_hash, created_at = now();
  return raw_token;
end;
$$;

create function public.revoke_agent_token(p_source text)
returns void
language sql security definer set search_path = ''
as $$
  delete from private.agent_tokens where owner_id = auth.uid() and source = btrim(p_source);
$$;

create function public.agent_remember(p_token text, p_topic text, p_claim text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  observation_id bigint;
begin
  insert into public.observations (owner_id, topic, source, claim)
    select owner_id, p_topic, source, btrim(p_claim)
    from private.agent_tokens
    where token_hash = sha256(convert_to(p_token, 'UTF8'))
    returning id into observation_id;
  if observation_id is null then
    raise sqlstate 'PT401' using message = 'Invalid agent token';
  end if;
  return observation_id;
end;
$$;

create function public.agent_recall(p_token text, p_topic text)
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
    into approved from public.resolutions where owner_id = account and topic = p_topic;
  return approved;
end;
$$;

revoke all on function public.issue_agent_token(text), public.revoke_agent_token(text),
  public.agent_remember(text, text, text), public.agent_recall(text, text)
  from public, anon, authenticated;
grant execute on function public.issue_agent_token(text), public.revoke_agent_token(text)
  to authenticated;
grant execute on function public.agent_remember(text, text, text), public.agent_recall(text, text)
  to anon;
