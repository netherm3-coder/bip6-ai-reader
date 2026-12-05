// Затемнення поверх мінімальної яскравості годинника: усі кольори програми множаться
// на рівень (на AMOLED темніший колір — менше світла). Темні кольори кнопок і карток
// не гасимо до нуля, щоб їх було видно. Рівень зберігається в ui.json; кожна сторінка
// викликає applyDim() в onInit, ще до того, як щось малює.
// Системний рядок із назвою й часом програма притемнити не може, тому при затемненні
// він ховається (див. statusBar в utils/ui.js).

import { readFileSync, writeFileSync } from '@zos/fs'
import { COLOR, BASE_COLOR } from './constants'

export const DIM_LEVELS = [100, 70, 50, 35, 25, 15]
const FILE = 'ui.json'
// Нижче цього канал темного кольору не опускається (якщо він був не темніший).
const FLOOR = 0x14

function readLevel() {
  try {
    const text = readFileSync({ path: FILE, options: { encoding: 'utf8' } })
    const i = Math.floor(Number((text && JSON.parse(text).dim) || 0))
    return i >= 0 && i < DIM_LEVELS.length ? i : 0
  } catch (e) {
    return 0
  }
}

function scale(c, k) {
  if (k >= 1) return c
  const ch = (shift) => {
    const v = (c >> shift) & 255
    return Math.max(Math.round(v * k), Math.min(v, FLOOR))
  }
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

// Номер рівня: 0 — без затемнення, далі темніше.
export function getDim() {
  return readLevel()
}

export function dimPercent(i) {
  return DIM_LEVELS[i === undefined ? readLevel() : i]
}

export function isDimmed() {
  return readLevel() > 0
}

export function applyDim(i) {
  const k = DIM_LEVELS[i === undefined ? readLevel() : i] / 100
  Object.keys(BASE_COLOR).forEach((key) => {
    COLOR[key] = scale(BASE_COLOR[key], k)
  })
}

export function setDim(i) {
  const n = Math.max(0, Math.min(DIM_LEVELS.length - 1, Math.floor(Number(i) || 0)))
  try {
    writeFileSync({ path: FILE, data: JSON.stringify({ dim: n }), options: { encoding: 'utf8' } })
  } catch (e) {}
  applyDim(n)
  return n
}
