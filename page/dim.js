// Яскравість: затемнення поверх мінімальної яскравості годинника.
// «−» — темніше, «+» — світліше; зразок тексту одразу показує, як буде.
// Повернешся назад — попередня сторінка перемалюється вже з новими кольорами.

import * as hmUI from '@zos/ui'
import { back } from '@zos/router'
import { getDeviceInfo } from '@zos/device'
import { COLOR, STATUS_BAR_H } from '../utils/constants'
import { DIM_LEVELS, applyDim, getDim, setDim } from '../utils/dim'
import { statusBar, removeWidget, textHeight, markStarted } from '../utils/ui'
import { holdScreen, refreshScreen, releaseScreen, wakeRelaunch } from '../utils/screen'

const PAD_X = 24
const BTN_H = 58
const SMALL_W = 92

Page({
  onInit() {
    applyDim()
    markStarted()
    this.widgets = []
    this.leaving = false
  },

  build() {
    const { width: W } = getDeviceInfo()
    this.W = W
    holdScreen()
    wakeRelaunch(false)
    this.render()
  },

  add(type, props) {
    const w = hmUI.createWidget(type, props)
    this.widgets.push(w)
    return w
  },

  text(text, y, h, size, color, style) {
    return this.add(hmUI.widget.TEXT, {
      x: PAD_X,
      y,
      w: this.W - PAD_X * 2,
      h,
      text,
      text_size: size,
      color,
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: style || hmUI.text_style.WRAP
    })
  },

  button(text, x, y, w, fn) {
    return this.add(hmUI.widget.BUTTON, {
      x,
      y,
      w,
      h: BTN_H,
      radius: BTN_H / 2,
      normal_color: COLOR.NEUTRAL,
      press_color: COLOR.NEUTRAL_PRESS,
      text,
      text_size: 30,
      color: COLOR.TEXT,
      click_func: fn
    })
  },

  // Уся сторінка заново: кольори щойно змінились.
  render() {
    this.widgets.forEach(removeWidget)
    this.widgets = []
    statusBar(true)
    const W = this.W
    const level = getDim()
    const textW = W - PAD_X * 2
    let y = STATUS_BAR_H + 4

    this.text('Яскравість', y, 40, 30, COLOR.TEXT, hmUI.text_style.NONE)
    y += 48

    // [−]  50%  [+]
    this.button('−', PAD_X, y, SMALL_W, () => this.change(1))
    this.button('+', W - PAD_X - SMALL_W, y, SMALL_W, () => this.change(-1))
    this.add(hmUI.widget.TEXT, {
      x: PAD_X + SMALL_W,
      y,
      w: W - (PAD_X + SMALL_W) * 2,
      h: BTN_H,
      text: DIM_LEVELS[level] + '%',
      text_size: 30,
      color: COLOR.TEXT,
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.NONE
    })
    y += BTN_H + 18

    // Зразок
    this.text('Мітка', y, 34, 26, COLOR.HEADING, hmUI.text_style.NONE)
    y += 36
    const sample = 'Так виглядатиме текст. Що темніше — то менше світла від екрана.'
    const sampleH = textHeight(sample, 26, textW) + 4
    this.text(sample, y, sampleH, 26, COLOR.TEXT_SOFT)
    y += sampleH + 10

    const note = level
      ? 'Темніше за мінімальну яскравість годинника. Рядок із часом угорі сховано: його яскравість програма змінити не може.'
      : 'Без затемнення. «−» — темніше за мінімальну яскравість годинника.'
    const noteH = textHeight(note, 20, textW) + 4
    this.text(note, y, noteH, 20, COLOR.TEXT_DIM)
    y += noteH + 16

    this.button('Готово', 60, y, W - 120, () => this.close())
    y += BTN_H
    this.add(hmUI.widget.FILL_RECT, { x: 0, y: y + 40, w: W, h: 2, radius: 0, color: COLOR.BG })
  },

  // d > 0 — темніше.
  change(d) {
    const cur = getDim()
    const next = Math.max(0, Math.min(DIM_LEVELS.length - 1, cur + d))
    if (next === cur) return
    setDim(next)
    this.render()
  },

  close() {
    if (this.leaving) return
    this.leaving = true
    back()
  },

  onResume() {
    refreshScreen()
  },

  onDestroy() {
    releaseScreen()
  }
})
