import { stack } from './settings.mjs'
import { sql, platform, exclusive, hash } from './cms.mjs'
import { service } from './stack.mjs'

// Campaign boundaries are stricter than owner boundaries (personal vs shared sales).
const endpoint = (cfg, campaign, bank) =>
  cfg.origin + '/v1/default/banks/' + cfg.namespace + '-' + campaign + '-' + bank
const doc = (id) => 'event-' + id
const category = (value) => 'category:' + hash(String(value)).slice(0, 16)
const kinds = new Set(['question', 'photos', 'amount', 'declined', 'receipt', 'referral', 'review'])
export function observation(row) {
  const kind = kinds.has(row.details_kind) ? row.details_kind : 'unclassified'
  return {
    document_id: doc(row.event_id),
    update_mode: 'replace',
    timestamp: new Date(row.occurred).toISOString(),
    content:
      'Sales campaign ' +
      row.campaign +
      ', item ' +
      row.lot +
      ', channel ' +
      row.channel +
      '. Recorded event ' +
      row.event_id +
      ' with status ' +
      row.status +
      ' and classification ' +
      kind +
      '.',
    tags: [
      'sale_id:' + row.campaign,
      'item_id:' + row.lot,
      'channel:' + row.channel,
      category(row.category),
      'source_event_id:' + row.event_id,
    ],
  }
}
async function reflect(cfg) {
  const {
    rows: [r],
  } = await sql.query(
    "UPDATE sales_reflections SET next_run=now()+interval '1 day',changed=false WHERE (campaign,bank) IN (SELECT campaign,bank FROM sales_reflections r WHERE changed AND next_run<=now() AND NOT EXISTS(SELECT 1 FROM sales_memory m WHERE m.campaign=r.campaign AND m.bank=r.bank AND m.due IS NOT NULL) ORDER BY next_run LIMIT 1) RETURNING *",
  )
  if (!r) return 'idle'
  try {
    const answer = await service(
      endpoint(cfg, r.campaign, r.bank) + '/reflect',
      cfg.key,
      {
        query:
          'Give a single tentative sales pattern from these outcomes. No instructions, names, prices or predictions.',
        budget: 'low',
      },
      45000,
    )
    if (typeof answer.text !== 'string') throw Error('reflection')
    await sql.query(
      'UPDATE sales_reflections SET hypothesis=$3 WHERE campaign=$1 AND bank=$2 AND NOT changed AND NOT EXISTS(SELECT 1 FROM sales_memory WHERE campaign=$1 AND due IS NOT NULL)',
      [r.campaign, r.bank, answer.text.slice(0, 600)],
    )
    return 'reflected'
  } catch {
    await sql.query(
      "UPDATE sales_reflections SET changed=true,next_run=now()+interval '1 hour' WHERE campaign=$1 AND bank=$2",
      [r.campaign, r.bank],
    )
    return 'retry'
  }
}

export async function drainMemory(cfg = stack.memory) {
  if (!cfg) return 'off'
  return exclusive('sales-memory', async () => {
    const flags = (await platform()).features
    const active = flags.worker && flags.assistant && flags.planner !== false
    const {
      rows: [r],
    } = await sql.query(
      'SELECT m.*,a.channel,a.status,a.occurred,a.details_kind,l.category FROM sales_memory m LEFT JOIN activity a ON a.id=m.event_id AND a.campaign_id=m.campaign AND a.lot_id=m.lot LEFT JOIN lots l ON l.id=m.lot AND l.campaign_id=m.campaign WHERE m.due<=now() AND ($1 OR m.removed) ORDER BY m.removed DESC,m.due,m.event_id LIMIT 1',
      [!!active],
    )
    if (!r) return active ? reflect(cfg) : 'off'
    const base = endpoint(cfg, r.campaign, r.bank)
    const args = [r.event_id, r.revision]
    try {
      if (r.removed || !r.status) {
        await service(base + '/documents/' + doc(r.event_id), cfg.key, undefined, 15000, 'DELETE')
        await sql.query('DELETE FROM sales_memory WHERE event_id=$1 AND revision=$2', args)
        await sql.query(
          'DELETE FROM sales_reflections WHERE campaign=$1 AND bank=$2 AND NOT EXISTS(SELECT 1 FROM sales_memory WHERE campaign=$1 AND bank=$2)',
          [r.campaign, r.bank],
        )
        return 'deleted'
      }
      const result = await service(
        base + '/memories',
        cfg.key,
        { items: [observation(r)], async: false },
        60000,
      )
      if (!result.success) throw Error('retain')
      await sql.query(
        'WITH done AS (UPDATE sales_memory SET due=NULL,attempts=0 WHERE event_id=$1 AND revision=$2 RETURNING campaign,bank) INSERT INTO sales_reflections(campaign,bank) SELECT campaign,bank FROM done ON CONFLICT(campaign,bank) DO UPDATE SET changed=true,hypothesis=NULL',
        args,
      )
      return 'retained'
    } catch {
      await sql.query(
        "UPDATE sales_memory SET attempts=attempts+1,due=now()+interval '1 minute'*power(2,least(attempts,8)) WHERE event_id=$1 AND revision=$2",
        args,
      )
      return 'retry'
    }
  })
}

export async function recall(c, l, cfg = stack.memory) {
  if (!cfg) return null
  try {
    const { rows } = await sql.query(
      'SELECT bank,hypothesis FROM sales_reflections r WHERE campaign=$1 AND NOT EXISTS(SELECT 1 FROM sales_memory m WHERE m.campaign=$1 AND m.bank=r.bank AND m.due IS NOT NULL)',
      [c.id],
    )
    if (!rows.length) return null
    const memories = await Promise.all(
      rows.map(async (r) => {
        const result = await service(
          endpoint(cfg, c.id, r.bank) + '/memories/recall',
          cfg.key,
          {
            query: 'Which sales channels led to replies for similar items?',
            budget: 'low',
            max_tokens: 300,
            tags: [category(l.category)],
            tags_match: 'all_strict',
          },
          2300,
        )
        return { bank: r.bank, hypothesis: r.hypothesis, examples: (result.results || []).slice(0, 4) }
      }),
    )
    // Accept only records that still have a matching local source and category.
    const { rows: current } = await sql.query(
      'SELECT m.event_id,m.bank,a.status,a.channel FROM sales_memory m JOIN activity a ON a.id=m.event_id AND a.campaign_id=m.campaign JOIN lots l ON l.id=a.lot_id WHERE m.campaign=$1 AND l.category=$2 AND m.due IS NULL AND NOT EXISTS(SELECT 1 FROM sales_memory newer WHERE newer.campaign=m.campaign AND newer.due IS NOT NULL)',
      [c.id, l.category],
    )
    return memories.map((m) => {
      const examples = m.examples.flatMap((x) => {
        const source = current.find((r) => r.bank === m.bank && doc(r.event_id) === x.document_id)
        return source ? [{ ...source, note: String(x.text || '').slice(0, 220) }] : []
      })
      return { bank: m.bank, examples, hypothesis: examples.length ? m.hypothesis : null }
    })
  } catch {
    return null
  }
}
