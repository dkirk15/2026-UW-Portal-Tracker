alter table tracker_meta add column if not exists portal_plans jsonb not null default '{}'::jsonb;
