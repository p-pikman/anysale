// An exact, private snapshot. Links always open current results with access checked again.
const count = (n, a, b, c) =>
  n + ' ' + (n % 100 >= 11 && n % 100 <= 14 ? c : n % 10 === 1 ? a : n % 10 >= 2 && n % 10 <= 4 ? b : c)
const label = (s) =>
  String(s)
    .replace(/[^\p{L}\d .·&'-]/gu, ' ')
    .trim()
    .slice(0, 55)
const stamp = (date) =>
  new Date(date).toLocaleString('ru-RU', {
    timeZone: 'Europe/Paris',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
export function greeting(visit, flow, tasks, id, advice = []) {
  const { lots, config } = flow
  if (!lots.length || config.campaign === 'archived') return
  const recent = visit.rows.find((x) => x.campaign === id) || {}
  const counts = {}
  for (const a of tasks) if (a.campaign === id) counts[a.bucket] = (counts[a.bucket] || 0) + a.n
  const first = !visit.since
  const dayAway = !first && Date.parse(visit.opened) - Date.parse(visit.since) >= 86400000
  const changes = []
  if (recent.sent) changes.push(count(recent.sent, 'отправка', 'отправки', 'отправок'))
  if (recent.replies) changes.push(count(recent.replies, 'новое письмо', 'новых письма', 'новых писем'))
  if (recent.drafts)
    changes.push(count(recent.drafts, 'новый черновик', 'новых черновика', 'новых черновиков'))
  const primary = counts.approve || counts.reply
  const pick = advice.find(
    (p) => p.campaign === id && (!visit.since || dayAway || Date.parse(p.at) > Date.parse(visit.since)),
  )
  if (
    !pick &&
    !dayAway &&
    !primary &&
    !changes.length &&
    !(first && (counts.confirm || counts.fix || config.campaign === 'running'))
  )
    return
  const parts = ['**Сводка · ' + stamp(visit.opened) + '**']
  const range = first ? 'За последние сутки' : 'С вашего визита ' + stamp(visit.since)
  parts.push(
    'Здравствуйте! ' +
      range +
      (changes.length
        ? ' — ' + changes.join(', ') + '.'
        : ' новых отправок, писем и черновиков не было.'),
  )
  const link = (key, title, lot) =>
    '[' + title + '](/tasks?bucket=' + key + '&campaign=' + id + (lot ? '&lot=' + lot : '') + ')'
  const active = lots.filter((l) => l.live)
  const waiting = active.filter(
    (l) => l.stage === 'unknown' && tasks.some((t) => t.bucket === 'confirm' && t.lot === l.id),
  )
  const full = active.filter((l) => l.done >= config.goal)
  if (config.campaign === 'paused') parts.push('Кампания на паузе.')
  else if (active.length)
    parts.push(
      'Вещей с выполненным планом обращений — **' + full.length + ' из ' + active.length + '**.',
    )
  const forms = lots.reduce((n, x) => n + (x.withoutReceipt || 0), 0)
  if (forms)
    parts.push(
      'За всё время засчитано заявок без прямого подтверждения сайта — ' +
        forms +
        '. Проверять их не нужно.',
    )
  const main = []
  for (const [key, title] of [
    ['approve', 'Выбрать, что отправить'],
    ['reply', 'Посмотреть письма покупателей'],
  ]) {
    if (counts[key]) main.push(link(key, title + ' · ' + counts[key]))
  }
  if (main.length) parts.push(main.join('\n'))
  else if (!pick) parts.push('Сейчас от вас ничего не требуется.')
  if (pick) {
    const l = lots.find((l) => l.id === pick.lot)
    if (l)
      parts.push(
        '**Следующий шаг**\n[' +
          label((l.code || '') + ' · ' + l.title) +
          '](/lots/' +
          l.id +
          ') ' +
          pick.plan.step.replace(/[<>*\[\]_`]/g, ' '),
      )
  }
  if (waiting.length) {
    const same = waiting.every((x) => x.done === waiting[0].done)
    const group = waiting
      .slice(0, 4)
      .map((x) =>
        link(
          'confirm',
          label(x.code || 'L' + String(x.id).padStart(3, '0')) + (x.title ? ' · ' + label(x.title) : ''),
          x.id,
        ),
      )
    parts.push(
      'Попытки без подтверждения занимают места в лимите. Я их не повторяю.' +
        (same ? ' Подтверждено ' + waiting[0].done + ' из ' + config.goal + ' по каждой вещи.' : '') +
        '\n' +
        group.join('\n') +
        (waiting.length > 4 ? '  ' + link('confirm', 'Все вещи') : ''),
    )
  }
  const extra = []
  if (counts.confirm)
    extra.push(
      link(
        'confirm',
        (tasks.some((t) => t.bucket === 'confirm' && t.channel === 'email')
          ? 'Проверить отправки'
          : 'Проверить объявления') +
          ' · ' +
          counts.confirm,
      ),
    )
  if (counts.fix) extra.push(link('fix', 'Не отправлено · ' + counts.fix))
  if (extra.length) parts.push('По желанию\n' + extra.join('\n'))
  parts.push('[Ход кампании](/campaigns/' + id + '/monitor)')
  return parts.join('\n\n')
}
