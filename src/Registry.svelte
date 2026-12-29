<script>
  import { api, day } from './data'
  import { Bot, Plus, ChevronDown, X, Settings2 } from '@lucide/svelte'
  let { admin, base, refresh, show } = $props()
  const flags = {
    assistant: 'Агенты',
    worker: 'Фоновая обработка',
    planner: 'Планировщик продаж',
    email: 'Почта',
    form: 'Формы',
    listing: 'Объявления',
  }
  const tasks = {
    chat: 'Чат',
    intake: 'Разбор вещей и фото',
    research: 'Поиск каналов',
    correspondence: 'Переписка',
    mapping: 'Разбор полей сайта',
    planner: 'Планировщик продаж',
  }
  const adapters = {
    responses: 'OpenAI Responses',
    compatible: 'Chat Completions',
    dify: 'Dify Chat',
    webhook: 'HTTPS webhook',
  }
  const examples = {
    responses: 'https://api.openai.com/v1/responses',
    compatible: 'https://host.example/v1/chat/completions',
    dify: 'https://api.dify.ai/v1/chat-messages',
    webhook: 'https://host.example/agent',
  }
  let form = $state(''),
    payload = $state({}),
    busy = $state(false),
    error = $state(''),
    campaign = $state(null)
  function open(type) {
    campaign = null
    form = type
    error = ''
    payload =
      type === 'policy'
        ? { routing: { ...admin.routing }, features: { ...admin.features } }
        : { adapter: 'dify', instructions: '', model: '' }
  }
  async function submit(data) {
    if (busy) return
    busy = true
    error = ''
    try {
      await api('admin/registry', data)
      form = ''
      payload = {}
      await refresh()
      show(data.op === 'test' ? 'Подключение проверено' : 'Сохранено')
    } catch (e) {
      if (form) error = e.message
      else show(e.message)
    } finally {
      busy = false
    }
  }
</script>

<div class="sheet panel">
  <div class="row">
    <h2>Агенты</h2>
    <div class="actions">
      <button class="btn" onclick={() => open('policy')}><Settings2 />Задачи и функции</button>
      <button class="btn btn-primary" onclick={() => open('create')}><Plus />Подключить</button>
    </div>
  </div>
  {#if admin.memory}
    <small role="status">
      Память Hindsight · {admin.memory.pending
        ? 'В очереди ' + admin.memory.pending
        : 'Очередь пуста'}{admin.memory.retrying
        ? ' · Повторная попытка для ' + admin.memory.retrying
        : ''}
    </small>
  {/if}
  {#each admin.agents as a}
    <div class="channel">
      <span class="ic"><Bot size={19} /></span>
      <div class="grow">
        <h3>{a.title}</h3>
        <small>
          {a.builtin && a.title === 'OpenClaw' ? 'OpenResponses' : adapters[a.adapter]} · {a.model ||
            new URL(a.endpoint).hostname} · {a.enabled ? 'Включён' : 'Отключён'}
        </small>
      </div>
      <div class="actions">
        <button class="btn" disabled={busy} onclick={() => submit({ op: 'test', id: a.id })}>
          Проверить
        </button>
        {#if !a.builtin}<button
            class="btn"
            disabled={busy}
            onclick={() => submit({ op: 'enable', id: a.id, enabled: !a.enabled })}
          >
            {a.enabled ? 'Отключить' : 'Включить'}
          </button>{/if}
      </div>
    </div>
  {/each}
  <details>
    <summary class="linkish">Вызовы агентов<ChevronDown size={16} /></summary>
    {#each admin.runs as r}<div class="kv">
        <div>
          {tasks[r.task]} · {admin.agents.find((a) => a.id === r.agent)?.title}<small>
            {day(r.createdAt)} · {r.duration ?? '…'} мс
          </small>
        </div>
        <b>{r.reason || { success: 'Успешно', started: 'В работе', error: 'Ошибка' }[r.status]}</b>
      </div>
    {:else}<p>Пока нет вызовов</p>{/each}
  </details>
</div>
{#if form}
  <button class="backdrop" aria-label="Закрыть" onclick={() => open('')}></button>
  <div class="dialog sheet" role="dialog" aria-modal="true" aria-label="Агенты">
    <div class="row dialog-title">
      <h2>{form === 'create' ? 'Новый агент' : 'Задачи и функции'}</h2>
      <button class="icon" aria-label="Закрыть" onclick={() => open('')}><X /></button>
    </div>
    <form
      onsubmit={(e) => {
        e.preventDefault()
        submit({ ...payload, op: form, campaign })
      }}
    >
      {#if form === 'create'}
        <label>Название<input required bind:value={payload.title} /></label>
        <label>
          Протокол<select bind:value={payload.adapter}>
            {#each Object.entries(adapters) as [k, v]}<option value={k}>{v}</option>{/each}
          </select>
        </label>
        <label>
          Полный URL метода<input
            required
            type="url"
            bind:value={payload.endpoint}
            placeholder={examples[payload.adapter]}
          />
        </label>
        <label>
          Ключ API<input required type="password" autocomplete="off" bind:value={payload.key} />
        </label>
        {#if ['responses', 'compatible'].includes(payload.adapter)}<label>
            Модель<input required bind:value={payload.model} />
          </label>{/if}
        <details class="fold">
          <summary>Дополнительные инструкции<ChevronDown size={16} /></summary><textarea
            aria-label="Инструкции"
            rows="3"
            bind:value={payload.instructions}></textarea>
        </details>
        <small>
          Новый агент отключён до проверки. Подключайте только доверенные сервисы без самостоятельной
          отправки писем и публикаций. После назначения они получат контекст выбранных задач.
        </small>
      {:else}
        <label>
          Область действия<select
            bind:value={campaign}
            onchange={async () => {
              await Promise.resolve()
              payload.routing = {
                ...(base.campaigns.find((c) => c.id === campaign)?.routing || admin.routing),
              }
            }}
          >
            <option value={null}>
              Вся платформа
            </option>{#each base.campaigns.filter((x) => x.creator === base.user.id) as c}<option
                value={c.id}
              >
                {c.title}
              </option>{/each}
          </select>
        </label>
        {#if !campaign}<div class="split">
            {#each Object.entries(flags) as [k, v]}<label class="check">
                <input class="checkbox" type="checkbox" bind:checked={payload.features[k]} />{v}
              </label>{/each}
          </div>{/if}
        <h3>Какой агент отвечает за задачу</h3>
        {#each Object.entries(tasks) as [k, v]}
          <label>
            {v}<select bind:value={payload.routing[k]}>
              <option value={null}>{campaign ? 'Выбор платформы' : 'Встроенный агент'}</option>
              {#each admin.agents.filter((a) => a.enabled && !(k === 'intake' && a.adapter === 'dify')) as a}<option
                  value={a.id}
                >
                  {a.title}
                </option>{/each}
            </select>
          </label>
        {/each}
        <small>
          Выключенный агент останавливает свои задачи. Укажите другого исполнителя, чтобы передать ему
          работу.
        </small>
      {/if}
      {#if error}<p class="error">{error}</p>{/if}
      <button class="btn btn-primary big" disabled={busy}>Сохранить</button>
    </form>
  </div>
{/if}
