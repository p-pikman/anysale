// Payload is private to the application. No public REST or GraphQL surface.
const deny = () => false
const access = { create: deny, read: deny, update: deny, delete: deny, readVersions: deny }
const field = (name, type = 'text', opts = {}) => ({ name, type, ...opts })
const txt = (name, required = false) => field(name, 'text', { required })
const long = (name) => field(name, 'textarea')
const rel = (name, relationTo, required = true) =>
  field(name, 'relationship', { relationTo, required, index: true })
const join = (name, collection, on) => field(name, 'join', { collection, on, defaultLimit: 0 })
const many = (name) => field(name, 'relationship', { relationTo: 'mediafiles', hasMany: true })
const choice = (name, options) => field(name, 'select', { options, required: true, index: true })
const state = (...options) => choice('status', options)
const unique = (name) => field(name, 'text', { required: true, unique: true })
const flag = (name, defaultValue = false) => field(name, 'checkbox', { defaultValue })
const group = (name, fields) => field(name, 'group', { fields })
const date = (name, index = false) => field(name, 'date', { index })
const col = (slug, fields, extra = {}) => ({
  slug,
  fields,
  access,
  timestamps: true,
  lockDocuments: false,
  ...extra,
})
const versions = { maxPerDoc: 20 }
const campaign = () => rel('campaign', 'campaigns')
const entity = (name, slug) => rel(name, slug, false)
const lifecycle = () => state('running', 'paused', 'archived')
const scope = async ({ data, originalDoc, req, collection, operation }) => {
  const c = data.campaign ?? originalDoc?.campaign
  const get = async (slug, id) =>
    req.payload.findByID({ collection: slug, id, req, depth: 0, select: { campaign: true, lot: true } })
  if (operation === 'update' && c !== originalDoc.campaign) throw Error('Immutable campaign')
  const refs = { lot: 'lots', shelf: 'shelves', contact: 'contacts', thread: 'threads' }
  for (const [key, slug] of Object.entries(refs)) {
    const id = data[key]
    if (id && id !== originalDoc?.[key] && (await get(slug, id)).campaign !== c)
      throw Error('Cross-campaign reference')
  }
  if (collection.slug === 'activity') {
    if (operation === 'update') {
      for (const k of ['lot', 'identity', 'target', 'channel', 'title', 'contact'])
        if (k in data && data[k] !== originalDoc[k]) throw Error('Immutable envelope')
      if (
        data.status &&
        data.status !== originalDoc.status &&
        !transitions[originalDoc.status]?.includes(data.status)
      )
        throw Error('Invalid transition')
      for (const key of ['body', 'parent', 'attachments'])
        if (
          key in (data.details || {}) &&
          JSON.stringify(data.details[key] ?? null) !== JSON.stringify(originalDoc.details[key] ?? null)
        )
          throw Error('Immutable message')
    } else if (data.details?.parent) {
      const parent = await get('activity', data.details.parent)
      if (parent.campaign !== c || parent.lot !== data.lot) throw Error('Invalid reply')
    }
  }
  return data
}
const transitions = {
  review: ['queued', 'outdated', 'cancelled'],
  blocked: ['review', 'queued', 'outdated', 'cancelled'],
  queued: ['sending', 'cancelled', 'review', 'blocked', 'outdated'],
  sending: ['unknown', 'live', 'submitted', 'sent', 'blocked'],
  unknown: ['sent', 'live', 'submitted', 'cancelled'],
}
const scoped = (slug, fields, extra = {}) =>
  col(slug, [campaign(), ...fields], { hooks: { beforeChange: [scope] }, ...extra })
const sources = () => field('sources', 'array', { fields: [txt('name'), txt('recipient'), txt('url')] })
export const tasks = ['chat', 'intake', 'research', 'correspondence', 'mapping', 'planner']
export const features = ['assistant', 'worker', 'email', 'form', 'listing', 'planner']
const routing = () =>
  group(
    'routing',
    tasks.map((name) => entity(name, 'agents')),
  )
export const collections = [
  col(
    'people',
    [
      unique('email'),
      txt('name', true),
      choice('role', ['admin', 'user']),
      state('active', 'disabled'),
      join('projects', 'campaigns', 'creator'),
    ],
    {
      auth: {
        disableLocalStrategy: true,
        useSessions: false,
        strategies: [
          {
            name: 'email-code',
            authenticate: async ({ headers }) => {
              const { sessionUser } = await import('./auth.mjs')
              const user = await sessionUser(headers.get('cookie') || '')
              return { user: user ? { ...user, collection: 'people', _strategy: 'email-code' } : null }
            },
          },
        ],
      },
    },
  ),
  col(
    'families',
    [
      txt('title', true),
      rel('founder', 'people'),
      field('members', 'text', { hasMany: true }),
      join('projects', 'campaigns', 'family'),
    ],
    { versions },
  ),
  col(
    'campaigns',
    [
      txt('title', true),
      rel('creator', 'people'),
      entity('family', 'families'),
      lifecycle(),
      entity('mailbox', 'vault'),
      txt('legacy'),
      group('settings', [
        flag('email', true),
        flag('form', true),
        flag('listing'),
        flag('auto'),
        field('goal', 'number', { min: 1, max: 500, required: true }),
        txt('market', true),
        txt('language', true),
        txt('name'),
        txt('contact'),
        txt('phone'),
        txt('city'),
        sources(),
      ]),
      routing(),
      join('collections', 'shelves', 'campaign'),
      join('events', 'activity', 'campaign'),
      join('contacts', 'contacts', 'campaign'),
    ],
    { versions },
  ),
  scoped('shelves', [txt('title', true), lifecycle(), join('items', 'lots', 'shelf')], { versions }),
  scoped(
    'lots',
    [
      rel('shelf', 'shelves'),
      txt('title', true),
      txt('category', true),
      choice('strategy', ['Скорость', 'Баланс', 'Цена']),
      state('running', 'paused', 'archived', 'sold'),
      group('details', [
        txt('code'),
        long('description'),
        txt('currency'),
        txt('price'),
        txt('country'),
        txt('condition'),
        long('attributes'),
        many('publishedMedia'),
      ]),
      many('media'),
      field('original', 'number'),
      date('nextRun', true),
      join('events', 'activity', 'lot'),
      join('routes', 'routes', 'lot'),
    ],
    { versions, indexes: [{ fields: ['campaign', 'status', 'nextRun'] }] },
  ),
  scoped(
    'receipts',
    [
      { ...rel('lot', 'lots'), unique: true },
      rel('person', 'people'),
      txt('soldOn', true),
      txt('currency', true),
      field('grossMinor', 'number', { min: 0 }),
      field('costMinor', 'number', { min: 0 }),
    ],
    { indexes: [{ fields: ['campaign', 'soldOn'] }] },
  ),
  scoped('mediafiles', [
    unique('token'),
    txt('name', true),
    txt('mime', true),
    field('bytes', 'number', { required: true, min: 1 }),
  ]),
  col('vault', [
    rel('person', 'people'),
    entity('campaign', 'campaigns'),
    choice('kind', ['mail', 'platform', 'agent']),
    txt('label', true),
    txt('address', true),
    long('cipher'),
    group('consent', [flag('checked'), flag('automation'), date('at'), entity('person', 'people')]),
  ]),
  scoped('routes', [rel('lot', 'lots'), txt('name'), txt('recipient'), txt('url')]),
  scoped('contacts', [
    unique('identity'),
    txt('address', true),
    txt('name'),
    choice('kind', ['mail', 'site']),
    join('events', 'activity', 'contact'),
  ]),
  scoped('threads', [
    unique('identity'),
    rel('lot', 'lots'),
    txt('externalId', true),
    join('messages', 'activity', 'thread'),
  ]),
  scoped(
    'activity',
    [
      unique('identity'),
      entity('lot', 'lots'),
      entity('contact', 'contacts'),
      entity('thread', 'threads'),
      choice('channel', ['email', 'form', 'listing', 'system']),
      txt('target'),
      state(
        'change',
        'analysis',
        'inbox',
        'review',
        'queued',
        'sending',
        'sent',
        'submitted',
        'live',
        'blocked',
        'unknown',
        'expired',
        'cancelled',
        'outdated',
      ),
      txt('title'),
      group('details', [
        long('body'),
        txt('mid'),
        txt('threadId'),
        txt('source'),
        txt('url'),
        txt('proof'),
        txt('kind'),
        flag('legacy'),
        entity('parent', 'activity'),
        many('attachments'),
        entity('actor', 'people'),
        date('approvedAt'),
        entity('handledBy', 'people'),
        date('handledAt'),
        txt('notedBy'),
        long('note'),
        long('error'),
      ]),
      date('occurred', true),
    ],
    {
      indexes: [
        { fields: ['campaign', 'occurred'] },
        { fields: ['lot', 'status'] },
        { fields: ['campaign', 'channel', 'status'] },
      ],
    },
  ),
  scoped(
    'dialog',
    [
      rel('person', 'people'),
      entity('lot', 'lots'),
      choice('role', ['user', 'assistant']),
      long('message'),
      many('attachments'),
    ],
    { indexes: [{ fields: ['campaign', 'person'] }] },
  ),
  col(
    'agents',
    [
      txt('title', true),
      choice('adapter', ['responses', 'dify', 'compatible', 'webhook']),
      txt('endpoint', true),
      txt('model'),
      long('instructions'),
      entity('credential', 'vault'),
      flag('builtin'),
      flag('enabled', true),
      join('runs', 'runs', 'agent'),
    ],
    { versions },
  ),
  col(
    'mailstore',
    [
      unique('identity'),
      rel('person', 'people'),
      entity('activity', 'activity'),
      txt('account', true),
      txt('mid', true),
      txt('thread', true),
      txt('direction', true),
      txt('subject'),
      txt('fromLine'),
      txt('toLine'),
      txt('ccLine'),
      long('body'),
      date('occurred', true),
      flag('restricted'),
      field('files', 'json'),
    ],
    {
      indexes: [
        { fields: ['person', 'occurred'] },
        { fields: ['person', 'account', 'thread'] },
        { fields: ['person', 'account', 'mid'], unique: true },
      ],
    },
  ),
  col('mailnotes', [
    rel('person', 'people'),
    rel('mail', 'mailstore'),
    long('question'),
    long('answer'),
  ]),
  col(
    'stream',
    [
      unique('identity'),
      entity('campaign', 'campaigns'),
      entity('lot', 'lots'),
      entity('person', 'people'),
      entity('family', 'families'),
      entity('activity', 'activity'),
      entity('mail', 'mailstore'),
      txt('kind', true),
      txt('title', true),
      txt('caption'),
      flag('highlight'),
      date('occurred', true),
    ],
    {
      indexes: [
        { fields: ['campaign', 'occurred'] },
        { fields: ['person', 'occurred'] },
        { fields: ['family', 'occurred'] },
      ],
    },
  ),
  col(
    'runs',
    [
      entity('campaign', 'campaigns'),
      rel('agent', 'agents'),
      choice('task', tasks),
      state('started', 'success', 'error'),
      txt('version'),
      field('duration', 'number'),
      txt('reason'),
    ],
    { indexes: [{ fields: ['agent', 'createdAt'] }] },
  ),
]
for (const c of collections) {
  if (
    [
      'activity',
      'families',
      'campaigns',
      'shelves',
      'lots',
      'vault',
      'mailstore',
      'mediafiles',
      'dialog',
      'agents',
    ].includes(c.slug)
  ) {
    c.hooks ??= {}
    c.hooks.afterChange = [async (args) => (await import('./timeline.mjs')).recordChange(args)]
    if (c.slug === 'vault')
      c.hooks.afterDelete = [
        async (args) => (await import('./timeline.mjs')).recordChange({ ...args, operation: 'delete' }),
      ]
  }
}
export const globals = [
  {
    slug: 'platform',
    access: { read: deny, update: deny, readVersions: deny },
    versions: { max: 30 },
    fields: [
      group(
        'features',
        features.map((x) => flag(x, true)),
      ),
      routing(),
    ],
  },
]
export const jobs = {
  access: { run: deny, queue: deny, cancel: deny },
  deleteJobOnComplete: true,
  tasks: ['dispatch', 'discover', 'assess'].map((slug) => ({
    slug,
    retries: 0,
    inputSchema: [field('record', 'number', { required: true })],
    handler: async ({ input }) => {
      const run = await import('./runtime.mjs')
      await run.execute(slug, input.record)
      return { output: {} }
    },
  })),
}
