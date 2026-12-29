import { install } from './install.mjs'

try {
  await install()
  const { cms, sql } = await import('./cms.mjs')
  await sql.end()
  await cms.destroy()
  console.log('anysale database initialized.')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
process.exit(process.exitCode || 0)
