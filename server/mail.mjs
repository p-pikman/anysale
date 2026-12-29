import { messageDomain, preview } from './settings.mjs'
import { watchInbox } from './pulse.mjs'
import { gunzipSync } from 'node:zlib'
import MailComposer from 'nodemailer/lib/mail-composer/index.js'
import { check, open, first, owner, add, seal, byId, list, event, now, edit, sql } from './cms.mjs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

export const address = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,30}$/i
export const baseMailbox = { address: owner, key: process.env.COMPOSIO_CONSUMER_KEY?.trim() }
export async function gmail(box, resource, params = {}, body) {
  check(!preview, 'Почта отключена в локальном режиме', 409)
  check(address.test(box.address) && box.key, 'Укажите подключение Gmail', 400)
  const endpoint =
    'https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(box.address) + '/' + resource
  const args = {
    toolkit_slug: 'gmail',
    endpoint,
    method: body ? 'POST' : 'GET',
    parameters: Object.entries(params).map(([name, value]) => ({
      name,
      value: String(value),
      type: 'query',
    })),
    body,
  }
  const payload = await callMcp(box, 'COMPOSIO_PROXY_EXECUTE', args)
  if (
    !body &&
    payload?.data?.remote_file_info &&
    /^(?:messages|threads)\/[a-zA-Z0-9_-]+$/.test(resource)
  ) {
    return readLargeResult(box, payload.data.remote_file_info.file_path, resource.split('/')[1])
  }
  check(
    payload?.successful && payload.data?.status === 200 && payload.data.data,
    'Проверьте доступ Composio к выбранному Gmail',
    502,
  )
  return payload.data.data
}
async function callMcp(box, name, args) {
  const response = await fetch('https://connect.composio.dev/mcp', {
    method: 'POST',
    headers: {
      'x-consumer-api-key': box.key,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
    signal: AbortSignal.timeout(90000),
  })
  check(response.ok, 'Composio временно недоступен', 502)
  const raw = (await response.text()).trim()
  const data = raw.startsWith('{')
    ? JSON.parse(raw)
    : raw
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => JSON.parse(l.slice(5)))
        .find((x) => x.id === 1)
  const result = data?.result
  const payload =
    result?.structuredContent || (result?.content?.[0]?.text ? JSON.parse(result.content[0].text) : null)
  return payload
}
// Only read the file returned by the immediately preceding scoped Gmail GET.
// The Python program is constant. No email text, filename or subject becomes code.
async function readLargeResult(box, filename, expected) {
  check(
    /^\/mnt\/files\/execute\/[A-Za-z0-9_-]+\.json$/.test(filename),
    'Неверный формат большого ответа',
    502,
  )
  const chunks = []
  let total = 1
  for (let offset = 0; offset < total; offset += 8500) {
    const code = `import json, gzip, base64
with open(${JSON.stringify(filename)}, "rb") as f:
    record = json.load(f)["results"][0]["response"]["data"]
assert record["status"]==200
data=record["data"]
def compact(p):
    p["headers"]=[h for h in p.get("headers",[]) if h.get("name","").lower() in {"from","to","cc","subject","content-type","in-reply-to","message-id","references"}]
    for child in p.get("parts",[]):
        compact(child)
for msg in data.get("messages",[data]):
    if msg.get("payload"):
        compact(msg["payload"])
packed=base64.b64encode(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)).decode()
print(str(len(packed))+":"+packed[${offset}:${offset + 8500}])`
    const part = await callMcp(box, 'COMPOSIO_REMOTE_WORKBENCH', { code_to_execute: code })
    const encoded = String(part?.data?.stdout || part?.data?.results || '').trim()
    const result = /^(\d+):([A-Za-z0-9+/=]+)$/.exec(encoded)
    check(result && Number(result[1]) <= 16000000, 'Не удалось получить большое письмо', 502)
    total = Number(result[1])
    check(result[2].length === Math.min(8500, total - offset), 'Получен неполный фрагмент письма', 502)
    chunks.push(result[2])
  }
  const doc = JSON.parse(
    gunzipSync(Buffer.from(chunks.join(''), 'base64'), { maxOutputLength: 36000000 }).toString(),
  )
  check(doc.id === expected, 'Идентификатор ответа не совпал', 502)
  return doc
}
export async function verify(box) {
  check(
    (await gmail(box, 'profile')).emailAddress?.toLowerCase() === box.address,
    'Подключён другой почтовый ящик',
    400,
  )
}
export async function mailbox(c) {
  const box = await byId('vault', c.mailbox)
  check(box?.kind === 'mail' && box.person === c.creator, 'Подключите почту владельца кампании', 400)
  return box.label === 'system' ? baseMailbox : { address: box.address, ...open(box.cipher) }
}
export async function send(box, to, subject, text, attachments = [], parent = null, identity = null) {
  check(
    address.test(to) && subject && !/[\n\r]/.test(subject) && text,
    'Проверьте адрес, тему и текст',
    400,
  )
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
