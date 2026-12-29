export async function installMemory(sql) {
  await sql.query(`
  CREATE TABLE IF NOT EXISTS sales_memory(
    event_id integer PRIMARY KEY, campaign integer NOT NULL, lot integer NOT NULL,bank text NOT NULL,
    revision bigint NOT NULL DEFAULT 1, removed boolean NOT NULL DEFAULT false,
    due timestamptz DEFAULT now(),attempts integer NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS sales_memory_due ON sales_memory(due) WHERE due IS NOT NULL;
  CREATE TABLE IF NOT EXISTS sales_reflections(
    campaign integer, bank text, changed boolean DEFAULT true, next_run timestamptz DEFAULT now(),
    hypothesis text, PRIMARY KEY(campaign,bank)
  );
  CREATE OR REPLACE FUNCTION sale_memory_changed() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE target integer; kind text;
  BEGIN
    IF TG_OP='UPDATE' AND (NEW.status,NEW.details_kind,NEW.channel,NEW.occurred) IS NOT DISTINCT FROM
      (OLD.status,OLD.details_kind,OLD.channel,OLD.occurred) THEN RETURN NULL; END IF;
    IF TG_OP='DELETE' THEN target:=OLD.id; ELSE target:=NEW.id; END IF;
    IF TG_OP<>'DELETE' AND NEW.lot_id IS NOT NULL AND NEW.status IN ('sent','inbox','submitted','live','analysis') AND NOT (NEW.status='analysis' AND NEW.details_parent_id IS NOT NULL) THEN
      kind:=CASE WHEN NEW.status='analysis' THEN 'market' ELSE 'negotiation' END;
      INSERT INTO sales_memory AS m(event_id,campaign,lot,bank)
      VALUES(NEW.id,NEW.campaign_id,NEW.lot_id,kind)
      ON CONFLICT(event_id) DO UPDATE SET revision=m.revision+1,due=now(),attempts=0,removed=false;
    ELSE
      UPDATE sales_memory SET removed=true,revision=revision+1,attempts=0,due=now() WHERE event_id=target;
    END IF;
    UPDATE sales_reflections SET hypothesis=NULL WHERE campaign=(SELECT campaign FROM sales_memory WHERE event_id=target);
    RETURN NULL;
  END $$;
  CREATE OR REPLACE TRIGGER sale_memory_event AFTER INSERT OR UPDATE OF status,details_kind,channel,occurred OR DELETE ON activity
    FOR EACH ROW EXECUTE FUNCTION sale_memory_changed();
  CREATE OR REPLACE FUNCTION sale_memory_category() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    UPDATE sales_memory SET revision=revision+1,due=now(),attempts=0 WHERE lot=NEW.id AND NOT removed;
    UPDATE sales_reflections SET hypothesis=NULL WHERE campaign=NEW.campaign_id;
    RETURN NULL;
  END $$;
  CREATE OR REPLACE TRIGGER sale_memory_lot AFTER UPDATE OF category ON lots
    FOR EACH ROW WHEN(OLD.category IS DISTINCT FROM NEW.category) EXECUTE FUNCTION sale_memory_category();
  INSERT INTO sales_memory(event_id,campaign,lot,bank)
    SELECT id,campaign_id,lot_id,CASE WHEN status='analysis' THEN 'market' ELSE 'negotiation' END
    FROM activity WHERE lot_id IS NOT NULL AND NOT (status='analysis' AND details_parent_id IS NOT NULL) AND status IN ('sent','inbox','submitted','live','analysis')
    ON CONFLICT DO NOTHING;
 `)
}
