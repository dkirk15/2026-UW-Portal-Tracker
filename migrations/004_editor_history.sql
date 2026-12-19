alter table tracker_meta add column revision integer not null default 0;
alter table player_status add column source text;
create table tracker_changes (
  revision integer primary key,
  editor text not null,
  description text not null,
  changed_at timestamptz not null default now(),
  previous jsonb not null
);
