import { z } from 'zod'
import { check, access, sql } from './cms.mjs'

// A selection is a snapshot, not a filter evaluated at the time of mutation.
// Items arriving after "select all" must stay untouched.
const schema = z.object({
  action: z.enum(['dismiss', 'prepare']),
  items: z.array(z.object({ id: z.number().int().positive(), version: z.string().datetime() })).min(1),
})
export async function batchFailures(user, body) {
  const { action, items } = schema.parse(body)
  const versions = new Map(items.map((a) => [a.id, a.version]))
  check(versions.size === items.length, 'В списке есть повторы.', 400)
  const ids = [...versions.keys()]
  const db = await sql.connect()
  try {
    await db.query('BEGIN')
    const campaigns = await db.query(
      'SELECT DISTINCT campaign_id AS id FROM activity WHERE id=ANY($1::int[]) ORDER BY 1',
      [ids],
    )
    for (const c of campaigns.rows) {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['campaign:' + c.id])
      await access(user, c.id)
    }
    const { rows } = await db.query(
      `SELECT a.id,a.updated_at,a.target,a.title,a.lot_id,a.campaign_id,a.channel,a.details_parent_id,
      EXISTS(SELECT 1 FROM activity b WHERE b.campaign_id=a.campaign_id AND b.lot_id=a.lot_id
        AND b.channel=a.channel AND lower(trim(b.target))=lower(trim(a.target))
        AND (b.details_kind IN ('declined','hold','sensitive') OR
          (b.status IN ('sent','submitted','live','review','queued','sending','unknown')
            AND (a.details_parent_id IS NULL OR b.details_parent_id=a.details_parent_id
              OR (b.status='sent' AND b.occurred>(SELECT occurred FROM activity WHERE id=a.details_parent_id)))))) AS taken
      FROM activity a JOIN lots l ON l.id=a.lot_id AND l.campaign_id=a.campaign_id
      WHERE a.id=ANY($1::int[]) AND a.status='blocked' AND a.channel IN ('listing','email','form')
        AND l.status!='archived' AND a.campaign_id=ANY($2::int[])
      ORDER BY a.occurred DESC,a.id DESC FOR UPDATE OF a`,
      [ids, campaigns.rows.map((c) => c.id)],
    )
    check(
      rows.length === ids.length && rows.every((a) => a.updated_at.toISOString() === versions.get(a.id)),
      'Список изменился. Обновите его и выберите записи заново.',
      409,
    )
    const accepted = [],
      seen = new Set()
    for (const a of rows) {
      const key = JSON.stringify([
        a.lot_id,
        a.channel,
        a.target?.trim().toLowerCase(),
        a.details_parent_id,
      ])
      if (action === 'prepare' && (a.taken || seen.has(key))) continue
      seen.add(key)
      accepted.push(a.id)
    }
    if (accepted.length) {
      const retry = action === 'prepare'
      // The original content, attachments and error stay available. No queue insert.
      await db.query(
        `WITH changed AS (
        UPDATE activity SET status=$2,details_approved_at=NULL,details_actor_id=NULL,updated_at=clock_timestamp()
        WHERE id=ANY($1::int[]) AND status='blocked'
        RETURNING id,campaign_id,lot_id,channel,title,target,updated_at
      ) INSERT INTO stream(identity,campaign_id,lot_id,activity_id,kind,title,caption,highlight,occurred,created_at,updated_at)
        SELECT 'batch:'||id||':'||updated_at,campaign_id,lot_id,id,channel::text,$3,left(concat_ws(' · ',title,target),320),$4,
        updated_at,updated_at,updated_at FROM changed`,
        [
          accepted,
          retry ? 'review' : 'cancelled',
          retry ? 'Подготовлено к повтору' : 'Убрано из списка неотправленных',
          retry,
        ],
      )
    }
    await db.query('COMMIT')
    return { changed: accepted.length, skipped: rows.length - accepted.length }
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}
