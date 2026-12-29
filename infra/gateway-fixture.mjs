// Used only by the disposable Linux smoke job. No model traffic leaves this network namespace.
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
if (process.argv[2] === 'configure') {
  const path = 'infra/openclaw.json'
  const config = JSON.parse(readFileSync(path, 'utf8'))
  config.models = {
    providers: {
      fixture: {
        api: 'openai-completions',
        apiKey: 'local-only',
        baseUrl: 'http://127.0.0.1:18181/v1',
        models: [{ name: 'Fixture', id: 'test', contextWindow: 128000, maxTokens: 8192 }],
      },
    },
  }
  config.agents.defaults.model.primary = 'fixture/test'
  writeFileSync(process.argv[3], JSON.stringify(config))
} else {
  createServer(async (req, res) => {
    let raw = ''
    for await (const piece of req) raw += piece
    if (!raw.includes('anysale-probe')) {
      res.writeHead(400)
      res.end()
      return
    }
    const base = {
      id: 'chatcmpl-local',
      created: Math.floor(Date.now() / 1000),
      model: 'test',
      object: 'chat.completion.chunk',
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    for (const [delta, finish_reason] of [
      [{ role: 'assistant', content: '{"ok":true}' }, null],
      [{}, 'stop'],
    ]) {
      res.write(
        'data: ' + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason }] }) + '\n\n',
      )
    }
    res.end('data: [DONE]\n\n')
  }).listen(18181, '127.0.0.1')
}
