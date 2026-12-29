import { randomInt, createHmac } from 'node:crypto'
import { cms, add, first, byId, check, sql, token, hash, exclusive } from './cms.mjs'
import { owner, allowed, preview } from './settings.mjs'
import { address } from './mail.mjs'

const sign = (email, code) =>
  createHmac('sha256', process.env.PAYLOAD_SECRET)
    .update(email + ':' + code)
    .digest('hex')
export function emailOf(value) {
  const email = String(value || '')
    .trim()
    .toLowerCase()
  check(email.length <= 250 && address.test(email), 'Введите корректный email', 400)
  return email
}
export async function limit(key, max, seconds) {
  const { rows } = await sql.query(
    "insert into limits values($1,1,now()+$2*interval '1 sec') on conflict(key) do update set count=case when limits.until_at<now() then 1 else limits.count+1 end,until_at=case when limits.until_at<now() then excluded.until_at else limits.until_at end returning count",
    [hash(key), seconds],
  )
  check(rows[0].count <= max, 'Слишком много попыток. Попробуйте позже', 429)
}
const permitted = (email) => (preview ? email === owner : allowed.has(email))
const cookie = '__Host-anysale'
const sessionId = (req) =>
  hash(
    (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookie + '='))
      ?.slice(cookie.length + 1) || '',
  )
export async function sessionUser(raw) {
  if (!raw.includes(cookie + '=')) return null
  const hashId = sessionId({ headers: { cookie: raw } })
  const session = (
    await sql.query('select person from web_sessions where id=$1 and until_at>now()', [hashId])
  ).rows[0]
  const user = session && (await byId('people', session.person))
  return user?.status === 'active' && permitted(user.email) ? user : null
}
export function installAuth(api) {
  api.post('/auth/code', async (req, res) => {
    const email = emailOf(req.body.email)
    check(permitted(email), 'Этот адрес не добавлен в список доступа', 403)
    await limit('address:' + email, 1, 55)
    await limit('code:' + req.ip, 12, 900)
    await limit('send-code', 95, 3600)
    const code = String(randomInt(100000, 1000000))
    await sql.query(
      "insert into login_codes values($1,$2,now()+interval '10 min',0) on conflict(email) do update set digest=$2,until_at=excluded.until_at,tries=0",
      [email, sign(email, code)],
    )
    try {
      if (preview) console.log('[local preview] One-time code:', code)
      else
        await cms.sendEmail({
          to: email,
          subject: 'anysale · Код для входа',
          text:
            'Ваш код для входа в anysale — ' +
            code +
            '.\n\nКод действует 10 минут. Введите его только в окне входа anysale. Если вы не запрашивали код, проигнорируйте это письмо.',
        })
    } catch {
      check(false, 'Не удалось доставить код. Повторите через минуту', 502)
    }
    res.json({ ok: true, preview })
  })
  api.post('/auth/login', async (req, res) => {
    const email = emailOf(req.body.email)
    check(permitted(email), 'Этот адрес не добавлен в список доступа', 403)
    await limit('login:' + req.ip, 30, 900)
    const code = String(req.body.code || '')
    const result = await sql.query(
      'update login_codes set tries=tries+1 where email=$1 and tries<6 and until_at>now() returning digest',
      [email],
    )
    const digest = sign(email, code)
    check(
      result.rows[0]?.digest === digest &&
        (
          await sql.query('delete from login_codes where email=$1 and digest=$2 returning email', [
            email,
            digest,
          ])
        ).rowCount === 1,
      'Неверный или просроченный код',
      400,
    )
    const user = await exclusive(
      'user:' + email,
      async () =>
        (await first('people', { email })) ||
        add('people', { email, role: 'user', status: 'active', name: email.split('@')[0] }),
    )
    check(user.status === 'active')
    const id = token()
    await sql.query("insert into web_sessions values($1,$2,now()+interval '30 days')", [
      hash(id),
      user.id,
    ])
    res
      .cookie(cookie, id, {
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 30 * 86400000,
      })
      .json({ ok: true })
  })
  api.post('/auth/logout', async (req, res) => {
    await sql.query('delete from web_sessions where id=$1', [sessionId(req)])
    res.clearCookie(cookie, { secure: true, httpOnly: true, path: '/' }).json({ ok: true })
  })
  api.use(async (req, res, next) => {
    const auth = await cms.auth({ headers: new Headers({ cookie: req.headers.cookie || '' }) })
    req.user = auth.user
    check(req.user?.status === 'active', 'Войдите в кабинет', 401)
    next()
  })
}
