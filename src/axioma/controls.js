/* AXIOMA Analytics / public / adapted for anysale */
/** Dependency-free report filters. Host applications own the resulting report state. */
const DAY = 86_400_000
const $ = (selector, root = document) => root.querySelector(selector)
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  )
const icons = {
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
}
const icon = (name) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`
let activeControl

export function closeControlsModal() {
  if (!activeControl) return
  const current = activeControl
  activeControl = null
  current.dispose()
  current.root.replaceChildren()
  delete current.root.dataset.controlsModal
  document.body.style.overflow = current.previousOverflow
  if (current.trigger?.isConnected) current.trigger.focus({ preventScroll: true })
}

function openModal({
  title,
  subtitle = '',
  className = '',
  body,
  footer,
  autofocus,
  onClick,
  onInput,
  onChange,
  onKeydown,
}) {
  closeControlsModal()
  const root = document.getElementById('modal-root')
  if (!root) throw new Error('Report controls require #modal-root')
  const trigger = document.activeElement
  const previousOverflow = document.body.style.overflow
  root.dataset.controlsModal = 'true'
  root.innerHTML = `<div class="controls-backdrop"><section class="controls-modal ${className}" role="dialog" aria-modal="true" aria-labelledby="controls-title"${subtitle ? ' aria-describedby="controls-subtitle"' : ''}>
    <div class="modal-header controls-header"><div><h2 id="controls-title">${escape(title)}</h2>${subtitle ? `<p id="controls-subtitle" class="controls-subtitle">${escape(subtitle)}</p>` : ''}</div><button type="button" class="icon controls-close" aria-label="Закрыть окно">${icon('close')}</button></div>
    <div class="controls-body">${body}</div><div class="controls-footer">${footer}</div>
  </section></div>`
  document.body.style.overflow = 'hidden'
  const click = (event) => {
    event.stopPropagation()
    if (
      event.target.classList.contains('controls-backdrop') ||
      event.target.closest('.controls-close,[data-control-cancel]')
    ) {
      closeControlsModal()
      return
    }
    onClick?.(event, root)
  }
  const input = (event) => {
    event.stopPropagation()
    onInput?.(event, root)
  }
  const change = (event) => {
    event.stopPropagation()
    onChange?.(event, root)
  }
  const keydown = (event) => {
    if (!activeControl || activeControl.root !== root) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeControlsModal()
      return
    }
    if (event.key === 'Tab') {
      const elements = [
        ...root.querySelectorAll(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
        ),
      ].filter((element) => element.tabIndex >= 0 && element.getClientRects().length)
      const first = elements[0],
        last = elements.at(-1)
      if (
        event.shiftKey &&
        (document.activeElement === first || !root.contains(document.activeElement))
      ) {
        event.preventDefault()
        last?.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !root.contains(document.activeElement))
      ) {
        event.preventDefault()
        first?.focus()
      }
      event.stopPropagation()
    }
    onKeydown?.(event, root)
  }
  root.addEventListener('click', click)
  root.addEventListener('input', input)
  root.addEventListener('change', change)
  document.addEventListener('keydown', keydown, true)
  activeControl = {
    root,
    trigger,
    previousOverflow,
    dispose() {
      root.removeEventListener('click', click)
      root.removeEventListener('input', input)
      root.removeEventListener('change', change)
      document.removeEventListener('keydown', keydown, true)
    },
  }
  requestAnimationFrame(() => {
    if (activeControl?.root === root) $(autofocus || '.controls-close', root)?.focus()
  })
  return root
}

/** Empty selected[] means no restriction. A complete explicit selection is preserved. */
export function openMultiSelect({
  title = 'Выберите значения',
  items = [],
  selected = [],
  onApply = () => {},
} = {}) {
  const unique = new Map()
  items.forEach((item) => {
    if (item?.id != null) unique.set(String(item.id), { ...item, id: String(item.id) })
  })
  const choices = [...unique.values()]
  const selection = new Set(selected.map(String))
  let query = ''
  const normalize = (value) =>
    String(value || '')
      .toLocaleLowerCase('ru')
      .replaceAll('ё', 'е')
  const filtered = () =>
    choices.filter((item) =>
      normalize(`${item.label} ${item.description || ''}`).includes(normalize(query).trim()),
    )
  const refresh = (root) => {
    const rows = filtered()
    $('#controls-options', root).innerHTML = rows.length
      ? rows
          .map(
            (item, index) =>
              `<label class="multi-option${selection.has(item.id) ? ' selected' : ''}" for="controls-option-${index}"><input id="controls-option-${index}" type="checkbox" data-choice="${escape(item.id)}" ${selection.has(item.id) ? 'checked' : ''}/><span class="multi-option-copy"><span class="multi-option-label">${escape(item.label)}</span>${item.description ? `<span class="multi-option-description">${escape(item.description)}</span>` : ''}</span><span class="multi-option-indicator" aria-hidden="true">${icon('check')}</span></label>`,
          )
          .join('')
      : '<div class="controls-empty"><strong>Ничего не найдено</strong><p>Попробуйте другое имя или название.</p></div>'
    const allFound = rows.length > 0 && rows.every((item) => selection.has(item.id))
    const allButton = $('[data-select-found]', root)
    allButton.textContent = allFound ? 'Снять найденные' : 'Выбрать найденные'
    allButton.disabled = !rows.length
    $('[data-clear-selection]', root).disabled = selection.size === 0
    $('#controls-count', root).textContent = selection.size
      ? `Выбрано: ${selection.size} из ${choices.length}`
      : `Без ограничений · все ${choices.length}`
    $('#controls-found', root).textContent = query.trim()
      ? `Найдено ${rows.length} из ${choices.length}`
      : `${choices.length} ${choices.length === 1 ? 'значение' : 'значений'}`
  }
  const root = openModal({
    title,
    subtitle: 'Можно выбрать несколько. Если выбор пуст, отчёт учитывает все значения.',
    className: 'multi-select-modal',
    autofocus: '#controls-search',
    body: `<div class="search-control controls-search">${icon('search')}<input id="controls-search" type="search" placeholder="Поиск по имени или названию" autocomplete="off" aria-label="Поиск значений"/></div><div class="multi-select-tools"><span id="controls-found"></span><div><button type="button" class="controls-text-button" data-select-found>Выбрать найденные</button><button type="button" class="controls-text-button" data-clear-selection>Очистить</button></div></div><div id="controls-options" class="multi-options" aria-label="Доступные значения"></div>`,
    footer:
      '<span class="controls-count" id="controls-count" role="status" aria-live="polite"></span><div class="controls-footer-actions"><button type="button" class="btn" data-control-cancel>Отмена</button><button type="button" class="btn btn-primary" data-control-apply>Применить</button></div>',
    onClick(event, modalRoot) {
      const target = event.target.closest('button')
      if (!target) return
      if (target.hasAttribute('data-select-found')) {
        const rows = filtered()
        const remove = rows.length > 0 && rows.every((item) => selection.has(item.id))
        rows.forEach((item) => (remove ? selection.delete(item.id) : selection.add(item.id)))
        refresh(modalRoot)
      } else if (target.hasAttribute('data-clear-selection')) {
        selection.clear()
        refresh(modalRoot)
      } else if (target.hasAttribute('data-control-apply')) {
        const ids = [...selection]
        closeControlsModal()
        onApply(ids)
      }
    },
    onInput(event, modalRoot) {
      if (event.target.id === 'controls-search') {
        query = event.target.value
        refresh(modalRoot)
      }
    },
    onChange(event, modalRoot) {
      const target = event.target.closest('input[data-choice]')
      if (!target) return
      target.checked ? selection.add(target.dataset.choice) : selection.delete(target.dataset.choice)
      const option = target.closest('.multi-option')
      option?.classList.toggle('selected', target.checked)
      // Update the list counters without replacing the checkbox being operated by keyboard.
      const rows = filtered()
      $('[data-select-found]', modalRoot).textContent =
        rows.length && rows.every((item) => selection.has(item.id))
          ? 'Снять найденные'
          : 'Выбрать найденные'
      $('[data-clear-selection]', modalRoot).disabled = selection.size === 0
      $('#controls-count', modalRoot).textContent = selection.size
        ? `Выбрано: ${selection.size} из ${choices.length}`
        : `Без ограничений · все ${choices.length}`
    },
  })
  refresh(root)
}

function parseISO(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const timestamp = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value
    ? timestamp
    : null
}
const iso = (timestamp) => new Date(timestamp).toISOString().slice(0, 10)
const monthStart = (timestamp) => {
  const date = new Date(timestamp)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
}
const shiftMonth = (timestamp, offset) => {
  const date = new Date(timestamp)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1)
}
const longDate = (timestamp) =>
  new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(timestamp)
const monthTitle = (timestamp) =>
  new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(timestamp)
    .replace(/\s*г\.$/, '')

/** Inclusive ISO ranges. preset is '7d' | '30d' | '90d' | 'year' | 'custom'. */
export function openDatePicker({ start, end, min = '2020-01-01', max, onApply = () => {} } = {}) {
  const today = new Date()
  const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const minTime = parseISO(min),
    maxTime = parseISO(max || todayISO)
  if (minTime == null || maxTime == null || minTime > maxTime)
    throw new TypeError('Date picker bounds must be valid ordered ISO dates')
  const clamp = (timestamp) => Math.min(maxTime, Math.max(minTime, timestamp))
  let from = clamp(parseISO(start) ?? maxTime - 29 * DAY),
    to = clamp(parseISO(end) ?? maxTime)
  if (from > to) [from, to] = [to, from]
  const model = {
    start: iso(from),
    end: iso(to),
    preset: 'custom',
    next: 'start',
    rightMonth: monthStart(to),
    focused: iso(to),
  }
  const presets = [
    { id: '7d', label: 'Последние 7 дней', days: 7 },
    { id: '30d', label: 'Последние 30 дней', days: 30 },
    { id: '90d', label: 'Последние 90 дней', days: 90 },
    { id: 'year', label: 'Последний год', days: 365 },
  ]
  model.preset =
    presets.find(
      (item) =>
        model.start === iso(clamp(maxTime - (item.days - 1) * DAY)) && model.end === iso(maxTime),
    )?.id || 'custom'
  const currentRange = () => {
    const left = parseISO(model.start),
      right = parseISO(model.end)
    return {
      left,
      right,
      valid: left != null && right != null && left >= minTime && right <= maxTime && left <= right,
    }
  }
  const calendar = (timestamp) => {
    const date = new Date(timestamp),
      year = date.getUTCFullYear(),
      month = date.getUTCMonth()
    const offset = (date.getUTCDay() + 6) % 7
    const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    const { left, right, valid } = currentRange()
    const cells = Array.from({ length: 42 }, (_, index) => {
      const day = index - offset + 1
      if (day < 1 || day > days) return '<span class="calendar-blank" aria-hidden="true"></span>'
      const value = Date.UTC(year, month, day),
        dayISO = iso(value)
      const outside = value < minTime || value > maxTime
      const isStart = value === left,
        isEnd = value === right
      const between = valid && value > left && value < right
      const classes = [
        'calendar-day',
        isStart ? 'range-start' : '',
        isEnd ? 'range-end' : '',
        between ? 'in-range' : '',
        dayISO === todayISO ? 'today' : '',
      ]
        .filter(Boolean)
        .join(' ')
      return `<button type="button" class="${classes}" data-calendar-day="${dayISO}" tabindex="${dayISO === model.focused && !outside ? '0' : '-1'}" aria-label="${escape(longDate(value))}${isStart ? ', начало периода' : ''}${isEnd ? ', конец периода' : ''}" aria-pressed="${isStart || isEnd}"${dayISO === todayISO ? ' aria-current="date"' : ''}${outside ? ' disabled' : ''}>${day}</button>`
    }).join('')
    return `<section class="calendar-month" aria-label="${escape(monthTitle(timestamp))}"><h3>${escape(monthTitle(timestamp))}</h3><div class="calendar-weekdays" aria-hidden="true">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => `<span>${day}</span>`).join('')}</div><div class="calendar-grid" role="group" aria-label="Дни месяца ${escape(monthTitle(timestamp))}">${cells}</div></section>`
  }
  function refresh(root, { fields = true, focusDay = false } = {}) {
    const range = currentRange()
    if (fields) {
      $('#range-start', root).value = model.start
      $('#range-end', root).value = model.end
    }
    $('#calendar-months', root).innerHTML =
      calendar(shiftMonth(model.rightMonth, -1)) + calendar(model.rightMonth)
    const focusVisible = $(`[data-calendar-day="${model.focused}"]:not(:disabled)`, root)
    if (!focusVisible) $('[data-calendar-day]:not(:disabled)', root)?.setAttribute('tabindex', '0')
    $('[data-calendar-prev]', root).disabled = shiftMonth(model.rightMonth, -1) <= monthStart(minTime)
    $('[data-calendar-next]', root).disabled = model.rightMonth >= monthStart(maxTime)
    $('[data-control-apply]', root).disabled = !range.valid
    const summary = $('#range-summary', root)
    const error =
      !model.start || !model.end
        ? 'Выберите начало и конец периода.'
        : range.left == null || range.right == null
          ? 'Укажите даты в допустимом формате.'
          : range.left < minTime || range.right > maxTime
            ? `Доступны даты с ${longDate(minTime)} по ${longDate(maxTime)}.`
            : range.left > range.right
              ? 'Конец периода должен быть не раньше начала.'
              : ''
    summary.textContent = error || `${longDate(range.left)} — ${longDate(range.right)}`
    summary.classList.toggle('invalid', !!error)
    $('#range-start', root).setAttribute(
      'aria-invalid',
      String(range.left == null || range.left < minTime || range.left > maxTime),
    )
    $('#range-end', root).setAttribute(
      'aria-invalid',
      String(
        range.right == null ||
          range.right < minTime ||
          range.right > maxTime ||
          (range.left != null && range.right < range.left),
      ),
    )
    $('#calendar-instruction', root).textContent =
      model.next === 'end'
        ? 'Теперь выберите последний день периода'
        : 'Выберите первый, затем последний день периода'
    root.querySelectorAll('[data-date-preset]').forEach((button) => {
      const active = button.dataset.datePreset === model.preset
      button.classList.toggle('active', active)
      button.setAttribute('aria-pressed', String(active))
    })
    if (focusDay)
      $(`[data-calendar-day="${model.focused}"]:not(:disabled)`, root)?.focus({ preventScroll: true })
  }
  function showDay(timestamp) {
    const targetMonth = monthStart(timestamp)
    if (targetMonth > model.rightMonth || targetMonth < shiftMonth(model.rightMonth, -1))
      model.rightMonth = targetMonth
    model.focused = iso(timestamp)
  }
  const root = openModal({
    title: 'Период отчёта',
    subtitle: 'Выберите готовый период или задайте свой диапазон.',
    className: 'date-picker-modal',
    autofocus: '#range-start',
    body: `<div class="date-picker-layout"><div class="date-presets" aria-label="Готовые периоды">${presets.map((preset) => `<button type="button" class="date-preset" data-date-preset="${preset.id}" aria-pressed="false">${preset.label}</button>`).join('')}<button type="button" class="date-preset active" data-date-preset="custom" aria-pressed="true">Свой диапазон</button><p>Готовые периоды заканчиваются ${escape(longDate(maxTime))}.</p></div><div class="date-picker-main"><div class="date-inputs"><label class="date-field"><span>Начало периода</span><input id="range-start" type="date" min="${iso(minTime)}" max="${iso(maxTime)}" aria-describedby="range-summary"/></label><span class="date-input-separator" aria-hidden="true">—</span><label class="date-field"><span>Конец периода</span><input id="range-end" type="date" min="${iso(minTime)}" max="${iso(maxTime)}" aria-describedby="range-summary"/></label></div><div class="calendar-navigation"><button type="button" class="icon" data-calendar-prev aria-label="Предыдущие месяцы">${icon('left')}</button><span id="calendar-instruction">Выберите первый, затем последний день периода</span><button type="button" class="icon" data-calendar-next aria-label="Следующие месяцы">${icon('right')}</button></div><div class="calendar-months" id="calendar-months"></div></div></div>`,
    footer:
      '<span class="controls-count range-summary" id="range-summary" role="status" aria-live="polite"></span><div class="controls-footer-actions"><button type="button" class="btn" data-control-cancel>Отмена</button><button type="button" class="btn btn-primary" data-control-apply>Применить</button></div>',
    onClick(event, modalRoot) {
      const button = event.target.closest('button')
      if (!button || button.disabled) return
      if (button.hasAttribute('data-control-apply')) {
        if (!currentRange().valid) return
        const result = { start: model.start, end: model.end, preset: model.preset }
        closeControlsModal()
        onApply(result)
        return
      }
      if (button.hasAttribute('data-date-preset')) {
        model.preset = button.dataset.datePreset
        const preset = presets.find((item) => item.id === model.preset)
        if (preset) {
          model.start = iso(clamp(maxTime - (preset.days - 1) * DAY))
          model.end = iso(maxTime)
          model.next = 'start'
          model.rightMonth = monthStart(maxTime)
          model.focused = iso(maxTime)
        }
        refresh(modalRoot)
        return
      }
      if (button.hasAttribute('data-calendar-prev') || button.hasAttribute('data-calendar-next')) {
        model.rightMonth = shiftMonth(
          model.rightMonth,
          button.hasAttribute('data-calendar-prev') ? -1 : 1,
        )
        refresh(modalRoot)
        return
      }
      if (button.dataset.calendarDay) {
        const picked = parseISO(button.dataset.calendarDay)
        if (picked == null || picked < minTime || picked > maxTime) return
        model.preset = 'custom'
        if (model.next === 'start') {
          model.start = iso(picked)
          model.end = ''
          model.next = 'end'
        } else {
          const first = parseISO(model.start)
          model.start = iso(Math.min(first, picked))
          model.end = iso(Math.max(first, picked))
          model.next = 'start'
        }
        showDay(picked)
        refresh(modalRoot, { focusDay: true })
      }
    },
    onInput(event, modalRoot) {
      if (!['range-start', 'range-end'].includes(event.target.id)) return
      model[event.target.id === 'range-start' ? 'start' : 'end'] = event.target.value
      model.preset = 'custom'
      model.next = 'start'
      const value = parseISO(event.target.value)
      if (value != null && value >= minTime && value <= maxTime) showDay(value)
      refresh(modalRoot, { fields: false })
    },
    onKeydown(event, modalRoot) {
      const day = event.target.closest('[data-calendar-day]')
      if (
        !day ||
        ![
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'Home',
          'End',
          'PageUp',
          'PageDown',
        ].includes(event.key)
      )
        return
      event.preventDefault()
      event.stopPropagation()
      const current = parseISO(day.dataset.calendarDay),
        currentDate = new Date(current)
      const weekday = (currentDate.getUTCDay() + 6) % 7
      let target = current
      if (event.key === 'ArrowLeft') target -= DAY
      if (event.key === 'ArrowRight') target += DAY
      if (event.key === 'ArrowUp') target -= 7 * DAY
      if (event.key === 'ArrowDown') target += 7 * DAY
      if (event.key === 'Home') target -= weekday * DAY
      if (event.key === 'End') target += (6 - weekday) * DAY
      if (event.key === 'PageUp' || event.key === 'PageDown') {
        const targetMonth = shiftMonth(
          current,
          (event.key === 'PageDown' ? 1 : -1) * (event.shiftKey ? 12 : 1),
        )
        const lastDay = new Date(shiftMonth(targetMonth, 1) - DAY).getUTCDate()
        target = targetMonth + (Math.min(currentDate.getUTCDate(), lastDay) - 1) * DAY
      }
      showDay(clamp(target))
      refresh(modalRoot, { fields: false, focusDay: true })
    },
  })
  refresh(root)
}
