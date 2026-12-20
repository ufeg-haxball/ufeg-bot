-- Optional additive indexes; requires the existing ufeg_kv table.
CREATE UNIQUE INDEX IF NOT EXISTS ufeg_career_match_unique
  ON ufeg_kv (json_extract(value, '$.uid'), json_extract(value, '$.matchId'))
  WHERE record_key LIKE 'doc/careerResults/%';
CREATE INDEX IF NOT EXISTS ufeg_career_ended_at
  ON ufeg_kv (json_extract(value, '$.performance.endedAt'))
  WHERE record_key LIKE 'doc/careerResults/%';
CREATE INDEX IF NOT EXISTS ufeg_career_market_value
  ON ufeg_kv (json_extract(value, '$.career.marketValue'))
  WHERE record_key LIKE 'doc/accountIndex/%';
