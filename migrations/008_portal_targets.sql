create table if not exists targets_state (
  id integer primary key check (id = 1),
  payload jsonb,
  sync_meta jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists pff_team_cache (
  team_slug text primary key,
  fetched_at timestamptz not null,
  data jsonb not null
);
