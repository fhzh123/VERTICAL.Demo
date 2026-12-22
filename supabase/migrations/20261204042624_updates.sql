-- 셀동이 데모: 업데이트(보고) 기록
create table if not exists public.updates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  version text not null,
  title text not null,
  summary text not null,
  published_on date not null default current_date,
  body jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.updates enable row level security;

-- 누구나 읽을 수 있고, 쓰기는 대시보드나 service role로만 합니다.
create policy "updates are readable by everyone"
  on public.updates for select
  to anon, authenticated
  using (true);
