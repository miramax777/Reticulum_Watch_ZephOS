import { utf8Hex, utf8Length } from './keyboard.mjs'

// Settings of the remote node (T114) as the watch edits them (0.6.0, 14 Dec 2026): the
// CONFIG reply parsed, the choices offered, the EU sub-band rules (the same table as
// firmware/t114/radio_settings.cpp), and the SET / NAME commands for what changed.
// Pure logic; tests: test/nodeconfig.test.mjs.

export const BANDWIDTHS = [7800, 10400, 15600, 20800, 31250, 41700, 62500, 125000, 250000, 500000]
// Usual EU868 channels; the node's own frequency is added to the list if it is another.
export const FREQUENCIES = [868100000, 868300000, 868500000, 869525000,
  867100000, 867300000, 867500000, 867700000, 867900000]
export const SFS = [5, 6, 7, 8, 9, 10, 11, 12]
export const CRS = [5, 6, 7, 8]
export const TXP = { min: -9, max: 22, step: 1 }
export const LED = { min: 0, max: 100, step: 5 }
// Airtime limit steps in 0.1 % (the slider moves over these).
export const AIR_STEPS = [1, 2, 5, 10, 20, 30, 50, 100, 200, 500, 1000]
export const NAME_MAX = 32 // bytes of UTF-8, as NodeNameMax on the node

// ERC/REC 70-03 annex 1: [low, high] Hz, duty 0.1 %, max ERP dBm.
export const BANDS = [
  { low: 863000000, high: 865000000, duty: 1, dbm: 14 },
  { low: 865000000, high: 868000000, duty: 10, dbm: 14 },
  { low: 868000000, high: 868600000, duty: 10, dbm: 14 },
  { low: 868700000, high: 869200000, duty: 1, dbm: 14 },
  { low: 869400000, high: 869650000, duty: 100, dbm: 27 },
  { low: 869700000, high: 870000000, duty: 10, dbm: 14 }
]

// "CONFIG freq=868300000 bw=125000 sf=7 cr=5 txp=14 air=1.0 rule=1.0/14 warn=- led=30
// silent=0 gps=1 battery=94%/4099mV [unsaved]" -> object, null if it is not one.
export function parseConfig(line) {
  if (typeof line !== 'string' || !line.startsWith('CONFIG ')) return null
  const v = {}
  for (const token of line.slice(7).split(' ')) {
    const eq = token.indexOf('=')
    if (eq > 0) v[token.slice(0, eq)] = token.slice(eq + 1)
  }
  const int = s => /^-?\d+$/.test(s || '') ? Number(s) : NaN
  const air = /^(\d+)\.(\d)$/.exec(v.air || '')
  const cfg = {
    freq: int(v.freq), bw: int(v.bw), sf: int(v.sf), cr: int(v.cr), txp: int(v.txp),
    air: air ? Number(air[1]) * 10 + Number(air[2]) : NaN,
    led: v.led === undefined ? 30 : int(v.led),
    silent: v.silent === '1', gps: v.gps === '1', // no gps= (before 13 Dec 2026): no GPS
    battery: null, unsaved: / unsaved$/.test(line)
  }
  const bat = /^(\d+)%\/(\d+)mV$/.exec(v.battery || '')
  if (bat) cfg.battery = { percent: Number(bat[1]), mv: Number(bat[2]) }
  for (const key of ['freq', 'bw', 'sf', 'cr', 'txp', 'air', 'led']) if (Number.isNaN(cfg[key])) return null
  return cfg
}

export function band(cfg) {
  const half = Math.floor(cfg.bw / 2)
  return BANDS.find(b => cfg.freq - half >= b.low && cfg.freq + half <= b.high) || null
}

// What exceeds the sub-band rule: { band, airtime, power } (warnings, as on the node).
export function warnings(cfg) {
  const b = band(cfg)
  if (!b) return { band: true, airtime: false, power: false }
  return { band: false, airtime: cfg.air > b.duty, power: cfg.txp > b.dbm }
}

export const mhz = hz => (hz / 1e6).toFixed(3)
export function khz(hz) {
  const k = hz / 1000
  return Number.isInteger(k) ? String(k) : k.toFixed(k < 10 ? 1 : k < 100 ? 2 : 1).replace(/0+$/, '').replace(/\.$/, '')
}
export const percent = tenths => (tenths / 10).toFixed(1)
export const rule = b => b ? percent(b.duty) + '% / ' + b.dbm + ' dBm' : '—'

// Choices for a picker, with the current value added if it is not among them.
export function choices(list, current) {
  return list.includes(current) ? list.slice() : [current, ...list]
}

// Slider steps for a field: the values, and the index of the current one.
export function steps(field, current) {
  let values
  if (field === 'txp') values = range(TXP)
  else if (field === 'led') values = range(LED)
  else if (field === 'air') values = AIR_STEPS.slice()
  else return null
  if (!values.includes(current)) values = [...values, current].sort((a, b) => a - b)
  return { values, index: values.indexOf(current) }
}

function range({ min, max, step }) {
  const out = []
  for (let x = min; x <= max; x += step) out.push(x)
  return out
}

const RADIO = ['freq', 'bw', 'sf', 'cr', 'txp', 'air']
const LIGHT = ['led', 'silent', 'gps']

export function changed(orig, draft) {
  return [...RADIO, ...LIGHT].filter(k => orig[k] !== draft[k])
}

export function radioChanged(orig, draft) {
  return ['freq', 'bw', 'sf', 'cr'].some(k => orig[k] !== draft[k])
}

// "SET txp=20 led=60 silent=1" for the changed fields, null if nothing changed.
export function setCommand(orig, draft) {
  const keys = changed(orig, draft)
  if (!keys.length) return null
  const value = {
    freq: d => String(d.freq), bw: d => String(d.bw), sf: d => String(d.sf), cr: d => String(d.cr),
    txp: d => String(d.txp), air: d => percent(d.air), led: d => String(d.led),
    silent: d => d.silent ? '1' : '0', gps: d => d.gps ? '1' : '0'
  }
  return 'SET ' + keys.map(k => k + '=' + value[k](draft)).join(' ')
}

// The node's display name: NAME <hex> "<text>" -> text (the hex is the exact UTF-8).
export function parseName(line, decode) {
  const m = /^NAME ([0-9a-f]*) "/.exec(typeof line === 'string' ? line : '')
  if (!m || m[1].length % 2) return null
  const bytes = []
  for (let i = 0; i < m[1].length; i += 2) bytes.push(parseInt(m[1].slice(i, i + 2), 16))
  return decode(bytes)
}

// As nodeNameValid on the node: 1..32 bytes, no control characters, no edge spaces.
export function nameValid(text) {
  const n = utf8Length(text)
  return n >= 1 && n <= NAME_MAX && !/[\u0000-\u001f\u007f]/.test(text) && text.trim() === text
}

export function nameCommand(text) {
  return 'NAME hex:' + utf8Hex(text)
}

// Telemetry settings of the node (0.7.0, firmware TEL; telemetry_settings.h):
// "TEL prec=0 alt=1 spd=1 crs=1 bat=1 temp=0 sig=0 status=0 node=0 text=<hex> [unsaved]"
export const TEL_FLAGS = ['alt', 'spd', 'crs', 'bat', 'temp', 'sig', 'status', 'node']
export const STATUS_MAX = 32 // bytes of UTF-8

export function parseTel(line, decode) {
  if (typeof line !== 'string' || !line.startsWith('TEL ')) return null
  const v = {}
  for (const token of line.slice(4).split(' ')) {
    const eq = token.indexOf('=')
    if (eq > 0) v[token.slice(0, eq)] = token.slice(eq + 1)
  }
  if (!/^[012]$/.test(v.prec || '')) return null
  const tel = { prec: Number(v.prec), unsaved: / unsaved$/.test(line) }
  for (const f of TEL_FLAGS) {
    if (!/^[01]$/.test(v[f] || '')) return null
    tel[f] = v[f] === '1'
  }
  const hex = v.text || ''
  if (hex.length % 2 || /[^0-9a-f]/.test(hex)) return null
  const bytes = []
  for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16))
  tel.text = decode(bytes)
  return tel
}

export function telCommand(key, value) {
  if (key === 'text') return 'TEL text=' + utf8Hex(value)
  if (key === 'prec') return 'TEL prec=' + value
  return 'TEL ' + key + '=' + (value ? 1 : 0)
}

// ---- 0.8.1 (16 Dec 2026): the beacon's airtime, as the node computes it ------------------
// (firmware/t114/beacon.cpp, rnode_frame.cpp, radio_settings.cpp), so the Apply screen can
// tell before a SET whether the beacon's recipients still fit the new radio settings.
// cfg: { bw (Hz), sf, cr (5..8), air (0.1 %) } as parseConfig gives it.
export const BEACON_MAX = 8

export function bitrate(cfg) {
  if (cfg.sf < 5 || cfg.sf > 12 || cfg.cr < 5 || cfg.cr > 8) return 0
  return Math.floor(cfg.sf * 4 * cfg.bw / (cfg.cr * 2 ** cfg.sf))
}

export function preamble(cfg) {
  if (!cfg.bw || cfg.sf < 5 || cfg.sf > 12) return 18
  const targetMs = bitrate(cfg) > 30000 ? 6 : 24
  const scale = 1000 * 2 ** cfg.sf
  return Math.max(18, Math.ceil(targetMs * cfg.bw / scale))
}

// One LoRa frame, microseconds (SX126x, explicit header, CRC on).
export function frameUs(length, cfg) {
  const { sf, bw, cr } = cfg
  if (!bw || sf < 5 || sf > 12 || cr < 5 || cr > 8 || length > 255) return 0
  const symbolNs = Math.floor(1e9 * 2 ** sf / bw)
  const ldro = symbolNs > 16000000
  const short = sf === 5 || sf === 6
  const c1x4 = short ? 25 : 17, c2 = short ? 0 : 8
  const divisor = 4 * (ldro ? sf - 2 : sf)
  const bits = Math.max(0, 8 * length + 16 - 4 * sf + c2 + 20)
  const coded = Math.ceil(bits / divisor)
  const symbolsX4 = (preamble(cfg) + 8) * 4 + c1x4 + coded * cr * 4
  return Math.floor(symbolNs * symbolsX4 / 4 / 1000)
}

export function beaconPacketSize(tel) {
  const data = 16 + 64 + 1 + 9 + 2 + 2 + 1 + 1 + (tel < 256 ? 2 : 3) + tel
  return 19 + 32 + 16 + (Math.floor(data / 16) + 1) * 16 + 32
}

export function beaconMessageMs(cfg, tel) {
  const packet = beaconPacketSize(tel)
  const us = packet <= 254 ? frameUs(packet + 1, cfg) : frameUs(255, cfg) + frameUs(packet - 254 + 1, cfg)
  return Math.ceil(us / 1000)
}

// Recipients the beacon may have: half of the airtime limit.
export function beaconCapacity(cfg, interval, tel) {
  const ms = beaconMessageMs(cfg, tel)
  if (!ms || !interval) return 0
  return Math.min(BEACON_MAX, Math.floor(cfg.air * 3600 / 2 / (ms * 3600 / interval)))
}
