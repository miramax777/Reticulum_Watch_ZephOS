import test from 'node:test'
import assert from 'node:assert/strict'
import { Keyboard, TAP_MS, keyLabel, utf8Hex, utf8Length } from '../lib/keyboard.mjs'

test('multi-tap: cycle on the same key, commit on another key or after the pause', () => {
  const k = new Keyboard({ mode: 'ru' })
  let t = 0
  // "привет": п = key 4 (мноп) x4, р = key 5 (рсту) x1, и = key 3 (ийкл) x1, в = key 1 x3,
  // е = key 2 (деёжз) x2, т = key 5 x3
  const taps = [[4, 4], [5, 1], [3, 1], [1, 3], [2, 2], [5, 3]]
  for (const [key, n] of taps) {
    for (let i = 0; i < n; i++) { k.press(key, t); t += 200 }
    t += TAP_MS // pause between letters on the same key (р ... т both on key 5)
  }
  assert.equal(k.text, 'привет')
  // the cycle wraps through the digit
  const d = new Keyboard({ mode: 'en' })
  for (let i = 0; i < 5; i++) d.press(1, i * 100) // a b c 2 a
  assert.equal(d.text, 'a')
  d.press(1, 450)
  assert.equal(d.text, 'b')
  // the pause commits: the same key starts a new character
  assert.equal(d.tick(450 + TAP_MS - 1), false)
  assert.equal(d.tick(450 + TAP_MS), true)
  d.press(1, 2000)
  assert.equal(d.text, 'ba')
  // another key commits at once
  d.press(2, 2100)
  assert.equal(d.text, 'bad')
  // space and digit on key 9 ("0")
  d.press(9, 3500)
  d.press(9, 3600)
  assert.equal(d.text, 'bad0')
})

test('case, modes, backspace, byte limit', () => {
  const k = new Keyboard({ mode: 'ru', maxBytes: 6 })
  k.shift() // once
  k.press(1, 0) // А
  k.press(1, 100) // Б
  k.press(2, 200) // commits Б, case back to lower: д
  assert.equal(k.text, 'Бд')
  k.shift(); k.shift() // caps
  k.press(4, 2000) // М
  assert.equal(k.text, 'БдМ')
  assert.equal(utf8Length(k.text), 6)
  assert.equal(k.press(5, 4000), false) // 8 bytes would not fit
  k.nextMode() // ENG: one byte fits... but 7 > 6
  assert.equal(k.mode, 'en')
  assert.equal(k.press(1, 6000), false)
  assert.equal(k.backspace(), true)
  assert.equal(k.text, 'Бд')
  k.press(1, 8000) // caps still on: A
  assert.equal(k.text, 'БдA')
  k.nextMode()
  assert.equal(k.mode, 'num')
  k.press(0, 9000); k.press(0, 9100) // digits do not cycle
  assert.equal(k.text, 'БдA1')
  assert.equal(k.shift(), false)
  k.nextMode()
  assert.equal(k.mode, 'ru')
  // a cycle that would overflow skips to a character that fits (digit "1" after ".")
  const s = new Keyboard({ mode: 'ru', maxBytes: 2, text: 'я' })
  assert.equal(s.press(0, 0), false) // 3 bytes: no room even for "."
  const p = new Keyboard({ mode: 'en', maxBytes: 1 })
  p.press(0, 0)
  assert.equal(p.text, '.')
  p.press(0, 100)
  assert.equal(p.text, ',')
})

test('hex mode for addresses, labels, UTF-8 hex', () => {
  const h = new Keyboard({ mode: 'hex', maxBytes: 32 })
  for (let i = 0; i < 40; i++) h.press(i % 16, i * 10)
  assert.equal(h.text, '0123456789abcdef0123456789abcdef')
  assert.equal(h.length, 32)
  assert.equal(h.nextMode(), false)
  assert.equal(keyLabel('ru', 1), '2 абвг')
  assert.equal(keyLabel('ru', 1, 'caps'), '2 АБВГ')
  assert.equal(keyLabel('ru', 0), '1 .,!?')
  assert.equal(keyLabel('en', 9), '0 _')
  assert.equal(keyLabel('hex', 12), 'c')
  assert.equal(utf8Hex('Нода 1'), 'd09dd0bed0b4d0b02031')
  assert.equal(utf8Length('Нода 1'), 10)
})
