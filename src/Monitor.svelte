<script>
  import More from './More.svelte'
  import { tick } from 'svelte'
  import {
    Activity,
    CirclePause,
    Play,
    Settings2,
    RefreshCw,
    ChevronRight,
    Search,
    Mail,
    FileCheck2,
    Send,
    Inbox,
    CircleCheck,
    CircleHelp,
    ArrowUpRight,
    ChevronDown,
    Clock3,
    CircleAlert,
  } from '@lucide/svelte'
  import { statusOf, api, day, code, channel, status, plural } from './data'
  import { steps, overview, nextStep, inboxText, clock } from './flow'
  import { taskUrl } from './actions'
  import NextSteps from './NextSteps.svelte'
  import TaskBoard from './TaskBoard.svelte'
  let { base, c, follow, navigate, toggle, busy, refresh } = $props()
  let snapshot = $state(null),
    error = $state(''),
    loading = $state(false),
    group = $state('all'),
    manual = $state(0),
    table = $state(),
    tasks = $state()
  const summary = $derived(snapshot && overview(snapshot))
  const config = $derived(snapshot?.config)
  const sum = (key) => snapshot.lots.reduce((n, r) => n + (r.tally[key] || 0), 0)
  const waiting = $derived(snapshot?.lots.filter((r) => ['unknown', 'review'].includes(r.stage)) || [])
  const shown = $derived(
    !snapshot
      ? []
      : group === 'attention'
        ? waiting
        : group === 'goal'
          ? summary.complete
          : group === 'search'
            ? summary.upcoming
            : snapshot.lots,
  )
  const progress = $derived(snapshot?.lots.reduce((n, r) => n + r.credited, 0) || 0)
  const total = $derived((config?.goal || 0) * (snapshot?.lots.length || 0))
  const units = (n, a, b, c) => plural(n, a, b, c).split(' ').slice(1).join(' ')
  const workflow = $derived(
    snapshot
      ? [
          [
            Search,
            'Поиск',
            snapshot.lots.filter((r) => ['ready', 'retry', 'scheduled', 'discover'].includes(r.stage))
              .length,
            'в плане',
            'search',
          ],
          [
            FileCheck2,
            'Решение',
            sum('review'),
            units(sum('review'), 'черновик', 'черновика', 'черновиков'),
            'approve',
          ],
          [Send, 'Отправка', sum('sending') + sum('queued'), 'в очереди и в пути', 'dispatch'],
          [
            Inbox,
            'Ответы',
            sum('inbox'),
            units(sum('inbox'), 'письмо', 'письма', 'писем') + ' за всё время',
            'inbox',
          ],
        ]
      : [],
  )
  const jobs = [
    ['discover', 'Поиск'],
    ['dispatch', 'Отправка'],
    ['assess', 'Разбор писем'],
    ['syncInbox', 'Входящие'],
  ]
  const notes = {
    starting: 'Первый запуск',
    late: 'Задержка',
    error: 'Ошибка последнего цикла',
    active: 'Выполняется',
    ok: 'Работает',
  }
  const delayed = $derived(
    snapshot && jobs.some(([k]) => ['late', 'error'].includes(snapshot.loops[k].state)),
  )
  let seq = 0
  $effect(() => {
    const id = c.id
    base.tasks
    manual
    let live = true,
      fetching = false
    async function read() {
      if (fetching || document.hidden || !live) return
      const index = ++seq
      fetching = true
      loading = true
      try {
        const data = await api('campaigns/' + id + '/monitor')
        if (index === seq && live) {
          snapshot = data
          error = ''
        }
      } catch (e) {
        if (live) error = e.message
      } finally {
        fetching = false
        if (live) loading = false
      }
    }
    read()
    const timer = setInterval(read, 12000)
    document.addEventListener('visibilitychange', read)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
    }
  })
  async function go(key) {
    if (key === 'approve' && sum('review')) {
      tasks?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return
    }
    if (['inbox', 'dispatch'].includes(key)) {
      navigate('log', key)
      return
    }
    group =
      key === 'search' && summary.upcoming.length ? 'search' : key === 'attention' ? 'attention' : 'all'
    await tick()
    table?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  function statusLine(r) {
    if (r.stage === 'unknown') return 'Посмотреть отправки'
    if (r.stage === 'review') return 'Посмотреть черновики'
    return 'Открыть вещь'
  }
</script>

<div class="monitor">
  <div class="heading">
    <div><h1>{c.title}</h1></div>
    <div class="actions">
      <More title="Действия кампании" compact>
        <button
          aria-label="Обновить статус"
          disabled={loading || busy}
          onclick={() => {
            manual++
            refresh()
          }}
        >
          <RefreshCw />Обновить статус
        </button>
        <button onclick={() => navigate('settings')}><Settings2 />Каналы продаж</button>
        <button onclick={() => navigate('log')}><Inbox />Переписка</button>
      </More>
      <button class="btn" disabled={busy} onclick={() => toggle('campaigns', c)}>
        {#if c.status === 'running'}<CirclePause />Пауза{:else}<Play />Запустить{/if}
      </button>
    </div>
  </div>
  {#if error}<div class="notice">
      <CircleAlert size={18} />{error}
      {snapshot ? 'Ниже показаны последние полученные данные.' : ''}
    </div>{/if}
  {#if snapshot}
    <section class="sheet overview">
      <div class="top">
        <div class="intro">
          <div class="line">
            <span class={'status ' + config.campaign}>
              {config.campaign === 'running' ? 'Кампания включена' : status[config.campaign]}
            </span>
            <small>{config.auto ? 'Частичная автоотправка' : 'Отправка с вашего одобрения'}</small>
          </div>
          <h2>{summary.title}</h2>
          <p>{summary.body}</p>
        </div>
        <div class="goal-card">
          <small>Цель · {plural(config.goal, 'касание', 'касания', 'касаний')} на вещь</small>
          <div class="score">
            {summary.complete.length} из {snapshot.lots.length} <span>достигли цели</span>
          </div>
          <div class="track"><span style:width={(100 * progress) / (total || 1) + '%'}></span></div>
          {const sent = $derived(snapshot.lots.reduce((n, r) => n + r.done, 0))}
          <small>Засчитано {progress} из {total}{sent !== progress ? ' · всего ' + sent : ''}</small>
        </div>
      </div>
      {#if delayed || !config.worker || ['late', 'error', 'missing'].includes(snapshot.mail.state)}
        <div class="line warn alert-status">
          <CircleAlert size={16} />{!config.worker
            ? 'Фоновые задачи выключены'
            : delayed
              ? 'Есть задержка или ошибка'
              : inboxText(snapshot.mail)}
        </div>
      {/if}
      <details class="process">
        <summary>Как работает кампания <ChevronDown size={16} /></summary>
        <small>Обновлено в {clock(snapshot.now)}</small>
        <div class="workflow-grid">
          {#each workflow as [Icon, label, n, unit, key], i}
            <button onclick={() => go(key)}>
              <span class="line"><span class="ic"><Icon size={17} /></span>{i + 1}. {label}</span>
              <span class="unit"><b>{n}</b>{unit}</span>
            </button>
          {/each}
        </div>
        <div class="signals">
          <span class={['line', { warn: delayed }]}>
            <Activity size={16} />{delayed
              ? 'Есть задержка или ошибка'
              : !config.worker
                ? 'Фоновые задачи выключены'
                : snapshot.loops.discover.success
                  ? 'Служба поиска на связи'
                  : 'Запуск поиска'}
          </span>
          <span class={['line', { warn: ['late', 'error', 'missing'].includes(snapshot.mail.state) }]}>
            <Mail size={16} />{inboxText(snapshot.mail)}
          </span>
        </div>

        <p class="channels">
          Включены · {config.channels.map((key) => channel[key]).join(' · ') || 'нет доступных каналов'}
        </p>
        <div class="rules">
          <ol>
            <li>
              <b>Поиск.</b> Когда наступает срок, агент берёт одну вещь за цикл. За один поиск он готовит до
              четырёх обращений. Следующий поиск обычно через 4 часа, после ошибки — через час.
            </li>
            <li>
              <b>Решение.</b>
              {config.auto
                ? 'Только новые письма и формы по адресам из настроек могут уйти автоматически. Объявления и остальные черновики ждут вашего решения.'
                : 'Вы проверяете каждое письмо, заявку и объявление до отправки.'} Пока есть черновик или отправка
              в очереди, поиск для этой вещи ждёт.
            </li>
            <li>
              <b>Отправка.</b> В цель входят отправленные письма, поданные заявки и размещённые объявления.
              Заявки засчитываются и без подтверждения сайта. Если результат публикации неизвестен, место в
              лимите сохраняется. Лишние касания одной вещи не заменяют недостающие у другой.
            </li>
            <li>
              <b>Ответы.</b> Агент проверяет почту и разбирает новые ответы по активным вещам, если включены
              почта и агент. После достижения цели поиск останавливается. Продажу отмечаете вы в карточке вещи.
            </li>
          </ol>
          <div>
            <b>Циклы фоновой службы</b>
            {#each jobs as [key, title]}
              {const p = $derived(snapshot.loops[key])}
              <div class="signal-row">
                {title} · {notes[p.state]}<small>
                  Пауза между циклами {p.interval / 1000} сек. {p.success
                    ? 'Последний успешный цикл в ' + clock(p.success)
                    : ''}
                </small>
              </div>
            {/each}
            <small>
              Служба проверяет очередь, даже когда нет работы. Время цикла не гарантирует отправку.
            </small>
          </div>
        </div>
      </details>
    </section>
    <div bind:this={tasks} class="task-wrap">
      <TaskBoard {base} {follow} campaign={c.id} />
    </div>
    <NextSteps {base} {follow} campaign={c.id} planning={snapshot.planning} />
    <section class="sheet lots-panel" bind:this={table}>
      <div class="spread">
        <h2>Что дальше по вещам</h2>
        <button class="linkish" onclick={() => navigate('items')}>
          Мои вещи <ArrowUpRight size={15} />
        </button>
      </div>
      <div class="pills">
        {#each [['all', 'Все', snapshot.lots.length], ['attention', 'Черновики и проверки', waiting.length], ['search', 'Ждут поиска', summary.upcoming.length], ['goal', 'Цель достигнута', summary.complete.length]] as [key, name, n]}
          <button aria-pressed={group === key} onclick={() => (group = key)}>{name} · {n}</button>
        {/each}
      </div>
      {#each shown as r (r.id)}
        <div class="lot-row">
          <div class="name">
            <a href={'/lots/' + r.id}>
              <small>{r.code || 'L' + String(r.id).padStart(3, '0')}</small><b>{r.title}</b>
            </a>
            <div class="progress-label">
              <div class="track"><span style:width={(100 * r.credited) / r.goal + '%'}></span></div>
              {r.done} / {r.goal}
            </div>
          </div>
          <div>
            <b
              class={['line', { warn: ['unknown', 'review', 'retry', 'unavailable'].includes(r.stage) }]}
            >
              {#if r.stage === 'goal'}<CircleCheck
                  size={16}
                />{:else if ['unknown', 'review'].includes(r.stage)}<CircleHelp
                  size={16}
                />{:else}<Clock3 size={15} />{/if}
              {steps[r.stage]?.[0]}
            </b>
            <p>{nextStep(r)}</p>
            {#if r.last_id}
              <button class="last-event" onclick={() => follow({ activity: r.last_id })}>
                {day(r.last_at)} · {statusOf({
                  channel: r.last_channel,
                  status: r.last_state,
                  kind: r.last_kind,
                }) || 'Событие'}
                <ChevronRight size={12} />
              </button>
            {/if}
            {#if r.withoutReceipt}<small>
                В том числе без подтверждения сайта · {plural(
                  r.withoutReceipt,
                  'заявка',
                  'заявки',
                  'заявок',
                )}
              </small>{/if}
          </div>
          <div class="row-actions">
            <a
              class="linkish"
              href={r.stage === 'unknown' || r.stage === 'review'
                ? taskUrl(r.stage === 'unknown' ? 'confirm' : 'approve', c.id, r.id)
                : '/lots/' + r.id}
            >
              {statusLine(r)}
              <ChevronRight size={15} />
            </a>
            {#if r.tally.unknown && r.stage !== 'unknown'}<a href={taskUrl('confirm', c.id, r.id)}>
                Без подтверждения · {r.tally.unknown}
              </a>{/if}
            {#if r.tally.blocked}<a href={taskUrl('fix', c.id, r.id)}>
                Не отправлено · {r.tally.blocked}
              </a>{/if}
          </div>
        </div>
      {:else}<p class="empty">В этой группе нет вещей.</p>{/each}
    </section>
    <button class="linkish" onclick={() => navigate('log')}>
      Вся переписка и события <ChevronRight size={15} />
    </button>
  {:else if !error}<span class="loading loading-spinner"></span>{/if}
</div>

<style>
  .monitor {
    container-type: inline-size;
  }
  .overview,
  .lots-panel {
    padding: 23px;
    margin-bottom: 18px;
  }
  .top {
    display: grid;
    grid-template-columns: 1.75fr 1fr;
    gap: 26px;
    align-items: center;
  }
  .line,
  .signals,
  .progress-label,
  .spread,
  .pills,
  summary,
  .unit {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .line,
  .signals,
  .spread,
  .pills {
    flex-wrap: wrap;
  }
  .spread,
  .signals {
    justify-content: space-between;
  }
  h2 {
    font-size: 20px;
  }
  .intro h2 {
    font-size: 24px;
    margin: 12px 0 7px;
    letter-spacing: -0.03em;
  }
  p {
    font-size: 14px;
    color: #51616d;
  }
  .goal-card {
    padding: 18px;
    background: linear-gradient(120deg, #e1f7ed, #effbf4);
    border: 1px solid #d5efdf;
    border-radius: 15px;
  }
  .goal-card small {
    color: #375f4b;
  }
  .score span {
    font-size: 13px;
    font-weight: 650;
    letter-spacing: 0;
  }
  .score {
    font-size: 31px;
    letter-spacing: -0.05em;
    color: #145539;
    font-weight: 780;
  }
  .track {
    border-radius: 8px;
    height: 7px;
    flex: 1;
    background: #e6eeea;
    overflow: hidden;
  }
  .track span {
    display: block;
    background: #46be83;
    border-radius: 8px;
    height: 100%;
  }
  .goal-card .track {
    margin: 8px 0;
    background: #cbe6d6;
  }
  .workflow-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    margin: 20px 0 16px;
    gap: 12px;
  }
  .workflow-grid button {
    padding: 14px;
    text-align: left;
    border: 1px solid var(--line);
    border-radius: 14px;
    font-weight: 700;
    font-size: 14px;
  }
  .workflow-grid button:hover {
    border-color: #86d3ac;
    background: #f7fcfa;
  }
  .workflow-grid .ic {
    width: 29px;
    height: 29px;
    border-radius: 9px;
  }
  .unit {
    color: var(--muted);
    font-weight: 550;
    font-size: 12px;
    line-height: 1.3;
    margin-top: 8px;
  }
  .unit b {
    font-size: 23px;
  }
  .signals {
    font-size: 13px;
    font-weight: 650;
    color: var(--green);
  }
  .line.warn {
    color: #956418;
  }
  details {
    margin-top: 14px;
    padding-top: 14px;
    border-top: 1px solid var(--line);
    font-size: 14px;
  }
  summary {
    font-weight: 720;
    justify-content: space-between;
  }
  details[open] summary :global(svg) {
    transform: rotate(180deg);
  }
  .channels {
    margin-top: 12px;
  }
  .rules {
    display: grid;
    grid-template-columns: 1.6fr 1fr;
    gap: 22px;
    padding-top: 14px;
  }
  ol {
    display: grid;
    gap: 10px;
    color: #51616d;
    line-height: 1.6;
  }
  .signal-row {
    margin: 9px 0;
    padding-top: 8px;
    border-top: 1px solid var(--line);
  }
  .task-wrap,
  .lots-panel {
    scroll-margin: 88px;
  }
  .pills {
    margin: 16px 0;
  }
  .pills button {
    border-radius: 10px;
    font-size: 13px;
    color: #536373;
    background: #f4f6f7;
    padding: 8px 12px;
    font-weight: 650;
  }
  .pills button[aria-pressed='true'] {
    color: var(--green);
    background: var(--mint);
  }
  .lot-row {
    display: grid;
    grid-template-columns: 1.1fr 1.65fr minmax(140px, 0.85fr);
    border-top: 1px solid var(--line);
    padding: 17px 0;
    gap: 22px;
    align-items: center;
  }
  .lot-row:last-child {
    padding-bottom: 0;
  }
  .lot-row b.line {
    font-size: 14px;
    display: block;
  }
  .lot-row b.line :global(svg) {
    display: inline;
    margin-right: 5px;
    vertical-align: -3px;
  }
  .lot-row p {
    font-size: 13px;
    margin-top: 5px;
  }
  .lot-row a:hover {
    text-decoration: underline;
  }
  .row-actions {
    display: grid;
    gap: 6px;
    color: #61707b;
    font-size: 12px;
    justify-items: start;
  }
  .row-actions .linkish {
    font-size: 13px;
  }
  .progress-label {
    max-width: 215px;
    font-size: 12px;
    font-weight: 700;
    margin-top: 8px;
  }
  .last-event {
    display: inline-flex;
    align-items: center;
    color: var(--muted);
    gap: 3px;
    margin-top: 5px;
    font-size: 12px;
    text-align: left;
  }
  .alert-status {
    margin-top: 12px;
    font-size: 14px;
  }
  .process[open] summary {
    margin-bottom: 10px;
  }
  .heading > div:first-child {
    min-width: 0;
    flex: 1;
  }
  .heading {
    flex-wrap: nowrap;
    gap: 10px;
  }
  .heading .actions {
    flex-wrap: nowrap;
  }
  @container (max-width:580px) {
    .heading h1 {
      font-size: 21px;
    }
  }
  @container (max-width:335px) {
    .heading {
      flex-wrap: wrap;
    }
  }
  @container (max-width:750px) {
    .workflow-grid {
      grid-template-columns: 1fr 1fr;
      gap: 9px;
    }
    .top,
    .lot-row,
    .rules {
      grid-template-columns: 1fr;
      gap: 14px;
    }
    .overview,
    .lots-panel {
      padding: 15px;
    }
    .workflow-grid button {
      padding: 11px;
      font-size: 13px;
    }
    .intro h2 {
      font-size: 21px;
    }
    .lot-row {
      gap: 10px;
    }
    .row-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .row-actions .linkish {
      width: 100%;
    }
    .progress-label {
      max-width: 100%;
    }
    .pills button {
      font-size: 12px;
      padding: 8px;
    }
    .unit b {
      font-size: 20px;
    }
    .goal-card {
      padding: 13px;
    }
    .score {
      font-size: 26px;
    }
    .signals span {
      display: block;
    }
    .signals :global(svg) {
      display: inline;
      vertical-align: -3px;
      margin-right: 5px;
    }
    h2 {
      font-size: 18px;
    }
    .workflow-grid .ic {
      width: 24px;
      height: 24px;
    }
  }
</style>
