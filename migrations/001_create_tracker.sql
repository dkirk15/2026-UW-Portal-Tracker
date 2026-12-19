create table if not exists player_status (
  player_id text primary key,
  status text not null check (status in ('back', 'waiting', 'gone', 'unmarked')),
  updated_at timestamptz not null default now()
);

create table if not exists tracker_meta (
  id integer primary key check (id = 1),
  updated_at timestamptz not null default now()
);

insert into tracker_meta (id, updated_at)
values (1, now())
on conflict (id) do nothing;
