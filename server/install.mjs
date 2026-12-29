import { Client } from 'pg'
import { readFile } from 'node:fs/promises'
import { pool } from './settings.mjs'

// Payload schema push is only enabled during the first import on an empty database.
export let installing = false

export async function install() {
  const client = new Client(pool)
  await client.connect()
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('anysale:install'))")
    const { rows } = await client.query(
      "SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace LIMIT 1",
    )
    if (rows.length) throw new Error('Installation requires an empty public schema. No changes made.')
    if (process.env.NODE_ENV === 'production')
      throw new Error('Bootstrap with NODE_ENV=development before starting production.')
    installing = true
    const { init } = await import('./cms.mjs')
    await client.query(await readFile(new URL('./workers.sql', import.meta.url), 'utf8'))
    await init()
  } finally {
    installing = false
    await client.end()
  }
}
