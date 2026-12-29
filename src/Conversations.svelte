<script>
  import { api, day } from './data'
  import { MessagesSquare, ChevronRight, ChevronDown } from '@lucide/svelte'
  let { campaign, lot } = $props()
  let rows = $state([]),
    expanded = $state(false),
    error = $state('')
  const stages = {
    offer: 'Предложение',
    question: 'Есть вопрос',
    referral: 'Новый контакт',
    declined: 'Отказ',
    receipt: 'Автоответ',
    waiting: 'Ждём ответ',
    other: 'Диалог',
  }
  $effect(() => {
    const url = 'campaigns/' + campaign + '/conversations/' + lot
    let alive = true
    rows = []
    expanded = false
    error = ''
    async function read() {
      if (document.hidden) return
      try {
        const data = await api(url)
        if (alive) {
          rows = data
          error = ''
        }
      } catch (e) {
        if (alive) error = e.message
      }
    }
    read()
    const timer = setInterval(read, 45000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  })
</script>

{#if rows.length || error}
  <section class="sheet exchanges">
    <h3><MessagesSquare size={19} />Переговоры <small>{rows.length}</small></h3>
    {#if error}<p class="error">{error}</p>{/if}
    {#each expanded ? rows : rows.slice(0, 3) as r}
      <a href={'/threads/' + campaign + '/' + r.id}>
        <div>
          <div class="meta">
            <span class={{ active: ['offer', 'referral', 'question'].includes(r.brief?.stage) }}>
              {stages[r.brief?.stage] || (r.latest === 'sent' ? 'Мы ответили' : 'Получен ответ')}
            </span><small>{day(r.at)}</small>
          </div>
          <b>{r.address}</b>
          <p>{r.brief?.summary || r.title}</p>
        </div>
        <ChevronRight size={17} />
      </a>
    {/each}
    {#if rows.length > 3}<button class="linkish" onclick={() => (expanded = !expanded)}>
        {expanded ? 'Свернуть' : 'Все переговоры · ' + rows.length}<ChevronDown size={16} />
      </button>{/if}
  </section>
{/if}

<style>
  .exchanges {
    margin-top: 22px;
    padding: clamp(16px, 3vw, 26px);
    overflow-wrap: anywhere;
  }
  h3,
  a,
  .meta {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  h3 {
    margin: 0 0 14px;
  }
  a {
    justify-content: space-between;
    padding: 15px 0;
    border-top: 1px solid var(--line);
    color: inherit;
    text-decoration: none;
  }
  a > div {
    min-width: 0;
  }
  a:hover b {
    color: var(--green);
  }
  .meta {
    flex-wrap: wrap;
    margin-bottom: 7px;
  }
  .meta span {
    font-size: 12px;
    border-radius: 20px;
    background: #f1f5f4;
    padding: 4px 10px;
    font-weight: 650;
  }
  .meta span.active {
    background: #def7ea;
    color: var(--green);
  }
  p {
    color: var(--muted);
    font-size: 14px;
    line-height: 1.55;
    margin: 5px 0 0;
  }
  button {
    margin-top: 8px;
  }
</style>
