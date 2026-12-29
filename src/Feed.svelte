<script>
  import FilterBar from './FilterBar.svelte'
  import TaskBoard from './TaskBoard.svelte'
  import { timelineTitle } from './actions'
  import {
    Activity,
    CalendarDays,
    ChevronRight,
    ClipboardList,
    Package,
    Layers3,
    Users,
    Mail,
    MailOpen,
    Image,
    MessagesSquare,
    Star,
    Search,
    Newspaper,
    Sparkles,
    KeyRound,
    RefreshCw,
  } from '@lucide/svelte'
  import { api, code, plural } from './data'
  let { base, follow, show } = $props()
  let group = $state(''),
    campaign = $state(''),
    important = $state(false),
    q = $state(''),
    page = $state(1),
    pending = $state(false)
  let rows = $state([]),
    count = $state(0),
    pages = $state(1),
    refresh = $state(0),
    seq = 0
  const icons = {
    planner: Sparkles,
    system: Sparkles,
    email: Mail,
    form: ClipboardList,
    listing: Newspaper,
    lots: Package,
    mediafiles: Image,
    mail: MailOpen,
    shelves: Layers3,
    campaigns: Activity,
    vault: KeyRound,
    dialog: MessagesSquare,
    families: Users,
  }
  const groups = [
    ['', 'Все события'],
    ['sales', 'Продажи'],
    ['planner', 'Планировщик продаж'],
    ['mail', 'Почта'],
    ['catalog', 'Вещи и кампании'],
    ['system', 'Агент и доступы'],
  ]
  const date = (d) =>
    new Date(d).toLocaleDateString('ru-RU', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  const time = (d) => new Date(d).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  function day(d) {
    const today = new Date()
    if (date(d) === date(today)) return 'Сегодня'
    today.setDate(today.getDate() - 1)
    if (date(d) === date(today)) return 'Вчера'
    return date(d)
  }
  async function load(args) {
    const token = ++seq
    pending = true
    try {
      const data = await api('feed?' + new URLSearchParams(args))
      if (token !== seq) return
      rows = data.rows
      count = data.count
      pages = data.pages
      if (page > 1 && page > pages) page = 1
    } catch (e) {
      show(e.message)
    } finally {
      if (seq === token) pending = false
    }
  }
  $effect(() => {
    const args = { page, q, group, important: important ? '1' : '0', ...(campaign ? { campaign } : {}) }
    base.user
    refresh
    const t = setTimeout(() => load(args), 160)
    return () => clearTimeout(t)
  })
</script>

<div class="heading">
  <h1>Лента</h1>
  <div class="actions">
    <button
      class={['btn', { marked: important }]}
      aria-pressed={important}
      onclick={() => {
        important = !important
        page = 1
      }}
    >
      <Star fill={important ? 'currentColor' : 'none'} />Важные
    </button>
    <button class="icon" aria-label="Обновить ленту" disabled={pending} onclick={() => refresh++}>
      <RefreshCw size={17} />
    </button>
  </div>
</div>
<FilterBar
  bind:query={q}
  placeholder="Поиск по событиям"
  onsearch={() => (page = 1)}
  active={[
    group && groups.find((g) => g[0] === group)?.[1],
    campaign && base.campaigns.find((c) => c.id === campaign)?.title,
  ]}
  reset={() => {
    group = ''
    campaign = ''
    page = 1
  }}
>
  <select aria-label="Тип событий" bind:value={group} onchange={() => (page = 1)}>
    {#each groups as g}<option value={g[0]}>{g[1]}</option>{/each}
  </select>
  <select aria-label="Кампания в ленте" bind:value={campaign} onchange={() => (page = 1)}>
    <option value="">Все кампании</option>{#each base.campaigns as c}<option value={c.id}>
        {c.title}
      </option>{/each}
  </select>
</FilterBar>
<TaskBoard compact {base} {follow} campaign={Number(campaign) || null} />
<div class="timeline-list" aria-label={plural(count, 'событие', 'события', 'событий')}>
  {#each rows as row, i (row.id)}
    {const Icon = $derived(icons[row.kind] || Activity)}
    {const lot = $derived(base.lots.find((x) => x.id === row.lot))}
    {const project = $derived(base.campaigns.find((x) => x.id === row.campaign))}
    {#if !i || date(rows[i - 1].occurred) !== date(row.occurred)}
      <h3 class="day-head"><CalendarDays size={17} />{day(row.occurred)}</h3>
    {/if}
    <div class={['moment', { priority: row.highlight }]}>
      <time datetime={row.occurred}>{time(row.occurred)}</time>
      <span class="ic"><Icon size={18} /></span>
      <button onclick={() => follow(row)} class="sheet entry">
        <div class="grow">
          <div class="event-head">
            <b>
              {row.kind === 'planner' ? 'Совет по продаже · ' : ''}{timelineTitle(row)}
            </b>{#if row.highlight}<span class="key-label">
                <Star size={12} fill="currentColor" />Важное
              </span>{/if}
          </div>
          {#if row.caption && row.caption !== lot?.title && row.caption !== project?.title}<p>
              {row.caption}
            </p>{/if}
          {#if project || lot}<small>{lot ? code(lot) + ' · ' + lot.title : project?.title}</small>{/if}
        </div>
        <ChevronRight size={17} />
      </button>
    </div>
  {:else}
    <div class="sheet empty">
      <p>{pending ? 'Загружаю ленту…' : 'По этим условиям событий пока нет.'}</p>
    </div>
  {/each}
</div>
{#if pages > 1}<div class="pagination">
    <button
      class="btn"
      disabled={page <= 1}
      onclick={() => {
        page--
        window.scrollTo(0, 0)
      }}
    >
      Назад
    </button>{page} из {pages}<button
      class="btn"
      disabled={page >= pages}
      onclick={() => {
        page++
        window.scrollTo(0, 0)
      }}
    >
      Дальше
    </button>
  </div>{/if}

<style>
  .day-head {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 16px;
    margin: 27px 0 15px;
  }
  .day-head::after {
    content: '';
    flex: 1;
    background: var(--line);
    height: 1px;
    margin-left: 10px;
  }
  .day-head :global(svg) {
    color: var(--muted);
  }
  .moment {
    display: grid;
    grid-template-columns: 45px 38px minmax(0, 1fr);
    column-gap: 16px;
    position: relative;
    padding-bottom: 12px;
  }
  .moment::before {
    content: '';
    position: absolute;
    left: 79px;
    top: 24px;
    bottom: -30px;
    width: 2px;
    background: #dfe8e5;
  }
  .moment:last-child::before,
  .moment:has(+ .day-head)::before {
    display: none;
  }
  .moment .ic {
    margin-top: 11px;
    z-index: 1;
    box-shadow: 0 0 0 5px var(--page);
    border: 1px solid var(--line);
    border-radius: 50%;
    background: white;
    color: #6b7987;
  }
  time {
    margin-top: 21px;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    font-size: 13px;
    font-weight: 650;
  }
  .entry {
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
    padding: 17px 21px;
    border-radius: 15px;
  }
  .entry p {
    color: #51616d;
    font-size: 14px;
    line-height: 1.55;
    margin-top: 5px;
  }
  .entry small {
    margin-top: 8px;
    font-size: 12px;
  }
  .entry > :global(svg) {
    color: #9ba9b2;
  }
  .event-head,
  .key-label {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .key-label {
    font-size: 11px;
    font-weight: 760;
    color: #086744;
    gap: 5px;
    background: #d6f6e5;
    padding: 3px 8px;
    border-radius: 30px;
  }
  .priority .entry {
    background: linear-gradient(100deg, #edfcf4, white 85%);
    border-color: #bde8d1;
  }
  .priority .ic,
  .marked {
    color: var(--green);
    background: #d9f7e8;
    border-color: #bfead5;
  }
  .entry:hover {
    border-color: #6bcda0;
    box-shadow: 0 3px 10px #0e45380a;
  }
  @media (max-width: 650px) {
    .moment {
      grid-template-columns: 34px minmax(0, 1fr);
      column-gap: 10px;
    }
    .moment .ic {
      width: 32px;
      height: 32px;
      margin-top: 6px;
      grid-area: 1/1;
    }
    .moment::before {
      left: 15px;
      bottom: -20px;
    }
    time {
      position: relative;
      grid-area: 1/1;
      font-size: 11px;
      align-self: start;
      margin-top: 48px;
      background: var(--page);
      text-align: center;
      z-index: 1;
    }
    .entry {
      padding: 14px;
      gap: 0;
      grid-area: 1/2;
    }
    .entry > :global(svg) {
      display: none;
    }
    .entry p {
      font-size: 13px;
    }
  }
</style>
