import { history, briefOf } from './conversations.mjs'
import { z } from 'zod'
import { add, edit, first, sql, check, byId, access, bound } from './cms.mjs'

const dateKey = z.string().date()
const amount = z
  .string()
  .trim()
  .regex(/^(?:\d{1,10}(?:[.,]\d{1,2})?)?$/)
  .optional()
  .transform((x) => (x ? Math.round(Number(x.replace(',', '.')) * 100) : null))
const receiptSchema = z.object({
  soldOn: dateKey,
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/),
  gross: amount,
  cost: amount,
})

export async function saveReceipt(c, lot, user, values) {
  const { soldOn, currency, gross, cost } = receiptSchema.parse(values)
  check(Date.parse(soldOn) <= Date.now() + 86400000, 'Проверьте дату продажи', 400)
  check(gross !== null || cost === null, 'Укажите сумму продажи или оставьте оба поля пустыми', 400)
  const data = {
    campaign: c.id,
    lot: lot.id,
    person: user.id,
    soldOn,
    currency,
    grossMinor: gross,
    costMinor: cost,
  }
  const old = await first('receipts', { campaign: c.id, lot: lot.id })
  if (old) return edit('receipts', old.id, data)
  return add('receipts', data)
}
const filters = z.object({
  campaign: z.coerce.number().int().positive().optional(),
  lots: z
    .string()
    .max(4000)
    .regex(/^[1-9]\d{0,8}(?:,[1-9]\d{0,8})*$/)
    .optional(),
  shelf: z.coerce.number().int().positive().optional(),
  zone: z.string().max(80).default('UTC'),
  start: dateKey.optional(),
  end: dateKey.optional(),
  part: z
    .enum([
      'review',
      'reply',
      'unknown',
      'blocked',
      'touches',
      'emails',
      'forms',
      'ads',
      'inbound',
      'replied',
      'silent',
    ])
    .optional(),
  page: z.coerce.number().int().positive().max(100000).default(1),
})
const sent = "a.status IN ('sent','submitted','live')"
const period =
  '($4::date IS NULL OR a.occurred >= ($4::date::timestamp AT TIME ZONE $3)) AND ($5::date IS NULL OR a.occurred < (($5::date+1)::timestamp AT TIME ZONE $3))'
const answered = `EXISTS(SELECT 1 FROM activity b WHERE b.thread_id=a.thread_id AND b.lot_id=a.lot_id AND b.campaign_id=a.campaign_id AND b.status='inbox' AND b.occurred>=a.occurred)`
const tasks = {
  review: "l.status!='archived' AND a.status='review'",
  reply:
    "l.status!='archived' AND a.status='inbox' AND a.details_handled_at IS NULL AND a.details_legacy IS NOT TRUE AND coalesce(a.details_kind,'') NOT IN ('declined','receipt')",
  unknown: "l.status!='archived' AND a.status='unknown' AND a.channel!='form'",
  blocked: "l.status!='archived' AND a.status='blocked' AND a.channel!='system'",
}
const parts = {
  touches: sent,
  emails: "a.status='sent'",
  forms: "a.status='submitted'",
  ads: "a.status='live'",
  inbound: "a.status='inbox'",
  replied: "a.status='sent' AND a.thread_id IS NOT NULL AND " + answered,
  silent: "a.status='sent' AND a.thread_id IS NOT NULL AND NOT " + answered,
}
const scopeSql =
  'FROM activity a JOIN lots l ON a.lot_id=l.id AND a.campaign_id=l.campaign_id WHERE a.campaign_id=ANY($1::int[]) AND ($2::int[] IS NULL OR l.id=ANY($2))'

export function installAnalytics(api, scope) {
  api.get('/threads/:campaign/:id', async (req, res) => {
    const c = await access(req.user, req.params.campaign)
    const thread = await bound('threads', req.params.id, c)
    const l = await bound('lots', thread.lot, c)
    const rows = await history(c.id, l.id, thread.id)
    check(rows.length, 'Цепочка недоступна', 404)
    res.json({
      lot: l.id,
      messages: rows.map((m) => ({ ...m, body: m.text + (m.quote ? '\n\n' + m.quote : '') })),
      ...(await briefOf(thread.id)),
    })
  })
  api.get('/dashboard', async (req, res) => {
    const { campaign, shelf, lots, zone, start, end, part, page } = filters.parse(req.query)
    let tz
    try {
      tz = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone
    } catch {}
    check(tz && /^[a-zA-Z0-9_+\-/]+$/.test(tz), 'Некорректный часовой пояс', 400)
    check(!start || !end || start <= end, 'Начало периода позже окончания', 400)
    const ids = campaign
      ? [(await access(req.user, campaign)).id]
      : (await scope(req.user)).campaigns.map((x) => x.id)
    if (shelf)
      check(
        campaign && (await byId('shelves', shelf))?.campaign === campaign,
        'Коллекция недоступна',
        404,
      )
    const selection = lots ? lots.split(',').map(Number) : null
    const lotIds = shelf
      ? (
          await sql.query(
            'SELECT id FROM lots WHERE campaign_id=$1 AND shelf_id=$2 AND ($3::int[] IS NULL OR id=ANY($3))',
            [campaign, shelf, selection],
          )
        ).rows.map((l) => l.id)
      : selection
    const args = [ids, lotIds, tz, start || null, end || null]
    if (part) {
      const inQueue = Object.hasOwn(tasks, part)
      let where = inQueue ? tasks[part] : parts[part] + ' AND ' + period
      // A reminder after a reply does not turn an answered thread into a silent one.
      if (part === 'silent')
        where += ` AND NOT EXISTS(SELECT 1 FROM activity t WHERE t.thread_id=a.thread_id AND t.lot_id=a.lot_id AND t.campaign_id=a.campaign_id AND t.status='sent' AND ${period.replaceAll('a.occurred', 't.occurred')} AND ${answered.replaceAll('a.', 't.')})`
      const params = inQueue ? args.slice(0, 2) : args
      const group = ['silent', 'replied'].includes(part)
      const query = `SELECT ${group ? 'DISTINCT ON (a.thread_id)' : ''} a.id,a.campaign_id AS campaign,a.lot_id AS lot,a.target,a.title,a.occurred,a.channel,a.status,a.details_kind AS kind,a.thread_id AS thread
          ${scopeSql} AND ${where} ORDER BY ${group ? 'a.thread_id,' : ''} a.occurred DESC,a.id DESC`
      const { rows } = await sql.query(
        `SELECT * FROM (${query}) matched ORDER BY occurred DESC,id DESC LIMIT 21 OFFSET $${params.length + 1}`,
        [...params, (page - 1) * 20],
      )
      return res.json({ rows: rows.slice(0, 20), more: rows.length > 20 })
    }
    const [stats, volume, receipts] = await Promise.all([
      sql.query(
        `SELECT a.lot_id AS lot, (a.occurred AT TIME ZONE $3)::date::text AS day,
        count(*) FILTER(WHERE a.status='sent')::int AS emails,
        count(*) FILTER(WHERE a.status='submitted')::int AS forms,
        count(*) FILTER(WHERE a.status='live')::int AS ads,
        count(*) FILTER(WHERE a.status='inbox')::int AS replies
        ${scopeSql} AND ${period} AND (a.status='inbox' OR ${sent}) GROUP BY 1,2 ORDER BY day`,
        args,
      ),
      sql.query(
        `SELECT a.lot_id AS lot,
        count(*) FILTER(WHERE ${sent})::int AS total,
        to_char(min(a.occurred) FILTER(WHERE ${sent}) AT TIME ZONE $3,'YYYY-MM-DD"T"HH24:MI:SS.US') AS first_touch,
        to_char(min(a.occurred) FILTER(WHERE a.status='inbox' AND EXISTS(
          SELECT 1 FROM activity s WHERE s.thread_id=a.thread_id AND s.campaign_id=a.campaign_id AND s.lot_id=a.lot_id AND s.status='sent' AND s.occurred<a.occurred
        )) AT TIME ZONE $3,'YYYY-MM-DD"T"HH24:MI:SS.US') AS first_reply,
        count(*) FILTER(WHERE ${tasks.review})::int AS review,
        count(*) FILTER(WHERE ${tasks.reply})::int AS reply,
        count(*) FILTER(WHERE ${tasks.unknown})::int AS unknown,
        count(*) FILTER(WHERE ${tasks.blocked})::int AS blocked,
        count(DISTINCT a.thread_id) FILTER(WHERE a.status='sent' AND ${period})::int AS threads,
        count(DISTINCT a.thread_id) FILTER(WHERE a.status='sent' AND ${period} AND ${answered})::int AS replied
        ${scopeSql} GROUP BY 1`,
        args,
      ),
      sql.query(
        `SELECT l.id AS lot,coalesce(r.sold_on,(l.updated_at AT TIME ZONE $3)::date::text) AS date,r.currency,
        r.gross_minor::bigint::float8 AS gross,r.cost_minor::bigint::float8 AS cost FROM lots l
        LEFT JOIN receipts r ON r.lot_id=l.id AND r.campaign_id=l.campaign_id
        WHERE l.campaign_id=ANY($1::int[]) AND ($2::int[] IS NULL OR l.id=ANY($2)) AND l.status='sold'`,
        args.slice(0, 3),
      ),
    ])
    res.json({ stats: stats.rows, volume: volume.rows, receipts: receipts.rows })
  })
}
