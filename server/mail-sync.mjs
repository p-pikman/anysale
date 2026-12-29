import { simpleParser } from 'mailparser'
import { archiveOwnerMail, messageDomain, preview } from './settings.mjs'
import { add, byId, check, enabled, event, exclusive, first, hash, sql } from './cms.mjs'
import { receive, smtp, nativeId, digest } from './mail-native.mjs'
import { secretMail } from './mail-filter.mjs'
import { connectConversations } from './thread-sync.mjs'

const rfcId = (id) => (typeof id === 'string' && /^<[^<>\s\x00-\x1f]{1,500}>$/.test(id) ? id : null)
const clean = (s) =>
  String(s || '')
    .replaceAll('\0', '')
    .trim()
const single = (line) => (line?.value?.length === 1 ? clean(line.value[0].address).toLowerCase() : '')
const outboundId = (identity) => '<' + hash(identity) + '@' + messageDomain + '>'
const remember = (id, mid, thread, rfc, peer, sent) =>
  sql.query('INSERT INTO native_refs VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING', [
    id,
    mid,
    thread,
    rfc,
    peer,
    sent,
  ])
export async function nativeSend(box, message, parent, identity, resolve) {
  check(!preview, 'Почта отключена', 409)
  let thread
  if (parent) {
    const {
      rows: [source],
    } = await sql.query(
      'SELECT * FROM native_refs WHERE box=$1 AND mid=$2 AND NOT sent AND peer=lower($3)',
      [box.id, parent, message.to],
    )
    check(
      rfcId(source?.rfc),
      'У исходного письма нет доступного Message-ID. Создайте отдельное письмо.',
      409,
    )
    message.inReplyTo = source.rfc
    message.references = source.rfc
    thread = source.thread
  }
  if (identity) message.messageId = outboundId(identity)
  const rfc = await smtp(box, message, resolve)
  const mid = nativeId(rfc)
  if (identity && box.id) {
    await remember(box.id, mid, thread || mid, rfc, message.to.toLowerCase(), true).catch(() =>
      console.warn('SMTP receipt index unavailable', box.id),
    )
  }
  return { id: mid, threadId: thread || mid }
}
// Most SMTP providers do not append an IMAP Sent copy. Reconstruct the sender's
// archive from accepted sales events, including POP3 accounts. Login codes are never events.
export async function archiveDelivered(account) {
  if (preview || (account.label === 'system' && !archiveOwnerMail)) return
  const { id, person, address } = account
  const { rows } = await sql.query(
    "SELECT a.id FROM activity a JOIN campaigns c ON c.id=a.campaign_id JOIN native_refs n ON n.box=c.mailbox_id AND n.mid=a.details_mid AND n.sent WHERE c.mailbox_id=$1 AND c.creator_id=$2 AND a.status='sent' AND a.channel='email' AND NOT EXISTS(SELECT 1 FROM mailstore m WHERE m.person_id=$2 AND m.account=$3 AND m.mid=n.mid) ORDER BY a.id DESC LIMIT 40",
    [id, person, address],
  )
  for (const row of rows) {
    const a = await byId('activity', row.id)
    if (!a || a.status !== 'sent') continue
    const { mid, body, threadId } = a.details
    const restricted = secretMail.test(a.title + ' ' + (body || '').slice(0, 2000))
    const files = []
    for (const token of a.details.files || []) {
      const f = await first('mediafiles', { campaign: a.campaign, token })
      if (f) files.push({ name: f.name, type: f.mime, bytes: f.bytes })
    }
    await add('mailstore', {
      identity: hash(hash(person + ':' + address) + ':' + mid),
      account: address,
      person,
      direction: 'sent',
      fromLine: address,
      toLine: a.target,
      mid,
      thread: threadId || mid,
      occurred: a.occurred,
      activity: restricted ? null : a.id,
      restricted,
      subject: restricted ? 'Служебное письмо о доступе' : a.title,
      body: restricted ? '' : body,
      files: restricted ? [] : files,
    })
  }
}

export async function nativeReceipt(box, a) {
  const mid = nativeId(outboundId(a.identity))
  const { rows } = await sql.query(
    'SELECT mid AS id, thread AS "threadId" FROM native_refs WHERE box=$1 AND mid=$2 AND peer=lower($3) AND sent',
    [box.id, mid, a.target],
  )
  return { messages: rows }
}

export async function parseNative(bytes, sent, address) {
  const msg = await simpleParser(bytes, {
    skipImageLinks: true,
    skipTextToHtml: true,
    maxHtmlLengthToParse: 1000000,
  })
  const rfc = rfcId(msg.messageId)
  const mid = nativeId(rfc || bytes)
  const refs = [msg.inReplyTo, ...[msg.references || []].flat().reverse()]
    .filter(rfcId)
    .slice(0, 50)
    .map(nativeId)
  const peer = single(sent ? msg.to : msg.from)
  const subject = clean(msg.subject) || 'Без темы'
  const body = clean(msg.text).slice(0, 500000)
  const restricted = secretMail.test(subject + ' ' + body.slice(0, 2000))
  const validPeer =
    /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(peer) &&
    peer !== address &&
    (!sent || (single(msg.from) === address && !msg.cc && !msg.bcc))
  return {
    mid,
    rfc,
    refs,
    peer: validPeer ? peer : null,
    restricted,
    direction: sent ? 'sent' : 'inbox',
    occurred: new Date(Math.min(msg.date?.getTime() || Date.now(), Date.now())).toISOString(),
    subject: restricted ? 'Служебное письмо о доступе' : subject,
    body: restricted ? '' : body,
    fromLine: clean(msg.from?.text),
    toLine: clean(msg.to?.text),
    ccLine: clean(msg.cc?.text),
    files: restricted
      ? []
      : msg.attachments.map((f) => ({
          name: clean(f.filename) || 'file',
          type: f.contentType,
          bytes: f.size,
        })),
  }
}

// Never link by sender or subject alone. A private message must also reference one
// unambiguous conversation with that counterparty in this mailbox.
async function ingest(account, bytes, sent, archive) {
  const { person, address, id } = account
  const { rfc, refs, peer, ...mail } = await parseNative(bytes, sent, address)
  const { mid } = mail
  const { rows } = await sql.query(
    'SELECT mid,thread FROM native_refs WHERE box=$1 AND mid=ANY($2::text[]) AND peer=$3',
    [id, [mid, ...refs], peer],
  )
  const threads = [...new Set([...refs, ...rows.map((x) => x.thread), mid])]
  const { rows: matches } =
    mail.restricted || !peer
      ? { rows: [] }
      : await sql.query(
          "SELECT DISTINCT a.campaign_id,a.lot_id,a.details_thread_id FROM activity a JOIN campaigns c ON c.id=a.campaign_id WHERE c.creator_id=$1 AND c.mailbox_id=$2 AND lower(a.target)=$3 AND a.channel='email' AND a.lot_id IS NOT NULL AND a.status IN ('sent','inbox') AND (a.details_mid=ANY($4::text[]) OR a.details_thread_id=ANY($4::text[])) LIMIT 2",
          [person, id, peer, threads],
        )
  const anchor = matches.length === 1 ? matches[0] : null
  const thread =
    anchor?.details_thread_id ||
    rows.find((x) => x.mid === mid)?.thread ||
    rows[0]?.thread ||
    refs.at(-1) ||
    mid
  let activity = null
  if (anchor) {
    const c = await byId('campaigns', anchor.campaign_id)
    if (!c || c.mailbox !== id || c.creator !== person) return 0
    const existing = await first('activity', { campaign: c.id, channel: 'email', 'details.mid': mid })
    if (existing) activity = existing.id
    else if (mail.body || mail.files.length) {
      const identity = 'native:' + hash([person, address, mid].join(':'))
      const record =
        (await first('activity', { identity })) ||
        (await event(
          c,
          { id: anchor.lot_id },
          'email',
          mail.direction,
          mail.subject,
          peer,
          {
            threadId: thread,
            mid,
            body: mail.body || 'Получены вложения',
            legacy: sent || Date.parse(mail.occurred) < Date.now() - 86400000,
            source: 'mail-external',
          },
          identity,
          mail.occurred,
        ))
      if (record.campaign === c.id && record.lot === anchor.lot_id) activity = record.id
    }
  }
  if (
    peer &&
    !mail.restricted &&
    (archive || activity || (sent && rfc?.endsWith('@' + messageDomain + '>')))
  )
    await remember(id, mid, thread, rfc, peer, sent)
  if (!archive) return Number(!!activity)
  const identity = hash(hash(person + ':' + address) + ':' + mid)
  const prior = await first('mailstore', { identity })
  if (prior) {
    if (activity && !prior.activity)
      await sql.query('UPDATE mailstore SET activity_id=$2 WHERE id=$1 AND activity_id IS NULL', [
        prior.id,
        activity,
      ])
    return 0
  }
  await add('mailstore', { ...mail, thread, identity, person, account: address, activity })
  return 1
}
export async function syncNative(account, box, resolve) {
  check(!preview, 'Почта отключена', 409)
  const archive = account.label !== 'system' || archiveOwnerMail
  const prefix = [archive, box.protocol, box.host, box.user || box.address].join(':') + ':'
  const key = (value) => digest(prefix + value)
  return exclusive('native:' + account.id, async () => {
    let saved = 0,
      failed = 0,
      skipped = 0
    if (!(await byId('vault', account.id)) || !(await enabled('email'))) return { saved, failed }
    if (archive) await archiveDelivered(account)
    await receive(
      box,
      {
        async pending(values) {
          const { rows } = await sql.query('SELECT uid FROM native_seen WHERE box=$1', [account.id])
          const seen = new Set(rows.map((r) => r.uid))
          return values.filter((value) => !seen.has(key(value)))
        },
        async save(uid, bytes, sent) {
          if (!(await byId('vault', account.id)) || !(await enabled('email')))
            throw Error('mail_disconnected')
          if (!bytes) skipped++
          else {
            try {
              saved += await ingest(account, bytes, sent, archive)
            } catch {
              failed++
              return
            }
          }
          await sql.query('INSERT INTO native_seen VALUES($1,$2) ON CONFLICT DO NOTHING', [
            account.id,
            key(uid),
          ])
        },
      },
      resolve,
    )
    const { linked } = await connectConversations(account, account.address, false, true)
    return { saved, failed, skipped, linked }
  })
}
