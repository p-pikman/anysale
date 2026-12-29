import { credentials } from './mail-native.mjs'
import { preview, systemMail } from './settings.mjs'
import { mkdir } from 'node:fs/promises'
import { deleteItem, deleteShelf, restoreStatus, deletionPreview, deleteCampaign } from './catalog.mjs'
import { installConversations } from './conversations.mjs'
import { installPlanning, nextSteps } from './planner.mjs'
import { installMonitor, taskCounts } from './monitor.mjs'
import { watchInbox } from './pulse.mjs'
import { installAnalytics, saveReceipt } from './analytics.mjs'
import { installArchive, archiveAccount } from './archive.mjs'
import { registry, configure } from './providers.mjs'
import express from 'express'
import multer from 'multer'
import { z } from 'zod'
import path from 'node:path'
import { writeFile, unlink } from 'node:fs/promises'
import {
  cms,
  pageOf,
  query,
  platform,
  enabled,
  add,
  list,
  first,
  byId,
  edit,
  remove,
  check,
  sql,
  now,
  owner,
  token,
  access,
  bound,
  isMember,
  exclusive,
  seal,
  settings,
  init,
  event,
} from './cms.mjs'
import { emailOf, installAuth, limit } from './auth.mjs'
import { bootstrapMail, verify, mailbox, sync } from './mail.mjs'
import { chat, saveLot, makeDraft, proposeEdit, applyEdit } from './agent.mjs'
import { initWorker, bootWorker, runResearch, submit, reconcile } from './runtime.mjs'
import { publicUrl, inspectPage, listingLink } from './browser.mjs'

export const app = express()
app.disable('x-powered-by')
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  })
  next()
})
app.set('trust proxy', 'loopback')
const api = express.Router()
const root = path.resolve(process.env.MEDIA)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15000000, files: 1 } })
app.use('/api', api)
api.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  if (req.method !== 'GET') check(req.get('Origin') === process.env.ORIGIN, 'Проверьте адрес приложения')
  next()
})
api.use(express.json({ limit: '400kb' }))
installAuth(api)
installArchive(api)
const title = z.string().trim().min(1).max(130)
const safeVault = ({ cipher, ...publicData }) => ({
  ...publicData,
  transport:
    publicData.label === 'system' ? systemMail.protocol?.toUpperCase() || 'Gmail' : publicData.label,
})
const scope = async (user) => {
  const families = (
    await query('families', {
      or: [{ founder: { equals: user.id } }, { members: { in: [user.email] } }],
    })
  ).filter((f) => isMember(f, user))
  const allowed = [{ and: [{ creator: { equals: user.id } }, { family: { exists: false } }] }]
  if (families.length) allowed.push({ family: { in: families.map((f) => f.id) } })
  const campaigns = await query('campaigns', { or: allowed })
  return { campaigns, families }
}
installAnalytics(api, scope)
installMonitor(api, scope)
installPlanning(api)
installConversations(api)
const card = async (user) => {
  const { campaigns, families } = await scope(user)
  const ids = campaigns.map((x) => x.id)
  const lots = ids.length ? await list('lots', { campaign: ids }, 'id') : []
  const shelves = ids.length ? await list('shelves', { campaign: ids }, 'id') : []
  const accounts = (await list('vault', { person: user.id, kind: 'mail' })).map(safeVault)
  const stats = ids.length
    ? (
        await sql.query(
          'select campaign_id as campaign,lot_id as lot,status,channel,count(*)::int as n from activity where campaign_id=any($1) group by campaign_id,lot_id,status,channel',
          [ids],
        )
      ).rows
    : []
  const features = preview
    ? { assistant: false, worker: false, email: false, form: false, listing: false, planner: false }
    : (await platform()).features
  const plans =
    features.assistant && features.worker && features.planner !== false ? await nextSteps(ids) : []
  return {
    user,
    preview,
    families,
    campaigns,
    lots,
    shelves,
    accounts,
    stats,
    plans,
    tasks: await taskCounts(ids),
    features,
  }
}
api.get('/me', async (req, res) => res.json(await card(req.user)))
api.get('/feed', async (req, res) => {
  const { campaigns, families } = await scope(req.user)
  const { campaign, important, group, page, q } = z
    .object({
      campaign: z.coerce.number().int().positive().optional(),
      important: z.enum(['1', '0']).optional(),
      group: z.enum(['sales', 'mail', 'catalog', 'system', 'planner', '']).optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
      q: z.string().trim().max(200).default(''),
    })
    .parse(req.query)
  const or = [{ person: { equals: req.user.id } }]
  if (campaigns.length) or.push({ campaign: { in: campaigns.map((x) => x.id) } })
  if (families.length) or.push({ family: { in: families.map((x) => x.id) } })
  const and = [{ or }]
  if (campaign) and.push({ campaign: { equals: campaign } })
  if (important === '1') and.push({ highlight: { equals: true } })
  if (group)
    and.push({
      kind: {
        in: {
          planner: ['planner'],
          sales: ['email', 'form', 'listing'],
          mail: ['mail', 'email'],
          catalog: ['lots', 'shelves', 'campaigns', 'mediafiles'],
          system: ['families', 'vault', 'system', 'dialog'],
        }[group],
      },
    })
  if (q) and.push({ or: [{ title: { contains: q } }, { caption: { contains: q } }] })
  res.json(await pageOf('stream', { and }, page, 30))
})
api.get('/events/:id/mail', async (req, res) => {
  const a = await byId('activity', req.params.id)
  check(a, 'Событие недоступно', 404)
  await access(req.user, a.campaign)
  const personal = await first('mailstore', { person: req.user.id, activity: a.id })
  res.json({ mail: personal?.id || null })
})
api.get('/events/:id', async (req, res) => {
  const a = await byId('activity', req.params.id)
  check(a, 'Событие недоступно', 404)
  await access(req.user, a.campaign)
  res.json(a)
})
api.get('/admin', async (req, res) => {
  check(req.user.role === 'admin')
  const users = await list('people')
  const families = await list('families')
  const campaigns = (await list('campaigns')).map(
    ({ id, creator, title, status, family, createdAt }) => ({
      id,
      creator,
      title,
      status,
      family,
      createdAt,
    }),
  )
  const queues = (
    await sql.query(
      'select status,channel,count(*)::int as n from activity group by status,channel order by channel',
    )
  ).rows
  const counts = (
    await sql.query(
      'select (select count(*) from lots) lots,(select count(*) from mediafiles) files,(select count(*) from web_sessions where until_at>now()) sessions',
    )
  ).rows[0]
  res.json({ users, families, campaigns, queues, counts, ...(await registry()) })
})
api.post('/admin/registry', async (req, res) => res.json(await configure(req.user, req.body)))
api.post('/admin/:id', async (req, res) => {
  check(req.user.role === 'admin')
  const person = await byId('people', req.params.id)
  check(person && person.email !== owner)
  const status = z.enum(['active', 'disabled']).parse(req.body.status)
  await edit('people', person.id, { status })
  if (status === 'disabled') {
    await sql.query('delete from web_sessions where person=$1', [person.id])
    for (const c of await list('campaigns', { creator: person.id }))
      await exclusive('campaign:' + c.id, () => edit('campaigns', c.id, { status: 'paused' }))
  }
  res.json({ ok: true })
})
api.post('/profile', async (req, res) =>
  res.json(await edit('people', req.user.id, { name: title.parse(req.body.name) })),
)
api.post('/families', async (req, res) => {
  const members = z
    .array(z.string())
    .max(50)
    .parse(req.body.members || [])
    .map(emailOf)
    .filter((x) => x !== req.user.email)
  res.json(
    await add('families', {
      title: title.parse(req.body.title),
      founder: req.user.id,
      members: [...new Set(members)],
    }),
  )
})
api.post('/families/:id', async (req, res) => {
  const f = await byId('families', req.params.id)
  check(f?.founder === req.user.id)
  const members = z
    .array(z.string())
    .max(50)
    .parse(req.body.members)
    .map(emailOf)
    .filter((x) => x !== req.user.email)
  for (const c of await list('campaigns', { family: f.id })) {
    if (c.creator !== f.founder && !members.includes((await byId('people', c.creator)).email)) {
      await exclusive('campaign:' + c.id, () =>
        edit('campaigns', c.id, { status: 'paused', mailbox: null }),
      )
    }
  }
  res.json(
    await edit('families', f.id, { title: title.parse(req.body.title), members: [...new Set(members)] }),
  )
})
api.post('/campaigns', async (req, res) => {
  const family = req.body.family ? Number(req.body.family) : null
  if (family) check(isMember(await byId('families', family), req.user))
  const box = await first('vault', { person: req.user.id, kind: 'mail' })
  const c = await add('campaigns', {
    title: title.parse(req.body.title),
    creator: req.user.id,
    family,
    status: 'paused',
    settings: { ...settings, market: title.parse(req.body.market || settings.market) },
    mailbox: box?.id,
  })
  try {
    await add('shelves', {
      campaign: c.id,
      title: title.parse(req.body.shelf || 'Моя коллекция'),
      status: 'running',
    })
  } catch (e) {
    await remove('campaigns', c.id)
    throw e
  }
  res.json(c)
})
const pending = {
  or: [
    { status: { equals: 'review' } },
    {
      and: [
        { status: { equals: 'inbox' } },
        { 'details.handledAt': { exists: false } },
        { or: [{ 'details.legacy': { exists: false } }, { 'details.legacy': { equals: false } }] },
        {
          or: [
            { 'details.kind': { exists: false } },
            { 'details.kind': { not_in: ['declined', 'receipt'] } },
          ],
        },
      ],
    },
  ],
}
api.get('/campaigns/:id/events', async (req, res) => {
  const c = await access(req.user, req.params.id)
  const { q, lot, channel, filter, page } = z
    .object({
      q: z.string().trim().max(250).default(''),
      lot: z.coerce.number().int().positive().optional(),
      channel: z.enum(['email', 'form', 'listing', 'system', '']).optional(),
      filter: z.string().max(30).default('all'),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    })
    .parse(req.query)
  const and = [{ campaign: { equals: c.id } }]
  if (lot) and.push({ lot: { equals: lot } })
  if (channel) and.push({ channel: { equals: channel } })
  if (filter === 'attention') and.push(pending, { 'lot.status': { not_equals: 'archived' } })
  else if (filter === 'done') and.push({ status: { in: ['sent', 'submitted', 'live'] } })
  else if (filter === 'dispatch') and.push({ status: { in: ['queued', 'sending'] } })
  else if (filter === 'open') and.push({ status: { in: ['review', 'blocked', 'unknown', 'queued'] } })
  else if (filter !== 'all') and.push({ status: { equals: filter } })
  if (q) {
    const or = ['target', 'title', 'details.body'].map((k) => ({ [k]: { contains: q } }))
    const matches = await query('lots', {
      and: [
        { campaign: { equals: c.id } },
        { or: [{ title: { contains: q } }, { 'details.code': { contains: q } }] },
      ],
    })
    const ids = matches.map((l) => l.id)
    if (/^L\d+$/i.test(q)) ids.push(Number(q.slice(1)))
    if (ids.length) or.push({ lot: { in: ids } })
    and.push({ or })
  }
  res.json(await pageOf('activity', { and }, page))
})
api.get('/campaigns/:id/removal', async (req, res) => {
  const c = await access(req.user, req.params.id, true)
  res.json(await deletionPreview(c, req.user))
})
api.get('/campaigns/:id/versions/:lot', async (req, res) => {
  const c = await access(req.user, req.params.id)
  const lot = await bound('lots', req.params.lot, c)
  const { docs } = await cms.findVersions({
    collection: 'lots',
    depth: 0,
    limit: 20,
    sort: '-id',
    where: { and: [{ parent: { equals: lot.id } }, { 'version.campaign': { equals: c.id } }] },
  })
  res.json(
    docs.map(({ version: v, updatedAt }) => ({
      updatedAt,
      title: v.title,
      status: v.status,
      price: v.details?.price,
      currency: v.details?.currency,
      strategy: v.strategy,
      category: v.category,
    })),
  )
})
api.get('/campaigns/:id', async (req, res) => {
  const c = await access(req.user, req.params.id)
  const activity = await list('activity', { campaign: c.id }, '-occurred', 5)
  const attention = (
    await cms.count({
      collection: 'activity',
      where: {
        and: [{ campaign: { equals: c.id } }, pending, { 'lot.status': { not_equals: 'archived' } }],
      },
    })
  ).totalDocs
  const dialog = (await list('dialog', { campaign: c.id, person: req.user.id }, '-id', 100)).reverse()
  const accounts = (await list('vault', { campaign: c.id, kind: 'platform' })).map(safeVault)
  const files = await list('mediafiles', { campaign: c.id })
  const listings = await sql.query(
    "SELECT id,lot_id AS lot,title,target,status,details_url AS url FROM activity WHERE campaign_id=$1 AND channel='listing' AND status IN ('live','unknown') ORDER BY occurred DESC,id DESC",
    [c.id],
  )
  res.json({ activity, attention, dialog, accounts, files, listings: listings.rows })
})
api.get('/files/:token', async (req, res) => {
  const file = await first('mediafiles', { token: req.params.token })
  check(file, 'Файл не найден', 404)
  await access(req.user, file.campaign)
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Content-Security-Policy', "default-src 'none'; sandbox")
  res.set(
    'Content-Disposition',
    (file.mime.startsWith('image/') ? 'inline' : 'attachment') +
      "; filename*=UTF-8''" +
      encodeURIComponent(file.name),
  )
  res.type(file.mime).sendFile(file.token, { root })
})
api.post(
  '/files/:id',
  async (req, res, next) => {
    req.campaign = await access(req.user, req.params.id)
    await limit('files:' + req.user.id, 120, 3600)
    next()
  },
  upload.single('file'),
  async (req, res) => {
    const f = req.file
    check(
      f?.size &&
        /^(image\/(jpeg|png|webp|gif)|application\/(pdf|msword|vnd.openxmlformats-officedocument.wordprocessingml.document|vnd.openxmlformats-officedocument.spreadsheetml.sheet)|text\/(plain|csv))$/.test(
          f.mimetype,
        ),
      'Поддерживаются JPG, PNG, GIF, WebP, PDF, Word, Excel, CSV и TXT до 15 МБ',
      400,
    )
    const id = token()
    await writeFile(path.join(root, id), f.buffer, { mode: 0o600 })
    try {
      const name = Buffer.from(f.originalname, 'latin1')
        .toString('utf8')
        .replace(/[\x00-\x1f/\\]/g, '')
        .slice(0, 160)
      res.json(
        await add('mediafiles', {
          campaign: req.campaign.id,
          token: id,
          name,
          mime: f.mimetype,
          bytes: f.size,
        }),
      )
    } catch (e) {
      await unlink(path.join(root, id))
      throw e
    }
  },
)
api.post('/mail', async (req, res) => {
  const email = emailOf(req.body.address)
  check(!preview && (await enabled('email')), 'Подключения почты отключены', 409)
  await limit('connect-mail:' + req.user.id, 10, 600)
  const config =
    systemMail.key && !req.body.protocol
      ? {
          key: z
            .string()
            .regex(/^ck_[A-Za-z0-9_-]+$/)
            .parse(req.body.key),
        }
      : credentials.parse({
          ...req.body,
          user: req.body.user || undefined,
          smtpUser: req.body.smtpUser || undefined,
          smtpPassword: req.body.smtpPassword || undefined,
        })
  check(email === req.user.email || email !== owner, 'Этот ящик закреплён за администратором')
  check(req.body.archive === true, 'Подтвердите хранение почты в личном архиве', 400)
  const existing = await first('vault', { person: req.user.id, kind: 'mail', address: email })
  check(existing?.label !== 'system')
  await verify({ address: email, ...config })
  const data = {
    person: req.user.id,
    kind: 'mail',
    label: config.key ? 'Composio Gmail' : config.protocol.toUpperCase() + ' · SMTP',
    address: email,
    cipher: seal(config),
  }
  const doc = existing ? await edit('vault', existing.id, data) : await add('vault', data)
  res.json(safeVault(doc))
})
api.post('/mail/:id/remove', async (req, res) => {
  const doc = await byId('vault', req.params.id)
  check(
    doc?.person === req.user.id && doc.kind === 'mail' && doc.label !== 'system',
    'Системную почту отключить нельзя',
    409,
  )
  check(
    !(await first('campaigns', { mailbox: doc.id })),
    'Сначала отвяжите почту в настройках кампаний',
    409,
  )
  await remove('vault', doc.id)
  res.json({ ok: true })
})
const config = z.object({
  market: title,
  language: title,
  goal: z.number().int().min(1).max(500),
  name: z.string().max(100).default(''),
  contact: z.string().max(150).default(''),
  city: z.string().max(100).default(''),
  phone: z.string().max(50).default(''),
  email: z.boolean(),
  form: z.boolean(),
  listing: z.boolean(),
  auto: z.boolean(),
  sources: z
    .array(
      z.object({
        name: title,
        recipient: z.string().max(250).default(''),
        url: z.string().max(1500).default(''),
      }),
    )
    .max(500),
})
api.post('/campaigns/:id/lots/:lot/preview', async (req, res) => {
  const c = await access(req.user, req.params.id)
  const l = await bound('lots', req.params.lot, c)
  await limit('ai:' + req.user.id, 75, 3600)
  check(l.status !== 'archived', 'Сначала верните вещь из архива.', 409)
  const proposal = await proposeEdit(c, req.user, l, req.body.instruction)
  await access(req.user, c.id)
  res.json(proposal)
})
async function command(c, user, b) {
  switch (b.op) {
    case 'config': {
      check(user.id === c.creator)
      const mailbox = b.mailbox ? Number(b.mailbox) : null
      if (mailbox) {
        const box = await byId('vault', mailbox)
        check(box?.person === user.id && box.kind === 'mail')
      }
      const settings = config.parse(b.settings)
      for (const s of settings.sources) {
        if (s.url) publicUrl(s.url)
        if (s.recipient) s.recipient = emailOf(s.recipient)
        check(s.url || s.recipient, 'Укажите сайт или почту', 400)
      }
      if (settings.contact) settings.contact = emailOf(settings.contact)
      check(settings.email || settings.form || settings.listing, 'Выберите канал продаж', 400)
      const updated = await edit('campaigns', c.id, { title: title.parse(b.title), mailbox, settings })
      for (const a of await list('activity', { campaign: c.id, status: 'queued' }))
        await edit('activity', a.id, { status: 'review' })
      return updated
    }
    case 'deleteCampaign':
      return deleteCampaign(c, user, b)
    case 'deleteItem':
      return deleteItem(c, user, b)
    case 'deleteShelf':
      return deleteShelf(c, user, b)
    case 'shelf':
      return add('shelves', { campaign: c.id, title: title.parse(b.title), status: 'running' })
    case 'applyEdit':
      return applyEdit(c, await bound('lots', b.id, c), b)
    case 'lot':
      return saveLot(c, b.data, b.id ? await bound('lots', b.id, c) : null)
    case 'state': {
      const type = z.enum(['campaigns', 'shelves', 'lots']).parse(b.type)
      const doc = type === 'campaigns' ? c : await bound(type, b.id, c)
      let status = z
        .enum(
          type === 'lots'
            ? ['running', 'paused', 'sold', 'archived', 'restore']
            : ['running', 'paused', 'archived'],
        )
        .parse(b.status)
      const restoring = status === 'restore'
      if (type === 'lots') {
        check(
          (doc.status === 'archived') === restoring,
          'Сначала верните вещь из архива или обновите страницу.',
          409,
        )
        if (restoring) status = await restoreStatus(doc)
      }
      if (status === 'running' && type === 'campaigns') {
        check(await enabled('worker'), 'Фоновая обработка отключена администратором', 409)
        check((await byId('people', c.creator))?.status === 'active', 'Владелец отключён', 409)
        check(await first('lots', { campaign: c.id }), 'Добавьте вещи в кампанию', 400)
        check(!c.settings.email || c.mailbox, 'Подключите почту или выключите канал писем', 400)
      }
      if (type === 'lots' && status === 'sold' && !restoring) {
        await saveReceipt(
          c,
          doc,
          user,
          b.receipt || { soldOn: now().slice(0, 10), currency: doc.details.currency || 'EUR' },
        )
      }
      const updated = await edit(type, doc.id, {
        status,
        ...(type === 'lots' ? { nextRun: status === 'running' ? now() : null } : {}),
      })
      if (status !== 'running') {
        for (const a of await list('activity', { campaign: c.id, status: 'queued' })) {
          if (
            type === 'campaigns' ||
            (type === 'lots' && a.lot === doc.id) ||
            (type === 'shelves' && (await byId('lots', a.lot)).shelf === doc.id)
          )
            await edit('activity', a.id, { status: 'review' })
        }
      }
      await event(
        c,
        type === 'lots' ? doc : null,
        'system',
        'change',
        doc.title +
          ' · ' +
          (restoring
            ? 'Возвращено из архива'
            : { running: 'Запуск', paused: 'Пауза', archived: 'В архиве', sold: 'Продано' }[status]),
        user.name,
      )
      return updated
    }
    case 'platform': {
      check(
        c.creator === user.id && b.checked === true && b.automation === true,
        'Подтвердите проверку правил и разрешение на вход',
        400,
      )
      const loginUrl = publicUrl(b.url)
      const data = {
        person: user.id,
        campaign: c.id,
        kind: 'platform',
        label: loginUrl.hostname,
        address: loginUrl.origin,
        cipher: seal({
          loginUrl: loginUrl.href,
          login: title.parse(b.login),
          password: z.string().min(1).max(500).parse(b.password),
        }),
        consent: { checked: true, automation: true, at: now(), person: user.id },
      }
      const old = await first('vault', { campaign: c.id, kind: 'platform', address: data.address })
      return safeVault(old ? await edit('vault', old.id, data) : await add('vault', data))
    }
    case 'revoke': {
      const doc = await bound('vault', b.id, c)
      check(doc.kind === 'platform' && doc.person === user.id)
      await remove('vault', doc.id)
      return { ok: true }
    }
    case 'chat':
      await limit('ai:' + user.id, 75, 3600)
      return chat(c, user, b)
    case 'sync': {
      check(await enabled('email'), 'Почта отключена администратором', 409)
      await limit('sync:' + user.id, 10, 600)
      const box = await mailbox(c)
      await watchInbox(c.mailbox, async () =>
        sync(box, await list('campaigns', { mailbox: c.mailbox, creator: c.creator })),
      )
      const account = await byId('vault', c.mailbox)
      if (!box.protocol && account?.person === c.creator)
        archiveAccount(account).catch(() => console.warn('Archive sync deferred', account.id))
      return { ok: true }
    }
    case 'research': {
      await limit('research:' + user.id, 20, 3600)
      return runResearch(await bound('lots', b.id, c), true)
    }
    case 'inspect': {
      await limit('inspect:' + user.id, 15, 3600)
      return inspectPage(b.url)
    }
    case 'draft': {
      const l = await bound('lots', b.lot, c)
      const previous = b.id ? await bound('activity', b.id, c) : null
      if (previous)
        check(previous.lot === l.id && ['review', 'blocked', 'outdated'].includes(previous.status))
      const a = await makeDraft(c, l, b)
      if (previous) await edit('activity', previous.id, { status: 'outdated' })
      return a
    }
    case 'decision': {
      const a = await bound('activity', b.id, c)
      const l = await bound('lots', a.lot, c)
      check(a.channel !== 'system')
      if (b.action === 'send') {
        check(b.version === a.updatedAt, 'Проект изменился. Откройте актуальную версию.', 409)
        await submit(c, l, a, user.id)
      } else if (b.action === 'check') {
        check(await reconcile(a, c), 'В отправленных пока нет подтверждения', 409)
      } else if (b.action === 'reconcileWeb' || b.action === 'listingUrl') {
        check(
          a.channel === 'listing' &&
            a.updatedAt === b.version &&
            (a.status === 'unknown' || (b.action === 'listingUrl' && a.status === 'live')),
          'Результат уже изменился. Откройте запись ещё раз.',
          409,
        )
        const raw = z.string().trim().max(2048).nullish().parse(b.url)
        const url = raw
          ? listingLink(raw, /^https:/.test(a.target) ? a.target : a.details.url)
          : a.details.url
        if (b.action === 'listingUrl') {
          check(raw, 'Добавьте ссылку на объявление', 400)
          await edit('activity', a.id, { details: { ...a.details, url } })
        } else {
          const note = z.string().trim().max(2000).nullish().parse(b.note)
          const success = z.boolean().parse(b.success)
          await edit('activity', a.id, {
            status: success ? 'live' : 'cancelled',
            details: {
              ...a.details,
              url: success ? url : null,
              handledBy: user.id,
              handledAt: now(),
              ...(note && note !== a.details.note ? { note, notedBy: user.name } : {}),
              error: null,
            },
          })
        }
      } else if (b.action === 'cancel') {
        check(['review', 'queued', 'blocked'].includes(a.status))
        await edit('activity', a.id, { status: 'cancelled' })
      } else if (b.action === 'resolve') {
        check(a.status === 'inbox')
        await edit('activity', a.id, { details: { ...a.details, handledBy: user.id, handledAt: now() } })
      } else if (b.action === 'note') {
        await edit('activity', a.id, {
          details: { ...a.details, note: z.string().max(2000).parse(b.note), notedBy: user.name },
        })
      } else check(false, 'Неизвестное действие', 400)
      return { ok: true }
    }
    default:
      check(false, 'Неизвестная операция', 400)
  }
}
api.post('/campaigns/:id', async (req, res) => {
  const id = Number(req.params.id)
  const result = await exclusive('campaign:' + id, async () =>
    command(await access(req.user, id), req.user, req.body),
  )
  res.json(result)
})
app.use('/api', (req, res) => res.status(404).json({ error: 'Не найдено' }))
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const inputError = err instanceof z.ZodError || err instanceof multer.MulterError
  if (!err.publicMessage && !inputError)
    console.warn('Operation failed', req.method, err.name, err.code || '')
  res.status(inputError ? 400 : err.status || 500).json({
    error:
      err.publicMessage ||
      (inputError ? 'Проверьте поля и размер файлов' : 'Операция недоступна. Попробуйте ещё раз.'),
  })
})
import { pathToFileURL } from 'node:url'
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await init()
  await mkdir(root, { recursive: true, mode: 0o700 })
  if (preview) {
    await initWorker()
    console.log('Local preview. Sign-in codes appear here. Integrations are disabled.')
  } else {
    await bootstrapMail()
    await bootWorker()
  }
  app.use(express.static('dist', { index: false }))
  app.get(/.*/, (_, res) => res.sendFile(path.resolve('dist/index.html')))
  app.listen(5221, '127.0.0.1', () => console.log('anysale • Payload ready'))
}
