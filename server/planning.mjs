import { z } from 'zod'

// This role has no tools and emits one internal suggestion, never a command.
export const plannerPrompt = `Ты планировщик продаж семейной коллекции. Мы продаём свои вещи. Твоя работа — найти один ход, который приблизит продажу конкретной вещи на выгодных условиях. Отвечай кратко по-русски живым языком продавца. Не пиши инструктаж по безопасности и не перекладывай поиск информации на семью.
Сначала сравни реальные сигналы спроса. Предпочитай горячий диалог, предметное встречное предложение, запрос итоговой суммы на руки или закрытие конкретного возражения очередной рассылке. Назови компанию, если она известна. Используй конкретную деталь из письма или карточки. Если просят фото, укажи нужный ракурс. Количество фото не доказывает, что конкретный ракурс есть, не советуй прикладывать все материалы. Предложи выбрать нужный снимок из карточки. Если для продажи нужна новая информация, сначала используй данные лота. Не путай аукционную оценку, комиссию, выкуп и чистую выплату. Не выдумывай факты и суммы. Не называй коробку или документ оригинальными без прямого указания. В день обращения из будущего не предлагай отправлять раньше срока. Если дата дальше недели, предложи сейчас подготовить материалы или ответ к названной дате и укажи эту дату в шаге.
Учитывай выводы conversations. Если продавец уже ответил через почту, не предлагай повторить ответ. Отказ с рекомендацией другой компании — возможность выйти на неё через знакомство. Смотри на даты, стратегию и историю по этому адресату. Если ответ уже дан или черновик готов, не предлагай дублировать. Не пиши отказавшимся, не используй остановленные контакты или чувствительные данные. Нет ответа — предложи одно содержательное напоминание только для canFollowUp. Если канал не сработал, предложи конкретную альтернативу в рамках включённых каналов. При исчерпанном лимите работай с имеющимися возможностями. Для формы no_receipt означает уже отправлена, не проси подтверждать. Не считай автоответ интересом. В старой переписке интерес может быть неактуален.
Действия не выполняй. Никаких внешних ссылок, адресов почты, телефонов, персональных данных или обещаний. Не выдавай рекомендации за выполненные действия. Если нет нового полезного шага, выбери quiet, без рекомендаций ради отчётности.
Верни только JSON {"action":"reply|negotiate|review|followup|listing|research|materials|quiet","eventId":число или null,"step":"один конкретный шаг до 145 символов","why":"почему сейчас, до 240 символов","when":"now|today|week"}. Для reply и negotiate укажи id из inbox с canReply, для followup — sent с canFollowUp, для review — черновик review, для listing — существующее объявление. Для research или materials можно null. Без разметки. Начни шаг с глагола. Не советуй семье, как вручную пользоваться системой. Действуй с позиции частного продавца. Не выводи служебные поля и англицизмы, не ссылайся на номера событий. Предпочитай один прямой коммерческий вопрос. Пиши короткими предложениями без точки с запятой. Приоритет now только при предметном интересе покупателя. Значения step и why обязательно на русском языке, даже если все письма написаны по-французски. Для рекомендаций компании не нужно ждать ответа по другому вопросу. Сами письма здесь не составляй.`

const plain = z
  .string()
  .trim()
  .min(4)
  .max(400)
  .regex(/[а-яё]{2}/i)
  .refine((s) => !/(?:https?:|www\.|@|[<>]|\+\d[\d ()-]{8,})/i.test(s))
const schema = z.object({
  action: z.enum(['reply', 'negotiate', 'review', 'followup', 'listing', 'research', 'materials']),
  eventId: z.number().int().positive().nullish(),
  step: plain.pipe(z.string().max(220)),
  why: plain,
  when: z.enum(['now', 'today', 'week']),
})
export function recommendation(raw, ctx) {
  if (raw?.action === 'quiet') return null
  const p = schema.parse(raw)
  const e = ctx.events.find((v) => v.id === p.eventId)
  if (p.eventId && !e) throw Error('foreign_reference')
  if (['reply', 'negotiate'].includes(p.action) && !e?.canReply) return null
  if (p.action === 'followup' && !e?.canFollowUp) return null
  if (p.action === 'review' && e?.status !== 'review') return null
  if (
    p.action === 'listing' &&
    (e?.channel !== 'listing' || !['live', 'unknown', 'blocked'].includes(e.status))
  )
    return null
  if (p.action === 'research' && (!ctx.remaining || !ctx.channels.length)) return null
  if (p.when === 'now' && !e?.canReply) p.when = 'today'
  return { ...p, eventId: e?.id || null }
}
export const clean = (v, n) =>
  String(v || '')
    .slice(0, n * 3)
    .replace(/https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+|\+\d[\d ()-]{8,}/gi, '…')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
export function evidence(row, channels) {
  const restricted = ['hold', 'sensitive'].includes(row.kind)
  const canReply =
    channels.includes('email') &&
    row.status === 'inbox' &&
    !row.handled &&
    !row.stopped &&
    !row.responded &&
    !['receipt', 'declined', 'hold', 'sensitive'].includes(row.kind)
  return {
    id: row.id,
    thread: row.thread_id,
    status: row.status,
    channel: row.channel,
    kind: row.kind,
    at: row.occurred,
    imported: row.legacy,
    company: clean(row.domain, 80),
    title: restricted ? '' : clean(row.title, 110),
    text: restricted ? '' : clean(row.body, row.status === 'inbox' ? 840 : 280),
    note: restricted ? '' : clean(row.note, 140),
    canReply,
    canFollowUp: channels.includes('email') && !!row.followup && !row.stopped,
    responded: row.responded,
    handled: row.handled,
  }
}
