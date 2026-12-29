// The scheduler, submission guard and monitor use the same definitions.
export const delivered = ['sent', 'submitted', 'live']
export const reserved = [...delivered, 'sending', 'queued', 'unknown']
export const planned = [...reserved, 'review']
export const intervals = {
  discover: 60000,
  dispatch: 8000,
  assess: 120000,
  syncInbox: 180000,
  recover: 180000,
  archiveAll: 300000,
}

export function progress(row, config, now = Date.now()) {
  const { campaign, owner, worker, assistant, channels, goal } = config
  const { status, shelf, due, job, tally } = row
  const count = (group) => group.reduce((n, k) => n + (tally[k] || 0), 0)
  const done = count(delivered)
  const remaining = Math.max(0, goal - count(planned))
  const live = campaign === 'running' && status === 'running' && shelf === 'running' && worker && owner
  let stage
  if (status === 'sold') stage = 'sold'
  else if (status === 'archived' || shelf === 'archived' || campaign === 'archived') stage = 'archived'
  else if (campaign !== 'running') stage = 'campaign'
  else if (status !== 'running') stage = 'lot'
  else if (shelf !== 'running') stage = 'shelf'
  else if (!owner) stage = 'owner'
  else if (!worker) stage = 'worker'
  else if (tally.sending || job?.task === 'dispatch') stage = 'sending'
  else if (job) stage = job.task
  else if (tally.queued) stage = 'queued'
  else if (tally.review) stage = 'review'
  else if (done >= goal) stage = 'goal'
  else if (!remaining) stage = 'unknown'
  else if (!assistant) stage = 'assistant'
  else if (!channels.length) stage = 'channels'
  else if (config.unhealthy) stage = 'unavailable'
  else if (!due || Date.parse(due) <= now) stage = 'ready'
  else if (row.searchError) stage = 'retry'
  else stage = 'scheduled'
  return { ...row, stage, live, done, remaining, goal, credited: Math.min(goal, done) }
}
