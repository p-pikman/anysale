BEGIN;
CREATE TABLE IF NOT EXISTS sales_signals(
  event_id integer PRIMARY KEY REFERENCES stream(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS sales_plans(
  lot_id integer PRIMARY KEY REFERENCES lots(id) ON DELETE CASCADE,
  campaign_id integer NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  revision bigint NOT NULL DEFAULT 1,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','working','ready','done','quiet','failed')),
  priority integer NOT NULL DEFAULT 0, signals integer[] NOT NULL DEFAULT '{}',
  first_seen timestamptz NOT NULL DEFAULT now(), due timestamptz,
  attempts integer NOT NULL DEFAULT 0, last_run timestamptz,
  result jsonb, planned_at timestamptz, reason text,
  dismissed_at timestamptz
);
CREATE INDEX IF NOT EXISTS sales_plans_due ON sales_plans(due) WHERE due IS NOT NULL;
CREATE INDEX IF NOT EXISTS sales_plans_campaign ON sales_plans(campaign_id,state);
CREATE TABLE IF NOT EXISTS sales_plan_calls(
  lot_id integer REFERENCES lots(id) ON DELETE CASCADE,
  campaign_id integer REFERENCES campaigns(id) ON DELETE CASCADE,
  started timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_plan_budget ON sales_plan_calls(campaign_id,started);
CREATE OR REPLACE FUNCTION sale_capture_signal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO sales_signals(event_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER sale_capture AFTER INSERT ON stream FOR EACH ROW
WHEN (NEW.campaign_id IS NOT NULL AND NEW.kind IN ('campaigns','shelves','lots','email','listing','form','system'))
EXECUTE FUNCTION sale_capture_signal();

CREATE TABLE IF NOT EXISTS sales_thread_briefs(
  thread_id integer PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,
  revision bigint NOT NULL DEFAULT 1,
  due timestamptz, asked boolean NOT NULL DEFAULT false, attempts integer NOT NULL DEFAULT 0,
  result jsonb, updated timestamptz
);
CREATE INDEX IF NOT EXISTS sales_brief_due ON sales_thread_briefs(asked DESC,due) WHERE due IS NOT NULL;
CREATE INDEX IF NOT EXISTS sales_thread_messages ON activity(thread_id,occurred) WHERE thread_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS sales_brief_calls(
  campaign_id integer REFERENCES campaigns(id) ON DELETE CASCADE,
  started timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_brief_budget ON sales_brief_calls(campaign_id,started);
CREATE OR REPLACE FUNCTION sale_thread_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.status,OLD.thread_id,OLD.details_body,OLD.title)
    IS NOT DISTINCT FROM (NEW.status,NEW.thread_id,NEW.details_body,NEW.title) THEN RETURN NULL; END IF;
  INSERT INTO sales_thread_briefs AS b(thread_id,due)
    SELECT NEW.thread_id,now()+interval '20 seconds'
    WHERE NEW.status='inbox' OR EXISTS (SELECT 1 FROM activity a WHERE a.thread_id=NEW.thread_id AND a.status='inbox')
    ON CONFLICT(thread_id) DO UPDATE SET revision=b.revision+1,due=excluded.due,result=NULL,attempts=0;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER sale_thread_message AFTER INSERT OR UPDATE OF status,thread_id,details_body,title ON activity FOR EACH ROW
WHEN(NEW.thread_id IS NOT NULL AND NEW.channel='email' AND NEW.status IN ('inbox','sent'))
EXECUTE FUNCTION sale_thread_changed();
INSERT INTO sales_thread_briefs(thread_id,due)
SELECT thread_id,now() FROM activity WHERE thread_id IS NOT NULL AND channel='email' AND status='inbox'
GROUP BY thread_id ON CONFLICT DO NOTHING;
COMMIT;