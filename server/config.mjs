import { credentials } from './mail-native.mjs'
import { stackSettings } from './stack.mjs'
import path from 'node:path'

export function readConfig(env) {
  function requireValue(key) {
    const value = env[key]?.trim()
    if (!value) throw new Error('Missing ' + key)
    return value
  }
  const owner = requireValue('OWNER_EMAIL').toLowerCase()
  const allowed = new Set([
    owner,
    ...(env.ALLOWED_EMAILS || '')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ])
  for (const address of allowed) {
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,30}$/.test(address))
      throw new Error('Invalid email in access list')
  }
  const origin = new URL(requireValue('ORIGIN'))
  if (!['yes', 'no'].includes(env.LOCAL_PREVIEW)) throw new Error('Set LOCAL_PREVIEW to yes or no')
  const preview = env.LOCAL_PREVIEW === 'yes'
  const test = env.NODE_ENV === 'test' && env.SALE_DB === 'anysale_test' && env.PGHOST === '127.0.0.1'
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== env.ORIGIN)
    throw new Error('ORIGIN must be an origin without a trailing slash')
  if (preview || test) {
    if (env.NODE_ENV === 'production' || !['127.0.0.1', 'localhost'].includes(origin.hostname))
      throw new Error('Local mode requires a loopback origin and non-production NODE_ENV')
  } else {
    if (origin.protocol !== 'https:') throw new Error('Configure an HTTPS origin')
  }
  const mailProvider =
    env.MAIL_PROVIDER || (env.COMPOSIO_CONSUMER_KEY && !env.MAIL_HOST ? 'composio' : 'native')
  if (!['native', 'composio'].includes(mailProvider)) throw Error('Invalid MAIL_PROVIDER')
  let systemMail = { address: owner }
  if (!preview && mailProvider === 'composio') systemMail.key = requireValue('COMPOSIO_CONSUMER_KEY')
  if (!preview && mailProvider === 'native') {
    const result = credentials.safeParse({
      host: requireValue('MAIL_HOST'),
      protocol: env.MAIL_PROTOCOL || 'imap',
      smtpHost: requireValue('SMTP_HOST'),
      smtpPort: Number(env.SMTP_PORT || 465),
      user: env.MAIL_USER || undefined,
      password: requireValue('MAIL_PASSWORD'),
      smtpUser: env.SMTP_USER || undefined,
      smtpPassword: env.SMTP_PASSWORD || undefined,
    })
    if (!result.success)
      throw Error('Check MAIL_PROTOCOL, MAIL_HOST, SMTP_HOST, SMTP_PORT and mail credentials')
    systemMail = { address: owner, ...result.data }
  }
  const secret = requireValue('PAYLOAD_SECRET')
  if (secret.length < 48) throw new Error('Use at least 48 characters for PAYLOAD_SECRET')
  if (!/^[0-9a-f]{64}$/i.test(requireValue('VAULT_KEY')) || env.VAULT_KEY === secret)
    throw new Error('Use a separate 32-byte hex VAULT_KEY')
  if (env.OPENAI_API_KEY?.trim()) requireValue('SALE_MODEL')
  const media = path.resolve(requireValue('MEDIA'))
  for (const dir of ['public', 'dist']) {
    const relative = path.relative(dir, media)
    if (
      !relative ||
      (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
    ) {
      throw new Error('MEDIA must be outside public and dist')
    }
  }
  if (secret !== env.PAYLOAD_SECRET || env.VAULT_KEY.trim() !== env.VAULT_KEY)
    throw new Error('Remove whitespace around secrets')
  const port = Number(env.PGPORT || '5432')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PGPORT')
  const pool = {
    host: requireValue('PGHOST'),
    port,
    database: requireValue('SALE_DB'),
    user: requireValue('PGUSER'),
    password: requireValue('PGPASSWORD'),
    max: 6,
  }
  const messageDomain = (env.MESSAGE_ID_DOMAIN || origin.hostname).toLowerCase()
  if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(messageDomain)) throw new Error('Invalid message domain')
  if (!['yes', 'no'].includes(env.ARCHIVE_OWNER_MAIL ?? 'no'))
    throw new Error('Invalid ARCHIVE_OWNER_MAIL')
  const archiveOwnerMail = !preview && env.ARCHIVE_OWNER_MAIL === 'yes'
  return {
    stack: stackSettings(env, preview),
    systemMail,
    owner,
    allowed,
    secret,
    pool,
    preview,
    messageDomain,
    archiveOwnerMail,
  }
}
