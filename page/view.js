// Повний текст відповіді. Якщо його ще немає на годиннику — бере з телефона.
// Мітки — рядки з «#» на початку («#1 ТИПИ», «## Заголовок»), виділені кольором.
// Якщо в тексті є мітки, унизу екрана — прозора кнопка, видно лише сіру стрілку «▼»:
// тап — наступна мітка вгорі екрана (після останньої — кінець тексту), утримати —
// попередня; у кінці стрілка «▲» веде на початок.
// Бокові кнопки годинника гортають текст: верхня — на екран угору, нижня — униз.
// Текст лежить у прокручуваному VIEW_CONTAINER (так його можна гортати програмно),
// кнопка-стрілка — у другому, нерухомому, поверх нього.
// Унизу тексту — «Яскравість» (затемнення, page/dim): повернешся на те саме місце.

import * as hmUI from '@zos/ui'
import { back, push, replace } from '@zos/router'
import { getScrollTop, scrollTo } from '@zos/page'
import { getDeviceInfo } from '@zos/device'
import { onKey, offKey, KEY_HOME, KEY_UP, KEY_SELECT, KEY_SHORTCUT, KEY_DOWN, KEY_BACK, KEY_EVENT_CLICK, KEY_EVENT_LONG_PRESS } from '@zos/interaction'
import { BasePage } from '@zeppos/zml/base-page'
import { loadIndex, readText, writeText, markSeen } from '../utils/cache'
import { splitMarks } from '../utils/marks'
import { formatStamp } from '../utils/time'
import { COLOR, STATUS_BAR_H, MAX_SHOWN } from '../utils/constants'
import { applyDim, dimPercent } from '../utils/dim'
import { statusBar, parseParams, textHeight, splitChunks, setProps, markStarted, pickGlyph, globalData } from '../utils/ui'
import { holdScreen, refreshScreen, releaseScreen, wakeRelaunch } from '../utils/screen'
import { errorMessage, bleCode } from '../utils/messages'

const PAD_X = 22
const TITLE_SIZE = 30
const BODY_SIZE = 26
const CHUNK = 500
// Мітки
const MARK_SIZE = 26
const MARK_GAP = 10 // відступ над міткою в тексті й над нею вгорі екрана після стрибка
// Кнопка «до наступної мітки»: прозора (картинки jump.png / jump_p.png), лише стрілка.
const JUMP_W = 120
const JUMP_H = 56
const JUMP_BOTTOM = 12
const JUMP_SIZE = 30
const JUMP_SRC = 'jump.png'
const JUMP_PRESS_SRC = 'jump_p.png'
// Як часто перевіряти, куди прокручено текст (оновлює підпис кнопки після ручного прокручування).
const POLL_MS = 400
// Бокова кнопка гортає на екран мінус два рядки, щоб не губити, де читав.
const KEY_OVERLAP = 70
// Двокнопковий годинник: верхня — HOME, нижня — SHORTCUT; решта — для інших годинників.
const KEYS_UP = [KEY_HOME, KEY_UP, KEY_SELECT]
const KEYS_DOWN = [KEY_SHORTCUT, KEY_DOWN, KEY_BACK]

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

      applyDim()
      const p = parseParams(params)
      markStarted()
      this.id = String(p.id || '')
      this.destroyed = false
      this.idx = loadIndex()
      this.item = this.idx.items.find((i) => i.id === this.id) || null
      this.vc = null
      this.marks = []
      this.lastTop = 0 // куди стрибнули востаннє
      this.frameTop = null // позиція з кадрів прокручування після останнього стрибка
      this.frames = 0
      this.getterOk = false // vc.pos_y показує живу позицію
      this.prevGetter = null
      this.wroteValue = null
      this.longAt = 0
      this.pollTimer = null
      this.jumpBtn = null
      this.jumpShown = true
      this.jumpLabel = ''
      this.keys = false
      this.debugBox = null
      this.debugTimer = null
      this.leaving = false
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

      // Текст — у прокручуваному контейнері під рядком стану (гортається програмно).
      if (text !== null) {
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
      const stamp = this.add(hmUI.widget.TEXT, {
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
      y = this.dimButton(y, W) + 12
      y = this.backButton(y, W)
      if (!this.vc) {
        // Контейнер не створився — звичайна сторінка, гортаємо її саму.
        hmUI.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: y + 40, w: W, h: 2, radius: 0, color: COLOR.BG })
        this.pageMax = Math.max(0, y + 42 - H)
        this.watchKeys()
        this.restoreScroll()
        return
      }
      // Унизу місце під кнопку-стрілку, щоб «До списку» не ховалася за нею.
      y += (this.marks.length ? JUMP_H + JUMP_BOTTOM : 0) + 20
      this.add(hmUI.widget.FILL_RECT, { x: 0, y, w: W, h: 2, radius: 0, color: COLOR.BG })
      this.maxScroll = Math.max(0, y + 2 - this.viewH)
      if (this.marks.length) this.makeJump()
      this.watchKeys()
      this.watchDebug(stamp)
      this.startPoll()
      this.restoreScroll()
    },

    add(type, props) {
      return this.vc ? this.vc.createWidget(type, props) : hmUI.createWidget(type, props)
    },

    dimButton(y, W) {
      this.add(hmUI.widget.BUTTON, {
        x: 60,
        y,
        w: W - 120,
        h: 60,
        radius: 30,
        normal_color: COLOR.NEUTRAL,
        press_color: COLOR.NEUTRAL_PRESS,
        text: 'Яскравість · ' + dimPercent() + '%',
        text_size: 24,
        color: COLOR.TEXT,
        click_func: () => this.openDim()
      })
      return y + 60
    },

    // Затемнення; потім ця сторінка перемалюється з новими кольорами на тому самому місці.
    openDim() {
      if (this.leaving) return
      this.leaving = true
      setTimeout(() => {
        this.leaving = false
      }, 1500)
      let top = 0
      if (this.vc) top = this.currentTop()
      else {
        try {
          top = Math.abs(getScrollTop() || 0)
        } catch (e) {}
      }
      globalData().viewRestore = { id: this.id, top }
      push({ url: 'page/dim' })
    },

    restoreScroll() {
      const g = globalData()
      const r = g.viewRestore
      if (!r || r.id !== this.id) return
      g.viewRestore = null
      const top = Math.max(0, Math.round(Number(r.top) || 0))
      if (!top) return
      setTimeout(() => {
        if (this.destroyed) return
        if (this.vc) {
          this.setTop(this.clampTop(top))
          this.updateJump()
        } else {
          try {
            scrollTo({ y: -top })
          } catch (e) {}
        }
      }, 50)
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
      this.arrowDown = pickGlyph(['▼', '↓'], JUMP_SIZE) || 'Далі'
      this.arrowUp = pickGlyph(['▲', '↑'], JUMP_SIZE) || 'Вгору'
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
          normal_src: JUMP_SRC,
          press_src: JUMP_PRESS_SRC,
          text: ' ',
          text_size: JUMP_SIZE,
          color: COLOR.TEXT_DIM,
          click_func: () => {
            // Після довгого натискання годинник може, відпускаючи, надіслати ще й звичайне —
            // один такий клік протягом 1,2 с пропускаємо.
            const skip = this.longAt && Date.now() - this.longAt < 1200
            this.longAt = 0
            if (!skip) this.jumpNext()
          },
          longpress_func: () => {
            this.longAt = Date.now()
            this.jumpPrev()
          }
        })
      } catch (e) {
        this.jumpBtn = null
      }
      this.updateJump()
    },

    clampTop(v) {
      return Math.min(this.maxScroll, Math.max(0, v))
    },

    // Куди веде тап: найближча мітка нижче верху екрана; після останньої — кінець тексту;
    // у кінці — на початок.
    nextTarget() {
      const top = this.currentTop()
      for (let i = 0; i < this.marks.length; i++) {
        const t = this.clampTop(this.marks[i].y - MARK_GAP)
        if (t > top + 12) return { y: t, title: this.marks[i].title, down: true }
      }
      if (this.maxScroll - top > 12) return { y: this.maxScroll, title: 'Кінець', down: true, plain: true }
      if (top > 12) return { y: 0, title: 'На початок', down: false, plain: true }
      return null
    },

    // Куди веде довге натискання: найближча мітка вище верху екрана, інакше — початок.
    prevTarget() {
      const top = this.currentTop()
      for (let i = this.marks.length - 1; i >= 0; i--) {
        const t = this.clampTop(this.marks[i].y - MARK_GAP)
        if (t < top - 12) return t
      }
      return top > 12 ? 0 : null
    },

    jumpNext() {
      if (this.destroyed || !this.vc) return
      const next = this.nextTarget()
      if (!next) return
      this.setTop(next.y)
      this.updateJump()
    },

    jumpPrev() {
      if (this.destroyed || !this.vc) return
      const t = this.prevTarget()
      if (t === null) return
      this.setTop(t)
      this.updateJump()
    },

    // Стрілка: ▼ — униз (до мітки чи кінця), ▲ — на початок. Текст уміщається на екрані — кнопки немає.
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
      const label = next.down ? this.arrowDown : this.arrowUp
      if (label === this.jumpLabel) return
      this.jumpLabel = label
      setProps(this.jumpBtn, { x: 0, y: 0, w: JUMP_W, h: JUMP_H, normal_src: JUMP_SRC, press_src: JUMP_PRESS_SRC, text: label })
    },

    // ---------- позиція тексту ----------
    // Задаємо через setProperty(MORE, { pos_y }), pos_y < 0 — текст прокручено вниз.
    // Читаємо з vc.pos_y, якщо він живий (змінився сам, коли гортали пальцем, — збіг із
    // заданим нічого не доводить), інакше з кадрів прокручування, інакше — куди стрибали
    // востаннє. getProperty(MORE).pos_y не годиться: віддає останнє задане, а не поточне.

    getter() {
      try {
        const v = this.vc.pos_y
        return typeof v === 'number' && isFinite(v) ? v : null
      } catch (e) {
        return null
      }
    },

    currentTop() {
      let top = this.lastTop
      const g = this.getterOk ? this.getter() : null
      if (g !== null) top = Math.abs(g)
      else if (this.frameTop !== null) top = this.frameTop
      return this.clampTop(top)
    },

    setTop(top) {
      const v = -Math.round(top)
      try {
        this.vc.setProperty(hmUI.prop.MORE, { x: 0, y: STATUS_BAR_H, w: this.W, h: this.viewH, pos_y: v })
      } catch (e) {
        try {
          if (typeof this.vc.pos_y === 'number') this.vc.pos_y = v
        } catch (e2) {}
      }
      this.lastTop = Math.round(top)
      this.frameTop = null
      this.wroteValue = v
    },

    onScrollFrame(info) {
      const v = info && info.yoffset
      if (typeof v === 'number' && isFinite(v)) {
        this.frameTop = Math.abs(v)
        this.frames++
      }
      if (this.debugTimer) {
        clearTimeout(this.debugTimer)
        this.debugTimer = null
      }
    },

    // Раз на POLL_MS: чи живий vc.pos_y і підпис кнопки — на випадок, якщо годинник
    // не викликає scroll_complete_func.
    startPoll() {
      const tick = () => {
        this.pollTimer = null
        if (this.destroyed) return
        const g = this.getter()
        // Змінився, і не на те, що ми самі задали, — значить, показує живу позицію.
        const changed = g !== null && this.prevGetter !== null && Math.abs(g - this.prevGetter) > 2
        const ours = g !== null && this.wroteValue !== null && Math.abs(g - this.wroteValue) <= 2
        if (changed && !ours) this.getterOk = true
        this.prevGetter = g
        this.wroteValue = null
        this.updateJump()
        if (this.debugBox) this.showDebug()
        this.pollTimer = setTimeout(tick, POLL_MS)
      }
      this.prevGetter = this.getter()
      this.pollTimer = setTimeout(tick, POLL_MS)
    },

    // ---------- діагностика ----------
    // Утримати дату вгорі тексту ~1,5 с — рядок із тим, що віддає годинник про прокручування.

    watchDebug(widget) {
      if (!widget) return
      try {
        widget.addEventListener(hmUI.event.CLICK_DOWN, () => {
          if (this.debugTimer) clearTimeout(this.debugTimer)
          this.debugTimer = setTimeout(() => {
            this.debugTimer = null
            this.toggleDebug()
          }, 1500)
        })
        widget.addEventListener(hmUI.event.CLICK_UP, () => {
          if (this.debugTimer) {
            clearTimeout(this.debugTimer)
            this.debugTimer = null
          }
        })
      } catch (e) {}
    },

    toggleDebug() {
      if (this.debugBox) {
        const on = !this.debugOn
        this.debugOn = on
        try {
          this.debugBg.setProperty(hmUI.prop.VISIBLE, on)
          this.debugText.setProperty(hmUI.prop.VISIBLE, on)
        } catch (e) {}
        if (on) this.showDebug()
        return
      }
      try {
        this.debugBox = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, {
          x: 0,
          y: STATUS_BAR_H,
          w: this.W,
          h: 34,
          z_index: 2,
          scroll_enable: 0,
          modal: 0
        })
        this.debugBg = this.debugBox.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: 0, w: this.W, h: 34, radius: 0, color: COLOR.BG })
        this.debugText = this.debugBox.createWidget(hmUI.widget.TEXT, {
          x: 16,
          y: 0,
          w: this.W - 32,
          h: 34,
          text: ' ',
          text_size: 18,
          color: COLOR.WARN,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.CENTER_V,
          text_style: hmUI.text_style.NONE
        })
        this.debugOn = true
        this.showDebug()
      } catch (e) {
        this.debugBox = null
      }
    },

    showDebug() {
      if (!this.debugBox || !this.debugOn) return
      const n = (v) => (typeof v === 'number' && isFinite(v) ? String(Math.round(v)) : '-')
      let m = null
      try {
        const p = this.vc.getProperty(hmUI.prop.MORE, {})
        m = p ? p.pos_y : null
      } catch (e) {}
      const text =
        'g' + n(this.getter()) + (this.getterOk ? '+' : '') + ' f' + this.frames + ':' + n(this.frameTop) + ' m' + n(m) + ' t' + n(this.currentTop()) + '/' + n(this.maxScroll)
      setProps(this.debugText, { x: 16, y: 0, w: this.W - 32, h: 34, text })
    },

    // Бокові кнопки: натиснути верхню — на екран угору, нижню — униз. Довге натискання
    // лишається системним.
    watchKeys() {
      try {
        onKey({
          callback: (key, ev) => {
            const dir = KEYS_DOWN.indexOf(key) >= 0 ? 1 : KEYS_UP.indexOf(key) >= 0 ? -1 : 0
            if (!dir || ev === KEY_EVENT_LONG_PRESS) return false
            if (ev === KEY_EVENT_CLICK) this.scrollKey(dir)
            return true
          }
        })
        this.keys = true
      } catch (e) {
        this.keys = false
      }
    },

    scrollKey(dir) {
      if (this.destroyed) return
      if (this.vc) {
        const top = this.currentTop()
        const next = this.clampTop(top + dir * Math.max(120, this.viewH - KEY_OVERLAP))
        if (Math.abs(next - top) < 2) return
        this.setTop(next)
        this.updateJump()
        return
      }
      let top = 0
      try {
        top = Math.abs(getScrollTop() || 0)
      } catch (e) {}
      const next = Math.min(this.pageMax || 0, Math.max(0, top + dir * Math.max(120, this.H - STATUS_BAR_H - KEY_OVERLAP)))
      if (Math.abs(next - top) < 2) return
      try {
        scrollTo({ y: -next })
      } catch (e) {}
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
      if (this.pollTimer) clearTimeout(this.pollTimer)
      if (this.debugTimer) clearTimeout(this.debugTimer)
      if (this.keys) {
        try {
          offKey()
        } catch (e) {}
      }
      releaseScreen()
    }
  })
)
