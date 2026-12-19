DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'player_status'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE player_status DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

-- Verified out-of-eligibility seniors from Softy's Dec 18 chart.
UPDATE player_status
SET status = 'graduating', updated_at = now()
WHERE status = 'gone'
  AND player_id IN (
    'geirean-hatchett',
    'drew-azzopardi',
    'isaiah-ward',
    'jacob-manu',
    'hunter-green'
  );

-- Any other legacy Gone row stays unmarked. Do not guess a portal departure.
UPDATE player_status
SET status = 'unmarked', updated_at = now()
WHERE status = 'gone';

ALTER TABLE player_status
  ADD CONSTRAINT player_status_status_check
  CHECK (status IN ('back', 'waiting', 'graduating', 'draft', 'portal', 'unmarked'));

UPDATE tracker_meta SET updated_at = now() WHERE id = 1;
