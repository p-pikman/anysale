import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readConfig } from '../server/config.mjs'

const settings = {
  OWNER_EMAIL: 'Owner@example.org',
  ORIGIN: 'https://sale.example.org',
  PGHOST: '127.0.0.1',
  PGUSER: 'example',
  PGPASSWORD: 'fixture',
  SALE_DB: 'example',
  LOCAL_PREVIEW: 'no',
  MEDIA: './media',
  MAIL_PROVIDER: 'composio',
  AGENT_PROVIDER: 'openai',
  MEMORY_PROVIDER: 'off',
  COMPOSIO_CONSUMER_KEY: 'test-only',
  PAYLOAD_SECRET: randomBytes(32).toString('hex'),
  VAULT_KEY: randomBytes(32).toString('hex'),
}
const read = (overrides) => readConfig({ ...settings, ...overrides })

test('login and message identity follow the installation', () => {
  const { allowed, owner, messageDomain } = read({})
  assert.equal(owner, 'owner@example.org')
  assert.deepEqual([...allowed], [owner])
  assert.equal(messageDomain, 'sale.example.org')
  assert.equal(read({ MESSAGE_ID_DOMAIN: 'mail.example.org' }).messageDomain, 'mail.example.org')
  assert.throws(() => read({ MESSAGE_ID_DOMAIN: 'invalid\r\ncc: bad' }))
  assert.throws(() => read({ ALLOWED_EMAILS: '*' }))
  assert.ok(
    read({ ALLOWED_EMAILS: ' user@example.org, USER@example.org ' }).allowed.has('user@example.org'),
  )
})

test('invalid keys, unsafe settings and missing configuration fail at startup', () => {
  for (const bad of [
    { VAULT_KEY: 'x'.repeat(64) },
    { VAULT_KEY: settings.PAYLOAD_SECRET },
    { PAYLOAD_SECRET: '' },
    { PGPORT: '0' },
    { PGPASSWORD: '' },
    { MEDIA: 'dist/private' },
    { MEDIA: 'public' },
    { LOCAL_PREVIEW: 'true' },
    { COMPOSIO_CONSUMER_KEY: '' },
    { ORIGIN: 'http://sale.example.org' },
    { ORIGIN: 'https://sale.example.org/path' },
    { OPENAI_API_KEY: 'test-only', SALE_MODEL: '' },
  ])
    assert.throws(() => read(bad))
})

test('the owner archive requires explicit consent on a connected installation', () => {
  assert.equal(read({}).archiveOwnerMail, false)
  assert.equal(read({ ARCHIVE_OWNER_MAIL: 'yes' }).archiveOwnerMail, true)
  assert.throws(() => read({ ARCHIVE_OWNER_MAIL: 'all' }))
  assert.equal(
    read({ ARCHIVE_OWNER_MAIL: 'yes', LOCAL_PREVIEW: 'yes', ORIGIN: 'http://localhost:5221' })
      .archiveOwnerMail,
    false,
  )
})

test('local codes require a loopback origin outside production', () => {
  const local = { LOCAL_PREVIEW: 'yes', ORIGIN: 'http://127.0.0.1:5221', COMPOSIO_CONSUMER_KEY: '' }
  assert.equal(read(local).preview, true)
  assert.throws(() => read({ ...local, ORIGIN: 'http://localhost.example.org' }))
  assert.throws(() => read({ ...local, NODE_ENV: 'production' }))
})

test('fresh connected installs default to native mail, OpenClaw and isolated Hindsight', () => {
  const env = {
    MAIL_PROVIDER: undefined,
    COMPOSIO_CONSUMER_KEY: undefined,
    MAIL_PROTOCOL: 'imap',
    MAIL_HOST: 'mail.example.org',
    MAIL_PASSWORD: 'test-only',
    SMTP_HOST: 'mail.example.org',
    SMTP_PORT: '587',
    AGENT_PROVIDER: undefined,
    MEMORY_PROVIDER: undefined,
    OPENCLAW_GATEWAY_TOKEN: 'test-only',
    HINDSIGHT_API_KEY: 'test-memory',
  }
  const config = read(env)
  assert.equal(config.systemMail.protocol, 'imap')
  assert.equal(config.systemMail.smtpPort, 587)
  assert.equal(config.stack.builtin.title, 'OpenClaw')
  assert.ok(config.stack.memory)
  assert.equal(read({ ...env, MEMORY_PROVIDER: 'off' }).stack.memory, null)
  assert.equal(read({ ...env, MAIL_PROTOCOL: 'pop3' }).systemMail.protocol, 'pop3')
  for (const bad of [
    { MAIL_PASSWORD: '' },
    { SMTP_PORT: '25' },
    { MAIL_HOST: '127.0.0.1' },
    { HINDSIGHT_API_KEY: '' },
    { OPENCLAW_URL: 'http://remote.example.org' },
    { HINDSIGHT_URL: 'https://example.org/path' },
    { OPENCLAW_GATEWAY_TOKEN: '' },
  ])
    assert.throws(() => read({ ...env, ...bad }))
  const preview = read({ ...env, LOCAL_PREVIEW: 'yes', ORIGIN: 'http://localhost:5221' })
  assert.equal(preview.stack.memory, null)
  assert.equal(preview.stack.builtin.enabled, false)
  assert.equal(preview.systemMail.password, undefined)
})
