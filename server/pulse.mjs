import { intervals } from './workflow.mjs'

// Single process worker. Never present pre-restart observations as live signals.
const cycles = new Map(),
  jobs = new Map(),
  inboxes = new Map()
const begin = () => Date.now()
export async function trackCycle(name, fn) {
  const cycle = { ...cycles.get(name), started: begin(), running: true, next: null }
  cycles.set(name, cycle)
  try {
    await fn()
    cycle.success = begin()
    cycle.failed = false
  } catch (e) {
    cycle.failed = true
    throw e
  } finally {
    cycle.running = false
    cycle.next = begin() + intervals[name]
  }
}
export function pulse(name, now = Date.now()) {
  const record = cycles.get(name)
  if (!record) return { state: 'starting', interval: intervals[name] }
  const stale = record.running
    ? now - record.started > Math.max(300000, intervals[name] * 2)
    : now > record.next + 60000
  return {
    state: stale ? 'late' : record.failed ? 'error' : record.running ? 'active' : 'ok',
    interval: intervals[name],
    next: record.next,
    success: record.success || null,
  }
}
export async function watchJob(lot, task, fn) {
  const key = lot.campaign + ':' + lot.id
  const state = { task, started: begin() }
  jobs.set(key, state)
  try {
    return await fn()
  } finally {
    if (jobs.get(key) === state) jobs.delete(key)
  }
}
export const currentJob = (campaign, id) => jobs.get(campaign + ':' + id) || null
export async function watchInbox(id, fn) {
  const record = { ...inboxes.get(id), started: begin(), state: 'active' }
  inboxes.set(id, record)
  try {
    const result = await fn()
    record.state = result === 'empty' ? 'empty' : result === 'paging' ? 'paging' : 'ok'
    if (record.state !== 'empty') record.success = begin()
    return result
  } catch (e) {
    record.state = 'error'
    throw e
  }
}
export function inboxPulse(id) {
  const record = inboxes.get(id)
  if (!record) return { state: 'starting' }
  return {
    ...record,
    state: Date.now() - record.started > intervals.syncInbox * 3 ? 'late' : record.state,
  }
}
