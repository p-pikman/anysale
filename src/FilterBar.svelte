<script>
  import { SlidersHorizontal, Search, X } from '@lucide/svelte'
  let {
    query = $bindable(''),
    placeholder,
    active = [],
    reset,
    onsearch = () => {},
    children,
    extra,
  } = $props()
  let expanded = $state(false)
  const filters = $derived(active.filter(Boolean))
</script>

<div class="querybar">
  <div class="queryline">
    <div class="field-icon grow">
      <Search size={17} /><input
        aria-label={placeholder}
        {placeholder}
        type="search"
        bind:value={query}
        oninput={onsearch}
      />
    </div>
    <button
      class={['btn', { applied: filters.length || expanded }]}
      aria-label="Фильтры"
      aria-expanded={expanded}
      onclick={() => (expanded = !expanded)}
    >
      <SlidersHorizontal /><span>Фильтры</span>{#if filters.length}<b>{filters.length}</b>{/if}
    </button>
    {@render extra?.()}
  </div>
  {#if expanded}
    <div class="facets">
      {@render children()}
      {#if filters.length}<button class="linkish" onclick={reset}>Сбросить</button>{/if}
    </div>
  {:else if filters.length}
    <button class="filter-chip" onclick={reset} title="Сбросить фильтры">
      {filters.join(' · ')}<X size={14} />
    </button>
  {/if}
</div>

<style>
  .querybar {
    margin-bottom: 16px;
    min-width: 0;
    container-type: inline-size;
  }
  .queryline,
  .facets,
  .filter-chip {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .queryline {
    font-size: 14px;
  }
  .queryline .btn {
    min-height: 44px;
  }
  .filter-chip,
  .applied {
    color: var(--green);
    background: var(--mint);
    border-color: #b7e5cd;
  }
  .filter-chip {
    font-size: 13px;
    border-radius: 10px;
    padding: 7px 10px;
    margin-top: 8px;
    font-weight: 650;
    overflow-wrap: anywhere;
    max-width: 100%;
    text-align: left;
  }
  .facets {
    flex-wrap: wrap;
    margin-top: 10px;
    font-size: 14px;
  }
  .facets :global(select) {
    width: auto;
    max-width: 100%;
    flex: 0 1 245px;
  }
  @container (max-width:530px) {
    .queryline .btn span {
      display: none;
    }
    .queryline .btn {
      min-width: 44px;
      padding-inline: 10px;
    }
    .facets :global(select) {
      flex: 1 1 130px;
    }
    .queryline input {
      font-size: 16px;
    }
  }
</style>
