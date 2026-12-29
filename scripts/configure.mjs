import { readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'

const template = await readFile(new URL('../.env.example', import.meta.url), 'utf8')
const config = template
  .replace(
    /^HINDSIGHT_NAMESPACE=anysale$/m,
    'HINDSIGHT_NAMESPACE=anysale-' + randomBytes(6).toString('hex'),
  )
  .replace(
    /^(PGPASSWORD|PAYLOAD_SECRET|VAULT_KEY|OPENCLAW_GATEWAY_TOKEN|HINDSIGHT_API_KEY)=(?=\r?$)/gm,
    (_, key) => key + '=' + randomBytes(32).toString('hex'),
  )
try {
  await writeFile(new URL('../.env', import.meta.url), config, { flag: 'wx', mode: 0o600 })
  console.log('Created .env for local preview. Keep it private.')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.log('Existing .env left unchanged.')
}
