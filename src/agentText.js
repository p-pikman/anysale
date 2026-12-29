import { marked } from 'marked'

// Earlier agents used Unicode bullets in otherwise valid Markdown.
function normaliseBullets(text) {
  let fence = ''
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
      if (marker) {
        if (!fence) fence = marker[1]
        else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = ''
        return line
      }
      return fence ? line : line.replace(/^( {0,3})[•‣▪][ \t\u00a0]*/u, '$1- ')
    })
    .join('\n')
}

export function parseAnswer(text) {
  const source = String(text ?? '')
  try {
    return marked.lexer(normaliseBullets(source), { gfm: true, breaks: true })
  } catch {
    return [{ type: 'text', text: source }]
  }
}

export function webLink(value) {
  if (
    /^\/campaigns\/[1-9]\d*\/monitor$/.test(value) ||
    /^\/tasks\?bucket=(approve|reply|confirm|fix)&campaign=[1-9]\d*(&lot=[1-9]\d*)?$/.test(value)
  )
    return value
  if (/^\/(?:lots|mail|threads\/[1-9]\d*)\/[1-9]\d*$/.test(value)) return value
  try {
    const url = new URL(value)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch {}
  return null
}

// A text-only preview can be placed inside the journal's clickable row.
export function previewAnswer(text) {
  function extract(tokens) {
    return tokens
      .map((t) => {
        if (t.type === 'list') return extract(t.items)
        if (t.type === 'table')
          return [t.header, ...t.rows]
            .flat()
            .map((c) => extract(c.tokens))
            .join(' ')
        if (t.tokens) return extract(t.tokens)
        return t.text ?? ' '
      })
      .join(' ')
  }
  return extract(parseAnswer(text)).replace(/\s+/g, ' ').trim()
}
