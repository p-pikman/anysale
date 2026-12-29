import test from 'node:test'
import assert from 'node:assert/strict'
import { progress } from '../server/workflow.mjs'
import { trackCycle, watchJob, currentJob, pulse, watchInbox, inboxPulse } from '../server/pulse.mjs'
import { webLink, parseAnswer } from '../src/agentText.js'
import { eventCopy, taskUrl } from '../src/actions.js'

const now = Date.parse('2026-12-27T18:00Z')
const config = {
  campaign: 'running',
  owner: true,
  worker: true,
  assistant: true,
  channels: ['form', 'email'],
  goal: 30,
}
const lot = { id: 1, campaign: 4, shelf: 'running', status: 'running', due: null, tally: {} }
const stage = (values = {}, cfg = {}) =>
  progress({ ...lot, ...values }, { ...config, ...cfg }, now).stage
test('unverified attempts reserve capacity but never increase achieved contacts', () => {
  const state = progress(
    { ...lot, tally: { sent: 27, live: 1, submitted: 1, unknown: 3, blocked: 8 } },
    config,
  )
  assert.deepEqual([state.done, state.credited, state.remaining, state.stage], [29, 29, 0, 'unknown'])
  assert.equal(stage({ tally: { sent: 29, blocked: 2, expired: 1 } }), 'ready')
  const over = progress({ ...lot, tally: { sent: 32, unknown: 2 } }, config)
  assert.deepEqual([over.done, over.credited, over.stage], [32, 30, 'goal'])
  assert.equal(stage({ tally: { sent: 30, review: 1 } }), 'review')
  assert.equal(stage({ tally: { review: 1, queued: 1 } }), 'queued')
  assert.equal(stage({ tally: { sending: 1, queued: 2 } }), 'sending')
})
test('workflow explains holds, disabled services and exact schedule', () => {
  assert.equal(stage({ status: 'sold' }), 'sold')
  assert.equal(stage({ shelf: 'paused' }), 'shelf')
  assert.equal(stage({ status: 'paused' }), 'lot')
  assert.equal(stage({}, { campaign: 'paused' }), 'campaign')
  assert.equal(stage({}, { worker: false }), 'worker')
  assert.equal(stage({}, { assistant: false }), 'assistant')
  assert.equal(stage({}, { channels: [] }), 'channels')
  assert.equal(stage({}, { owner: false }), 'owner')
  assert.equal(stage({}, { unhealthy: true }), 'unavailable')
  assert.equal(stage({ due: '2026-12-27T18:01Z' }), 'scheduled')
  assert.equal(stage({ due: '2026-12-27T18:01Z', searchError: true }), 'retry')
  assert.equal(stage({ due: '2026-12-27T17:59Z' }), 'ready')
  assert.equal(stage({ job: { task: 'assess' } }), 'assess')
})
test('live indicators isolate campaigns and show failed cycles and recovery', async () => {
  await assert.rejects(
    watchJob(lot, 'discover', async () => {
      assert.equal(currentJob(4, 1).task, 'discover')
      assert.equal(currentJob(5, 1), null)
      throw Error('fake')
    }),
  )
  assert.equal(currentJob(4, 1), null)
  await assert.rejects(
    trackCycle('discover', async () => {
      throw Error('fake')
    }),
  )
  assert.equal(pulse('discover').state, 'error')
  await trackCycle('discover', async () => {})
  assert.equal(pulse('discover').state, 'ok')
  assert.equal(pulse('discover', Date.now() + 140000).state, 'late')
  await watchInbox(4, async () => {})
  await assert.rejects(
    watchInbox(5, async () => {
      throw Error('fake')
    }),
  )
  assert.equal(inboxPulse(4).state, 'ok')
  assert.equal(inboxPulse(5).state, 'error')
})
test('direct links accept only the new app routes, explanations depend on channel', () => {
  const href = taskUrl('approve', 1, 2)
  assert.equal(webLink(href), href)
  assert.equal(webLink('/campaigns/3/monitor'), '/campaigns/3/monitor')
  assert.equal(webLink(href + '&redirect=x'), null)
  assert.equal(webLink('/campaigns/3/monitor/../../admin'), null)
  assert.equal(parseAnswer('[Открыть](' + href + ')')[0].tokens[0].href, href)
  assert.equal(eventCopy({ channel: 'form', status: 'unknown' })[0], 'Отправка прервана')
  assert.match(
    eventCopy({ channel: 'form', status: 'submitted', kind: 'no_receipt' })[1],
    /без прямого подтверждения/,
  )
  assert.match(
    eventCopy({ channel: 'form', status: 'submitted', kind: 'site_receipt' })[1],
    /подтвердил/,
  )
  assert.equal(eventCopy({ channel: 'listing', status: 'unknown' })[0], 'Объявление опубликовано?')
  assert.equal(eventCopy({ channel: 'email', status: 'review' })[0], 'Отправить письмо?')
})
import { greeting } from '../server/recap.mjs'
test('private greeting includes the current campaign only and does not nag for optional outcomes', () => {
  const visit = {
    opened: new Date(now).toISOString(),
    since: null,
    rows: [{ campaign: 29, replies: 39 }],
  }
  const tasks = [
    { campaign: 4, lot: 7, n: 1, bucket: 'confirm' },
    { campaign: 29, bucket: 'approve', n: 10 },
  ]
  const flow = { config, lots: [{ id: 7, live: true, stage: 'unknown', done: 29, code: 'L007' }] }
  const message = greeting(visit, flow, tasks, 4)
  assert.ok(message.includes('29 из 30') && message.includes(taskUrl('confirm', 4, 7)))
  assert.ok(
    !message.includes('39') && !message.includes('approve') && message.includes('ничего не требуется'),
  )
  const later = { ...visit, since: new Date(now - 3600000).toISOString() }
  assert.equal(greeting(later, flow, tasks, 4), undefined)
  assert.ok(
    greeting(later, flow, [...tasks, { campaign: 4, n: 1, bucket: 'approve' }], 4).includes(
      taskUrl('approve', 4),
    ),
  )
  assert.ok(
    greeting({ ...visit, since: new Date(now - 90000000).toISOString() }, flow, [], 4).includes(
      'С вашего визита',
    ),
  )
})
