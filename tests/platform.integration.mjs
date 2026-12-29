import assert from 'node:assert/strict'
import https from 'node:https'
import { EventEmitter, once } from 'node:events'
import { Readable } from 'node:stream'
import { randomUUID, randomBytes } from 'node:crypto'
import express from 'express'
import { chromium } from 'playwright'
import { simpleParser } from 'mailparser'
import { mkdtemp, access as fileAccess } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
assert.equal(process.env.SALE_DB, 'anysale_test')
assert.equal(process.env.NODE_ENV, 'test')
assert.equal(process.env.PGHOST, '127.0.0.1')
const prefix = randomUUID().slice(0, 8)
Object.assign(process.env, {
  OWNER_EMAIL: 'owner@example.org',
  ALLOWED_EMAILS: prefix + '@example.org,' + prefix + 'g@example.org',
  MAIL_PROVIDER: 'composio',
  AGENT_PROVIDER: 'openai',
  MEMORY_PROVIDER: 'off',
  COMPOSIO_CONSUMER_KEY: 'test-only',
  OPENAI_API_KEY: 'test-only',
  SALE_MODEL: 'test-model',
  LOCAL_PREVIEW: 'no',
  ARCHIVE_OWNER_MAIL: 'no',
  MEDIA: await mkdtemp(path.join(os.tmpdir(), 'anysale-test-')),
  ORIGIN: 'http://localhost:5223',
  PAYLOAD_SECRET: randomBytes(32).toString('hex'),
  VAULT_KEY: randomBytes(32).toString('hex'),
})
const { install } = await import('../server/install.mjs')
await install()
await assert.rejects(install(), /requires an empty public schema/)
const { app } = await import('../server/index.mjs')
const { init, cms, check, first, sql, byId, add, edit, list, owner, event } =
  await import('../server/cms.mjs')
const { submitWeb } = await import('../server/browser.mjs')
const { initWorker, execute } = await import('../server/runtime.mjs')
const { parseDify } = await import('../server/providers.mjs')
const { sync, mailbox } = await import('../server/mail.mjs')
const originalFetch = global.fetch
const codes = new Map()
let count = 0,
  incoming = false
global.fetch = async (url, params) => {
  if (new URL(url).origin === process.env.ORIGIN) return originalFetch(url, params)
  assert.equal(String(url), 'https://connect.composio.dev/mcp')
  const args = JSON.parse(params.body).params.arguments
  const p = new URL(args.endpoint).pathname
  let data
  if (p.endsWith('/profile')) data = { emailAddress: decodeURIComponent(p.split('/').at(-2)) }
  else if (p.endsWith('/messages/send')) {
    const msg = await simpleParser(Buffer.from(args.body.raw, 'base64url'))
    const address = msg.to.value[0].address
    if (msg.subject.includes('Код для входа')) codes.set(address, msg.text.match(/\d{6}/)[0])
    else {
      assert.equal(address, 'shop@example.org')
      count++
    }
    data = { id: 'a1234567', threadId: 'b1234567' }
  } else if (p.endsWith('/messages'))
    data = incoming ? { messages: [{ id: 'a2345678', threadId: 'b1234567' }] } : {}
  else if (p.endsWith('a2345678'))
    data = args.parameters.some((p) => p.value === 'full')
      ? {
          id: 'a2345678',
          threadId: 'b1234567',
          internalDate: Date.now(),
          payload: {
            mimeType: 'text/plain',
            body: { data: Buffer.from('Interested').toString('base64url') },
          },
        }
      : args.parameters.some((p) => p.value === 'raw')
        ? {
            raw: Buffer.from('From: shop@example.org\r\nSubject: Re: Watch\r\n\r\nInterested').toString(
              'base64url',
            ),
          }
        : {
            payload: {
              headers: [
                { name: 'From', value: 'shop@example.org' },
                { name: 'Subject', value: 'Re: Watch' },
              ],
            },
            internalDate: Date.now(),
          }
  else throw Error('Unexpected request')
  return Response.json({
    result: { structuredContent: { successful: true, data: { status: 200, data } } },
  })
}
await init()
await initWorker()
app.use(express.static('dist'))
app.get(/.*/, (_, res) => res.sendFile(path.resolve('dist/index.html')))
const srv = app.listen(5223, '127.0.0.1')
await once(srv, 'listening')
const origin = process.env.ORIGIN
async function api(cookie, route, body, status = 200) {
  const upload = body instanceof FormData
  const res = await fetch(origin + '/api/' + route, {
    headers: { origin, cookie, ...(upload ? {} : { 'content-type': 'application/json' }) },
    method: body ? 'POST' : 'GET',
    body: upload ? body : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  assert.equal(res.status, status, route + ' ' + res.status + ' ' + JSON.stringify(data.error))
  if (route === 'auth/login' && res.ok) return res.headers.get('set-cookie').split(';')[0]
  return data
}
async function login(email) {
  await sql.query('delete from limits')
  await api('', 'auth/code', { email })
  const code = codes.get(email)
  assert.ok(code)
  const cookie = await api('', 'auth/login', { email, code })
  await api('', 'auth/login', { email, code }, 400)
  return (route, ...a) => api(cookie, route, ...a)
}
async function run() {
  await api('', 'me', undefined, 401)
  await api('', 'auth/code', { email: 'uninvited@example.org' }, 403)
  const creator = await login(prefix + '@example.org'),
    guest = await login(prefix + 'g@example.org'),
    admin = await login(owner)
  const { bootstrapMail } = await import('../server/mail.mjs')
  await bootstrapMail()
  await admin('archive/sync', {}, 409)
  console.log('PASS auth, OTP replay and disabled owner archive')
  await creator('admin', undefined, 403)
  const registry = await admin('admin')
  assert.ok(registry.agents.length && registry.features.worker)
  const policy = { op: 'policy', features: registry.features, routing: registry.routing }
  await admin('admin/registry', policy)
  await guest('admin/registry', policy, 403)
  // Route the same synthetic request through different contracts without any network effects.
  const realRequest = https.request
  const { invoke } = await import('../server/providers.mjs')
  try {
    for (const adapter of ['webhook', 'dify', 'compatible']) {
      const title = prefix + '-' + adapter
      const key = 'test-only-' + prefix
      https.request = (_, opts, cb) => {
        assert.equal(opts.headers.Authorization, 'Bearer ' + key)
        const req = new EventEmitter()
        req.end = (body) => {
          const input = JSON.parse(body)
          assert.ok(input.query || input.messages || input.prompt)
          const data = { ok: true, answer: adapter }
          const reply =
            adapter === 'webhook'
              ? JSON.stringify({ result: data })
              : adapter === 'dify'
                ? 'data: ' +
                  JSON.stringify({ event: 'agent_message', answer: JSON.stringify(data) }) +
                  '\ndata: {"event":"message_end"}'
                : JSON.stringify({ choices: [{ message: { content: JSON.stringify(data) } }] })
          const res = Readable.from([reply])
          res.statusCode = 200
          cb(res)
        }
        return req
      }
      await admin('admin/registry', {
        op: 'create',
        title,
        key,
        model: 'fixture',
        endpoint: 'https://example.org/agent',
        adapter,
      })
      const agent = (await admin('admin')).agents.find((x) => x.title === title)
      assert.ok(!agent.enabled && !JSON.stringify(agent).includes(key))
      await admin('admin/registry', { op: 'enable', id: agent.id, enabled: true }, 409)
      await admin('admin/registry', { op: 'test', id: agent.id })
      await admin('admin/registry', { op: 'enable', id: agent.id, enabled: true })
      await admin('admin/registry', { ...policy, routing: { chat: agent.id } })
      assert.equal(
        (
          await invoke({
            task: 'chat',
            instructions: 'test',
            content: [{ type: 'input_text', text: 'test' }],
          })
        ).answer,
        adapter,
      )
      await admin('admin/registry', { op: 'enable', id: agent.id, enabled: false })
      await assert.rejects(invoke({ task: 'chat', content: [] }))
      await admin('admin/registry', policy)
    }
  } finally {
    https.request = realRequest
    await admin('admin/registry', policy)
  }
  console.log('PASS provider registration, test, encrypted credentials, switch and disable')
  const family = await creator('families', { title: 'Семья', members: [prefix + 'g@example.org'] })
  const c = await creator('campaigns', { title: 'Домашняя коллекция', family: family.id })
  const priv = await creator('campaigns', { title: 'Личная' })
  await guest('campaigns/' + c.id + '/removal', undefined, 403)
  await guest('campaigns/' + c.id, { op: 'deleteCampaign', confirm: true, id: c.id }, 403)
  const cm = 'campaigns/' + c.id
  const me = await guest('me')
  assert.deepEqual(
    me.campaigns.map((c) => c.id),
    [c.id],
  )
  await guest('campaigns/' + priv.id, undefined, 403)
  const shelf = me.shelves[0]
  console.log('PASS registry, private isolation, family grants')
  const upload = new FormData()
  upload.append(
    'file',
    new Blob(
      [
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFgAI/ScL6UwAAAABJRU5ErkJggg==',
          'base64',
        ),
      ],
      { type: 'image/png' },
    ),
    'тест.png',
  )
  const f = await guest('files/' + c.id, upload)
  const values = {
    title: 'Часы',
    category: 'Аксессуары',
    strategy: 'Цена',
    images: [f.token],
    shelf: shelf.id,
  }
  const lot = await creator(cm, { op: 'lot', data: values })
  assert.deepEqual(lot.images, [f.token])
  await creator('campaigns/' + priv.id, { op: 'lot', data: values }, 404)
  await assert.rejects(add('lots', { ...lot, id: undefined, campaign: priv.id, images: [] }))
  await guest(
    cm,
    {
      op: 'platform',
      url: 'https://example.org',
      login: 'foo@example.org',
      password: 'bar',
      checked: true,
      automation: true,
    },
    400,
  )
  await creator(
    cm,
    {
      op: 'platform',
      url: 'https://example.org',
      login: 'foo@example.org',
      password: 'bar',
      checked: false,
      automation: true,
    },
    400,
  )
  const acct = await creator(cm, {
    op: 'platform',
    url: 'https://example.org',
    login: 'foo@example.org',
    password: 'bar',
    checked: true,
    automation: true,
  })
  assert.ok(!('cipher' in acct))
  const sandbox = await chromium.launch()
  try {
    for (const channel of ['form', 'listing']) {
      let resultText = channel === 'listing' ? 'Listing published' : 'Successfully sent'
      const visit = async (url, fn) => {
        const page = await sandbox.newPage()
        await page.route('**/*', (route) => {
          const login = new URL(route.request().url()).pathname === '/'
          const html = login
            ? '<form onsubmit="this.remove();return false"><input type=email><input type=password><button>Log in</button></form>'
            : '<form onsubmit="event.preventDefault();this.textContent=\'' +
              resultText +
              '\'"><textarea required></textarea><input type=file required><button>Submit</button></form>'
          return route.fulfill({ contentType: 'text/html', body: html })
        })
        await page.goto(url)
        return fn(page)
      }
      const match = async () => ({
        inputs: [
          { i: 0, key: 'body' },
          { i: 1, key: 'files' },
        ],
        submit: 0,
      })
      let marked = false
      const result = await submitWeb(
        c,
        lot,
        { target: 'https://example.org/item', channel, details: { body: 'Test', files: [f.token] } },
        async () => {
          marked = true
        },
        visit,
        match,
      )
      assert.ok(marked && result.proof)
      if (channel === 'form') {
        assert.equal(result.kind, 'site_receipt')
        for (const [text, expected] of [
          ['Page suivante', 'no_receipt'],
          ['Merci pour votre demande', 'site_receipt'],
          ['Message not sent', 'rejected'],
        ]) {
          resultText = text
          let clicks = 0
          const res = await submitWeb(
            c,
            lot,
            { target: 'https://example.org/item', channel, details: { body: 'Test', files: [f.token] } },
            async () => {},
            visit,
            match,
            async () => {
              clicks++
            },
            250,
          )
          assert.equal(clicks, 1)
          assert.equal(res.rejected ? 'rejected' : res.kind, expected)
        }
      } else assert.equal(result.url, null)
    }
  } finally {
    await sandbox.close()
  }
  console.log('PASS isolated Chromium form, sign-in, listing and upload')
  await creator(cm, { op: 'revoke', id: acct.id })
  const draft = {
    op: 'draft',
    lot: lot.id,
    target: 'shop@example.org',
    channel: 'email',
    title: 'Watch',
    body: 'Test',
    files: [f.token],
  }
  await creator(cm, { ...draft, channel: 'listing', target: 'https://example.org' }, 400)
  const a = await guest(cm, draft)
  assert.deepEqual(a.details.files, [f.token])
  const send = { op: 'decision', action: 'send', id: a.id, version: a.updatedAt }
  const watch = cm + '/monitor'
  const firstVisit = await guest('visit', {})
  assert.equal(firstVisit.since, null)
  await sql.query(
    "update sales_visits set seen=now()-interval '25 hours',opened=now()-interval '26 hours' where person=$1",
    [me.user.id],
  )
  assert.equal((await guest(watch)).lots[0].stage, 'campaign')
  assert.equal((await guest('tasks?bucket=approve&lot=' + lot.id)).rows[0].id, a.id)
  assert.equal((await guest('me')).tasks.find((t) => t.bucket === 'approve').n, 1)
  await guest('campaigns/' + priv.id + '/monitor', undefined, 403)
  await guest('tasks?bucket=approve&campaign=' + priv.id, undefined, 403)
  await guest(cm, send, 409)
  const box = await creator('mail', { address: prefix + '@example.org', key: 'ck_test', archive: true })
  await creator(cm, { op: 'config', title: c.title, mailbox: box.id, settings: c.settings })
  const state = (type, id, status) => creator(cm, { op: 'state', type, id, status })
  await state('campaigns', c.id, 'running')
  assert.equal((await guest(watch)).lots[0].stage, 'review')
  await guest(cm, send)
  assert.equal((await guest(watch)).lots[0].stage, 'queued')
  await state('shelves', shelf.id, 'paused')
  assert.equal((await guest(watch)).lots[0].stage, 'shelf')
  await cms.jobs.run({ queue: 'dispatch', limit: 5 })
  assert.equal(count, 0)
  assert.equal((await byId('activity', a.id)).status, 'review')
  await state('shelves', shelf.id, 'running')
  await guest(cm, send, 409)
  await guest(cm, { ...send, version: (await byId('activity', a.id)).updatedAt })
  await cms.jobs.run({ queue: 'dispatch', limit: 5 })
  await execute('dispatch', a.id)
  const sent = await byId('activity', a.id)
  assert.equal(sent.status, 'sent', sent.details.error || 'Unexpected delivery state')
  assert.equal(count, 1)
  await assert.rejects(edit('activity', a.id, { status: 'queued' }))
  const campaign = await byId('campaigns', c.id)
  incoming = true
  await sync(await mailbox(campaign), [campaign])
  await sync(await mailbox(campaign), [campaign])
  const replies = await list('activity', { campaign: c.id, status: 'inbox' })
  assert.equal(replies.length, 1)
  assert.ok(sent.thread && sent.thread === replies[0].thread)
  assert.equal((await guest(cm + '/events?filter=inbox&q=Interested')).count, 1)
  assert.ok((await guest(cm + '/versions/' + lot.id)).length)
  assert.ok((await guest(cm)).attention)
  console.log('PASS content, consent, queue, pause, duplicate prevention, inbox matching')
  const visit = await guest('visit', {})
  assert.ok(Date.parse(visit.opened) - Date.parse(visit.since) > 86400000)
  assert.equal(visit.rows[0].sent, 1)
  assert.equal(visit.rows[0].replies, 1)
  assert.equal((await guest('visit', {})).opened, visit.opened)
  assert.equal((await guest('tasks?bucket=reply')).rows[0].id, replies[0].id)
  await guest('visit', { campaign: priv.id }, 403)
  const concurrent = await Promise.all([
    guest('visit', { campaign: c.id }),
    guest('visit', { campaign: c.id }),
  ])
  const messages = concurrent.map((v) => v.message).filter(Boolean)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].role, 'assistant')
  assert.ok(messages[0].message.includes('/tasks?bucket=reply&campaign=' + c.id))
  assert.ok((await guest(cm)).dialog.some((m) => m.id === messages[0].id))
  assert.ok(!(await creator(cm)).dialog.some((m) => m.id === messages[0].id))
  const snapshot = await guest(watch)
  assert.equal(snapshot.lots[0].done, 1)
  assert.ok(snapshot.lots[0].remaining === c.settings.goal - 1)
  assert.equal(snapshot.config.campaign, 'running')
  assert.equal((await guest(cm + '/events?filter=done')).count, 1)
  console.log('PASS scoped monitor, approval, queue, pause, visit and reply')
  const pathToThread = 'threads/' + c.id + '/' + sent.thread
  const report = await guest(
    'dashboard?campaign=' + c.id + '&zone=Europe%2FParis&shelf=' + shelf.id + '&lots=' + lot.id,
  )
  assert.equal(report.volume.length, 1)
  assert.ok(report.volume[0].first_reply > report.volume[0].first_touch)
  assert.equal(report.volume[0].replied, 1)
  assert.equal(report.volume[0].threads, 1)
  assert.equal(
    report.stats.reduce((n, r) => n + r.replies, 0),
    1,
  )
  assert.ok((await guest('dashboard?part=replied')).rows.find((row) => row.thread === sent.thread))
  assert.equal((await guest('dashboard?part=silent')).rows.length, 0)
  assert.equal((await guest('dashboard?part=reply')).rows[0].id, replies[0].id)
  assert.equal((await guest('dashboard?start=1999-01-01&end=1999-01-02')).stats.length, 0)
  assert.deepEqual(
    (await guest(pathToThread)).messages.map((r) => r.id),
    [sent.id, replies[0].id],
  )
  await guest('dashboard?campaign=' + priv.id, undefined, 403)
  await guest('dashboard?zone=invalid', undefined, 400)
  const { linkChat, linkArchive } = await import('../server/references.mjs')
  const formatted = linkChat(
    'По Demo сейчас наиболее конкретны такие предложения.\n\n• **Demo One réf. 100** — Магазин А предложили продажу на комиссии. Ориентировочная цена CHF 1 000–1 500.\n• **Demo One réf. 100** — Магазин Б назвали €900–1 100 для прямого выкупа после осмотра.\n\n[[lot:' +
      lot.id +
      ']] [[mail:' +
      sent.id +
      ']] [[lot:999999]]',
    [lot],
    [sent],
    [lot.id],
    null,
  )
  assert.ok(
    formatted.includes('/lots/' + lot.id) &&
      formatted.includes('/' + pathToThread) &&
      !formatted.includes('999999'),
  )
  assert.ok(
    linkChat('Вот письмо.', [lot], [sent], [lot.id], null, 'Дай цепочку').includes('/' + pathToThread),
  )
  await add('dialog', {
    campaign: c.id,
    person: campaign.creator,
    role: 'assistant',
    message: formatted,
  })
  console.log('PASS AXIOMA sales report, linked references and conversation scope')
  await creator('families/' + family.id, { title: 'Семья', members: [] })
  const personalMail = await add('mailstore', {
    identity: prefix,
    mid: prefix,
    account: prefix + '@example.org',
    person: campaign.creator,
    thread: prefix,
    direction: 'sent',
    subject: 'Private Subject',
    body: 'Personal message',
    occurred: new Date().toISOString(),
  })
  await guest('archive/' + personalMail.id, undefined, 404)
  await guest('archive/compare', { ids: [personalMail.id], question: 'Test' }, 403)
  assert.equal((await creator('archive?q=Personal')).count, 1)
  assert.equal((await creator('archive/' + personalMail.id)).messages[0].body, 'Personal message')
  assert.equal((await guest('archive')).count, 0)
  assert.ok((await creator('feed?important=1')).count)
  assert.equal((await guest('feed')).count, 0)
  await guest(watch, undefined, 403)
  assert.equal((await guest('tasks?bucket=reply')).rows.length, 0)
  assert.equal((await guest('me')).tasks.length, 0)
  await guest(pathToThread, undefined, 403)
  assert.equal((await guest('dashboard')).stats.length, 0)
  assert.ok(
    (await linkArchive('[[mail:' + personalMail.id + ']]', [personalMail], {}, false)).includes(
      '/mail/' + personalMail.id,
    ),
  )
  await guest('events/' + a.id, undefined, 403)
  await guest(cm, undefined, 403)
  await guest('files/' + f.token, undefined, 403)
  assert.equal((await guest('me')).campaigns.length, 0)
  assert.equal(
    parseDify('data: {"event":"agent_message","answer":"ok"}\ndata: {"event":"message_end"}'),
    'ok',
  )
  const sold = {
    op: 'state',
    type: 'lots',
    id: lot.id,
    status: 'sold',
    receipt: {
      currency: 'EUR',
      soldOn: new Date().toISOString().slice(0, 10),
      gross: '1200,00',
      cost: '100',
    },
  }
  await creator(cm, { ...sold, receipt: { ...sold.receipt, gross: '-100' } }, 400)
  await creator(cm, sold)
  await creator(cm, sold)
  const sales = await creator('dashboard?campaign=' + c.id)
  assert.equal(sales.receipts.length, 1)
  assert.equal(sales.receipts[0].gross, 120000)
  assert.equal(sales.receipts[0].cost, 10000)
  console.log('PASS revocation and Dify protocol')
  await sql.query('delete from limits')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
    const errors = []
    page.on('response', (r) => {
      if (r.status() >= 500) console.log('Server error', r.status())
    })
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log('Page error', e.message.slice(0, 120))
    })
    page.setDefaultTimeout(20000)
    await page.goto(origin)
    const more = () => page.locator('.heading .more-trigger').click()
    const shot = async (n) => {
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: path.join(process.env.MEDIA, n + '.jpg'), quality: 80 })
    }
    await page.locator('input[type=email]').waitFor()
    await shot('login')
    await page.locator('input[type=email]').fill(prefix + '@example.org')
    await page.locator('.big').click()
    await page.locator('input[inputmode=numeric]').waitFor()
    await page.locator('input[inputmode=numeric]').fill(codes.get(prefix + '@example.org'))
    await page.locator('.big').click()
    await page.waitForTimeout(1000)
    await shot('home')
    await page.locator('.campaign-card').first().waitFor()
    await shot('home')
    await page.goto(origin + '/dashboard')
    await page.locator('.plot canvas').first().waitFor()
    assert.ok(!(await page.locator('.scope select').first().isVisible()))
    await shot('dashboard')
    const reportTab = (name) => page.locator('.report-tabs').getByText(name, { exact: true }).click()
    await reportTab('Каналы')
    await page.locator('.journey button').last().click()
    await page.locator('a.record').first().waitFor()
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
    await shot('table')
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await reportTab('Обзор')
    await page.locator('.scope-toggle').click()
    assert.equal(await page.locator('.scope select').first().inputValue(), '0')
    await page.locator('.scope').getByText('Все вещи', { exact: true }).first().click()
    await page.locator('#controls-search').fill('Часы')
    await page.locator('#controls-options input').first().check({ force: true })
    await page.locator('[data-control-apply]').click()
    await page.locator('.scope .btn').first().click()
    await shot('range')
    await page.locator('[data-date-preset="7d"]').click()
    await page.locator('[data-control-apply]').click()
    await page.locator('.kpi.inbound').click()
    assert.ok((await page.locator('dialog .entry a').last().getAttribute('href')) === '/' + pathToThread)
    await page.locator('dialog .entry a').last().click()
    await page.locator('article .letter').first().waitFor()
    assert.equal(await page.locator('article .previous[open]').count(), 1)
    await page.locator('article .previous>summary').nth(1).click()
    await page.locator('article .previous .letter').nth(1).waitFor()
    assert.equal(await page.locator('article .letter').count(), 2)
    await page.locator('main a[href="/lots/' + lot.id + '"]').click()
    await page.locator('.item-main').waitFor()
    await page.locator('.agent-btn').click()
    await page.locator('.message .agent-answer').last().waitFor()
    const reply = page.locator('.message .agent-answer').filter({ hasText: 'Магазин Б' }).last()
    assert.equal(await reply.locator('li strong').count(), 2)
    assert.equal(await reply.locator('a.reference').count(), 2)
    await shot('answer')
    await page.setViewportSize({ width: 390, height: 844 })
    await shot('replymobile')
    await page.goto(origin + '/dashboard')
    await page.locator('.plot canvas').first().waitFor()
    await shot('dashmobile')
    await page.locator('.scope .btn').first().click()
    await shot('mobilerange')
    assert.ok(
      await page
        .locator('[data-control-apply]')
        .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
    )
    await page.keyboard.press('Escape')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await reportTab('По вещам')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByText('Скачать CSV').click(),
    ])
    assert.ok(download.suggestedFilename().endsWith('.csv'))
    await reportTab('Обзор')
    await page.locator('.scope-toggle').click()
    await page.locator('.scope select').first().selectOption(String(c.id))
    await page.locator('.scope select').nth(1).selectOption(String(shelf.id))
    await page
      .locator('.kpi.inbound strong')
      .getByText('1', { exact: true })
      .or(page.locator('.kpi.inbound strong').filter({ hasText: '1' }))
      .first()
      .waitFor()
    await page.locator('.scope select').first().selectOption(String(priv.id))
    await page.locator('.kpi.inbound strong').filter({ hasText: '0' }).waitFor()
    await page.goto(origin + '/mail/' + personalMail.id)
    await page.getByText('Personal message', { exact: true }).first().waitFor()
    await page.goto(origin)
    await page.setViewportSize({ width: 1366, height: 840 })
    console.log('PASS dashboard, interactive chart, filters, CSV, deep links, Markdown, mobile viewport')
    const testLot = (title) => creator(cm, { op: 'lot', data: { ...values, title, images: [] } })
    const watchLot = await testLot('Часы Модель А · 2020')
    const ring = await testLot('Модель Б · кольцо')
    const gems = await testLot('Модель В · жемчужное ожерелье')
    await creator(cm, {
      op: 'config',
      title: c.title,
      mailbox: box.id,
      settings: { ...c.settings, goal: 2 },
    })
    await event(c, watchLot, 'email', 'sent', 'Запрос оценки', 'dealer@example.org')
    for (let i = 1; i <= 2; i++)
      await event(
        c,
        watchLot,
        'listing',
        'unknown',
        'Объявление ' + i,
        'https://example.org/listing/' + i,
      )
    const ad = (await list('activity', { campaign: c.id, lot: watchLot.id, channel: 'listing' }))[0]
    const setUrl = { op: 'decision', action: 'listingUrl', id: ad.id, version: ad.updatedAt }
    for (const url of [
      'javascript:alert(1)',
      'https://example.org/login',
      'https://elsewhere.org/ad/1',
      'https://example.org/item?token=abc',
    ])
      await creator(cm, { ...setUrl, url }, 400)
    await creator(cm, { ...setUrl, url: 'https://example.org/ad/one' })
    await creator(cm, { ...setUrl, url: 'https://example.org/ad/two' }, 409)
    const saved = await byId('activity', ad.id)
    assert.equal(saved.details.url, 'https://example.org/ad/one')
    assert.equal(saved.status, 'unknown')
    await event(c, watchLot, 'form', 'blocked', 'Форма оценки', 'https://example.org/check', {
      error: 'На сайте нет поля для загрузки фотографии',
    })
    await event(c, watchLot, 'email', 'inbox', 'Условия продажи', 'buyer@example.org', {
      legacy: true,
      kind: 'hold',
    })
    await event(c, ring, 'email', 'review', 'Предложение кольца', 'ring@example.org', {
      body: 'Bonjour, je souhaite vendre ma bague.',
    })
    const noReceipt = await event(c, gems, 'form', 'submitted', 'Оценка', 'https://example.org/1', {
      kind: 'no_receipt',
    })
    await creator(
      cm,
      {
        op: 'decision',
        action: 'reconcileWeb',
        id: noReceipt.id,
        version: noReceipt.updatedAt,
        success: false,
      },
      409,
    )
    assert.equal(
      (await creator('tasks?bucket=confirm&campaign=' + c.id + '&lot=' + gems.id)).rows.length,
      0,
    )
    await event(c, gems, 'email', 'sent', 'Запрос оценки', 'sales@example.org')
    const m = await creator(watch)
    assert.equal(m.lots.find((x) => x.id === watchLot.id).stage, 'unknown')
    assert.equal(m.lots.find((x) => x.id === ring.id).stage, 'review')
    assert.equal(m.lots.find((x) => x.id === gems.id).stage, 'goal')
    assert.equal(m.lots.find((x) => x.id === gems.id).withoutReceipt, 1)
    assert.ok(
      (await creator('dashboard?campaign=' + c.id + '&part=forms')).rows.some(
        (x) => x.kind === 'no_receipt',
      ),
    )
    const { tickPlanner, collect } = await import('../server/planner.mjs')
    const flush = async (id) =>
      sql.query("UPDATE sales_plans SET due=now()-interval '1 second',last_run=null WHERE lot_id=$1", [
        id,
      ])
    const planResult = {
      action: 'review',
      when: 'today',
      step: 'Предложить оценку кольца по фотографиям',
      why: 'В черновике уже есть запрос цены выкупа.',
    }
    const runPlan = (fn) => tickPlanner(fn, c.id)
    const ringDraft = (await list('activity', { campaign: c.id, lot: ring.id, status: 'review' }))[0]
    await collect()
    assert.equal(
      (await sql.query('SELECT count(*)::int AS n FROM sales_plans WHERE lot_id=$1', [ring.id])).rows[0]
        .n,
      1,
    )
    await flush(ring.id)
    assert.equal(
      await runPlan(async (req) => {
        assert.equal(req.task, 'planner')
        const ctx = JSON.parse(req.content[0].text)
        assert.ok(ctx.events.some((e) => e.id === ringDraft.id))
        assert.ok(!req.content[0].text.includes('ring@example.org'))
        await creator(cm, {
          op: 'decision',
          action: 'note',
          id: ringDraft.id,
          note: 'Фотографии готовы',
        })
        return { ...planResult, eventId: ringDraft.id }
      }),
      'superseded',
    )
    assert.equal((await creator('me')).plans.length, 0)
    await flush(ring.id)
    const runCount = { n: 0 }
    const fake = async () => {
      runCount.n++
      return { ...planResult, eventId: ringDraft.id }
    }
    assert.equal(await runPlan(fake), 'ready')
    assert.equal(await runPlan(fake), 'idle')
    assert.equal(runCount.n, 1)
    assert.equal((await creator('feed?group=planner')).count, 1)
    assert.equal((await guest('me')).plans.length, 0)
    const proposal = (await creator('me')).plans[0]
    assert.equal(proposal.lot, ring.id)
    await guest(cm + '/steps/' + ring.id + '/done', { revision: proposal.revision }, 403)
    await creator(cm + '/steps/' + ring.id + '/done', { revision: '0' }, 409)
    await flush(gems.id)
    assert.equal(await runPlan(async () => ({ action: 'quiet' })), 'quiet')
    await flush(watchLot.id)
    assert.equal(
      await runPlan(async () => {
        throw Error('offline')
      }),
      'retry',
    )
    assert.equal((await creator('me')).plans.length, 1)
    console.log('PASS planner burst, privacy, stale result, version check, no feedback, quiet and retry')
    await sql.query(
      "update sales_visits set seen=now()-interval '25 hours',opened=now()-interval '26 hours' where person=$1",
      [campaign.creator],
    )
    await page.goto(origin)
    const summaryBubble = page
      .locator('.chat-drawer .message .agent-answer')
      .filter({ hasText: 'С вашего визита' })
      .last()
    await summaryBubble.waitFor()
    const ref = summaryBubble.locator('a[href*="bucket=approve"]')
    assert.equal(await ref.getAttribute('href'), '/tasks?bucket=approve&campaign=' + c.id)
    assert.equal(
      await summaryBubble.locator('a[href*="bucket=confirm"][href*="lot=' + watchLot.id + '"]').count(),
      1,
    )
    const previousCount = (await creator(cm)).dialog.length
    const [opened] = await Promise.all([page.waitForEvent('popup'), ref.click()])
    await opened.locator('.choices .log-row').first().waitFor()
    assert.equal(await opened.locator('.chat-drawer').count(), 0)
    await opened.close()
    await page.bringToFront()
    await shot('welcome')
    await page.setViewportSize({ width: 390, height: 844 })
    await summaryBubble.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    assert.ok(await summaryBubble.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('welcomemobile')
    await page.setViewportSize({ width: 1366, height: 840 })
    await page.keyboard.press('Escape')
    const refresh = page.waitForResponse((r) => r.url().endsWith('/api/visit'))
    await page.reload()
    await refresh
    assert.equal(await page.locator('.chat-drawer').count(), 0)
    assert.equal((await creator(cm)).dialog.length, previousCount)
    await page.locator('.campaign-card').filter({ hasText: 'Домашняя коллекция' }).click()
    await page.locator('.monitor .overview').waitFor()
    assert.equal(await page.locator('.chat-drawer').count(), 0)
    await shot('monitor')
    await page
      .locator('.next-steps h4')
      .getByText(planResult.step)
      .first()
      .or(page.locator('.next-steps h4').filter({ hasText: planResult.step }))
      .first()
      .waitFor()
    await page.locator('.next-steps').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('planning')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.next-steps').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('planningmobile')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.setViewportSize({ width: 1366, height: 840 })
    await page.locator('.next-steps').getByText('Открыть черновик', { exact: true }).click()
    await page.locator('.decision-guide').getByText('Отправить письмо?').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.next-steps .item-link').click()
    await page.locator('.next-steps h4').waitFor()
    await page.locator('.next-steps').getByText('Обсудить с агентом', { exact: true }).click()
    assert.ok(
      (await page.locator('.composer textarea').inputValue()).includes('событие №' + ringDraft.id),
    )
    await page.keyboard.press('Escape')
    await page.locator('.next-steps .icon').click()
    await page.locator('.next-steps').waitFor({ state: 'hidden' })
    assert.equal((await creator('me')).plans.length, 0)
    await page.goto(origin + '/' + cm + '/monitor')
    await page.locator('.monitor .overview').waitFor()
    await page.locator('.monitor .process>summary').click()
    await page.locator('.monitor .rules').waitFor()
    await page.locator('.monitor .process>summary').click()
    await page.locator('.pills button').nth(1).click()
    assert.equal(await page.locator('.lot-row').count(), 2)
    await page.locator('.lots-panel').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await shot('bylot')
    await page.locator('.monitor .task-link.approve').click()
    await page.locator('.decision-guide').getByText('Отправить письмо?').waitFor()
    await page.getByText('Отменить', { exact: true }).filter({ visible: true }).last().click()
    await page.locator('.dialog').waitFor({ state: 'hidden' })
    assert.equal((await creator('tasks?bucket=approve&campaign=' + c.id)).rows.length, 0)
    await page.goto(origin + '/lots/' + watchLot.id)
    const spaced = () =>
      page.locator('.item-actions').evaluate((el) => {
        const a = el.getBoundingClientRect(),
          before = el.previousElementSibling.getBoundingClientRect(),
          after = el.nextElementSibling.getBoundingClientRect()
        return (
          a.top - before.bottom >= 16 && after.top - a.bottom >= 12 && el.scrollWidth <= el.clientWidth
        )
      })
    await page.locator('.item-actions').scrollIntoViewIfNeeded()
    assert.ok(await spaced())
    await shot('itemspacing')
    await page.locator('.workboard .task-link.confirm').click()
    await page.locator('.choices .log-row').first().click()
    await page.locator('.decision-guide').getByText('Объявление опубликовано?').waitFor()
    await shot('decision')
    assert.ok(!(await page.locator('.family-note textarea').isVisible()))
    await page.getByText('Пропустить', { exact: true }).click()
    await page.locator('.dialog').waitFor({ state: 'hidden' })
    assert.equal(
      (await creator('tasks?bucket=confirm&campaign=' + c.id + '&lot=' + watchLot.id)).rows.length,
      2,
    )
    await page.locator('.choices .log-row').first().click()
    await page.locator('.decision-guide').getByText('Объявление опубликовано?').waitFor()
    await page.locator('.dialog input[type="url"]').fill('https://example.org/ad/1234')
    await page.getByRole('button', { name: 'Объявление опубликовано', exact: true }).click()
    await page.locator('.dialog').waitFor({ state: 'hidden' })
    await page.locator('.task-link.confirm b').filter({ hasText: '1' }).first().waitFor()
    await page.locator('.item-info .fold>summary').filter({ hasText: 'Объявления' }).click()
    await page.locator('.lot-ads a[href="https://example.org/ad/1234"]').waitFor()
    await page.locator('.lot-ads').getByText('Подробнее', { exact: true }).first().click()
    await page.locator('.dialog a[href="https://example.org/ad/1234"]').waitFor()
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.item-actions').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    assert.ok(await spaced())
    await shot('itemmobile')
    await page.goto(origin + '/' + cm + '/monitor')
    await page.locator('.monitor .overview').waitFor()
    assert.equal(await page.locator('.chat-drawer').count(), 0)
    await shot('monphone')
    await page.locator('.monitor .process>summary').click()
    assert.ok(
      await page
        .locator('.workflow-grid')
        .evaluate(
          (el) =>
            el.clientWidth >= el.scrollWidth && el.children[0].offsetTop < el.children[3].offsetTop,
        ),
    )
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.locator('.phone-nav button').nth(1).click()
    await page.locator('.workboard .all-tasks summary').click()
    await page.locator('.workboard .task-link.history').last().click()
    await page.locator('.decision-guide').getByText('Нужно ваше решение по письму').waitFor()
    await page.keyboard.press('Escape')
    await page.goto(origin + '/tasks?bucket=confirm&campaign=' + c.id + '&lot=' + watchLot.id)
    await page.locator('.choices .log-row').first().waitFor()
    await shot('tasksphone')
    assert.equal(await page.locator('.choices .log-row').count(), 1)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.setViewportSize({ width: 1366, height: 840 })
    await page.goto(origin + '/' + cm + '/monitor')
    await page.locator('.monitor .overview').waitFor()
    await page.locator('.monitor .heading').getByText('Пауза', { exact: true }).click()
    await page
      .locator('.monitor .intro h2')
      .getByText('Кампания на паузе', { exact: true })
      .or(page.locator('.monitor .intro h2').filter({ hasText: 'Кампания на паузе' }))
      .first()
      .waitFor()
    await page.locator('.monitor .heading').getByText('Запустить', { exact: true }).click()
    await page.locator('.dialog .big').click()
    await page.locator('.monitor .status.running').first().waitFor()
    assert.equal(count, 1)
    console.log(
      'PASS recap after absence, monitor, paused/restarted, per-item decisions, feed groups and mobile queue',
    )
    await page.locator('.lots-panel .spread .linkish').click()
    await page.locator('.grid-items .lot').first().waitFor()
    await page.getByText('Добавить вещь', { exact: true }).click()
    await page.locator('.dialog input[placeholder*="Марка"]').fill('Кресло')
    await page.locator('input[list=categories]').fill('Мебель')
    await page.locator('.dialog .big').click()
    await page.locator('.item-main').waitFor()
    await page.getByText('К коллекции', { exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(300)
    await shot('mobile')
    assert.ok(
      await page
        .locator('.grid-items .lot')
        .first()
        .evaluate((el) => el.getBoundingClientRect().top < innerHeight * 0.55),
    )
    await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
    await page.getByLabel('Категории').selectOption({ label: 'Мебель' })
    assert.equal(await page.locator('.grid-items .lot').count(), 1)
    await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
    await page.locator('.filter-chip').click()
    assert.ok((await page.locator('.grid-items .lot').count()) > 1)
    await page.locator('.heading .more-trigger').click()
    await shot('catalogMenu')
    await page.keyboard.press('Escape')
    await page.locator('.action-menu').waitFor({ state: 'hidden' })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.locator('.phone-nav button').nth(1).click()
    await page.locator('.moment .entry').first().waitFor()
    await shot('feed')
    await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
    await page.getByLabel('Тип событий').selectOption('catalog')
    await page.getByText('Сбросить', { exact: true }).click()
    await page.setViewportSize({ width: 1366, height: 840 })
    await page.locator('.sidebar nav').getByText('Почта', { exact: true }).click()
    await page.locator('.log-row').first().click()
    await page.locator('.advice').waitFor()
    await page.locator('.agent-btn').click()
    await page.locator('.composer').waitFor()
    await page.locator('.chat-drawer .icon').first().click()
    {
      const { connectConversations } = await import('../server/thread-sync.mjs')
      const { tickBrief } = await import('../server/conversations.mjs')
      const record = {
        thread: sent.details.threadId,
        person: campaign.creator,
        account: box.address,
        subject: 'Re: Watch',
        direction: 'sent',
        fromLine: box.address,
        toLine: '"shop@example.org" <shop@example.org>',
        occurred: new Date().toISOString(),
      }
      await add('mailstore', {
        ...record,
        identity: prefix + 'origin',
        mid: sent.details.mid,
        activity: sent.id,
        body: 'My item',
      })
      await add('mailstore', {
        ...record,
        identity: prefix + 'private',
        mid: prefix + 'private',
        toLine: 'other@example.org',
        body: 'Personal',
      })
      const external = await add('mailstore', {
        ...record,
        identity: prefix + 'third',
        mid: prefix + 'third',
        body: 'Thank you for the referral.\n\n> Previous response',
      })
      assert.equal((await connectConversations(box, box.address)).linked, 1)
      assert.equal((await connectConversations(box, box.address)).linked, 0)
      const chain = await creator(pathToThread)
      assert.equal(chain.messages.length, 3)
      assert.equal(chain.messages[2].external, true)
      assert.equal(chain.messages[2].text, 'Thank you for the referral.')
      assert.ok(chain.messages[1].handled)
      assert.ok(!chain.brief)
      await guest(pathToThread + '/analyze', {}, 403)
      await guest(cm + '/conversations/' + lot.id, undefined, 403)
      await creator(pathToThread + '/analyze', {})
      await sql.query('UPDATE sales_thread_briefs SET due=now() WHERE thread_id=$1 AND asked', [
        sent.thread,
      ])
      const runBrief = () =>
        tickBrief(async (req) => {
          const { messages } = JSON.parse(req.content[0].text)
          assert.equal(messages.length, 3)
          assert.ok(messages.at(-1).viaMailbox)
          return {
            source: messages[1].id,
            summary: 'Продавец уже поблагодарил за рекомендацию.',
            insights: ['Покупатель предложил обратиться в другой магазин.'],
            step: 'Связаться с рекомендованным магазином.',
            stage: 'referral',
          }
        }, c.id)
      assert.equal(await runBrief(), 'ready')
      assert.equal((await creator('archive/' + external.id)).sale.brief.stage, 'referral')
      assert.equal((await creator(cm + '/conversations/' + lot.id))[0].brief.stage, 'referral')
      assert.equal(await runBrief(), 'idle')
      await page.goto(origin + '/' + pathToThread)
      await page.locator('.digest').waitFor()
      assert.equal(await page.locator('article').count(), 3)
      await page.getByText('Отправлено из почтового клиента', { exact: false }).first().waitFor()
      await shot('brief')
      await page.setViewportSize({ width: 390, height: 844 })
      await shot('briefmobile')
      await page.locator('.digest .linkish').click()
      await page.locator('article:target details[open]').first().waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      const { proposeEdit } = await import('../server/agent.mjs')
      const proposal = await proposeEdit(campaign, {}, watchLot, 'Поставь цену 6400', async () => ({
        changes: { price: '6400' },
      }))
      const editUrl = cm + '/lots/' + watchLot.id + '/preview'
      await guest(editUrl, { instruction: 'test' }, 403)
      await creator(
        cm,
        { op: 'applyEdit', id: watchLot.id, version: proposal.version, changes: { status: 'running' } },
        400,
      )
      await page.route('**/api/' + editUrl, (r) => r.fulfill({ json: proposal }))
      await page.goto(origin + '/lots/' + watchLot.id)
      await page.locator('details.specs summary').click()
      await page.locator('details.specs .kv').first().waitFor()
      await page.locator('details.specs summary').click()
      await more()
      await page.getByText('Редактировать с агентом', { exact: true }).click()
      await page.locator('.dialog textarea').fill('Поставь цену 6400')
      await page.locator('.dialog .big').click()
      await page.locator('.edit-diff strong').waitFor()
      await shot('edititem')
      assert.notEqual((await byId('lots', watchLot.id)).details.price, '6400')
      await page.locator('.dialog .big').click()
      await page.locator('.dialog').waitFor({ state: 'hidden' })
      assert.equal((await byId('lots', watchLot.id)).details.price, '6400')
      await creator(cm, { op: 'applyEdit', id: watchLot.id, ...proposal }, 409)
      await page.setViewportSize({ width: 1366, height: 840 })
      await page.locator('.sidebar .nav-settings summary').click()
      await page.locator('.sidebar nav').getByText('Доступ', { exact: true }).click()
      await page
        .locator('h1')
        .getByText('Доступ', { exact: true })
        .or(page.locator('h1').filter({ hasText: 'Доступ' }))
        .first()
        .waitFor()
      const noOverflow = async () =>
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.setViewportSize({ width: 360, height: 800 })
      await page.locator('.campaign-grid .fold summary').first().click()
      await noOverflow()
      assert.ok(!(await page.locator('.snack').isVisible()))
      await shot('accessLight')
      const openSide = async (name) => {
        await page.getByRole('button', { name: 'Меню', exact: true }).click()
        await page.locator('.sidebar nav').getByText(name, { exact: true }).click()
      }
      await openSide('Каналы продаж')
      await page.getByText('Настроить', { exact: true }).click()
      await page.getByText('Данные для форм', { exact: true }).click()
      await page.getByLabel('Телефон', { exact: true }).waitFor()
      await noOverflow()
      await shot('formLight')
      await page.keyboard.press('Escape')
      await openSide('Переписка')
      await page.locator('.list .log-row').first().waitFor()
      await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
      await page.getByLabel('Канал', { exact: true }).selectOption('email')
      await noOverflow()
      await shot('logLight')
      await openSide('Почта')
      await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
      await page.getByLabel('Папка').selectOption('inbox')
      await noOverflow()
      await shot('mailLight')
      await page.getByText('Подключения', { exact: true }).click()
      await page.getByText('Как подключить отдельный ящик').click()
      await page.getByText('Подключить почту', { exact: true }).first().click()
      await page.getByLabel('Адрес почты').fill('shop@example.org')
      await page.locator('.dialog select').first().selectOption('pop3')
      await page.getByText('POP3 загружает', { exact: false }).waitFor()
      await page.getByText('Логин и отдельный пароль SMTP').click()
      await page.getByText('Другой вход для SMTP').click()
      await page.getByLabel('Пароль SMTP', { exact: true }).waitFor()
      await noOverflow()
      await page.keyboard.press('Escape')
      await noOverflow()
      await page.setViewportSize({ width: 1366, height: 840 })
      console.log(
        'PASS 360px access, channels, optional form fields, log, mailbox filters and connections',
      )
    }
    console.log(
      'PASS sent outside Gmail, privacy, quote, thread analysis, mobile, editor preview and stale write',
    )
    {
      const current = await byId('lots', lot.id)
      assert.equal(current.status, 'sold')
      const purge = { op: 'deleteItem', id: lot.id, confirm: true, version: current.updatedAt }
      await creator(cm, purge, 409)
      await creator(cm, { ...purge, id: 99999999 }, 404)
      await guest(cm, purge, 403)
      await state('lots', lot.id, 'archived')
      assert.equal((await state('lots', lot.id, 'restore')).status, 'sold')
      assert.equal((await creator('dashboard?campaign=' + c.id)).receipts[0].gross, 120000)
      const temp = await creator(cm, { op: 'shelf', title: 'Временная' })
      const firstLot = await creator(cm, {
        op: 'lot',
        data: { ...values, shelf: temp.id, title: 'Временные часы' },
      })
      const otherLot = await creator(cm, {
        op: 'lot',
        data: { ...values, shelf: temp.id, title: 'Кулон' },
      })
      await event(c, otherLot, 'email', 'review', 'Договориться о цене', 'address@example.org')
      await state('lots', otherLot.id, 'archived')
      assert.ok(!(await creator('me')).tasks.some((t) => t.lot === otherLot.id))
      assert.ok(!(await creator(watch)).lots.some((t) => t.id === otherLot.id))
      await creator(cm, { op: 'draft', lot: otherLot.id }, 409)
      await creator(cm, { op: 'research', id: otherLot.id }, 409)
      await creator(cm, { op: 'state', type: 'lots', id: otherLot.id, status: 'running' }, 409)
      await creator(
        cm,
        { op: 'deleteShelf', id: temp.id, items: [], version: temp.updatedAt, confirm: true },
        409,
      )
      const removeShelf = {
        op: 'deleteShelf',
        id: temp.id,
        items: [firstLot.id, otherLot.id],
        version: temp.updatedAt,
        confirm: true,
      }
      await creator(cm, { ...removeShelf, target: temp.id }, 400)
      await creator(cm, { ...removeShelf, confirm: false }, 400)
      const elsewhere = await creator('campaigns/' + priv.id, { op: 'shelf', title: 'Другое' })
      await creator(cm, { ...removeShelf, target: elsewhere.id }, 404)
      await state('shelves', temp.id, 'paused')
      await page.goto(origin + '/lots/' + firstLot.id)
      await page.getByText('К коллекции', { exact: true }).click()
      await page.locator('.tabs-row button').filter({ hasText: 'Временная' }).click()
      await page.getByText('Удалить коллекцию', { exact: true }).click()
      await page.locator('.dialog select').selectOption({ label: shelf.title })
      await shot('deletecollection')
      await page.locator('.dialog .danger-solid').click()
      await page.locator('.dialog').waitFor({ state: 'hidden' })
      assert.equal(await byId('shelves', temp.id), null)
      assert.equal((await byId('lots', firstLot.id)).shelf, shelf.id)
      assert.equal((await byId('lots', firstLot.id)).status, 'paused')
      assert.equal((await byId('lots', otherLot.id)).status, 'archived')
      assert.equal((await byId('lots', otherLot.id)).shelf, shelf.id)
      await more()
      await page
        .getByRole('button', { name: /^Архив ·/ })
        .first()
        .click()
      await page.locator('h1').filter({ hasText: 'Архив вещей' }).waitFor()
      await page.reload()
      await page.locator('.grid-items .lot').filter({ hasText: 'Кулон' }).click()
      await page.getByText('Восстановить', { exact: true }).click()
      await more()
      await page.locator('.heading').getByText('Возобновить', { exact: true }).waitFor()
      assert.equal((await byId('lots', otherLot.id)).status, 'paused')
      await page.goto(origin + '/lots/' + lot.id)
      await page.setViewportSize({ width: 390, height: 844 })
      await more()
      await page.locator('.heading').getByText('В архив', { exact: true }).click()
      await page.locator('.heading .danger-outline').waitFor()
      const archived = await byId('lots', lot.id)
      assert.equal(archived.status, 'archived')
      await creator(cm, purge, 409)
      await creator(cm, { ...purge, version: archived.updatedAt, confirm: false }, 400)
      await page.locator('.heading .danger-outline').click()
      await page.getByText('Вернуть вещь будет нельзя.', { exact: true }).waitFor()
      await shot('deleteitem')
      await page.locator('.dialog').getByText('Отмена', { exact: true }).click()
      assert.ok(await byId('lots', lot.id))
      await page.locator('.heading .danger-outline').click()
      await page.locator('.dialog .danger-solid').click()
      await page.locator('h1').filter({ hasText: 'Архив вещей' }).waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      assert.equal(await byId('lots', lot.id), null)
      assert.equal(await byId('threads', sent.thread), null)
      assert.equal((await sql.query('SELECT id FROM _lots_v WHERE parent_id=$1', [lot.id])).rowCount, 0)
      assert.equal((await list('receipts', { campaign: c.id, lot: lot.id })).length, 0)
      assert.ok(await first('mailstore', { person: campaign.creator, mid: sent.details.mid }))
      assert.ok((await byId('lots', otherLot.id)).images.includes(f.token))
      await creator(pathToThread, undefined, 404)
      assert.equal(count, 1)
      const lonely = (await list('shelves', { campaign: priv.id })).find((s) => s.id !== elsewhere.id)
      await creator('campaigns/' + priv.id, {
        op: 'deleteShelf',
        id: elsewhere.id,
        items: [],
        confirm: true,
        version: elsewhere.updatedAt,
      })
      const move = await creator('campaigns/' + priv.id, {
        op: 'deleteShelf',
        id: lonely.id,
        items: [],
        confirm: true,
        version: lonely.updatedAt,
      })
      assert.equal((await byId('shelves', move.target)).title, 'Без коллекции')
      await page.setViewportSize({ width: 1366, height: 840 })
      console.log(
        'PASS archive and restore, guarded removal, version purge, mail retention, empty, last and populated collections',
      )
    }
    {
      await sql.query('delete from limits')
      const temp = await creator('campaigns', { title: 'Сумки и аксессуары' })
      const path = 'campaigns/' + temp.id
      const group = (await list('shelves', { campaign: temp.id }))[0]
      const media = await creator('files/' + temp.id, upload)
      const make = (title) =>
        creator(path, { op: 'lot', data: { ...values, shelf: group.id, images: [media.token], title } })
      const bag = await make('Сумка кросс-боди'),
        other = await make('Архивная сумка')
      await guest(path + '/removal', undefined, 403)
      const remove = {
        op: 'deleteCampaign',
        id: temp.id,
        version: (await creator(path + '/removal')).version,
        confirm: true,
      }
      await creator(path, { ...remove, confirm: false }, 400)
      await creator(path, { op: 'state', type: 'lots', id: other.id, status: 'archived' })
      await creator(path, remove, 409)
      const url = 'tasks?bucket=fix&campaign=' + temp.id
      const batch = 'tasks/batch'
      for (let i = 0; i < 15; i++)
        await event(
          temp,
          bag,
          'form',
          'blocked',
          'Заявка на сайте ' + i,
          'https://shop' + i + '.example.org/sell',
          {
            body: 'Test',
            files: [media.token],
            approvedAt: new Date().toISOString(),
            actor: temp.creator,
          },
        )
      await event(temp, bag, 'listing', 'blocked', 'Предложить сумку', 'market.example.org')
      await event(temp, bag, 'listing', 'live', 'Сумка на сайте', 'market.example.org')
      const hidden = await event(
        temp,
        other,
        'form',
        'blocked',
        'Старая попытка',
        'https://shop.example.org/sell',
      )
      const selection = (await creator(url)).selection
      await creator(
        batch,
        {
          action: 'dismiss',
          items: [selection[1], { ...selection[2], version: '2001-01-01T00:00:00.000Z' }],
        },
        409,
      )
      assert.equal((await byId('activity', selection[1].id)).status, 'blocked')
      assert.equal(selection.length, 16)
      const subset = { items: selection.slice(0, 2), action: 'prepare' }
      await guest(batch, subset, 403)
      await creator(batch, { ...subset, items: [selection[1], selection[1]] }, 400)
      await creator(
        batch,
        { ...subset, items: [selection[1], { id: hidden.id, version: hidden.updatedAt }] },
        409,
      )
      assert.deepEqual(await creator(batch, subset), { changed: 1, skipped: 1 })
      await creator(batch, subset, 409)
      const staged = await byId('activity', selection[1].id)
      assert.equal(staged.status, 'review')
      assert.equal(staged.details.body, 'Test')
      assert.deepEqual(staged.details.files, [media.token])
      assert.ok(!staged.details.actor && !staged.details.approvedAt)
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(origin + '/' + url)
      const choices = page.locator('.choices')
      const pickAll = choices.getByRole('checkbox', { name: 'Выбрать все' })
      const method = choices.getByLabel('Способ отправки')
      await pickAll.check()
      await choices.getByText('Выбрано · 15', { exact: true }).waitFor()
      await method.selectOption('form')
      await choices.getByText('Выбрано · 0', { exact: true }).waitFor()
      await choices.locator('.row-select input').nth(1).check()
      await choices.locator('.row-select input').nth(2).check()
      await choices.getByText('Выбрано · 2', { exact: true }).waitFor()
      await choices.scrollIntoViewIfNeeded()
      await page.evaluate(() => document.querySelector('.choices').scrollIntoView({ block: 'start' }))
      await shot('massops')
      await choices.getByText('Подготовить к повтору', { exact: true }).click()
      await choices.getByText('Открыть черновики').waitFor()
      await choices.getByText('Выбрать все · 12').waitFor()
      await method.selectOption('')
      await choices.getByText('Выбрать все · 13').waitFor()
      await pickAll.check()
      await choices.getByText('Дальше', { exact: true }).click()
      await choices.getByText('Выбрано · 13').waitFor()
      assert.equal(await choices.locator('.row-select input:checked').count(), 1)
      await choices.getByText('Убрать из списка', { exact: true }).click()
      await choices.getByText('Отмена', { exact: true }).click()
      assert.equal((await creator(url)).selection.length, 13)
      await choices.getByText('Убрать из списка', { exact: true }).click()
      await choices.getByText('Убрать · 13', { exact: true }).click()
      await choices.getByText(/Убрано из списка · 13/).waitFor()
      assert.equal((await creator(url)).selection.length, 0)
      assert.equal((await list('activity', { campaign: temp.id, status: 'review' })).length, 3)
      assert.equal((await list('activity', { campaign: temp.id, status: 'cancelled' })).length, 13)
      assert.equal((await byId('activity', hidden.id)).status, 'blocked')
      assert.equal(count, 1)
      const login = await creator(path, {
        op: 'platform',
        url: 'https://example.org',
        login: 'test@example.org',
        password: 'fake-password',
        checked: true,
        automation: true,
      })
      const preview = await creator(path + '/removal')
      assert.equal(preview.listings, 1)
      assert.equal(preview.accounts, 1)
      assert.equal(preview.archived, 1)
      await fileAccess(process.env.MEDIA + '/' + media.token)
      await page.goto(origin)
      const card = page.locator('.campaign-shell').filter({ hasText: temp.title })
      await card.locator('.archive-shortcut').filter({ hasText: 'В архиве · 1' }).click()
      await page.locator('.grid-items .lot').filter({ hasText: other.title }).waitFor()
      await page.goto(origin)
      await card.waitFor()
      await card.scrollIntoViewIfNeeded()
      await shot('management')
      await card.getByText(/Коллекции · 1/).click()
      await page.locator('.dialog .shelf-entry .danger-outline').waitFor()
      await shot('shelfmanager')
      await page.locator('.dialog .shelf-entry .danger-outline').click()
      await page
        .locator('.dialog')
        .getByText(/Куда перенести вещи/)
        .first()
        .waitFor()
      await page.locator('.dialog').getByText('Отмена', { exact: true }).click()
      await card.getByRole('button', { name: 'Управление' }).click()
      await card.locator('.remove-campaign').click()
      await page.locator('.removal-summary').filter({ hasText: 'В архиве 1' }).waitFor()
      await shot('deletecampaign')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      await page.locator('.dialog').getByText('Отмена', { exact: true }).click()
      assert.ok(await byId('campaigns', temp.id))
      await card.getByRole('button', { name: 'Управление' }).click()
      await card.locator('.remove-campaign').click()
      await page.locator('.dialog .danger-solid').click()
      await card.waitFor({ state: 'detached' })
      assert.equal(await byId('campaigns', temp.id), null)
      assert.equal(await byId('lots', other.id), null)
      assert.equal(
        (await sql.query('SELECT id FROM _lots_v WHERE version_campaign_id=$1', [temp.id])).rowCount,
        0,
      )
      assert.equal(
        (await sql.query('SELECT id FROM _campaigns_v WHERE parent_id=$1', [temp.id])).rowCount,
        0,
      )
      assert.ok(!(await first('mediafiles', { token: media.token })))
      await assert.rejects(fileAccess(process.env.MEDIA + '/' + media.token), { code: 'ENOENT' })
      assert.equal(await byId('vault', login.id), null)
      await fileAccess(process.env.MEDIA + '/' + f.token)
      assert.ok(await byId('campaigns', c.id))
      assert.ok(await first('mediafiles', { token: f.token }))
      assert.equal(count, 1)
      await page.setViewportSize({ width: 1366, height: 840 })
      console.log(
        'PASS mobile batch across pages, filters, deduplication, access, campaign preview, archive, removal',
      )
    }
    await sql.query('delete from limits')
    await page.context().clearCookies()
    await page.goto(origin)
    await page.locator('input[type=email]').fill(owner)
    await page.locator('.big').click()
    await page.locator('input[inputmode=numeric]').waitFor()
    await page.locator('input[inputmode=numeric]').fill(codes.get(owner))
    await page.locator('.big').click()
    await page.locator('.sidebar .nav-settings summary').click()
    await page.getByText('Администрирование', { exact: true }).first().click()
    await page.getByText('Задачи и функции', { exact: true }).click()
    await page.locator('.dialog .big').click()
    await page.locator('.dialog').waitFor({ state: 'hidden' })
    assert.deepEqual(errors, [])
    console.log('PASS admin account and routing controls')
    console.log('PASS real Chromium sign in, create, mobile, chat')
  } finally {
    await browser.close()
  }
}
try {
  await run()
  const { stackSuite } = await import('./stack.integration.mjs')
  await stackSuite()
} catch (e) {
  console.error(e.stack?.slice(0, 900))
  process.exitCode = 1
} finally {
  srv.close()
  await cms.destroy()
  await sql.end()
  process.exit(process.exitCode || 0)
}
