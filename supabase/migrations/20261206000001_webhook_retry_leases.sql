-- Reliable Stripe webhook idempotency with recoverable processing leases.
-- A failed delivery can be retried; a worker crash cannot permanently poison
-- an event as "processing". The unique provider/event key remains the lock.

ALTER TABLE public.billing_webhook_events
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.claim_billing_webhook_event(
  _provider text,
  _event_id text,
  _event_type text,
  _payload jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claimed_id uuid;
BEGIN
  INSERT INTO public.billing_webhook_events AS existing (
    provider, event_id, event_type, payload, status, error,
    processed_at, created_at, locked_at, attempt_count
  )
  VALUES (
    _provider, _event_id, _event_type, _payload, 'processing', NULL,
    NULL, now(), now(), 1
  )
  ON CONFLICT (provider, event_id) DO UPDATE
    SET event_type = EXCLUDED.event_type,
        payload = EXCLUDED.payload,
        status = 'processing',
        error = NULL,
        processed_at = NULL,
        created_at = now(),
        locked_at = now(),
        attempt_count = existing.attempt_count + 1
    WHERE existing.status = 'failed'
       OR (
         existing.status = 'processing'
         AND (existing.locked_at IS NULL OR existing.locked_at < now() - interval '5 minutes')
       )
  RETURNING id INTO claimed_id;

  RETURN claimed_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_billing_webhook_event(text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_billing_webhook_event(text, text, text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_billing_webhook_event(text, text, text, jsonb) TO service_role;

COMMENT ON FUNCTION public.claim_billing_webhook_event(text, text, text, jsonb) IS
  'Atomically claims a new webhook event or reclaims a failed/stale processing event. Service-role only.';
