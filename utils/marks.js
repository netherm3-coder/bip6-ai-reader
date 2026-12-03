// Мітки в тексті відповіді: рядок, перший непробільний символ якого «#»
// («#1 ТИПИ», «## Заголовок»). Назва мітки — рядок без початкових «#» і пробілів.
// На годиннику мітки виділено кольором, а кнопка внизу екрана стрибає до наступної.

export function isMark(line) {
  return /^\s*#/.test(String(line))
}

export function markTitle(line) {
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

// Текст → блоки по черзі: { text } — звичайний текст, { mark } — назва мітки.
export function splitMarks(text) {
  const out = []
  let buf = []
  const flush = () => {
    const t = joinTrimmed(buf)
    if (t) out.push({ text: t })
    buf = []
  }
  String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((line) => {
      if (isMark(line)) {
        flush()
        out.push({ mark: markTitle(line) })
      } else buf.push(line)
    })
  flush()
  return out
}
