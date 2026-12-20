-- MySQL 8, after db:setup. Re-runnable; no data deletion.
-- Run with a migration user allowed to create a temporary helper procedure.
DROP PROCEDURE IF EXISTS ufeg_career_indexes_v1;
DELIMITER //
CREATE PROCEDURE ufeg_career_indexes_v1()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='ufeg_kv' AND column_name='career_uid') THEN
    ALTER TABLE ufeg_kv ADD COLUMN career_uid VARCHAR(64) GENERATED ALWAYS AS
      (CASE WHEN record_key LIKE 'doc/careerResults/%' THEN JSON_UNQUOTE(JSON_EXTRACT(value, '$.uid')) END) VIRTUAL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='ufeg_kv' AND column_name='career_match') THEN
    ALTER TABLE ufeg_kv ADD COLUMN career_match VARCHAR(128) GENERATED ALWAYS AS
      (CASE WHEN record_key LIKE 'doc/careerResults/%' THEN JSON_UNQUOTE(JSON_EXTRACT(value, '$.matchId')) END) VIRTUAL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='ufeg_kv' AND column_name='career_ended') THEN
    ALTER TABLE ufeg_kv ADD COLUMN career_ended BIGINT GENERATED ALWAYS AS
      (CASE WHEN record_key LIKE 'doc/careerResults/%' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(value, '$.performance.endedAt')) AS UNSIGNED) END) VIRTUAL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='ufeg_kv' AND column_name='career_market') THEN
    ALTER TABLE ufeg_kv ADD COLUMN career_market BIGINT GENERATED ALWAYS AS
      (CASE WHEN record_key LIKE 'doc/accountIndex/%' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(value, '$.career.marketValue')) AS UNSIGNED) END) VIRTUAL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='ufeg_kv' AND index_name='ufeg_career_match_unique') THEN
    CREATE UNIQUE INDEX ufeg_career_match_unique ON ufeg_kv(career_uid, career_match);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='ufeg_kv' AND index_name='ufeg_career_ended_at') THEN
    CREATE INDEX ufeg_career_ended_at ON ufeg_kv(career_ended);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='ufeg_kv' AND index_name='ufeg_career_market_value') THEN
    CREATE INDEX ufeg_career_market_value ON ufeg_kv(career_market);
  END IF;
END//
DELIMITER ;
CALL ufeg_career_indexes_v1();
DROP PROCEDURE ufeg_career_indexes_v1;
