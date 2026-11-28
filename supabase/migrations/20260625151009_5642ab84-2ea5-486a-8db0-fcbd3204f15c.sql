
CREATE TABLE public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  action text NOT NULL,
  category text NOT NULL,
  event_type text,
  title text NOT NULL,
  description text,
  agenda_id uuid,
  related_id uuid,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX activity_logs_user_created_idx ON public.activity_logs(user_id, created_at DESC);

GRANT SELECT, INSERT, DELETE ON public.activity_logs TO authenticated;
GRANT ALL ON public.activity_logs TO service_role;

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own activity logs select" ON public.activity_logs
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own activity logs insert" ON public.activity_logs
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own activity logs delete" ON public.activity_logs
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Map event type -> category bucket for filtering
CREATE OR REPLACE FUNCTION public.event_type_category(_type text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _type
    WHEN 'reminder' THEN 'reminder'
    WHEN 'revenue' THEN 'revenue'
    WHEN 'expense' THEN 'expense'
    WHEN 'transfer' THEN 'transfer'
    WHEN 'purchase' THEN 'purchase'
    ELSE 'event'
  END
$$;

CREATE OR REPLACE FUNCTION public.log_event_activity()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_action text;
  v_row record;
  v_category text;
  v_desc text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_row := OLD;
    v_action := 'deleted';
  ELSIF TG_OP = 'INSERT' THEN
    v_row := NEW;
    v_action := 'created';
  ELSE
    v_row := NEW;
    IF NEW.status = 'completed' AND COALESCE(OLD.status,'') <> 'completed' THEN
      v_action := 'completed';
    ELSE
      v_action := 'updated';
    END IF;
  END IF;

  v_category := public.event_type_category(v_row.type);
  v_desc := COALESCE(v_row.description, '') ||
            CASE WHEN v_row.amount IS NOT NULL
                 THEN ' · ' || v_row.amount::text ELSE '' END;

  INSERT INTO public.activity_logs (
    user_id, action, category, event_type, title, description,
    agenda_id, related_id, metadata
  ) VALUES (
    v_row.user_id, v_action, v_category, v_row.type, v_row.title,
    NULLIF(v_desc, ''), v_row.agenda_id, v_row.id,
    jsonb_build_object('date', v_row.date, 'time', v_row.time, 'status', v_row.status, 'priority', v_row.priority)
  );

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_log_event_activity_ins ON public.events;
DROP TRIGGER IF EXISTS trg_log_event_activity_upd ON public.events;
DROP TRIGGER IF EXISTS trg_log_event_activity_del ON public.events;

CREATE TRIGGER trg_log_event_activity_ins AFTER INSERT ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.log_event_activity();
CREATE TRIGGER trg_log_event_activity_upd AFTER UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.log_event_activity();
CREATE TRIGGER trg_log_event_activity_del AFTER DELETE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.log_event_activity();
