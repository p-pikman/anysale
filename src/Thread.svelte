<script>
  import { api, code, day, plural } from './data'
  import { tick } from 'svelte'
  import Brief from './Brief.svelte'
  import { ArrowLeft, ChevronRight, Sparkles, MailOpen, Send, ChevronDown } from '@lucide/svelte'
  let { campaign, thread, lots, follow, ask, navigate, enabled } = $props()
  let data = $state(null),
    error = $state(''),
    waiting = $state(false)
  const lot = $derived(lots.find((l) => l.id === data?.lot))
  let attempt = $state(0)
  async function reveal() {
    await tick()
    const id = location.hash.slice(1)
    if (!/^message-\d+$/.test(id)) return
    const node = document.getElementById(id)
    if (!node) return
    node.querySelector('details').open = true
    node.scrollIntoView({ block: 'start' })
  }
  $effect(() => {
    const url = 'threads/' + campaign + '/' + thread
    const analyze = enabled,
      retry = attempt
    let live = true,
      timer
    data = null
    error = ''
    waiting = false
    async function read(first = false) {
      if (!first && document.hidden) {
        timer = setTimeout(read, 15000)
        return
      }
      try {
        const r = await api(url)
        if (!live) return
        data = r
        if (first && location.hash) reveal()
        const hasReply = r.messages.some((m) => m.status === 'inbox')
        if (
          first &&
          analyze &&
          hasReply &&
          !r.brief &&
          (!r.asked || (retry && r.failed)) &&
          (!r.failed || retry)
        ) {
          await api(url + '/analyze', {})
          if (!live) return
        }
        waiting = analyze && hasReply && !r.brief && (!r.failed || (first && retry))
        timer = setTimeout(read, waiting ? 10000 : 60000)
      } catch (e) {
        if (live) {
          error = e.message
          waiting = false
        }
      }
    }
    read(true)
    return () => {
      live = false
      clearTimeout(timer)
    }
  })
</script>

<svelte:window onhashchange={reveal} />
<button class="linkish" onclick={() => navigate('log')}><ArrowLeft size={16} />К переписке</button>
{#if error}<p class="error">{error}</p>{/if}
{#if data}
  <div class="heading">
    <h1>{data.messages[0]?.title || 'Цепочка писем'}</h1>
    <button
      class="btn"
      onclick={() =>
        ask(
          'Разбери цепочку писем по событию №' +
            data.messages.at(-1).id +
            '. Какие условия и что делать дальше?',
        )}
    >
      <Sparkles />Разобрать с агентом
    </button>
  </div>
  {#if lot}<a class="linkish" href={'/lots/' + lot.id}>
      {code(lot)} · {lot.title}<ChevronRight size={16} />
    </a>{/if}
  <Brief
    onsource={reveal}
    brief={data.brief}
    source={data.brief ? '#message-' + data.brief.source : null}
  />
  {#if waiting}<p class="wait" role="status">
      <Sparkles size={16} />Агент разберёт переписку в фоне. Можно закрыть страницу.
    </p>
  {:else if data.failed && enabled}<button class="linkish" onclick={() => attempt++}>
      Повторить разбор
    </button>
  {:else if !data.messages.some((m) => m.status === 'inbox')}<p class="wait">
      Письмо отправлено. Ответа пока нет.
    </p>{/if}
  <div class="subheading">
    <h3>Переписка</h3>
    <small>{plural(data.messages.length, 'письмо', 'письма', 'писем')} · новые сверху</small>
  </div>
  {#each [...data.messages].reverse() as m, i (m.id)}
    <article id={'message-' + m.id} class="sheet">
      <details class="previous" open={i === 0}>
        <summary>
          <span class="ic">
            {#if m.status === 'sent'}<Send size={17} />{:else}<MailOpen size={17} />{/if}
          </span>
          <span class="grow">
            <b>{m.status === 'sent' ? 'Кому' : 'От кого'} · {m.target}</b><small>
              {day(m.occurred)}{m.external && m.status === 'sent'
                ? ' · Отправлено из почтового клиента'
                : ''}
            </small>
          </span>
          <ChevronDown size={16} />
        </summary>
        <div class="letter">{m.text || 'В письме нет текста.'}</div>
        {#if m.quote}<details>
            <summary>Предыдущая переписка в цитате</summary>
            <div class="letter">{m.quote}</div>
          </details>{/if}
        <button class="linkish" onclick={() => follow({ activity: m.id })}>
          Открыть письмо <ChevronRight size={16} />
        </button>
      </details>
    </article>
  {/each}
{:else if !error}<span class="loading loading-spinner"></span>{/if}

<style>
  .heading {
    margin-top: 18px;
  }
  article {
    margin-top: 10px;
    padding: 12px 16px;
  }
  .previous > summary {
    list-style: none;
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 14px;
  }
  .previous > summary::-webkit-details-marker {
    display: none;
  }
  .previous[open] > summary > :global(svg) {
    transform: rotate(180deg);
  }
  .previous > button,
  .previous > details {
    margin-top: 10px;
  }
  article {
    scroll-margin: 90px;
    grid-template-columns: minmax(0, 1fr);
  }
  article:target {
    outline: 2px solid #51bb89;
  }
  h1,
  .grow {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .grow {
    flex: 1 1 190px;
  }
  .wait {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 20px;
    font-size: 14px;
    color: var(--muted);
  }
  .letter {
    max-height: 55dvh;
    overflow: auto;
    overflow-wrap: anywhere;
  }
  summary {
    cursor: pointer;
    color: var(--muted);
    font-size: 13px;
  }
  details .letter {
    margin-top: 10px;
    color: var(--muted);
  }
</style>
