-- Additive indexes only. Existing room_documents RLS and service_role access remain.
CREATE UNIQUE INDEX IF NOT EXISTS room_career_match_unique
  ON public.room_documents ((value->>'uid'), (value->>'matchId'))
  WHERE path LIKE 'careerResults/%';
CREATE INDEX IF NOT EXISTS room_career_ended_at
  ON public.room_documents (((value->'performance'->>'endedAt')::bigint))
  WHERE path LIKE 'careerResults/%';
CREATE INDEX IF NOT EXISTS room_career_market_value
  ON public.room_documents (((value->'career'->>'marketValue')::bigint))
  WHERE path LIKE 'accountIndex/%';
