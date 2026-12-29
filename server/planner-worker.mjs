import { sql } from './cms.mjs'
import { tickBrief } from './conversations.mjs'
import { tickPlanner } from './planner.mjs'
import { setTimeout as delay } from 'node:timers/promises'

import { drainMemory } from './memory.mjs'
import { stack, preview } from './settings.mjs'
if (preview) throw new Error('Planner disabled in local preview')
const stop = new AbortController()
process.once('SIGTERM', () => stop.abort())
process.once('SIGINT', () => stop.abort())
// A slow memory model must never block the planner or the HTTP process.
async function memoryLoop() {
  while (!stop.signal.aborted) {
    let state = 'retry'
    try {
      state = await drainMemory()
    } catch {}
    await delay(state === 'retry' ? 60000 : ['idle', 'off'].includes(state) ? 20000 : 2000, null, {
      signal: stop.signal,
    }).catch(() => {})
  }
}
if (stack.memory) void memoryLoop()
let cleanup = 0,
  nextBrief = 0,
  failures = 0
while (!stop.signal.aborted) {
  let sleep = 10000
  try {
    if (Date.now() > cleanup) {
      await sql.query("DELETE FROM sales_plan_calls WHERE started<now()-interval '25 hours'")
      await sql.query("DELETE FROM sales_brief_calls WHERE started<now()-interval '25 hours'")
      cleanup = Date.now() + 3600000
    }
    const result = await tickPlanner()
    if (!['idle', 'off'].includes(result)) console.log('planner', result)
    if (result === 'retry') sleep = 60000
    if (result === 'idle' && Date.now() >= nextBrief) {
      const recap = await tickBrief()
      if (!['idle', 'off'].includes(recap)) console.log('conversation', recap)
      failures = recap === 'retry' ? failures + 1 : 0
      nextBrief = Date.now() + (failures ? Math.min(600000, 60000 * failures) : 20000)
    }
  } catch (e) {
    console.warn('planner cycle', e.code || e.name)
    sleep = 60000
  }
  await delay(sleep, null, { signal: stop.signal }).catch(() => {})
}
process.exit(0)
