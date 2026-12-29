import addressParser from 'nodemailer/lib/addressparser/index.js'
import { sql, edit, first, event, exclusive, byId, hash } from './cms.mjs'

// A subject or a contact alone is never sufficient to share a private message.
function oneAddress(line) {
  const found = addressParser(String(line || ''), { flatten: true })
  const address = found.length === 1 ? found[0]?.address?.toLowerCase() : ''
  return /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(address) ? address : null
}
export async function connectConversations(account, address, preview = false, native = false) {
  const args = [account.person, account.id, address]
  const { rows } = native
    ? { rows: [] }
    : await sql.query(
        `WITH anchors AS (
    SELECT t.external_id, min(t.id) AS thread, array_agg(DISTINCT lower(a.target)) AS targets
    FROM threads t JOIN campaigns c ON c.id=t.campaign_id AND c.creator_id=$1 AND c.mailbox_id=$2
    JOIN activity a ON a.campaign_id=c.id AND a.lot_id=t.lot_id AND a.thread_id=t.id AND a.channel='email'
    JOIN mailstore old ON old.activity_id=a.id AND old.mid=a.details_mid AND old.person_id=$1 AND old.account=$3
      AND old.thread=t.external_id AND NOT old.restricted
    WHERE a.status IN ('inbox','sent')
    GROUP BY t.external_id HAVING count(DISTINCT t.id)=1)
    SELECT m.id,m.direction,m.mid,m.thread,m.from_line,m.to_line,m.occurred,k.targets,t.campaign_id,t.lot_id,t.id AS link
    FROM anchors k JOIN mailstore m ON m.thread=k.external_id AND m.account=$3 AND m.person_id=$1
    JOIN threads t ON t.id=k.thread
    WHERE NOT m.restricted AND m.activity_id IS NULL AND m.direction IN ('sent','inbox')
      AND NOT EXISTS(SELECT 1 FROM activity a JOIN campaigns c ON c.id=a.campaign_id
        WHERE c.mailbox_id=$2 AND a.details_mid=m.mid AND a.channel='email')
    ORDER BY m.occurred,m.id`,
        args,
      )
  let linked = 0
  for (const r of rows) {
    const sent = r.direction === 'sent'
    const target = oneAddress(sent ? r.to_line : r.from_line)
    if (
      !target ||
      target === address.toLowerCase() ||
      (sent && oneAddress(r.from_line) !== address.toLowerCase())
    )
      continue
    // The first outbound is also recoverable from a delivery notification in the same Gmail thread.
    if (
      !r.targets.includes(target) &&
      !(sent && r.mid === r.thread && r.targets.every((t) => /^(mailer-daemon|postmaster)@/i.test(t)))
    )
      continue
    if (preview) {
      linked++
      continue
    }
    await exclusive('campaign:' + r.campaign_id, async () => {
      const c = await byId('campaigns', r.campaign_id)
      if (!c || c.mailbox !== account.id || c.creator !== account.person) return
      const m = await byId('mailstore', r.id)
      if (!m || m.restricted || m.activity || m.person !== account.person || m.account !== address)
        return
      const identity = sent ? 'gmail-sent:' + hash(address + ':' + m.mid) : 'in:' + address + ':' + m.mid
      let record = await first('activity', { campaign: c.id, channel: 'email', 'details.mid': m.mid })
      if (!record) {
        const legacy = sent || Date.parse(m.occurred) < Date.now() - 86400000
        record = await event(
          c,
          { id: r.lot_id },
          'email',
          sent ? 'sent' : 'inbox',
          m.subject,
          target,
          {
            threadId: m.thread,
            mid: m.mid,
            body: m.body || 'В письме нет текста.',
            legacy,
            source: 'gmail-external',
          },
          identity,
          m.occurred,
        )
      }
      if (record.thread !== r.link || record.lot !== r.lot_id) return
      await sql.query('UPDATE mailstore SET activity_id=$2 WHERE id=$1 AND activity_id IS NULL', [
        r.id,
        record.id,
      ])
      linked++
    })
    if (linked >= 100) break
  }
  // Recover interruptions between attaching a sent message and retiring an older reply task.
  if (!preview) {
    const { rows: answered } = await sql.query(
      `SELECT DISTINCT a.id,a.campaign_id FROM activity a
      JOIN campaigns c ON c.id=a.campaign_id AND c.creator_id=$1 AND c.mailbox_id=$2
      JOIN activity s ON s.campaign_id=a.campaign_id AND s.thread_id=a.thread_id AND s.lot_id=a.lot_id
        AND lower(s.target)=lower(a.target) AND s.status='sent' AND s.occurred>a.occurred
      WHERE a.status='inbox' AND a.details_handled_at IS NULL AND a.channel='email' AND s.channel='email'
        AND (s.details_source IN ('gmail-external','mail-external') OR a.details_source IN ('gmail-external','mail-external'))
      LIMIT 100`,
      args.slice(0, 2),
    )
    for (const row of answered)
      await exclusive('campaign:' + row.campaign_id, async () => {
        const a = await byId('activity', row.id)
        if (a?.status !== 'inbox' || a.details.handledAt) return
        const {
          rows: [s],
        } = await sql.query(
          `SELECT occurred FROM activity WHERE thread_id=$1 AND campaign_id=$2
        AND lot_id=$3 AND lower(target)=lower($4) AND status='sent' AND occurred>$5 ORDER BY occurred LIMIT 1`,
          [a.thread, a.campaign, a.lot, a.target, a.occurred],
        )
        if (!s) return
        await sql.query(
          'UPDATE activity SET details_handled_at=$1 WHERE id=$2 AND details_handled_at IS NULL',
          [s.occurred, a.id],
        )
        const { rows: drafts } = await sql.query(
          `SELECT id FROM activity WHERE campaign_id=$1 AND lot_id=$2 AND details_parent_id=$3
        AND status IN ('queued','review') AND created_at<=$4`,
          [a.campaign, a.lot, a.id, s.occurred],
        )
        for (const d of drafts) await edit('activity', d.id, { status: 'outdated' })
      })
  }
  return { candidates: rows.length, linked }
}
