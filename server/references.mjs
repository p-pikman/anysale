import { access, byId } from './cms.mjs'

const label = (v) =>
  String(v || '')
    .replace(/[\n\r\[\]<>\\*_~~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
export const lotLink = (l) =>
  '[' +
  label((l.details?.code || 'L' + String(l.id).padStart(3, '0')) + ' · ' + l.title) +
  '](/lots/' +
  l.id +
  ')'
const threadLink = (a) =>
  '[Цепочка · ' + (label(a.target) || 'Письма') + '](/threads/' + a.campaign + '/' + a.thread + ')'
const archiveLink = (m) => '[Письма · ' + (label(m.subject) || 'Без темы') + '](/mail/' + m.id + ')'
export const citationGuide =
  'Вставляй в answer сразу после упоминания вещи маркер [[lot:ID]], после предложения, суммы или вывода по письму маркер [[mail:ID]] с числовым id соответствующей записи. Используй только переданные ID. Не пиши внутренние URL самостоятельно. В письма, поля карточек и черновики маркеры не вставляй. Ответы оформляй в Markdown, выделяй названия и ключевые суммы, разделяй варианты списком.'
function resolve(text, links, defaults = []) {
  const found = new Set()
  const main = String(text || '')
    .replace(/\[([^\]\n]+)\]\(\/(?:lots|threads|mail)\/[^)\n]*\)/g, '$1')
    .replace(/\[\[(lot|mail):\s*(\d+)\]\]/gi, (_, type, id) => {
      const link = links.get(type.toLowerCase() + ':' + id)
      if (!link || found.has(link)) return ''
      found.add(link)
      return link
    })
    .trim()
  const more = []
  for (const key of defaults) {
    const link = links.get(key)
    if (link && !found.has(link)) {
      found.add(link)
      more.push(link)
    }
  }
  return [main, ...more].filter(Boolean).join('\n\n')
}

const isMail = (a) => a.channel === 'email' && a.thread && ['sent', 'inbox'].includes(a.status)
function senderMatch(value, a) {
  const target = a.target?.toLowerCase() || ''
  const domain = target.split('@')[1]?.split('.')[0]
  if (!target) return false
  if (value.includes(target)) return true
  return (
    domain?.length >= 5 &&
    !['gmail', 'yahoo', 'icloud', 'hotmail', 'yandex', 'outlook', 'protonmail', 'gmx'].includes(
      domain,
    ) &&
    value.replace(/[^\p{L}\d]+/gu, '').includes(domain.replace(/[^\p{L}\d]+/gu, ''))
  )
}
export function rankEvidence(events, focus, question) {
  const query = question.toLowerCase()
  const records = events.filter((e) => !focus.length || focus.includes(e.lot))
  const email = /письм|пис[еьа]|ответ|переписк|цепоч|предложени|услови|покупател|inbox|email|mail/i.test(
    query,
  )
  const score = (a) =>
    isMail(a) ? (senderMatch(query, a) ? 10 : 0) + (email ? (a.status === 'inbox' ? 3 : 1) : 0) : 0
  return records
    .map((a) => [a, score(a)])
    .sort((a, b) => b[1] - a[1])
    .map(([a]) => a)
}

export function linkChat(text, lots, events, focus, anchor, question = '') {
  const links = new Map(),
    defaults = []
  const match = String(text).toLowerCase()
  const explicit = new Set(Array.from(match.matchAll(/\[\[mail:\s*(\d+)\]\]/g), (m) => Number(m[1])))
  const mail = events.filter(isMail)
  const relevant = mail.filter(
    (a) =>
      anchor?.id === a.id ||
      explicit.has(a.id) ||
      senderMatch(match, a) ||
      senderMatch(question.toLowerCase(), a),
  )
  // Fallback only when the request identifies one specific conversation.
  if (!relevant.length && /письм|ответ|переписк|цепоч|email/i.test(question) && focus.length === 1) {
    const same = mail.filter((a) => a.lot === focus[0])
    if (new Set(same.map((a) => a.thread)).size === 1) relevant.push(same[0])
  }
  for (const a of mail) links.set('mail:' + a.id, threadLink(a))
  for (const l of lots) {
    const code = l.details.code || 'L' + String(l.id).padStart(3, '0')
    const key = 'lot:' + l.id
    links.set(key, lotLink(l))
    if (
      relevant.some((a) => a.lot === l.id) ||
      focus.includes(l.id) ||
      match.includes(code.toLowerCase()) ||
      match.includes(l.title.toLowerCase())
    )
      defaults.push(key)
  }
  const sources = [...new Map(relevant.map((a) => [a.thread, 'mail:' + a.id])).values()]
  return resolve(text, links, [...defaults.slice(0, 6), ...sources.slice(0, 6)])
}
export async function linkArchive(text, messages, user, compare = false) {
  const links = new Map(),
    defaults = [],
    campaigns = new Map()
  for (const [index, m] of messages.entries()) {
    if (m.restricted) continue
    const key = 'mail:' + (compare ? index + 1 : m.id)
    links.set(key, archiveLink(m))
    if (!compare && index === 0) defaults.push(key)
    if (!m.activity) continue
    const a = await byId('activity', m.activity)
    if (!a?.lot) continue
    if (!campaigns.has(a.campaign))
      campaigns.set(a.campaign, await access(user, a.campaign).catch(() => null))
    if (!campaigns.get(a.campaign)) continue
    const id = 'lot:' + a.lot
    if (!links.has(id)) {
      const l = await byId('lots', a.lot)
      if (l?.campaign === a.campaign) {
        links.set(id, lotLink(l))
        defaults.push(id)
      }
    }
  }
  const input = compare ? text.replace(/\[(\d+)\](?!\()/g, '[[mail:$1]]') : text
  return resolve(input, links, defaults)
}
