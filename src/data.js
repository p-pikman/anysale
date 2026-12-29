export async function api(route, body) {
  const file = body instanceof FormData
  const r = await fetch('/api/' + route, {
    method: body ? 'POST' : 'GET',
    headers: file ? {} : { 'Content-Type': 'application/json' },
    body: body ? (file ? body : JSON.stringify(body)) : undefined,
  })
  if (r.status === 401 && route !== 'me') location.reload()
  const data = await r.json().catch(() => ({ error: 'Сервер временно недоступен' }))
  if (!r.ok) throw Object.assign(Error(data.error), { status: r.status })
  return data
}
export const code = (l) => l?.details.code || 'L' + String(l?.id).padStart(3, '0')
export const img = (id) => '/api/files/' + id
export const day = (d) =>
  new Date(d).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
export const status = {
  inbox: 'Ответ',
  analysis: 'Анализ',
  submitted: 'Заявка отправлена',
  sent: 'Отправлено',
  live: 'Размещено',
  unknown: 'Нет подтверждения',
  review: 'Ждёт одобрения',
  sending: 'Отправка',
  queued: 'В очереди',
  outdated: 'Устарело',
  blocked: 'Не отправлено',
  cancelled: 'Отменено',
  running: 'В работе',
  paused: 'Пауза',
  archived: 'В архиве',
  change: 'Изменение',
  sold: 'Продано',
  expired: 'Срок истёк',
  active: 'Активен',
  disabled: 'Отключён',
}
export const channel = { email: 'Письма', form: 'Формы', listing: 'Объявления', system: 'События' }
export const kinds = {
  sensitive: 'Будьте осторожны',
  hold: 'Контакт остановлен',
  declined: 'Отказ',
  amount: 'Указана сумма',
  review: 'Нужно прочитать',
  photos: 'Просят фото',
  receipt: 'Автоответ',
  question: 'Задали вопрос',
}
export const sent = ['sent', 'submitted', 'live']
export const categories = [
  'Часы',
  'Ювелирные украшения',
  'Автомобили',
  'Искусство',
  'Электроника',
  'Мебель',
  'Одежда',
  'Коллекционирование',
  'Недвижимость',
  'Книги',
  'Спорт',
]
export const initial = {
  campaigns: [],
  lots: [],
  shelves: [],
  accounts: [],
  families: [],
  stats: [],
  tasks: [],
}
export const blank = { activity: [], files: [], dialog: [], accounts: [] }
export const attention = (a) => a.status === 'review' || (a.status === 'inbox' && !a.details.handledAt)
export const counter = (stats, filter) =>
  stats.filter((s) => filter.includes(s.status)).reduce((acc, r) => acc + r.n, 0)
export async function upload(id, files) {
  const refs = []
  for (const file of files) {
    const data = new FormData()
    data.append('file', file)
    refs.push(await api('files/' + id, data))
  }
  return refs
}
export const plural = (n, one, few, many) =>
  n +
  ' ' +
  (n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many)
export const itemsLabel = (n) => plural(n, 'вещь', 'вещи', 'вещей')
export const touches = (n) => plural(n, 'касание', 'касания', 'касаний')
export const answers = (n) => plural(n, 'ответ', 'ответа', 'ответов')
export function statusOf(a) {
  if (a.channel === 'form' && a.status === 'submitted' && (a.details?.kind || a.kind) === 'no_receipt')
    return 'Отправлена без подтверждения сайта'
  if (a.channel === 'form' && a.status === 'unknown') return 'Отправка прервана'
  if (a.channel === 'listing' && a.status === 'unknown') return 'Проверить публикацию'
  return status[a.status] || a.status
}
