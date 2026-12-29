import test from 'node:test'
import assert from 'node:assert/strict'
import { evidence, recommendation } from '../server/planning.mjs'
import { greeting } from '../server/recap.mjs'

const letter = {
  id: 6,
  channel: 'email',
  status: 'inbox',
  kind: 'amount',
  body: 'Prix net 3500 € contact@example.org https://example.org/address +33 6 22 33 44 55',
}
const plan = {
  step: 'Обсудить выкуп сегодня',
  why: 'Есть предложение на 3500 евро.',
  when: 'now',
  eventId: 6,
  action: 'negotiate',
}
const context = (r) => ({ channels: ['email'], events: [evidence(r, ['email'])], remaining: 0 })
test('buyer intent survives minimisation, sensitive content and credentials do not', () => {
  const text = evidence(letter, ['email']).text
  assert.ok(
    text.includes('3500 €') && !text.includes('@') && !text.includes('https') && !text.includes('+33'),
  )
  assert.equal(evidence({ ...letter, kind: 'sensitive' }, ['email']).text, '')
  assert.equal(recommendation(plan, context(letter)).when, 'now')
  for (const kind of ['declined', 'hold', 'sensitive', 'receipt'])
    assert.equal(recommendation(plan, context({ ...letter, kind })), null)
  for (const field of ['stopped', 'responded', 'handled'])
    assert.equal(recommendation(plan, context({ ...letter, [field]: true })), null)
  assert.equal(evidence(letter, []).canReply, false)
})
test('no invented evidence, followups, links or over-quota prospecting', () => {
  assert.throws(() =>
    recommendation({ ...plan, step: 'Répondez au revendeur demain.' }, context(letter)),
  )
  assert.throws(() => recommendation({ ...plan, eventId: 900 }, context(letter)))
  assert.throws(() => recommendation({ ...plan, step: 'Переход https://example.com' }, context(letter)))
  assert.equal(recommendation({ ...plan, action: 'review' }, context(letter)), null)
  assert.equal(recommendation({ ...plan, action: 'research' }, context(letter)), null)
  assert.equal(recommendation({ ...plan, action: 'followup' }, context(letter)), null)
  assert.equal(recommendation({ action: 'quiet' }, context(letter)), null)
  assert.equal(
    recommendation(
      { ...plan, action: 'followup' },
      context({ ...letter, status: 'sent', followup: true }),
    ).when,
    'today',
  )
})
test('a visit links to the prioritised step once, only in its campaign', () => {
  const v = { opened: '2026-12-27T13:00Z', since: '2026-12-27T12:00Z', rows: [] }
  const f = {
    lots: [{ id: 7, title: 'Часы', code: 'L007', live: true }],
    config: { campaign: 'running', goal: 30 },
  }
  const p = { campaign: 7, lot: 7, at: '2026-12-27T12:31Z', plan }
  assert.equal(greeting(v, f, [], 1, [p]), undefined)
  assert.equal(greeting(v, f, [], 7, [{ ...p, at: '2026-12-25T10:00Z' }]), undefined)
  const text = greeting(v, f, [], 7, [p])
  assert.ok(text.includes('/lots/7') && text.includes(plan.step))
})
