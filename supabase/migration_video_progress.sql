-- Run this in Supabase SQL Editor for existing projects (schema.sql already
-- includes these columns for fresh installs).
-- Per-module video progress: where the trainee stopped (resume point), the
-- furthest point reached (they may jump anywhere up to it), and % watched.
alter table user_progress add column if not exists last_position_seconds real not null default 0;
alter table user_progress add column if not exists max_watched_seconds real not null default 0;
alter table user_progress add column if not exists watch_pct int not null default 0;
-- Videos already completed count as 100% watched.
update user_progress set watch_pct = 100 where video_watched = true and watch_pct < 100;
