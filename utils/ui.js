import * as hmUI from '@zos/ui'
import { isDimmed } from './dim'
import { getScrollTop } from '@zos/page'

// Рядок стану з назвою й часом малює система, притемнити його не можна — при
// затемненні (utils/dim.js) він ховається.
export function statusBar(visible) {
  try {
    if (typeof hmUI.setStatusBarVisible === 'function') hmUI.setStatusBarVisible(!!visible && !isDimmed())
  } catch (e) {}
}

export function parseParams(params) {
  if (!params) return {}
  if (typeof params === 'object') return params
  try {
    return JSON.parse(params) || {}
  } catch (e) {
    return {}
  }
}

// Спільне для всіх сторінок програми (кожна сторінка — окремий модуль).
export function globalData() {
  try {
    const app = getApp()
    const g = app && app._options && app._options.globalData
    if (g) return g
  } catch (e) {}
  return globalData.fallback || (globalData.fallback = {})
}

// Позначає, що програма вже показала сторінку. true — ця сторінка перша
// (наприклад, читалку відкрила система після пробудження екрана).
export function markStarted() {
  const g = globalData()
  const first = !g.started
  g.started = true
  return first
}

export function setProps(widget, props) {
  if (!widget) return
  try {
    widget.setProperty(hmUI.prop.MORE, props)
  } catch (e) {}
}

export function removeWidget(widget) {
  if (!widget) return
  try {
    hmUI.deleteWidget(widget)
  } catch (e) {
    try {
      widget.setProperty(hmUI.prop.VISIBLE, false)
    } catch (e2) {}
  }
}

// Оцінка, якщо getTextLayout недоступний: середня ширина символу ~0.55 кегля.
function estimate(text, size, width) {
  const perRow = Math.max(1, Math.floor(width / (size * 0.55)))
  let rows = 0
  String(text).split('\n').forEach((line) => {
    rows += Math.max(1, Math.ceil(line.length / perRow))
  })
  return { rows, height: Math.ceil(rows * size * 1.3) }
}

export function measure(text, size, width) {
  try {
    const r = hmUI.getTextLayout(text, { text_size: size, text_width: width, wrapped: 1 })
    if (r && r.height > 0) return { rows: r.rows || 0, height: r.height }
  } catch (e) {}
  return estimate(text, size, width)
}

export function textHeight(text, size, width) {
  return measure(text || ' ', size, width).height
}

// Довгий текст ділиться на шматки до maxLen символів (цілими рядками, де можна),
// щоб жоден віджет TEXT не був надто високим, а віджетів не було забагато.
export function splitChunks(text, maxLen) {
  const lines = []
  let blank = 0
  String(text)
    .split('\n')
    .forEach((line) => {
      if (line.trim() === '') {
        blank += 1
        if (blank <= 1) lines.push('')
        return
      }
      blank = 0
      let rest = line
      while (rest.length > maxLen) {
        let cut = rest.lastIndexOf(' ', maxLen)
        if (cut < maxLen * 0.6) cut = maxLen
        lines.push(rest.slice(0, cut))
        rest = rest.slice(cut).replace(/^ /, '')
      }
      lines.push(rest)
    })
  while (lines.length && lines[0] === '') lines.shift()
  while (lines.length && lines[lines.length - 1] === '') lines.pop()

  // Порожній рядок між абзацами зберігається: на межі шматків він стає
  // першим (порожнім) рядком наступного шматка.
  const chunks = []
  let cur = ''
  let pendingBlank = false
  lines.forEach((line) => {
    if (line === '') {
      pendingBlank = cur !== ''
      return
    }
    const piece = (pendingBlank ? '\n' : '') + line
    if (cur && cur.length + 1 + piece.length > maxLen) {
      chunks.push(cur)
      cur = piece
    } else {
      cur = cur ? cur + '\n' + piece : piece
    }
    pendingBlank = false
  })
  if (cur) chunks.push(cur)
  return chunks
}

export function scrollTop() {
  try {
    return getScrollTop() || 0
  } catch (e) {
    return 0
  }
}

// Торкання групи віджетів (картка): не спрацьовує, якщо сторінку прокрутили.
export function tappable(widgets, onTap, onPress) {
  let press = null
  const down = () => {
    press = { top: scrollTop(), t: Date.now() }
    if (onPress) onPress(true)
  }
  const up = () => {
    const p = press
    press = null
    if (onPress) onPress(false)
    if (!p || Math.abs(scrollTop() - p.top) > 6 || Date.now() - p.t > 1500) return
    onTap()
  }
  widgets.forEach((w) => {
    try {
      w.addEventListener(hmUI.event.CLICK_DOWN, down)
      w.addEventListener(hmUI.event.CLICK_UP, up)
    } catch (e) {}
  })
}

function rawWidth(text, size) {
  try {
    const r = hmUI.getTextLayout(text, { text_size: size, text_width: 2000, wrapped: 0 })
    return r && r.width > 0 ? r.width : 0
  } catch (e) {
    return 0
  }
}

// Один рядок, укорочений із «…», щоб уміститися в width.
export function fitLine(text, size, width) {
  const t = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
  const full = rawWidth(t, size)
  if (!(full > 0)) {
    const max = Math.max(4, Math.floor(width / (size * 0.55)))
    return t.length <= max ? t : t.slice(0, max - 1).replace(/\s+$/, '') + '…'
  }
  if (full <= width) return t
  let lo = 0
  let hi = t.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (rawWidth(t.slice(0, mid).replace(/\s+$/, '') + '…', size) <= width) lo = mid
    else hi = mid - 1
  }
  return t.slice(0, lo).replace(/[\s,.;:–—-]+$/, '') + '…'
}

// Чи є символ у шрифті годинника: ширина як у свідомо відсутнього (U+0378) — немає.
export function hasGlyph(ch, size) {
  const base = rawWidth('aa', size)
  const w = rawWidth('a' + ch + 'a', size) - base
  if (!(base > 0) || !(w > 0)) return false
  const miss = rawWidth('a\u0378a', size) - base
  return !(miss > 0 && Math.abs(miss - w) < 0.5)
}

// Перший символ зі списку, який є в шрифті годинника (для стрілок), інакше ''.
export function pickGlyph(list, size) {
  for (let i = 0; i < list.length; i++) if (hasGlyph(list[i], size)) return list[i]
  return ''
}

// Підпис кнопки яскравості: сонце, якщо воно є в шрифті годинника, інакше «Яскр».
export function dimLabel(size, width) {
  const sun = pickGlyph(['☀', '☼'], size)
  if (sun) return sun
  return fitLine('Яскр', size, width) === 'Яскр' ? 'Яскр' : 'Я'
}
