// Multi-tap keyboard of the Reticulim watch app (0.6.0, 14 Dec 2026): twelve large keys as
// on a push-button phone. Pressing a letter key again within TAP_MS steps to its next
// character; another key or the pause commits it. The Bip 6 system keyboard has no
// Cyrillic (Latin only, EN/FR/DE/IT/PT/ES), hence our own. Pure logic, no @zos imports;
// the screen is drawn by app-page.js. Tests: test/keyboard.test.mjs.
export const TAP_MS = 1000

// Keys 0..8 are "1".."9", key 9 is "0" (space first). The digit ends every cycle.
export const LAYOUTS = {
  ru: ['.,!?-:1', 'абвг2', 'деёжз3', 'ийкл4', 'мноп5', 'рсту6', 'фхцч7', 'шщъы8', 'ьэюя9', ' 0'],
  en: ['.,!?-:1', 'abc2', 'def3', 'ghi4', 'jkl5', 'mno6', 'pqrs7', 'tuv8', 'wxyz9', ' 0'],
  num: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  hex: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e', 'f']
}
// The order of the mode key: РУС -> ENG -> 123 -> РУС.
export const TEXT_MODES = ['ru', 'en', 'num']
export const MODE_LABELS = { ru: 'РУС', en: 'ENG', num: '123', hex: 'HEX' }

// Case: lower, upper for the next letter only, caps lock.
export const CASES = ['lower', 'once', 'caps']

export function utf8Length(text) {
  let n = 0
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0)
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
  }
  return n
}

export function utf8Hex(text) {
  let out = ''
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0)
    const bytes = cp < 0x80 ? [cp]
      : cp < 0x800 ? [0xc0 | cp >> 6, 0x80 | cp & 0x3f]
      : cp < 0x10000 ? [0xe0 | cp >> 12, 0x80 | cp >> 6 & 0x3f, 0x80 | cp & 0x3f]
      : [0xf0 | cp >> 18, 0x80 | cp >> 12 & 0x3f, 0x80 | cp >> 6 & 0x3f, 0x80 | cp & 0x3f]
    for (const b of bytes) out += ('0' + b.toString(16)).slice(-2)
  }
  return out
}

// Label of a key on the screen: "2 абвг", "0 _" (space), "1 .,!?"; one character in num/hex.
export function keyLabel(mode, key, kase = 'lower') {
  const chars = (LAYOUTS[mode] || [])[key]
  if (chars === undefined) return ''
  if (chars.length === 1) return chars
  const digit = chars[chars.length - 1]
  let rest = chars.slice(0, -1)
  if (rest === ' ') rest = '_' // plain ASCII: the watch font surely has it
  else if (key === 0) rest = '.,!?'
  else if (kase !== 'lower') rest = rest.toUpperCase()
  return digit + ' ' + rest
}

export class Keyboard {
  // mode: 'ru' | 'en' | 'num' | 'hex'; maxBytes: limit of the UTF-8 text (hex: characters).
  constructor({ mode = 'ru', text = '', maxBytes = 32 } = {}) {
    this.mode = mode
    this.text = String(text)
    this.maxBytes = maxBytes
    this.kase = 'lower'
    this.pending = null // { key, index, at }: the last character can still change
  }

  get length() {
    return this.mode === 'hex' ? this.text.length : utf8Length(this.text)
  }

  fits(text) {
    return (this.mode === 'hex' ? text.length : utf8Length(text)) <= this.maxBytes
  }

  // The character of a key at a step of its cycle, in the current case.
  char(key, index) {
    const chars = LAYOUTS[this.mode][key]
    const ch = Array.from(chars)[index % Array.from(chars).length]
    return this.kase === 'lower' ? ch : ch.toUpperCase()
  }

  commit() {
    if (!this.pending) return false
    this.pending = null
    if (this.kase === 'once') this.kase = 'lower'
    return true
  }

  // Ends a cycle after the pause. Returns true if something changed (redraw).
  tick(now) {
    if (this.pending && now - this.pending.at >= TAP_MS) return this.commit()
    return false
  }

  press(key, now) {
    const layout = LAYOUTS[this.mode]
    if (!layout || key < 0 || key >= layout.length) return false
    const count = Array.from(layout[key]).length
    if (this.pending && this.pending.key === key && now - this.pending.at < TAP_MS && count > 1) {
      // next character of the same key, in place of the last one
      const chars = Array.from(this.text)
      for (let step = 1; step < count; step++) {
        const index = (this.pending.index + step) % count
        const next = chars.slice(0, -1).join('') + this.char(key, index)
        if (this.fits(next)) {
          this.text = next
          this.pending = { key, index, at: now }
          return true
        }
      }
      this.pending.at = now
      return false
    }
    this.commit()
    const next = this.text + this.char(key, 0)
    if (!this.fits(next)) return false
    this.text = next
    this.pending = count > 1 ? { key, index: 0, at: now } : null
    return true
  }

  backspace() {
    this.pending = null
    if (!this.text) return false
    this.text = Array.from(this.text).slice(0, -1).join('')
    return true
  }

  // Case key: lower -> once -> caps -> lower (letters only; no effect in num/hex).
  shift() {
    if (this.mode === 'num' || this.mode === 'hex') return false
    this.commit()
    this.kase = CASES[(CASES.indexOf(this.kase) + 1) % CASES.length]
    return true
  }

  // Mode key: РУС -> ENG -> 123 (hex stays hex).
  nextMode() {
    if (this.mode === 'hex') return false
    this.commit()
    this.mode = TEXT_MODES[(TEXT_MODES.indexOf(this.mode) + 1) % TEXT_MODES.length]
    return true
  }
}
