import { buildConfig, getPayload } from 'payload'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto'
import { installing } from './install.mjs'
import { Pool } from 'pg'

import { installMemory } from './memory-queue.mjs'
import { stack, owner, secret, pool, preview } from './settings.mjs'
export { owner }
export const sql = new Pool(pool)
import { collections, globals, jobs } from './schema.mjs'
const config = buildConfig({
  secret,
  admin: { disable: true, user: 'people' },
  email: () => ({
    name: 'anysale mail',
    defaultFromAddress: owner,
    defaultFromName: 'anysale',
    sendEmail: async ({ to, subject, text }) => {
      const { baseMailbox, send } = await import('./mail.mjs')
      return send(baseMailbox, to, subject, text)
    },
  }),
  telemetry: false,
  typescript: { autoGenerate: false },
  db: postgresAdapter({ pool, push: installing }),
  collections,
  globals,
  jobs,
})
export const cms = await getPayload({ config })
const mediaPaths = {
  lots: [
    ['media', 'images'],
    ['details.publishedMedia', 'details.publicImages'],
  ],
  activity: [['details.attachments', 'details.files']],
  dialog: [['attachments', 'files']],
}
function parent(row, key) {
  const [a, b] = key.split('.')
  return b ? [row[a], b] : [row, a]
}
// Translate private random file handles at the boundary. CMS stores relationships only.
async function translate(collection, docs, writing = false) {
  if (!docs.length) return docs
  const changes = [],
    refs = new Set()
  for (const row of docs) {
    if (!writing) {
      if (collection === 'families') row.members ??= []
      if (collection === 'campaigns') {
        const s = row.settings
        for (const k of ['name', 'phone', 'contact', 'city']) s[k] ??= ''
        s.sources ??= []
        for (const route of s.sources) {
          route.recipient ??= ''
          route.url ??= ''
        }
      }
      if (collection === 'lots')
        for (const k of ['description', 'condition', 'attributes', 'price', 'country', 'currency'])
          row.details[k] ??= ''
    }
    for (const pair of mediaPaths[collection] || []) {
      const [a, b] = writing ? [pair[1], pair[0]] : pair
      const [obj, k] = parent(row, a)
      if (!obj || (writing && !(k in obj))) continue
      const ids = obj[k] || []
      ids.forEach((id) => refs.add(id))
      changes.push({ obj, k, to: b.split('.').at(-1), ids, c: row.campaign })
    }
  }
  const key = writing ? 'token' : 'id',
    out = writing ? 'id' : 'token'
  const files = new Map()
  const refList = [...refs]
  for (let i = 0; i < refList.length; i += 1000) {
    const rows = await cms.find({
      collection: 'mediafiles',
      depth: 0,
      joins: false,
      where: { [key]: { in: refList.slice(i, i + 1000) } },
      pagination: false,
    })
    for (const f of rows.docs) files.set(f[key], f)
  }
  for (const { obj, k, to, ids, c } of changes) {
    obj[to] = ids.map((id) => {
      const f = files.get(id)
      check(f && f.campaign === c, 'Файл недоступен', 400)
      return f[out]
    })
    delete obj[k]
  }
  return docs
}
const one = async (collection, result) => (result ? (await translate(collection, [result]))[0] : null)
export const byId = async (collection, id) => {
  if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) return null
  return one(
    collection,
    await cms.findByID({ collection, id: Number(id), disableErrors: true, depth: 0, joins: false }),
  )
}
export async function query(collection, where = {}, sort = '-id', limit = 2000, page = 1) {
  const r = await cms.find({ collection, where, sort, limit, page, depth: 0, joins: false })
  return translate(collection, r.docs)
}
export async function pageOf(collection, where, page = 1, limit = 25, sort = ['-occurred', '-id']) {
  const { docs, totalPages, totalDocs } = await cms.find({
    collection,
    depth: 0,
    joins: false,
    where,
    page,
    sort,
    limit,
  })
  return { rows: await translate(collection, docs), pages: totalPages, count: totalDocs }
}
export const list = (collection, filter = {}, sort, limit, page) =>
  query(
    collection,
    Object.fromEntries(
      Object.entries(filter).map(([field, v]) => [field, Array.isArray(v) ? { in: v } : { equals: v }]),
    ),
    sort,
    limit,
    page,
  )
export const first = async (collection, filter) => (await list(collection, filter, '-id', 1))[0]
export async function add(collection, values) {
  const [data] = await translate(collection, [structuredClone(values)], true)
  return one(collection, await cms.create({ collection, data, depth: 0, joins: false }))
}
export async function edit(collection, id, values) {
  const data = structuredClone(values)
  if (data.details?.files || data.images || data.files)
    data.campaign ??= (await byId(collection, id)).campaign
  await translate(collection, [data], true)
  if (collection === 'activity' && data.details?.threadId && !data.thread) {
    const original = await byId('activity', id)
    data.thread = await threadRef(original.campaign, original.lot, data.details.threadId)
  }
  return one(collection, await cms.update({ collection, id, data, depth: 0, joins: false }))
}
export const platform = () => cms.findGlobal({ slug: 'platform', depth: 0 })
export async function enabled(feature) {
  return (await platform()).features?.[feature] !== false
}
export const remove = (collection, id) => cms.delete({ collection, id })
export const now = () => new Date().toISOString()
export const token = () => randomBytes(32).toString('hex')
export const hash = (input) => createHash('sha256').update(input).digest('hex')
const vaultKey = Buffer.from(process.env.VAULT_KEY, 'hex')
export function seal(data) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', vaultKey, iv)
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(data), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64')
}
export function open(value) {
  const raw = Buffer.from(value, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', vaultKey, raw.subarray(0, 12))
  cipher.setAuthTag(raw.subarray(-16))
  return JSON.parse(Buffer.concat([cipher.update(raw.subarray(12, -16)), cipher.final()]))
}
export function check(condition, message = 'Доступ закрыт', status = 403) {
  if (!condition) throw Object.assign(new Error(message), { status, publicMessage: message })
}
const locks = new Pool({ ...pool, max: 8 })
export async function exclusive(key, fn) {
  const client = await locks.connect()
  try {
    await client.query('select pg_advisory_lock(hashtextextended($1,0))', [key])
    return await fn()
  } finally {
    await client.query('select pg_advisory_unlock_all()').catch(() => {})
    client.release()
  }
}
export async function init() {
  await sql.query(`CREATE TABLE IF NOT EXISTS native_seen(
    box integer REFERENCES vault(id) ON DELETE CASCADE, uid text, PRIMARY KEY(box,uid));
    CREATE TABLE IF NOT EXISTS native_refs(
    box integer REFERENCES vault(id) ON DELETE CASCADE,mid text,thread text NOT NULL,
    rfc text,peer text NOT NULL,sent boolean NOT NULL,PRIMARY KEY(box,mid));
    CREATE TABLE IF NOT EXISTS sales_visits(person integer PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,seen timestamptz NOT NULL,opened timestamptz NOT NULL,since_at timestamptz);
    ALTER TABLE sales_visits ADD COLUMN IF NOT EXISTS recap_opened timestamptz;
    CREATE TABLE IF NOT EXISTS login_codes(email text primary key, digest text, until_at timestamptz, tries int default 0);
    CREATE TABLE IF NOT EXISTS web_sessions(id text primary key, person int, until_at timestamptz);
    CREATE TABLE IF NOT EXISTS limits(key text primary key, count int, until_at timestamptz);
    DELETE FROM login_codes WHERE until_at<now();
    DELETE FROM web_sessions WHERE until_at<now();
    DELETE FROM limits WHERE until_at<now();`)
  const builtin = await first('agents', { builtin: true })
  if (stack.memory) await installMemory(sql)
  if (!builtin) await add('agents', { ...stack.builtin, builtin: true })
  else if (Object.entries(stack.builtin).some(([key, value]) => builtin[key] !== value))
    await edit('agents', builtin.id, stack.builtin)
  if (!(await first('people', { email: owner })))
    await add('people', { email: owner, name: owner.split('@')[0], role: 'admin', status: 'active' })
}
export const isMember = (f, user) => !!f && (f.founder === user.id || f.members.includes(user.email))
export async function access(user, id, manage = false) {
  const c = await byId('campaigns', id)
  check(c, 'Кампания не найдена', 404)
  if (c.family) {
    const family = await byId('families', c.family)
    check(isMember(family, user) && (!manage || family.founder === user.id || c.creator === user.id))
  } else check(c.creator === user.id)
  return c
}
export async function bound(type, id, c) {
  const doc = await byId(type, id)
  check(doc && doc.campaign === c.id, 'Запись не найдена', 404)
  return doc
}
export const channels = ['email', 'form', 'listing']
export const settings = {
  email: true,
  form: true,
  listing: false,
  goal: 30,
  market: 'Франция',
  language: 'По языку получателя',
  sources: [],
  auto: false,
}
async function identify(slug, data) {
  const match = () => first(slug, { identity: data.identity })
  const existing = await match()
  if (existing) return existing.id
  try {
    return (await add(slug, data)).id
  } catch (e) {
    const other = await match()
    if (!other) throw e
    return other.id
  }
}
const threadRef = (campaign, lot, externalId) =>
  identify('threads', {
    identity: hash(JSON.stringify([campaign, lot, externalId])),
    campaign,
    lot,
    externalId,
  })
export async function event(
  c,
  lot,
  channel,
  status,
  title,
  target = '',
  details = {},
  identity = token(),
  occurred = now(),
) {
  let contact = null,
    thread = null
  if (channel !== 'system' && target) {
    const kind = channel === 'email' ? 'mail' : 'site'
    let address = target.trim().toLowerCase()
    if (kind === 'site')
      try {
        address = new URL(target).origin
      } catch {}
    if (address)
      contact = await identify('contacts', {
        campaign: c.id,
        kind,
        address,
        identity: hash(JSON.stringify([c.id, kind, address])),
      })
  }
  if (details.threadId && lot) thread = await threadRef(c.id, lot.id, details.threadId)
  return add('activity', {
    campaign: c.id,
    lot: lot?.id || null,
    contact,
    thread,
    channel,
    status,
    title,
    target,
    details,
    identity,
    occurred,
  })
}
