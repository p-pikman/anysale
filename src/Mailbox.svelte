<script>
  import FilterBar from './FilterBar.svelte'
  import Brief from './Brief.svelte'
  import AgentAnswer from './AgentAnswer.svelte'
  import { api, day, plural } from './data'
  import {
    Mail,
    ArrowLeft,
    Send,
    Lock,
    Paperclip,
    Search,
    ChevronRight,
    RefreshCw,
    ArrowUp,
    Sparkles,
    ExternalLink,
  } from '@lucide/svelte'
  let { base, show, target = $bindable(null), follow } = $props()
  let rows = $state([]),
    pages = $state(1),
    page = $state(1),
    count = $state(0),
    q = $state(''),
    direction = $state(''),
    account = $state('')
  let chosen = $state([]),
    request = $state('Сравни условия и выдели, кому стоит ответить в первую очередь.'),
    report = $state(null)
  let sale = $state(null),
    selected = $state(null),
    messages = $state([]),
    notes = $state([]),
    busy = $state(false),
    draft = $state(''),
    answering = $state(false),
    refresh = $state(0),
    seq = 0
  const preview = (m) => (m.direction === 'sent' ? m.toLine : m.fromLine) || 'Без адреса'
  const quick = ['Подведи итог переписки', 'Выдели предложения и сроки', 'Подготовь ответ']
  $effect(() => {
    history.replaceState(null, '', target ? '/mail/' + target : '/')
  })
  async function load(id, args) {
    const index = ++seq
    busy = true
    try {
      if (id) {
        const data = await api('archive/' + id)
        if (index !== seq) return
        sale = data.sale
        messages = data.messages
        selected = messages.find((x) => x.id === id)
        notes = data.notes
      } else {
        const data = await api('archive?' + new URLSearchParams(args))
        if (index !== seq) return
        rows = data.rows
        pages = data.pages
        count = data.count
      }
    } catch (e) {
      target = null
      show(e.message)
    } finally {
      if (index === seq) busy = false
    }
  }
  $effect(() => {
    const id = target,
      args = { q, direction, account, page }
    refresh
    if (!id) base.user
    const t = setTimeout(() => load(id, args), id ? 0 : 160)
    return () => clearTimeout(t)
  })
  async function sync() {
    try {
      await api('archive/sync', {})
      show('Проверяю почту. Письма появятся в архиве автоматически.')
      setTimeout(() => refresh++, 4500)
    } catch (e) {
      show(e.message)
    }
  }
  async function compare() {
    if (!chosen.length || !request.trim() || answering) return
    answering = true
    try {
      report = await api('archive/compare', { ids: chosen, question: request })
    } catch (e) {
      show(e.message)
    } finally {
      answering = false
    }
  }
  async function ask(question) {
    if (!selected || !question?.trim() || answering) return
    answering = true
    const id = selected.id
    try {
      const note = await api('archive/' + id + '/ask', { question })
      if (id === target) {
        notes = [...notes, note]
        draft = ''
      }
    } catch (e) {
      show(e.message)
    } finally {
      answering = false
    }
  }
  function choose(id) {
    target = id
    draft = ''
    selected = null
    window.scrollTo(0, 0)
  }
</script>

{#if !target}
  <FilterBar
    bind:query={q}
    placeholder="Поиск по почте"
    onsearch={() => (page = 1)}
    active={[direction === 'sent' ? 'Отправленные' : direction ? 'Входящие' : '', account]}
    reset={() => {
      direction = ''
      account = ''
      page = 1
    }}
  >
    {#snippet extra()}<button
        class="icon"
        aria-label="Обновить почту"
        disabled={busy || !base.accounts.length}
        onclick={sync}
      >
        <RefreshCw size={18} />
      </button>{/snippet}
    <select aria-label="Папка" bind:value={direction} onchange={() => (page = 1)}>
      <option value="">Все письма</option><option value="inbox">Входящие</option><option value="sent">
        Отправленные
      </option>
    </select>
    <select aria-label="Ящик" bind:value={account} onchange={() => (page = 1)}>
      <option value="">Все ящики</option>{#each base.accounts as a}<option>{a.address}</option>{/each}
    </select>
  </FilterBar>
  <small class="private">
    <Lock size={14} />{plural(count, 'письмо', 'письма', 'писем')} · Личный архив
  </small>
  {#if chosen.length}
    <section class="sheet panel">
      <div class="row">
        <b>Выбрано {chosen.length} из 20</b><button
          class="linkish"
          onclick={() => {
            chosen = []
            report = null
          }}
        >
          Снять выбор
        </button>
      </div>
      <textarea rows="2" aria-label="Задача для агента" bind:value={request}></textarea>
      <button class="btn btn-primary" disabled={answering || !request.trim()} onclick={compare}>
        <Sparkles />{answering ? 'Сравниваю…' : 'Разобрать выбранные письма'}
      </button>
      {#if report}
        <div class="letter"><AgentAnswer text={report.answer} /></div>
        {#each report.sources as source, i}<button class="linkish" onclick={() => choose(source.id)}>
            [{i + 1}] {source.subject}
          </button>{/each}
      {/if}
    </section>
  {/if}
  <div class="sheet list">
    {#each rows as m (m.id)}
      <div class="select-row">
        <input
          type="checkbox"
          class="checkbox"
          aria-label={'Выбрать · ' + m.subject}
          disabled={answering || m.restricted || (chosen.length >= 20 && !chosen.includes(m.id))}
          value={m.id}
          bind:group={chosen}
          onchange={() => (report = null)}
        />
        <button class="log-row" onclick={() => choose(m.id)}>
          <span class="ic">
            {#if m.restricted}<Lock size={17} />{:else if m.direction === 'sent'}<Send
                size={17}
              />{:else}<Mail size={17} />{/if}
          </span>
          <span class="row-title">
            <small>{m.direction === 'sent' ? 'Кому · ' : 'От · '}{preview(m)}</small><b>
              {m.subject}
            </b><span>{m.body || ''}</span>
          </span>
          <span class="meta">
            {#if m.files?.length}<Paperclip size={15} />{/if}<small>{day(m.occurred)}</small>
          </span><ChevronRight size={16} />
        </button>
      </div>
    {:else}<p class="empty">
        {busy
          ? 'Проверяю архив…'
          : base.accounts.length
            ? 'В этом разделе пока нет писем.'
            : 'Подключите ящик, чтобы собрать переписку в одном месте.'}
      </p>{/each}
  </div>
  {#if pages > 1}<div class="pagination">
      <button
        class="btn"
        disabled={page === 1}
        onclick={() => {
          page--
          window.scrollTo(0, 0)
        }}
      >
        Назад
      </button>{page} из {pages}<button
        class="btn"
        disabled={page === pages}
        onclick={() => {
          page++
          window.scrollTo(0, 0)
        }}
      >
        Дальше
      </button>
    </div>{/if}
{:else}
  <button class="linkish" onclick={() => choose(null)}><ArrowLeft size={17} />К письмам</button>
  {#if selected}
    <div class="subheading">
      <h2>{selected.subject}</h2>
      <small>{plural(messages.length, 'письмо', 'письма', 'писем')} в цепочке</small>
    </div>
    {#if sale && base.campaigns.some((c) => c.id === sale.campaign)}
      <a class="linkish" href={'/threads/' + sale.campaign + '/' + sale.thread}>
        Переговоры по вещи <ChevronRight size={16} />
      </a>
      <Brief brief={sale.brief} source={null} />
    {/if}
    <div class="thread">
      <section>
        {#each messages as m}
          <article class={['sheet', { focus: selected.id === m.id }]}>
            <button class="line" onclick={() => choose(m.id)}>
              <div>
                <b>{preview(m)}</b><small>
                  {m.direction === 'sent' ? 'Отправлено' : 'Получено'} · {day(m.occurred)}
                </small>
              </div>
              {#if m.id !== selected.id}<ChevronRight size={18} />{/if}
            </button>
            {#if selected.id === m.id}
              <details class="fold">
                <summary>Адреса письма<ChevronRight size={14} /></summary><small>
                  От · {m.fromLine}
                </small><small>Кому · {m.toLine}</small>
                {#if m.ccLine}<small>Копия · {m.ccLine}</small>{/if}
              </details>
              <div class="letter">
                {m.restricted
                  ? 'Код или ссылка входа не сохраняются в архиве.'
                  : m.body || 'В письме нет текста.'}
              </div>
              {#each m.files || [] as f}<div class="file">
                  <Paperclip size={15} />{f.name} · {Math.ceil(f.bytes / 1024)} КБ
                </div>{/each}
              <div class="actions">
                {#if !m.mid.startsWith('n_')}<a
                    class="linkish"
                    href={'https://mail.google.com/mail/u/?authuser=' +
                      encodeURIComponent(m.account) +
                      '#all/' +
                      m.mid}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Оригинал в Gmail<ExternalLink size={15} />
                  </a>{/if}
                {#if m.activity}<button class="linkish" onclick={() => follow({ activity: m.activity })}>
                    Событие кампании<ChevronRight size={15} />
                  </button>{/if}
              </div>
            {/if}
          </article>
        {/each}
      </section>
      <section class="sheet advice">
        <h3><Sparkles size={18} />Разбор с агентом</h3>
        <small>Личный разбор · до 30 писем цепочки</small>
        {#each notes as note}<div class="message mine">{note.question}</div>
          <div class="message"><AgentAnswer text={note.answer} /></div>{/each}
        {#if selected.restricted}<p>Служебные письма о доступе исключены из анализа.</p>
        {:else}
          <details class="fold">
            <summary>Примеры вопросов<ChevronRight size={15} /></summary>{#each quick as prompt}<button
                class="prompt"
                disabled={answering}
                onclick={() => ask(prompt)}
              >
                {prompt}<ChevronRight size={16} />
              </button>{/each}
          </details>
          <form
            onsubmit={(e) => {
              e.preventDefault()
              ask(draft)
            }}
          >
            <textarea
              rows="3"
              aria-label="Вопрос агенту"
              placeholder="Спросите по переписке…"
              bind:value={draft}></textarea>
            <button class="btn btn-primary" disabled={answering || !draft.trim()}>
              {answering ? 'Разбираю…' : 'Спросить'}<ArrowUp />
            </button>
          </form>
        {/if}
      </section>
    </div>
  {:else}<p class="empty">Открываю переписку…</p>{/if}
{/if}

<style>
  .select-row {
    display: flex;
    align-items: center;
    padding-left: 17px;
  }
  .select-row + .select-row {
    border-top: 1px solid var(--line);
  }
  .select-row .checkbox {
    flex: none;
    width: 18px;
    height: 18px;
    border-radius: 6px;
    color: var(--green);
  }
  .select-row:has(:checked) {
    background: var(--mint);
  }
  .private {
    margin: 0 0 15px;
  }
  .thread {
    display: grid;
    grid-template-columns: minmax(0, 1.65fr) minmax(290px, 1fr);
    gap: 20px;
    align-items: start;
  }
  article,
  .advice {
    padding: 20px;
    margin-bottom: 14px;
    overflow-wrap: anywhere;
  }
  article.focus {
    border-color: #9cdbbc;
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    text-align: left;
    width: 100%;
    gap: 8px;
  }
  .line small,
  .advice small {
    margin-top: 7px;
  }
  .advice h3 {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .advice {
    position: sticky;
    top: 16px;
    max-height: calc(100dvh - 45px);
    overflow: auto;
  }
  .letter,
  .actions {
    margin-top: 15px;
  }
  .file {
    margin-top: 8px;
  }
  .letter {
    max-height: 62dvh;
    overflow: auto;
  }
  form {
    display: grid;
    gap: 10px;
    margin-top: 16px;
  }
  @media (max-width: 990px) {
    .thread {
      display: block;
    }
    .advice {
      position: static;
      max-height: none;
    }
    .letter {
      max-height: 47dvh;
    }
    .log-row .meta {
      max-width: 76px;
    }
  }
</style>
