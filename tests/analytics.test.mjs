import test from 'node:test'
import assert from 'node:assert/strict'
import { range, previous, series, journey, summarize, rate } from '../src/analytics.js'
import { parseAnswer, webLink } from '../src/agentText.js'

test('AXIOMA calendar uses inclusive complete local days, weeks and months', () => {
  const period = range(7, new Date(2026, 0, 3, 13))
  assert.deepEqual(period, { start: '2025-12-28', end: '2026-01-03' })
  assert.deepEqual(previous(period), { start: '2025-12-21', end: '2025-12-27' })
  const rows = ['2025-12-28', '2025-12-29', '2026-01-03'].map((day) => ({
    day,
    emails: 1,
    forms: 0,
    ads: 0,
    replies: 2,
  }))
  assert.deepEqual(
    series(rows, period, 'week').map((x) => x.touches),
    [1, 2],
  )
  assert.deepEqual(
    series(rows, period, 'month').map((x) => x.inbound),
    [4, 2],
  )
  assert.equal(series(rows, period, 'day').length, 7)
  assert.equal(series([], {}, 'day').length, 0)
})
test('cohorts require first touch, reply and sale in order, counted once', () => {
  const volume = [1, 2, 3].map((lot) => ({
    lot,
    first_touch: '2026-12-01T10:00',
    first_reply: '2026-12-02T09:00',
  }))
  volume[1].first_touch = '2026-11-30T12:00'
  volume[2].first_reply = null
  const receipts = volume.map((v) => ({ lot: v.lot, date: '2026-12-02' }))
  const actual = journey({ volume, receipts }, { start: '2026-12-01', end: '2026-12-02' })
  assert.deepEqual(
    actual.map((s) => s.ids),
    [[1, 3], [1], [1]],
  )
  assert.equal(journey({ volume, receipts }, { end: '2026-12-01' })[2].count, 0)
})
test('multiple replies do not increase response rate, missing amounts never count as zero', () => {
  const receipts = [
    { currency: 'EUR', gross: 500, cost: 0 },
    { currency: 'CHF', gross: 5000, cost: null },
    { gross: null },
    { currency: 'EUR', gross: 250, cost: 10 },
  ].map((r, i) => ({ ...r, lot: i + 1, date: '2026-12-03' }))
  const r = summarize(
    {
      stats: [{ lot: 1, emails: 2, forms: 1, ads: 1, replies: 7 }],
      volume: [{ lot: 1, threads: 2, replied: 1 }],
      receipts,
    },
    {},
  )
  assert.equal(r.inbound, 7)
  assert.equal(r.touches, 4)
  assert.equal(rate(r), '50%')
  assert.equal(rate({ threads: 0 }), '—')
  assert.equal(r.missing, 1)
  assert.equal(r.currencies.length, 2)
  assert.equal(r.currencies[0].gross - r.currencies[0].cost, 740)
  assert.equal(r.currencies[1].missing, 1)
})
test('agent Markdown and safe routes', () => {
  const tokens = parseAnswer('Ответ\n\n• **Demo** — CHF 1 200\n• *Пример*\n\n~~~\n• код\n~~~')
  assert.equal(tokens.find((t) => t.type === 'list').items.length, 2)
  assert.ok(tokens.some((t) => t.type === 'code' && t.text === '• код'))
  for (const href of ['/mail/1', '/threads/2/3', '/lots/2', 'https://example.org/a'])
    assert.equal(webLink(href), href)
  for (const href of [
    '/admin',
    '/api/events/1',
    '/lots/1?next=abc',
    '//example.org',
    'data:text/html,test',
    'javascript:alert(1)',
    'https://user@phish.example/',
  ])
    assert.equal(webLink(href), null)
})
