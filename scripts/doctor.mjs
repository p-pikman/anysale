import { Client } from 'pg'
import { readConfig } from '../server/config.mjs'
import { receive, smtp } from '../server/mail-native.mjs'
import { access } from 'node:fs/promises'
import { constants } from 'node:fs'

let settings
try {
  settings = readConfig(process.env)
} catch (error) {
  console.error('Configuration:', error.message)
  process.exit(1)
}
const { pool, preview, systemMail, stack } = settings
async function check(label, run) {
  try {
    await run()
    console.log('OK  ', label)
  } catch {
    console.error('FAIL', label)
    process.exitCode = 1
  }
}
async function get(url, key) {
  const r = await fetch(url, {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  await r.body?.cancel()
  if (!r.ok) throw Error()
}
await check('PostgreSQL connection and base schema', async () => {
  const client = new Client({ ...pool, connectionTimeoutMillis: 8000 })
  try {
    await client.connect()
    await client.query('SELECT 1 FROM activity, vault LIMIT 0')
  } finally {
    await client.end()
  }
})
await check('Built application', () => access('dist/index.html', constants.R_OK))
if (preview) console.log('Local preview. External checks skipped.')
else {
  if (systemMail.protocol) {
    await check(systemMail.protocol.toUpperCase() + ' login', () => receive(systemMail))
    await check('SMTP login', () => smtp(systemMail))
  } else console.log('Legacy mailbox. Verify the connection at application startup.')
  if (stack.claw)
    await check('OpenClaw models', () => get(new URL('/v1/models', stack.builtin.endpoint), stack.key))
  if (stack.memory)
    await check('Hindsight health', () => get(stack.memory.origin + '/health', stack.memory.key))
  if (!process.env.OPENAI_API_KEY?.trim() && stack.claw)
    console.log('No built-in web search key. Supply sources or assign a research adapter.')
}
