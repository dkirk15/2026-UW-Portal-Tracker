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

UPDATE player_status
SET status = 'waiting', updated_at = now()
WHERE status = 'unmarked';

ALTER TABLE player_status
  ADD CONSTRAINT player_status_status_check
  CHECK (status IN ('back', 'waiting', 'graduating', 'draft', 'portal'));

UPDATE tracker_meta SET updated_at = now() WHERE id = 1;
