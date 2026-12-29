import { intervals, reserved } from './workflow.mjs'
import { trackCycle, watchJob } from './pulse.mjs'
import { archiveAll } from './archive.mjs'
import {
  cms,
  enabled,
  platform,
  list,
  byId,
  edit,
  now,
  first,
  event,
  check,
  bound,
  exclusive,
  sql,
} from './cms.mjs'
import { nativeReceipt } from './mail-sync.mjs'
import { send, gmail, verify, mailbox, attachments, syncAll } from './mail.mjs'
import { triage, plan, makeDraft } from './agent.mjs'
import { submitWeb } from './browser.mjs'

import { messageDomain, preview } from './settings.mjs'
export async function active(c, l) {
  if ((await byId('people', c.creator))?.status !== 'active') return false
  const shelf = await bound('shelves', l.shelf, c)
  return [c, l, shelf].every((x) => x.status === 'running')
}
const costStatuses = reserved
export async function submit(c, l, a, actor) {
  check(!preview, 'Отправка отключена в локальном режиме', 409)
  check(['review', 'blocked'].includes(a.status), 'Эта версия уже обработана', 409)
  check(await active(c, l), 'Возобновите кампанию, коллекцию и лот перед отправкой', 409)
  check(
    (await enabled('worker')) && (await enabled(a.channel)),
    'Операция отключена администратором',
    409,
  )
  check(c.settings[a.channel], 'Канал выключен в настройках кампании', 409)
  if (a.channel === 'listing')
    check(
      (a.details.files || []).every((f) => l.details.publicImages?.includes(f)),
      'Проверьте разрешение на публикацию каждого фото',
      409,
    )
  const rows = await list('activity', { campaign: c.id, lot: l.id })
  check(
    !rows.some(
      (x) => x.target === a.target && ['declined', 'hold', 'sensitive'].includes(x.details.kind),
    ),
    'Проверьте предыдущий отказ или ограничения получателя',
    409,
  )
  check(
    !rows.some(
      (x) =>
        x.id !== a.id &&
        x.target.toLowerCase() === a.target.toLowerCase() &&
        costStatuses.includes(x.status) &&
        (!a.details.parent || a.details.parent === x.details.parent),
    ),
    'Контакт уже использован или ожидает сверки. Для продолжения ответьте в ветке.',
    409,
  )
  if (!a.details.parent)
    check(
      rows.filter((x) => costStatuses.includes(x.status)).length < c.settings.goal,
      'Достигнут лимит контактов. Измените цель кампании.',
      409,
    )
  await edit('activity', a.id, {
    status: 'queued',
    details: { ...a.details, actor, approvedAt: now(), error: null },
  })
  await schedule('dispatch', a.id).catch(() => console.warn('Dispatch pending', a.id))
}
async function processAction(id) {
  const original = await byId('activity', id)
  if (!original) return
  return exclusive('campaign:' + original.campaign, async () => {
    const a = await byId('activity', id)
    if (a?.status !== 'queued') return
    const c = await byId('campaigns', a.campaign)
    const l = await bound('lots', a.lot, c)
    if (
      !(await active(c, l)) ||
      !c.settings[a.channel] ||
      !(await enabled(a.channel)) ||
      !(await enabled('worker'))
    )
      return edit('activity', id, { status: 'review' })
    return watchJob(l, 'dispatch', async () => {
      let attempted = false,
        formClicked = false,
        formRejected = false
      const mark = async () => {
        check((await enabled('worker')) && (await enabled(a.channel)), 'Канал приостановлен', 409)
        await edit('activity', id, { status: 'sending', occurred: now() })
        attempted = true
      }
      try {
        let receipt, status
        if (a.channel === 'email') {
          const box = await mailbox(c)
          await verify(box)
          const files = await attachments(c, a.details.files)
          const parent = a.details.parent ? await bound('activity', a.details.parent, c) : null
          if (parent)
            check(
              parent.lot === l.id && parent.target === a.target && parent.details.mid,
              'Проверьте исходное письмо',
              400,
            )
          await mark()
          const result = await send(
            box,
            a.target,
            a.title,
            a.details.body,
            files,
            parent?.details.mid,
            a.identity,
          )
          status = 'sent'
          receipt = { mid: result.id, threadId: result.threadId }
        } else {
          if (a.channel === 'listing')
            check(
              (a.details.files || []).every((f) => l.details.publicImages?.includes(f)),
              'Фотография закрыта для публикации',
              409,
            )
          receipt = await submitWeb(c, l, a, mark, undefined, undefined, async () => {
            formClicked = true
            await edit('activity', id, { details: { ...a.details, kind: 'form_clicked', error: null } })
          })
          if (a.channel === 'listing') {
            status = receipt.proof ? 'live' : 'unknown'
            receipt.error = null
          } else if (receipt.rejected) {
            formRejected = true
            status = 'blocked'
            receipt = { kind: 'rejected', error: 'Сайт отклонил заявку. Она не засчитана.' }
          } else {
            status = 'submitted'
            receipt.error = null
          }
        }
        await edit('activity', id, { status, occurred: now(), details: { ...a.details, ...receipt } })
      } catch (error) {
        if (formClicked) {
          const current = await byId('activity', id)
          if (current.status !== 'sending') return
          return edit(
            'activity',
            id,
            formRejected
              ? {
                  status: 'blocked',
                  details: {
                    ...a.details,
                    kind: 'rejected',
                    error: 'Сайт отклонил заявку. Она не засчитана.',
                  },
                }
              : { status: 'submitted', details: { ...a.details, kind: 'no_receipt', error: null } },
          )
        }
        if (attempted && a.channel === 'form')
          return edit('activity', id, {
            status: 'unknown',
            details: {
              ...a.details,
              error: 'Не удалось установить, была ли нажата кнопка отправки. Повтора не будет.',
            },
          })
        await edit('activity', id, {
          status: attempted ? 'unknown' : 'blocked',
          details: {
            ...a.details,
            error:
              error.publicMessage ||
              (attempted
                ? 'Проверьте результат у получателя. Повтор остановлен.'
                : 'Проверьте сайт, обязательные поля и доступы'),
          },
        })
      }
    })
  })
}
export async function reconcile(a, c) {
  check(a.status === 'unknown' && a.channel === 'email', 'Автосверка доступна только для почты', 400)
  const box = await mailbox(c)
  const found = box.protocol
    ? await nativeReceipt(box, a)
    : await gmail(box, 'messages', {
        q: 'in:sent rfc822msgid:' + a.identity + '@' + messageDomain,
        maxResults: 2,
      })
  const m = found.messages?.[0]
  if (m && found.messages.length === 1)
    await edit('activity', a.id, {
      status: 'sent',
      details: { ...a.details, mid: m.id, threadId: m.threadId, error: null },
    })
  return !!m && found.messages.length === 1
}
export async function runResearch(l, manual = false) {
  if (!l) return
  check(l.status !== 'archived', 'Сначала верните вещь из архива.', 409)
  const c = await byId('campaigns', l.campaign)
  if (!manual && !(await active(c, l))) return
  const activities = await list('activity', { campaign: c.id, lot: l.id })
  if (!manual && activities.some((a) => ['review', 'queued'].includes(a.status))) return
  await edit('lots', l.id, { nextRun: new Date(Date.now() + 3600000).toISOString() })
  try {
    const flags = (await platform()).features
    const allowed = { ...c.settings }
    for (const k of ['email', 'form', 'listing']) if (flags?.[k] === false) allowed[k] = false
    if (!allowed.email && !allowed.form && !allowed.listing) return { finished: true }
    const result = await watchJob(l, 'discover', () => plan({ ...c, settings: allowed }, l, activities))
    if (c.settings.auto && !manual && (await active(c, l))) {
      for (const a of result.drafts || []) {
        if (
          a.channel !== 'listing' &&
          c.settings.sources.some((s) => [s.url, s.recipient].includes(a.target))
        ) {
          await submit(c, l, a, c.creator)
        }
      }
    }
    await edit('lots', l.id, {
      nextRun: new Date(Date.now() + (result.finished ? 86400000 : 4 * 3600000)).toISOString(),
    })
    return result
  } catch (e) {
    await event(c, l, 'system', 'blocked', 'Исследование отложено', '', {
      body: 'Сервис исследования недоступен. Следующая попытка через час.',
    })
    if (manual) throw e
  }
}
async function schedule(task, record) {
  await cms.jobs.queue({ task, input: { record }, queue: task })
}
export async function execute(task, id) {
  if (task === 'dispatch') return processAction(id)
  if (task === 'assess') {
    const a = await byId('activity', id)
    if (!a || a.status !== 'inbox' || a.details.legacy) return
    return exclusive('campaign:' + a.campaign, async () => {
      const c = await byId('campaigns', a.campaign)
      const message = await byId('activity', id)
      if (!message) return
      const l = await bound('lots', a.lot, c)
      const flags = (await platform()).features
      if (
        flags.worker === false ||
        flags.assistant === false ||
        flags.email === false ||
        !c.settings.email ||
        !(await active(c, l)) ||
        message.details.kind ||
        message.details.handledAt
      )
        return
      await watchJob(l, 'assess', () => triage(c, l, message))
    })
  }
  if (task !== 'discover') throw Error('Unknown task')
  const row = await byId('lots', id)
  if (!row) return
  await exclusive('campaign:' + row.campaign, async () => {
    const l = await byId('lots', id)
    if (
      l &&
      (!l.nextRun || Date.parse(l.nextRun) <= Date.now()) &&
      (await enabled('worker')) &&
      (await enabled('assistant'))
    )
      await runResearch(l)
  })
}
async function discover() {
  const cfg = (await platform()).features
  if (cfg?.worker === false || cfg?.assistant === false) return
  await exclusive('discovery', async () => {
    // Only one producer per database. Reload the lot inside the campaign lock.
    const { rows } =
      await sql.query(`select l.id from lots l join campaigns c on c.id=l.campaign_id join shelves s on l.shelf_id=s.id
      where c.status='running' and l.status='running' and s.status='running' and (l.next_run is null or l.next_run<=now())
      and not exists(select 1 from activity where lot_id=l.id and status in ('review','queued'))
      order by l.next_run nulls first,l.id limit 1`)
    if (rows.length) await schedule('discover', rows[0].id)
  })
  await cms.jobs.run({ queue: 'discover', limit: 1 })
}
export async function initWorker() {
  await sql.query(
    'create table if not exists mail_cursor(id text primary key,watermark integer,page text,started integer)',
  )
}
export async function bootWorker() {
  await initWorker()
  // Keep the first installation a single worker. Reconcile only interrupted sends.
  for (const a of await list('activity', { status: 'sending' }))
    await exclusive('campaign:' + a.campaign, async () => {
      const current = await byId('activity', a.id)
      if (current?.status !== 'sending') return
      if (current.channel === 'form' && current.details.kind === 'form_clicked')
        await edit('activity', a.id, {
          status: 'submitted',
          details: { ...current.details, kind: 'no_receipt', error: null },
        })
      else await edit('activity', a.id, { status: 'unknown' })
    })
  const cycle = async (fn) => {
    try {
      await trackCycle(fn.name, fn)
    } catch (e) {
      console.warn('Worker', fn.name, e.name, e.code || '')
    }
    setTimeout(() => cycle(fn), intervals[fn.name])
  }
  cycle(async function dispatch() {
    await cms.jobs.run({ queue: 'dispatch', limit: 3 })
  })
  cycle(async function recover() {
    // Outbox repair. No second external action is possible after the sending transition.
    const stale = await cms.find({
      collection: 'activity',
      depth: 0,
      joins: false,
      limit: 40,
      where: {
        status: { equals: 'queued' },
        updatedAt: { less_than: new Date(Date.now() - 600000).toISOString() },
      },
    })
    for (const a of stale.docs) await processAction(a.id)
  })
  cycle(discover)
  cycle(archiveAll)
  cycle(async function assess() {
    const flags = (await platform()).features
    if (!flags.worker || !flags.assistant || !flags.email) return
    const { rows } =
      await sql.query(`select a.id from activity a join campaigns c on c.id=a.campaign_id join lots l on l.id=a.lot_id join shelves s on l.shelf_id=s.id
      where a.status='inbox' and a.details_kind is null and a.details_handled_at is null and a.details_legacy is not true and c.settings_email
      and c.status='running' and l.status='running' and s.status='running' order by a.id limit 2`)
    for (const a of rows) await schedule('assess', a.id)
    await cms.jobs.run({ queue: 'assess', limit: 2 })
  })
  cycle(async function syncInbox() {
    if (!(await enabled('email'))) return
    await syncAll()
    for (const a of await list('activity', { status: 'unknown', channel: 'email' })) {
      if (Date.now() - Date.parse(a.occurred) < 86400000)
        await reconcile(a, await byId('campaigns', a.campaign))
    }
  })
}
