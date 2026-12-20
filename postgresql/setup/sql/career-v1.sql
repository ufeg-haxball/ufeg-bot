-- Optional additive indexes after db:setup. Data stays in the common document store.
-- Deterministic receipt key + CAS already enforce one result per UID/match.
CREATE UNIQUE INDEX IF NOT EXISTS ufeg_career_match_unique
  ON ufeg_kv (((value::jsonb)->>'uid'), ((value::jsonb)->>'matchId'))
  WHERE record_key LIKE 'doc/careerResults/%';
CREATE INDEX IF NOT EXISTS ufeg_career_ended_at
  ON ufeg_kv ((((value::jsonb)->'performance'->>'endedAt')::bigint))
  WHERE record_key LIKE 'doc/careerResults/%';
CREATE INDEX IF NOT EXISTS ufeg_career_market_value
  ON ufeg_kv ((((value::jsonb)->'career'->>'marketValue')::bigint))
  WHERE record_key LIKE 'doc/accountIndex/%';
