<script>
  import { parseAnswer, webLink } from './agentText'
  let { text } = $props()
  const spaced = (value) =>
    value.replace(/(\d) (?=\d{3}(?:\D|$))/g, '$1\u202f').replace(/(\d) (?=[€$£₽])/g, '$1\u00a0')
  const tokens = $derived(parseAnswer(text))
</script>

<!-- Render only known Markdown structures. All text, including raw HTML, stays escaped. -->
{#snippet render(nodes)}
  {#each nodes as node}
    {#if node.type === 'paragraph'}
      <p>{@render render(node.tokens)}</p>
    {:else if node.type === 'heading'}
      <svelte:element this={'h' + Math.min(6, node.depth + 2)}>
        {@render render(node.tokens)}
      </svelte:element>
    {:else if node.type === 'strong'}
      <strong>{@render render(node.tokens)}</strong>
    {:else if node.type === 'em'}
      <em>{@render render(node.tokens)}</em>
    {:else if node.type === 'del'}
      <del>{@render render(node.tokens)}</del>
    {:else if node.type === 'list'}
      <svelte:element this={node.ordered ? 'ol' : 'ul'} start={node.ordered ? node.start : undefined}>
        {#each node.items as item}
          <li>{@render render(item.tokens)}</li>
        {/each}
      </svelte:element>
    {:else if node.type === 'table'}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              {#each node.header as col}<th>{@render render(col.tokens)}</th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each node.rows as row}<tr>
                {#each row as col}<td>{@render render(col.tokens)}</td>{/each}
              </tr>{/each}
          </tbody>
        </table>
      </div>
    {:else if node.type === 'blockquote'}
      <blockquote>{@render render(node.tokens)}</blockquote>
    {:else if node.type === 'link'}
      {const href = $derived(webLink(node.href))}
      {#if href}<a
          {href}
          class={{ reference: href.startsWith('/') }}
          target="_blank"
          rel="noopener noreferrer"
        >
          {@render render(node.tokens)}
        </a>
      {:else}{@render render(node.tokens)}{/if}
    {:else if node.type === 'image'}
      {node.text}
    {:else if node.type === 'code'}
      <pre><code>{node.text}</code></pre>
    {:else if node.type === 'codespan'}
      <code>{node.text}</code>
    {:else if node.type === 'br'}
      <br />
    {:else if node.type === 'hr'}
      <hr />
    {:else if node.type === 'checkbox'}
      {node.checked ? '☑ ' : '☐ '}
    {:else if node.tokens}
      {@render render(node.tokens)}
    {:else if node.type !== 'space'}
      {node.type === 'text' ? spaced(node.text) : (node.text ?? node.raw)}
    {/if}
  {/each}
{/snippet}

<div class="agent-answer">{@render render(tokens)}</div>

<style>
  .agent-answer {
    white-space: normal;
    overflow-wrap: anywhere;
    color: var(--ink);
    line-height: 1.55;
    min-width: 0;
  }
  .agent-answer :global(:is(p, ul, ol, blockquote, pre, .table-wrap)) {
    margin: 0 0 0.76em;
    color: inherit;
    line-height: inherit;
  }
  .agent-answer :global(:is(h3, h4, h5, h6)) {
    font-size: 1.07em;
    font-weight: 780;
    line-height: 1.35;
    margin: 1.1em 0 0.42em;
  }
  .agent-answer :global(:first-child) {
    margin-top: 0;
  }
  .agent-answer :global(:last-child) {
    margin-bottom: 0;
  }
  .agent-answer :global(strong) {
    font-weight: 780;
  }
  .agent-answer :global(ul) {
    list-style: disc outside;
    padding-left: 1.12em;
  }
  .agent-answer :global(ol) {
    list-style: decimal outside;
    padding-left: 1.55em;
  }
  .agent-answer :global(li) {
    padding-left: 0.2em;
  }
  .agent-answer :global(li::marker) {
    color: var(--green);
    font-weight: 800;
  }
  .agent-answer :global(li + li) {
    margin-top: 0.7em;
  }
  .agent-answer :global(li :is(ul, ol)) {
    margin-top: 0.35em;
  }
  .agent-answer :global(li li + li) {
    margin-top: 0.3em;
  }
  .agent-answer :global(blockquote) {
    padding-left: 0.8em;
    border-left: 3px solid #70cba1;
    color: #435966;
  }
  .agent-answer :global(hr) {
    border: none;
    border-top: 1px solid #ccdcd5;
    margin: 1em 0;
  }
  .agent-answer :global(a) {
    font-weight: 650;
    color: var(--green);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .agent-answer :global(.reference) {
    display: inline-block;
    vertical-align: baseline;
    line-height: 1.45;
    max-width: 100%;
    margin: 2px 0;
    padding: 3px 8px;
    border: 1px solid #bee5d0;
    background: #f6fff9;
    border-radius: 8px;
    font-size: 0.92em;
    text-decoration: none;
  }
  .agent-answer :global(.reference)::after {
    content: ' ↗';
    white-space: nowrap;
  }
  .agent-answer :global(.reference:hover) {
    background: #dcf7ea;
  }
  .agent-answer :global(code) {
    font-size: 0.92em;
    white-space: break-spaces;
    background: #e4ece9;
    border-radius: 4px;
    padding: 0.05em 0.24em;
  }
  .agent-answer :global(pre) {
    padding: 0.7em;
    background: #e4ece9;
    border-radius: 8px;
    white-space: pre-wrap;
  }
  .agent-answer :global(pre code) {
    padding: 0;
  }
  .agent-answer :global(.table-wrap) {
    max-width: 100%;
    overflow-x: auto;
    border: 1px solid #d5e0dc;
    border-radius: 8px;
  }
  .agent-answer :global(table) {
    border-collapse: collapse;
    font-size: 0.93em;
    width: 100%;
    text-align: left;
    background: #ffffffa8;
  }
  .agent-answer :global(:is(th, td)) {
    padding: 7px 9px;
    min-width: 7em;
    vertical-align: top;
  }
  .agent-answer :global(th) {
    background: var(--mint);
    font-weight: 750;
  }
  .agent-answer :global(td) {
    border-top: 1px solid var(--line);
  }
</style>
