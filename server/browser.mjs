import { chromium } from 'playwright'
import { preview } from './settings.mjs'
import { lookup } from 'node:dns/promises'
import ipaddr from 'ipaddr.js'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { check, open, first } from './cms.mjs'
import { ask } from './agent.mjs'
import { attachments } from './mail.mjs'

export function publicUrl(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    check(false, 'Укажите адрес HTTPS', 400)
  }
  check(
    url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.hostname.includes('.') &&
      !ipaddr.isValid(url.hostname),
    'Требуется сайт HTTPS на стандартном порту',
    400,
  )
  return url
}
async function resolvePublic(host) {
  const { address } = await lookup(host, { family: 4 })
  check(ipaddr.parse(address).range() === 'unicast', 'Недопустимый адрес сайта', 400)
  return address
}
// Resolve once at the proxy, then dial the checked IP. Chromium still validates TLS.
async function proxy() {
  const srv = createServer((req, res) => {
    res.writeHead(403)
    res.end()
  })
  srv.on('connect', async (req, client, head) => {
    client.on('error', () => client.destroy())
    try {
      check(/^[A-Za-z0-9.-]+:443$/.test(req.url))
      const address = await resolvePublic(req.url.split(':')[0])
      const upstream = connect(443, address, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) upstream.write(head)
        client.pipe(upstream).pipe(client)
      })
      upstream.setTimeout(30000, () => upstream.destroy())
      upstream.on('error', () => client.destroy())
      client.on('close', () => upstream.destroy())
    } catch {
      client.destroy()
    }
  })
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
  return srv
}
async function session(raw, fn) {
  check(!preview, 'Интеграции отключены в локальном режиме', 409)
  const url = publicUrl(raw)
  await resolvePublic(url.hostname)
  const gateway = await proxy()
  let browser
  try {
    browser = await chromium.launch({
      proxy: { server: 'http://127.0.0.1:' + gateway.address().port, bypass: '<-loopback>' },
      args: [
        '--disable-quic',
        '--disable-background-networking',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    })
    const ctx = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false })
    await ctx.route('**/*', (route) => {
      const r = route.request()
      const dest = new URL(r.url())
      if (
        dest.protocol !== 'https:' ||
        ['media', 'font'].includes(r.resourceType()) ||
        ((r.isNavigationRequest() || !['GET', 'HEAD'].includes(r.method())) &&
          dest.origin !== url.origin)
      )
        return route.abort()
      return route.continue()
    })
    await ctx.routeWebSocket('**/*', (ws) => ws.close())
    const page = await ctx.newPage()
    page.setDefaultTimeout(10000)
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 })
    check(new URL(page.url()).origin === url.origin, 'Сайт сменил адрес. Проверьте ссылку.', 400)
    return await fn(page)
  } finally {
    await browser?.close()
    gateway.close()
  }
}
const buttons = 'button,input[type=submit],input[type=button]'
const fields = 'input:not([type=hidden]):not([type=submit]):not([type=button]),textarea,select'
const describe = async (page) =>
  page.locator(fields).evaluateAll((els) =>
    els
      .map((el, i) => ({
        i,
        label: (
          el.labels?.[0]?.innerText ||
          el.getAttribute('aria-label') ||
          el.placeholder ||
          el.name ||
          ''
        )
          .trim()
          .slice(0, 120),
        type: el.type,
        name: el.name,
        required: el.required,
        visible: !!el.getClientRects().length,
        options: Array.from(el.options || [])
          .slice(0, 80)
          .map((o) => [o.value, o.textContent.slice(0, 60)]),
      }))
      .filter((o) => o.visible || o.type === 'file')
      .slice(0, 100),
  )
const captions = async (page) =>
  page.locator(buttons).evaluateAll((els) =>
    els
      .map((el, i) => ({
        i,
        text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 100),
        visible: !!el.getClientRects().length,
      }))
      .filter((o) => o.visible && o.text),
  )
async function blocked(page) {
  const text = await page.locator('body').innerText({ timeout: 8000 })
  check(
    !/verify you are human|captcha required|unusual traffic|security verification|confirmez que vous êtes humain/i.test(
      text,
    ),
    'Сайт просит личную проверку',
    400,
  )
}
export async function inspectPage(url) {
  return session(url, async (page) => {
    await blocked(page)
    return { title: await page.title(), fields: await describe(page), buttons: await captions(page) }
  })
}
async function login(page, account) {
  const creds = open(account.cipher)
  await page.goto(creds.loginUrl, { waitUntil: 'domcontentloaded' })
  check(new URL(page.url()).origin === account.address)
  await blocked(page)
  const password = page.locator('input[type=password]:visible')
  check((await password.count()) === 1, 'Не удалось определить форму входа', 400)
  const form = password.locator('xpath=ancestor::form[1]')
  const destination = await form.evaluate((el) => el.action)
  check(new URL(destination).origin === account.address)
  const name = form.locator(
    'input[type=email]:visible,input[name*=login i]:visible,input[name*=user i]:visible,input[autocomplete=username]:visible',
  )
  check((await name.count()) === 1, 'Уточните ссылку на вход', 400)
  await name.fill(creds.login)
  await password.fill(creds.password)
  await form.locator('button[type=submit], input[type=submit],button:not([type])').first().click()
  await password.waitFor({ state: 'hidden', timeout: 10000 })
  await blocked(page)
  check(
    !(await page.locator('input[autocomplete=one-time-code]:visible').count()),
    'Требуется подтверждение входа',
    400,
  )
}
export function listingLink(raw, source) {
  const u = publicUrl(raw)
  check(
    u.hostname !== 'localhost' &&
      !/(^|\.)(local|localhost|internal|test|invalid)$/.test(u.hostname) &&
      !u.hostname.endsWith('.') &&
      !/\/(?:login|account|settings|dashboard|admin|edit|delete|preview|publish|manage|connexion|modifier|supprimer|create|new)(?:\/|$)/i.test(
        u.pathname,
      ) &&
      (u.pathname !== '/' || u.search.length > 1) &&
      !Array.from(u.searchParams.keys()).some((k) =>
        /token|password|signature|secret|session|authorization|^key$|^code$/i.test(k),
      ),
    'Укажите публичную ссылку на объявление без данных для входа',
    400,
  )
  if (/^https:\/\//i.test(source)) {
    const host = (x) => x.hostname.replace(/^www\./, '')
    check(host(u) === host(publicUrl(source)), 'Ссылка должна вести на площадку этого объявления', 400)
  }
  return u.href
}
async function publishedLink(page, url) {
  // Never treat a generic editor or a success page as a public listing.
  const link = await page
    .getByRole('link', {
      name: /^(?:view (?:my |the |your )?(?:ad|listing)|voir (?:mon |votre |l.?)?annonce|открыть объявление)$/i,
    })
    .first()
    .getAttribute('href', { timeout: 450 })
    .catch(() => null)
  try {
    const next = new URL(link || page.url(), page.url())
    if (!link && !/\/(annonces?|listings?|ads?|items?)\/[^/]+/i.test(next.pathname)) return
    if (next.origin !== url.origin || (next.pathname === url.pathname && !link)) return
    next.hash = ''
    if (!link) next.search = ''
    return listingLink(next.href, url.href)
  } catch {
    return
  }
}
export async function submitWeb(
  c,
  l,
  a,
  mark,
  openPage = session,
  match = ask,
  clicked = async () => {},
  waitMs = 15000,
) {
  const url = publicUrl(a.target)
  const account =
    a.channel === 'listing'
      ? await first('vault', { campaign: c.id, kind: 'platform', address: url.origin })
      : null
  check(
    a.channel !== 'listing' || (account?.consent?.automation && account.consent.checked),
    'Подключите созданный вами аккаунт этой площадки',
    400,
  )
  const files = await attachments(c, a.details.files)
  return openPage(a.target, async (page) => {
    if (account) {
      await login(page, account)
      await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    }
    check(new URL(page.url()).origin === url.origin)
    await blocked(page)
    const inputs = await describe(page)
    const options = await captions(page)
    const values = {
      name: c.settings.name,
      email: c.settings.contact,
      phone: c.settings.phone,
      city: c.settings.city,
      title: a.title,
      body: a.details.body,
      category: l.category,
      condition: l.details.condition,
      price: l.details.price,
      country: l.details.country,
    }
    const mapping = await match(
      'Match fields in this seller ' +
        a.channel +
        ' form to exact provided keys. Use only visible seller contact fields, listing description, upload and public price. Never check boxes, subscribe, purchase, accept terms, pay, enter credentials or choose misleading values. If unsure, return submit null. JSON {"inputs":[{"i":number,"key":"name|email|phone|city|title|body|price|category|country|condition|files","option":"only exact option value for selects"}],"submit":button index or null}',
      {
        inputs,
        options,
        keys: Object.keys(values),
        category: l.category,
        country: l.details.country,
        condition: l.details.condition,
      },
      [],
      false,
      c,
      'mapping',
    )
    const button = options.find((b) => b.i === mapping.submit)
    check(
      button &&
        /submi|send|publ|envoy|dépos|demande|estim|request|post|valider|отправ|размест/i.test(
          button.text,
        ) &&
        !/buy|pay|paid|fee|payer|acheter|subscribe|abonn|accept|оплат|купить/i.test(button.text),
      'На сайте нет однозначной кнопки подачи заявки',
      400,
    )
    const done = new Set()
    for (const entry of mapping.inputs || []) {
      const field = inputs.find((x) => x.i === entry.i)
      check(
        field && !/password|checkbox|radio|hidden/.test(field.type),
        'Площадка требует дополнительного согласия',
        400,
      )
      const locator = page.locator(fields).nth(field.i)
      if (field.type === 'file' && entry.key === 'files') {
        await locator.setInputFiles(
          files.map((f) => ({ name: f.filename, mimeType: f.contentType, buffer: f.content })),
        )
      } else {
        const value = values[entry.key]
        if (!value) continue
        check(Object.hasOwn(values, entry.key) && typeof value === 'string')
        if (field.options.length) {
          check(field.options.some(([v]) => v === entry.option))
          await locator.selectOption(entry.option)
        } else await locator.fill(value)
      }
      done.add(entry.key)
    }
    check(
      done.has('body') && (!files.length || done.has('files')),
      'На сайте не удалось добавить точный текст или все вложения',
      400,
    )
    check(
      !(await page
        .locator('input:invalid:visible,select:invalid:visible,textarea:invalid:visible')
        .count()),
      'Заполните недостающие данные профиля или проверьте обязательные поля сайта',
      400,
    )
    const before = await page.locator('body').innerText()
    check(new URL(page.url()).origin === url.origin)
    const endpoint = await page
      .locator(buttons)
      .nth(button.i)
      .evaluate((el) => el.formAction || el.form?.action || location.href)
    check(new URL(endpoint).origin === url.origin, 'Форма отправляет данные другому сайту', 409)
    const submit = page.locator(buttons).nth(button.i)
    check(
      (await submit.isEnabled()) &&
        (await captions(page)).some((b) => b.i === button.i && b.text === button.text),
    )
    const listing = a.channel === 'listing'
    const success = listing
      ? /listing (?:is )?(?:published|live)|annonce (?:est )?(publiée|en ligne)|объявление опубликовано/i
      : /^(?:thank you|merci|bien reçu)[.! ]*$|thank you for (?:contacting|your (?:message|request|enquiry|inquiry|submission))|merci (?:pour (?:votre (?:message|demande|envoi)|nous avoir contact)|de nous avoir contact)|(?:avons |bien )reçu (?:votre|la)|successfully sent|message (?:was |has been )?sent|(?:message|demande) (?:a (?:bien )?été |bien )?envoyé|заявка отправлена|спасибо за (?:вашу )?заявку/im
    const rejected =
      /could not (?:send|submit)|failed to (?:submit|send)|(?:message|request) (?:was )?not sent|échec de l.envoi|(?:message|demande) (?:n.a pas été |non )envoyé|envoi impossible|veuillez (?:remplir|corriger)|не удалось отправить|заявка не отправлена|captcha required/i
    // Only the actual submission endpoint can signal a transport failure.
    // Unrelated tracking requests and a cleared form are not rejections.
    let refused = false
    const action = new URL(endpoint)
    if (!listing)
      page.on('response', (response) => {
        const req = response.request()
        const dest = new URL(response.url())
        if (
          dest.origin === action.origin &&
          dest.pathname === action.pathname &&
          (req.method() === 'POST' || req.isNavigationRequest()) &&
          response.status() >= 400
        )
          refused = true
      })
    await mark()
    await submit.click()
    if (!listing) await clicked()
    const signal = page
      .getByText(success)
      .or(page.getByText(rejected))
      .or(
        page.locator(
          'input:user-invalid:visible,select:user-invalid:visible,textarea:user-invalid:visible',
        ),
      )
    await signal
      .first()
      .waitFor({ state: 'visible', timeout: waitMs })
      .catch(() => {})
    const after = await page
      .locator('body')
      .innerText({ timeout: 2000 })
      .catch(() => '')
    const proof = !success.test(before) && after.match(success)?.[0]
    const denied = !rejected.test(before) && rejected.test(after)
    if (!listing) {
      if (
        refused ||
        denied ||
        (!proof &&
          (await page
            .locator(
              'input:user-invalid:visible,select:user-invalid:visible,textarea:user-invalid:visible',
            )
            .count()
            .catch(() => 0)) > 0)
      )
        return { rejected: true }
      return proof ? { proof, kind: 'site_receipt' } : { kind: 'no_receipt' }
    }
    const published = await publishedLink(page, url)
    return { url: published || null, proof: denied ? null : proof || null }
  })
}
