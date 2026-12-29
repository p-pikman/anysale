<script>
  import { Ellipsis, ChevronDown, X } from '@lucide/svelte'
  import { onMount } from 'svelte'
  let { label = 'Ещё', title = 'Действия', children, compact = false, plain = false } = $props()
  let trigger, box
  function place() {
    if (!box?.open || !trigger) return
    const r = trigger.getBoundingClientRect()
    const above = r.bottom + 8 + box.offsetHeight > innerHeight - 12 && r.top > box.offsetHeight + 20
    box.style.setProperty(
      '--pos-x',
      Math.max(12, Math.min(innerWidth - box.offsetWidth - 12, r.right - box.offsetWidth)) + 'px',
    )
    box.style.setProperty(
      '--pos-y',
      Math.max(
        12,
        Math.min(
          innerHeight - box.offsetHeight - 12,
          above ? r.top - 8 - box.offsetHeight : r.bottom + 8,
        ),
      ) + 'px',
    )
  }
  function show() {
    box.showModal()
    place()
    box.querySelector('.options button:not([disabled])')?.focus({ preventScroll: true })
  }
  onMount(() => {
    const dialog = box
    function dismiss(e) {
      if (e.target.closest('.options button,.options a')) dialog.close()
      else if (e.target === dialog) {
        const r = dialog.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          dialog.close()
      }
    }
    dialog.addEventListener('click', dismiss, true)
    window.addEventListener('resize', place)
    return () => {
      dialog.removeEventListener('click', dismiss, true)
      window.removeEventListener('resize', place)
    }
  })
</script>

<button
  type="button"
  class={['more-trigger', { btn: !plain, plain, compact }]}
  aria-label={compact ? title : label}
  aria-haspopup="dialog"
  bind:this={trigger}
  onclick={show}
>
  {#if compact}<Ellipsis size={20} />{:else}{label}<ChevronDown size={16} />{/if}
</button>
<dialog class="action-menu" aria-label={title} bind:this={box}>
  <header>
    <b>{title}</b><button type="button" class="icon" aria-label="Закрыть" onclick={() => box.close()}>
      <X size={18} />
    </button>
  </header>
  <div class="options">{@render children()}</div>
</dialog>

<style>
  .more-trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 42px;
  }
  .more-trigger.compact {
    width: 42px;
    padding: 0;
    justify-content: center;
  }
  .plain {
    color: var(--green);
    font-size: 14px;
    font-weight: 680;
  }
  .action-menu {
    position: fixed;
    inset: var(--pos-y, 10%) auto auto var(--pos-x, 12px);
    margin: 0;
    border: 1px solid var(--line);
    border-radius: 16px;
    box-shadow: 0 12px 48px #132f3428;
    padding: 8px;
    width: min(306px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    overflow: auto;
    background: white;
    color: var(--ink);
    overscroll-behavior: contain;
  }
  .action-menu::backdrop {
    background: #152c371c;
  }
  .action-menu header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1px 3px 6px 12px;
    border-bottom: 1px solid var(--line);
    margin-bottom: 4px;
    gap: 10px;
    font-size: 14px;
  }
  .action-menu .options :global(button) {
    display: flex;
    gap: 11px;
    width: 100%;
    min-height: 45px;
    padding: 10px 12px;
    align-items: center;
    text-align: left;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 630;
    line-height: 1.35;
    color: var(--ink);
  }
  .action-menu .options :global(button:hover) {
    background: #f2f8f6;
  }
  .action-menu .options :global(button:focus-visible) {
    outline-offset: -3px;
  }
  .action-menu .options :global(button.danger) {
    color: #a03939;
  }
  .options :global(svg) {
    width: 18px;
    height: 18px;
  }
  @media (max-width: 650px) {
    .plain {
      font-size: 13px;
    }
    .action-menu {
      inset: auto 0 0;
      width: 100%;
      max-width: none;
      max-height: 88dvh;
      border-radius: 21px 21px 0 0;
      padding: 12px 12px calc(16px + env(safe-area-inset-bottom));
    }
    .action-menu::backdrop {
      background: #112d3b55;
    }
    .action-menu .options :global(button) {
      min-height: 49px;
      font-size: 15px;
    }
  }
</style>
