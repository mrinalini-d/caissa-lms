-- Run this in Supabase SQL Editor for existing projects (schema.sql already
-- includes this table for fresh installs).
-- Stores the NocoBase username for each trainee email, so admin activity
-- views can show email + username. Filled in automatically by the NocoBase
-- training block whenever a trainee opens it.
create table if not exists user_profiles (
  email text primary key,
  username text,
  display_name text,
  updated_at timestamptz not null default now()
);
alter table user_profiles enable row level security;
