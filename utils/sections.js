// Розділи тексту для змісту.
// Заголовок — рядок, перший непробільний символ якого «#» («#1 ТИПИ», «## Заголовок»).
// Назва розділу — рядок без початкових «#» і пробілів. Текст до першого заголовка —
// розділ «Початок» (якщо не порожній). Довгий текст без заголовків ділиться на
// «Сторінка 1…N» по межах абзаців. Розбір — на годиннику під час відкриття, тож
// зміст з'являється і для вже збережених текстів.

// Текст без «#», коротший за це, показується суцільно, як раніше.
export const AUTO_MIN = 3000
// Скільки символів на одній автоматичній сторінці (приблизно).
export const PAGE_CHARS = 1500

export function isHeading(line) {
  return /^\s*#/.test(String(line))
}

export function headingTitle(line) {
  return String(line)
    .replace(/^\s*#+\s*/, '')
    .trim()
}

function joinTrimmed(lines) {
  let a = 0
  let b = lines.length
  while (a < b && lines[a].trim() === '') a++
  while (b > a && lines[b - 1].trim() === '') b--
  return lines.slice(a, b).join('\n')
}

// Межа різу довгого абзацу: кінець речення, інакше пробіл, інакше — рівно max.
function cutAt(s, max) {
  const head = s.slice(0, max + 1)
  let best = -1
  const re = /[.!?…](?=\s)/g
  let m
  while ((m = re.exec(head)) && m.index < max) best = m.index + 1
  if (best >= max * 0.5) return best
  const sp = s.lastIndexOf(' ', max)
  if (sp >= max * 0.6) return sp
  return max
}

function autoPages(text) {
  const pages = []
  let cur = []
  let size = 0
  const flush = () => {
    const t = joinTrimmed(cur)
    if (t) pages.push(t)
    cur = []
    size = 0
  }
  text.split('\n').forEach((para) => {
    let rest = para
    while (rest.length > PAGE_CHARS) {
      if (size) flush()
      const cut = cutAt(rest, PAGE_CHARS)
      pages.push(rest.slice(0, cut).trim())
      rest = rest.slice(cut).trim()
    }
    if (size && size + 1 + rest.length > PAGE_CHARS) flush()
    if (!size && rest.trim() === '') return
    cur.push(rest)
    size += rest.length + 1
  })
  flush()
  return pages.map((body, i) => ({ title: 'Сторінка ' + (i + 1), body, auto: true }))
}

// → [{ title, body, auto? }]. Один елемент — показувати суцільним текстом.
export function parseSections(text) {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  const pre = []
  const found = []
  let cur = null
  lines.forEach((line) => {
    if (isHeading(line)) {
      cur = { title: headingTitle(line), lines: [] }
      found.push(cur)
    } else if (cur) cur.lines.push(line)
    else pre.push(line)
  })
  const start = joinTrimmed(pre)
  if (found.length) {
    const out = []
    if (start) out.push({ title: 'Початок', body: start })
    found.forEach((s, i) => out.push({ title: s.title || 'Розділ ' + (i + 1), body: joinTrimmed(s.lines) }))
    return out
  }
  if (start.length > AUTO_MIN) return autoPages(start)
  return [{ title: '', body: start }]
}

// Перші слова розділу — підказка в змісті для «Сторінка N».
export function preview(body, max) {
  const t = String(body || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (t.length <= max) return t
  const cut = t.lastIndexOf(' ', max)
  return t.slice(0, cut > max * 0.5 ? cut : max) + '…'
}

export function plural(n, forms) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b === 1) return forms[0]
  if (b >= 2 && b <= 4) return forms[1]
  return forms[2]
}
