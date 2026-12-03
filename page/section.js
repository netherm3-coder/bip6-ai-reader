// Один розділ тексту: лише його текст, унизу «◀ Назад» / «Зміст» / «Далі ▶».
// «Назад» і «Далі» замінюють цю сторінку сусіднім розділом, тож свайп назад (і «Зміст»)
// завжди веде до змісту. Нижня фізична кнопка — наступний розділ, якщо годинник
// віддає її натискання програмі.

import * as hmUI from '@zos/ui'
import { back, replace } from '@zos/router'
import { getDeviceInfo } from '@zos/device'
import { onKey, offKey, KEY_SHORTCUT, KEY_DOWN, KEY_EVENT_CLICK } from '@zos/interaction'
import { loadIndex, readText, setLastSection } from '../utils/cache'
import { parseSections } from '../utils/sections'
import { COLOR, STATUS_BAR_H, MAX_SHOWN } from '../utils/constants'
import { statusBar, parseParams, textHeight, splitChunks, markStarted, arrows } from '../utils/ui'
import { holdScreen, refreshScreen, releaseScreen, wakeRelaunch } from '../utils/screen'

const PAD_X = 22
const TITLE_SIZE = 30
const BODY_SIZE = 26
const CHUNK = 500
const NAV_H = 60
const NAV_GAP = 8
const NAV_SIZE = 22

Page({
  onInit(params) {
    const p = parseParams(params)
    markStarted()
    this.id = String(p.id || '')
    this.n = Math.max(0, Math.floor(Number(p.n) || 0))
    this.destroyed = false
    this.navigating = false
    const idx = loadIndex()
    this.item = idx.items.find((i) => i.id === this.id) || null
    const text = this.item ? readText(this.id) : null
    this.sections = text === null ? [] : parseSections(text)
  },

  build() {
    const { width: W } = getDeviceInfo()
    this.W = W
    statusBar(true)
    holdScreen()
    wakeRelaunch(false)
    const textW = W - PAD_X * 2
    let y = STATUS_BAR_H + 6

    const secs = this.sections
    if (!this.item || !secs.length) {
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 30,
        y: y + 40,
        w: W - 60,
        h: 80,
        text: 'Текст не знайдено',
        text_size: 26,
        color: COLOR.TEXT_DIM,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP
      })
      this.navRow(y + 150, false)
      return
    }
    if (this.n > secs.length - 1) this.n = secs.length - 1
    const s = secs[this.n]
    setLastSection(this.id, this.n)

    hmUI.createWidget(hmUI.widget.TEXT, {
      x: PAD_X,
      y,
      w: textW,
      h: 30,
      text: this.n + 1 + ' / ' + secs.length + ' · ' + (this.item.title || 'Без назви'),
      text_size: 20,
      color: COLOR.TEXT_DIM,
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.ELLIPSIS
    })
    y += 34
    const title = s.title || 'Без назви'
    const titleH = textHeight(title, TITLE_SIZE, textW) + 6
    hmUI.createWidget(hmUI.widget.TEXT, {
      x: PAD_X,
      y,
      w: textW,
      h: titleH,
      text: title,
      text_size: TITLE_SIZE,
      color: COLOR.TEXT,
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP
    })
    y += titleH + 8
    hmUI.createWidget(hmUI.widget.FILL_RECT, { x: PAD_X, y, w: textW, h: 2, radius: 1, color: COLOR.LINE })
    y += 14

    let body = s.body
    let cut = false
    if (body.length > MAX_SHOWN) {
      body = body.slice(0, MAX_SHOWN).replace(/\s+\S*$/, '')
      cut = true
    }
    const chunks = splitChunks(body, CHUNK)
    if (!chunks.length) chunks.push('(розділ порожній)')
    chunks.forEach((chunk) => {
      const t = chunk === '' ? ' ' : chunk
      const h = textHeight(t, BODY_SIZE, textW) + 4
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: PAD_X,
        y,
        w: textW,
        h,
        text: t,
        text_size: BODY_SIZE,
        color: chunk === '(розділ порожній)' ? COLOR.TEXT_DIM : COLOR.TEXT_SOFT,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP
      })
      y += h
    })
    if (cut) {
      y += 10
      const note = '… Показано ' + MAX_SHOWN + ' з ' + s.body.length + ' символів розділу. Повністю — на телефоні.'
      const h = textHeight(note, 20, textW) + 4
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: PAD_X,
        y,
        w: textW,
        h,
        text: note,
        text_size: 20,
        color: COLOR.TEXT_DIM,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP
      })
      y += h
    }
    y += 24
    y = this.navRow(y, true)
    hmUI.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: y + 40, w: W, h: 2, radius: 0, color: COLOR.BG })
    this.watchKeys()
  },

  // «◀ Назад» | «Зміст» | «Далі ▶». Немає сусіднього розділу — місце лишається порожнім.
  navRow(y, withSiblings) {
    const W = this.W
    const slotW = Math.floor((W - 32 - NAV_GAP * 2) / 3)
    const [left, right] = arrows(NAV_SIZE)
    const slot = (i, text, onClick, primary) =>
      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 16 + i * (slotW + NAV_GAP),
        y,
        w: slotW,
        h: NAV_H,
        radius: NAV_H / 2,
        normal_color: primary ? COLOR.ACCENT : COLOR.NEUTRAL,
        press_color: primary ? COLOR.ACCENT_PRESS : COLOR.NEUTRAL_PRESS,
        text,
        text_size: NAV_SIZE,
        color: COLOR.TEXT,
        click_func: onClick
      })
    const total = this.sections.length
    if (withSiblings && this.n > 0) slot(0, left + ' Назад', () => this.go(this.n - 1), false)
    slot(1, 'Зміст', () => this.toToc(), false)
    if (withSiblings && this.n < total - 1) slot(2, 'Далі ' + right, () => this.go(this.n + 1), true)
    return y + NAV_H
  },

  go(n) {
    if (this.navigating || this.destroyed) return
    if (n < 0 || n >= this.sections.length) return
    this.navigating = true
    replace({ url: 'page/section', params: JSON.stringify({ id: this.id, n }) })
  },

  toToc() {
    if (this.navigating || this.destroyed) return
    this.navigating = true
    back()
  },

  // Коротке натискання нижньої кнопки — наступний розділ. Верхню кнопку не чіпаємо.
  watchKeys() {
    try {
      onKey({
        callback: (key, ev) => {
          if (key !== KEY_SHORTCUT && key !== KEY_DOWN) return false
          if (ev === KEY_EVENT_CLICK) this.go(this.n + 1)
          return true
        }
      })
      this.keys = true
    } catch (e) {
      this.keys = false
    }
  },

  onResume() {
    refreshScreen()
  },

  onDestroy() {
    this.destroyed = true
    if (this.keys) {
      try {
        offKey()
      } catch (e) {}
    }
    releaseScreen()
  }
})
