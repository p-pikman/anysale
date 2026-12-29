import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, lstatSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { createHash } from 'node:crypto'

const ignored = new Set([
  'node_modules',
  '.git',
  '.local',
  'dist',
  'coverage',
  'playwright-report',
  'test-results',
  '.env',
])
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (dir === '.' && ignored.has(entry.name)) return []
    const file = join(dir, entry.name)
    return entry.isDirectory() ? walk(file) : [file.replaceAll('\\', '/')]
  })
let files
try {
  files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .split('\0')
    .filter(Boolean)
} catch {
  files = walk('.')
}
const errors = []
const warn = (file, reason) => errors.push(file + ' — ' + reason)
for (const file of files) {
  if (!existsSync(file) || !lstatSync(file).isFile()) {
    warn(file, 'missing or not a regular file')
    continue
  }
  if (
    /^(node_modules|dist|\.local|\.test|uploads|data|media)\//.test(file) ||
    (/(^|\/)\.env($|\.)/.test(file) && file !== '.env.example') ||
    /\.(pem|pfx|key|log|bak|sqlite3?|dump|zip|tgz|env|eml|mbox|har)$/i.test(file) ||
    (/\.sql$/i.test(file) && file !== 'server/workers.sql')
  )
    warn(file, 'private or generated path')
  if (/^docs\/images\/[\w-]+\.(png|webp)$/.test(file)) continue
  const source = readFileSync(file, 'utf8')
  if (source.includes('\0')) warn(file, 'unexpected binary content')
  const patterns = [
    /-----BEGIN [\w ]*PRIVATE KEY-----/,
    /(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[a-zA-Z0-9_-]{24,}/,
    /\b\d{7,12}:[\w-]{32,}\b/,
    /(?:postgres(?:ql)?|https?):\/\/[^/\s:'"<>]+:[^/\s'"<>]+@/,
    /\b[A-Z0-9._%+-]+@(?:gmail\.com|yandex\.[a-z]+|hotmail\.com|outlook\.com)\b/i,
    /(?:[a-z]:\\users\\|\/home\/(?!(?:node|hindsight)\/)[^/\s]+\/|\.sslip\.io\b)/i,
  ]
  if (patterns.some((pattern) => pattern.test(source)))
    warn(file, 'possible credential or installation detail')
  if (file.endsWith('.md')) {
    for (const [, target] of source.matchAll(/\]\(([^ )#]+)(?:#[^ )]+)?\)/g)) {
      if (/^(https?:|mailto:)/.test(target)) continue
      const local = resolve(dirname(file), target)
      if (relative('.', local).startsWith('..') || !existsSync(local))
        warn(file, 'broken link ' + target)
    }
  }
  if (file.endsWith('.mjs') || file.endsWith('.js')) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
    } catch {
      warn(file, 'invalid JavaScript')
    }
  }
}
const env = parseEnv(readFileSync('.env.example', 'utf8'))
for (const key of [
  'PGPASSWORD',
  'PAYLOAD_SECRET',
  'VAULT_KEY',
  'OPENAI_API_KEY',
  'COMPOSIO_CONSUMER_KEY',
  'MAIL_PASSWORD',
  'SMTP_PASSWORD',
  'OPENCLAW_GATEWAY_TOKEN',
  'HINDSIGHT_API_KEY',
]) {
  if (env[key] !== '') warn('.env.example', 'missing or populated ' + key)
}
if (env.LOCAL_PREVIEW !== 'yes') warn('.env.example', 'must default to local preview')
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
for (const [name, pkg] of Object.entries(lock.packages)) {
  if (
    name &&
    !pkg.inBundle &&
    (!pkg.resolved?.startsWith('https://registry.npmjs.org/') || !pkg.integrity)
  )
    warn(name, 'unexpected package origin or missing integrity')
}
const license = readFileSync('LICENSE', 'utf8').replaceAll('\r\n', '\n')
if (
  createHash('sha256').update(license).digest('hex') !==
  'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'
)
  warn('LICENSE', 'expected the Apache-2.0 text')
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else
  console.log(
    'Checked ' + files.length + ' files, local links, license, dependencies and example settings.',
  )
