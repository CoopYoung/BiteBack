/*
  Private scan telemetry for provider tokens, model, and estimated cost.
  Nutrition cache can store a 24-hour negative result so a save does not
  re-query USDA after a confirmed miss. Provider errors are not cached.
*/

CREATE TABLE IF NOT EXISTS public.receipt_scan_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  model TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('primary', 'fallback')),
  prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  winning_attempt INTEGER NOT NULL DEFAULT 1 CHECK (winning_attempt IN (1, 2)),
  consistency TEXT NOT NULL CHECK (consistency IN ('consistent', 'inconsistent', 'unknown')),
  attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count BETWEEN 1 AND 2),
  CONSTRAINT receipt_scan_usage_model_len CHECK (char_length(model) BETWEEN 1 AND 80)
);

CREATE INDEX IF NOT EXISTS receipt_scan_usage_created_idx
  ON public.receipt_scan_usage (created_at DESC);

ALTER TABLE public.receipt_scan_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.receipt_scan_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.receipt_scan_usage TO service_role;

ALTER TABLE public.nutrition_lookup_cache
  ADD COLUMN IF NOT EXISTS found BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cached_until TIMESTAMPTZ;

ALTER TABLE public.nutrition_lookup_cache
  ALTER COLUMN food_description DROP NOT NULL,
  ALTER COLUMN kcal_per_serving DROP NOT NULL,
  ALTER COLUMN confidence DROP NOT NULL;
