import { buckets, linkedFunnel } from './axioma/analytics-engine.js'
export function dateKey(d) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function range(days, today = new Date()) {
  if (!days) return {}
  const first = new Date(today)
  first.setDate(first.getDate() - days + 1)
  return { start: dateKey(first), end: dateKey(today) }
}
export const sum = (rows, key) => rows.reduce((n, x) => n + (x[key] ?? 0), 0)
export const total = (x) => x.emails + x.ads + x.forms
export const rate = (x) => (x.threads ? Math.round((100 * x.replied) / x.threads) + '%' : '—')
export const money = (cents, currency) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(cents / 100)
const dateLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const shortDate = (iso) => dateLabel.format(new Date(iso)).replace('.', '')
export const inPeriod = (date, { start, end }) => (!start || date >= start) && (!end || date <= end)
const dayNumber = (d) => Date.parse(d) / 86400000
const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10)
export function previous({ start, end }) {
  if (!start || !end) return null
  return { start: iso(2 * dayNumber(start) - dayNumber(end) - 1), end: iso(dayNumber(start) - 1) }
}
export function series(stats, period, grain = 'day') {
  if (!stats.length) return []
  const start = period.start || stats[0].day,
    end = period.end || stats.at(-1).day
  const bins = buckets(start, end, grain).map((b) => ({ ...b, touches: 0, inbound: 0 }))
  let i = 0
  for (const entry of stats) {
    while (i < bins.length && entry.day > bins[i].end) i++
    if (bins[i] && entry.day >= bins[i].start) {
      bins[i].touches += total(entry)
      bins[i].inbound += entry.replies
    }
  }
  return bins
}
export function summarize(data, period) {
  const result = {}
  for (const k of ['review', 'reply', 'unknown', 'blocked', 'threads', 'replied'])
    result[k] = sum(data.volume, k)
  for (const k of ['emails', 'ads', 'forms', 'replies']) result[k] = sum(data.stats, k)
  const byLot = new Map()
  for (const v of data.volume) byLot.set(v.lot, { ...v, touches: 0, inbound: 0 })
  for (const row of data.stats) {
    const v = byLot.get(row.lot)
    v.touches += total(row)
    v.inbound += row.replies
  }
  const sales = data.receipts.filter((r) => inPeriod(r.date, period))
  const currencies = new Map()
  for (const r of sales) {
    if (r.gross == null) continue
    if (!currencies.has(r.currency))
      currencies.set(r.currency, { currency: r.currency, gross: 0, cost: 0, count: 0, missing: 0 })
    const amounts = currencies.get(r.currency)
    amounts.count++
    amounts.gross += r.gross
    if (r.cost == null) amounts.missing++
    else amounts.cost += r.cost
  }
  return {
    ...result,
    byLot,
    sales,
    currencies: [...currencies.values()],
    missing: sales.filter((r) => r.gross == null).length,
    touches: total(result),
    silent: result.threads - result.replied,
    inbound: result.replies,
  }
}
// A sale has a date only, so position it after all replies recorded on the same day.
export function journey(data, period) {
  const events = []
  const push = (lot, type, timestamp) => {
    if (timestamp) events.push({ lot, type, timestamp, date: timestamp.slice(0, 10) })
  }
  for (const row of data.volume) {
    push(row.lot, 'start', row.first_touch)
    push(row.lot, 'reply', row.first_reply)
  }
  for (const sale of data.receipts) push(sale.lot, 'sold', sale.date + 'T23:59:59.999999Z')
  return linkedFunnel(
    events,
    period.start || '0001-01-01',
    period.end || '9999-12-31',
    ['start', 'reply', 'sold'],
    ['Первое касание', 'Получили ответ', 'Продали после ответа'],
    'lot',
  )
}
