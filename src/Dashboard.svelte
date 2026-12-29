<script>
  import { statusOf } from './data'
  import './axioma/controls.css'
  import { openDatePicker, openMultiSelect, closeControlsModal } from './axioma/controls'
  import { downloadCsv } from './axioma/report-export'
  import { onDestroy, tick } from 'svelte'
  import {
    ArrowUpRight,
    ChevronRight,
    X,
    Inbox,
    Send,
    MessagesSquare,
    BadgeCheck,
    Mail,
    FileText,
    Store,
    Clock3,
    CircleHelp,
    MessageCircle,
    CalendarDays,
    Download,
    CircleAlert,
    Package,
    Search,
    SlidersHorizontal,
  } from '@lucide/svelte'
  import { api, code, day, img, itemsLabel, status } from './data'
  import {
    dateKey,
    range,
    journey,
    previous,
    shortDate,
    summarize,
    series,
    money,
    rate,
  } from './analytics'
  let { base, follow, navigate, oncampaign } = $props()
  let view = $state('summary'),
    expanded = $state(false)
  let campaign = $state(0),
    shelf = $state(0),
    days = $state(30),
    today = $state(dateKey(new Date()))
  let custom = $state(null),
    chosen = $state([]),
    grain = $state('day'),
    before = $state(null),
    chartError = $state('')
  let data = $state(null),
    error = $state(''),
    query = $state(''),
    stage = $state('all'),
    order = $state('touches')
  let dialog,
    results = $state(null),
    part = $state(''),
    current = $state(1),
    failure = $state(''),
    windowDays = $state({})
  let request = 0
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const period = $derived(custom || range(days, new Date(today + 'T12:00:00')))
  const prev = $derived(previous(period))
  const params = $derived({
    zone,
    ...(chosen.length ? { lots: chosen.join(',') } : {}),
    ...(campaign ? { campaign } : {}),
    ...(campaign && shelf ? { shelf } : {}),
    ...period,
  })
  const shelves = $derived(base.shelves.filter((s) => s.campaign === campaign))
  const allowed = $derived(
    base.lots.filter((l) => (!campaign || l.campaign === campaign) && (!shelf || l.shelf === shelf)),
  )
  const lots = $derived(allowed.filter((l) => !chosen.length || chosen.includes(l.id)))
  const report = $derived(data ? summarize(data, period) : null)
  const funnel = $derived(data ? journey(data, period) : [])
  const bins = $derived(data ? series(data.stats, period, grain) : [])
  const labels = {
    touches: 'Касания',
    inbound: 'Входящие письма',
    replied: 'Цепочки с ответом',
    silent: 'Цепочки без ответа',
    review: 'Одобрить отправку',
    reply: 'Прочитать письма',
    unknown: 'Без подтверждения',
    blocked: 'Не отправлено',
    emails: 'Отправленные письма',
    forms: 'Отправленные заявки',
    ads: 'Объявления',
  }
  const channels = [
    ['emails', Mail, 'Письма'],
    ['forms', FileText, 'Заявки'],
    ['ads', Store, 'Объявления'],
  ]
  const tasks = [
    ['reply', MessageCircle],
    ['review', Clock3],
    ['unknown', CircleHelp],
    ['blocked', CircleAlert],
  ]
  const cards = $derived(
    report
      ? [
          ['touches', Send, 'Касания', report.touches, 'Письма, заявки и объявления'],
          ['inbound', Inbox, 'Входящие', report.inbound, 'Писем за период'],
          [
            'replied',
            MessagesSquare,
            'Отклик',
            rate(report),
            report.threads
              ? report.replied + ' из ' + report.threads + ' цепочек'
              : 'Нет исходящих цепочек',
          ],
          [
            'sales',
            BadgeCheck,
            'Продано',
            report.sales.length,
            report.missing ? 'Без суммы · ' + report.missing : 'Вещей за период',
          ],
        ]
      : [],
  )
  const overview = $derived(
    lots.map((l) => {
      const c = base.campaigns.find((c) => c.id === l.campaign)
      const s = base.shelves.find((s) => s.id === l.shelf)
      const state =
        l.status !== 'running'
          ? l.status
          : [s, c].some((x) => x?.status === 'archived')
            ? 'archived'
            : [s, c].some((x) => x?.status === 'paused')
              ? 'paused'
              : 'running'
      const v = report?.byLot.get(l.id)
      return {
        l,
        c,
        state,
        total: v?.total || 0,
        touches: v?.touches || 0,
        inbound: v?.inbound || 0,
        rate: rate(v || {}),
        sale: report?.sales.find((r) => r.lot === l.id),
      }
    }),
  )
  const shown = $derived(
    overview
      .filter(
        (r) =>
          (stage === 'all' ||
            (stage.startsWith('step')
              ? funnel[+stage.slice(4)]?.ids.includes(r.l.id)
              : stage === 'sales'
                ? r.sale
                : stage === 'quiet'
                  ? r.touches && !r.inbound
                  : r.state === stage)) &&
          [code(r.l), r.l.title, r.l.category, r.c?.title]
            .join(' ')
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      )
      .sort((a, b) => (order === 'name' ? a.l.title.localeCompare(b.l.title) : b[order] - a[order])),
  )
  let table = $state(null),
    chart = $state(null)
  const dayString = (d) => d.split('-').reverse().join('.')
  function dates() {
    openDatePicker({
      ...period,
      max: today,
      min: '2000-01-01',
      onApply: ({ start, end, preset }) => {
        days = { '7d': 7, '30d': 30, '90d': 90, year: 365 }[preset] ?? -1
        custom = days < 0 ? { start, end } : null
        grain = Date.parse(end) - Date.parse(start) > 100 * 86400000 ? 'month' : 'day'
      },
    })
  }
  function selectLots() {
    openMultiSelect({
      title: 'Вещи в отчёте',
      items: allowed.map((l) => ({
        id: l.id,
        label: code(l) + ' · ' + l.title,
        description: l.category,
      })),
      selected: chosen,
      onApply: (ids) => (chosen = ids.map(Number)),
    })
  }
  $effect(() => {
    const target = chart,
      rows = bins
    if (!target || !rows.length) return
    let dispose,
      active = true
    import('./axioma/charts')
      .then(({ mountSalesTrend }) => {
        if (active)
          dispose = mountSalesTrend(target, rows, (type, b) =>
            drill(type, 1, { start: b.start, end: b.end }),
          )
      })
      .catch(() => {
        if (active) chartError = 'График недоступен. Данные можно скачать в CSV.'
      })
    return () => {
      active = false
      dispose?.()
    }
  })
  onDestroy(closeControlsModal)
  function exportRows() {
    downloadCsv(
      [
        [
          'Начало',
          'Конец',
          'Кампания',
          'Код',
          'Вещь',
          'Состояние',
          'Касания',
          'Входящие',
          'Цепочек',
          'С ответом',
          'Отклик',
          'Касания за всё время',
          'Цель',
          'Дата продажи',
          'Валюта',
          'Сумма',
          'Расходы',
          'На руки',
        ],
        ...shown.map((r) => [
          period.start || '',
          period.end || today,
          r.c?.title,
          code(r.l),
          r.l.title,
          status[r.state],
          r.touches,
          r.inbound,
          report.byLot.get(r.l.id)?.threads || 0,
          report.byLot.get(r.l.id)?.replied || 0,
          r.rate,
          r.total,
          r.c?.settings.goal,
          r.sale?.date,
          r.sale?.currency,
          r.sale?.gross == null ? '' : r.sale.gross / 100,
          r.sale?.cost == null ? '' : r.sale.cost / 100,
          r.sale?.cost == null ? '' : (r.sale.gross - r.sale.cost) / 100,
        ]),
      ],
      'anysale-' + (period.start || 'all') + '-' + (period.end || today),
    )
  }
  function delta(k) {
    if (!before) return ''
    if (k === 'replied' && (!before.threads || !report.threads)) return ''
    const v =
      k === 'sales'
        ? report.sales.length - before.sales.length
        : k === 'replied'
          ? parseInt(rate(report)) - parseInt(rate(before))
          : report[k] - before[k]
    return (v > 0 ? '+' : '') + v + (k === 'replied' ? ' п. п.' : '')
  }
  $effect(() => {
    const key = new URLSearchParams(params)
    const older = prev && new URLSearchParams({ ...params, ...prev })
    let live = true
    data = null
    before = null
    error = ''
    async function refresh() {
      today = dateKey(new Date())
      try {
        const [r, p] = await Promise.all([api('dashboard?' + key), older && api('dashboard?' + older)])
        if (live) {
          data = r
          before = p ? summarize(p, prev) : null
          error = ''
        }
      } catch (e) {
        if (live) {
          error = e.message
          data = null
        }
      }
    }
    refresh()
    const timer = setInterval(refresh, 30000)
    return () => {
      live = false
      clearInterval(timer)
    }
  })
  $effect(() => {
    if (campaign && !base.campaigns.some((c) => c.id === campaign)) {
      campaign = 0
      shelf = 0
      chosen = []
    } else if (shelf && !shelves.some((s) => s.id === shelf)) shelf = 0
  })
  async function toTable(value) {
    view = 'items'
    stage = value
    query = ''
    await tick()
    table?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  async function drill(key, page = 1, bounds = {}) {
    if (key === 'sales') return toTable('sales')
    const id = ++request
    part = key
    current = page
    failure = ''
    results = null
    windowDays = bounds
    if (!dialog.open) dialog.showModal()
    try {
      const answer = await api(
        'dashboard?' + new URLSearchParams({ ...params, ...bounds, part: key, page }),
      )
      if (id === request) results = answer
    } catch (e) {
      if (id === request) failure = e.message
    }
    dialog.scrollTop = 0
  }
  function openEvent(a) {
    dialog.close()
    follow({ activity: a.id })
  }
  const legend = (b) => shortDate(b.start) + (b.end !== b.start ? ' – ' + shortDate(b.end) : '')
</script>

<div id="modal-root"></div>
<div class="board">
  <div class="top">
    <h1>Обзор продаж</h1>
    <small>
      {itemsLabel(lots.length)} · в работе {overview.filter((x) => x.state === 'running').length}
    </small>
  </div>
  <div class="scope">
    <button class="btn" onclick={dates}>
      <CalendarDays />{period.start
        ? dayString(period.start) + ' – ' + dayString(period.end)
        : 'Всё время'}
    </button>
    <button
      class="btn scope-toggle"
      aria-label="Фильтры отчёта"
      aria-expanded={expanded}
      onclick={() => (expanded = !expanded)}
    >
      <SlidersHorizontal />Фильтры
    </button>
    {#if !expanded && (campaign || shelf || chosen.length)}
      <button
        class="filter-clear"
        title="Сбросить фильтры"
        onclick={() => {
          campaign = 0
          shelf = 0
          chosen = []
        }}
      >
        {[
          base.campaigns.find((x) => x.id === campaign)?.title,
          shelves.find((x) => x.id === shelf)?.title,
          chosen.length ? itemsLabel(chosen.length) : '',
        ]
          .filter(Boolean)
          .join(' · ')}<X size={14} />
      </button>
    {/if}
    {#if expanded}
      <div class="period">
        {#each [7, 30, 90, 0] as n}
          <button
            aria-pressed={days === n}
            onclick={() => {
              days = n
              custom = null
              grain = n === 0 ? 'month' : n === 90 ? 'week' : 'day'
            }}
          >
            {n ? n + ' дней' : 'Всё время'}
          </button>
        {/each}
      </div>
      <select
        aria-label="Кампании в отчёте"
        value={campaign}
        onchange={(e) => {
          campaign = +e.target.value
          shelf = 0
          chosen = []
          if (campaign) oncampaign(campaign)
        }}
      >
        <option value={0}>Все кампании</option>
        {#each base.campaigns as c}<option value={c.id}>{c.title}</option>{/each}
      </select>
      {#if campaign}<select aria-label="Коллекция" bind:value={shelf} onchange={() => (chosen = [])}>
          <option value={0}>Все коллекции</option>
          {#each shelves as s}<option value={s.id}>{s.title}</option>{/each}
        </select>{/if}
      <button class="btn" onclick={selectLots}>
        <Package />{chosen.length ? 'Выбрано · ' + chosen.length : 'Все вещи'}
      </button>
    {/if}
  </div>
  <div class="tabs-row report-tabs" aria-label="Раздел отчёта">
    {#each [['summary', 'Обзор'], ['channels', 'Каналы'], ['items', 'По вещам']] as [key, title]}
      <button aria-pressed={view === key} class={{ chosen: view === key }} onclick={() => (view = key)}>
        {title}
      </button>
    {/each}
  </div>

  {#if error}<p class="error">{error}</p>
  {:else if !base.campaigns.length}<section class="sheet box">
      <h2>Начните с кампании</h2>
      <p>Здесь появятся обращения, ответы и результаты продаж.</p>
      <button class="btn" onclick={() => navigate('home')}>К кампаниям</button>
    </section>
  {:else if report}
    {#if view === 'summary'}
      <div class="kpis">
        {#each cards as [key, Icon, title, value, hint]}
          <button class={'sheet kpi ' + key} onclick={() => drill(key)}>
            <span class="line">
              <span class="ic"><Icon size={18} /></span>{title}<ArrowUpRight size={16} />
            </span>
            <span class="line">
              <strong>{value}</strong>{#if delta(key)}<span
                  class={['metric-change', { up: delta(key).startsWith('+') }]}
                >
                  {delta(key)}
                </span>{/if}
            </span><small>{hint}</small>
          </button>
        {/each}
      </div>
      {#if prev}<small class="note">
          Сравнение с периодом {dayString(prev.start)} – {dayString(prev.end)}
        </small>{/if}
      <div class="panels">
        <section class="sheet box trend">
          <div class="line spread">
            <h2>Динамика</h2>
            <div class="line key"><i></i>Касания<i class="blue"></i>Входящие</div>
          </div>
          <div class="line spread">
            <div class="period">
              {#each [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']] as [v, l]}<button
                  aria-pressed={grain === v}
                  onclick={() => (grain = v)}
                >
                  {l}
                </button>{/each}
            </div>
            <button
              class="icon"
              aria-label="Скачать динамику"
              disabled={!bins.length}
              onclick={() =>
                downloadCsv(
                  [
                    ['Начало', 'Конец', 'Касания', 'Входящие'],
                    ...bins.map((b) => [b.start, b.end, b.touches, b.inbound]),
                  ],
                  'anysale-trend',
                )}
            >
              <Download size={17} />
            </button>
          </div>
          {#if bins.length}
            <div
              class="plot"
              role="img"
              aria-label="Динамика касаний и входящих писем"
              bind:this={chart}
            ></div>
            {#if chartError}<small>{chartError}</small>{/if}
          {:else}
            <div class="nothing"><Inbox size={29} />За этот период обращений и ответов нет</div>
          {/if}
        </section>
        <section class="sheet box work">
          <div class="line spread">
            <h2>Письма и отправки</h2>
            <small>Сейчас</small>
          </div>
          {#each tasks as [type, Icon]}
            {#if report[type]}
              <button class={'line task ' + type} onclick={() => drill(type)}>
                <Icon size={18} />{labels[type]}<b>{report[type]}</b><ChevronRight size={16} />
              </button>
            {/if}
          {/each}
          {#if !tasks.some(([key]) => report[key])}<p>
              Сейчас нет писем и отправок, требующих внимания.
            </p>{/if}
        </section>
      </div>
    {/if}
    {#if view === 'channels'}
      <div class="panels">
        <section class="sheet box">
          <div class="line spread">
            <h2>Каналы продаж</h2>
            <small>Касания</small>
          </div>
          {#each channels as [type, Icon, label]}
            <button class="line distribution" onclick={() => drill(type)} disabled={!report[type]}>
              <span class="line"><Icon size={16} />{label}</span>
              <span class="meter">
                <i style:width={(100 * report[type]) / (report.touches || 1) + '%'}></i>
              </span>
              <b>{report[type]}</b><ChevronRight size={15} />
            </button>
          {/each}
        </section>
        <section class="sheet box mailrate">
          <div class="line spread">
            <h2>Отклик на письма</h2>
            <b>{rate(report)}</b>
          </div>
          <div class="meter">
            <i style:width={(100 * report.replied) / (report.threads || 1) + '%'}></i>
          </div>
          <div class="line spread">
            <button onclick={() => drill('replied')}><i></i>С ответом <b>{report.replied}</b></button>
            <button onclick={() => drill('silent')}>
              <i class="gray"></i>Без ответа <b>{report.silent}</b>
            </button>
          </div>
          <small>Учитываем переписки, в которые вы писали за этот период.</small>
        </section>
      </div>
      <section class="sheet box">
        <h2>Путь вещи до продажи</h2>
        <div class="journey">
          {#each funnel as step, i}
            <button onclick={() => toTable('step' + i)}>
              <span class="line">{step.name}<ChevronRight size={14} /></span>
              <b>{step.count}</b>
              {#if i && funnel[0].count}<small>
                  {Math.round((step.count * 100) / funnel[0].count)}% от первого шага
                </small>{/if}
              <div class="meter">
                <i style:width={(100 * step.count) / (funnel[0].count || 1) + '%'}></i>
              </div>
            </button>
          {/each}
        </div>
        <small>
          Учитываем вещи с первым обращением в выбранном периоде. Прямые продажи входят в общий итог.
        </small>
      </section>
    {/if}
    {#if view === 'summary' && report.sales.length}
      <section class="sheet box">
        <div class="line spread">
          <h2>Деньги от продаж</h2>
          <button class="linkish" onclick={() => drill('sales')}>
            К вещам <ChevronRight size={15} />
          </button>
        </div>
        {#each report.currencies as r}
          <div class="receipt">
            <div><small>Сумма продаж</small><b>{money(r.gross, r.currency)}</b></div>
            <div><small>Расходы</small><b>{r.missing ? '—' : money(r.cost, r.currency)}</b></div>
            <div>
              <small>На руки</small><b>{r.missing ? '—' : money(r.gross - r.cost, r.currency)}</b>
            </div>
          </div>
          {#if r.missing}<small>
              Для расчёта на руки в {r.currency} укажите расходы в карточках проданных вещей. Без расходов
              укажите 0.
            </small>{/if}
        {/each}
        {#if report.missing}<small>
            Без суммы продажи · {report.missing}. Эти вещи не входят в денежные итоги.
          </small>{/if}
      </section>
    {/if}
    {#if view === 'items'}
      <section class="sheet box things" bind:this={table}>
        <div class="line spread">
          <h2>По вещам · {shown.length}</h2>
          <button class="btn" disabled={!shown.length} onclick={exportRows}>
            <Download />Скачать CSV
          </button>
        </div>
        <div class="tools">
          <div class="find">
            <Search size={16} /><input
              aria-label="Поиск по вещам"
              placeholder="Название или номер"
              bind:value={query}
            />
          </div>
          <select aria-label="Статус вещи" bind:value={stage}>
            <option value="all">Все вещи</option><option value="running">В работе</option><option
              value="paused"
            >
              На паузе
            </option><option value="quiet">Без входящих за период</option><option value="sales">
              Продано за период
            </option><option value="archived">В архиве</option>{#each funnel as step, i}<option
                value={'step' + i}
              >
                {step.name}
              </option>{/each}
          </select>
          <select aria-label="Сортировка" bind:value={order}>
            <option value="touches">По касаниям</option><option value="inbound">
              По входящим
            </option><option value="name">По названию</option>
          </select>
        </div>
        <div class="record caption">
          <span>Вещь</span><span>Сейчас</span><span>Касания</span><span>Входящие</span><span>
            Отклик
          </span><span>Цель или сумма</span>
        </div>
        {#each shown as r}
          <a class="record" href={'/lots/' + r.l.id}>
            <div class="line">
              {#if r.l.images?.length}<img loading="lazy" src={img(r.l.images[0])} alt="" />{:else}<span
                  class="ic"
                >
                  <Package size={18} />
                </span>{/if}
              <div>
                <small>
                  {code(r.l)}{!campaign && base.campaigns.length > 1 ? ' · ' + r.c?.title : ''}
                </small><b>{r.l.title}</b>
              </div>
            </div>
            <span class={'status ' + r.state}>{status[r.state]}</span>
            <div><small>Касания</small>{r.touches}</div>
            <div><small>Входящие</small>{r.inbound}</div>
            <div><small>Отклик</small>{r.rate}</div>
            {#if r.sale}<div>
                <small>Сумма</small>{r.sale.gross == null
                  ? 'Без суммы'
                  : money(r.sale.gross, r.sale.currency)}
              </div>
            {:else}<div>
                <small>Цель за всё время</small>{r.total} / {r.c?.settings.goal}
                <div class="meter">
                  <i style:width={Math.min(100, (100 * r.total) / (r.c?.settings.goal || 1)) + '%'}></i>
                </div>
              </div>{/if}
            <ChevronRight size={16} />
          </a>
        {:else}
          <p>Подходящих вещей нет.</p>
        {/each}
      </section>
    {/if}
  {:else}<div class="loading loading-spinner"></div>{/if}
</div>
<dialog bind:this={dialog} aria-label={labels[part]}>
  <div class="line spread">
    <h2>{labels[part]}</h2>
    <button class="icon" aria-label="Закрыть" onclick={() => dialog.close()}><X size={20} /></button>
  </div>
  {#if windowDays.start}<small>{legend(windowDays)}</small>{/if}
  {#if failure}<p class="error">{failure}</p>
  {:else if !results}<span class="loading loading-spinner"></span>
  {:else}
    {#each results.rows as a}
      {const lot = $derived(lots.find((x) => x.id === a.lot))}
      <div class="entry">
        {#if lot}<a href={'/lots/' + lot.id}>{code(lot)} · {lot.title}</a>{/if}
        <button onclick={() => openEvent(a)}>
          <b>{a.title || a.target}</b><small>{day(a.occurred)} · {statusOf(a)} · {a.target}</small>
        </button>
        {#if a.channel === 'email' && a.thread && ['sent', 'inbox'].includes(a.status)}<a
            class="line"
            href={'/threads/' + a.campaign + '/' + a.thread}
          >
            Открыть цепочку <ArrowUpRight size={15} />
          </a>{/if}
      </div>
    {:else}<p>Нет событий.</p>{/each}
    {#if results.more || current > 1}
      <div class="line spread">
        <button
          class="btn"
          disabled={current === 1}
          onclick={() => drill(part, current - 1, windowDays)}
        >
          Назад
        </button>{current}<button
          class="btn"
          disabled={!results.more}
          onclick={() => drill(part, current + 1, windowDays)}
        >
          Далее
        </button>
      </div>
    {/if}
  {/if}
</dialog>

<style>
  .board,
  #modal-root {
    --s-canvas: #f6f8f8;
    --s-paper: #fff;
    --s-soft: #e3f8ed;
    --s-ink: #202f3c;
    --s-muted: #697682;
    --s-border: #dfe7e5;
    --s-control: #107047;
    --s-error: #ac4535;
    --s-focus: #167650;
    --chart-1: #52c48b;
    --chart-2: #4672d1;
    --chart-grid: #e4e9e9;
    --chart-axis: #697682;
    --chart-tooltip: white;
    --s-font-family: 'Manrope Variable', Arial, sans-serif;
  }
  .board {
    display: grid;
    gap: 18px;
    grid-template-columns: 100%;
    font-variant-numeric: tabular-nums;
    container-type: inline-size;
  }
  .top,
  .line,
  .tools,
  .scope,
  .mailrate button {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .top,
  .spread {
    justify-content: space-between;
    flex-wrap: wrap;
  }
  .scope,
  .tools {
    flex-wrap: wrap;
    font-size: 14px;
  }
  .scope select,
  .tools select {
    width: auto;
    max-width: min(100%, 215px);
    min-height: 42px;
  }
  .period {
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: 12px;
    padding: 4px;
    background: #e9efee;
    max-width: 100%;
  }
  .period button {
    font-size: 13px;
    font-weight: 650;
    color: #5a6c76;
    padding: 8px 11px;
    line-height: 18px;
    border-radius: 9px;
  }
  .period button[aria-pressed='true'] {
    background: white;
    color: var(--green);
    box-shadow: 0 1px 5px #35474116;
  }
  .kpis,
  .panels,
  .box,
  .kpi {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  .kpis {
    grid-template-columns: repeat(4, 1fr);
  }
  .kpi {
    text-align: left;
    padding: 19px;
    gap: 6px;
    grid-template-rows: auto auto 1fr;
  }
  .kpi:hover,
  .entry button:hover,
  .record:hover,
  .task:enabled:hover,
  .distribution:enabled:hover {
    background: #f8fffb;
  }
  .kpi:hover {
    border-color: #a6d9c0;
  }
  .kpi > .line:first-child {
    font-size: 14px;
    font-weight: 680;
    gap: 8px;
  }
  .kpi :global(.line > svg) {
    margin-left: auto;
    color: var(--muted);
  }
  .kpi strong {
    font-size: 34px;
    letter-spacing: -0.05em;
    line-height: 1.35;
  }
  .ic {
    width: 32px;
    height: 32px;
    border-radius: 10px;
  }
  .inbound .ic {
    color: #345fa7;
    background: #e6effe;
  }
  .replied .ic {
    color: #7854b9;
    background: #f0eafe;
  }
  .sales .ic {
    color: #99621f;
    background: #fff2d6;
  }
  .metric-change {
    font-size: 12px;
    font-weight: 750;
    border-radius: 7px;
    padding: 3px 6px;
    background: #edf1f4;
    color: #596671;
  }
  .up {
    color: var(--green);
    background: var(--mint);
  }
  .note {
    margin-top: -7px;
  }
  .panels {
    grid-template-columns: minmax(0, 1.55fr) minmax(340px, 1fr);
  }
  .box {
    padding: 22px;
    gap: 14px;
  }
  h2 {
    font-size: 19px;
  }
  .plot,
  .nothing {
    min-width: 0;
    height: 190px;
  }
  .nothing {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 12px;
    color: var(--muted);
    text-align: center;
  }
  .key,
  .mailrate button {
    font-size: 13px;
    gap: 6px;
  }
  i {
    border-radius: 50%;
    background: #52c48b;
    width: 9px;
    height: 9px;
    display: inline-block;
    flex: none;
  }
  .blue {
    background: #4672d1;
    margin-left: 10px;
  }
  .gray {
    background: #dce4e7;
  }
  .task,
  .distribution {
    padding: 10px 0;
    font-size: 14px;
    font-weight: 600;
  }
  .task {
    border-bottom: 1px solid var(--line);
  }
  .task:last-child {
    border: 0;
  }
  .task b {
    margin-left: auto;
    min-width: 28px;
    background: #eff3f5;
    border-radius: 9px;
    padding: 5px;
  }
  .task:enabled b {
    background: #fff3dc;
    color: #825811;
  }
  .task.reply:enabled b {
    background: #e8f1ff;
    color: #315ea6;
  }
  .task :global(svg),
  .distribution :global(svg),
  .record :global(svg) {
    color: #738390;
  }
  .task:disabled,
  .distribution:disabled {
    opacity: 0.7;
  }
  .distribution .line {
    width: 125px;
  }
  .distribution b {
    width: 42px;
    text-align: right;
  }
  .meter {
    height: 8px;
    border-radius: 9px;
    background: #e9efee;
    flex: 1;
    overflow: hidden;
  }
  .meter i {
    display: block;
    height: 100%;
    border-radius: 9px;
  }
  .mailrate > .meter {
    height: 12px;
    background: #dce4e7;
  }
  .mailrate .spread > b {
    font-size: 24px;
    color: var(--green);
  }
  .mailrate button:hover,
  .entry a:hover {
    text-decoration: underline;
  }
  .journey {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 22px;
  }
  .journey button {
    text-align: left;
    font-size: 14px;
    font-weight: 650;
  }
  .journey button:hover {
    color: var(--green);
  }
  .journey b {
    font-size: 25px;
    margin-right: 8px;
  }
  .journey small {
    display: inline;
  }
  .journey .meter {
    margin-top: 5px;
  }
  @container (max-width:720px) {
    .journey {
      grid-template-columns: 1fr;
      gap: 14px;
    }
  }
  .receipt {
    display: flex;
    gap: 30px;
    flex-wrap: wrap;
  }
  .receipt b {
    display: block;
    font-size: 21px;
    margin-top: 6px;
  }
  .receipt > div:last-child b {
    color: var(--green);
  }
  .things {
    scroll-margin: 80px;
  }
  .find {
    position: relative;
    min-width: 0;
    flex: 1;
  }
  .find input {
    padding-left: 37px;
    font-size: 14px;
  }
  .find :global(svg) {
    position: absolute;
    top: 14px;
    left: 12px;
    color: var(--muted);
  }
  .record {
    display: grid;
    align-items: center;
    gap: 12px;
    grid-template-columns: minmax(140px, 2.4fr) 1fr 0.75fr 0.85fr 0.65fr minmax(107px, 1fr) 16px;
    font-size: 14px;
    font-weight: 640;
    overflow-wrap: anywhere;
  }
  .record img,
  .record .ic {
    flex: none;
    width: 42px;
    height: 45px;
    border-radius: 9px;
    object-fit: cover;
  }
  .record .meter {
    height: 5px;
    margin-top: 7px;
  }
  .record > div:not(:first-child) small {
    display: none;
  }
  .caption {
    font-size: 12px;
    color: var(--muted);
    margin-top: 5px;
  }
  a.record {
    padding-top: 14px;
    border-top: 1px solid var(--line);
  }
  dialog {
    background: white;
    border-radius: 20px;
    max-width: min(560px, 94vw);
    width: 100%;
    max-height: 82dvh;
    margin: auto;
    padding: 22px;
    overflow-wrap: anywhere;
    color: var(--ink);
  }
  dialog::backdrop {
    background: #172a3d60;
  }
  .entry {
    display: grid;
    justify-items: start;
    gap: 9px;
    font-size: 13px;
    padding: 16px 0;
    border-bottom: 1px solid var(--line);
  }
  .entry a {
    color: var(--green);
    font-weight: 680;
  }
  .entry button {
    text-align: left;
    width: 100%;
    overflow-wrap: anywhere;
    font-size: 15px;
  }
  .entry small {
    margin-top: 5px;
  }
  .entry + .line {
    margin-top: 14px;
  }
  @container (max-width:890px) {
    .panels,
    .kpis {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    .kpi,
    .box {
      padding: 16px;
    }
    .record {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px 6px;
    }
    .record .line {
      grid-column: span 3;
    }
    .record .status {
      justify-self: end;
    }
    .record > div:not(:first-child) small {
      display: block;
      font-size: 11px;
      margin-bottom: 4px;
    }
    .record > :global(svg),
    .caption {
      display: none;
    }
    .mailrate button {
      font-size: 12px;
    }
  }
  @container (max-width:720px) {
    .panels {
      grid-template-columns: 100%;
    }
    .tools {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
    .find {
      grid-column: span 2;
    }
    .tools select,
    .scope select {
      width: 100%;
      max-width: 100%;
    }
    .kpi {
      padding: 13px;
    }
    .kpi strong {
      font-size: 29px;
    }
    .kpi > .line:first-child {
      font-size: 13px;
      gap: 6px;
    }
    .kpi .ic {
      width: 27px;
      height: 27px;
    }
    .kpi :global(.line > svg) {
      display: none;
    }
    .kpi small,
    .note {
      font-size: 12px;
    }
    .kpi .line {
      flex-wrap: wrap;
    }
    .scope {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .scope > .period,
    .scope > .btn:first-child,
    .scope:has(select + select) > .btn:last-child {
      grid-column: span 2;
    }
    .scope > .period,
    .scope > .btn:first-child {
      width: 100%;
    }
    .scope > .period button {
      flex: 1 0 auto;
      padding-inline: 4px;
    }
    .record {
      grid-template-columns: repeat(3, minmax(0, 1fr)) 1.15fr;
      font-size: 13px;
    }
    .record .line {
      grid-column: span 3;
    }
    .record .status {
      font-size: 10px;
      padding: 4px 7px;
    }
    .record .status:before {
      display: none;
    }
    .receipt {
      gap: 15px;
    }
    .receipt b {
      font-size: 17px;
    }
    .distribution .line {
      width: 110px;
    }
  }
  @container (max-width:380px) {
    .board .box {
      padding: 13px;
    }
    .period button {
      font-size: 12px;
      padding: 7px 8px;
    }
    .things h2 {
      font-size: 16px;
    }
    .things .btn {
      font-size: 12px;
      padding-inline: 9px;
    }
    .kpi > .line:first-child {
      font-size: 12px;
    }
    .record .status {
      grid-column: span 4;
      justify-self: start;
    }
    .record .line {
      grid-column: span 4;
    }
    .key {
      font-size: 12px;
    }
  }
  .report-tabs {
    margin: -6px 0 0;
    gap: 24px;
  }
  .scope .scope-toggle[aria-expanded='true'] {
    background: var(--mint);
    color: var(--green);
  }
  .filter-clear {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    padding: 8px 11px;
    background: var(--mint);
    color: var(--green);
    font-weight: 680;
    overflow-wrap: anywhere;
    border-radius: 10px;
    font-size: 13px;
    text-align: left;
  }
  .work {
    align-content: start;
  }
  .scope .period {
    order: 1;
  }
  @container (max-width:650px) {
    .scope {
      grid-template-columns: minmax(0, 1fr) auto;
      display: grid;
      gap: 9px;
    }
    .scope > .btn:first-child,
    .scope:has(select + select) > .btn:first-child {
      grid-column: auto;
      padding-inline: 5px;
      font-size: 12px;
    }
    .scope .scope-toggle {
      font-size: 12px;
      padding-inline: 9px;
    }
    .scope select,
    .filter-clear,
    .scope > .btn:last-child:not(.scope-toggle) {
      grid-column: 1/-1;
    }
    .scope .period {
      order: 0;
    }
    .kpi {
      padding: 13px;
      gap: 4px;
      grid-template-rows: auto auto;
    }
    .kpi small {
      display: none;
    }
    .kpi :global(.line > svg) {
      display: none;
    }
    .top small {
      font-size: 12px;
    }
    .report-tabs {
      justify-content: space-between;
    }
  }
  @container (max-width:340px) {
    .scope > .btn:first-child {
      grid-column: 1/-1;
    }
    .scope .scope-toggle {
      grid-column: 1/-1;
    }
  }
</style>
