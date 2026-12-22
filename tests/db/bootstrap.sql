-- Minimal Supabase fixtures for a disposable cluster.
create role anon;
create role authenticated;
create role service_role bypassrls;

create schema auth;
create table auth.users (id uuid primary key);
create schema storage;
create table storage.buckets (
  id text primary key, name text unique, public boolean,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  bucket_id text references storage.buckets (id), name text, created_at timestamptz not null,
  primary key (bucket_id, name)
);
grant usage on schema storage to service_role;
grant select on storage.objects to service_role;

-- Reproduce the broad defaults the migration must override.
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;
