// Legacy mail transport. Native connections never load Composio credentials.
import { gunzipSync } from 'node:zlib'
import { check } from './cms.mjs'
import { preview } from './settings.mjs'
export const address = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,30}$/i
export async function gmail(box, resource, params = {}, body) {
  check(!preview, 'Почта отключена в локальном режиме', 409)
  check(address.test(box.address) && box.key, 'Укажите подключение Gmail', 400)
  const endpoint =
    'https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(box.address) + '/' + resource
  const args = {
    toolkit_slug: 'gmail',
    endpoint,
    method: body ? 'POST' : 'GET',
    parameters: Object.entries(params).map(([name, value]) => ({
      name,
      value: String(value),
      type: 'query',
    })),
    body,
  }
  const payload = await callMcp(box, 'COMPOSIO_PROXY_EXECUTE', args)
  if (
    !body &&
    payload?.data?.remote_file_info &&
    /^(?:messages|threads)\/[a-zA-Z0-9_-]+$/.test(resource)
  ) {
    return readLargeResult(box, payload.data.remote_file_info.file_path, resource.split('/')[1])
  }
  check(
    payload?.successful && payload.data?.status === 200 && payload.data.data,
    'Проверьте доступ Composio к выбранному Gmail',
    502,
  )
  return payload.data.data
}
async function callMcp(box, name, args) {
  const response = await fetch('https://connect.composio.dev/mcp', {
    method: 'POST',
    headers: {
      'x-consumer-api-key': box.key,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
    signal: AbortSignal.timeout(90000),
  })
  check(response.ok, 'Composio временно недоступен', 502)
  const raw = (await response.text()).trim()
  const data = raw.startsWith('{')
    ? JSON.parse(raw)
    : raw
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => JSON.parse(l.slice(5)))
        .find((x) => x.id === 1)
  const result = data?.result
  const payload =
    result?.structuredContent || (result?.content?.[0]?.text ? JSON.parse(result.content[0].text) : null)
  return payload
}
// Only read the file returned by the immediately preceding scoped Gmail GET.
// The Python program is constant. No email text, filename or subject becomes code.
async function readLargeResult(box, filename, expected) {
  check(
    /^\/mnt\/files\/execute\/[A-Za-z0-9_-]+\.json$/.test(filename),
    'Неверный формат большого ответа',
    502,
  )
  const chunks = []
  let total = 1
  for (let offset = 0; offset < total; offset += 8500) {
    const code = `import json, gzip, base64
with open(${JSON.stringify(filename)}, "rb") as f:
    record = json.load(f)["results"][0]["response"]["data"]
assert record["status"]==200
data=record["data"]
def compact(p):
    p["headers"]=[h for h in p.get("headers",[]) if h.get("name","").lower() in {"from","to","cc","subject","content-type","in-reply-to","message-id","references"}]
    for child in p.get("parts",[]):
        compact(child)
for msg in data.get("messages",[data]):
    if msg.get("payload"):
        compact(msg["payload"])
packed=base64.b64encode(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)).decode()
print(str(len(packed))+":"+packed[${offset}:${offset + 8500}])`
    const part = await callMcp(box, 'COMPOSIO_REMOTE_WORKBENCH', { code_to_execute: code })
    const encoded = String(part?.data?.stdout || part?.data?.results || '').trim()
    const result = /^(\d+):([A-Za-z0-9+/=]+)$/.exec(encoded)
    check(result && Number(result[1]) <= 16000000, 'Не удалось получить большое письмо', 502)
    total = Number(result[1])
    check(result[2].length === Math.min(8500, total - offset), 'Получен неполный фрагмент письма', 502)
    chunks.push(result[2])
  }
  const doc = JSON.parse(
    gunzipSync(Buffer.from(chunks.join(''), 'base64'), { maxOutputLength: 36000000 }).toString(),
  )
  check(doc.id === expected, 'Идентификатор ответа не совпал', 502)
  return doc
}
