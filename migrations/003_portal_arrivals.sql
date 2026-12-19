create table portal_arrivals (
  id integer generated always as identity primary key,
  season integer not null,
  name text not null,
  school text not null,
  position text not null,
  stage text not null check (stage in ('Committed', 'Signed', 'Enrolled')),
  announced date not null,
  source text not null,
  revision integer not null default 1
);

create unique index portal_arrival_identity on portal_arrivals (season, lower(name), lower(school));
