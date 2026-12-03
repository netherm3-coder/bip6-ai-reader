// Відкритий текст. Якщо в ньому 2+ розділи (рядки з «#») — спершу зміст:
// «Продовжити» з останнього відкритого розділу і список розділів. Інакше —
// суцільний текст, як раніше. Якщо тексту ще немає на годиннику — бере з телефона.

import * as hmUI from '@zos/ui'
import { back, replace, push } from '@zos/router'
import { getDeviceInfo } from '@zos/device'
import { BasePage } from '@zeppos/zml/base-page'
import { loadIndex, readText, writeText, markSeen, getLastSection } from '../utils/cache'
import { parseSections, isHeading, headingTitle, preview, plural } from '../utils/sections'
import { formatStamp } from '../utils/time'
import { COLOR, STATUS_BAR_H, MAX_SHOWN } from '../utils/constants'
import { statusBar, parseParams, textHeight, splitChunks, setProps, removeWidget, markStarted, tappable, fitText } from '../utils/ui'
import { holdScreen, refreshScreen, releaseScreen, wakeRelaunch } from '../utils/screen'
import { errorMessage, bleCode } from '../utils/messages'

const PAD_X = 22
const TITLE_SIZE = 30
const BODY_SIZE = 26
const CHUNK = 500
// Зміст
const ROW_X = 16
const ROW_TITLE = 26
const ROW_GAP = 10

Page(
  BasePage({
    state: {},

    onInit(params) {
      const p = parseParams(params)
      markStarted()
      this.id = String(p.id || '')
      this.destroyed = false
      this.navigating = false
      this.tocWidgets = []
      this.idx = loadIndex()
      this.item = this.idx.items.find((i) => i.id === this.id) || null
    },

    build() {
      const { width: W } = getDeviceInfo()
      this.W = W
      statusBar(true)
      holdScreen()
      wakeRelaunch(false)

      const textW = W - PAD_X * 2
      let y = STATUS_BAR_H + 6

      if (!this.item) {
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: 30,
          y: y + 40,
          w: W - 60,
          h: 80,
          text: 'Відповідь не знайдено',
          text_size: 26,
          color: COLOR.TEXT_DIM,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.CENTER_V,
          text_style: hmUI.text_style.WRAP
        })
        this.backButton(y + 150, W)
        return
      }

      const item = this.item
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: PAD_X,
        y,
        w: textW,
        h: 30,
        text: formatStamp(item.ts),
        text_size: 20,
        color: COLOR.TEXT_DIM,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.ELLIPSIS
      })
      y += 34

      const title = item.title || 'Без назви'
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

      const text = readText(item.id)
      if (text === null) {
        this.loadingY = y
        this.loadingWidget = hmUI.createWidget(hmUI.widget.TEXT, {
          x: PAD_X,
          y,
          w: textW,
          h: 120,
          text: 'Завантаження з телефона…',
          text_size: 24,
          color: COLOR.TEXT_DIM,
          align_h: hmUI.align.LEFT,
          align_v: hmUI.align.TOP,
          text_style: hmUI.text_style.WRAP
        })
        this.load()
        return
      }

      markSeen(this.idx, item.id)
      this.sections = parseSections(text)
      if (this.sections.length >= 2) {
        this.tocTop = y
        this.lastShown = getLastSection(item.id)
        this.renderToc()
        return
      }
      this.renderPlain(text, title, y)
    },

    // ---------- суцільний текст (без розділів) ----------

    renderPlain(text, title, y) {
      const W = this.W
      const textW = W - PAD_X * 2
      // Заголовок узято з першого рядка — не повторюємо його в тексті.
      let body = text
      const firstNl = body.indexOf('\n')
      let firstLine = (firstNl < 0 ? body : body.slice(0, firstNl)).trim()
      if (isHeading(firstLine)) firstLine = headingTitle(firstLine)
      if (title && firstLine === title) body = firstNl < 0 ? '' : body.slice(firstNl + 1).replace(/^\s*\n/, '')
      let cut = false
      if (body.length > MAX_SHOWN) {
        body = body.slice(0, MAX_SHOWN).replace(/\s+\S*$/, '')
        cut = true
      }
      const chunks = splitChunks(body, CHUNK)
      if (!chunks.length && !title) chunks.push('(порожньо)')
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
          color: COLOR.TEXT_SOFT,
          align_h: hmUI.align.LEFT,
          align_v: hmUI.align.TOP,
          text_style: hmUI.text_style.WRAP
        })
        y += h
      })
      if (cut) {
        y += 10
        const note = '… Показано ' + MAX_SHOWN + ' з ' + text.length + ' символів. Повністю — на телефоні.'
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
      y = this.backButton(y, W)
      hmUI.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: y + 40, w: W, h: 2, radius: 0, color: COLOR.BG })
    },

    // ---------- зміст ----------

    renderToc() {
      this.tocWidgets.forEach(removeWidget)
      this.tocWidgets = []
      const keep = (w) => {
        this.tocWidgets.push(w)
        return w
      }
      const W = this.W
      const secs = this.sections
      const auto = !!secs[0].auto
      const x = ROW_X
      const w = W - ROW_X * 2
      let y = this.tocTop

      const count = secs.length + ' ' + (auto ? plural(secs.length, ['сторінка', 'сторінки', 'сторінок']) : plural(secs.length, ['розділ', 'розділи', 'розділів']))
      keep(
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: PAD_X,
          y,
          w: W - PAD_X * 2,
          h: 30,
          text: 'Зміст · ' + count,
          text_size: 20,
          color: COLOR.TEXT_DIM,
          align_h: hmUI.align.LEFT,
          align_v: hmUI.align.CENTER_V,
          text_style: hmUI.text_style.ELLIPSIS
        })
      )
      y += 38

      // «Продовжити» — з розділу, відкритого востаннє.
      const last = this.lastShown
      if (last !== null && last < secs.length) {
        const h = 92
        const cy = y
        const bg = keep(hmUI.createWidget(hmUI.widget.FILL_RECT, { x, y, w, h, radius: 20, color: COLOR.ACCENT }))
        const label = keep(
          hmUI.createWidget(hmUI.widget.TEXT, {
            x: x + 22,
            y: y + 10,
            w: w - 44,
            h: 30,
            text: 'Продовжити',
            text_size: 20,
            color: COLOR.TEXT,
            align_h: hmUI.align.LEFT,
            align_v: hmUI.align.CENTER_V,
            text_style: hmUI.text_style.ELLIPSIS
          })
        )
        const name = keep(
          hmUI.createWidget(hmUI.widget.TEXT, {
            x: x + 22,
            y: y + 42,
            w: w - 44,
            h: 38,
            text: secs[last].title,
            text_size: ROW_TITLE,
            color: COLOR.TEXT,
            align_h: hmUI.align.LEFT,
            align_v: hmUI.align.CENTER_V,
            text_style: hmUI.text_style.ELLIPSIS
          })
        )
        tappable(
          [bg, label, name],
          () => this.openSection(last),
          (on) => setProps(bg, { x, y: cy, w, h, radius: 20, color: on ? COLOR.ACCENT_PRESS : COLOR.ACCENT })
        )
        y += h + ROW_GAP + 6
      }

      secs.forEach((s, i) => {
        y = this.tocRow(s, i, y, auto, keep) + ROW_GAP
      })

      y += 14
      keep(this.backButtonWidget(y, W))
      y += 60
      keep(hmUI.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: y + 40, w: W, h: 2, radius: 0, color: COLOR.BG }))
    },

    // Рядок змісту: назва в один-два рядки; для «Сторінка N» — ще перші слова.
    tocRow(s, i, y, auto, keep) {
      const x = ROW_X
      const w = this.W - ROW_X * 2
      const textX = x + 28
      const textW = w - 44
      const title = fitText(s.title, ROW_TITLE, textW, 2)
      const titleH = Math.max(38, textHeight(title, ROW_TITLE, textW) + 4)
      const hint = auto ? preview(s.body, 60) : ''
      const h = 16 + titleH + (hint ? 28 : 0) + 14
      const bg = keep(hmUI.createWidget(hmUI.widget.FILL_RECT, { x, y, w, h, radius: 20, color: COLOR.CARD }))
      const current = this.lastShown === i
      const bar = keep(
        hmUI.createWidget(hmUI.widget.FILL_RECT, {
          x: x + 10,
          y: y + 18,
          w: 6,
          h: h - 36,
          radius: 3,
          color: current ? COLOR.ACCENT : COLOR.LINE
        })
      )
      const name = keep(
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: textX,
          y: y + 14,
          w: textW,
          h: titleH,
          text: title,
          text_size: ROW_TITLE,
          color: COLOR.TEXT,
          align_h: hmUI.align.LEFT,
          align_v: hmUI.align.CENTER_V,
          text_style: hmUI.text_style.WRAP
        })
      )
      const widgets = [bg, bar, name]
      if (hint) {
        widgets.push(
          keep(
            hmUI.createWidget(hmUI.widget.TEXT, {
              x: textX,
              y: y + 14 + titleH,
              w: textW,
              h: 28,
              text: hint,
              text_size: 20,
              color: COLOR.TEXT_DIM,
              align_h: hmUI.align.LEFT,
              align_v: hmUI.align.CENTER_V,
              text_style: hmUI.text_style.ELLIPSIS
            })
          )
        )
      }
      tappable(
        widgets,
        () => this.openSection(i),
        (on) => setProps(bg, { x, y, w, h, radius: 20, color: on ? COLOR.CARD_PRESS : COLOR.CARD })
      )
      return y + h
    },

    openSection(n) {
      if (this.navigating || this.destroyed) return
      this.navigating = true
      push({ url: 'page/section', params: JSON.stringify({ id: this.id, n }) })
      setTimeout(() => {
        this.navigating = false
      }, 600)
    },

    backButtonWidget(y, W) {
      return hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 60,
        y,
        w: W - 120,
        h: 60,
        radius: 30,
        normal_color: COLOR.NEUTRAL,
        press_color: COLOR.NEUTRAL_PRESS,
        text: 'До списку',
        text_size: 24,
        color: COLOR.TEXT,
        click_func: () => back()
      })
    },

    backButton(y, W) {
      this.backButtonWidget(y, W)
      return y + 60
    },

    showLoadError(message) {
      setProps(this.loadingWidget, {
        x: PAD_X,
        y: this.loadingY,
        w: this.W - PAD_X * 2,
        h: 120,
        text: message + '\nВідкрий знову, коли телефон буде поруч.',
        color: COLOR.WARN
      })
      this.backButton(this.loadingY + 140, this.W)
    },

    load() {
      const id = this.id
      this.request({ method: 'get', params: { id } }, { timeout: 30000 })
        .then((res) => {
          if (!res || res.error || typeof res.text !== 'string') {
            if (!this.destroyed) this.showLoadError(errorMessage((res && res.error) || 'bad_data'))
            return
          }
          writeText(id, res.text)
          if (!this.destroyed) replace({ url: 'page/view', params: JSON.stringify({ id }) })
        })
        .catch((e) => {
          if (!this.destroyed) this.showLoadError(errorMessage(bleCode(e)))
        })
    },

    onResume() {
      refreshScreen()
      // Повернулися з розділу: оновити «Продовжити» й позначку поточного розділу.
      if (this.destroyed || !this.sections || this.sections.length < 2) return
      const last = getLastSection(this.id)
      if (last !== this.lastShown) {
        this.lastShown = last
        this.renderToc()
      }
    },

    onDestroy() {
      this.destroyed = true
      releaseScreen()
    }
  })
)
