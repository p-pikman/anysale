import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simpleParser } from 'mailparser'
import { credentials, receive, smtp, resolveMail } from '../server/mail-native.mjs'
import { fixtures } from './mail-fixture.mjs'

test('mail settings accept only encrypted protocols and bounded single-line credentials', async () => {
  const good = {
    host: 'imap.example.org',
    smtpHost: 'smtp.example.org',
    password: 'fixture',
    protocol: 'imap',
  }
  for (const v of [
    { protocol: 'raw' },
    { smtpPort: 25 },
    { host: '127.0.0.1' },
    { user: 'user\r\nQUIT' },
    { smtpHost: 'https://example.org' },
  ])
    assert.throws(() => credentials.parse({ ...good, ...v }))
  assert.equal(credentials.parse({ ...good, smtpPort: 587 }).smtpPort, 587)
  await assert.rejects(resolveMail('127.0.0.1'))
})
test(
  'TLS SMTP accepts MIME only once, IMAP is read-only, POP3 preserves dot-stuffed mail and deduplicates',
  { timeout: 25000 },
  async (t) => {
    const { commands, close, box, letters, resolve } = await fixtures()
    t.after(close)
    await smtp(box, null, resolve)
    await smtp({ ...box, smtpPort: 587 }, null, resolve)
    assert.ok(commands.includes('STARTTLS'))
    assert.equal(letters.length, 0)
    await assert.rejects(smtp({ ...box, password: 'wrong' }, null, resolve))
    await assert.rejects(smtp({ ...box, smtpHost: 'other.example.org' }, null, resolve))
    const message = {
      from: box.address,
      to: 'buyer@example.org',
      subject: 'Offre',
      text: 'Bonjour',
      messageId: '<ref@example.org>',
      attachments: [{ filename: 'info.txt', content: Buffer.from('ok') }],
    }
    assert.equal(await smtp(box, message, resolve), message.messageId)
    assert.equal(letters.length, 1)
    assert.equal((await simpleParser(letters[0])).attachments[0].content.toString(), 'ok')
    const seen = new Set()
    const sink = {
      pending: (keys) => keys.filter((key) => !seen.has(key)),
      async save(key, bytes) {
        seen.add(key)
        assert.equal((await simpleParser(bytes)).text.trim(), '.Asking')
      },
    }
    for (const protocol of ['pop3', 'imap']) {
      for (let i = 0; i < 2; i++) await receive({ ...box, protocol }, sink, resolve)
    }
    assert.equal(seen.size, 2)
    assert.equal(commands.filter((x) => x === 'RETR').length, 1)
    assert.ok(commands.includes('EXAMINE'))
    assert.ok(!commands.some((x) => ['DELE', 'STORE', 'EXPUNGE', 'SELECT'].includes(x)))
    await assert.rejects(receive({ ...box, protocol: 'pop3', password: 'bad' }, null, resolve))
  },
)
