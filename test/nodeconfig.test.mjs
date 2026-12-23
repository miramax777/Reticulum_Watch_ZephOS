import test from 'node:test'
import assert from 'node:assert/strict'
import { utf8 } from '../lib/link.mjs'
import {
  band, changed, choices, khz, mhz, nameCommand, nameValid, parseConfig, parseName, radioChanged, rule,
  setCommand, steps, warnings, FREQUENCIES
} from '../lib/nodeconfig.mjs'

const LINE = 'CONFIG freq=868300000 bw=125000 sf=7 cr=5 txp=14 air=1.0 rule=1.0/14 warn=- led=30 silent=0 gps=1 battery=94%/4099mV'

test('CONFIG reply as the node sends it (13 Dec 2026 firmware)', () => {
  const c = parseConfig(LINE)
  assert.deepEqual(c, { freq: 868300000, bw: 125000, sf: 7, cr: 5, txp: 14, air: 10, led: 30, silent: false, gps: true,
    battery: { percent: 94, mv: 4099 }, unsaved: false })
  assert.equal(parseConfig(LINE + ' unsaved').unsaved, true)
  // older firmware without gps=, and the light keys missing altogether
  const old = parseConfig('CONFIG freq=869525000 bw=250000 sf=9 cr=8 txp=27 air=10.0 rule=10.0/27 warn=- led=0 silent=1 battery=3%/3300mV')
  assert.equal(old.gps, false)
  assert.equal(old.silent, true)
  assert.equal(old.air, 100)
  assert.equal(parseConfig('ERR INVALID txp=99'), null)
  assert.equal(parseConfig('CONFIG freq=x bw=125000'), null)
})

test('EU sub-bands and warnings mirror radio_settings.cpp', () => {
  const c = parseConfig(LINE)
  assert.equal(rule(band(c)), '1.0% / 14 dBm')
  assert.deepEqual(warnings(c), { band: false, airtime: false, power: false })
  assert.deepEqual(warnings({ ...c, txp: 20, air: 20 }), { band: false, airtime: true, power: true })
  assert.deepEqual(warnings({ ...c, freq: 868550000 }), { band: true, airtime: false, power: false }) // 868.6125 > 868.6
  assert.equal(rule(band({ ...c, freq: 869525000, bw: 250000 })), '10.0% / 27 dBm')
  assert.equal(band({ ...c, freq: 869525000, bw: 500000 }), null)
  assert.equal(mhz(869525000), '869.525')
  assert.deepEqual([7800, 10400, 31250, 41700, 62500, 125000, 500000].map(khz), ['7.8', '10.4', '31.25', '41.7', '62.5', '125', '500'])
})

test('choices, slider steps, SET with only the changed keys', () => {
  assert.deepEqual(choices(FREQUENCIES, 868300000), FREQUENCIES)
  assert.equal(choices(FREQUENCIES, 866000000)[0], 866000000)
  const t = steps('txp', 14)
  assert.equal(t.values[0], -9)
  assert.equal(t.values.at(-1), 22)
  assert.equal(t.values[t.index], 14)
  const a = steps('air', 15) // 1.5 % is not a step: added in order
  assert.deepEqual(a.values.slice(3, 6), [10, 15, 20])
  assert.equal(a.index, 4)
  assert.equal(steps('led', 30).values.length, 21)
  assert.equal(steps('sf', 7), null)
  const orig = parseConfig(LINE)
  assert.equal(setCommand(orig, { ...orig }), null)
  const draft = { ...orig, txp: 20, air: 100, led: 60, silent: true, gps: false }
  assert.deepEqual(changed(orig, draft), ['txp', 'air', 'led', 'silent', 'gps'])
  assert.equal(setCommand(orig, draft), 'SET txp=20 air=10.0 led=60 silent=1 gps=0')
  assert.equal(radioChanged(orig, draft), false)
  const radio = { ...orig, freq: 869525000, bw: 62500, sf: 9, cr: 8 }
  assert.equal(setCommand(orig, radio), 'SET freq=869525000 bw=62500 sf=9 cr=8')
  assert.equal(radioChanged(orig, radio), true)
})

test('node name: NAME reply, hex command, validity', () => {
  assert.equal(parseName('NAME d09dd0bed0b4d0b0 "Нода"', utf8), 'Нода')
  assert.equal(parseName('NAME 5265746963756c696d2054313134 "Reticulim T114" unsaved', utf8), 'Reticulim T114')
  assert.equal(parseName('ERR INVALID', utf8), null)
  assert.equal(nameCommand('Нода 1'), 'NAME hex:d09dd0bed0b4d0b02031')
  assert.equal(nameValid('Нода'), true)
  assert.equal(nameValid(''), false)
  assert.equal(nameValid(' Нода'), false)
  assert.equal(nameValid('я'.repeat(16)), true)
  assert.equal(nameValid('я'.repeat(17)), false) // 34 bytes
})

test('telemetry settings: TEL reply and commands', async () => {
  const { parseTel, telCommand } = await import('../lib/nodeconfig.mjs')
  const t = parseTel('TEL prec=1 alt=1 spd=0 crs=1 bat=1 temp=1 sig=0 status=1 node=0 text=d09220d0bfd0bed185d0bed0b4d0b5', utf8)
  assert.deepEqual(t, { prec: 1, unsaved: false, alt: true, spd: false, crs: true, bat: true, temp: true, sig: false,
    status: true, node: false, text: 'В походе' })
  assert.equal(parseTel('TEL prec=0 alt=1 spd=1 crs=1 bat=1 temp=0 sig=0 status=0 node=0 text= unsaved', utf8).unsaved, true)
  assert.equal(parseTel('TEL prec=3 alt=1', utf8), null)
  assert.equal(parseTel('ERR INVALID prec=3', utf8), null)
  assert.equal(telCommand('temp', true), 'TEL temp=1')
  assert.equal(telCommand('prec', 2), 'TEL prec=2')
  assert.equal(telCommand('text', 'Ок'), 'TEL text=d09ed0ba')
  assert.equal(telCommand('text', ''), 'TEL text=')
})
