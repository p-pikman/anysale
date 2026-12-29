<script>
  import {
    Sparkles,
    ArrowUpRight,
    ArrowRight,
    X,
    ChevronDown,
    MessageCircle,
    Clock3,
  } from '@lucide/svelte'
  import { code, day } from './data'
  let { base, follow, campaign, lot = null, planning = null } = $props()
  let expanded = $state(false)
  const decisions = $derived(
    (base.plans || []).filter((p) => (!campaign || p.campaign === campaign) && (!lot || p.lot === lot)),
  )
  const shown = $derived(expanded ? decisions : decisions.slice(0, 1))
  const kind = {
    reply: 'Ответ покупателю',
    negotiate: 'Переговоры',
    review: 'Черновик',
    followup: 'Напоминание',
    listing: 'Объявление',
    materials: 'Карточка вещи',
    research: 'Поиск покупателей',
  }
  const timing = { now: 'В первую очередь', today: 'Сегодня', week: 'На этой неделе' }
</script>

{#if decisions.length || planning?.failed}
  <section class="next-steps sheet" aria-label="Советы планировщика">
    <div class="topline">
      <h3><Sparkles size={18} /> {lot ? 'Следующий шаг' : 'Совет агента'}</h3>
    </div>
    {#each shown as r (r.lot)}
      {const item = $derived(base.lots.find((x) => x.id === r.lot))}
      {#if item}
        <article>
          <div class="tagline">
            <span class={{ hot: r.plan.when === 'now' }}>{timing[r.plan.when]}</span>
            <small>{kind[r.plan.action]}</small>
            <button
              type="button"
              class="icon"
              aria-label="Скрыть совет для семьи"
              title="Скрыть совет для семьи"
              onclick={() => follow({ dismissStep: r })}
            >
              <X size={15} />
            </button>
          </div>
          {#if !lot}
            <a class="item-link" href={'/lots/' + r.lot}>
              {code(item)} · {item.title}
              <ArrowUpRight size={14} />
            </a>
          {/if}
          <h4>{r.plan.step}</h4>
          {#if r.plan.why}<details class="fold">
              <summary>Почему так<ChevronDown size={14} /></summary>
              <p>{r.plan.why}</p>
            </details>{/if}
          <div class="actions">
            {#if r.plan.eventId}
              <button type="button" class="btn" onclick={() => follow({ activity: r.plan.eventId })}>
                {r.plan.action === 'review'
                  ? 'Открыть черновик'
                  : r.plan.action === 'listing'
                    ? 'К объявлению'
                    : ['reply', 'negotiate', 'followup'].includes(r.plan.action)
                      ? 'Открыть письмо'
                      : 'К событию'}<ArrowRight />
              </button>
            {/if}
            <button type="button" class="linkish" onclick={() => follow({ discussStep: r })}>
              <MessageCircle size={16} />Обсудить с агентом
            </button>
          </div>
        </article>
      {/if}
    {:else}
      <p class="empty-note">
        <Clock3 size={15} />{planning?.pending
          ? 'Разбираю последние события по вещам.'
          : 'Пока новых рекомендаций нет.'}
      </p>
    {/each}
    {#if decisions.length > 1}
      <button
        type="button"
        class="linkish more"
        aria-expanded={expanded}
        onclick={() => (expanded = !expanded)}
      >
        {expanded ? 'Свернуть' : 'Другие рекомендации · ' + (decisions.length - 1)}<ChevronDown
          size={16}
        />
      </button>
    {/if}
    {#if planning?.enabled && planning.failed}<small>
        Не удалось завершить анализ · {planning.failed}. Следующая попытка при новом событии.
      </small>{/if}
  </section>
{/if}

<style>
  .next-steps {
    container-type: inline-size;
    margin: 0 0 20px;
    padding: 20px 22px;
    background: linear-gradient(123deg, #f1fcf6, white 80%);
    border-color: #cfe8dc;
    overflow-wrap: anywhere;
  }
  .topline,
  .tagline,
  h3,
  .item-link,
  .empty-note {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .topline {
    justify-content: space-between;
  }
  h3 {
    font-size: 16px;
    color: #146046;
  }
  article {
    margin-top: 10px;
  }
  article + article,
  .more {
    border-top: 1px solid #dfece4;
    margin-top: 16px;
    padding-top: 16px;
  }
  h4 {
    font-size: 17px;
    font-weight: 750;
    line-height: 1.38;
    margin-top: 6px;
    max-width: 76ch;
  }
  p {
    font-size: 14px;
    max-width: 84ch;
    line-height: 1.55;
    margin-top: 5px;
  }
  .tagline span {
    font-size: 12px;
    background: #dff4e8;
    color: #175d43;
    border-radius: 8px;
    padding: 4px 8px;
    font-weight: 750;
  }
  .tagline .hot {
    color: #8f5309;
    background: #fff0d3;
  }
  .tagline .icon {
    margin-left: auto;
    width: 30px;
    height: 30px;
  }
  .item-link {
    color: var(--green);
    font-size: 13px;
    font-weight: 700;
    width: fit-content;
    margin-top: 6px;
  }
  .actions {
    margin-top: 14px;
    gap: 16px;
  }
  .actions button,
  .more {
    font-size: 13px;
  }
  .more {
    width: 100%;
  }
  .more[aria-expanded='true'] :global(svg) {
    transform: rotate(180deg);
  }
  .empty-note {
    margin-top: 12px;
    color: var(--muted);
  }
  @media (max-width: 650px) {
    .next-steps {
      padding: 15px;
    }
  }
  @container (max-width:450px) {
    .actions {
      gap: 12px;
    }
    .actions .btn {
      width: 100%;
    }
    .actions .linkish {
      min-height: 32px;
    }
    .topline {
      gap: 5px;
    }
    h4 {
      font-size: 16px;
    }
  }
  .next-steps .fold {
    border: none;
    margin: 0;
  }
  .next-steps .fold summary {
    display: inline-flex;
    font-size: 13px;
    font-weight: 600;
    min-height: 30px;
  }
  .next-steps .actions {
    margin-top: 7px;
  }
  .next-steps .actions .linkish {
    font-size: 13px;
  }
</style>
