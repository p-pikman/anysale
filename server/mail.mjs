import { receive, smtp } from './mail-native.mjs'
import { nativeSend, syncNative } from './mail-sync.mjs'
import { messageDomain, preview, systemMail } from './settings.mjs'
import { watchInbox } from './pulse.mjs'
import { address, gmail } from './mail-composio.mjs'
export { address, gmail }
import MailComposer from 'nodemailer/lib/mail-composer/index.js'
import { check, open, first, owner, add, byId, list, event, sql } from './cms.mjs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

export const baseMailbox = systemMail
export async function verify(box) {
  check(!preview, 'В деморежиме подключения отключены', 409)
  if (box.protocol) {
    await receive(box).catch(() =>
      check(
        false,
        'Не удалось войти по ' +
          box.protocol.toUpperCase() +
          '. Проверьте сервер, логин и пароль приложения.',
        400,
      ),
    )
    await smtp(box).catch(() =>
      check(false, 'Не удалось войти по SMTP. Проверьте сервер, порт и данные для отправки.', 400),
    )
    return
  }
  check(
    (await gmail(box, 'profile')).emailAddress?.toLowerCase() === box.address,
    'Подключён другой почтовый ящик',
    400,
  )
}
export async function mailbox(c) {
  const box = await byId('vault', c.mailbox)
  check(box?.kind === 'mail' && box.person === c.creator, 'Подключите почту владельца кампании', 400)
  return {
    ...(box.label === 'system' ? baseMailbox : { address: box.address, ...open(box.cipher) }),
    id: box.id,
  }
}
export async function send(box, to, subject, text, attachments = [], parent = null, identity = null) {
  check(
    address.test(to) && subject && !/[\n\r]/.test(subject) && text,
    'Проверьте адрес, тему и текст',
    400,
  )
  check(!preview, 'В деморежиме почта отключена', 409)
  if (box.protocol)
    return nativeSend(box, { from: box.address, to, subject, text, attachments }, parent, identity)
  let thread = {}
  if (parent) {
    check(/^[0-9a-f]{8,40}$/.test(parent), 'Письмо недоступно', 400)
    const source = await gmail(box, 'messages/' + parent, {
      format: 'metadata',
      fields: 'threadId,labelIds,payload(headers)',
    })
    const header = (key) => source.payload.headers.find((h) => h.name.toLowerCase() === key)?.value || ''
    const from = header('from').match(/<([^>]+)>/)?.[1] || header('from')
    check(
      from.toLowerCase() === to.toLowerCase() &&
        !source.labelIds.some((x) => ['SPAM', 'SENT', 'TRASH', 'DRAFT'].includes(x)) &&
        /^<[^<>\s]+>$/.test(header('message-id')),
      'Проверьте отправителя исходного письма',
      400,
    )
    thread = {
      threadId: source.threadId,
      inReplyTo: header('message-id'),
      references: header('message-id'),
    }
  }
  const msg = new MailComposer({
    from: box.address,
    to,
    subject,
    text,
    attachments,
    inReplyTo: thread.inReplyTo,
    references: thread.references,
    messageId: identity ? '<' + identity + '@' + messageDomain + '>' : undefined,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  const raw = (await msg.compile().build()).toString('base64url')
  const result = await gmail(box, 'messages/send', {}, { raw, threadId: thread.threadId })
  check(result.id, 'Статус отправки требует сверки', 502)
  return result
}
export async function attachments(c, ids) {
  let total = 0
  const files = []
  for (const id of ids || []) {
    const file = await first('mediafiles', { campaign: c.id, token: id })
    check(file, 'Файл недоступен', 400)
    total += file.bytes
    check(total <= 16000000, 'Вложения превышают 16 МБ', 400)
    files.push({
      filename: file.name,
      contentType: file.mime,
      content: await readFile(path.join(process.env.MEDIA, file.token)),
    })
  }
  return files
}
export async function bootstrapMail() {
  const user = await first('people', { email: owner })
  if (!(await first('vault', { person: user.id, kind: 'mail', address: owner }))) {
    await verify(baseMailbox)
    await add('vault', { person: user.id, kind: 'mail', label: 'system', address: owner })
  }
}
async function headerData(box, id) {
  const raw = await gmail(box, 'messages/' + id, {
    format: 'metadata',
    fields: 'id,threadId,labelIds,internalDate,payload(headers)',
  })
  const headers = Object.fromEntries(raw.payload.headers.map((h) => [h.name.toLowerCase(), h.value]))
  return { ...raw, headers }
}
export async function sync(box, campaigns) {
  if (box.protocol) {
    const account = await byId('vault', box.id)
    if (account) {
      const report = await syncNative(account, box)
      if (report.failed) throw Error('mail_incomplete')
    }
    return 'ok'
  }
  const map = new Map()
  const refs = new Map()
  for (const c of campaigns) {
    for (const a of await list('activity', { campaign: c.id, channel: 'email' })) {
      if (!a.lot) continue
      const { threadId, mid } = a.details
      for (const id of [threadId, a.status === 'sent' ? mid : null].filter(Boolean)) {
        const previous = map.get(id)
        map.set(
          id,
          map.has(id) && (previous?.lot !== a.lot || previous?.campaign !== a.campaign) ? null : a,
        )
      }
      if (a.status === 'sent') {
        const key =
          a.target.toLowerCase() +
          '|' +
          a.title
            .replace(/^(re|aw|tr):\s*/i, '')
            .trim()
            .toLowerCase()
        refs.set(key, refs.has(key) && refs.get(key)?.lot !== a.lot ? null : a)
      }
    }
  }
  if (!map.size && !refs.size) return 'empty'
  const cursor = 'gmail:' + box.address
  const state = (await sql.query('select * from mail_cursor where id=$1', [cursor])).rows[0]
  const since = state?.watermark || Math.floor(Date.now() / 1000) - 86400 * 7
  const from = state?.started || Math.floor(Date.now() / 1000)
  const page = await gmail(box, 'messages', {
    q: 'after:' + since + ' -in:sent -in:spam -in:trash -in:drafts',
    maxResults: 40,
    ...(state?.page ? { pageToken: state.page } : {}),
  })
  for (const { id, threadId } of page.messages || []) {
    const identity = 'in:' + box.address + ':' + id
    if (await first('activity', { identity })) continue
    const m = await headerData(box, id)
    const sender = (m.headers.from?.match(/<([^>]+)>/)?.[1] || m.headers.from || '').toLowerCase()
    const title = m.headers.subject || ''
    if (
      !address.test(sender) ||
      /код входа|проверочный код|код для входа|verification code|password|one.time|sign.in|security alert|mot de passe|connexion|подтверждение входа/i.test(
        title,
      )
    )
      continue
    const anchor = map.has(threadId)
      ? map.get(threadId)
      : refs.get(
          sender +
            '|' +
            title
              .replace(/^(re|aw|tr):\s*/i, '')
              .trim()
              .toLowerCase(),
        )
    if (!anchor) continue
    const c = campaigns.find((x) => x.id === anchor.campaign)
    const { decodeMessage } = await import('./archive.mjs')
    const message = await decodeMessage(await gmail(box, 'messages/' + id, { format: 'full' }))
    if (message.restricted || (!message.body && !message.files.length)) continue
    await event(
      c,
      { id: anchor.lot },
      'email',
      'inbox',
      title,
      sender,
      { body: message.body || 'Получены вложения', threadId, mid: id },
      identity,
      new Date(+m.internalDate).toISOString(),
    )
  }
  await sql.query(
    'insert into mail_cursor values($1,$2,$3,$4) on conflict(id) do update set watermark=$2,page=$3,started=$4',
    [
      cursor,
      page.nextPageToken ? since : from - 300,
      page.nextPageToken || null,
      page.nextPageToken ? from : null,
    ],
  )
  return page.nextPageToken ? 'paging' : 'ok'
}
export async function syncAll() {
  for (const account of await list('vault', { kind: 'mail' })) {
    const campaigns = await list('campaigns', { mailbox: account.id, creator: account.person })
    if (!campaigns.length || (await byId('people', account.person))?.status !== 'active') continue
    try {
      await watchInbox(account.id, async () => sync(await mailbox(campaigns[0]), campaigns))
    } catch (e) {
      console.warn('Mail synchronization unavailable', account.id, e.name)
    }
  }
}
