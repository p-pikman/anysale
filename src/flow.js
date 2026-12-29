import { day, plural } from './data'
export const steps = {
  campaign: ['Кампания на паузе', 'Новые поиски и отправки остановлены.'],
  owner: ['Владелец отключён', 'Администратор должен восстановить доступ владельца.'],
  worker: ['Обработка выключена', 'Фоновые задания отключены администратором.'],
  assistant: ['Агент выключен', 'Автопоиск отключён администратором.'],
  channels: ['Нет каналов', 'Включите доступный способ обращения в настройках.'],
  unavailable: ['Поиск задерживается', 'Не удалось подтвердить работу планировщика.'],
  lot: ['Вещь на паузе', 'Продолжить можно из карточки вещи.'],
  shelf: ['Коллекция на паузе', 'Откройте коллекцию в разделе «Мои вещи».'],
  sold: ['Продано', 'Продвижение завершено.'],
  archived: ['В архиве', 'Продвижение остановлено.'],
  goal: ['Цель достигнута', 'Новых обращений по плану нет. Можно продолжать переговоры.'],
  sending: ['Идёт отправка', 'Агент проверит результат. Не отправляйте повторно.'],
  queued: ['В очереди', 'Агент готовит отправку.'],
  discover: ['Ищу контакты', 'Проверяю источники и готовлю обращения.'],
  assess: ['Читаю ответ', 'Определяю, что хочет покупатель.'],
  ready: ['В очереди на поиск', 'Агент выбирает по одной вещи за цикл.'],
  review: ['Жду вашего решения', 'Одобрите, измените или отмените черновики для продолжения поиска.'],
  unknown: ['Лимит занят', 'Неподтверждённые попытки занимают оставшиеся места в лимите.'],
  scheduled: ['Поиск запланирован', ''],
  retry: ['Повторю поиск', ''],
}
export function nextStep(r) {
  if (r.stage === 'unknown')
    return (
      'До цели осталось ' +
      plural(r.goal - r.done, 'касание', 'касания', 'касаний') +
      '. Есть попытки без подтверждения. Повторно их не отправляю.'
    )
  if (r.stage === 'scheduled' || r.stage === 'retry')
    return (
      (r.stage === 'retry' ? 'Прошлая попытка не удалась. ' : '') +
      'Следующий поиск не раньше ' +
      day(r.due) +
      '.'
    )
  if (r.job && r.stage !== 'sending') return 'Начало · ' + day(r.job.started) + '. ' + steps[r.stage][1]
  return steps[r.stage]?.[1] || ''
}
export function overview(data) {
  const { config: c, lots } = data
  const working = lots.filter((x) => x.live)
  const affected = working.filter((x) => x.stage === 'unknown')
  const complete = lots.filter((x) => x.done >= x.goal)
  const review = working.filter((x) => x.stage === 'review')
  const active = working.filter((x) => x.job || ['queued', 'sending'].includes(x.stage))
  const upcoming = working
    .filter((x) => ['ready', 'scheduled', 'retry'].includes(x.stage))
    .sort((a, b) => new Date(a.due) - new Date(b.due))
  const info = { working, complete, affected, review, active, upcoming }
  const out = (title, body, tone = 'ok') => ({ ...info, title, body, tone })
  if (c.campaign !== 'running')
    return out(
      c.campaign === 'archived' ? 'Кампания в архиве' : 'Кампания на паузе',
      'Автопоиск и отправки остановлены. История и черновики сохранены.',
      'muted',
    )
  if (!c.owner || !c.worker) return out(...steps[c.owner ? 'worker' : 'owner'], 'warn')
  if (!working.length)
    return out(
      'Нет вещей в работе',
      'Добавьте вещь или возобновите продажу в карточке вещи и её коллекции.',
      'muted',
    )
  if (active.length)
    return out(
      'Агент выполняет задачи',
      'В работе сейчас · ' + active.length + '. Этап для каждой вещи указан ниже.',
    )
  if (upcoming.length) {
    const first = upcoming[0]
    return out(
      first.stage === 'ready' ? 'Вещи в очереди на поиск' : 'Следующий поиск · ' + day(first.due),
      first.title + ' · ' + nextStep(first),
    )
  }
  if (review.length)
    return out(
      'Нужно решение по черновикам',
      'Откройте черновики и решите, какие обращения отправить. Пока они ждут решения, новые контакты для этих вещей не подбираются.',
      'warn',
    )
  if (affected.length)
    return out(
      'Лимит обращений занят',
      'Ниже цели · ' +
        plural(affected.length, 'вещь', 'вещи', 'вещей') +
        '. Попытки без подтверждения занимают места в лимите. Для объявлений можно проверить публикацию, для писем — папку «Отправленные».',
      'muted',
    )
  if (working.every((x) => x.stage === 'goal'))
    return out(
      'План обращений выполнен',
      'Для всех активных вещей достигнут лимит. Дальше можно работать с ответами и отмечать продажи.',
    )
  const reason = steps[working.find((x) => x.stage !== 'goal')?.stage]
  return out(
    reason?.[0] || 'Проверяю очередь',
    reason?.[1] || 'Подробности по каждой вещи ниже.',
    'warn',
  )
}
export const clock = (t) =>
  new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
export function inboxText(mail) {
  const last = mail.success ? ' · последняя проверка ' + day(mail.success) : ''
  if (mail.state === 'ok') return 'Почта проверена в ' + clock(mail.success)
  return (
    {
      starting: 'Ожидаю первую проверку почты',
      active: 'Проверяю входящие',
      paging: 'Загружаю входящие по частям',
      empty: 'Пока нет переписки для отслеживания',
      missing: 'Почта не подключена',
      disabled: 'Проверка почты отключена',
      error: 'Не удалось проверить почту',
      late: 'Проверка почты задерживается',
    }[mail.state] + last
  )
}
