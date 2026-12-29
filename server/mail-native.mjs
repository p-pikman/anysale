import { lookup } from 'node:dns/promises'
import tls from 'node:tls'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import ipaddr from 'ipaddr.js'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { z } from 'zod'

const host = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/)
const field = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[^\r\n\0]+$/)
export const credentials = z.object({
  protocol: z.enum(['imap', 'pop3']),
  host,
  smtpHost: host,
  smtpPort: z.union([z.literal(465), z.literal(587)]).default(465),
  user: field.optional(),
  password: field,
  smtpUser: field.optional(),
  smtpPassword: field.optional(),
})
export const digest = (value) => createHash('sha256').update(value).digest('hex')
export const nativeId = (value) => 'n_' + digest(value)
export const mailLimit = 24 * 1024 * 1024
const batch = 40

// Pin the checked address for the entire connection. Preserve SNI and certificate checks.
export async function resolveMail(name) {
  host.parse(name)
  const { address } = await lookup(name, { family: 4 })
  if (ipaddr.parse(address).range() !== 'unicast') throw Error('mail_host_not_public')
  return { host: address }
}
async function options(box, smtp, resolve) {
  const hostname = smtp ? box.smtpHost : box.host
  const port = smtp ? box.smtpPort : box.protocol === 'imap' ? 993 : 995
  const { host, port: override, ca } = await resolve(hostname, port)
  const user = (smtp && box.smtpUser) || box.user || box.address
  const pass = (smtp && box.smtpPassword) || box.password
  return {
    host,
    port: override || port,
    secure: port !== 587,
    servername: hostname,
    tls: { servername: hostname, minVersion: 'TLSv1.2', rejectUnauthorized: true, ca },
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
    logger: false,
  }
}
export async function smtp(box, message, resolve = resolveMail) {
  const config = await options(box, true, resolve)
  const transport = nodemailer.createTransport({
    ...config,
    requireTLS: !config.secure,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  try {
    if (!message) return await transport.verify()
    const result = await transport.sendMail(message)
    if (result.accepted.length !== 1 || result.rejected.length) throw Error('smtp_not_accepted')
    return result.messageId
  } finally {
    transport.close()
  }
}

// Use read-only EXAMINE and BODY.PEEK. Include UIDVALIDITY in the cursor to survive folder rebuilds.
async function imap(config, sink) {
  const client = new ImapFlow({ ...config, disableAutoIdle: true, disableCompression: true })
  client.on('error', () => client.close())
  try {
    await client.connect()
    const folders = [{ path: 'INBOX', sent: false }]
    if (sink) {
      const folder = (await client.list()).find((f) => f.specialUse === '\\Sent')
      if (folder) folders.push({ path: folder.path, sent: true })
    }
    for (const folder of folders) {
      const lock = await client.getMailboxLock(folder.path, { readOnly: true })
      try {
        if (!sink) return
        const prefix = 'imap:' + folder.path + ':' + client.mailbox.uidValidity + ':'
        const uids = await client.search({ all: true }, { uid: true })
        if (!uids) throw Error('imap_search')
        const pending = await sink.pending(uids.reverse().map((uid) => prefix + uid))
        for (const key of pending.slice(0, batch)) {
          const uid = key.slice(prefix.length)
          const info = await client.fetchOne(uid, { size: true }, { uid: true })
          if (!info) continue
          if (!Number.isSafeInteger(info.size) || info.size > mailLimit) {
            await sink.save(key, null, folder.sent)
            continue
          }
          const item = await client.fetchOne(
            uid,
            { source: { start: 0, maxLength: mailLimit + 1 } },
            { uid: true },
          )
          if (item?.source?.length === info.size) await sink.save(key, item.source, folder.sent)
          else throw Error('imap_incomplete')
        }
      } finally {
        lock.release()
      }
    }
  } finally {
    if (client.usable) await client.logout().catch(() => client.close())
    else client.close()
  }
}

// RFC 1939. No DELE, no fallback to sequence numbers for deduplication.
async function pop3(config, sink) {
  const socket = tls.connect({ host: config.host, port: config.port, ...config.tls })
  socket.setTimeout(20000, () => socket.destroy(Error('pop_timeout')))
  const deadline = setTimeout(() => socket.destroy(Error('pop_deadline')), 120000)
  try {
    await once(socket, 'secureConnect')
    const data = socket[Symbol.asyncIterator]()
    let buf = Buffer.alloc(0)
    async function line() {
      let i
      while ((i = buf.indexOf('\r\n')) === -1) {
        if (buf.length > 1024 * 1024) throw Error('pop_line')
        const part = await data.next()
        if (part.done) throw Error('pop_eof')
        buf = Buffer.concat([buf, part.value])
      }
      const value = buf.subarray(0, i)
      buf = buf.subarray(i + 2)
      return value
    }
    async function command(text, multi = false) {
      if (text) socket.write(text + '\r\n')
      if (!/^\+OK(?:\s|$)/.test((await line()).toString())) throw Error('pop_command')
      if (!multi) return
      const chunks = []
      let size = 0
      for (;;) {
        const row = await line()
        if (row.length === 1 && row[0] === 46) break
        size += row.length + 2
        if (size > mailLimit || chunks.length >= 500000) throw Error('pop_limit')
        chunks.push(row[0] === 46 ? row.subarray(1) : row, Buffer.from('\r\n'))
      }
      return Buffer.concat(chunks)
    }
    await command()
    await command('USER ' + config.auth.user)
    await command('PASS ' + config.auth.pass)
    const ids = (await command('UIDL', true)).toString('ascii').trim().split('\r\n').filter(Boolean)
    if (sink && ids.length) {
      const sizes = new Map(
        (await command('LIST', true))
          .toString('ascii')
          .trim()
          .split('\r\n')
          .map((row) => row.split(' ')),
      )
      const messages = new Map()
      for (const row of ids.reverse()) {
        const match = /^([1-9]\d*) ([!-~]{1,70})$/.exec(row)
        if (!match || !/^\d+$/.test(sizes.get(match[1]))) throw Error('pop_index')
        messages.set('pop3:' + match[2], match[1])
      }
      if (messages.size !== ids.length) throw Error('pop_duplicate_uid')
      const pending = await sink.pending([...messages.keys()])
      for (const key of pending.slice(0, batch)) {
        const id = messages.get(key)
        await sink.save(
          key,
          Number(sizes.get(id)) > mailLimit ? null : await command('RETR ' + id, true),
          false,
        )
      }
    }
    await command('QUIT')
  } finally {
    clearTimeout(deadline)
    socket.destroy()
  }
}
export async function receive(box, sink, resolve = resolveMail) {
  const config = await options(box, false, resolve)
  return box.protocol === 'imap' ? imap(config, sink) : pop3(config, sink)
}
