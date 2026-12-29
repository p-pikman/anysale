/* AXIOMA Analytics / public / adapted for anysale */
const DAY = 86_400_000
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const dateValue = (value) => Date.parse(value + 'T00:00:00Z')
const iso = (value) => new Date(value).toISOString().slice(0, 10)
const shift = (value, amount) => iso(dateValue(value) + amount * DAY)
const dayLabel = (value) =>
  `${Number(value.slice(8, 10))} ${MONTHS_SHORT[Number(value.slice(5, 7)) - 1]}`
const monday = (value) => shift(value, -((new Date(dateValue(value)).getUTCDay() + 6) % 7))
export function buckets(start, end, granularity) {
  const rows = []
  let cursor = start
  while (cursor <= end) {
    let finish = cursor
    if (granularity === 'week') finish = shift(monday(cursor), 6)
    else if (granularity === 'month') {
      const next = new Date(dateValue(cursor))
      next.setUTCMonth(next.getUTCMonth() + 1, 0)
      finish = iso(next.getTime())
    }
    if (finish > end) finish = end
    rows.push({
      start: cursor,
      end: finish,
      label: granularity === 'day' ? dayLabel(cursor) : `${dayLabel(cursor)} — ${dayLabel(finish)}`,
    })
    cursor = shift(finish, 1)
  }
  return rows
}

const group = (items, key) => {
  const groups = new Map()
  for (const item of items) {
    const value = key(item)
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value).push(item)
  }
  return groups
}

export function linkedFunnel(events, start, end, types, names, identity = 'journeyId') {
  const identities = group(
    events.filter((event) => types.includes(event.type) && event[identity]),
    (event) => event[identity],
  )
  const cohorts = types.map(() => [])
  for (const events of identities.values()) {
    const first = events
      .filter((event) => event.type === types[0])
      .map((event) => event.timestamp)
      .sort()[0]
    if (!first || first.slice(0, 10) < start || first.slice(0, 10) > end) continue
    let stage = 0,
      previous = null
    for (const event of [...events].sort((a, b) =>
      a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0,
    )) {
      if (event.date > end || stage >= types.length) continue
      if (event.type === types[stage] && (previous === null || event.timestamp > previous)) {
        cohorts[stage].push(event[identity])
        previous = event.timestamp
        stage++
      }
    }
  }
  return names.map((name, index) => ({ name, count: cohorts[index].length, ids: cohorts[index] }))
}
