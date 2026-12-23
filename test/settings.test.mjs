// 0.12.0: the Bluetooth settings: what the test found, else automatic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bleChoice, defaults, parseSettings, serializeSettings } from '../lib/settings.mjs'

test('Bluetooth: automatic until the lab test ran, then its outcome; kept over a restart', () => {
  const fresh = defaults()
  assert.deepEqual([fresh.bleWrite, fresh.bleFast], [0, null])
  // a fresh install on a Bip 6: Write Commands, writes as large as the MTU allows
  assert.deepEqual(bleChoice(fresh, true, 247), { fast: 'c1', chunk: 244 })
  assert.deepEqual(bleChoice(fresh, true), { fast: 'c1', chunk: 20 }) // MTU not known yet
  assert.deepEqual(bleChoice(fresh, false, 104), { fast: '', chunk: 101 })
  assert.deepEqual(bleChoice(fresh, true, 23), { fast: 'c1', chunk: 20 })
  // the test's outcome wins, also "Write Requests" ('') and 20 bytes
  assert.deepEqual(bleChoice({ bleWrite: 180, bleFast: '' }, true, 247), { fast: '', chunk: 180 })
  assert.deepEqual(bleChoice({ bleWrite: 20, bleFast: 'c1' }, true, 247), { fast: 'c1', chunk: 20 })
  // saved and read back; unknown values fall back to automatic
  const back = parseSettings(serializeSettings({ ...fresh, bleWrite: 244, bleFast: 'c1' }))
  assert.deepEqual([back.bleWrite, back.bleFast], [244, 'c1'])
  const auto = parseSettings(serializeSettings(fresh))
  assert.deepEqual([auto.bleWrite, auto.bleFast], [0, null])
  const odd = parseSettings(JSON.stringify({ bleWrite: 999, bleFast: 'x9', bleDepth: 4 }))
  assert.deepEqual([odd.bleWrite, odd.bleFast], [0, null])
  assert.equal(parseSettings(JSON.stringify({ bleFast: '' })).bleFast, '')
})
