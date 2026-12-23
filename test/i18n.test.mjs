import test from 'node:test'
import assert from 'node:assert/strict'
import { KEYS, LANGUAGES, strings, translator, languageName } from '../lib/i18n.mjs'
import { SKINS, SKIN_ORDER, defaults, parseSettings, serializeSettings } from '../lib/settings.mjs'

const placeholders = text => (text.match(/\{\d\}/g) || []).sort().join()

test('every language translates every key with the same placeholders', () => {
  assert.deepEqual(LANGUAGES.map(l => l.code), ['ru', 'uk', 'en', 'de'])
  for (const { code } of LANGUAGES) {
    const table = strings(code)
    assert.deepEqual(Object.keys(table).sort(), [...KEYS].sort(), code)
    for (const key of KEYS) {
      assert.equal(typeof table[key], 'string', code + '.' + key)
      assert.ok(table[key].length > 0, code + '.' + key)
      assert.equal(placeholders(table[key]), placeholders(strings('ru')[key]), code + '.' + key)
    }
  }
})

test('translator formats arguments and falls back without breaking the UI', () => {
  assert.equal(translator('en')('paired', 'RNode 1'), 'Paired: RNode 1')
  assert.equal(translator('de')('nodeOnline', 'X'), 'X · gesichert')
  assert.equal(translator('xx')('back'), 'Назад') // unknown language → default (Russian)
  assert.equal(translator('ru')('noSuchKey'), 'noSuchKey')
  assert.equal(translator('ru')('evError'), 'Ошибка: ')
  assert.equal(languageName('uk'), 'Українська')
})

test('skins define every colour and have translated names', () => {
  assert.deepEqual(SKIN_ORDER, ['green', 'red', 'yellow'])
  for (const name of SKIN_ORDER) {
    for (const field of ['accent', 'text', 'dim', 'line', 'button', 'onAccent']) {
      assert.equal(typeof SKINS[name][field], 'number', name + '.' + field)
    }
    assert.ok(KEYS.includes(SKINS[name].label))
  }
})

test('settings survive a round trip and damaged fields fall back one by one', () => {
  const saved = { ...defaults(), language: 'de', skin: 'yellow', node: { mac: '01:02:03:04:05:06', name: 'RNode Reticulim' },
    scale: 'xlarge', autonomy: 'periodic', relaunch: true, vibrate: false, popup: false, checkMinutes: 15, alarmId: 7 }
  assert.deepEqual(parseSettings(serializeSettings(saved)), saved)
  assert.deepEqual(parseSettings(''), defaults())
  assert.deepEqual(parseSettings('{"language":"fr","skin":"blue","node":{"mac":"zz"}}'), defaults())
  assert.deepEqual(parseSettings('{"language":"uk","node":{"mac":"aa:bb:cc:dd:ee:ff"}}'),
    { ...defaults(), language: 'uk', node: { mac: 'aa:bb:cc:dd:ee:ff', name: '' } })
  // 0.8.0 fields: wrong values fall back one by one
  assert.deepEqual(parseSettings('{"scale":"huge","autonomy":"never","vibrate":"yes","checkMinutes":7,"alarmId":-1}'),
    defaults())
})
