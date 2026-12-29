<script>
  import { tick } from 'svelte'
  import {
    ArrowRight,
    ChevronRight,
    ClipboardCheck,
    MailOpen,
    CircleHelp,
    Wrench,
    Archive,
    Inbox,
    CheckCheck,
    X,
    ChevronDown,
  } from '@lucide/svelte'
  import { api, code, day, plural } from './data'
  import { groups, taskGroup, taskUrl, eventCopy } from './actions'
  let {
    base,
    follow,
    campaign = null,
    lot = null,
    full = false,
    compact = false,
    initial = '',
    updated = 0,
  } = $props()
  let selected = $state(''),
    page = $state(1),
    kind = $state(''),
    medium = $state(''),
    pending = $state(false),
    error = $state(''),
    results = $state(null),
    list = $state()
  let checked = $state([]),
    submitting = $state(false),
    confirmDismiss = $state(false),
    feedback = $state(''),
    prepared = $state(false),
    refresh = $state(0)
  const all = $derived(results?.selection || [])
  const chosen = $derived(new Set(checked.map((a) => a.id)))
  const icons = {
    approve: ClipboardCheck,
    reply: MailOpen,
    confirm: CircleHelp,
    fix: Wrench,
    history: Archive,
    notice: Inbox,
  }
  const scoped = $derived(
    (base.tasks || []).filter((r) => (!campaign || r.campaign === campaign) && (!lot || r.lot === lot)),
  )
  const counters = $derived(
    groups.map((g) => {
      const rows = scoped.filter((r) => r.bucket === g.id)
      return { ...g, count: rows.reduce((n, r) => n + r.n, 0), first: rows[0]?.first }
    }),
  )
  const urgent = $derived(counters.slice(0, 2).filter((g) => g.count))
  const optional = $derived(counters.slice(2, 4).filter((g) => g.count))
  const other = $derived(counters.slice(4).filter((g) => g.count))
  const total = $derived(urgent.reduce((n, g) => n + g.count, 0))
  let taskSwitch = $state()
  const extraCount = $derived([...optional, ...other].reduce((n, g) => n + g.count, 0))
  const names = {
    approve: 'Согласовать отправку',
    reply: 'Ответить на письма',
    confirm: 'Проверить отправки',
    history: 'Прежняя переписка',
  }
  const active = $derived(counters.find((g) => g.id === selected))
  $effect(() => {
    campaign
    lot
    selected = full && taskGroup(initial) ? initial : ''
    page = 1
    kind = ''
    medium = ''
  })
  $effect(() => {
    selected
    campaign
    lot
    kind
    medium
    checked = []
    feedback = ''
    confirmDismiss = false
    prepared = false
  })
  $effect(() => {
    base.tasks
    updated
    refresh
    if (!selected) return
    const params = new URLSearchParams({
      bucket: selected,
      page,
      ...(lot ? { lot } : {}),
      ...(campaign ? { campaign } : {}),
      ...(kind ? { kind } : {}),
      ...(medium ? { channel: medium } : {}),
    })
    let live = true
    pending = true
    error = ''
    api('tasks?' + params)
      .then((data) => {
        if (!live) return
        if (!data.rows.length && page > 1) {
          page--
          return
        }
        const current = new Map(data.selection?.map((a) => [a.id, a.version]))
        const keep = checked.filter((a) => current.get(a.id) === a.version)
        if (keep.length !== checked.length) {
          checked = keep
          confirmDismiss = false
          prepared = false
          feedback = 'Список обновился. Изменённые записи исключены из выбора.'
        }
        results = data
      })
      .catch((e) => {
        if (live) error = e.message
      })
      .finally(() => {
        if (live) pending = false
      })
    return () => {
      live = false
    }
  })
  async function pick(e, g) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button > 0) return
    e.preventDefault()
    if (full && taskSwitch) taskSwitch.open = false
    if (g.id !== 'fix' && g.count === 1 && !full) {
      follow({ activity: g.first })
      return
    }
    if (selected === g.id && !full) {
      selected = ''
      return
    }
    selected = g.id
    kind = ''
    medium = ''
    page = 1
    results = null
    if (full) history.replaceState(null, '', taskUrl(selected, campaign, lot))
    await tick()
    list?.scrollIntoView({ block: 'nearest' })
  }
  function toggle(id) {
    checked =
      id == null
        ? checked.length === all.length
          ? []
          : [...all]
        : chosen.has(id)
          ? checked.filter((a) => a.id !== id)
          : [...checked, ...all.filter((a) => a.id === id)]
    confirmDismiss = false
    feedback = ''
    prepared = false
  }
  async function batch(action) {
    if (submitting || pending || !checked.length) return
    submitting = true
    feedback = ''
    prepared = false
    const scope = [selected, campaign, lot, medium].join('/')
    try {
      const data = await api('tasks/batch', { items: checked, action })
      if (scope === [selected, campaign, lot, medium].join('/')) {
        prepared = action === 'prepare' && data.changed > 0
        feedback =
          action === 'dismiss'
            ? 'Убрано из списка · ' + data.changed + '. История сохранена.'
            : (prepared ? 'В черновиках · ' + data.changed + '. Ничего не отправлено. ' : '') +
              (data.skipped
                ? 'Пропущено · ' +
                  data.skipped +
                  '. Уже есть отправка, публикация или черновик, либо контакт ограничен.'
                : '')
        page = 1
        checked = []
        results = null
      }
      await follow({ refreshTasks: true })
    } catch (e) {
      if (scope === [selected, campaign, lot, medium].join('/')) {
        if (e.status === 409) checked = []
        feedback = e.message
      }
    } finally {
      confirmDismiss = false
      submitting = false
      refresh++
    }
  }
  function more(delta) {
    page += delta
    results = null
    list?.scrollIntoView({ block: 'start' })
  }
</script>

{#snippet action(g)}
  {const Icon = $derived(icons[g.id])}
  <a
    class={['task-link', g.id, { chosen: selected === g.id }]}
    href={taskUrl(g.id, campaign, lot)}
    onclick={(e) => pick(e, g)}
  >
    <Icon size={17} /><span>{names[g.id] || g.title}</span><b>{g.count}</b><ChevronRight size={15} />
  </a>
{/snippet}
{#if total || optional.length || other.length || full || selected}
  <section class={['sheet workboard', { full, compact }]}>
    {#snippet priority()}
      {#if urgent.length}
        <div class="task-grid">
          {#each urgent as g}{@render action(g)}{/each}
        </div>
      {/if}
    {/snippet}
    {#snippet secondary()}
      {#if optional.length}<div class="task-grid">
          {#each optional as g}{@render action(g)}{/each}
        </div>{/if}
      {#if other.length}<div class="history">
          {#each other as g}{@render action(g)}{/each}
        </div>{/if}
    {/snippet}
    {#if full && active}
      <details class="fold all-tasks" bind:this={taskSwitch}>
        <summary>Все разделы<ChevronDown size={16} /></summary>
        {@render priority()}{@render secondary()}
      </details>
    {:else}
      {@render priority()}
      {#if compact && extraCount}
        <details class="fold all-tasks">
          <summary>Другие события · {extraCount}<ChevronDown size={16} /></summary>
          {@render secondary()}
        </details>
      {:else}
        {#if optional.length}<div class="soft-links">
            {#each optional as g}{@render action(g)}{/each}
          </div>{/if}
        {#if other.length}
          <details class="fold all-tasks">
            <summary>
              Архив и уведомления · {extraCount - optional.reduce((n, g) => n + g.count, 0)}<ChevronDown
                size={16}
              />
            </summary>
            <div class="history">
              {#each other as g}{@render action(g)}{/each}
            </div>
          </details>
        {/if}
      {/if}
    {/if}
    {#if full && !active && !total && !other.length && !optional.length}<p>
        Здесь появятся обращения, которые требуют вашего решения.
      </p>{/if}
    {#if active}
      <div bind:this={list} class="choices">
        <div class="spread">
          <h3>
            {names[active.id] || active.title} · {selected === 'fix' && medium && results
              ? all.length + ' из '
              : ''}{active.count}
          </h3>
          {#if !full}<button class="icon" aria-label="Свернуть задачи" onclick={() => (selected = '')}>
              <X size={17} />
            </button>{/if}
        </div>
        {#if selected === 'fix'}<p>Выберите попытки. Подготовка к повтору сохранит их в черновиках.</p>
        {:else if selected === 'confirm'}<p>
            Сверьте результат на площадке или в почте. Повторной отправки не будет.
          </p>{/if}
        {#if active.count > 1 || medium || kind}
          {#if ['history', 'reply'].includes(selected)}
            <select
              aria-label="О чём письмо"
              bind:value={kind}
              onchange={() => {
                page = 1
                results = null
              }}
            >
              <option value="">Все темы</option><option value="photos">Просят фото</option><option
                value="amount"
              >
                Указана сумма
              </option><option value="question">Задали вопрос</option><option value="hold">
                Остановлен контакт
              </option><option value="sensitive">Нужна осторожность</option><option value="review">
                Прочитать письмо
              </option>
              {#if selected === 'history'}<option value="declined">Отказ</option><option value="receipt">
                  Автоответ
                </option>{/if}
            </select>
          {:else if selected !== 'notice'}
            <select
              disabled={submitting}
              aria-label="Способ отправки"
              bind:value={medium}
              onchange={() => {
                page = 1
                results = null
              }}
            >
              <option value="">Все способы отправки</option><option value="email">
                Письма
              </option>{#if selected !== 'confirm'}<option value="form">
                  Заявки на сайтах
                </option>{/if}<option value="listing">Объявления</option>
            </select>
          {/if}
        {/if}
        {#if selected === 'fix' && feedback}
          <div class="batch-result" role="status">
            {feedback}
            {#if prepared}<a href={taskUrl('approve', campaign, lot)}>
                Открыть черновики <ArrowRight size={14} />
              </a>{/if}
          </div>
        {/if}
        {#if error}<p class="error">{error}</p>
        {:else if results}
          {#if selected === 'fix' && all.length}
            <div class="batch-panel">
              <div class="spread">
                <label>
                  <input
                    type="checkbox"
                    aria-label="Выбрать все"
                    disabled={submitting || pending}
                    checked={checked.length === all.length}
                    indeterminate={checked.length > 0 && checked.length < all.length}
                    onchange={() => toggle()}
                  />Выбрать все · {all.length}
                </label>
                <span>Выбрано · {checked.length}</span>
              </div>
              {#if all.length > 12}<small>
                  Выбор действует на всех страницах по текущему фильтру.
                </small>{/if}
              {#if confirmDismiss}
                <p>Убрать из списка выбранные попытки ({checked.length})? Они останутся в истории.</p>
                <div class="batch-actions">
                  <button class="btn" disabled={submitting} onclick={() => (confirmDismiss = false)}>
                    Отмена
                  </button>
                  <button
                    class="btn btn-primary"
                    disabled={pending || submitting}
                    onclick={() => batch('dismiss')}
                  >
                    Убрать · {checked.length}
                  </button>
                </div>
              {:else if checked.length}
                <div class="batch-actions">
                  <button
                    class="btn"
                    disabled={pending || submitting || !checked.length}
                    onclick={() => (confirmDismiss = true)}
                  >
                    Убрать из списка
                  </button>
                  <button
                    class="btn btn-primary"
                    disabled={pending || submitting || !checked.length}
                    onclick={() => batch('prepare')}
                  >
                    Подготовить к повтору
                  </button>
                </div>
              {/if}
            </div>
          {/if}
          {#each results.rows as a (a.id)}
            {const item = $derived(base.lots.find((l) => l.id === a.lot))}
            {const camp = $derived(base.campaigns.find((c) => c.id === a.campaign))}
            {#if item && camp}
              <div class={['task-entry', { selectable: selected === 'fix', marked: chosen.has(a.id) }]}>
                {#if selected === 'fix'}
                  <label class="row-select">
                    <input
                      type="checkbox"
                      aria-label={'Выбрать ' + code(item) + ' · ' + a.target}
                      checked={chosen.has(a.id)}
                      disabled={submitting || pending}
                      onchange={() => toggle(a.id)}
                    />
                  </label>
                {/if}
                <button class="log-row" onclick={() => follow({ activity: a.id })}>
                  <span class="row-title">
                    <small>
                      {!campaign && base.campaigns.length > 1 ? camp.title + ' · ' : ''}{code(item)} · {item.title}
                    </small>
                    <b>{eventCopy(a)[0]}</b><span>{a.title} · {a.target}</span>
                  </span>
                  <span class="meta">
                    <small>{day(a.occurred)}</small><span class="open-label">
                      {selected === 'approve' ? 'Решить' : 'Открыть'}
                      <ArrowRight size={14} />
                    </span>
                  </span>
                </button>
              </div>
            {/if}
          {:else}
            <p class="clear">
              <CheckCheck size={18} />{kind || medium
                ? 'По этому фильтру задач нет.'
                : 'Здесь всё готово.'}
            </p>
          {/each}
          {#if page > 1 || results.more}
            <div class="pagination">
              <button class="btn" disabled={pending || page === 1} onclick={() => more(-1)}>
                Назад
              </button>{page}<button
                class="btn"
                disabled={pending || !results.more}
                onclick={() => more(1)}
              >
                Дальше
              </button>
            </div>
          {/if}
        {:else if pending}<span class="loading loading-spinner"></span>{/if}
      </div>
    {/if}
  </section>
{/if}

<style>
  .workboard {
    display: grid;
    grid-template-columns: 100%;
    gap: 13px;
    padding: 20px;
    margin-bottom: 20px;
    container-type: inline-size;
  }
  .workboard:not(.full) {
    gap: 7px;
    padding: 12px 15px;
  }
  .all-tasks:first-child {
    border-top: none;
  }
  .all-tasks summary {
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
    min-height: 32px;
  }
  .all-tasks[open] .history {
    margin: 8px 0;
  }
  .soft-links {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 18px;
  }
  .soft-links .task-link {
    font-size: 13px;
    padding: 5px 0;
    background: none;
    border: 0;
    gap: 7px;
    font-weight: 620;
    min-height: 36px;
  }
  .soft-links .task-link:hover {
    color: var(--green);
  }
  .soft-links .task-link b {
    margin-left: 0;
  }
  .task-grid .task-link.approve,
  .task-grid .task-link.reply {
    background: #f3fbf7;
    border-color: #dbeee4;
  }
  .choices h3 {
    margin: 8px 0;
  }
  .compact .task-grid {
    gap: 4px;
  }
  .compact .task-grid .task-link {
    padding-block: 7px;
  }
  .spread,
  .task-link,
  .open-label,
  .clear,
  .history {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .choices p {
    font-size: 14px;
    line-height: 1.55;
    color: #51616d;
  }
  .spread {
    justify-content: space-between;
  }
  .task-grid {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .task-link {
    font-weight: 680;
    min-width: 0;
    font-size: 14px;
    background: white;
    border-radius: 12px;
    padding: 11px 12px;
    border: 1px solid #dde7e3;
    text-align: left;
  }
  .task-link :global(svg) {
    color: var(--green);
  }
  .confirm :global(svg),
  .fix :global(svg) {
    color: #99621f;
  }
  .task-link b {
    margin-left: auto;
    background: var(--mint);
    color: var(--green);
    border-radius: 8px;
    padding: 4px 8px;
  }
  .fix b,
  .confirm b {
    background: #fff3dc;
    color: #895d13;
  }
  .history {
    gap: 6px;
    flex-wrap: wrap;
  }
  .history .task-link {
    border: 0;
    padding: 2px 3px;
    color: var(--muted);
    background: none;
    font-size: 13px;
  }
  .history b {
    background: #eff3f5;
    color: var(--muted);
  }
  .task-link:hover,
  .task-link.chosen {
    border-color: #79d2a3;
    background: #f4fcf8;
  }
  .choices {
    border-top: 1px solid var(--line);
    padding-top: 14px;
    min-width: 0;
    scroll-margin: 90px;
  }
  .choices p {
    margin: 6px 0 12px;
  }
  .choices select {
    max-width: 320px;
    font-size: 14px;
    min-height: 38px;
    padding: 8px 10px;
    margin-bottom: 10px;
  }
  .task-entry + .task-entry {
    border-top: 1px solid #ecf0ef;
  }
  .selectable {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    padding: 0 6px;
    border-radius: 8px;
  }
  .marked {
    background: #f1fbf6;
  }
  .row-select,
  .batch-panel label {
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 36px;
  }
  .choices input[type='checkbox'] {
    width: 18px;
    height: 18px;
    flex: none;
    accent-color: var(--green);
    cursor: pointer;
  }
  .batch-panel {
    background: var(--page);
    border: 1px solid var(--line);
    border-radius: 13px;
    padding: 6px 12px 12px;
    margin-bottom: 5px;
  }
  .batch-panel .spread {
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--green);
    gap: 4px 8px;
    font-weight: 650;
  }
  .batch-panel label {
    color: var(--ink);
    font-size: 13px;
  }
  .batch-panel small {
    font-size: 12px;
  }
  .batch-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }
  .batch-actions .btn {
    font-size: 13px;
    padding: 6px 12px;
    min-height: 40px;
  }
  .batch-result {
    background: var(--mint);
    border-radius: 10px;
    padding: 12px;
    margin-bottom: 10px;
    font-size: 14px;
  }
  .batch-result a {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--green);
    font-weight: 700;
    margin-top: 6px;
  }
  @container (max-width:425px) {
    .batch-actions {
      display: grid;
      grid-template-columns: 1fr 1.15fr;
    }
    .batch-actions .btn {
      padding: 7px 4px;
      white-space: normal;
    }
    .selectable .row-title b {
      font-size: 14px;
    }
  }
  .log-row {
    padding: 14px 0;
  }
  .log-row .row-title span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .open-label,
  .clear {
    color: var(--green);
    font-weight: 680;
    gap: 5px;
    font-size: 13px;
  }
  .task-grid > .task-link:only-child {
    grid-column: 1/-1;
  }
  @container (max-width:620px) {
    .task-grid {
      grid-template-columns: 1fr;
    }
  }
  @container (max-width:500px) {
    .task-link {
      font-size: 13px;
      padding: 9px;
      gap: 7px;
    }
    .log-row {
      gap: 6px;
    }
    .log-row .row-title small {
      font-size: 12px;
    }
  }
  @media (max-width: 650px) {
    .workboard {
      padding: 14px;
    }
  }
</style>
