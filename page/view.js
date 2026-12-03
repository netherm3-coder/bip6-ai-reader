// Повний текст відповіді. Якщо його ще немає на годиннику — бере з телефона.
// Мітки — рядки з «#» на початку («#1 ТИПИ», «## Заголовок»), виділені кольором.
// Якщо в тексті є мітки, унизу екрана висить кнопка «▼ <назва наступної мітки>»:
// тап — і ця мітка вгорі екрана. Нижня фізична кнопка робить те саме.
// Для цього текст лежить у прокручуваному VIEW_CONTAINER, а кнопка — у другому,
// нерухомому, поверх нього. Текст без міток показується як раніше.

import * as hmUI from '@zos/ui'
import { back, replace } from '@zos/router'
import { getDeviceInfo } from '@zos/device'
import { onKey, offKey, KEY_SHORTCUT, KEY_DOWN, KEY_EVENT_CLICK } from '@zos/interaction'
import { BasePage } from '@zeppos/zml/base-page'
import { loadIndex, readText, writeText, markSeen } from '../utils/cache'
import { splitMarks } from '../utils/marks'
import { formatStamp } from '../utils/time'
import { COLOR, STATUS_BAR_H, MAX_SHOWN } from '../utils/constants'
import { statusBar, parseParams, textHeight, splitChunks, setProps, markStarted, fitLine, downArrow } from '../utils/ui'
import { holdScreen, refreshScreen, releaseScreen, wakeRelaunch } from '../utils/screen'
import { errorMessage, bleCode } from '../utils/messages'

const PAD_X = 22
const TITLE_SIZE = 30
const BODY_SIZE = 26
const CHUNK = 500
// Мітки
const MARK_SIZE = 26
const MARK_GAP = 10 // відступ над міткою в тексті й над нею вгорі екрана після стрибка
// Кнопка «до наступної мітки»
const JUMP_W = 250
const JUMP_H = 56
const JUMP_BOTTOM = 12
const JUMP_SIZE = 22

// Перший рядок дублює назву відповіді (її взято з нього) — не повторюємо.
function dropTitle(blocks, title) {
  const first = blocks[0]
  if (!first || !title) return
  if (first.mark !== undefined) {
    if (first.mark === title) blocks.shift()
    return
  }
  const nl = first.text.indexOf('\n')
  const line = (nl < 0 ? first.text : first.text.slice(0, nl)).trim()
  if (line !== title) return
  const rest = nl < 0 ? '' : first.text.slice(nl + 1).replace(/^\s*\n/, '')
  if (rest.trim()) first.text = rest
  else blocks.shift()
}

Page(
  BasePage({
    state: {},

    onInit(params) {
      const p = parseParams(params)
      markStarted()
      this.id = String(p.id || '')
      this.destroyed = false
      this.idx = loadIndex()
      this.item = this.idx.items.find((i) => i.id === this.id) || null
      this.vc = null
      this.marks = []
      // pos_y < 0, коли текст прокручено вниз (як у scrollTo). Перевіряється на ходу.
      this.sign = -1
      this.lastTop = 0
      this.tracked = null
      this.jumpBtn = null
      this.jumpShown = true
      this.jumpLabel = ''
      this.keys = false
    },

    build() {
      const { width: W, height: H } = getDeviceInfo()
      this.W = W
      this.H = H
      statusBar(true)
      holdScreen()
      wakeRelaunch(false)
      const textW = W - PAD_X * 2

      if (!this.item) {
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: 30,
          y: STATUS_BAR_H + 46,
          w: W - 60,
          h: 80,
          text: 'Відповідь не знайдено',
          text_size: 26,
          color: COLOR.TEXT_DIM,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.CENTER_V,
          text_style: hmUI.text_style.WRAP
        })
        this.backButton(STATUS_BAR_H + 156, W)
        return
      }

      const item = this.item
      const title = item.title || 'Без назви'
      const text = readText(item.id)
      let blocks = []
      let cut = false
      if (text !== null) {
        let body = text
        if (body.length > MAX_SHOWN) {
          body = body.slice(0, MAX_SHOWN).replace(/\s+\S*$/, '')
          cut = true
        }
        blocks = splitMarks(body)
        dropTitle(blocks, title)
      }

      // Є мітки — текст у прокручуваному контейнері під рядком стану.
      if (blocks.some((b) => b.mark !== undefined)) {
        this.viewH = H - STATUS_BAR_H
        try {
          this.vc = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, {
            x: 0,
            y: STATUS_BAR_H,
            w: W,
            h: this.viewH,
            scroll_enable: 1,
            bounce: 0,
            scroll_frame_func: (info) => this.onScrollFrame(info),
            scroll_complete_func: () => this.updateJump()
          })
        } catch (e) {
          this.vc = null
        }
        if (!this.vc || typeof this.vc.createWidget !== 'function') this.vc = null
      }

      let y = (this.vc ? 0 : STATUS_BAR_H) + 6
      this.add(hmUI.widget.TEXT, {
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

      const titleH = textHeight(title, TITLE_SIZE, textW) + 6
      this.add(hmUI.widget.TEXT, {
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
      this.add(hmUI.widget.FILL_RECT, { x: PAD_X, y, w: textW, h: 2, radius: 1, color: COLOR.LINE })
      y += 14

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
      blocks.forEach((b, i) => {
        if (b.mark !== undefined) {
          if (i > 0) y += MARK_GAP
          const t = b.mark || '#'
          const h = textHeight(t, MARK_SIZE, textW) + 4
          this.marks.push({ y, title: t })
          this.add(hmUI.widget.TEXT, {
            x: PAD_X,
            y,
            w: textW,
            h,
            text: t,
            text_size: MARK_SIZE,
            color: COLOR.HEADING,
            align_h: hmUI.align.LEFT,
            align_v: hmUI.align.TOP,
            text_style: hmUI.text_style.WRAP
          })
          y += h + 2
          return
        }
        splitChunks(b.text, CHUNK).forEach((chunk) => {
          const t = chunk === '' ? ' ' : chunk
          const h = textHeight(t, BODY_SIZE, textW) + 4
          this.add(hmUI.widget.TEXT, {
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
      })
      if (cut) {
        y += 10
        const note = '… Показано ' + MAX_SHOWN + ' з ' + text.length + ' символів. Повністю — на телефоні.'
        const h = textHeight(note, 20, textW) + 4
        this.add(hmUI.widget.TEXT, {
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
      if (!this.vc) {
        hmUI.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: y + 40, w: W, h: 2, radius: 0, color: COLOR.BG })
        return
      }
      // Унизу місце під кнопку, щоб «До списку» не ховалася за нею.
      y += JUMP_H + JUMP_BOTTOM + 20
      this.add(hmUI.widget.FILL_RECT, { x: 0, y, w: W, h: 2, radius: 0, color: COLOR.BG })
      this.maxScroll = Math.max(0, y + 2 - this.viewH)
      this.makeJump()
      this.watchKeys()
    },

    add(type, props) {
      return this.vc ? this.vc.createWidget(type, props) : hmUI.createWidget(type, props)
    },

    backButton(y, W) {
      this.add(hmUI.widget.BUTTON, {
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
      return y + 60
    },

    // ---------- кнопка «до наступної мітки» ----------

    makeJump() {
      this.arrow = downArrow(JUMP_SIZE)
      try {
        const box = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, {
          x: Math.round((this.W - JUMP_W) / 2),
          y: this.H - JUMP_H - JUMP_BOTTOM,
          w: JUMP_W,
          h: JUMP_H,
          z_index: 1,
          scroll_enable: 0,
          modal: 0
        })
        this.jumpBtn = box.createWidget(hmUI.widget.BUTTON, {
          x: 0,
          y: 0,
          w: JUMP_W,
          h: JUMP_H,
          radius: JUMP_H / 2,
          normal_color: COLOR.ACCENT,
          press_color: COLOR.ACCENT_PRESS,
          text: ' ',
          text_size: JUMP_SIZE,
          color: COLOR.TEXT,
          click_func: () => this.jumpNext()
        })
      } catch (e) {
        this.jumpBtn = null
      }
      this.updateJump()
    },

    // Куди стрибати: найближча мітка нижче верху екрана, після останньої — кінець тексту.
    nextTarget() {
      const top = this.currentTop()
      for (let i = 0; i < this.marks.length; i++) {
        const t = Math.min(this.maxScroll, Math.max(0, this.marks[i].y - MARK_GAP))
        if (t > top + 12) return { y: t, title: this.marks[i].title }
      }
      if (this.maxScroll - top > 12) return { y: this.maxScroll, title: null }
      return null
    },

    jumpNext() {
      if (this.destroyed || !this.vc) return
      const next = this.nextTarget()
      if (!next) return
      this.setTop(next.y)
      this.updateJump()
    },

    // Підпис кнопки — назва мітки, куди вона перенесе. Далі стрибати нікуди — кнопки немає.
    updateJump() {
      if (!this.jumpBtn || this.destroyed) return
      const next = this.nextTarget()
      const show = !!next
      if (show !== this.jumpShown) {
        try {
          this.jumpBtn.setProperty(hmUI.prop.VISIBLE, show)
        } catch (e) {}
        this.jumpShown = show
      }
      if (!next) return
      const lead = this.arrow ? this.arrow + ' ' : ''
      const room = JUMP_W - 40 - (lead ? JUMP_SIZE : 0)
      const label = lead + (next.title !== null ? fitLine(next.title, JUMP_SIZE, room) : 'Кінець')
      if (label === this.jumpLabel) return
      this.jumpLabel = label
      setProps(this.jumpBtn, { x: 0, y: 0, w: JUMP_W, h: JUMP_H, text: label })
    },

    onScrollFrame(info) {
      if (info && typeof info.yoffset === 'number' && isFinite(info.yoffset)) this.tracked = Math.abs(info.yoffset)
    },

    // Наскільки текст прокручено (px від верху).
    currentTop() {
      const v = this.readPos()
      let top = this.lastTop
      if (v !== null) {
        if (Math.abs(v) > 60) this.sign = v < 0 ? -1 : 1
        top = Math.abs(v)
      } else if (this.tracked !== null) top = this.tracked
      return Math.min(this.maxScroll, Math.max(0, top))
    },

    readPos() {
      const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null)
      let v = null
      try {
        const p = this.vc.getProperty(hmUI.prop.MORE, {})
        v = num(p && p.pos_y)
      } catch (e) {}
      if (v === null) {
        try {
          v = num(this.vc.pos_y)
        } catch (e) {}
      }
      return v
    },

    writePos(v) {
      const vc = this.vc
      try {
        vc.setProperty(hmUI.prop.MORE, { x: 0, y: STATUS_BAR_H, w: this.W, h: this.viewH, pos_y: v })
      } catch (e) {}
      const r = this.readPos()
      if (r !== null && Math.abs(r - v) <= 1) return
      try {
        if (typeof vc.pos_y === 'number') vc.pos_y = v
      } catch (e) {}
    },

    setTop(top) {
      this.writePos(this.sign * top)
      if (top > 20) {
        const r = this.readPos()
        // Контейнер лишився вгорі — знак не той: пробуємо протилежний.
        if (r !== null && Math.abs(r) < top / 2) {
          this.sign = -this.sign
          this.writePos(this.sign * top)
        }
      }
      this.lastTop = top
      this.tracked = null
    },

    // Коротке натискання нижньої кнопки — до наступної мітки. Верхню й «назад» не чіпаємо.
    watchKeys() {
      try {
        onKey({
          callback: (key, ev) => {
            if (key !== KEY_SHORTCUT && key !== KEY_DOWN) return false
            if (ev === KEY_EVENT_CLICK) this.jumpNext()
            return true
          }
        })
        this.keys = true
      } catch (e) {
        this.keys = false
      }
    },

    // ---------- завантаження з телефона ----------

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
)
