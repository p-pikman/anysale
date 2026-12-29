import assert from 'node:assert/strict'
import { fixtures } from './mail-fixture.mjs'
import { stackSettings } from '../server/stack.mjs'
import { stack } from '../server/settings.mjs'
import { nativeReceipt, nativeSend, parseNative, syncNative } from '../server/mail-sync.mjs'
import { first, add, edit, settings, seal, event, sql, list, init, byId } from '../server/cms.mjs'
import { drainMemory, recall } from '../server/memory.mjs'
import { invoke } from '../server/providers.mjs'
import { simpleParser } from 'mailparser'

export async function stackSuite() {
  const { box, resolve, mail, letters, close } = await fixtures()
  const user = await first('people', { role: 'admin' })
  const account = await add('vault', {
    person: user.id,
    kind: 'mail',
    address: box.address,
    label: 'IMAP',
    cipher: seal(box),
  })
  box.id = account.id
  const c = await add('campaigns', {
    creator: user.id,
    mailbox: account.id,
    title: 'Private',
    status: 'paused',
    settings,
  })
  const shelf = await add('shelves', { campaign: c.id, title: 'Box', status: 'paused' })
  const l = await add('lots', {
    campaign: c.id,
    shelf: shelf.id,
    title: 'Private item',
    status: 'paused',
    category: 'Private category',
    strategy: 'Цена',
  })
  const buyer = 'buyer@example.org'
  const msg = { from: box.address, to: buyer, subject: 'Offer', text: 'Private details' }
  try {
    const receipt = await nativeSend(box, { ...msg }, null, 'offer-123', resolve)
    const original = (await simpleParser(letters[0])).messageId
    const check = await nativeReceipt(box, { target: buyer, identity: 'offer-123' })
    assert.equal(check.messages[0].id, receipt.id)
    await event(c, l, 'email', 'sent', 'Offer', buyer, {
      mid: receipt.id,
      threadId: receipt.threadId,
      body: msg.text,
    })
    const source =
      'From: ' +
      buyer +
      '\r\nTo: ' +
      box.address +
      '\r\nMessage-ID: <reply@example.org>\r\nIn-Reply-To: ' +
      original +
      '\r\nSubject: Re: Offer\r\n\r\nPrivate body\r\n'
    mail(source)
    assert.equal((await syncNative(account, box, resolve)).saved, 1)
    assert.equal((await syncNative(account, box, resolve)).saved, 0)
    assert.equal((await syncNative(account, { ...box, protocol: 'pop3' }, resolve)).saved, 0)
    assert.equal(
      (await first('mailstore', { person: user.id, mid: receipt.id })).body,
      'Private details',
    )
    const incoming = await list('activity', { campaign: c.id, status: 'inbox' })
    assert.equal(incoming.length, 1)
    const reply = incoming[0]
    assert.equal(reply.lot, l.id)
    assert.equal(reply.details.threadId, receipt.id)
    assert.equal((await first('mailstore', { activity: reply.id })).body, 'Private body')
    await assert.rejects(
      nativeSend(box, { ...msg, to: 'wrong@example.org' }, reply.details.mid, '2', resolve),
    )
    await nativeSend(box, { ...msg }, reply.details.mid, '3', resolve)
    assert.equal((await simpleParser(letters[1])).inReplyTo, '<reply@example.org>')
    const restricted = await parseNative(
      Buffer.from(source.replace('Private body', 'Verification code 1234')),
      false,
      box.address,
    )
    assert.ok(restricted.restricted && !restricted.body)
    mail(source.replace('reply@', 'unrelated@').replace(buyer, 'stranger@example.org'))
    await sql.query('DELETE FROM native_seen WHERE box=$1', [account.id])
    assert.equal((await syncNative(account, box, resolve)).saved, 1)
    assert.equal((await list('activity', { campaign: c.id, status: 'inbox' })).length, 1)
    console.log(
      'PASS direct mail delivery, reply headers, TLS IMAP and POP3 replay, privacy and archive',
    )
  } finally {
    close()
  }

  const previous = global.fetch
  const gateway = stackSettings(
    { OPENCLAW_GATEWAY_TOKEN: 'fixture', HINDSIGHT_API_KEY: 'memory-fixture' },
    false,
  )
  Object.assign(stack, gateway)
  await init()
  await init()
  const built = await first('agents', { builtin: true })
  assert.equal(built.title, 'OpenClaw')
  await sql.query('UPDATE sales_memory SET due=NULL WHERE campaign<>$1', [c.id])
  const docs = []
  let failing = true
  const response = (value) => Response.json(value)
  global.fetch = async (url, opts) => {
    const body = opts.body && JSON.parse(opts.body)
    assert.equal(opts.redirect, 'error')
    if (url === built.endpoint) {
      assert.equal(opts.headers.Authorization, 'Bearer fixture')
      assert.equal(body.model, 'openclaw/default')
      if (body.instructions.includes('Web search is provided separately'))
        return response({
          status: 'completed',
          output: [
            {
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    contacts: [
                      {
                        channel: 'email',
                        target: 'invented@example.org',
                        source: 'https://example.org',
                      },
                      { channel: 'email', target: 'buyer@example.org', source: 'https://example.org' },
                    ],
                  }),
                },
              ],
            },
          ],
        })
      assert.equal(body.input[0].content[1].source.media_type, 'image/jpeg')
      assert.equal(body.input[0].content[2].source.media_type, 'application/pdf')
      assert.ok(!body.user && !body.previous_response_id)
      return response({
        status: 'completed',
        output: [{ content: [{ type: 'output_text', text: '{"ok":true}' }] }],
      })
    }
    assert.equal(opts.headers.Authorization, 'Bearer memory-fixture')
    assert.ok(url.startsWith(gateway.memory.origin + '/v1/default/banks/anysale-' + c.id + '-'))
    assert.doesNotMatch(opts.body || '', /Private|@|fixture/)
    if (failing) return new Response(null, { status: 503 })
    if (url.endsWith('/memories')) {
      docs.push(body.items[0])
      return response({ success: true })
    }
    if (url.endsWith('/reflect')) return response({ text: 'test hypothesis' })
    if (url.endsWith('/recall'))
      return response({
        results: [
          { document_id: docs[0].document_id, text: 'safe' },
          { document_id: 'event-999999', text: 'stale' },
        ],
      })
    if (opts.method === 'DELETE') {
      docs.push(url)
      return response({})
    }
    throw Error('unexpected request')
  }
  try {
    const result = await invoke({
      task: 'chat',
      campaign: c,
      instructions: 'test',
      content: [
        { type: 'input_text', text: 'input' },
        { type: 'input_image', image_url: 'data:image/jpeg;base64,YQ==' },
        { type: 'input_file', file_data: 'data:application/pdf;base64,YQ==', filename: 'test.pdf' },
      ],
    })
    assert.ok(result.ok)
    const prev = process.env.OPENAI_API_KEY
    delete process.env.OPENAI_API_KEY
    try {
      const research = await invoke({
        campaign: c,
        research: true,
        task: 'research',
        instructions: 'test',
        content: [
          {
            type: 'input_text',
            text: JSON.stringify({
              suggestions: [{ recipient: 'buyer@example.org', url: 'https://example.org' }],
            }),
          },
        ],
      })
      assert.deepEqual(
        research.contacts.map((x) => x.target),
        ['buyer@example.org'],
      )
    } finally {
      process.env.OPENAI_API_KEY = prev
    }
    assert.equal(await drainMemory(), 'retry')
    await sql.query('UPDATE sales_memory SET due=now() WHERE campaign=$1', [c.id])
    failing = false
    assert.equal(await drainMemory(), 'retained')
    assert.equal(await drainMemory(), 'retained')
    assert.equal(await drainMemory(), 'reflected')
    assert.equal(await drainMemory(), 'idle')
    assert.ok(docs[0].tags.includes('item_id:' + l.id))
    const [history] = await recall(c, l)
    assert.equal(history.examples.length, 1)
    assert.equal(history.hypothesis, 'test hypothesis')
    failing = true
    assert.equal(await recall(c, l), null)
    failing = false
    const sourceId = Number(docs[0].document_id.slice(6))
    const source = await byId('activity', sourceId)
    await edit('activity', sourceId, { details: { ...source.details, kind: 'amount' } })
    assert.equal(await drainMemory(), 'retained')
    assert.equal(docs.at(-1).document_id, docs[0].document_id)
    await sql.query('DELETE FROM activity WHERE id=$1', [sourceId])
    assert.equal(await drainMemory(), 'deleted')
    assert.ok(docs.at(-1).endsWith('/documents/' + docs[0].document_id))
    assert.equal((await recall(c, l))[0].examples.length, 0)
    console.log(
      'PASS default OpenClaw route, Hindsight SQL queue, retries, recall, reflection, correction and removal',
    )
  } finally {
    global.fetch = previous
  }
}
