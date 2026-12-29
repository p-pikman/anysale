export function serviceOrigin(value) {
  const url = new URL(value)
  if (
    url.origin !== value ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname))
    )
  )
    throw Error('Service must use a bare loopback or HTTPS origin')
  return url.origin
}

export function stackSettings(env, preview) {
  const legacy = !env.AGENT_PROVIDER && !env.OPENCLAW_GATEWAY_TOKEN && env.COMPOSIO_CONSUMER_KEY
  const agent = env.AGENT_PROVIDER || (legacy ? 'openai' : 'openclaw')
  const memory = env.MEMORY_PROVIDER || (agent === 'openclaw' ? 'hindsight' : 'off')
  if (!['openai', 'openclaw'].includes(agent) || !['hindsight', 'off'].includes(memory))
    throw Error('Invalid agent or memory provider')
  const claw = agent === 'openclaw'
  const gateway = serviceOrigin(env.OPENCLAW_URL || 'http://127.0.0.1:18789')
  const endpoint = claw ? gateway + '/v1/responses' : 'https://api.openai.com/v1/responses'
  const model = claw ? 'openclaw/default' : env.SALE_MODEL?.trim() || null
  const key = (claw ? env.OPENCLAW_GATEWAY_TOKEN : env.OPENAI_API_KEY)?.trim()
  const namespace = env.HINDSIGHT_NAMESPACE || 'anysale'
  if (!/^[a-zA-Z0-9_-]{1,36}$/.test(namespace)) throw Error('Invalid HINDSIGHT_NAMESPACE')
  const memoryKey = env.HINDSIGHT_API_KEY?.trim()
  const origin = serviceOrigin(env.HINDSIGHT_URL || 'http://127.0.0.1:8888')
  if (!preview && memory === 'hindsight' && !memoryKey)
    throw Error('Set HINDSIGHT_API_KEY or disable memory')
  if (!preview && claw && !key) throw Error('Set OPENCLAW_GATEWAY_TOKEN')
  return {
    claw,
    key,
    builtin: {
      title: claw ? 'OpenClaw' : 'OpenAI',
      adapter: 'responses',
      model,
      endpoint,
      enabled: !preview && !!key,
    },
    memory: !preview && memory === 'hindsight' ? { key: memoryKey, origin, namespace } : null,
  }
}

export async function service(url, key, body, timeout, method = 'POST') {
  const r = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (method === 'DELETE' && r.status === 404) return {}
  if (!r.ok) throw Error('provider_http_' + r.status)
  let size = 0
  const data = []
  for await (const part of r.body || []) {
    size += part.length
    if (size > 4000000) throw Error('response_limit')
    data.push(part)
  }
  return size ? JSON.parse(Buffer.concat(data).toString()) : {}
}
