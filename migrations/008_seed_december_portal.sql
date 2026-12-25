-- Seed December 2026 portal announcements for seven UW players.
-- Only waiting rows are updated so later editor decisions stay intact.
insert into player_status (
  player_id, status, source, source_tier, source_label, certainty, verified_by, reported_at, sources, updated_at
) values
  (
    'brian-bonner-jr',
    'portal',
    'https://www.seattletimes.com/sports/washington-huskies-rb-brian-bonner-jr-to-enter-transfer-portal/',
    'beat',
    'Seattle Times',
    'reported',
    'baseline',
    '2026-12-24T23:34:00Z',
    '[{"url":"https://www.seattletimes.com/sports/washington-huskies-rb-brian-bonner-jr-to-enter-transfer-portal/","label":"Seattle Times","outlet":"seattle_times","tier":"beat","postedAt":"2026-12-24T23:34:00.000Z"}]'::jsonb,
    now()
  ),
  (
    'rahim-wright-jr',
    'portal',
    'https://www.si.com/college/washington/football/rahim-wright-latest-uw-player-to-choose-portal-option-01mang1k93nn',
    'beat',
    'Sports Illustrated',
    'reported',
    'baseline',
    '2026-12-25T08:00:00Z',
    '[{"url":"https://www.si.com/college/washington/football/rahim-wright-latest-uw-player-to-choose-portal-option-01mang1k93nn","label":"Sports Illustrated","outlet":"si","tier":"beat","postedAt":"2026-12-25T08:00:00.000Z"}]'::jsonb,
    now()
  ),
  (
    'luke-dunne',
    'portal',
    'https://www.si.com/college/washington/football/dunne-is-done-with-uw-will-test-portal-01majwae7mda',
    'beat',
    'Sports Illustrated',
    'reported',
    'baseline',
    '2026-12-24T00:00:00Z',
    '[{"url":"https://www.si.com/college/washington/football/dunne-is-done-with-uw-will-test-portal-01majwae7mda","label":"Sports Illustrated","outlet":"si","tier":"beat","postedAt":"2026-12-24T00:00:00.000Z"}]'::jsonb,
    now()
  ),
  (
    'uw-17670',
    'portal',
    'https://www.si.com/college/washington/football/flores-latest-to-leave-uw-bound-for-transfer-portal-01maj9d0gbtm',
    'beat',
    'Sports Illustrated',
    'reported',
    'baseline',
    '2026-12-23T20:11:00Z',
    '[{"url":"https://www.si.com/college/washington/football/flores-latest-to-leave-uw-bound-for-transfer-portal-01maj9d0gbtm","label":"Sports Illustrated","outlet":"si","tier":"beat","postedAt":"2026-12-23T20:11:00.000Z"}]'::jsonb,
    now()
  ),
  (
    'uw-17686',
    'portal',
    'https://www.si.com/college/washington/football/omar-khan-reportedly-leaves-uw-for-transfer-portal-01majrh1v6pc',
    'beat',
    'Sports Illustrated',
    'reported',
    'baseline',
    '2026-12-23T23:02:00Z',
    '[{"url":"https://www.si.com/college/washington/football/omar-khan-reportedly-leaves-uw-for-transfer-portal-01majrh1v6pc","label":"Sports Illustrated","outlet":"si","tier":"beat","postedAt":"2026-12-23T23:02:00.000Z"}]'::jsonb,
    now()
  ),
  (
    'rashid-williams',
    'portal',
    'https://www.seattletimes.com/sports/washington-huskies-football/washington-huskies-wr-rashid-williams-to-enter-transfer-portal/',
    'beat',
    'Seattle Times',
    'reported',
    'baseline',
    '2026-12-19T00:43:00Z',
    '[{"url":"https://www.seattletimes.com/sports/washington-huskies-football/washington-huskies-wr-rashid-williams-to-enter-transfer-portal/","label":"Seattle Times","outlet":"seattle_times","tier":"beat","postedAt":"2026-12-19T00:43:00.000Z"}]'::jsonb,
    now()
  ),
  (
    'rahshawn-clark',
    'portal',
    'https://www.seattletimes.com/sports/washington-huskies-football/washington-huskies-db-rahshawn-clark-intends-to-enter-transfer-portal/',
    'beat',
    'Seattle Times',
    'reported',
    'baseline',
    '2026-12-20T19:21:00Z',
    '[{"url":"https://www.seattletimes.com/sports/washington-huskies-football/washington-huskies-db-rahshawn-clark-intends-to-enter-transfer-portal/","label":"Seattle Times","outlet":"seattle_times","tier":"beat","postedAt":"2026-12-20T19:21:00.000Z"}]'::jsonb,
    now()
  )
on conflict (player_id) do update set
  status = excluded.status,
  source = excluded.source,
  source_tier = excluded.source_tier,
  source_label = excluded.source_label,
  certainty = excluded.certainty,
  verified_by = excluded.verified_by,
  reported_at = excluded.reported_at,
  sources = excluded.sources,
  updated_at = now()
where player_status.status = 'waiting';

update tracker_meta set updated_at = now() where id = 1;
