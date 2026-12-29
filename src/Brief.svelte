<script>
  import { Sparkles, ArrowRight, ChevronDown } from '@lucide/svelte'
  let { brief, source, onsource } = $props()
</script>

{#if brief}
  <section class="sheet digest">
    <h3><Sparkles size={18} />Суть переписки</h3>
    <p>{brief.summary}</p>
    {#if brief.insights.length}
      <details class="fold">
        <summary>Детали · {brief.insights.length}<ChevronDown size={15} /></summary>
        <ul>
          {#each brief.insights as point}<li>{point}</li>{/each}
        </ul>
      </details>
    {/if}
    <div>
      <b>Следующий шаг</b>
      <p>{brief.step}</p>
    </div>
    {#if source}<a class="linkish" href={source} onclick={onsource}>
        К ключевому письму <ArrowRight size={15} />
      </a>{/if}
  </section>
{/if}

<style>
  .digest {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 13px;
    border: 1px solid #cfeadb;
    background: linear-gradient(112deg, #eefaf4, #fff);
    padding: clamp(17px, 3vw, 26px);
    margin: 18px 0 24px;
    overflow-wrap: anywhere;
    line-height: 1.55;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 9px;
    color: var(--green);
    font-size: 17px;
  }
  p,
  h3,
  ul {
    margin: 0;
  }
  ul {
    padding-left: 1.3em;
    list-style: disc;
  }
  li + li {
    margin-top: 7px;
  }
  li::marker {
    color: var(--green);
  }
  .digest div {
    border-top: 1px solid #cfe8dc;
    padding-top: 12px;
  }
  b {
    color: var(--green);
    display: block;
    margin-bottom: 3px;
    font-size: 14px;
  }
  a {
    justify-self: start;
  }
</style>
