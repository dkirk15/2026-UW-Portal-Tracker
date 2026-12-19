alter table player_status add column source_tier text check (source_tier in ('official', 'player', 'beat', 'media', 'baseline'));
alter table player_status add column source_label text;
alter table player_status add column certainty text not null default 'confirmed' check (certainty in ('confirmed', 'reported'));
alter table player_status add column verified_by text not null default 'editor' check (verified_by in ('editor', 'auto', 'baseline'));
alter table player_status add column reported_at timestamptz;
alter table player_status add column sources jsonb not null default '[]'::jsonb;

alter table portal_arrivals add column certainty text not null default 'confirmed' check (certainty in ('confirmed', 'reported'));
alter table portal_arrivals add column verified_by text not null default 'editor' check (verified_by in ('editor', 'auto'));
alter table portal_arrivals add column sources jsonb not null default '[]'::jsonb;

create table source_reports (
  id integer generated always as identity primary key,
  external_id text not null unique,
  url text not null,
  handle text not null,
  outlet text not null,
  tier text not null check (tier in ('official', 'player', 'beat', 'media', 'baseline')),
  posted_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  verbatim_text text not null,
  is_citation_echo boolean not null default false,
  cited_handle text,
  move_type text not null check (move_type in (
    'back',
    'portal_intent',
    'portal_entry',
    'portal_withdraw',
    'draft',
    'graduating',
    'transfer_in_commit',
    'transfer_in_signed',
    'transfer_in_enrolled',
    'conflict',
    'ignore'
  )),
  certainty text not null check (certainty in ('confirmed', 'reported')),
  player_id text,
  raw_player_name text not null,
  previous_school text,
  position text,
  reasoning text not null default '',
  raw_json jsonb not null default '{}'::jsonb
);

create index source_reports_player_posted_idx on source_reports (player_id, posted_at desc);
create index source_reports_posted_idx on source_reports (posted_at desc);

create table portal_candidates (
  id integer generated always as identity primary key,
  fingerprint text not null,
  kind text not null check (kind in ('roster_status', 'arrival')),
  player_id text,
  proposed_status text,
  certainty text not null check (certainty in ('confirmed', 'reported')),
  arrival_payload jsonb,
  state text not null default 'pending' check (state in ('pending', 'auto_published', 'approved', 'dismissed', 'reverted')),
  decision_reason text not null default '',
  published_revision integer,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by text,
  reviewed_at timestamptz
);

create index portal_candidates_fingerprint_idx on portal_candidates (fingerprint);
create index portal_candidates_state_idx on portal_candidates (state);

create table candidate_reports (
  candidate_id integer not null references portal_candidates(id) on delete cascade,
  report_id integer not null references source_reports(id) on delete cascade,
  primary key (candidate_id, report_id)
);

create table ingestion_runs (
  id integer generated always as identity primary key,
  bucket text not null,
  from_date date not null,
  dry_run boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  reports_found integer not null default 0,
  candidates_updated integer not null default 0,
  auto_published integer not null default 0,
  error text
);
