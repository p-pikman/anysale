import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, TLSSocket, createSecureContext } from 'node:tls'
import { createServer as plainServer } from 'node:net'
import { randomBytes } from 'node:crypto'

function cert() {
  const folder = mkdtempSync(join(tmpdir(), 'anysale-tls-'))
  const exe =
    process.platform === 'win32'
      ? join(process.env.ProgramFiles, 'Git', 'usr', 'bin', 'openssl.exe')
      : 'openssl'
  try {
    execFileSync(
      existsSync(exe) ? exe : 'openssl',
      [
        'req',
        '-newkey',
        'rsa:2048',
        '-x509',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=mail.example.org',
        '-addext',
        'subjectAltName=DNS:mail.example.org',
        '-keyout',
        'key',
        '-out',
        'cert',
      ],
      { cwd: folder, stdio: 'pipe' },
    )
    return { key: readFileSync(join(folder, 'key')), cert: readFileSync(join(folder, 'cert')) }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

export async function fixtures() {
  const tls = cert()
  const commands = [],
    letters = []
  const servers = new Map()
  const box = {
    protocol: 'imap',
    address: 'seller@example.org',
    host: 'mail.example.org',
    smtpHost: 'mail.example.org',
    smtpPort: 465,
    password: randomBytes(24).toString('hex'),
  }
  let body =
    'From: buyer@example.org\r\nTo: seller@example.org\r\nMessage-ID: <in@example.org>\r\nSubject: Test\r\n\r\n.Asking\r\n'
  const setup = async (port, welcome, handler) => {
    const server = createServer(tls, (socket) => {
      socket.on('error', () => {})
      const write = (s) => socket.write(s + '\r\n')
      write(welcome)
      let buffer = ''
      const session = {}
      socket.on('data', (chunk) => {
        buffer += chunk.toString()
        while (buffer.includes('\r\n')) {
          const i = buffer.indexOf('\r\n')
          const line = buffer.slice(0, i)
          buffer = buffer.slice(i + 2)
          handler(line, write, session, socket)
        }
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    servers.set(port, server)
  }
  await setup(995, '+OK local', (line, write) => {
    const verb = line.split(' ')[0]
    commands.push(verb)
    if (verb === 'PASS' && line !== 'PASS ' + box.password) return write('-ERR auth')
    if (verb === 'UIDL') return write('+OK\r\n1 unique-id\r\n.')
    if (verb === 'LIST') return write('+OK\r\n1 ' + Buffer.byteLength(body) + '\r\n.')
    if (verb === 'RETR') return write('+OK\r\n' + body.replace(/^\./gm, '..') + '.')
    write('+OK')
  })
  await setup(465, '220 example.org ESMTP', (line, write, state) => {
    if (state.data) {
      if (line !== '.') {
        state.text += line + '\n'
        return
      }
      letters.push(state.text)
      state.data = false
      return write('250 OK')
    }
    const verb = line.split(' ')[0]
    commands.push(verb)
    if (verb === 'EHLO') return write('250-mail.example.org\r\n250 AUTH PLAIN')
    if (verb === 'AUTH')
      return write(
        Buffer.from(line.split(' ')[2], 'base64')
          .toString()
          .endsWith('\0' + box.password)
          ? '235 OK'
          : '535 denied',
      )
    if (verb === 'DATA') {
      state.data = true
      state.text = ''
      return write('354 go')
    }
    write(verb === 'QUIT' ? '221 bye' : '250 OK')
  })
  const upgrade = plainServer((socket) => {
    const answer = (line) => socket.write(line + '\r\n')
    socket.on('error', () => {})
    answer('220 mail.example.org ready')
    socket.once('data', (line) => {
      if (!line.toString().startsWith('EHLO')) return socket.destroy()
      answer('250-local\r\n250 STARTTLS')
      socket.once('data', (data) => {
        if (data.toString().trim() !== 'STARTTLS') return socket.destroy()
        commands.push('STARTTLS')
        answer('220 Begin TLS')
        const secured = new TLSSocket(socket, {
          isServer: true,
          secureContext: createSecureContext(tls),
        })
        secured.on('error', () => {})
        secured.on('data', (chunk) => {
          const verb = chunk.toString().trim().split(' ')[0]
          secured.write(
            verb === 'EHLO'
              ? '250-local\r\n250 AUTH PLAIN\r\n'
              : verb === 'AUTH'
                ? '235 OK\r\n'
                : '221 bye\r\n',
          )
        })
      })
    })
  })
  upgrade.listen(0, '127.0.0.1')
  await once(upgrade, 'listening')
  servers.set(587, upgrade)
  await setup(993, '* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN SASL-IR] ready', (line, write, state) => {
    const [tag, verb] = line.split(' ')
    commands.push(verb)
    if (verb === 'CAPABILITY') write('* CAPABILITY IMAP4rev1 AUTH=PLAIN SASL-IR')
    if (verb === 'LIST' || verb === 'LSUB') write('* LIST (\\HasNoChildren) "/" "INBOX"')
    if (verb === 'EXAMINE') {
      write('* FLAGS (\\Seen)\r\n* 1 EXISTS\r\n* OK [UIDVALIDITY 11] ready\r\n* OK [UIDNEXT 2] ready')
      return write(tag + ' OK [READ-ONLY] done')
    }
    if (verb === 'UID' && line.includes(' SEARCH ')) write('* SEARCH 1')
    if (verb === 'UID' && line.includes(' FETCH ')) {
      if (line.includes('BODY.PEEK'))
        write('* 1 FETCH (UID 1 BODY[]<0> {' + Buffer.byteLength(body) + '}\r\n' + body + ')')
      else write('* 1 FETCH (UID 1 RFC822.SIZE ' + Buffer.byteLength(body) + ')')
    }
    if (verb === 'LOGOUT') write('* BYE')
    write(tag + ' OK done')
  })
  return {
    box,
    commands,
    letters,
    mail: (value) => {
      body = value
    },
    resolve: async (_, port) => ({
      host: '127.0.0.1',
      ca: tls.cert,
      port: servers.get(port).address().port,
    }),
    close: () => servers.forEach((server) => server.close()),
  }
}
