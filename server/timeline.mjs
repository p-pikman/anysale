const states = { paused: 'Пауза', running: 'Запуск', sold: 'Вещь продана', archived: 'В архиве' }
const actions = {
  sent: 'Письмо отправлено',
  submitted: 'Заявка отправлена',
  live: 'Объявление опубликовано',
  inbox: 'Новый ответ',
  review: 'Решите, отправлять ли черновик',
  queued: 'Одобрено к отправке',
  blocked: 'Отправить не удалось',
  unknown: 'Узнайте, дошло ли обращение',
  analysis: 'Анализ агента',
  expired: 'Срок истёк',
  cancelled: 'Отменено',
  outdated: 'Черновик устарел',
}
const id = (x) => x?.id || x || null
export function describe(slug, d, prev, op) {
  const fresh = op === 'create'
  const common = {
    identity: [slug, d.id, op, fresh ? 'initial' : d.updatedAt].join(':'),
    occurred: fresh ? d.createdAt : new Date().toISOString(),
    kind: slug,
    campaign: id(d.campaign),
    highlight: false,
    caption: d.title || '',
  }
  if (slug === 'activity') {
    if (d.status === 'sending' || d.status === 'change') return
    const resolved = d.details?.handledAt && !prev?.details?.handledAt
    const noted = d.details?.note !== prev?.details?.note
    const linkChanged = d.channel === 'listing' && d.details?.url !== prev?.details?.url
    const outcome =
      d.channel === 'form' && d.status === 'submitted' && d.details?.kind === 'no_receipt'
        ? 'Заявка отправлена без подтверждения сайта'
        : d.channel === 'form' && d.status === 'unknown'
          ? 'Отправка прервана'
          : d.channel === 'listing' && d.status === 'unknown'
            ? 'Появилось ли объявление?'
            : actions[d.status]
    if (!fresh && d.status === prev?.status && !resolved && !noted && !linkChanged) return
    return {
      ...common,
      lot: id(d.lot),
      activity: d.id,
      kind: d.channel,
      occurred: fresh ? d.occurred : common.occurred,
      title:
        fresh && d.status === 'sent' && ['gmail-external', 'mail-external'].includes(d.details?.source)
          ? 'Отправлено из почтового клиента'
          : resolved
            ? d.status === 'inbox'
              ? 'Письмо разобрано'
              : actions[d.status]
            : !fresh && noted
              ? 'Добавлена заметка'
              : !fresh && linkChanged && d.status === prev?.status
                ? 'Обновлена ссылка на объявление'
                : outcome || 'Изменение',
      caption: [d.title, d.target].filter(Boolean).join(' · ').slice(0, 320),
      highlight: !resolved && ['live', 'inbox', 'unknown', 'review', 'blocked'].includes(d.status),
    }
  }
  if (slug === 'families')
    return {
      ...common,
      family: d.id,
      title: fresh ? 'Создана семья' : 'Изменён состав или название семьи',
      highlight: !fresh,
    }
  if (slug === 'vault') {
    if (d.kind === 'agent') return
    return {
      ...common,
      person: common.campaign ? null : id(d.person),
      title:
        op === 'delete'
          ? 'Доступ отключён'
          : d.kind === 'mail'
            ? 'Почта подключена'
            : 'Доступ к площадке обновлён',
      caption: d.address,
    }
  }
  if (slug === 'mailstore') {
    if (!fresh || d.restricted || d.activity) return
    return {
      ...common,
      person: id(d.person),
      mail: d.id,
      kind: 'mail',
      title: d.direction === 'sent' ? 'Исходящее письмо' : 'Входящее письмо',
      occurred: d.occurred,
      caption: d.subject || 'Без темы',
    }
  }
  if (slug === 'mediafiles') return { ...common, title: 'Загружен файл', caption: d.name }
  if (slug === 'dialog') {
    if (d.role !== 'assistant' || d.message?.startsWith('**Сводка · ')) return
    return {
      ...common,
      campaign: null,
      person: id(d.person),
      title: 'Агент ответил в чате',
      caption: 'Личный диалог',
    }
  }
  if (slug === 'agents') return
  const label = { campaigns: 'Кампания', shelves: 'Коллекция', lots: 'Вещь' }[slug]
  if (!label) return
  if (slug === 'campaigns') common.campaign = d.id
  if (slug === 'lots') {
    common.lot = d.id
    if (
      !fresh &&
      prev?.nextRun !== d.nextRun &&
      ['title', 'status', 'category', 'shelf', 'strategy', 'details', 'media'].every(
        (k) => JSON.stringify(prev?.[k]) === JSON.stringify(d[k]),
      )
    )
      return
  }
  const changed = !fresh && d.status !== prev?.status
  if (slug === 'lots' && changed && prev.status === 'archived')
    return { ...common, title: 'Вещь возвращена из архива' }
  return {
    ...common,
    title: fresh
      ? label + ' добавлена'
      : changed
        ? d.status === 'sold'
          ? states.sold
          : label + ' · ' + states[d.status]
        : label + ' обновлена',
    highlight: changed,
  }
}
export async function recordChange({ doc, previousDoc, collection, operation, req }) {
  const data = describe(collection.slug, doc, previousDoc, operation)
  if (data) await req.payload.create({ collection: 'stream', depth: 0, req, data, overrideAccess: true })
  return doc
}
