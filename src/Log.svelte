<script>
  import FilterBar from './FilterBar.svelte'
  import { previewAnswer } from './agentText'

  import { statusOf, api, day, channel, kinds, code, status, attention } from './data'
  import { Mail, Inbox, Newspaper, ClipboardList, History, ChevronRight, Check } from '@lucide/svelte'
  /**
   * @typedef {Object} Props
   * @property {any} campaign
   * @property {any} lotId
   * @property {any} revision
   * @property {any} [lots]
   * @property {any} open
   * @property {string} [filter]
   */

  /** @type {Props} */
  let { campaign, lotId, revision, lots = [], open, filter = $bindable('all') } = $props()
  let query = $state(''),
    kind = $state(''),
    page = $state(1),
    rows = $state([]),
    pages = $state(1),
    loading = $state(false),
    error = $state(''),
    seq = 0
  async function load(id, l, k, f, q, p) {
    if (!id) return
    const n = ++seq
    const params = new URLSearchParams({ filter: f, channel: k, page: p, q })
    if (l) params.set('lot', l)
    loading = true
    try {
      const data = await api('campaigns/' + id + '/events?' + params)
      if (n !== seq) return
      rows = data.rows
      pages = Math.max(1, data.pages)
      error = ''
      if (page > pages) page = pages
    } catch (e) {
      if (n === seq) error = e.message
    } finally {
      if (n === seq) loading = false
    }
  }

  $effect(() => {
    const args = [campaign, lotId, kind, filter, query, page, revision]
    const timer = setTimeout(() => load(...args), 180)
    return () => clearTimeout(timer)
  })
  $effect(() => {
    if (filter || lotId || campaign) page = 1
  })
</script>

<FilterBar
  bind:query
  placeholder="Адресат, тема или текст"
  onsearch={() => (page = 1)}
  active={[
    channel[kind],
    filter !== 'all' &&
      (status[filter] ||
        {
          attention: 'Письма и черновики',
          dispatch: 'В очереди',
          open: 'В работе',
          done: 'Все касания',
        }[filter]),
  ]}
  reset={() => {
    kind = ''
    filter = 'all'
    page = 1
  }}
>
  <select aria-label="Канал" bind:value={kind} onchange={() => (page = 1)}>
    <option value="">Все каналы</option>{#each Object.entries(channel) as [v, k]}<option value={v}>
        {k}
      </option>{/each}
  </select>
  <select aria-label="Статус" bind:value={filter} onchange={() => (page = 1)}>
    <option value="all">Все статусы</option><option value="done">Все касания</option><option
      value="dispatch"
    >
      Очередь и отправка
    </option><option value="attention">Письма и черновики</option><option value="open">
      В работе
    </option>{#each ['review', 'queued', 'sending', 'sent', 'inbox', 'submitted', 'live', 'unknown', 'blocked', 'analysis', 'change', 'cancelled', 'expired'] as v}<option
        value={v}
      >
        {status[v]}
      </option>{/each}
  </select>
</FilterBar>
{#if error}<p class="error">{error}</p>{/if}
<div class="sheet list">
  {#each rows as a}
    {const lot = $derived(lots.find((x) => x.id === a.lot))}
    {const EventIcon = $derived(
      a.status === 'inbox'
        ? Inbox
        : { email: Mail, form: ClipboardList, listing: Newspaper, system: History }[a.channel],
    )}
    <button class="log-row" onclick={() => open(a)}>
      <span class="ic"><EventIcon size={18} /></span>
      <span class="row-title">
        <small>{lot ? code(lot) + ' · ' + lot.title : channel[a.channel]}</small><b>
          {a.title || channel[a.channel]}
        </b><span>
          {a.target ||
            (a.channel === 'system' && a.status === 'analysis'
              ? previewAnswer(a.details.body)
              : a.details.body)}
        </span>
      </span>
      <span class="meta">
        <span class={'status ' + a.status}>
          {a.status === 'inbox' && a.details.handledAt
            ? 'Разобрано'
            : a.channel === 'system' && a.status === 'blocked'
              ? 'Поиск отложен'
              : (a.status === 'inbox' && kinds[a.details.kind]) || statusOf(a)}
        </span><small>{day(a.occurred)}</small>
      </span><ChevronRight size={15} />
    </button>
  {:else}<p class="empty">{loading ? 'Загрузка…' : 'Событий по этому фильтру пока нет.'}</p>{/each}
</div>
{#if pages > 1}<div class="pagination">
    <button class="btn" disabled={page === 1} onclick={() => page--}>Назад</button>{page} из {pages}<button
      class="btn"
      disabled={page === pages}
      onclick={() => page++}
    >
      Дальше
    </button>
  </div>{/if}
