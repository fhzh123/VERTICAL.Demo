begin;

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  display_name text not null,
  slack_user_id text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  agent text not null check (agent in ('law', 'proposal')),
  title text not null,
  turn_count integer not null default 0 check (turn_count between 0 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  attachment jsonb,
  created_at timestamptz not null default now()
);

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  user_id uuid not null,
  user_message_id uuid not null references public.chat_messages (id),
  client_request_id uuid not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  stage text check (stage in ('planning', 'collecting', 'writing')),
  error_code text,
  worker_id text,
  heartbeat_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  unique (user_id, client_request_id)
);

create table public.worker_status (
  worker_id text primary key,
  last_seen_at timestamptz not null
);

create index chat_sessions_user_updated_idx on public.chat_sessions (user_id, updated_at desc);
create index chat_messages_session_created_idx on public.chat_messages (session_id, created_at);
create index agent_runs_session_created_idx on public.agent_runs (session_id, created_at desc);
create index agent_runs_user_message_idx on public.agent_runs (user_message_id);
create index agent_runs_queue_idx on public.agent_runs (created_at, id) where status = 'queued';
create unique index agent_runs_one_active_per_user on public.agent_runs (user_id)
  where status in ('queued', 'running');

alter table public.profiles enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.agent_runs enable row level security;
alter table public.worker_status enable row level security;

revoke all on table public.profiles, public.chat_sessions, public.chat_messages,
  public.agent_runs, public.worker_status from public, anon, authenticated;
grant select, insert, update, delete on table public.profiles, public.chat_sessions,
  public.chat_messages, public.agent_runs, public.worker_status to service_role;

insert into storage.buckets (id, name, public)
values ('chat-attachments', 'chat-attachments', false);

create function public.start_chat_turn(
  p_user_id uuid, p_session_id uuid, p_agent text, p_content text,
  p_attachment jsonb, p_client_request_id uuid
) returns table (session_id uuid, run_id uuid, turn_count integer)
language plpgsql
set search_path = ''
as $$
declare
  target_session public.chat_sessions%rowtype;
  question_id uuid;
begin
  -- Serialize submissions across all sessions belonging to this account.
  perform 1 from public.profiles as p
  where p.user_id = p_user_id and p.is_active
  for no key update;
  if not found then
    raise exception 'UNAUTHENTICATED';
  end if;

  return query
  select r.session_id, r.id, s.turn_count
  from public.agent_runs as r
  join public.chat_sessions as s on s.id = r.session_id
  where r.user_id = p_user_id and r.client_request_id = p_client_request_id;
  if found then
    return;
  end if;

  if p_client_request_id is null or p_agent is null or p_agent not in ('law', 'proposal')
     or p_content is null or p_content !~ '[^[:space:]]' then
    raise exception 'INVALID_INPUT';
  end if;

  if p_session_id is not null then
    select s.* into target_session
    from public.chat_sessions as s
    where s.id = p_session_id and s.user_id = p_user_id
    for no key update;
    if not found then
      raise exception 'SESSION_NOT_FOUND';
    end if;
    if target_session.agent <> p_agent then
      raise exception 'INVALID_INPUT';
    end if;
  end if;

  if exists (
    select 1 from public.agent_runs as r
    where r.user_id = p_user_id and r.status in ('queued', 'running')
  ) then
    raise exception 'RUN_IN_PROGRESS';
  end if;

  if p_session_id is null then
    if (select count(*) from public.chat_sessions as s where s.user_id = p_user_id) >= 10 then
      raise exception 'SESSION_LIMIT';
    end if;
  elsif target_session.turn_count >= 10 then
    raise exception 'TURN_LIMIT';
  end if;

  if not exists (
    select 1 from public.worker_status as w
    where w.last_seen_at >= clock_timestamp() - interval '60 seconds'
  ) then
    raise exception 'AGENT_OFFLINE';
  end if;

  if p_session_id is null then
    insert into public.chat_sessions (user_id, agent, title, turn_count)
    values (p_user_id, p_agent, left(btrim(p_content), 80), 1)
    returning * into target_session;
  else
    update public.chat_sessions as s
    set turn_count = s.turn_count + 1, updated_at = clock_timestamp()
    where s.id = target_session.id
    returning s.* into target_session;
  end if;

  insert into public.chat_messages (session_id, role, content, attachment)
  values (target_session.id, 'user', p_content, p_attachment)
  returning id into question_id;

  insert into public.agent_runs (session_id, user_id, user_message_id, client_request_id)
  values (target_session.id, p_user_id, question_id, p_client_request_id)
  returning id into run_id;

  session_id := target_session.id;
  turn_count := target_session.turn_count;
  return next;
end;
$$;

create function public.expire_stale_runs()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  checked_at timestamptz := clock_timestamp();
  expired_count integer;
begin
  -- Take the session lock before touching its run, as deletion and replies do.
  -- A busy session is eligible again at the next sweep.
  with stale as materialized (
    select r.id
    from public.agent_runs as r
    join public.chat_sessions as s on s.id = r.session_id
    where (r.status = 'queued' and r.created_at < checked_at - interval '5 minutes')
       or (r.status = 'running' and (
         r.heartbeat_at < checked_at - interval '2 minutes'
         or r.started_at < checked_at - interval '10 minutes'
       ))
    order by s.id
    for no key update of s skip locked
  ), expired as (
    update public.agent_runs as r
    set status = 'failed', error_code = 'RUN_TIMEOUT', finished_at = checked_at
    from stale
    where r.id = stale.id and (
      (r.status = 'queued' and r.created_at < checked_at - interval '5 minutes')
      or (r.status = 'running' and (
        r.heartbeat_at < checked_at - interval '2 minutes'
        or r.started_at < checked_at - interval '10 minutes'
      ))
    )
    returning r.session_id
  )
  update public.chat_sessions as s
  set turn_count = s.turn_count - 1, updated_at = checked_at
  from expired
  where s.id = expired.session_id;

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

create function public.claim_next_run(p_worker_id text)
returns setof public.agent_runs
language plpgsql
set search_path = ''
as $$
declare
  claimed_at timestamptz;
begin
  if p_worker_id is null or p_worker_id !~ '[^[:space:]]' then
    raise exception 'INVALID_INPUT';
  end if;

  perform public.expire_stale_runs();
  claimed_at := clock_timestamp();
  return query
  with next_run as (
    select r.id
    from public.agent_runs as r
    where r.status = 'queued' and r.created_at >= claimed_at - interval '5 minutes'
    order by r.created_at, r.id
    for update skip locked
    limit 1
  )
  update public.agent_runs as r
  set status = 'running', worker_id = p_worker_id,
      started_at = claimed_at, heartbeat_at = claimed_at
  from next_run
  where r.id = next_run.id
  returning r.*;
end;
$$;

create function public.heartbeat_run(p_run_id uuid, p_worker_id text, p_stage text)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.agent_runs as r
  set heartbeat_at = clock_timestamp(), stage = coalesce(p_stage, r.stage)
  where r.id = p_run_id and r.worker_id = p_worker_id and r.status = 'running';
  return not found;
end;
$$;

create function public.complete_run(p_run_id uuid, p_worker_id text, p_content text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  target_session_id uuid;
  finished timestamptz := clock_timestamp();
begin
  perform 1
  from public.chat_sessions as s
  join public.agent_runs as r on r.session_id = s.id
  where r.id = p_run_id and r.worker_id = p_worker_id and r.status = 'running'
  for no key update of s;
  if not found then
    return false;
  end if;

  update public.agent_runs as r
  set status = 'succeeded', finished_at = finished
  where r.id = p_run_id and r.worker_id = p_worker_id and r.status = 'running'
  returning r.session_id into target_session_id;
  if not found then
    return false;
  end if;

  insert into public.chat_messages (session_id, role, content, created_at)
  values (target_session_id, 'assistant', p_content, finished);

  update public.chat_sessions as s
  set updated_at = finished
  where s.id = target_session_id;

  return true;
end;
$$;

create function public.fail_run(p_run_id uuid, p_worker_id text, p_error_code text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  target_session_id uuid;
  finished timestamptz := clock_timestamp();
begin
  perform 1
  from public.chat_sessions as s
  join public.agent_runs as r on r.session_id = s.id
  where r.id = p_run_id and r.worker_id = p_worker_id and r.status = 'running'
  for no key update of s;
  if not found then
    return false;
  end if;

  update public.agent_runs as r
  set status = 'failed', error_code = p_error_code, finished_at = finished
  where r.id = p_run_id and r.worker_id = p_worker_id and r.status = 'running'
  returning r.session_id into target_session_id;
  if not found then
    return false;
  end if;

  update public.chat_sessions as s
  set turn_count = s.turn_count - 1, updated_at = finished
  where s.id = target_session_id;

  return true;
end;
$$;

create function public.cancel_run(p_run_id uuid, p_user_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.agent_runs as r
  set status = 'cancelled', finished_at = clock_timestamp()
  where r.id = p_run_id and r.user_id = p_user_id and r.status in ('queued', 'running');
  if found then
    return true;
  end if;

  if not exists (
    select 1 from public.agent_runs as r where r.id = p_run_id and r.user_id = p_user_id
  ) then
    raise exception 'RUN_NOT_FOUND';
  end if;

  return false;
end;
$$;

revoke execute on function public.start_chat_turn(uuid, uuid, text, text, jsonb, uuid),
  public.claim_next_run(text), public.heartbeat_run(uuid, text, text),
  public.complete_run(uuid, text, text), public.fail_run(uuid, text, text),
  public.cancel_run(uuid, uuid), public.expire_stale_runs() from public, anon, authenticated;

grant execute on function public.start_chat_turn(uuid, uuid, text, text, jsonb, uuid),
  public.claim_next_run(text), public.heartbeat_run(uuid, text, text),
  public.complete_run(uuid, text, text), public.fail_run(uuid, text, text),
  public.cancel_run(uuid, uuid), public.expire_stale_runs() to service_role;

commit;
