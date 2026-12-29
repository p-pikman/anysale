<script>
  import More from './More.svelte'
  import FilterBar from './FilterBar.svelte'
  import Conversations from './Conversations.svelte'
  import NextSteps from './NextSteps.svelte'
  import TaskBoard from './TaskBoard.svelte'
  import Monitor from './Monitor.svelte'
  import { eventCopy } from './actions'
  import Dashboard from './Dashboard.svelte'
  import Thread from './Thread.svelte'
  import { dateKey } from './analytics'
  import AgentAnswer from './AgentAnswer.svelte'
  import { onMount, tick } from 'svelte'
  import Feed from './Feed.svelte'
  import Mailbox from './Mailbox.svelte'
  import {
    Route,
    ChartNoAxesCombined,
    Activity,
    Plus,
    ChevronDown,
    ChevronRight,
    LayoutGrid,
    Package,
    Inbox,
    Users,
    Mail,
    Settings2,
    ArrowUpRight,
    CirclePause,
    Play,
    Search,
    X,
    Paperclip,
    ArrowUp,
    ArrowLeft,
    LogOut,
    UserRound,
    ShieldCheck,
    Menu,
    Pencil,
    Trash2,
    ImagePlus,
    Sparkles,
    Check,
    RefreshCw,
    Clock3,
    MessagesSquare,
    Send,
    ExternalLink,
    ScrollText,
    NotebookTabs,
    Store,
    SlidersHorizontal,
    Globe2,
    Archive,
    ArchiveRestore,
    TriangleAlert,
    FolderOpen,
  } from '@lucide/svelte'
  import {
    statusOf,
    itemsLabel,
    touches,
    answers,
    api,
    initial,
    blank,
    code,
    img,
    day,
    status,
    channel,
    kinds,
    sent,
    categories,
    counter,
    upload,
  } from './data'
  import Login from './Login.svelte'
  import Registry from './Registry.svelte'
  import Log from './Log.svelte'
  const art = '/tag.svg'
  let base = $state(initial)
  let detail = $state(blank)
  let admin = $state(null)
  let boot = $state(true)
  let error = $state('')
  let toast = $state('')
  let timer
  let busy = $state(false)
  let uploading = $state(false)
  let revisions = $state([])
  let page = $state(location.pathname === '/admin' ? 'admin' : 'home')
  let cid = $state(Number(localStorage.getItem('campaign')))
  let lid = $state(null)
  let sid = $state(null)
  let menu = $state(false)
  let chat = $state(false)
  let modal = $state('')
  let d = $state({})
  let filter = $state('')
  let search = $state('')
  let statusFilter = $state('')
  let agentText = $state('')
  let agentFiles = $state([])
  let conversation = $state()
  let wait = $state(false)
  let preview = $state(null)
  let logFilter = $state('all')
  let process = $state('')
  let agentError = $state('')
  let lastRequest = 0
  let mailTab = $state('archive')
  let mailId = $state(null)
  let threadId = $state(null),
    routed = false
  let visitPending = false,
    visitStamp = 0,
    seenUser = 0
  let taskScope = $state({})
  let openCount = $derived(
    (base.tasks || [])
      .filter((t) => t.campaign === cid && ['approve', 'reply'].includes(t.bucket))
      .reduce((n, t) => n + t.n, 0),
  )
  let lastInput = Date.now()
  function recordVisit() {
    const person = base.user?.id,
      campaign = cid
    if (
      !person ||
      !campaign ||
      page === 'admin' ||
      document.hidden ||
      Date.now() - lastInput > 120000 ||
      visitPending ||
      (person === seenUser && Date.now() - visitStamp < 60000)
    )
      return
    visitPending = true
    api('visit', { campaign })
      .then(({ message }) => {
        if (person !== base.user?.id) return
        visitStamp = Date.now()
        seenUser = person
        if (!message || campaign !== cid || message.campaign !== cid || message.person !== person) return
        if (!detail.dialog.some((m) => m.id === message.id)) detail.dialog = [...detail.dialog, message]
        if (
          !document.hidden &&
          !modal &&
          !wait &&
          !busy &&
          !uploading &&
          !agentText &&
          !agentFiles.length
        )
          ask()
      })
      .catch(() => {})
      .finally(() => (visitPending = false))
  }
  function monitor(id = cid) {
    return choose(id, 'monitor')
  }
  let nav = [
    ['home', LayoutGrid, 'Кампании'],
    ['dashboard', ChartNoAxesCombined, 'Дашборд'],
    ['feed', Activity, 'Лента'],
    ['items', Package, 'Мои вещи'],
    ['monitor', Route, 'Ход кампании'],
    ['log', Inbox, 'Переписка'],
    ['family', Users, 'Доступ'],
    ['mail', Mail, 'Почта'],
    ['settings', Settings2, 'Каналы продаж'],
  ]
  let user = $derived(base.user)
  let c = $derived(base.campaigns.find((x) => x.id === cid))
  let lots = $derived(base.lots.filter((l) => l.campaign === cid))
  let shelves = $derived(base.shelves.filter((s) => s.campaign === cid))
  let lot = $derived(lots.find((l) => l.id === lid))
  let inArchive = $derived(page === 'items' && statusFilter === 'archived')
  let archivedCount = $derived(lots.filter((l) => l.status === 'archived').length)
  const manages = (x) =>
    x?.creator === user?.id || base.families.some((f) => f.id === x?.family && f.founder === user?.id)
  let canDelete = $derived(manages(c))
  const managedShelves = $derived(base.shelves.filter((s) => s.campaign === d.campaign))
  let shelf = $derived(shelves.find((s) => s.id === sid))
  let stats = $derived(base.stats.filter((a) => a.campaign === cid && (!lid || a.lot === lid)))
  let shown = $derived(
    lots.filter(
      (l) =>
        (!sid || l.shelf === sid) &&
        (!filter || filter === l.category) &&
        (!statusFilter ? l.status !== 'archived' : l.status === statusFilter) &&
        (l.title + ' ' + l.category + ' ' + code(l)).toLowerCase().includes(search.toLowerCase()),
    ),
  )
  let historyPanel = $state()
  let draftable = $derived(lots.filter((l) => l.status !== 'archived'))
  let counts = $derived([
    ['Касания', counter(stats, sent), Send, 'done'],
    ['Ответы', counter(stats, ['inbox']), MessagesSquare, 'inbox'],
    ['Ждут одобрения', counter(stats, ['review']), Clock3, 'review'],
    ['Без подтверждения', counter(stats, ['unknown']), ScrollText, 'unknown'],
  ])
  let selectedFiles = $derived(detail.files.filter((f) => d.files?.includes(f.token)))
  let ads = $derived((detail.listings || []).filter((a) => a.lot === lid))
  let focusLot = $derived(lots.find((l) => l.id === d.lot))
  let canManage = $derived(c?.creator === user?.id)
  const titles = {
    collections: 'Коллекции',
    deleteCampaign: 'Удалить кампанию навсегда?',
    deleteItem: 'Удалить вещь навсегда?',
    deleteShelf: 'Удалить коллекцию?',
    sale: 'Результат продажи',
    campaign: 'Новая кампания',
    shelf: 'Новая коллекция',
    item: 'Карточка вещи',
    family: 'Управление доступом',
    editAgent: 'Редактировать с агентом',
    profile: 'Мой кабинет',
    mail: 'Подключить Gmail',
    platform: 'Доступ к площадке',
    draft: 'Проект обращения',
    event: 'Подробности',
    setting: 'Настройки кампании',
    launch: 'Запуск кампании',
  }
  const strategies = {
    Баланс: 'Учитывать цену и сроки',
    Цена: 'Стремиться к максимальной цене',
    Скорость: 'Искать быстрый выкуп',
  }
  function show(message) {
    toast = message
    clearTimeout(timer)
    timer = setTimeout(() => (toast = ''), 4000)
  }
  function reset() {
    sid = null
    lid = null
    filter = ''
    search = ''
    statusFilter = ''
    logFilter = 'all'
  }
  function open(type, values = {}) {
    toast = ''
    error = ''
    modal = type
    d = $state.snapshot(values)
    menu = false
    preview = null
  }
  function close() {
    modal = ''
    d = {}
    error = ''
    preview = null
  }
  function navigate(to, key = 'all') {
    toast = ''
    reset()
    close()
    page = to
    menu = false
    mailId = null
    mailTab = 'archive'
    threadId = null
    if (to === 'log') logFilter = key
    if (to === 'tasks') taskScope = {}
    history.replaceState(
      null,
      '',
      to === 'monitor'
        ? '/campaigns/' + cid + '/monitor'
        : to === 'admin' || to === 'dashboard'
          ? '/' + to
          : '/',
    )
    if (to === 'admin') loadAdmin()
  }
  function routeAfterLogin() {
    const path = location.pathname
    const archive = path.match(/^\/campaigns\/(\d+)\/archive$/)
    const item = path.match(/^\/lots\/(\d+)$/)
    const thread = path.match(/^\/threads\/(\d+)\/(\d+)$/)
    const mail = path.match(/^\/mail\/(\d+)$/)
    const watching = path.match(/^\/campaigns\/(\d+)\/monitor$/)
    if (archive) {
      const id = Number(archive[1])
      if (!base.campaigns.some((x) => x.id === id)) {
        navigate('home')
        show('Кампания недоступна')
        return
      }
      page = 'items'
      cid = id
      statusFilter = 'archived'
    } else if (watching || path === '/monitor') {
      const id = watching
        ? Number(watching[1])
        : base.campaigns.find((x) => x.id === cid)?.id || base.campaigns[0]?.id
      if (!base.campaigns.some((x) => x.id === id)) {
        navigate('home')
        show('Кампания недоступна')
        return
      }
      page = 'monitor'
      cid = id
      history.replaceState(null, '', '/campaigns/' + cid + '/monitor')
    } else if (path === '/tasks') {
      const q = new URLSearchParams(location.search)
      const campaign = Number(q.get('campaign')) || null,
        lot = Number(q.get('lot')) || null
      if (
        (campaign && !base.campaigns.some((x) => x.id === campaign)) ||
        (lot && !base.lots.some((x) => x.id === lot && x.campaign === campaign))
      ) {
        navigate('home')
        show('Задачи недоступны')
        return
      }
      if (campaign) cid = campaign
      taskScope = { campaign, lot, initial: q.get('bucket') || '' }
      page = 'tasks'
    } else if (path === '/dashboard') page = 'dashboard'
    else if (item) {
      const l = base.lots.find((x) => x.id === Number(item[1]))
      if (!l) {
        navigate('home')
        show('Вещь недоступна')
        return
      }
      page = 'items'
      cid = l.campaign
      lid = l.id
    } else if (thread) {
      if (!base.campaigns.some((x) => x.id === Number(thread[1]))) {
        navigate('home')
        show('Переписка недоступна')
        return
      }
      cid = Number(thread[1])
      threadId = Number(thread[2])
      page = 'thread'
    } else if (mail) {
      page = 'mail'
      mailTab = 'archive'
      mailId = Number(mail[1])
    }
  }
  async function sale() {
    const id = lot.id
    try {
      const data = await api('dashboard?campaign=' + cid)
      const prev = data.receipts.find((x) => x.lot === id)
      if (lot?.id === id)
        open('sale', {
          soldOn: prev?.date || dateKey(new Date()),
          currency: prev?.currency || lot.details.currency || 'EUR',
          gross: prev?.gross == null ? '' : String(prev.gross / 100),
          cost: prev?.cost == null ? '' : String(prev.cost / 100),
        })
    } catch (e) {
      show(e.message)
    }
  }
  async function follow(row) {
    try {
      if (row.refreshTasks) {
        await load()
        return
      }
      if (row.dismissStep) {
        const r = row.dismissStep
        await act(
          () => api('campaigns/' + r.campaign + '/steps/' + r.lot + '/done', { revision: r.revision }),
          'Рекомендация скрыта',
          false,
        )
        return
      }
      if (row.discussStep) {
        const r = row.discussStep,
          item = base.lots.find((x) => x.id === r.lot && x.campaign === r.campaign)
        if (!item || wait || uploading) return
        if (agentText || agentFiles.length) {
          ask()
          show('В чате есть незаконченный вопрос')
          return
        }
        if (cid !== r.campaign) await switchCampaign(r.campaign)
        if (!base.lots.some((x) => x.id === r.lot && x.campaign === r.campaign)) return
        openLot(item)
        ask(
          'Разбери рекомендацию планировщика по ' +
            code(item) +
            ' · ' +
            item.title +
            (r.plan.eventId ? ' (событие №' + r.plan.eventId + ')' : '') +
            '. Предложи конкретный следующий шаг без отправки.',
        )
        return
      }
      if (row.mail) {
        navigate('mail')
        mailId = row.mail
        return
      }
      if (row.activity) {
        const a = await api('events/' + row.activity)
        if (a.campaign !== cid) {
          if (['dashboard', 'tasks', 'feed', 'home'].includes(page)) await switchCampaign(a.campaign)
          else await choose(a.campaign, page)
        }
        showEvent(a)
        return
      }
      if (row.campaign) {
        await choose(row.campaign, row.kind === 'vault' ? 'settings' : 'items')
        if (row.lot) {
          lid = row.lot
          history.replaceState(null, '', '/lots/' + lid)
        }
      } else if (row.family) navigate('family')
      else if (row.kind === 'dialog') ask()
      else navigate('mail')
    } catch (e) {
      show(e.message)
    }
  }
  async function loadAdmin() {
    try {
      admin = await api('admin')
    } catch (e) {
      navigate('home')
      show(e.message)
    }
  }
  async function load() {
    const seq = ++lastRequest
    try {
      const me = await api('me')
      if (seq !== lastRequest) return
      base = me
      if (!routed) {
        routed = true
        routeAfterLogin()
        if (page === 'home') {
          const available = new Set(base.lots.map((l) => l.campaign))
          const actionable = new Set(
            base.tasks.filter((t) => ['approve', 'reply'].includes(t.bucket)).map((t) => t.campaign),
          )
          const hasWork = (x) =>
            x && available.has(x.id) && (x.status === 'running' || actionable.has(x.id))
          if (!hasWork(c)) {
            const first =
              base.campaigns.find((x) => x.status !== 'archived' && actionable.has(x.id)) ||
              base.campaigns.find(hasWork)
            if (first) cid = first.id
          }
        }
      }
      if (!base.campaigns.some((x) => x.id === cid)) {
        cid = base.campaigns.find((x) => x.status === 'running')?.id || base.campaigns[0]?.id || null
        detail = blank
        reset()
        if (['thread', 'monitor'].includes(page) || (page === 'tasks' && taskScope.campaign))
          navigate('home')
      }
      if (
        page === 'tasks' &&
        taskScope.campaign &&
        !base.campaigns.some((x) => x.id === taskScope.campaign)
      )
        navigate('home')
      if (cid) {
        const response = await api('campaigns/' + cid)
        if (seq === lastRequest) {
          detail = response
          recordVisit()
        }
      }
      if (page === 'admin') await loadAdmin()
    } catch (e) {
      if (e.status === 401) {
        base = initial
        detail = blank
      } else show(e.message)
    } finally {
      boot = false
    }
  }
  onMount(() => {
    load()
    const poll = setInterval(() => {
      if (user && !busy && !wait && !modal && !document.hidden) load()
    }, 30000)
    const inputEvents = ['focus', 'pointerdown', 'keydown', 'wheel', 'touchstart']
    const wake = () => {
      const idle = Date.now() - lastInput > 120000
      lastInput = Date.now()
      if (idle && user && !document.hidden) recordVisit()
    }
    const visible = () => {
      if (!document.hidden) {
        lastInput = Date.now()
        if (user && !busy && !wait && !modal) load()
      }
    }
    for (const ev of inputEvents) window.addEventListener(ev, wake, { passive: true })
    document.addEventListener('visibilitychange', visible)
    return () => {
      clearInterval(poll)
      document.removeEventListener('visibilitychange', visible)
      for (const ev of inputEvents) window.removeEventListener(ev, wake)
    }
  })
  const post = (body) => api('campaigns/' + cid, body)
  async function switchCampaign(id) {
    if (id === cid) return
    cid = id
    chat = false
    agentFiles = []
    agentText = ''
    detail = blank
    localStorage.setItem('campaign', id)
    await load()
  }
  async function choose(id, to = 'items') {
    if (cid !== id) {
      detail = blank
      agentText = ''
      agentFiles = []
      chat = false
    }
    cid = id
    localStorage.setItem('campaign', id)
    navigate(to)
    await load()
  }
  async function act(fn, message = 'Сохранено', dismiss = true) {
    if (busy) return
    busy = true
    error = ''
    try {
      await fn()
      if (dismiss) close()
      const destination = page
      await load()
      if (message && destination === page && !modal) show(message)
    } catch (e) {
      if (modal) error = e.message
      else show(e.message)
    } finally {
      busy = false
    }
  }
  function newItem(item) {
    open('item', {
      id: item?.id,
      title: item?.title || '',
      category: item?.category || '',
      images: item?.images || [],
      strategy: item?.strategy || 'Баланс',
      description: '',
      country: c.settings.market,
      currency: 'EUR',
      price: '',
      condition: '',
      attributes: '',
      publicImages: [],
      ...item?.details,
      shelf: item?.shelf || sid || shelves[0]?.id,
    })
  }
  function newDraft(item = lot, parent = null, old = null) {
    if (!item) return
    open('draft', {
      id: old?.id,
      channel: old?.channel || 'email',
      target: old?.target || parent?.target || '',
      title: old?.title || parent?.title || item.title,
      body: old?.details.body || '',
      files: old?.details.files || [],
      parent: old?.details.parent || parent?.id || null,
      lot: item.id,
    })
  }
  function newFamily(f) {
    open('family', { id: f?.id, title: f?.title || '', members: f?.members || [], email: '' })
  }
  async function showEvent(a) {
    open('event', { ...a, listingUrl: a.channel === 'listing' ? a.details.url || '' : '' })
    if (a.channel === 'email' && a.details.mid) {
      const r = await api('events/' + a.id + '/mail').catch(() => null)
      if (modal === 'event' && d.id === a.id && r?.mail) d.mail = r.mail
    }
  }
  async function showLog(key) {
    logFilter = key
    page = 'log'
    history.replaceState(null, '', lid ? '/lots/' + lid : '/')
    await tick()
    if (lid && historyPanel) {
      historyPanel.open = true
      historyPanel.scrollIntoView({ block: 'start' })
    }
  }
  function settingsModal() {
    open('setting', { title: c.title, settings: c.settings, mailbox: c.mailbox || null })
  }
  function toggle(type, obj) {
    if (obj.status !== 'running' && type === 'campaigns') {
      open('launch', obj)
      return
    }
    const value = obj.status === 'running' ? 'paused' : 'running'
    change(type, obj.id, value)
  }
  function change(type, id, value) {
    act(() => post({ op: 'state', type, id, status: value }), status[value])
  }
  function showArchive() {
    navigate('items')
    statusFilter = 'archived'
    history.replaceState(null, '', '/campaigns/' + cid + '/archive')
  }
  function putAway(l) {
    act(
      () => post({ op: 'state', type: 'lots', id: l.id, status: 'archived' }),
      'Вещь в архиве. Продвижение остановлено.',
    )
  }
  function restore(l) {
    act(
      () => post({ op: 'state', type: 'lots', id: l.id, status: 'restore' }),
      'Вещь возвращена из архива',
    )
  }
  function manageCollections(x) {
    open('collections', { campaign: x.id, title: x.title })
  }
  async function viewShelf(x) {
    await choose(x.campaign, 'items')
    if (x.campaign === cid) sid = x.id
  }
  async function viewArchive(id) {
    await choose(id, 'items')
    if (id === cid) showArchive()
  }
  async function previewCampaign(x) {
    if (busy) return
    busy = true
    try {
      const data = await api('campaigns/' + x.id + '/removal')
      open('deleteCampaign', { ...data, id: x.id, title: x.title, campaign: x.id })
    } catch (e) {
      show(e.message)
    } finally {
      busy = false
    }
  }
  function confirmRemoval(record, op) {
    const members = base.lots
      .filter((x) => x.campaign === record.campaign && x.shelf === record.id)
      .map((x) => x.id)
      .sort((a, b) => a - b)
    const target =
      op === 'deleteShelf' && record.title === 'Без коллекции'
        ? base.shelves.find(
            (s) => s.campaign === record.campaign && s.id !== record.id && s.status !== 'archived',
          )?.id
        : null
    open(op, {
      id: record.id,
      title: record.title,
      version: record.updatedAt,
      campaign: record.campaign,
      label: op === 'deleteItem' ? code(record) : '',
      items: op === 'deleteShelf' ? members : [],
      target: target || null,
    })
  }
  async function removeConfirmed() {
    const op = modal,
      record = $state.snapshot(d)
    if (!['deleteItem', 'deleteShelf', 'deleteCampaign'].includes(op)) return
    const stayHome = page === 'home'
    await act(
      async () => {
        await api('campaigns/' + record.campaign, {
          op,
          id: record.id,
          version: record.version,
          confirm: true,
          items: record.items,
          target: record.target,
        })
        if (op === 'deleteCampaign') {
          if (record.campaign === cid) {
            cid = null
            detail = blank
            chat = false
            agentFiles = []
            agentText = ''
            localStorage.removeItem('campaign')
          }
          navigate('home')
        } else if (op === 'deleteItem') showArchive()
        else if (!stayHome) navigate('items')
      },
      op === 'deleteCampaign'
        ? 'Кампания удалена'
        : op === 'deleteItem'
          ? 'Вещь удалена навсегда'
          : record.items.length
            ? 'Коллекция удалена. Вещи перенесены.'
            : 'Коллекция удалена',
    )
  }
  function decision(action) {
    act(
      () => post({ op: 'decision', id: d.id, action, note: d.details.note || '', version: d.updatedAt }),
      action === 'send' ? 'В очереди на отправку' : 'Сохранено',
    )
  }
  async function fileChange(e, where) {
    uploading = true
    error = ''
    try {
      const data = await upload(cid, Array.from(e.target.files))
      detail.files = [...detail.files, ...data]
      const ids = data.map((f) => f.token)
      if (where === 'agent') agentFiles = [...agentFiles, ...data]
      else if (where === 'item') d.images = [...d.images, ...ids]
      else d.files = [...d.files, ...ids]
    } catch (e) {
      if (modal) error = e.message
      else show(e.message)
    } finally {
      uploading = false
      e.target.value = ''
    }
  }
  async function scrollChat() {
    await tick()
    if (!conversation) return
    const last = conversation.lastElementChild
    const top =
      last?.getBoundingClientRect().top -
      conversation.getBoundingClientRect().top +
      conversation.scrollTop
    conversation.scrollTop = last?.classList.contains('message')
      ? Math.max(0, top - 18)
      : conversation.scrollHeight
  }
  function ask(query = '') {
    toast = ''
    menu = false
    chat = true
    agentText = query || agentText
    scrollChat()
  }
  async function talk() {
    if (wait || uploading || (!agentText.trim() && !agentFiles.length)) return
    const id = cid
    const message = agentText,
      files = agentFiles.map((f) => f.token)
    wait = true
    agentError = ''
    process = message || 'Анализ материалов'
    agentText = ''
    await scrollChat()
    try {
      const data = await post({ op: 'chat', message, files, lot: lid, shelf: sid })
      if (id === cid) {
        agentFiles = []
        await load()
        if (data.actions.length) show('Коллекция обновлена')
      }
    } catch (e) {
      if (id === cid) {
        agentError = e.message
        agentText = message
      }
    } finally {
      wait = false
      process = ''
      scrollChat()
    }
  }
  const fieldLabel = {
    title: 'Название',
    price: 'Цена',
    currency: 'Валюта',
    description: 'Описание',
    attributes: 'Характеристики',
    condition: 'Состояние',
    category: 'Категория',
    country: 'Местонахождение',
    strategy: 'Стратегия',
  }
  async function save() {
    if (modal === 'editAgent') {
      if (busy || d.campaign !== cid) return
      const form = d
      if (form.proposal && Object.keys(form.proposal.changes).length) {
        await act(
          () =>
            post({
              op: 'applyEdit',
              id: form.id,
              version: form.proposal.version,
              changes: form.proposal.changes,
            }),
          'Карточка обновлена',
        )
        return
      }
      busy = true
      error = ''
      try {
        const r = await api('campaigns/' + cid + '/lots/' + form.id + '/preview', {
          instruction: form.instruction,
        })
        if (modal === 'editAgent' && d === form) form.proposal = r
      } catch (e) {
        if (d === form) error = e.message
      } finally {
        busy = false
      }
      return
    }
    await act(
      async () => {
        if (modal === 'campaign') {
          const added = await api('campaigns', d)
          await choose(added.id)
        } else if (modal === 'shelf') {
          sid = (await post({ op: 'shelf', ...d })).id
        } else if (modal === 'item') {
          const updated = await post({ op: 'lot', id: d.id, data: d })
          reset()
          page = 'items'
          lid = updated.id
          history.replaceState(null, '', '/lots/' + lid)
        } else if (modal === 'family') {
          if (d.email.trim()) d.members = [...d.members, d.email.trim()]
          await api('families' + (d.id ? '/' + d.id : ''), d)
        } else if (modal === 'profile') await api('profile', d)
        else if (modal === 'mail') {
          await api('mail', d)
          await api('archive/sync', {}).catch(() => {})
          mailTab = 'archive'
        } else if (modal === 'platform') await post({ op: 'platform', ...d })
        else if (modal === 'setting') await post({ op: 'config', ...d })
        else if (modal === 'draft') {
          await post({ op: 'draft', ...d })
          showLog('review')
        } else if (modal === 'sale')
          await post({ op: 'state', type: 'lots', id: lid, status: 'sold', receipt: d })
        else if (modal === 'launch') {
          await post({ op: 'state', type: 'campaigns', id: c.id, status: 'running' })
          navigate('monitor')
        }
      },
      modal === 'draft' ? 'Черновик готов. Решите, отправлять ли его.' : 'Сохранено',
    )
  }
  async function historyOf(l) {
    try {
      const versions = await api('campaigns/' + cid + '/versions/' + l.id)
      if (l.id === lid) revisions = versions
    } catch (e) {
      show(e.message)
    }
  }
  function openLot(l) {
    revisions = []
    navigate('items')
    lid = l.id
    history.replaceState(null, '', '/lots/' + l.id)
  }
  const link = (url) => (/^https:\/\//.test(url) ? url : null)
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      if (modal) close()
      else if (chat) chat = false
      else menu = false
    }
  }}
/>
{#if boot}<div class="center"><span class="loading loading-spinner loading-lg"></span></div>
{:else if !user}<Login ready={load} />
{:else}
  <div class="shell">
    {#if menu}<button class="backdrop navback" aria-label="Закрыть" onclick={() => (menu = false)}
      ></button>{/if}
    <aside class={['sidebar', { visible: menu }]}>
      <button class="brand" onclick={() => navigate('home')}>
        <img class="brand-symbol" src="/tag.svg" alt="" />anysale
      </button>
      <div class="switcher">
        <small>Текущая кампания</small>
        {#if c}<select
            aria-label="Кампания"
            value={cid}
            onchange={(e) => choose(Number(e.target.value), page === 'monitor' ? 'monitor' : 'items')}
          >
            {#each base.campaigns as x}<option value={x.id}>{x.title}</option>{/each}
          </select>
        {:else}<button
            class="linkish"
            onclick={() => open('campaign', { market: 'Франция', family: null })}
          >
            Создать кампанию
          </button>{/if}
      </div>
      <nav>
        {#snippet navLink(n)}
          {#if c || ['home', 'family', 'mail', 'feed', 'dashboard'].includes(n[0])}
            {const NavIcon = $derived(n[1])}
            <button class={{ current: page === n[0] }} onclick={() => navigate(n[0])}>
              <NavIcon size={20} />{n[2]}
              {#if n[0] === 'monitor' && openCount}<span class="bubble">{openCount}</span>{/if}
            </button>
          {/if}
        {/snippet}
        {#each nav.filter((n) => !['family', 'settings'].includes(n[0])) as n}{@render navLink(n)}{/each}
        <details class="nav-settings" open={['family', 'settings', 'admin'].includes(page)}>
          <summary><Settings2 size={20} />Настройки<ChevronDown size={15} /></summary>
          {#each nav.filter((n) => ['family', 'settings'].includes(n[0])) as n}{@render navLink(
              n,
            )}{/each}
          {#if user.role === 'admin'}<button
              class={{ current: page === 'admin' }}
              onclick={() => navigate('admin')}
            >
              <ShieldCheck size={19} />Администрирование
            </button>{/if}
        </details>
      </nav>
      <div class="bottom">
        {#if c && !base.preview}<button class="agent-call" onclick={() => ask()}>
            <Sparkles size={20} />Спросить агента<ArrowUpRight size={17} />
          </button>{/if}
        <button class="person" onclick={() => open('profile', user)}>
          <span class="avatar">{user.name[0].toUpperCase()}</span>
          <div><b>{user.name}</b><small>{user.email}</small></div>
          <ChevronRight size={15} />
        </button>
      </div>
    </aside>
    <div class="main">
      <header>
        <button class="mobile icon" aria-label="Меню" onclick={() => (menu = true)}><Menu /></button>
        <div class="crumb">
          <span>
            {page === 'tasks'
              ? 'Ваши решения'
              : page === 'thread'
                ? 'Цепочка писем'
                : page === 'admin'
                  ? 'Администрирование'
                  : nav.find((n) => n[0] === page)?.[2]}
          </span>
          {#if c && ['items', 'log', 'settings'].includes(page)}<ChevronRight size={15} /><button
              onclick={() => navigate('items')}
            >
              {c.title}
            </button>{/if}
          {#if lot}<ChevronRight size={15} />{code(lot)}{/if}
        </div>
        {#if c && !base.preview}<button class="btn agent-btn" onclick={() => ask()}>
            <Sparkles size={17} />Агент
          </button>{/if}
        <button class="avatar" aria-label="Мой кабинет" onclick={() => open('profile', user)}>
          {user.name[0].toUpperCase()}
        </button>
      </header>
      <main class="content">
        {#if base.preview}
          <p class="preview-notice" role="status">
            Локальный режим · Почта, агент и публикации отключены.
          </p>
        {/if}
        {#if page === 'monitor' && c}
          {#key cid}<Monitor {base} {c} {follow} {navigate} {toggle} {busy} refresh={load} />{/key}
        {:else if page === 'tasks'}
          <div class="heading">
            <div>
              <h1>Ваши решения</h1>
              <small>
                {taskScope.lot
                  ? base.lots.find((x) => x.id === taskScope.lot)?.title
                  : taskScope.campaign
                    ? c?.title
                    : 'Все кампании'}
              </small>
            </div>
            {#if c}<button class="btn" onclick={() => monitor()}>
                Ход кампании <ChevronRight />
              </button>{/if}
          </div>
          <TaskBoard {base} {follow} full {...taskScope} />
        {:else if page === 'dashboard'}
          <Dashboard {base} {follow} {navigate} oncampaign={switchCampaign} />
        {:else if page === 'thread' && c}
          <Thread
            enabled={base.features.planner !== false &&
              base.features.assistant &&
              base.features.worker &&
              base.features.email}
            campaign={cid}
            thread={threadId}
            {lots}
            {follow}
            {ask}
            {navigate}
          />
        {:else if page === 'feed'}
          <Feed {base} {follow} {show} />
        {:else if page === 'home'}
          <div class="heading">
            <h1>Кампании</h1>
            {#if base.campaigns.length}<button
                class="btn btn-primary"
                onclick={() => open('campaign', { family: null, market: 'Франция' })}
              >
                <Plus />Новая кампания
              </button>{/if}
          </div>
          {#if base.campaigns.length}<TaskBoard {base} {follow} />{/if}
          {#if !base.campaigns.length}
            <div class="welcome">
              <img src={art} alt="Коллекция вещей" />
              <section>
                <h2>С чего начнём?</h2>
                <p>
                  Создайте кампанию для себя или всей семьи. Загрузите фото вещей, и агент поможет
                  собрать коллекцию.
                </p>
                <button
                  class="btn btn-primary"
                  onclick={() => open('campaign', { family: null, market: 'Франция' })}
                >
                  Создать кампанию<ArrowUpRight />
                </button>
              </section>
            </div>
          {:else}
            <div class="campaign-grid">
              {#each base.campaigns as x}
                {const products = $derived(
                  base.lots.filter((l) => l.campaign === x.id && l.status !== 'archived'),
                )}
                {const numbers = $derived(base.stats.filter((a) => a.campaign === x.id))}
                {const archived = $derived(
                  base.lots.filter((l) => l.campaign === x.id && l.status === 'archived').length,
                )}
                <article class="sheet campaign-shell">
                  <button
                    class="campaign-card"
                    onclick={() => choose(x.id, x.status === 'running' ? 'monitor' : 'items')}
                  >
                    <div class="row">
                      <small>
                        {#if x.family}<Users size={15} />{base.families.find((f) => f.id === x.family)
                            ?.title}{:else}<UserRound size={15} />Личная{/if}
                      </small><span class={'status ' + x.status}>{status[x.status]}</span>
                    </div>
                    <h2>{x.title}</h2>
                    <div class="strip">
                      {#each products.filter((l) => l.images.length).slice(0, 4) as l}<img
                          src={img(l.images[0])}
                          alt={l.title}
                        />{:else}<img src={art} class="placeholder-art" alt="Новая коллекция" />{/each}
                    </div>
                    <div class="row">
                      <span>{itemsLabel(products.length)}</span><span>
                        {touches(counter(numbers, sent))}
                      </span><span>{answers(counter(numbers, ['inbox']))}</span><ChevronRight
                        size={18}
                      />
                    </div>
                  </button>
                  {#if archived}<button class="archive-shortcut" onclick={() => viewArchive(x.id)}>
                      <Archive size={16} />В архиве · {archived}<ChevronRight size={15} />
                    </button>{/if}
                  <div class="campaign-tools">
                    <button onclick={() => manageCollections(x)}>
                      <FolderOpen size={16} />Коллекции · {base.shelves.filter(
                        (s) => s.campaign === x.id,
                      ).length}
                    </button>
                    <More plain label="Управление" title={x.title}>
                      <button onclick={() => choose(x.id, 'items')}><Package />Мои вещи</button>
                      <button onclick={() => choose(x.id, 'monitor')}><Route />Ход кампании</button>
                      <button onclick={() => choose(x.id, 'settings')}>
                        <Settings2 />Каналы продаж
                      </button>
                      {#if x.creator === user.id}<button
                          class="danger remove-campaign"
                          disabled={busy}
                          onclick={() => previewCampaign(x)}
                        >
                          <Trash2 />Удалить кампанию
                        </button>{/if}
                    </More>
                  </div>
                </article>
              {/each}
            </div>
            <button class="linkish recent-link" onclick={() => navigate('feed')}>
              <Activity size={17} />Последние события <ChevronRight size={15} />
            </button>
          {/if}
        {:else if page === 'items' || page === 'log'}
          {#if c}
            {#if lot}
              <div class="row lot-navigation">
                <button
                  class="linkish"
                  onclick={() => (lot.status === 'archived' ? showArchive() : navigate('items'))}
                >
                  <ArrowLeft size={16} />{lot.status === 'archived' ? 'В архив вещей' : 'К коллекции'}
                </button><button class="linkish" onclick={() => monitor()}>
                  Ход кампании <ChevronRight size={16} />
                </button>
              </div>
              <div class="heading">
                <h1>{lot.title}</h1>
                <div class="actions">
                  {#if lot.status === 'archived'}
                    <button class="btn btn-primary" disabled={busy} onclick={() => restore(lot)}>
                      <ArchiveRestore />Восстановить
                    </button>
                    {#if canDelete}<button
                        class="btn danger-outline"
                        disabled={busy}
                        onclick={() => confirmRemoval(lot, 'deleteItem')}
                      >
                        <Trash2 />Удалить навсегда
                      </button>{/if}
                  {:else}
                    <button class="btn" onclick={() => newItem(lot)}><Pencil />Изменить</button>
                    <More label="Ещё" title="Действия с вещью">
                      {#if base.features.assistant}<button
                          onclick={() =>
                            open('editAgent', {
                              id: lot.id,
                              campaign: cid,
                              title: lot.title,
                              instruction: '',
                              proposal: null,
                            })}
                        >
                          <Sparkles />Редактировать с агентом
                        </button>{/if}
                      <button
                        disabled={busy}
                        onclick={() =>
                          act(() => post({ op: 'research', id: lid }), 'Исследование завершено')}
                      >
                        <Globe2 />Найти контакты
                      </button>
                      <button disabled={busy} onclick={() => toggle('lots', lot)}>
                        {#if lot.status === 'running'}<CirclePause />Пауза{:else}<Play />Возобновить{/if}
                      </button>
                      <button disabled={busy} onclick={() => putAway(lot)}><Archive />В архив</button>
                    </More>
                  {/if}
                </div>
              </div>
              {#if lot.status === 'archived'}
                <div class="notice">
                  <Archive />Вещь в архиве. Агент остановил продвижение. После восстановления продажи
                  останутся на паузе, а проданная вещь сохранит статус «Продано».
                </div>
              {:else}
                <TaskBoard {base} {follow} campaign={cid} lot={lid} />
                <NextSteps {base} {follow} campaign={cid} lot={lid} />
              {/if}
              <section class="sheet item-main">
                <div class="gallery">
                  <img
                    src={lot.images.length
                      ? img(lot.images.includes(preview) ? preview : lot.images[0])
                      : art}
                    alt={lot.title}
                  />
                  {#if lot.images.length > 1}<div>
                      {#each lot.images as id, i}<button
                          aria-label={'Фото ' + (i + 1)}
                          aria-pressed={(preview || lot.images[0]) === id}
                          onclick={() => (preview = id)}
                        >
                          <img src={img(id)} alt="Ракурс" />
                        </button>{/each}
                    </div>{/if}
                </div>
                <div class="item-info">
                  <div class="actions">
                    <span class="badge">{code(lot)}</span><span class={'status ' + lot.status}>
                      {status[lot.status]}
                    </span>
                  </div>
                  <h2>
                    {lot.details.price
                      ? lot.details.price + ' ' + lot.details.currency
                      : 'Цена по запросу'}
                  </h2>
                  <details class="fold specs">
                    <summary>Описание и характеристики<ChevronDown size={16} /></summary>
                    {#if lot.details.description}<p>{lot.details.description}</p>{/if}
                    {#each [['Категория', lot.category], ['Коллекция', shelves.find((s) => s.id === lot.shelf)?.title], ['Стратегия', lot.strategy], ['Местонахождение', lot.details.country], ['Состояние', lot.details.condition], ['Характеристики', lot.details.attributes]] as pair}
                      {#if pair[1]}<div class="kv"><span>{pair[0]}</span><b>{pair[1]}</b></div>{/if}
                    {/each}
                  </details>
                  {#if lot.status !== 'archived'}
                    <div class="actions item-actions">
                      <button class="btn btn-primary" onclick={() => newDraft()}>
                        <Pencil />Написать
                      </button>
                      <button class="btn" onclick={sale}>
                        <Check />{lot.status === 'sold' ? 'Итоги продажи' : 'Продано'}
                      </button>
                    </div>
                  {/if}
                  {#if ads.length}
                    <details class="fold">
                      <summary>Объявления · {ads.length}<ChevronDown size={16} /></summary>
                      <div class="lot-ads">
                        {#each ads as ad}
                          <div class="ad-item">
                            <div><small>{statusOf(ad)}</small><b>{ad.title || ad.target}</b></div>
                            <div class="actions">
                              {#if link(ad.url)}<a
                                  class="linkish"
                                  href={ad.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  Открыть объявление <ExternalLink size={15} />
                                </a>{/if}
                              <button class="btn" onclick={() => follow({ activity: ad.id })}>
                                {ad.status === 'unknown'
                                  ? 'Проверить публикацию'
                                  : ad.url
                                    ? 'Подробнее'
                                    : 'Добавить ссылку'}
                              </button>
                            </div>
                          </div>
                        {/each}
                      </div>
                    </details>
                  {/if}
                  <details
                    class="fold"
                    ontoggle={(e) => {
                      if (e.currentTarget.open) historyOf(lot)
                    }}
                  >
                    <summary>История изменений<ChevronDown size={16} /></summary>
                    {#each revisions as v}<div class="kv">
                        <div>{v.title}<small>{day(v.updatedAt)} · {status[v.status]}</small></div>
                        <b>{v.strategy}{v.price ? ' · ' + v.price + ' ' + v.currency : ''}</b>
                      </div>{/each}
                  </details>
                </div>
              </section>
              <Conversations campaign={cid} lot={lid} />
            {:else}
              <div class="heading">
                <div>
                  <h1>
                    {inArchive ? 'Архив вещей' : page === 'items' ? c.title : 'Переписка и события'}
                  </h1>
                  <small>
                    {#if inArchive}{c.title} · {itemsLabel(archivedCount)}{:else}{c.settings.market} · {itemsLabel(
                        lots.length - archivedCount,
                      )}{/if}
                  </small>
                </div>
                <div class="actions">
                  {#if inArchive}
                    <button class="btn" onclick={() => navigate('items')}><ArrowLeft />К вещам</button>
                  {:else if page === 'items'}
                    <button class="btn btn-primary" onclick={() => newItem()}>
                      <Plus />Добавить вещь
                    </button>
                    <More label="Ещё" title="Вещи и кампания">
                      <button onclick={() => manageCollections(c)}><FolderOpen />Коллекции</button>
                      <button onclick={showArchive}><Archive />Архив · {archivedCount}</button>
                      <button onclick={() => monitor()}><Route />Ход кампании</button>
                      {#if c.status === 'running'}<button
                          onclick={() => toggle('campaigns', c)}
                          disabled={busy}
                        >
                          <CirclePause />Пауза кампании
                        </button>{/if}
                      {#if canManage}<button
                          class="danger"
                          disabled={busy}
                          onclick={() => previewCampaign(c)}
                        >
                          <Trash2 />Удалить кампанию
                        </button>{/if}
                    </More>
                  {:else}
                    <button
                      class="btn"
                      disabled={busy}
                      onclick={() => act(() => post({ op: 'sync' }), 'Почта проверена')}
                    >
                      <RefreshCw />Обновить
                    </button>
                    <button
                      class="btn btn-primary"
                      disabled={!draftable.length}
                      onclick={() => newDraft(draftable[0])}
                    >
                      <Pencil />Написать
                    </button>
                  {/if}
                </div>
              </div>
            {/if}
            {#if !inArchive && lot?.status !== 'archived'}
              {#if c.status !== 'running'}<div class="notice">
                  <CirclePause size={18} />Кампания на паузе.<button
                    class="linkish"
                    onclick={() => toggle('campaigns', c)}
                  >
                    Запустить
                  </button>
                </div>{/if}
            {/if}
            {#if lot || page === 'log'}
              {#snippet journal()}
                <Log
                  campaign={cid}
                  lotId={lid}
                  revision={detail}
                  {lots}
                  open={showEvent}
                  bind:filter={logFilter}
                />
              {/snippet}
              {#if lot}
                <details class="sheet fold item-history" bind:this={historyPanel}>
                  <summary>История лота <ChevronDown size={17} /></summary>
                  <button class="linkish" onclick={() => ask('Что сейчас с этой вещью?')}>
                    Разобрать с агентом
                  </button>
                  {@render journal()}
                </details>
              {:else}
                <div class="log-totals">
                  {#each counts as a}
                    {#if a[1]}<button
                        aria-pressed={logFilter === a[3]}
                        onclick={() => showLog(logFilter === a[3] ? 'all' : a[3])}
                      >
                        {a[0]} · {a[1]}
                      </button>{/if}
                  {/each}
                </div>
                {@render journal()}
              {/if}
            {:else}
              {#if shelves.length > 1}
                <div class="tabs-row">
                  <button class={{ chosen: !sid }} onclick={() => (sid = null)}>Все вещи</button>
                  {#each shelves as s}<button
                      class={{ chosen: sid === s.id }}
                      onclick={() => (sid = s.id)}
                    >
                      {s.title}{s.status === 'paused' ? ' · Пауза' : ''}
                    </button>{/each}
                </div>
              {/if}
              <FilterBar
                bind:query={search}
                placeholder="Найти вещь"
                active={[filter, !inArchive && status[statusFilter]]}
                reset={() => {
                  filter = ''
                  if (!inArchive) statusFilter = ''
                }}
              >
                <select aria-label="Категории" bind:value={filter}>
                  <option value="">
                    Все категории
                  </option>{#each [...new Set(lots.map((l) => l.category))] as x}<option>
                      {x}
                    </option>{/each}
                </select>
                {#if !inArchive}<select aria-label="Статусы" bind:value={statusFilter}>
                    <option value="">
                      Все статусы
                    </option>{#each ['running', 'paused', 'sold'] as k}<option value={k}>
                        {status[k]}
                      </option>{/each}
                  </select>{/if}
              </FilterBar>
              {#if shelf && !inArchive}
                <div class="actions shelf-actions">
                  <button class="linkish" onclick={() => toggle('shelves', shelf)}>
                    {shelf.status === 'running' ? 'Пауза коллекции' : 'Запустить коллекцию'}
                  </button>
                  {#if canDelete && (shelf.title !== 'Без коллекции' || shelves.length > 1)}<button
                      class="linkish shelf-remove"
                      onclick={() => confirmRemoval(shelf, 'deleteShelf')}
                    >
                      <Trash2 />Удалить коллекцию
                    </button>{/if}
                </div>
              {/if}
              <div class="grid-items">
                {#each shown as l}
                  {const rows = $derived(base.stats.filter((x) => x.lot === l.id))}
                  <button class="sheet lot" onclick={() => openLot(l)}>
                    <div class="photo">
                      <img alt={l.title} src={l.images.length ? img(l.images[0]) : art} /><span
                        class={'status ' + l.status}
                      >
                        {status[l.status]}
                      </span>
                    </div>
                    <div class="caption">
                      <small>{code(l)} · {l.category}</small>
                      <h3>{l.title}</h3>
                      <div class="row">
                        <span>
                          {l.details.price ? l.details.price + ' ' + l.details.currency : 'По запросу'}
                        </span><small>
                          <Send size={14} />{counter(rows, sent)}<MessagesSquare size={14} />{counter(
                            rows,
                            ['inbox'],
                          )}
                        </small>
                      </div>
                    </div>
                  </button>
                {:else}
                  <div class="empty sheet">
                    {#if search || filter || (!inArchive && statusFilter)}<p>
                        По этим условиям ничего нет.
                      </p>
                      <button
                        class="linkish"
                        onclick={() => {
                          search = ''
                          filter = ''
                          if (!inArchive) statusFilter = ''
                        }}
                      >
                        Сбросить поиск и фильтры
                      </button>{:else if inArchive}<Archive />
                      <p>
                        {archivedCount ? 'Вещей по этим условиям нет.' : 'В архиве пока нет вещей.'}
                      </p>{:else}<p>Здесь пока нет вещей.</p>
                      <button class="btn" onclick={() => ask()}>
                        <Sparkles />Добавить через агента
                      </button>{/if}
                  </div>
                {/each}
              </div>
            {/if}
          {/if}
        {:else if page === 'family'}
          <div class="heading">
            <h1>Доступ</h1>
            <button class="btn btn-primary" onclick={() => newFamily()}><Plus />Создать семью</button>
          </div>
          <div class="campaign-grid">
            {#each base.families as family}
              <div class="sheet panel">
                <div class="row">
                  <h2>{family.title}</h2>
                  {#if family.founder === user.id}<button class="btn" onclick={() => newFamily(family)}>
                      <Users />Изменить доступ
                    </button>{/if}
                </div>
                <details class="fold">
                  <summary>Участники · {family.members.length + 1}<ChevronDown size={16} /></summary>
                  <div class="kv">
                    {family.founder === user.id ? user.email : 'Владелец группы'}<small>Владелец</small>
                  </div>
                  {#each family.members as x}<div class="kv">{x}</div>{/each}
                </details>
                {#each base.campaigns.filter((x) => x.family === family.id) as x}<button
                    class="linkish"
                    onclick={() => choose(x.id)}
                  >
                    {x.title}<ChevronRight size={16} />
                  </button>{/each}
                <button
                  class="btn"
                  onclick={() => open('campaign', { family: family.id, market: 'Франция' })}
                >
                  <Plus />Кампания
                </button>
              </div>
            {:else}<p>
                Создайте семью и добавьте близких по email для общего доступа к кампаниям.
              </p>{/each}
          </div>
        {:else if page === 'mail'}
          <div class="heading">
            <h1>Почта</h1>
            {#if !base.accounts.length || mailTab === 'settings'}<button
                class="btn btn-primary"
                onclick={() => open('mail')}
              >
                <Plus />Подключить Gmail
              </button>{/if}
          </div>
          <div class="tabs-row">
            <button
              class={{ chosen: mailTab === 'archive' }}
              onclick={() => {
                mailTab = 'archive'
                mailId = null
              }}
            >
              Архив писем
            </button>
            <button class={{ chosen: mailTab === 'settings' }} onclick={() => (mailTab = 'settings')}>
              Подключения
            </button>
          </div>
          {#if mailTab === 'archive'}
            <Mailbox {base} {show} {follow} bind:target={mailId} />
          {:else}
            <div class="sheet panel">
              {#each base.accounts as account}
                <div class="row">
                  <Mail />
                  <div class="grow"><b>{account.address}</b><small>Gmail · Composio MCP</small></div>
                  <button
                    class="btn"
                    disabled={account.label === 'system'}
                    onclick={() => act(() => api('mail/' + account.id + '/remove', {}), 'Ящик отключён')}
                  >
                    {account.label === 'system' ? 'Системный' : 'Отключить'}
                  </button>
                </div>
              {:else}<p>Подключите почту для приёма ответов и отправки писем.</p>{/each}
            </div>
            <details class="sheet panel fold">
              <summary>Как подключить отдельный ящик<ChevronDown size={16} /></summary>
              <p>
                Создайте бесплатный Gmail, подключите его к Composio и добавьте ящик в кабинет. Выбирать
                адрес отправителя можно отдельно для каждой кампании.
              </p>
              <div class="actions">
                <a
                  class="btn"
                  href="https://accounts.google.com/signup"
                  target="_blank"
                  rel="noreferrer"
                >
                  Создать Gmail<ExternalLink />
                </a><a class="btn" href="https://connect.composio.dev" target="_blank" rel="noreferrer">
                  Открыть Composio<ExternalLink />
                </a>
              </div>
            </details>
          {/if}
        {:else if page === 'settings' && c}
          <div class="heading">
            <h1>Каналы продаж</h1>
            {#if canManage}<button class="btn btn-primary" onclick={settingsModal}>
                <SlidersHorizontal />Настроить
              </button>{/if}
          </div>
          <div class="sheet panel">
            {#each [['email', Mail, 'Прямые письма', base.accounts.find((a) => a.id === c.mailbox)?.address || 'Почта кампании'], ['form', NotebookTabs, 'Формы на сайтах', 'Заявки на оценку и выкуп'], ['listing', Store, 'Объявления', 'Аккаунты, созданные владельцем']] as row}
              {const ChannelIcon = $derived(row[1])}
              <div class="channel">
                <span class="ic"><ChannelIcon size={21} /></span>
                <div class="grow">
                  <h3>{row[2]}</h3>
                  <small>{row[3]}</small>
                </div>
                <span
                  class={[
                    'status',
                    { running: c.settings[row[0]] && base.features?.[row[0]] !== false },
                  ]}
                >
                  {base.features?.[row[0]] === false
                    ? 'Отключён администратором'
                    : c.settings[row[0]]
                      ? 'Включён'
                      : 'Выключен'}
                </span>
              </div>
            {/each}
            <div class="kv">Рынок<b>{c.settings.market}</b></div>
            <div class="kv">Цель на вещь<b>{touches(c.settings.goal)}</b></div>
            <div class="kv">
              Отправка<b>
                {c.settings.auto ? 'Автоматически по заданным адресам' : 'После согласования'}
              </b>
            </div>
            {#if c.settings.sources.length}<details class="fold">
                <summary>
                  Свои источники · {c.settings.sources.length}<ChevronDown size={16} />
                </summary>{#each c.settings.sources as s}<div class="kv">
                    {s.name}<b>{s.recipient || s.url}</b>
                  </div>{/each}
              </details>{/if}
          </div>
          <div class="sheet panel">
            <div class="row">
              <h2>Аккаунты площадок</h2>
              {#if canManage}<button class="btn" onclick={() => open('platform')}>
                  <Plus />Подключить
                </button>{/if}
            </div>
            {#each detail.accounts as a}<div class="kv">
                {a.label} · {day(a.consent.at)}{#if canManage}<button
                    class="linkish"
                    onclick={() => act(() => post({ op: 'revoke', id: a.id }), 'Доступ отозван')}
                  >
                    Отключить
                  </button>{/if}
              </div>
            {:else}<p>
                Создайте аккаунт продавца на площадке и проверьте, разрешает ли она автоматическое
                размещение.
              </p>{/each}
          </div>
        {:else if page === 'admin' && admin}
          <div class="heading">
            <h1>Администрирование</h1>
            <button class="btn" onclick={loadAdmin}><RefreshCw />Обновить</button>
          </div>
          <div class="counts">
            {#each [['Пользователи', admin.users.length], ['Семьи', admin.families.length], ['Кампании', admin.campaigns.length], ['Вещи', admin.counts.lots]] as v}<div
                class="metric sheet"
              >
                <div><b>{v[1]}</b><small>{v[0]}</small></div>
              </div>{/each}
          </div>
          <Registry {admin} {base} refresh={load} {show} />
          <details class="sheet panel fold">
            <summary>
              Пользователи · {admin.users.length}<ChevronDown size={16} />
            </summary>{#each admin.users as u}<div class="kv">
                <div>{u.name}<small>{u.email}</small></div>
                {#if u.role === 'admin'}Администратор{:else}<button
                    class="btn"
                    onclick={() =>
                      act(() =>
                        api('admin/' + u.id, { status: u.status === 'active' ? 'disabled' : 'active' }),
                      )}
                  >
                    {u.status === 'active' ? 'Отключить' : 'Разрешить доступ'}
                  </button>{/if}
              </div>{/each}
          </details>
          <details class="sheet panel fold">
            <summary>
              Кампании · {admin.campaigns.length}<ChevronDown size={16} />
            </summary>{#each admin.campaigns as x}<div class="kv">
                <div>{x.title}<small>{admin.users.find((u) => u.id === x.creator)?.email}</small></div>
                <span class={'status ' + x.status}>{status[x.status]}</span>
              </div>{/each}
          </details>
          <details class="sheet panel fold">
            <summary>
              Операции · {admin.queues.length}<ChevronDown size={16} />
            </summary>{#each admin.queues as q}<div class="kv">
                {channel[q.channel]} · {status[q.status] || q.status}<b>{q.n}</b>
              </div>{/each}
          </details>
        {/if}
      </main>
    </div>
    {#if c}<nav class="phone-nav">
        {#each nav.slice(1, 5) as n}{const MobileIcon = $derived(n[1])}
          <button class={{ current: page === n[0] }} onclick={() => navigate(n[0])}>
            <MobileIcon size={20} />{n[0] === 'monitor' ? 'Ход продаж' : n[2]}
          </button>{/each}<button onclick={() => ask()}><Sparkles size={20} />Агент</button>
      </nav>{/if}
  </div>
  {#if chat && c}
    <aside class="chat-drawer sheet">
      <div class="row">
        <span class="ic"><Sparkles size={20} /></span>
        <div class="grow">
          <h3>Агент коллекции</h3>
          <small>{lot ? code(lot) + ' · ' + lot.title : c.title}</small>
        </div>
        <button class="icon" aria-label="Закрыть" onclick={() => (chat = false)}><X /></button>
      </div>
      <div class="messages" role="log" aria-label="Диалог с агентом" bind:this={conversation}>
        {#each detail.dialog as m}
          <div class={['message', { mine: m.role === 'user' }]}>
            {#if m.role === 'assistant'}<AgentAnswer
                text={m.message}
              />{:else}{m.message}{/if}{#each m.files || [] as f}<a
                class="linkish"
                href={img(f)}
                target="_blank"
                rel="noreferrer"
              >
                <Paperclip size={14} />{detail.files.find((x) => x.token === f)?.name || 'Вложение'}
              </a>{/each}
          </div>
        {:else}
          <h2>Чем помочь?</h2>
          <p>
            Прикрепите несколько фото. Разберу предметы и создам карточки в коллекции «{shelf?.title ||
              shelves[0]?.title}».
          </p>
          {#each ['Добавь вещи по фото', 'Кому мы уже писали?', 'Какие ответы требуют решения?'] as text}<button
              class="prompt"
              onclick={() => (agentText = text)}
            >
              {text}<ArrowUpRight size={17} />
            </button>{/each}
        {/each}
        {#if wait}<div class="message mine">{process}</div>
          <span class="loading loading-dots"></span>{/if}
        {#if agentError}<p class="error">{agentError}</p>{/if}
      </div>
      <div class="composer">
        {#each agentFiles as f}<button
            class="file"
            onclick={() => (agentFiles = agentFiles.filter((x) => x !== f))}
          >
            {f.name}<X size={14} />
          </button>{/each}
        <textarea
          rows={Math.min(
            5,
            Math.max(
              1,
              agentText.split('\n').reduce((n, s) => n + Math.max(1, Math.ceil(s.length / 40)), 0),
            ),
          )}
          aria-label="Сообщение агенту"
          placeholder="Напишите агенту…"
          bind:value={agentText}
          onkeydown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              talk()
            }
          }}></textarea>
        <div class="row">
          <label class="icon" aria-label="Файлы">
            <Paperclip size={19} /><input
              hidden
              type="file"
              multiple
              onchange={(e) => fileChange(e, 'agent')}
            />
          </label>{#if uploading}<small>Загрузка…</small>{/if}
          <button
            class="btn btn-primary"
            aria-label="Спросить"
            disabled={wait || uploading}
            onclick={talk}
          >
            <ArrowUp />
          </button>
        </div>
      </div>
    </aside>
  {/if}
  {#if modal}
    <button class="backdrop" aria-label="Закрыть окно" onclick={close}></button>
    <div class="dialog sheet" role="dialog" aria-modal="true" aria-label={titles[modal]}>
      <div class="row dialog-title">
        <h2>{titles[modal]}</h2>
        <button class="icon" aria-label="Закрыть" onclick={close}><X size={20} /></button>
      </div>
      <form
        onsubmit={(e) => {
          e.preventDefault()
          if (!['deleteItem', 'deleteShelf', 'deleteCampaign', 'collections'].includes(modal)) save()
        }}
      >
        {#if modal === 'collections'}
          <b>{d.title}</b>
          <div class="shelf-manager">
            {#each managedShelves as group}
              {const members = $derived(
                base.lots.filter((l) => l.campaign === d.campaign && l.shelf === group.id),
              )}
              {const archived = $derived(members.filter((l) => l.status === 'archived').length)}
              <div class="shelf-entry">
                <button type="button" class="view-shelf" onclick={() => viewShelf(group)}>
                  <span>
                    <b>{group.title}</b><small>
                      {group.status === 'paused' ? 'Пауза · ' : ''}{itemsLabel(
                        members.length - archived,
                      )}{archived ? ' · В архиве ' + archived : ''}
                    </small>
                  </span><ChevronRight size={16} />
                </button>
                {#if manages(base.campaigns.find((x) => x.id === d.campaign)) && (group.title !== 'Без коллекции' || managedShelves.length > 1)}
                  <button
                    type="button"
                    class="btn danger-outline"
                    onclick={() => confirmRemoval(group, 'deleteShelf')}
                  >
                    <Trash2 />Удалить
                  </button>
                {/if}
              </div>
            {/each}
          </div>
          <button
            type="button"
            class="btn"
            onclick={async () => {
              const id = d.campaign
              await choose(id, 'items')
              if (id === cid) open('shelf', { title: '' })
            }}
          >
            <Plus />Добавить коллекцию
          </button>
        {:else if modal === 'deleteItem' || modal === 'deleteShelf' || modal === 'deleteCampaign'}
          <div class="remove-subject">
            {#if d.label}<small>{d.label}</small>{/if}<b>{d.title}</b>
          </div>
          {#if modal === 'deleteCampaign'}
            <div class="remove-alert">
              <TriangleAlert size={20} /><b>Кампанию и все её вещи вернуть будет нельзя.</b>
            </div>
            <div class="removal-summary">
              <span>Вещи вне архива <b>{d.items - d.archived}</b></span>
              <span>В архиве <b>{d.archived}</b></span>
              <span>Коллекции <b>{d.shelves}</b></span>
              <span>Файлы <b>{d.files}</b></span>
            </div>
            <p>
              Продвижение остановится. Удалятся вещи, включая архивные, история продаж, переписка в
              кампании, чат с агентом и файлы этой кампании.
            </p>
            {#if d.queued}<p>Будут отменены отправки в очереди · {d.queued}.</p>{/if}
            {#if d.accounts}<p>
                Сохранённые в кампании данные входа на площадки удалятся. Аккаунты на сайтах сохранятся.
              </p>{/if}
            <p>
              Письма в Gmail и личном архиве сохранятся. Внешние объявления останутся на площадках{d.listings
                ? ' (в кампании отмечено публикаций — ' + d.listings + ')'
                : ''}.
            </p>
            {#if d.sending}<p class="error">
                Идёт отправка. Откройте это окно после её завершения.
              </p>{/if}
          {:else if modal === 'deleteItem'}
            <div class="remove-alert"><TriangleAlert size={20} /><b>Вернуть вещь будет нельзя.</b></div>
            <p>
              Удалятся карточка, история изменений, переговоры в кампании, заявки, черновики и данные о
              продаже.
            </p>
            <p>
              Письма в почтовом архиве и загруженные файлы сохранятся. Объявления на внешних площадках
              останутся опубликованными.
            </p>
          {:else}
            {#if d.items.length}
              <p>
                В коллекции {itemsLabel(d.items.length)}, включая архив. Вещи и их история сохранятся.
              </p>
              <label>
                Куда перенести вещи?
                <select bind:value={d.target}>
                  {#if d.title !== 'Без коллекции'}<option value={null}>Без коллекции</option>{/if}
                  {#each managedShelves.filter((x) => x.id !== d.id && (d.title === 'Без коллекции' || x.title !== 'Без коллекции') && x.status !== 'archived') as dest}<option
                      value={dest.id}
                    >
                      {dest.title}{dest.status === 'paused' ? ' · На паузе' : ''}
                    </option>{/each}
                </select>
              </label>
              {#if managedShelves.find((s) => s.id === d.id)?.status !== 'running'}<small>
                  Остановленные продажи останутся на паузе.
                </small>{/if}
            {:else}<p>Коллекция пуста. Вещи в других коллекциях сохранятся.</p>{/if}
            <p>Восстановить удалённую коллекцию будет нельзя.</p>
          {/if}
          <div class="actions remove-actions">
            <button type="button" class="btn" disabled={busy} onclick={close}>Отмена</button>
            <button
              type="button"
              class="btn danger-solid"
              disabled={busy || !!d.sending}
              onclick={removeConfirmed}
            >
              <Trash2 />{modal === 'deleteShelf' ? 'Удалить коллекцию' : 'Удалить навсегда'}
            </button>
          </div>
        {:else if modal === 'sale'}
          <h3>{lot.title}</h3>
          <label>
            Дата продажи<input type="date" required max={dateKey(new Date())} bind:value={d.soldOn} />
          </label>
          <div class="split">
            <label>
              Сумма продажи<input inputmode="decimal" placeholder="Не указана" bind:value={d.gross} />
            </label>
            <label>
              Валюта<input
                required
                minlength="3"
                maxlength="3"
                placeholder="EUR"
                bind:value={d.currency}
              />
            </label>
          </div>
          <label>
            Комиссия и расходы<input inputmode="decimal" placeholder="Неизвестны" bind:value={d.cost} />
          </label>
          <small>
            Чтобы посчитать сумму на руки, укажите обе суммы. Если расходов не было, введите 0. Проданный
            лот снимается с продвижения.
          </small>
        {:else if modal === 'profile'}
          <label>Имя<input required bind:value={d.name} /></label>
          <p>{user.email}</p>
          <button
            class="linkish"
            type="button"
            onclick={async () => {
              await api('auth/logout', {})
              location.assign('/')
            }}
          >
            <LogOut size={16} />Выйти
          </button>
        {:else if modal === 'campaign' || modal === 'shelf'}
          <label>
            Название<input
              required
              bind:value={d.title}
              placeholder={modal === 'campaign' ? 'Например, переезд' : 'Мебель и декор'}
            />
          </label>
          {#if modal === 'campaign'}
            <label>
              Кто видит кампанию<select bind:value={d.family}>
                <option value={null}>Только я</option>{#each base.families as family}<option
                    value={family.id}
                  >
                    {family.title} · Семья
                  </option>{/each}
              </select>
            </label>
            <label>Где продаём<input required bind:value={d.market} /></label>
            <details class="fold">
              <summary>Название первой коллекции<ChevronDown size={16} /></summary><label>
                Первая коллекция<input placeholder="Моя коллекция" bind:value={d.shelf} />
              </label>
            </details>
          {/if}
        {:else if modal === 'family'}
          <label>Название семьи<input required bind:value={d.title} /></label>
          <label>
            Предоставить доступ по email<input
              type="email"
              placeholder="name@example.com"
              bind:value={d.email}
            />
          </label>
          <small>
            После входа с этим email участник увидит семейные кампании и сможет принимать решения по
            продажам. Передайте ему ссылку на кабинет.
          </small>
          {#each d.members as x}<div class="row">
              <span>{x}</span><button
                aria-label="Убрать"
                type="button"
                class="icon"
                onclick={() => (d.members = d.members.filter((v) => v !== x))}
              >
                <Trash2 size={17} />
              </button>
            </div>{/each}
        {:else if modal === 'editAgent'}
          <b>{d.title}</b>
          <label>
            Что изменить?
            <textarea
              required
              minlength="2"
              maxlength="2600"
              rows="3"
              placeholder="Например, сократи описание и укажи цену 6 400 €"
              disabled={busy}
              bind:value={d.instruction}
              oninput={() => {
                d.proposal = null
                error = ''
              }}></textarea>
          </label>
          {#if d.proposal}
            {#each Object.entries(d.proposal.changes) as [k, v]}
              <div class="edit-diff">
                <b>{fieldLabel[k]}</b><small>Было</small>
                <p>{d.proposal.original[k] || 'Не указано'}</p>
                <small>Станет</small><strong>{v || 'Не указано'}</strong>
              </div>
            {:else}<p>{d.proposal.message || 'Нет изменений. Уточните, что исправить.'}</p>{/each}
            {#if Object.keys(d.proposal.changes).length}
              <small>
                Пока ничего не сохранено. Чтобы уточнить правку, измените запрос выше. После сохранения
                старые черновики по вещи потеряют актуальность.
              </small>
            {/if}
          {/if}
        {:else if modal === 'item'}
          <div class="photo-edit">
            {#each d.images as id}
              <div>
                <img src={img(id)} alt="Вещь" /><button
                  class="icon"
                  type="button"
                  aria-label="Убрать фото"
                  onclick={() => (d.images = d.images.filter((x) => x !== id))}
                >
                  <X size={15} />
                </button>
                <label class="check">
                  <input type="checkbox" class="checkbox" bind:group={d.publicImages} value={id} />Для
                  сайта
                </label>
              </div>
            {/each}<label class="drop">
              <ImagePlus />Фото<input
                hidden
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onchange={(e) => fileChange(e, 'item')}
              />
            </label>
          </div>
          {#if d.images.length}<small>
              Для сайта выбирайте только фото без серийных номеров и личных данных.
            </small>{/if}
          <label>
            Название вещи<input required bind:value={d.title} placeholder="Марка, модель или название" />
          </label>
          <div class="split">
            <label>
              Коллекция<select bind:value={d.shelf}>
                {#each shelves as s}<option value={s.id}>{s.title}</option>{/each}
              </select>
            </label>
            <label>
              Категория<input
                list="categories"
                required
                placeholder="Выберите или введите"
                bind:value={d.category}
              /><datalist id="categories">
                {#each categories as x}<option value={x}></option>{/each}
              </datalist>
            </label>
          </div>
          <div class="strategy">
            {#each Object.keys(strategies) as k}<button
                type="button"
                class={{ chosen: d.strategy === k }}
                onclick={() => (d.strategy = k)}
              >
                {k}
              </button>{/each}
          </div>
          <small>{strategies[d.strategy]}</small>
          <div class="split">
            <label>Цена для продажи<input placeholder="По запросу" bind:value={d.price} /></label><label>
              Валюта<input required bind:value={d.currency} />
            </label>
          </div>
          <details class="fold">
            <summary>Описание и характеристики<ChevronDown size={16} /></summary>
            <div class="field-stack">
              <div class="split">
                <label>Где находится<input bind:value={d.country} /></label><label>
                  Состояние<input bind:value={d.condition} />
                </label>
              </div>
              <label>Описание<textarea rows="4" bind:value={d.description}></textarea></label>
              <label>
                Характеристики<textarea
                  rows="3"
                  placeholder="Пробег, размеры, материал, год выпуска…"
                  bind:value={d.attributes}></textarea>
              </label>
            </div>
          </details>
        {:else if modal === 'mail'}
          <label>Адрес Gmail<input type="email" required bind:value={d.address} /></label>
          <label class="check">
            <input type="checkbox" class="checkbox" required bind:checked={d.archive} />Сохранять
            входящие и отправленные письма в моём личном архиве. Служебные коды исключены.
          </label>
          <label>
            Consumer API key Composio<input
              type="password"
              placeholder="ck_…"
              required
              autocomplete="off"
              bind:value={d.key}
            />
          </label>
          <small>
            Получите ключ подключения Gmail на <a
              class="link"
              href="https://connect.composio.dev"
              target="_blank"
              rel="noreferrer"
            >
              Composio
            </a>. После проверки укажите ящик в каналах продаж.
          </small>
        {:else if modal === 'platform'}
          <label>
            Страница входа<input required type="url" bind:value={d.url} placeholder="https://…" />
          </label>
          <label>Логин<input required autocomplete="off" bind:value={d.login} /></label>
          <label>
            Пароль<input required type="password" autocomplete="new-password" bind:value={d.password} />
          </label>
          <label class="check">
            <input type="checkbox" class="checkbox" required bind:checked={d.checked} />Я создал аккаунт
            и проверил, что правила площадки разрешают автоматизацию.
          </label>
          <label class="check">
            <input type="checkbox" class="checkbox" required bind:checked={d.automation} />Разрешаю
            хранить данные зашифрованными и входить для публикации одобренных объявлений.
          </label>
        {:else if modal === 'setting'}
          <label>Название<input required bind:value={d.title} /></label>
          <div class="split">
            <label>География<input required bind:value={d.settings.market} /></label><label>
              Цель на вещь<input type="number" min="1" max="500" required bind:value={d.settings.goal} />
            </label>
          </div>
          <label>Язык переписки<input required bind:value={d.settings.language} /></label>
          <label>
            Ящик отправителя<select bind:value={d.mailbox}>
              <option value={null}>Без почты</option>{#each base.accounts as a}<option value={a.id}>
                  {a.address}
                </option>{/each}
            </select>
          </label>
          <div class="actions enabled-channels">
            {#each ['email', 'form', 'listing'] as key}<label class="check">
                <input type="checkbox" class="checkbox" bind:checked={d.settings[key]} />{channel[key]}
              </label>{/each}
          </div>
          <details class="fold">
            <summary>Данные для форм<ChevronDown size={16} /></summary>
            <div class="split">
              <label>Имя<input bind:value={d.settings.name} /></label><label>
                Контактный email<input type="email" bind:value={d.settings.contact} />
              </label><label>Телефон<input type="tel" bind:value={d.settings.phone} /></label><label>
                Город<input bind:value={d.settings.city} />
              </label>
            </div>
          </details>
          <details class="fold">
            <summary>Свои источники · {d.settings.sources.length}<ChevronDown size={16} /></summary>
            <div class="field-stack">
              {#each d.settings.sources as s, i}<div class="block">
                  <div class="row">
                    <input required placeholder="Название" bind:value={s.name} /><button
                      type="button"
                      class="icon"
                      aria-label="Удалить источник"
                      onclick={() => (d.settings.sources = d.settings.sources.filter((_, k) => k !== i))}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <input placeholder="Адрес почты" type="email" bind:value={s.recipient} /><input
                    placeholder="https://…"
                    type="url"
                    bind:value={s.url}
                  />
                </div>{/each}
              <button
                type="button"
                class="linkish"
                onclick={() =>
                  (d.settings.sources = [...d.settings.sources, { name: '', recipient: '', url: '' }])}
              >
                <Plus size={16} />Источник
              </button>
            </div>
          </details>
          <label class="check">
            <input type="checkbox" class="checkbox" bind:checked={d.settings.auto} />Разрешаю
            автоотправку писем и форм по указанным мной адресам при работе кампании
          </label>
        {:else if modal === 'launch'}
          <h3>{c.title}</h3>
          <p>
            {itemsLabel(lots.length)} · {c.settings.market} · цель {touches(c.settings.goal)} на вещь.
          </p>
          <p>
            Агент будет исследовать рынок и готовить материалы по включённым каналам. {c.settings.auto
              ? 'Письма и формы по вашим адресам будут отправляться автоматически.'
              : 'Каждая отправка требует вашего решения.'}
          </p>
          {#if c.legacy}<small>
              История перенесена из семейного бота. Эта кнопка управляет работой платформы.
            </small>{/if}
        {:else if modal === 'draft'}
          {#if d.parent || d.id}<b>{code(focusLot)} · {focusLot?.title}</b>
          {:else}<label>
              Вещь<select bind:value={d.lot}>
                {#each draftable as l}<option value={l.id}>{code(l)} · {l.title}</option>{/each}
              </select>
            </label>{/if}
          {#if !d.parent}<label>
              Канал<select bind:value={d.channel}>
                {#each ['email', 'form', 'listing'] as k}<option value={k}>{channel[k]}</option>{/each}
              </select>
            </label>{/if}
          <label>
            {d.channel === 'email' ? 'Получатель' : 'Ссылка на страницу'}<input
              required
              type={d.channel === 'email' ? 'email' : 'url'}
              disabled={!!d.parent}
              bind:value={d.target}
            />
          </label>
          {#if d.channel !== 'email'}<button
              type="button"
              class="linkish"
              disabled={busy || !d.target}
              onclick={() =>
                act(
                  async () => {
                    preview = await post({ op: 'inspect', url: d.target })
                  },
                  '',
                  false,
                )}
            >
              Проверить поля сайта
            </button>
            {#if preview}<small>
                {preview.title} · {preview.fields.map((f) => f.label || f.type).join(', ')}
              </small>{/if}
          {/if}
          <label>Тема или заголовок<input required bind:value={d.title} /></label><label>
            Текст<textarea required rows="5" bind:value={d.body}></textarea>
          </label>
          {const choices = $derived(
            (d.channel === 'listing' ? focusLot?.details.publicImages : focusLot?.images) || [],
          )}
          {#if choices.length}<details class="fold">
              <summary>Фото вещи · {choices.length}<ChevronDown size={16} /></summary>
              <div class="photo-edit">
                {#each choices as id}<label class="check">
                    <img alt="Фото" src={img(id)} /><input
                      type="checkbox"
                      class="checkbox"
                      value={id}
                      bind:group={d.files}
                    />
                  </label>{/each}
              </div>
            </details>{/if}
          {#if d.channel !== 'listing'}<label class="linkish">
              <Paperclip size={17} />Добавить вложения<input
                hidden
                type="file"
                multiple
                onchange={(e) => fileChange(e, 'draft')}
              />
            </label>{/if}
          {#each selectedFiles as f}<button
              type="button"
              class="file"
              onclick={() => (d.files = d.files.filter((v) => v !== f.token))}
            >
              {f.name}<X size={15} />
            </button>{/each}
        {:else if modal === 'event'}
          <small>
            {focusLot ? code(focusLot) + ' · ' + focusLot.title : c.title} · {day(d.occurred)}
          </small>
          {const copy = $derived(eventCopy(d))}
          <div class="actions">
            <span class={'status ' + d.status}>
              {d.details.handledAt && d.status === 'inbox' ? 'Разобрано' : statusOf(d)}
            </span>{channel[d.channel]}
            {#if focusLot}<a class="linkish" href={'/lots/' + focusLot.id}>
                К вещи <ChevronRight size={14} />
              </a>{/if}
          </div>
          {#if copy[0]}
            <div class="decision-guide">
              <h3>{copy[0]}</h3>
              {#if copy[1]}<p>{copy[1]}</p>{/if}
              {#if ['review', 'blocked'].includes(d.status)}
                {#if c.status !== 'running' || focusLot?.status !== 'running' || shelves.find((s) => s.id === focusLot?.shelf)?.status !== 'running'}
                  <p>Перед отправкой возобновите кампанию, коллекцию и продажу вещи.</p>
                {:else if !c.settings[d.channel] || base.features?.[d.channel] === false}<p>
                    Сейчас этот канал выключен. Перед отправкой откройте «Каналы продаж».
                  </p>{/if}
              {/if}
            </div>
          {/if}
          <h3>{d.title}</h3>
          {#if d.channel === 'listing' && ['live', 'unknown'].includes(d.status)}
            {#if link(d.details.url)}
              <a class="linkish" href={d.details.url} target="_blank" rel="noopener noreferrer">
                Открыть объявление <ExternalLink size={16} />
              </a>
            {:else if link(d.target)}<a
                class="linkish"
                href={d.target}
                target="_blank"
                rel="noopener noreferrer"
              >
                Открыть площадку <ExternalLink size={16} />
              </a>
            {:else}<b>{d.target}</b>{/if}
            <label>
              Ссылка на объявление · необязательно
              <input type="url" maxlength="2048" placeholder="https://…" bind:value={d.listingUrl} />
            </label>
            {#if d.listingUrl.trim() && d.listingUrl !== d.details.url}
              <button
                type="button"
                class="btn"
                disabled={busy}
                onclick={() =>
                  act(
                    () =>
                      post({
                        op: 'decision',
                        action: 'listingUrl',
                        id: d.id,
                        version: d.updatedAt,
                        url: d.listingUrl,
                      }),
                    'Ссылка сохранена',
                  )}
              >
                Сохранить ссылку
              </button>
            {/if}
          {:else if link(d.target)}<a class="linkish" href={d.target} target="_blank" rel="noreferrer">
              {d.target}<ExternalLink size={16} />
            </a>{:else}<b>{d.target}</b>{/if}
          {#if d.details.error}<p class="error">{d.details.error}</p>{/if}
          {#if d.details.body}<div class="letter">
              {#if d.channel === 'system' && d.status === 'analysis'}<AgentAnswer
                  text={d.details.body}
                />{:else}{d.details.body}{/if}
            </div>{/if}
          {#if d.details.source && link(d.details.source)}<a
              class="linkish"
              href={d.details.source}
              target="_blank"
              rel="noreferrer"
            >
              Источник контакта<ExternalLink size={15} />
            </a>{/if}
          {#each d.details.files || [] as id}<a
              class="file"
              href={img(id)}
              target="_blank"
              rel="noreferrer"
            >
              <Paperclip size={14} />{detail.files.find((f) => f.token === id)?.name}
            </a>{/each}
          {#if d.thread && d.channel === 'email' && ['sent', 'inbox'].includes(d.status)}<a
              class="linkish"
              href={'/threads/' + d.campaign + '/' + d.thread}
            >
              Открыть цепочку писем<ChevronRight size={16} />
            </a>{/if}
          {#if d.mail || d.details.mid}
            <details class="fold">
              <summary>Открыть в почте<ChevronDown size={16} /></summary>
              <div class="field-stack">
                {#if d.mail}<button
                    class="linkish"
                    type="button"
                    onclick={() => follow({ mail: d.mail })}
                  >
                    <Sparkles size={16} />Разобрать в личном архиве
                  </button>{/if}
                {#if d.details.mid}<a
                    class="linkish"
                    href={'https://mail.google.com/mail/u/0/#all/' + d.details.mid}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Оригинал в Gmail<ExternalLink size={16} />
                  </a>{/if}
              </div>
            </details>
          {/if}
          {#if d.channel !== 'system'}
            <details class="family-note">
              <summary class="linkish">
                <NotebookTabs size={16} />{d.details.note
                  ? 'Заметка для семьи'
                  : 'Добавить заметку'}<ChevronDown size={15} />
              </summary>
              <label>
                Заметка для семьи · необязательно<textarea
                  rows="2"
                  maxlength="2000"
                  bind:value={d.details.note}></textarea>
              </label>
              <button class="btn" type="button" disabled={busy} onclick={() => decision('note')}>
                Сохранить заметку
              </button>
            </details>
            <div class="actions">
              {#if ['review', 'blocked', 'outdated'].includes(d.status)}<button
                  type="button"
                  class="btn"
                  onclick={() => newDraft(focusLot, null, d)}
                >
                  Изменить
                </button>{/if}
              {#if ['review', 'blocked', 'queued'].includes(d.status)}<button
                  type="button"
                  disabled={busy}
                  class="btn"
                  onclick={() => decision('cancel')}
                >
                  Отменить
                </button>{/if}
              {#if ['review', 'blocked'].includes(d.status)}<button
                  type="button"
                  disabled={busy}
                  class="btn btn-primary"
                  onclick={() => decision('send')}
                >
                  {d.channel === 'listing'
                    ? 'Одобрить и опубликовать'
                    : d.channel === 'form'
                      ? 'Одобрить и отправить заявку'
                      : 'Одобрить и отправить письмо'}
                </button>{/if}
              {#if d.status === 'inbox'}
                {#if !d.details.handledAt}<button
                    type="button"
                    class="btn"
                    onclick={() => decision('resolve')}
                  >
                    Письмо разобрано
                  </button>{/if}
                <button
                  type="button"
                  class="btn"
                  onclick={() => {
                    let q =
                      'Подготовь ответ на входящее письмо №' +
                      d.id +
                      ' от ' +
                      d.target +
                      ' по ' +
                      code(focusLot)
                    close()
                    ask(q)
                  }}
                >
                  Спросить агента
                </button>
                <button type="button" class="btn btn-primary" onclick={() => newDraft(focusLot, d)}>
                  Ответить
                </button>
              {/if}
              {#if d.status === 'unknown' && d.channel === 'listing'}
                <button type="button" class="btn" onclick={close}>Пропустить</button>
                {#each [true, false] as success}
                  <button
                    type="button"
                    class={['btn', { 'btn-primary': success }]}
                    disabled={busy}
                    onclick={() =>
                      act(() =>
                        post({
                          op: 'decision',
                          action: 'reconcileWeb',
                          id: d.id,
                          version: d.updatedAt,
                          success,
                          url: success ? d.listingUrl : undefined,
                          note: d.details.note || undefined,
                        }),
                      )}
                  >
                    {success ? 'Объявление опубликовано' : 'Объявление не вышло'}
                  </button>
                {/each}
              {/if}
              {#if d.status === 'unknown' && d.channel === 'email'}<button
                  class="btn"
                  type="button"
                  onclick={() => decision('check')}
                >
                  Проверить отправленные в Gmail
                </button>{/if}
            </div>
          {/if}
        {/if}
        {#if error}<p class="error">{error}</p>{/if}
        {#if !['event', 'deleteItem', 'deleteShelf', 'deleteCampaign', 'collections'].includes(modal)}<button
            class="btn btn-primary big"
            disabled={busy || uploading}
          >
            {#if busy || uploading}<span class="loading loading-spinner"></span>{/if}{modal ===
            'editAgent'
              ? d.proposal && Object.keys(d.proposal.changes).length
                ? 'Применить изменения'
                : 'Показать изменения'
              : modal === 'launch'
                ? 'Запустить кампанию'
                : modal === 'draft'
                  ? 'На согласование'
                  : modal === 'campaign'
                    ? 'Создать кампанию'
                    : 'Сохранить'}
          </button>{/if}
      </form>
    </div>
  {/if}
  {#if busy && !modal}<div class="snack">
      <span class="loading loading-spinner"></span>Выполняю…
    </div>{/if}
{/if}
{#if toast}<div class="snack" role="status">{toast}</div>{/if}
