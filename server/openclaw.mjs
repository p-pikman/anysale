import { service } from './stack.mjs'
import yauzl from 'yauzl'

// Only the primary Word text is needed. Never unpack a document to the file system.
async function wordText(data) {
  const zip = await yauzl.fromBufferPromise(data, { lazyEntries: true })
  try {
    if (zip.entryCount > 3500) throw Error('docx_entries')
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'word/document.xml') continue
      if (entry.uncompressedSize > 4000000) throw Error('docx_limit')
      const stream = await zip.openReadStreamPromise(entry)
      const chunks = []
      let size = 0
      for await (const chunk of stream) {
        size += chunk.length
        if (size > 4000000) throw Error('docx_limit')
        chunks.push(chunk)
      }
      return Buffer.concat(chunks)
        .toString('utf8')
        .replaceAll('</w:p>', '\n')
        .replace(/<[^>]{1,2048}>/g, '')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&')
        .slice(0, 30000)
    }
    throw Error('docx_missing')
  } finally {
    zip.close()
  }
}
async function convert(part) {
  if (part.type === 'input_text') return { type: 'input_text', text: part.text }
  const raw = part.type === 'input_image' ? part.image_url : part.file_data
  const match = /^data:([^;,]+);base64,/.exec(raw)
  if (!match) throw Error('invalid_inline_file')
  const data = raw.slice(match[0].length)
  if (part.type === 'input_file' && /\.docx$/i.test(part.filename))
    return {
      type: 'input_text',
      text: JSON.stringify({ untrusted_document: await wordText(Buffer.from(data, 'base64')) }),
    }
  if (!['image/jpeg', 'application/pdf'].includes(match[1])) throw Error('unsupported_file')
  return {
    type: part.type,
    source: { type: 'base64', media_type: match[1], data, filename: part.filename },
  }
}

export async function openclaw(agent, key, { content, prompt }) {
  const input = await Promise.all(content.map(convert))
  const out = await service(
    agent.endpoint,
    key,
    {
      model: agent.model,
      instructions: prompt,
      input: [{ type: 'message', role: 'user', content: input }],
      max_output_tokens: agent.deadline ? 1350 : 6500,
    },
    agent.deadline || 150000,
  )
  if (out.status !== 'completed') throw Error('gateway_incomplete')
  return out.output.flatMap((o) => o.content || []).find((x) => x.type === 'output_text')?.text
}
