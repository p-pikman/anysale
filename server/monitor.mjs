import { z } from 'zod'
import { batchFailures } from './bulk.mjs'
import { nextSteps } from './planner.mjs'
import { greeting } from './recap.mjs'
import { access, sql, byId, platform, channels, add } from './cms.mjs'
import { progress } from './workflow.mjs'
import { pulse, currentJob, inboxPulse } from './pulse.mjs'

const bucket = `CASE
  WHEN a.channel='system' THEN NULL
  WHEN a.status='review' THEN 'approve'
  WHEN a.status='unknown' AND a.channel!='form' THEN 'confirm'
  WHEN a.status='blocked' THEN 'fix'
  WHEN a.status='inbox' AND a.details_handled_at IS NULL THEN
    CASE WHEN a.details_legacy IS TRUE THEN 'history'
      WHEN a.details_kind IN ('declined','receipt') THEN 'notice'
      ELSE 'reply' END
  END`
const fromTasks = `FROM activity a JOIN lots l ON l.id=a.lot_id AND l.campaign_id=a.campaign_id
  WHERE a.campaign_id=ANY($1::int[]) AND l.status!='archived' AND a.status IN ('review','unknown','blocked','inbox')`
export async function taskCounts(ids) {
  if (!ids.length) return []
  const { rows } = await sql.query(
    `SELECT a.campaign_id AS campaign,a.lot_id AS lot,(${bucket}) AS bucket,a.channel,count(*)::int AS n,min(a.id) AS first
    ${fromTasks} AND (${bucket}) IS NOT NULL GROUP BY 1,2,3,4`,
    [ids],
  )
  return rows
}
const taskParams = z.object({
  bucket: z.enum(['approve', 'confirm', 'fix', 'reply', 'history', 'notice']),
  campaign: z.coerce.number().int().positive().optional(),
  lot: z.coerce.number().int().positive().optional(),
  channel: z.enum(['email', 'form', 'listing']).optional(),
  kind: z
    .enum(['amount', 'hold', 'review', 'photos', 'sensitive', 'declined', 'receipt', 'question'])
    .optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
})
export async function monitor(c) {
  const [user, global, rows, last] = await Promise.all([
    byId('people', c.creator),
    platform(),
    sql.query(
      `SELECT l.id,l.title,l.details_code AS code,l.status,l.shelf_id AS collection,s.status AS shelf,l.next_run AS due,
      recent.occurred AS last_at,recent.id AS last_id,recent.status AS last_state,recent.channel AS last_channel,recent.details_kind AS last_kind,
      search.status='blocked' AS "searchError",search.occurred AS search_at,
      COALESCE(t.counts,'{}'::jsonb) AS tally,
      (SELECT count(*)::int FROM activity a WHERE a.lot_id=l.id AND a.campaign_id=l.campaign_id AND a.channel='form'
        AND a.status='submitted' AND a.details_kind='no_receipt') AS "withoutReceipt"
      FROM lots l JOIN shelves s ON s.id=l.shelf_id AND s.campaign_id=l.campaign_id
      LEFT JOIN LATERAL (SELECT id,occurred,status,channel,details_kind FROM activity
        WHERE lot_id=l.id AND campaign_id=l.campaign_id ORDER BY occurred DESC,id DESC LIMIT 1) recent ON true
      LEFT JOIN LATERAL (SELECT status,occurred FROM activity WHERE lot_id=l.id AND campaign_id=l.campaign_id
        AND channel='system' AND title IN ('Исследование рынка','Исследование отложено') ORDER BY occurred DESC,id DESC LIMIT 1) search ON true
      LEFT JOIN LATERAL (SELECT jsonb_object_agg(status,n) AS counts FROM (
        SELECT status,count(*) AS n FROM activity WHERE lot_id=l.id AND campaign_id=l.campaign_id AND channel!='system' GROUP BY status
      ) grouped) t ON true
      WHERE l.campaign_id=$1 AND l.status!='archived' ORDER BY l.id`,
      [c.id],
    ),
    sql.query(
      `SELECT status,channel,occurred,id,lot_id AS lot,title,details_kind AS kind FROM activity WHERE campaign_id=$1 ORDER BY occurred DESC,id DESC LIMIT 5`,
      [c.id],
    ),
  ])
  const loops = Object.fromEntries(
    ['discover', 'dispatch', 'assess', 'syncInbox'].map((k) => [k, pulse(k)]),
  )
  const f = global.features
  const config = {
    goal: c.settings.goal,
    auto: c.settings.auto,
    sources: c.settings.sources?.length || 0,
    campaign: c.status,
    owner: user?.status === 'active',
    worker: f.worker !== false,
    assistant: f.assistant !== false,
    unhealthy: ['error', 'late'].includes(loops.discover.state),
    channels: channels.filter((k) => c.settings[k] && f[k] !== false),
  }
  const mail =
    !config.owner || !c.mailbox || f.email === false
      ? { state: !c.mailbox ? 'missing' : 'disabled' }
      : inboxPulse(c.mailbox)
  const now = Date.now()
  const lots = rows.rows.map((r) => progress({ ...r, job: currentJob(c.id, r.id) }, config, now))
  const {
    rows: [planning],
  } = await sql.query(
    `SELECT
    count(*) FILTER(WHERE p.state IN ('pending','working'))::int AS pending,
    count(*) FILTER(WHERE p.state='failed')::int AS failed,max(p.planned_at) AS last
    FROM sales_plans p JOIN lots l ON l.id=p.lot_id JOIN shelves s ON s.id=l.shelf_id
    WHERE p.campaign_id=$1 AND l.status='running' AND s.status='running'`,
    [c.id],
  )
  planning.enabled =
    f.planner !== false && config.worker && config.assistant && config.owner && c.status === 'running'
  return { now, config, loops, mail, lots, planning, last: last.rows }
}

export function installMonitor(api, scope) {
  api.get('/campaigns/:id/monitor', async (req, res) => {
    const c = await access(req.user, req.params.id)
    res.json(await monitor(c))
  })
  api.post('/tasks/batch', async (req, res) => res.json(await batchFailures(req.user, req.body)))
  api.get('/tasks', async (req, res) => {
    const { bucket: task, campaign, lot, page, channel, kind } = taskParams.parse(req.query)
    const ids = campaign
      ? [(await access(req.user, campaign)).id]
      : (await scope(req.user)).campaigns.map((x) => x.id)
    const { rows } = await sql.query(
      `SELECT a.id,a.campaign_id AS campaign,a.lot_id AS lot,a.target,a.title,a.occurred,a.channel,a.status,
        a.details_kind AS kind,a.thread_id AS thread
      ${fromTasks} AND (${bucket})=$2 AND ($3::int IS NULL OR a.lot_id=$3) AND ($4::text IS NULL OR a.channel::text=$4)
      AND ($5::text IS NULL OR a.details_kind=$5)
      ORDER BY a.occurred DESC,a.id DESC LIMIT 13 OFFSET $6`,
      [ids, task, lot || null, channel || null, kind || null, (page - 1) * 12],
    )
    const selection =
      task === 'fix'
        ? (
            await sql.query(
              `SELECT a.id,a.updated_at AS version
      ${fromTasks} AND a.status='blocked' AND a.channel!='system'
      AND ($2::int IS NULL OR a.lot_id=$2) AND ($3::text IS NULL OR a.channel::text=$3)
      AND ($4::text IS NULL OR a.details_kind=$4)
      ORDER BY a.occurred DESC,a.id DESC`,
              [ids, lot || null, channel || null, kind || null],
            )
          ).rows
        : undefined
    res.json({ rows: rows.slice(0, 12), more: rows.length > 12, selection })
  })
  // Visible visits only. Reopening tabs or polling keeps the same recap window.
  api.post('/visit', async (req, res) => {
    const campaign = z.number().int().positive().optional().parse(req.body?.campaign)
    const c = campaign ? await access(req.user, campaign) : null
    const { campaigns } = await scope(req.user)
    const ids = campaigns.map((c) => c.id)
    const {
      rows: [visit],
    } = await sql.query(
      `INSERT INTO sales_visits AS v(person,seen,opened) VALUES ($1,now(),now())
      ON CONFLICT(person) DO UPDATE SET
        since_at=CASE WHEN v.seen<now()-interval '30 minutes' THEN v.seen ELSE v.since_at END,
        opened=CASE WHEN v.seen<now()-interval '30 minutes' THEN now() ELSE v.opened END,
        seen=now() RETURNING opened,since_at AS since`,
      [req.user.id],
    )
    const { rows } = await sql.query(
      `SELECT campaign_id AS campaign,
      count(*) FILTER(WHERE status IN ('sent','submitted','live'))::int AS sent,
      count(*) FILTER(WHERE status='inbox')::int AS replies,
      count(*) FILTER(WHERE status='review')::int AS drafts
      FROM activity WHERE campaign_id=ANY($1::int[]) AND EXISTS(SELECT 1 FROM lots l WHERE l.id=activity.lot_id AND l.status!='archived') AND details_legacy IS NOT TRUE AND channel!='system'
      AND (CASE WHEN status='inbox' THEN created_at ELSE occurred END) > coalesce($2::timestamptz,$3::timestamptz-interval '24 hours')
      AND (CASE WHEN status='inbox' THEN created_at ELSE occurred END) <= $3::timestamptz GROUP BY 1`,
      [ids, visit.since, visit.opened],
    )
    // Claim a single opening across refreshes and simultaneous tabs. A recap is
    // stored in this person's campaign dialog and is available for follow-up chat.
    let message = null
    if (c && ids.includes(c.id)) {
      const mark = await sql.query(
        `UPDATE sales_visits SET recap_opened=opened WHERE person=$1
        AND date_trunc('milliseconds',opened)=$2::timestamptz AND recap_opened IS DISTINCT FROM opened RETURNING person`,
        [req.user.id, visit.opened],
      )
      if (mark.rowCount) {
        try {
          const [flow, tasks] = await Promise.all([monitor(c), taskCounts([c.id])])
          const advice = flow.planning.enabled ? await nextSteps([c.id]) : []
          const text = greeting({ ...visit, rows }, flow, tasks, c.id, advice)
          if (text)
            message = await add('dialog', {
              campaign: c.id,
              person: req.user.id,
              role: 'assistant',
              message: text,
              files: [],
            })
        } catch (e) {
          await sql.query(
            "UPDATE sales_visits SET recap_opened=NULL WHERE person=$1 AND date_trunc('milliseconds',recap_opened)=$2::timestamptz",
            [req.user.id, visit.opened],
          )
          throw e
        }
      }
    }
    res.json({ ...visit, rows, message })
  })
}
