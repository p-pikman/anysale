import { preview, owner } from '../server/settings.mjs'

if (!preview || owner !== 'owner@example.org') {
  throw new Error('Sample data is limited to the default local preview account.')
}

const { add, first, event, settings, cms, sql, exclusive } = await import('../server/cms.mjs')
const items = [
  ['Кофемолка', 'Кухня', 85],
  ['Плёночный фотоаппарат', 'Фототехника', 240],
  ['Проигрыватель', 'Аудио', 180],
  ['Торшер', 'Свет', 120],
  ['Объектив 50 мм', 'Фототехника', 95],
  ['Полочные колонки', 'Аудио', 260],
]
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString()
const volume = [1, 2, 1, 0, 1, 0, 3, 2, 3, 1, 0, 0, 2, 3, 0, 1, 0, 2, 4, 3, 2, 1, 3, 2, 5, 4, 1, 2, 4]
try {
  await exclusive('demo', async () => {
    const person = await first('people', { email: owner })
    if (!person) throw new Error('Run npm run db:init first.')
    if (await first('campaigns', { creator: person.id })) {
      console.log('Existing campaigns found. No data added.')
      return
    }
    const campaign = await add('campaigns', {
      creator: person.id,
      title: 'Демо · Переезд',
      status: 'paused',
      settings: { ...settings, auto: false, email: false, form: false, listing: false },
    })
    const shelf = await add('shelves', { campaign: campaign.id, title: 'Для дома', status: 'running' })
    const lots = []
    for (const [title, category, price] of items) {
      const lot = await add('lots', {
        campaign: campaign.id,
        shelf: shelf.id,
        title,
        category,
        strategy: 'Баланс',
        status: lots.length < 2 ? 'sold' : 'running',
        images: [],
        details: {
          code: 'D00' + (lots.length + 1),
          description: 'Учебный пример',
          currency: 'EUR',
          price: String(price),
        },
      })
      lots.push(lot)
      if (lot.status === 'sold') {
        await add('receipts', {
          campaign: campaign.id,
          lot: lot.id,
          person: person.id,
          soldOn: ago(3 - lots.length).slice(0, 10),
          currency: 'EUR',
          grossMinor: price * 100,
          costMinor: 500,
        })
      }
    }
    let n = 0
    for (const [day, count] of volume.entries()) {
      for (let i = 0; i < count; i++) {
        const lot = lots[n++ % lots.length]
        const target = 'shop' + n + '@example.org'
        const threadId = 'sample' + n
        const title = 'Оценка · ' + lot.title
        const age = volume.length - day
        await event(
          campaign,
          lot,
          'email',
          'sent',
          title,
          target,
          { threadId, body: 'Здравствуйте! Рассматриваете ли вы выкуп этой вещи?' },
          undefined,
          ago(age),
        )
        if (n % 3 === 0 || n % 7 === 0) {
          const occurred = ago(age - 0.8)
          await event(
            campaign,
            lot,
            'email',
            'inbox',
            'Re: ' + title,
            target,
            {
              threadId,
              body: 'Добрый день! Можете прислать ещё несколько фотографий?',
              handledAt: age > 4 || lot.status === 'sold' ? occurred : null,
            },
            undefined,
            occurred,
          )
        }
      }
    }
    console.log('Sample campaign created. All events are fictional. Nothing was sent.')
  })
} finally {
  await cms.destroy()
  await sql.end()
}
