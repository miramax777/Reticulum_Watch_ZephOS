import { DEFAULT_LANGUAGE, isLanguage } from './i18n.mjs'

// Colour skins of the app. "green" is the palette of the diagnostic app.
// accent: titles, primary buttons, active status; text: body; dim: secondary text;
// line: rules; button: background of secondary buttons; onAccent: text on primary buttons.
export const SKINS = {
  green: { label: 'skinGreen', accent: 0x69ff76, text: 0xc7ffce, dim: 0x8fc89b, line: 0x32633b, button: 0x15341c, onAccent: 0x071a09 },
  red: { label: 'skinRed', accent: 0xff5c5c, text: 0xffd2d2, dim: 0xc99393, line: 0x633232, button: 0x361616, onAccent: 0x1a0707 },
  yellow: { label: 'skinYellow', accent: 0xffd84a, text: 0xfff2c4, dim: 0xc9ba8f, line: 0x635a32, button: 0x362f16, onAccent: 0x1a1607 }
}
export const SKIN_ORDER = ['green', 'red', 'yellow']
export const SETTINGS_FILE = 'reticulim-settings.json'
// Contacts with an alias the user gave (0.6.0): kept on the watch only. Note: installing a
// new version with zeus preview clears this file (seen 14 Dec 2026), the node keeps its own
// contacts.
export const CONTACTS_MAX = 64
export const ALIAS_MAX = 32 // characters
export const HASH = /^[0-9a-f]{32}$/

// 0.8.0 (16 Dec 2026): interface size; battery mode ("autonomy"); what a new message does.
export const SCALES = { normal: 1, large: 1.25, xlarge: 1.5 }
export const SCALE_ORDER = ['normal', 'large', 'xlarge']
// online: the screen stays on while the app is open (0.4.0-0.7.0); economy: the system
// switches the screen off and closes the app 10 s later (relaunch: it opens again when the
// watch wakes); periodic (experimental): an alarm opens the app every checkMinutes, it
// takes the node's inbox with the screen off and notifies about new messages.
export const AUTONOMY = ['online', 'economy', 'periodic']
export const CHECK_MINUTES = [1, 5, 10, 15, 30]
// 0.8.1: a new message: our large card ("app") or the watch's notification ("system")
export const NOTIFY_STYLES = ['app', 'system']
// 0.8.4: the sound of a new message: none, the app's click, or the watch's notification
// sound (a system notification is posted with it). Replaces the boolean "sound" of 0.8.1.
export const SOUND_MODES = ['off', 'click', 'system']

// 0.9.0: where the watch takes its own position for distances and the arrow to a contact
export const POS_SOURCES = ['node', 'watch']
const RESUME_SCREENS = ['chat', 'where', 'radar']

export function defaults() {
  return { language: DEFAULT_LANGUAGE, skin: 'green', node: null, contacts: [], scale: 'normal',
    autonomy: 'online', relaunch: false, vibrate: true, popup: true, checkMinutes: 5, alarmId: 0,
    soundMode: 'off', notifyStyle: 'app', manualOffline: false, bleProfile: 0, resume: null,
    posSource: 'node', watchGps: true, bleWrite: 0, bleFast: null }
}

// 0.11.0: the largest RX write the lab's Bluetooth test saw reach the node whole (bytes).
// 0.12.0: 0 (and bleFast null) until the test ran: the app then takes as large a write as
// the link's MTU allows and Write Commands when the watch has them (on a Bip 6 the test
// found 244 and 'c1'); a failing write falls back by itself (link.mjs). The settings go
// with every reinstall, and a voice message at 20 bytes with answers took minutes.
export const BLE_WRITE_MIN = 20
export const BLE_WRITE_MAX = 244
// 0.11.4: how a binary transfer's writes go, as the lab's Bluetooth test found (link.mjs
// NodeLink.fast): '' Write Requests one at a time; 'c1'..'c8' confirmed Write Commands;
// 'b2'..'b20' bursts of Write Commands ended by a request. (0.11.2's bleDepth is dropped.)
export const BLE_FAST = ['', 'c1', 'c2', 'c4', 'c8', 'b2', 'b4', 'b8', 'b20']

// 0.12.0: how a link writes: the Bluetooth test's outcome if it ran, else as large as the
// MTU allows and Write Commands when the watch has them. mtu: from the node's BLE reply
// (null: not known yet). -> { fast: '' | 'c1' | ..., chunk: 20..244 }
export function bleChoice(settings, canCommand, mtu = null) {
  const fast = typeof settings.bleFast === 'string' ? settings.bleFast : canCommand ? 'c1' : ''
  const want = settings.bleWrite || BLE_WRITE_MAX
  const chunk = mtu ? Math.max(BLE_WRITE_MIN, Math.min(want, mtu - 3)) : BLE_WRITE_MIN
  return { fast, chunk }
}

export function aliasValid(alias) {
  return typeof alias === 'string' && alias.trim() === alias && alias.length >= 1 && alias.length <= ALIAS_MAX &&
    !/[\u0000-\u001f\u007f]/.test(alias)
}

// Adds or renames; the newest first. Returns false for a bad hash/alias or a full list.
export function setAlias(settings, hash, alias) {
  if (!HASH.test(hash) || !aliasValid(alias)) return false
  const rest = settings.contacts.filter(c => c.hash !== hash)
  if (rest.length >= CONTACTS_MAX) return false
  settings.contacts = [{ hash, alias }, ...rest]
  return true
}

export function removeAlias(settings, hash) {
  const before = settings.contacts.length
  settings.contacts = settings.contacts.filter(c => c.hash !== hash)
  return settings.contacts.length !== before
}

const MAC = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/

// Unknown or damaged content falls back to defaults field by field.
export function parseSettings(text) {
  const out = defaults()
  let raw = null
  try { raw = JSON.parse(text) } catch (_) { return out }
  if (!raw || typeof raw !== 'object') return out
  if (isLanguage(raw.language)) out.language = raw.language
  if (Object.prototype.hasOwnProperty.call(SKINS, raw.skin)) out.skin = raw.skin
  const node = raw.node
  if (node && typeof node === 'object' && typeof node.mac === 'string' && MAC.test(node.mac)) {
    out.node = { mac: node.mac, name: typeof node.name === 'string' ? node.name.slice(0, 32) : '' }
  }
  if (Object.prototype.hasOwnProperty.call(SCALES, raw.scale)) out.scale = raw.scale
  if (AUTONOMY.includes(raw.autonomy)) out.autonomy = raw.autonomy
  for (const key of ['relaunch', 'vibrate', 'popup', 'manualOffline', 'watchGps']) if (typeof raw[key] === 'boolean') out[key] = raw[key]
  if (SOUND_MODES.includes(raw.soundMode)) out.soundMode = raw.soundMode
  else if (raw.sound === true) out.soundMode = 'click'
  if (NOTIFY_STYLES.includes(raw.notifyStyle)) out.notifyStyle = raw.notifyStyle
  if (CHECK_MINUTES.includes(raw.checkMinutes)) out.checkMinutes = raw.checkMinutes
  if (Number.isInteger(raw.alarmId) && raw.alarmId > 0) out.alarmId = raw.alarmId
  if (Number.isInteger(raw.bleProfile) && raw.bleProfile > 0) out.bleProfile = raw.bleProfile
  if (POS_SOURCES.includes(raw.posSource)) out.posSource = raw.posSource
  if (Number.isInteger(raw.bleWrite) && raw.bleWrite >= BLE_WRITE_MIN && raw.bleWrite <= BLE_WRITE_MAX) out.bleWrite = raw.bleWrite
  if (BLE_FAST.includes(raw.bleFast)) out.bleFast = raw.bleFast // else null: not tested
  const r = raw.resume
  if (r && typeof r === 'object' && RESUME_SCREENS.includes(r.screen) && Number.isFinite(r.at) &&
      (r.hash === undefined || HASH.test(r.hash))) {
    out.resume = r.hash === undefined ? { screen: r.screen, at: r.at } : { screen: r.screen, hash: r.hash, at: r.at }
  }
  if (Array.isArray(raw.contacts)) {
    const seen = new Set()
    for (const c of raw.contacts) {
      if (out.contacts.length >= CONTACTS_MAX) break
      if (!c || typeof c !== 'object' || !HASH.test(c.hash) || !aliasValid(c.alias) || seen.has(c.hash)) continue
      seen.add(c.hash)
      out.contacts.push({ hash: c.hash, alias: c.alias })
    }
  }
  return out
}

export function serializeSettings(settings) {
  return JSON.stringify({ language: settings.language, skin: settings.skin, node: settings.node,
    contacts: settings.contacts || [], scale: settings.scale, autonomy: settings.autonomy,
    relaunch: !!settings.relaunch, vibrate: !!settings.vibrate, popup: !!settings.popup,
    checkMinutes: settings.checkMinutes, alarmId: settings.alarmId || 0, soundMode: settings.soundMode,
    notifyStyle: settings.notifyStyle, manualOffline: !!settings.manualOffline, bleProfile: settings.bleProfile || 0,
    resume: settings.resume || null, posSource: settings.posSource, watchGps: settings.watchGps !== false,
    bleWrite: settings.bleWrite || 0, bleFast: BLE_FAST.includes(settings.bleFast) ? settings.bleFast : null })
}
