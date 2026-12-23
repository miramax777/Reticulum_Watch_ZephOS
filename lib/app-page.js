import * as app from '@zos/app'
import { readFileSync, writeFileSync } from '@zos/fs'
import * as ui from '@zos/ui'
import * as display from '@zos/display'
import * as interaction from '@zos/interaction'
import { LANGUAGES, languageName, translator } from './i18n.mjs'
import { ALIAS_MAX, AUTONOMY, CHECK_MINUTES, HASH, SCALES, SCALE_ORDER, SETTINGS_FILE, SKINS, SKIN_ORDER, SOUND_MODES, aliasValid, bleChoice,
  defaults, parseSettings, removeAlias, serializeSettings, setAlias } from './settings.mjs'
import { NodeLink, deviceLabel, utf8 } from './link.mjs'
import { Keyboard, LAYOUTS, MODE_LABELS, TAP_MS, keyLabel, utf8Length } from './keyboard.mjs'
import * as nc from './nodeconfig.mjs'
import { mergeContacts, parseContact, parseContacts } from './contacts.mjs'
import { ChatStore } from './chats.mjs'
import { PositionStore } from './positions.mjs'
import { bearing, distance, formatDistance, niceRadius, normalize, point, signedAngle } from './geo.mjs'
import { VOICE_MAX_S, probeFast, probeWrites, recordingLength, sendFile, sendFileStream } from './voice.mjs'
import { BEACON_INTERVALS, NodeSync, PUT_MAX } from './sync.mjs'
import { VoiceOutbox } from './voicemsg.mjs'
import { VOICE_HOLD_MS, chatVoice, readData, removeData } from './chat-voice.js'

// Reticulim user app: one page with internal screens, so the BLE link survives moving
// between the main screen and the menus. The Bip 6 draws the app title and clock over
// the top of the page, so content starts at y = 80.
const X = 24, W = 342
const FOOT = 367
const CONSOLE_TOP = 188, CONSOLE_LINE = 28, CONSOLE_LINES = 6
const LOG_LIMIT = 60
const PER_PAGE = 3
const MAX_BRIGHT_TIME = 2147483000
const PARENT = { settings: 'main', exitAsk: 'main', language: 'settings', skins: 'settings', pairing: 'settings',
  node: 'settings', contacts: 'settings', pick: 'node', apply: 'node', contact: 'chat',
  journal: 'settings', telemetry: 'settings', gpsSend: 'gps', scale: 'settings', autonomy: 'settings',
  beacon: 'settings', beaconPick: 'beacon', posSource: 'settings', clearAsk: 'main', voiceLab: 'settings',
  voiceReview: 'chat' }
// 0.6.0: screens drawn as rows that may run past the bottom of the screen; the page itself
// scrolls (Zepp OS scrolls a page whose widgets reach below the screen).
const ROWS_TOP = 158
const ROW = { button: 55, slider: 112, info: 30, title: 36, contact: 64, gap: 14, feed: 64 }
const SCROLLING = ['main', 'settings', 'node', 'pick', 'apply', 'contacts', 'contact', 'chat', 'gps', 'gpsSend',
  'gpsWarn', 'journal', 'telemetry', 'language', 'skins', 'scale', 'autonomy', 'beacon', 'beaconPick', 'exitAsk',
  'where', 'radar', 'posSource', 'clearAsk', 'voiceLab', 'voiceReview']
// 0.8.0 (16 Dec 2026): the rows scroll inside a VIEW_CONTAINER below the header, the page
// itself no longer scrolls. The header (title, GPS icon) stays in place, and a swipe back
// can no longer leave the next screen scrolled away (seen 15 Dec on the main screen).
const VIEW_TOP = 150
// 0.8.1: the chat keeps a strip at the bottom ("Reply"); pulled up it opens a panel
const STRIP_H = 46
// 0.7.0: fixed colours, the same in every skin
const ORANGE = 0xff9a2e, GREY = 0x8a8a8a, BLUE = 0x3d8bff, GREEN = 0x2ecc40
const TITLE_RED = 0xff3b30, TITLE_YELLOW = 0xffd60a, TITLE_GREEN = 0x34c759
const HEADER_SIZE = 20       // the state in the title (0.8.8)
const DOT_MS = 400           // a step of its dots
const READING_MS = 900       // "Reading data" shows at least this long
const READING_WAIT_MS = 5000 // ... and no longer than this after the last request without its reply
const CHAT_PAGE = 20   // messages drawn at once in a chat ("Earlier" shows more; 30 until 0.8.1)
const BUBBLE_LINES = 12
const BUBBLE_W = 280
const CORNER = 76            // the long message's corner image, px (52 until 0.8.3)
const CORNER_PAD = 26        // more room below a long message's text for it
const GPS_POLL_MS = 5000
const WARN = 0xff6b5c
const REPLY_MS = 10000
const POPUP_MS = 10000
const READ_HOLD_MS = 15000   // 0.8.10: the screen stays on this long after a message came
const RESUME_MS = 12 * 3600 * 1000 // 0.9.0: a paused screen older than this is not restored
// 0.9.0: "Where" and the radar
const OWN_FRESH_MS = 120000  // an own position older than this is not used
const OWN_POLL_MS = 5000     // the node's GPS asked this often while they are open
const HEADING_STEP = 4       // a compass turn smaller than this (degrees) draws nothing new
const STALE_S = 15 * 60      // a contact's position older than this: grey arrow
const ARROW = 120            // arrow image (assets/bip6/arrow-*.png)
const ASK_SHOW_MS = 600000   // how long the state of a position request shows
const PAUSED_CHECK_GRACE_MS = 30000 // a paused page checks by itself this long after its alarm was due
const HOLD_MS = 600          // 0.9.1: a press held this long (finger still) is a long press
// 0.10.0: voice step 0, the lab
const VOICE_FILE = 'voice-test.opus'  // the Recorder's file (data://), for @zos/fs without the prefix
const LAB_COPY = 'voice-copy.mp3'
// 0.10.1: recording needs this permission; Zepp documents it nowhere (found by others from
// the runtime error "Permission Denied device:os.mic"), the first test gave "no recorder"
const MIC_PERMISSION = 'device:os.mic'
const LAB_SOUNDS = [['MP3 8 kHz', 'voice-mp3-8k.mp3'], ['MP3 16 kHz', 'voice-mp3-16k.mp3'],
  ['MP3 24 kHz', 'voice-mp3-24k.mp3'], ['MP3 32 kHz', 'voice-mp3-32k.mp3'], ['Ogg Opus 16 kHz', 'voice-ogg-16k.opus'],
  ['Codec2 1200', 'voice-c2-1200.mp3'], ['Codec2 700C', 'voice-c2-700c.mp3'], ['Codec2 2400', 'voice-c2-2400.mp3']]
const SLIDE_MS = 16          // a step of the chat panel's slide
const RETRY_MS = [2000, 5000, 10000, 30000, 60000]
const DRAG_PX = 18           // a finger that moved more than this did not tap
const SWIPE_PX = 36          // ... and more than this downwards on the panel closes it
const PANEL_SETTLE_MS = 350  // no taps this long after the panel came to rest open
const SCREEN_OFF_RECENT_MS = 30000 // the page went this soon after the screen went off: the system closed it
const LEAVE_MS = 300         // the BLE disconnect gets this long before the app goes
const SCROLL_QUIET_MS = 450  // no taps this long after the rows scrolled
const CLICK_FILE = 'click.mp3'
const NOTIFY_PERMISSION = 'device:os.notification'
const CHECK_MS = 9000 // periodic check: give up before the system closes the app (10 s)

function short(value, length) {
  const str = String(value)
  return str.length <= length ? str : str.slice(0, length - 1) + '…'
}

// Split at word boundaries when possible, including long unbroken UUIDs and hex.
export function wrap(value, width = 30) {
  let str = String(value)
  const parts = []
  while (str.length > width) {
    const space = str.lastIndexOf(' ', width)
    const cut = space > width / 2 ? space : width
    parts.push(str.slice(0, cut))
    str = str.slice(cut).trimStart()
  }
  parts.push(str)
  return parts
}

// "14.12 15:21" for a Unix time (contact last heard).
function dateText(unix) {
  const d = new Date(unix * 1000)
  const two = n => ('0' + n).slice(-2)
  return two(d.getDate()) + '.' + two(d.getMonth() + 1) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes())
}

// Keyboard to start with: Russian for empty or Cyrillic text, else English.
function textMode(text) {
  return !text || /[а-яёіїєґ]/i.test(text) ? 'ru' : 'en'
}

function clock(date) {
  const two = n => ('0' + n).slice(-2)
  return two(date.getHours()) + ':' + two(date.getMinutes()) + ':' + two(date.getSeconds())
}

// KB/s with two decimals (the lab's transfers)
function rate(bytes, ms) {
  return (bytes / 1024 / (Math.max(1, ms) / 1000)).toFixed(2)
}

export const appPage = {
  build() {
    this.screen = 'main'
    this.slots = {}
    this.timer = null
    this.tapTimer = null
    this.offset = 0
    this.log = []
    this.closed = false
    let saved = ''
    try { saved = readFileSync({ path: SETTINGS_FILE, options: { encoding: 'utf8' } }) || '' } catch (_) {}
    this.settings = saved ? parseSettings(saved) : defaults()
    this.t = translator(this.settings.language)
    // 0.8.0: opened by the periodic-check alarm (app.js keeps its param)?
    this.checking = false
    this.checkNew = []
    this.checkFinished = false
    this.openOnStart = null  // 0.8.2: "chat:<hash>" from a notification's "Open"
    try {
      const app0 = typeof getApp === 'function' ? getApp() : null
      const launch = app0 && app0.globalData ? app0.globalData.launch : ''
      if (launch === 'check') this.checking = true
      const chat = /^chat:([0-9a-f]{32})$/.exec(launch || '')
      if (chat) this.openOnStart = chat[1]
      if (launch) app0.globalData.launch = ''
    } catch (_) {}
    this.paints = 0
    this.tapBlockUntil = 0
    this.dotPhase = 1
    this.dotTimer = null
    this.readingUntil = 0
    this.exitMode = null      // 0.8.4: 'exit' / 'background' from the exit question
    this.exitReturn = 'main'
    this.screenOffAt = 0
    this.asleep = false
    this.profileStuck = false
    this.profileFails = 0
    this.lastFailError = null
    this.scrollAt = 0         // last frame of a scroll of the rows
    this.soundStatus = ''
    this.pressSeen = new Set() // places whose widgets reported CLICK_DOWN (listenTap)
    this.targetName = null
    this.checkTimer = null
    this.retries = 0
    this.retryTimer = null
    this.slideTimer = null
    this.swipeDown = null
    this.wrapCache = new Map()
    this.popup = null
    this.popupTimer = null
    this.vibrator = null
    this.player = null
    this.panelOpen = false
    this.panelLayer = null
    this.popupLayer = null
    this.beaconError = ''
    this.beaconReturn = 'settings'
    this.whereHash = null      // 0.9.0: whose position the "Where" screen shows
    this.whereReturn = 'chat'
    this.radarReturn = 'main'
    this.heading = null        // compass: degrees of the watch's 12 o'clock from north, null: none
    this.compass = null
    this.geo = null            // the watch's own GPS while "Where" or the radar is open
    this.watchFix = null
    this.ownTimer = null
    this.askState = {}         // hash -> { at, error } of the last position request
    this.displayResets = []
    this.applyAutonomy()
    // 0.8.7: no alarm while the app runs, a check included: the next one is counted from
    // the moment the screen goes off (the user's model, 20 Dec; 0.8.2-0.8.6 also counted from
    // the start of each check, so the watch woke every minute whatever the screen did)
    if (this.settings.autonomy === 'periodic') this.cancelAlarm()
    this.nodeState = null    // remote node screen: CONFIG and NAME as read, and the draft
    this.contactState = null // contacts screen: what the node knows
    this.picking = null      // field shown by the pick screen
    this.kb = null           // keyboard screen: { keyboard, title, validate, onDone, back, error }
    this.kbTimer = null
    this.pageApi = null      // @zos/page: scrollTo, setScrollLock (absent in old tests)
    try { this.pageApi = require('@zos/page') || null } catch (_) {}
    let ble = null
    try { ble = require('@zos/ble') || null } catch (_) {}
    // 0.7.0: chats on the watch, kept in step with the node by NodeSync
    this.chats = new ChatStore({
      read: path => { try { return readFileSync({ path, options: { encoding: 'utf8' } }) } catch (_) { return undefined } },
      write: (path, data) => writeFileSync({ path, data, options: { encoding: 'utf8' } })
    })
    this.positions = new PositionStore({
      read: path => { try { return readFileSync({ path, options: { encoding: 'utf8' } }) } catch (_) { return undefined } },
      write: (path, data) => writeFileSync({ path, data, options: { encoding: 'utf8' } })
    })
    this.chatHash = null
    this.view = null          // 0.8.0: VIEW_CONTAINER of the rows (ensureView)
    this.target = null        // where put() creates widgets: the container while rows are drawn
    this.expanded = new Set() // ids of long messages shown whole
    this.chatReturn = 'main'
    this.contactsReturn = 'settings'
    this.chatLimit = CHAT_PAGE
    this.gpsReturn = 'chat'
    this.gpsWarnDone = null
    this.gpsTimer = null
    this.beaconTimer = null
    this.telState = null
    this.link = new NodeLink(ble || {}, app, {
      node: this.settings.node,
      onChange: () => this.linkChanged(),
      onEvent: (key, args) => this.note(key, args),
      onOnline: () => { this.bleOnline(); this.sync.online(); this.voiceOutbox.online() },
      onNodeEvent: line => { if (!this.voiceOutbox.event(line)) this.sync.event(line) },
      onPaired: node => { this.settings.node = node; this.save() },
      staleProfile: this.settings.bleProfile,
      onProfile: handle => {
        const value = handle || 0
        if (this.settings.bleProfile === value) return
        this.settings.bleProfile = value
        this.save()
      }
    })
    this.sync = new NodeSync(this.link, { chats: this.chats, onChange: () => this.schedule(),
      onIncoming: (source, message) => this.incoming(source, message), onSynced: () => this.checkDone(),
      onArriving: () => this.holdForReading(), positions: this.positions, onPosition: () => this.schedule() })
    // 0.12.0: voice messages in chats (voicemsg.mjs): the screen stays on while one goes up
    this.voiceOutbox = new VoiceOutbox(this.link, { chats: this.chats,
      files: { read: name => readData(name), remove: name => removeData(name) },
      onChange: () => { if (this.voiceOutbox && this.voiceOutbox.current) this.holdForReading(); this.schedule() },
      onNote: (key, args) => this.note(key, args) })
    this.listenBack()
    this.watchScreen()
    this.note('evStart')
    if (!ble) this.note('evNoBle')
    else if (this.settings.node && !this.settings.manualOffline) this.link.reconnect()
    // 0.8.3: a periodic check shows the main screen while it takes the inbox (the user's
    // wish, 19 Dec: switching the screen off left only a buzz on the watch face); a new
    // message comes as the card with vibration and click, then back to the watch face
    if (this.checking) {
      if (!ble || !this.settings.node || this.settings.manualOffline) this.finishCheck()
      else this.checkTimer = setTimeout(() => this.checkDone(), CHECK_MS)
    }
    this.paint()
    if (this.openOnStart && !this.checking) this.openChat(this.openOnStart)
    else if (!this.checking) this.restoreResume()
  },

  // 0.9.0: the watch closed the paused app and opened it again on waking: back to the chat,
  // position or radar the user was in (kept by pause(), at most RESUME_MS old).
  restoreResume() {
    const r = this.settings.resume
    if (!r) return
    this.settings.resume = null
    this.save()
    if (this.settings.autonomy === 'online' || !(Date.now() - (r.at || 0) < RESUME_MS)) return
    const known = h => typeof h === 'string' && /^[0-9a-f]{32}$/.test(h)
    if (r.screen === 'chat' && known(r.hash)) this.openChat(r.hash)
    else if (r.screen === 'where' && known(r.hash) && this.openWhere) this.openWhere(r.hash, 'main')
    else if (r.screen === 'radar' && this.openRadar) this.openRadar('main')
  },

  keepScreenOn() {
    // The BLE link lives as long as the page; a dark screen must not close it.
    if (this.displayResets && this.displayResets.length) return
    this.displayResets = []
    const settings = [
      ['setPageBrightTime', { brightTime: MAX_BRIGHT_TIME }, 'resetPageBrightTime'],
      ['pauseDropWristScreenOff', { duration: 0 }, 'resetDropWristScreenOff'],
      ['pausePalmScreenOff', { duration: 0 }, 'resetPalmScreenOff']
    ]
    for (const [name, options, reset] of settings) {
      try { if (display[name](options) === 0) this.displayResets.push(reset) } catch (_) {}
    }
  },

  // ---- 0.8.0: battery modes (Settings → Autonomy) -------------------------------------------
  autonomyRows() {
    const { t } = this
    const st = this.settings
    const onOff = v => t(v ? 'on' : 'off')
    const rows = AUTONOMY.map((mode, i) => ({ kind: 'button', id: 'mode' + i, primary: mode === st.autonomy,
      label: (mode === st.autonomy ? '• ' : '') + t('mode_' + mode), tap: () => this.setAutonomy(mode) }))
    rows.push(...this.infoRows('desc', t('modeDesc_' + st.autonomy)))
    if (st.autonomy === 'periodic') {
      rows.push({ kind: 'button', id: 'every', label: t('checkEvery') + ': ' + t('minutes', st.checkMinutes), tap: () => {
        st.checkMinutes = CHECK_MINUTES[(CHECK_MINUTES.indexOf(st.checkMinutes) + 1) % CHECK_MINUTES.length]
        this.save()
      } })
      rows.push(...this.infoRows('pn', t('periodicNote'), WARN))
      if (st.manualOffline) rows.push(...this.infoRows('po', t('periodicOffline'), WARN))
    }
    rows.push({ kind: 'gap', id: 'gap' })
    rows.push({ kind: 'button', id: 'vibrate', label: t('vibrate') + ': ' + onOff(st.vibrate), tap: () => {
      st.vibrate = !st.vibrate
      this.save()
      if (st.vibrate) this.vibrate() // 0.8.8: what it feels like
    } })
    rows.push({ kind: 'button', id: 'sound', label: t('sound') + ': ' + t('snd_' + st.soundMode), tap: () => {
      st.soundMode = SOUND_MODES[(SOUND_MODES.indexOf(st.soundMode) + 1) % SOUND_MODES.length]
      this.save()
      if (st.soundMode === 'click') this.click(true)
      if (st.soundMode === 'system') this.askNotifications()
    } })
    if (st.soundMode === 'system') rows.push(...this.infoRows('sndSys', t('soundSystemNote')))
    rows.push({ kind: 'button', id: 'popup', label: t('popup') + ': ' + onOff(st.popup), tap: () => { st.popup = !st.popup; this.save() } })
    if (st.popup) {
      rows.push({ kind: 'button', id: 'style', label: t('notifyStyle') + ': ' + t('style_' + st.notifyStyle), tap: () => {
        st.notifyStyle = st.notifyStyle === 'app' ? 'system' : 'app'
        this.save()
        if (st.notifyStyle === 'system') this.askNotifications()
      } })
    }
    rows.push({ kind: 'button', id: 'back', label: t('back'), tap: () => this.back() })
    return rows
  },

  setAutonomy(mode) {
    this.settings.autonomy = mode
    if (mode === 'periodic') this.askNotifications()
    else this.cancelAlarm()
    this.save()
    this.applyAutonomy()
  },

  // online: the screen stays on; economy and periodic: the system default (the screen goes
  // off). 0.9.0: then the app pauses (pause()) and, should the system close it, opens again
  // when the watch wakes (setWakeUpRelaunch; in 0.8.x only economy with "Reopen after sleep").
  applyAutonomy() {
    const mode = this.settings.autonomy
    // a periodic check keeps the screen on for its few seconds (the system closes an app
    // 10 s after the screen went off)
    if (mode === 'online' || this.checking) this.keepScreenOn()
    else this.releaseScreen()
    try {
      if (typeof display.setWakeUpRelaunch === 'function') {
        display.setWakeUpRelaunch({ relaunch: mode !== 'online' && !this.exitMode })
      }
    } catch (_) {}
  },

  releaseScreen() {
    for (const name of this.displayResets || []) {
      try { display[name]() } catch (_) {}
    }
    this.displayResets = []
    this.readHold = false // resetPageBrightTime above ended it too
  },

  // 0.8.10 (the user's case, 20 Dec): a message that comes with the screen on, just before
  // the watch would dim it, is to be read: the card and the click came and the screen went
  // dark at once. Outside "Always online" the screen now stays on READ_HOLD_MS after the
  // node says a message came (!MSG) and again after each message shown: the page's bright
  // time at its maximum, then back to the watch's own timeout (resetPageBrightTime), which
  // counts from there or from the last touch. The palm and the dropped wrist still turn the
  // screen off, and then the app goes as before (screenWentOff).
  holdForReading() {
    if (this.closed || this.exitMode || this.asleep || this.checking) return
    if (this.settings.autonomy === 'online' || this.screenOn() === false) return
    if ((this.displayResets || []).includes('resetPageBrightTime')) return // kept on anyway
    if (!this.readHold) {
      let ok = false
      try { ok = display.setPageBrightTime({ brightTime: MAX_BRIGHT_TIME }) === 0 } catch (_) {}
      if (!ok) return
      this.readHold = true
    }
    if (this.readTimer) clearTimeout(this.readTimer)
    this.readTimer = setTimeout(() => { this.readTimer = null; this.releaseReadHold() }, READ_HOLD_MS)
  },

  releaseReadHold() {
    if (this.readTimer) clearTimeout(this.readTimer)
    this.readTimer = null
    if (!this.readHold) return
    this.readHold = false
    // keepScreenOn (a check, "Always online") set its own time meanwhile: that one stays
    if ((this.displayResets || []).includes('resetPageBrightTime')) return
    try { display.resetPageBrightTime() } catch (_) {}
  },

  // The periodic check (0.8.2): one-shot system alarms (@zos/alarm) in a chain. Leaving the
  // app (onDestroy) and every check set the next one checkMinutes ahead; an open app has
  // none, so a check never replaces the page the user is in. The alarm opens the page with
  // the param "check" (app.js keeps it).
  alarmModule() {
    try { return require('@zos/alarm') || null } catch (_) { return null }
  },

  // How the page goes: 'system' (closed after the screen went off, or kept in background on
  // purpose) or 'user'. The screen sensor tells (on: the user left); without it, the system.
  leftBy() {
    if (this.exitMode === 'background') return 'system'
    if (this.exitMode === 'exit') return 'user'
    if (this.screenOffAt && Date.now() - this.screenOffAt < SCREEN_OFF_RECENT_MS) return 'system'
    const on = this.screenOn()
    return on === true ? 'user' : 'system'
  },

  screenSensor() {
    if (this.screenSens !== undefined) return this.screenSens
    this.screenSens = null
    try {
      const sensor = require('@zos/sensor')
      if (sensor && typeof sensor.Screen === 'function') this.screenSens = new sensor.Screen()
    } catch (_) {}
    return this.screenSens
  },

  // true / false, null if the watch cannot tell
  screenOn() {
    const sens = this.screenSensor()
    if (!sens) return null
    try { return sens.getStatus() === 1 } catch (_) { return null }
  },

  watchScreen() {
    const sens = this.screenSensor()
    if (!sens || this.screenCb) return
    this.screenCb = () => {
      let on = null
      try { on = sens.getStatus() === 1 } catch (_) {}
      if (on === false) {
        this.screenOffAt = Date.now()
        this.screenWentOff()
      }
      if (on === true) {
        this.screenOffAt = 0
        this.screenCameOn()
      }
    }
    try { sens.onChange(this.screenCb) } catch (_) { this.screenCb = null }
  },

  // 0.8.7: the screen going off ends the work with the app at once (the user's model, 20
  // Dec): no more reading from the node and no notification after it (0.8.5-0.8.6 waited
  // 4 s, and a message in those seconds sounded with the screen off; with the system window
  // the watch then stayed in the app and never woke again).
  // - periodic: disconnect, set the next check checkMinutes from now, go to the watch face;
  // - economy: disconnect; the system closes the app (or reopens it on waking), and should
  //   the page live on, the screen coming on connects again;
  // - always online: the screen stays on anyway.
  // A check that still runs (the watch may wake it without lighting the screen) finishes
  // first and then sleeps (finishCheck).
  // 0.9.0 (the user's model, 20 Dec): the screen going off pauses the work, it does not end
  // it; only "Exit" does. 0.8.5-0.8.10 went to the watch face (router.home) when the screen
  // went off: the watch did that only when it was woken, so the user saw the app for a moment
  // and then the watch face, and a page kept alive that way once showed "Offline" with no
  // attempt to connect (asleep, its link closed by leave()).
  screenWentOff() {
    this.releaseReadHold() // the palm or the wrist during the hold: the user's choice
    if (this.closed || this.exitMode || this.asleep) return
    if (this.checking && !this.checkFinished) return
    if (this.settings.autonomy === 'online') return
    this.sleepNow()
  },

  // The page lived on while the screen was off (the watch keeps it, or the check alarm
  // showed it again): the session goes on where it was.
  screenCameOn() {
    if (this.closed || this.exitMode === 'exit' || !this.asleep) return
    this.resume()
  },

  sleepNow() {
    if (this.closed || this.exitMode) return
    if (this.popupTimer) clearTimeout(this.popupTimer)
    this.popupTimer = null
    this.popup = null
    this.pause()
  },

  // Paused: the link to the node closed (the messages wait there, no sound, no card), the
  // next check set from now (periodic), the screen to come back to kept in the settings
  // (resumeScreen) in case the watch closes the app meanwhile; it opens again on waking
  // (setWakeUpRelaunch, applyAutonomy). The page stays as it is: no router call.
  pause() {
    if (this.closed || this.asleep) return
    this.asleep = true
    this.clearRetry()
    this.stopSensors()
    if (this.lab && this.lab.state === 'recording') this.labStop()
    this.releaseReadHold()
    try { this.link.disconnect() } catch (_) {}
    const periodic = this.settings.autonomy === 'periodic' && !this.settings.manualOffline
    if (!this.checking) this.settings.resume = this.resumeScreen()
    this.checking = false
    if (periodic) this.armNext() // saves the settings
    else this.save()
    this.note(periodic ? 'evSleep' : 'evPause', [this.settings.checkMinutes])
    // Should the watch keep the paused page and not run the alarm for it, the page checks
    // by itself a little after the alarm was due (an alarm that did run closed or woke it).
    if (this.pausedTimer) clearTimeout(this.pausedTimer)
    this.pausedTimer = periodic ? setTimeout(() => this.pausedCheck(), this.settings.checkMinutes * 60000 + PAUSED_CHECK_GRACE_MS) : null
  },

  // The check of a paused page with the screen still dark: as an alarm's check (inbox, then
  // the watch's notification for anything new), then paused again.
  pausedCheck() {
    this.pausedTimer = null
    if (this.closed || !this.asleep || this.exitMode || this.screenOn() !== false) return
    if (this.settings.autonomy !== 'periodic' || this.settings.manualOffline) return
    this.asleep = false
    this.checking = true
    this.checkFinished = false
    this.checkNew = []
    this.cancelAlarm()
    this.note('evCheckSelf')
    if (!this.settings.node) return this.finishCheck()
    this.link.reconnect()
    if (this.checkTimer) clearTimeout(this.checkTimer)
    this.checkTimer = setTimeout(() => this.checkDone(), CHECK_MS)
  },

  resume() {
    if (this.closed || !this.asleep) return
    if (this.pausedTimer) clearTimeout(this.pausedTimer)
    this.pausedTimer = null
    this.asleep = false
    this.exitMode = null // "Keep in background" whose watch face never came
    if (this.checking) {
      this.checking = false
      this.checkFinished = true
      if (this.checkTimer) clearTimeout(this.checkTimer)
      this.checkTimer = null
    }
    if (this.settings.autonomy === 'periodic') this.cancelAlarm() // an open app has none
    this.applyAutonomy()
    this.note('evResume')
    if (this.screen === 'where' || this.screen === 'radar') this.startSensors()
    this.retries = 0
    if (this.wantsLink() && ['idle', 'failed'].includes(this.link.state)) this.link.reconnect()
    this.paint()
  },

  // 0.9.0: a touch on a paused page that the watch showed again without a screen event (seen
  // 20 Dec: "Offline", no attempt to connect): the session goes on.
  touched() {
    if (this.asleep && !this.closed && this.exitMode !== 'exit') this.resume()
  },

  // Where the user was, for a page the watch opens again after closing it: a chat, the
  // position of a contact or the radar; anything else: the main screen.
  resumeScreen() {
    const at = Date.now()
    if (this.screen === 'chat' && this.chatHash) return { screen: 'chat', hash: this.chatHash, at }
    if (this.screen === 'where' && this.whereHash) return { screen: 'where', hash: this.whereHash, at }
    if (this.screen === 'radar') return { screen: 'radar', at }
    return null
  },

  stopScreenWatch() {
    try { if (this.screenSens && this.screenCb) this.screenSens.offChange(this.screenCb) } catch (_) {}
    this.screenCb = null
  },

  cancelAlarm() {
    const alarm = this.alarmModule()
    if (alarm && this.settings.alarmId) {
      try { alarm.cancel(this.settings.alarmId) } catch (_) {}
    }
    if (this.settings.alarmId) {
      this.settings.alarmId = 0
      this.save()
    }
  },

  armNext() {
    const alarm = this.alarmModule()
    if (!alarm) return
    this.cancelAlarm()
    try {
      const id = alarm.set({ url: 'page/index', delay: this.settings.checkMinutes * 60, param: 'check', store: true })
      if (id) this.settings.alarmId = id
    } catch (err) { this.note('evError', ['alarm: ' + String(err && err.message || err)]) }
    this.save()
  },

  // A new message from the node (NodeSync onIncoming).
  incoming(source, message) {
    const label = this.labelFor(source)
    if (this.asleep || this.exitMode) return // kept in the chat; no sound with the screen off
    if (this.checking) {
      this.checkNew.push({ hash: source, label, text: message.text })
      return
    }
    this.holdForReading() // 0.8.10: READ_HOLD_MS from now to read it
    if (this.screen === 'chat' && this.chatHash === source) {
      this.scrollEndPending = true // the open chat: show the new message at the bottom
      this.schedule()
      return
    }
    const text = message.text.replace(/\s+/g, ' ')
    const system = this.settings.popup && this.settings.notifyStyle === 'system'
    // 0.8.4: the sound is the app's click or the watch's notification sound (soundMode
    // 'system': a system notification is posted with the card; the system vibrates too)
    const systemSound = !system && this.settings.soundMode === 'system'
    if (this.settings.vibrate && !system && !systemSound) this.vibrate()
    if (this.settings.soundMode === 'click' && !system) this.click()
    if (systemSound) this.systemNotify(label, text, source)
    if (!this.settings.popup) return
    if (system && this.systemNotify(label, text, source)) return
    if (this.popupTimer) clearTimeout(this.popupTimer)
    this.popup = { hash: source, label, text }
    this.popupTimer = setTimeout(() => { this.popupTimer = null; this.popup = null; this.schedule() }, POPUP_MS)
    this.paint()
  },

  closePopup() {
    if (this.popupTimer) clearTimeout(this.popupTimer)
    this.popupTimer = null
    this.popup = null
    this.paint()
  },

  vibrate() {
    try {
      const sensor = require('@zos/sensor')
      if (!sensor || !sensor.Vibrator) return
      if (!this.vibrator) this.vibrator = new sensor.Vibrator()
      this.vibrator.start({ mode: sensor.VIBRATOR_SCENE_NOTIFICATION })
    } catch (_) {}
  },

  // A short click (assets/bip6/click.mp3, @zos/media). 0.8.5: one player for the whole
  // session, reused (21 Dec: a second create() returned undefined: the watch has one player);
  // the file starts with 0.4 s of silence, so the speaker amplifier is on when the click
  // comes (0.8.4 reported "played" and nothing was heard); each step in soundStatus.
  // 0.10.0: one player for the whole app (the watch has one): the click and the voice lab
  // play through it; each play brings its report(key, arg): preparing, playing, done, fail.
  mediaPlayer() {
    if (this.player) return this.player
    const media = require('@zos/media')
    const pl = media && media.create && media.id ? media.create(media.id.PLAYER) : null
    if (!pl) return null
    this.player = pl
    const report = (key, arg) => {
      const r = this.playReport
      if (r) { try { r(key, arg) } catch (_) {} }
    }
    pl.addEventListener(pl.event.PREPARE, ok => {
      if (!ok) return report('fail', 'prepare')
      report('playing')
      try { pl.start() } catch (_) { report('fail', 'start') }
    })
    if (pl.event.PLAY !== undefined) {
      pl.addEventListener(pl.event.PLAY, ok => { if (ok === false) report('fail', 'play') })
    }
    pl.addEventListener(pl.event.COMPLETE, () => {
      report('done')
      try { pl.stop() } catch (_) {}
    })
    return pl
  },

  playFile(file, report) {
    let pl = null
    try { pl = this.mediaPlayer() } catch (_) {}
    if (!pl) return report('fail', 'no player')
    this.playReport = report
    report('preparing')
    try { pl.stop() } catch (_) {}
    try {
      pl.setSource(pl.source.FILE, { file })
      pl.prepare()
    } catch (err) { report('fail', String(err && err.message || err)) }
  },

  click(test = false) {
    const volume = () => {
      try { return this.player.getVolume() } catch (_) { return '?' }
    }
    this.playFile(CLICK_FILE, (key, arg) => {
      if (key === 'preparing') this.soundStatus = this.t('sndPreparing')
      else if (key === 'playing') {
        this.soundStatus = this.t('sndPlaying', volume())
        if (test) this.note('evSoundOk', [volume()])
      } else if (key === 'done') this.soundStatus = this.t('sndDone', volume())
      else if (key === 'fail') {
        this.soundStatus = this.t('sndFail', arg)
        this.note('evSound', [arg])
      }
      if (test || key === 'fail') this.schedule()
    })
  },

  // A system notification (@zos/notification): true if the system took it. Its button
  // "Open" opens the chat (the page with the param "chat:<hash>").
  systemNotify(title, content, hash) {
    try {
      const n = require('@zos/notification')
      if (!n || !n.notify) return false
      const actions = hash ? [{ text: this.t('open'), file: 'page/index', param: 'chat:' + hash }] : []
      return !!n.notify({ title, content: short(content, 200), actions, vibrate: 0 })
    } catch (_) { return false }
  },

  // Notifications need the user's consent once (asked when the setting is chosen).
  askNotifications() {
    try {
      if (typeof app.requestPermission === 'function') {
        app.requestPermission({ permissions: [NOTIFY_PERMISSION], callback: () => {} })
      }
    } catch (_) {}
  },

  // A layer above the rows (VIEW_CONTAINER with a higher z_index): the chat panel, the
  // popup. Widgets are drawn into it while this.target is the layer.
  layer(name, x, y, w, h, z) {
    if (!this[name]) {
      if (!ui.widget || ui.widget.VIEW_CONTAINER === undefined) return false
      try {
        this[name] = ui.createWidget(ui.widget.VIEW_CONTAINER, { x, y, w, h, z_index: z, scroll_enable: 0 })
      } catch (_) { this[name] = null }
    }
    this[name + 'Used'] = !!this[name]
    return !!this[name]
  },

  // A layer and the widgets drawn into it go at once (outside paint).
  dropLayer(name) {
    const layer = this[name]
    if (!layer) return
    for (const key of Object.keys(this.slots)) {
      if (this.slots[key].target === layer) {
        try { ui.deleteWidget(this.slots[key].widget) } catch (_) {}
        delete this.slots[key]
      }
    }
    try { ui.deleteWidget(layer) } catch (_) {}
    this[name] = null
  },

  // 0.8.2: a new message as a full-screen card, as big as the watch's own notifications:
  // the app, who wrote (dot: trusted orange, stranger grey), up to five lines of the text,
  // "Open" and "Close". A tap on the text opens the chat too; a swipe closes it; 10 s.
  popupView() {
    const pop = this.popup
    if (!pop) return
    const p = this.palette()
    const open = () => {
      if (this.popupTimer) clearTimeout(this.popupTimer)
      this.popupTimer = null
      this.popup = null
      this.openChat(pop.hash)
    }
    const top = 80, H = 450 - top
    const inLayer = this.layer('popupLayer', 0, top, 390, H, 3)
    const oy = inLayer ? 0 : top
    this.target = inLayer ? this.popupLayer : null
    this.targetName = 'popup'
    try {
      this.put('popBg', ui.widget.FILL_RECT, { x: 0, y: oy, w: 390, h: H, radius: 0, color: 0x0c0d0e })
      this.text('popApp', X, oy + 6, W, 26, 'Reticulim Watch · ' + (pop.more ? this.t('moreNew', pop.more) : this.t('agoNow')),
        17, p.dim)
      this.circle('popDot', X + 11, oy + 56, 10, this.trusted(pop.hash) ? ORANGE : GREY)
      this.text('popName', X + 32, oy + 34, W - 32, 46, short(pop.label, 16), 32, p.accent, ui.align.LEFT, open)
      const lines = wrap(pop.text, 19)
      lines.slice(0, 5).forEach((line, i) => {
        const cut = i === 4 && lines.length > 5
        this.text('popText' + i, X, oy + 90 + i * 38, W, 38, cut ? short(line, 18) + '…' : line, 28, 0xffffff,
          ui.align.LEFT, open)
      })
      this.button('popOpen', X, oy + H - 62, 165, this.t('open'), open, true)
      this.button('popClose', 201, oy + H - 62, 165, this.t('close'), () => this.closePopup())
    } finally {
      this.target = null
      this.targetName = null
    }
  },

  // 0.8.1/0.8.2 chat bottom: a strip "Reply" across the screen (tap: the keyboard); a pull
  // upwards opens the panel with Reply, Contact card, Back. The rows end above it.
  chatFooter() {
    const { t } = this
    const p = this.palette()
    const online = this.link.state === 'online'
    const y = 450 - STRIP_H
    // 0.12.0: "Reply" held records a voice message (the user's choice): the strip tells it
    const voice = this.voiceStripLabel()
    const recording = !!voice && this.voiceRecording()
    this.rect('stripBg', 0, y, 390, STRIP_H, recording ? WARN : online ? p.accent : p.button)
    this.rect('stripHandle', 177, y + 5, 36, 4, recording || online ? p.onAccent : p.dim)
    const label = voice || (online ? t('reply') : t('stripOffline'))
    this.stripTouch('strip', 0, y, 390, STRIP_H, label, recording ? 0x000000 : online ? p.onAccent : p.dim,
      () => online ? this.writeReply() : this.openPanel(), () => this.openPanel(),
      () => this.voiceHold(this.chatHash), () => this.voiceRelease())
    if (this.panelOpen) this.panelView()
  },

  // 0.8.2: the panel is drawn on its own (no repaint of the chat) and slides in from the
  // bottom in four steps; a swipe down on it, a swipe right or its handle closes it.
  openPanel() {
    if (this.panelOpen || this.closed) return
    this.panelOpen = true
    this.panelView()
    this.slidePanel(true)
  },

  closePanel() {
    if (!this.panelOpen) return
    this.panelOpen = false
    this.slidePanel(false, () => this.dropLayer('panelLayer'))
  },

  slidePanel(opening, done) {
    const layer = this.panelLayer
    if (this.slideTimer) clearTimeout(this.slideTimer)
    this.slideTimer = null
    // 0.8.3: the panel takes taps only when it rests open: none while it moves and for
    // PANEL_SETTLE_MS after it opened (the finger that pulled it is often still down)
    this.tapBlockUntil = Date.now() + (opening ? 4 : 3) * SLIDE_MS + PANEL_SETTLE_MS
    const H = this.panelHeight
    if (!layer || !H || ui.prop.MORE === undefined) return done && done()
    const steps = opening ? [0.45, 0.75, 0.93, 1] : [0.6, 0.25, 0]
    const step = i => {
      this.slideTimer = null
      if (this.closed || this.panelLayer !== layer) return
      const h = Math.max(1, Math.round(H * steps[i]))
      try { layer.setProperty(ui.prop.MORE, { x: 0, y: 450 - h, w: 390, h }) } catch (_) {}
      if (i + 1 < steps.length) this.slideTimer = setTimeout(() => step(i + 1), SLIDE_MS)
      else if (done) done()
    }
    step(0)
  },

  // The panel: Reply (online), Contact card, Back.
  panelView() {
    const { t } = this
    const p = this.palette()
    const online = this.link.state === 'online'
    const buttons = [
      online ? { id: 'pReply', label: t('reply'), tap: () => { this.panelOpen = false; this.writeReply() }, primary: true } : null,
      { id: 'pCard', label: t('contactCard'), tap: () => { this.panelOpen = false; this.openContact(this.chatHash) } },
      { id: 'pBack', label: t('back'), tap: () => { this.panelOpen = false; this.go(this.chatReturn) } }
    ].filter(Boolean)
    const h = 30 + buttons.length * this.z(55)
    this.panelHeight = h
    const top = 450 - h
    const inLayer = this.layer('panelLayer', 0, top, 390, h, 2)
    const oy = inLayer ? 0 : top
    this.target = inLayer ? this.panelLayer : null
    this.targetName = 'panel'
    this.swipeDown = () => this.closePanel()
    try {
      this.put('pBg', ui.widget.FILL_RECT, { x: 0, y: oy, w: 390, h, radius: 22, color: 0x15171a })
      // the whole panel takes swipes (down: close), the buttons above it take taps
      this.text('pTouch', 0, oy, 390, h, ' ', 14, p.dim, ui.align.CENTER_H, () => {})
      this.rect('pHandle', 177, oy + 9, 36, 5, p.dim)
      this.text('pClose', 110, oy, 170, 28, ' ', 14, p.dim, ui.align.CENTER_H, () => this.closePanel())
      buttons.forEach((b, i) => this.button(b.id, X, oy + 26 + i * this.z(55), W, b.label, b.tap, !!b.primary))
    } finally {
      this.target = null
      this.targetName = null
      this.swipeDown = null
    }
  },

  // The rows scrolled during the press or a moment ago (0.8.4).
  scrolledLately(pressAt = 0) {
    const at = this.scrollAt
    return !!at && (Date.now() - at < SCROLL_QUIET_MS || (pressAt && at >= pressAt))
  },

  // A text area that tells a tap from a pull upwards (more than 24 px). 0.8.4: a tap needs
  // its press on the strip, the finger kept still, and no scrolling of the chat meanwhile
  // (19 Dec: a scroll that ended on the strip opened the reply keyboard).
  // 0.12.0: onHold, onHoldEnd: the strip held VOICE_HOLD_MS with the finger still starts
  // something (a voice recording) that ends when the finger lets go; no tap, no pull then.
  stripTouch(id, x, y, w, h, label, color, onTap, onPull, onHold = null, onHoldEnd = null) {
    this.put(id, ui.widget.TEXT, { x, y, w, h, color, text_size: this.z(22), align_h: ui.align.CENTER_H,
      align_v: ui.align.CENTER_V }, label)
    const slot = this.slots[id]
    slot.onTap = onTap
    slot.onPull = onPull
    slot.onHold = onHold
    slot.onHoldEnd = onHoldEnd
    if (slot.listening) return
    slot.listening = true
    let startY = null, startX = 0, downAt = 0, pulled = false, moved = false, held = false, holdTimer = null
    const cancelHold = () => { if (holdTimer) clearTimeout(holdTimer); holdTimer = null }
    const strict = ui.event.CLICK_DOWN !== undefined
    const on = (event, cb) => { if (event !== undefined) slot.widget.addEventListener(event, cb) }
    on(ui.event.CLICK_DOWN, info => {
      startY = info && typeof info.y === 'number' ? info.y : 0
      startX = info && typeof info.x === 'number' ? info.x : 0
      downAt = Date.now()
      pulled = moved = held = false
      cancelHold()
      if (!slot.onHold) return
      const pressAt = downAt
      holdTimer = setTimeout(() => {
        holdTimer = null
        if (moved || pulled || startY === null || this.closed || this.slots[id] !== slot || !slot.onHold) return
        if (Date.now() < this.tapBlockUntil || this.scrolledLately(pressAt)) return
        held = true
        this.touched()
        try { slot.onHold() } catch (err) { this.note('evError', [String(err && err.message || err)]) }
      }, VOICE_HOLD_MS)
    })
    on(ui.event.MOVE, info => {
      if (held || startY === null || !info || typeof info.y !== 'number') return
      if (Math.abs(info.y - startY) > DRAG_PX || (typeof info.x === 'number' && Math.abs(info.x - startX) > DRAG_PX)) {
        moved = true
        cancelHold()
      }
      if (pulled || startY - info.y < 24) return
      pulled = true
      cancelHold()
      if (!this.closed && this.slots[id] === slot && slot.onPull) slot.onPull()
    })
    on(ui.event.MOVE_OUT, () => { if (startY !== null && !held) { moved = true; cancelHold() } })
    on(ui.event.CLICK_UP, info => {
      cancelHold()
      if (held) { // the hold ran: this release ends it, it is no tap
        held = false
        startY = null
        pulled = moved = false
        if (!this.closed && slot.onHoldEnd) {
          try { slot.onHoldEnd() } catch (err) { this.note('evError', [String(err && err.message || err)]) }
        }
        return
      }
      const pressed = startY !== null, pressAt = downAt
      if (pressed && info && typeof info.y === 'number' && Math.abs(info.y - startY) > DRAG_PX) moved = true
      const tap = !pulled && !moved && (pressed || !strict)
      startY = null
      pulled = moved = false
      if (!tap || this.closed || this.slots[id] !== slot || !slot.onTap) return
      if (Date.now() < this.tapBlockUntil || this.scrolledLately(pressAt)) return
      setTimeout(() => {
        if (this.closed || this.slots[id] !== slot) return
        const before = this.paints
        try { slot.onTap() } catch (err) { this.note('evError', [String(err && err.message || err)]) }
        if (this.paints === before) this.paint()
      }, 0)
    })
  },

  // Periodic check (alarm launch): the inbox is taken with the main screen on; the newest new
  // message then shows as the card (with "+N" for more) with vibration and sound for
  // POPUP_MS. A touch makes it a normal session (endCheck).
  checkDone() {
    if (!this.checking || this.checkFinished) return
    this.checkFinished = true
    if (this.checkTimer) clearTimeout(this.checkTimer)
    this.checkTimer = null
    if (!this.checkNew.length) return this.finishCheck()
    const last = this.checkNew[this.checkNew.length - 1]
    const more = this.checkNew.length > 1 ? ' (+' + (this.checkNew.length - 1) + ')' : ''
    // 0.8.5: the settings apply as in a normal session ("system" window: the watch's
    // notification, no card); with the screen off nobody would see the card: the watch's
    // notification, which the watch shows when it is looked at
    const dark = this.screenOn() === false
    if (dark || (this.settings.popup && this.settings.notifyStyle === 'system')) {
      this.systemNotify(last.label + more, last.text, last.hash)
      return this.finishCheck()
    }
    const systemSound = this.settings.soundMode === 'system'
    if (this.settings.vibrate && !systemSound) this.vibrate()
    if (this.settings.soundMode === 'click') this.click()
    if (systemSound) this.systemNotify(last.label + more, last.text, last.hash)
    if (!this.settings.popup) return this.finishCheck()
    if (this.popupTimer) clearTimeout(this.popupTimer)
    this.popup = { hash: last.hash, label: last.label, text: last.text.replace(/\s+/g, ' '), more: this.checkNew.length - 1 }
    this.popupTimer = setTimeout(() => {
      this.popupTimer = null
      this.popup = null
      this.finishCheck()
      this.paint()
    }, POPUP_MS)
    this.paint()
  },

  // The check is over: 0.8.4 stays on the main screen (the user's wish, 20 Dec: going back
  // to the watch face a second after waking looked broken) and lets the screen go off by
  // the system's timeout; the system then closes the app and onDestroy sets the next check.
  finishCheck() {
    if (!this.checking) return
    this.checkFinished = true
    this.releaseScreen()
    // a check the watch ran with the screen dark: nothing more to show, sleep now
    if (this.screenOn() === false) this.sleepNow()
  },

  // The user touched the watch during a check: it becomes a normal session of the app.
  endCheck() {
    if (!this.checking) return
    this.checking = false
    this.checkFinished = true
    if (this.checkTimer) clearTimeout(this.checkTimer)
    this.checkTimer = null
    if (this.popupTimer && this.popup) {
      clearTimeout(this.popupTimer)
      this.popupTimer = setTimeout(() => { this.popupTimer = null; this.popup = null; this.schedule() }, POPUP_MS)
    }
    this.applyAutonomy()
    if (this.wantsLink() && !['online', 'scanning', 'connecting', 'confirm', 'securing'].includes(this.link.state)) {
      this.link.reconnect()
    }
  },

  // ---- 0.8.2: the connection comes back by itself unless the user disconnected -----------
  // settings.manualOffline: "Disconnect" (or cancelling a connection) sets it, "Connect"
  // clears it; kept over restarts. Without it a lost or failed connection is tried again
  // after 2, 5, 10, 30 s, then every minute (seen 16 Dec: after a periodic check was cut
  // short, the next start failed once and stayed offline).
  userConnect() {
    this.settings.manualOffline = false
    this.save()
    this.profileStuck = false
    this.profileFails = 0
    this.retries = 0
    this.clearRetry()
    this.link.reconnect()
  },

  userDisconnect() {
    this.settings.manualOffline = true
    this.save()
    this.clearRetry()
    this.link.disconnect()
  },

  clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
  },

  wantsLink() {
    return !this.closed && !this.checking && !this.asleep && !this.profileStuck && !!this.settings.node &&
      !this.settings.manualOffline && this.screen !== 'pairing'
  },

  linkChanged() {
    const state = this.link.state
    // 0.8.6: mstBuildProfile -> false twice in a row: the watch's Bluetooth keeps a profile
    // of an earlier run (20 Dec: after an install the app retried every few seconds without
    // end); no more automatic tries, the settings say to restart the watch
    if (state === 'failed' && /mstBuildProfile/.test(this.link.error || '') && this.lastFailError !== this.link.failCount) {
      this.lastFailError = this.link.failCount
      this.profileFails = (this.profileFails || 0) + 1
      if (this.profileFails >= 2 && !this.profileStuck) {
        this.profileStuck = true
        this.note('evProfileStuck')
      }
    }
    if (state === 'online') {
      this.retries = 0
      this.profileFails = 0
      this.profileStuck = false
      this.clearRetry()
    } else if ((state === 'idle' || state === 'failed') && this.wantsLink() && !this.retryTimer) {
      const delay = RETRY_MS[Math.min(this.retries || 0, RETRY_MS.length - 1)]
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null
        if (!this.wantsLink() || !['idle', 'failed'].includes(this.link.state)) return
        this.retries = (this.retries || 0) + 1
        this.link.reconnect()
      }, delay)
    }
    this.schedule()
  },

  // Swipe right and the back key step back inside the app; on the main screen they ask
  // whether to leave (0.8.9: in every mode).
  listenBack() {
    this.gestureListening = false
    try {
      if (typeof interaction.onGesture === 'function') {
        interaction.onGesture({ callback: event => {
          // 0.8.3: a swipe down anywhere while the chat panel is open closes it, and the
          // release that ends the swipe is no tap
          if (event === interaction.GESTURE_DOWN && this.panelOpen) {
            this.closePanel()
            return true
          }
          if (event !== interaction.GESTURE_RIGHT) return false
          this.touched()
          if (this.checking) this.endCheck()
          // a slider dragged to the right is no "back" (0.6.0); swallow the gesture
          if (this.sliding || Date.now() - (this.slideEnd || 0) < 500) return true
          return this.back() || this.askExit()
        } })
        this.gestureListening = true
      }
    } catch (_) {}
    this.keyListening = false
    try {
      if (typeof interaction.onKey === 'function') {
        interaction.onKey({ callback: (key, event) => {
          if (event !== interaction.KEY_EVENT_CLICK) return false
          this.touched()
          if (this.checking) this.endCheck()
          // 0.8.4: the home key leaves the app from any screen: ask first (0.8.9: in every mode)
          if (interaction.KEY_HOME !== undefined && key === interaction.KEY_HOME) return this.askExit()
          if (key !== interaction.KEY_BACK) return false
          return this.back() || this.askExit()
        } })
        this.keyListening = true
      }
    } catch (_) {}
  },

  // 0.8.4: leaving the app in periodic mode asks whether the checks go on: "Exit" stops them
  // (the app is done, no alarm), "Keep in background" goes to the watch face and keeps them.
  // 0.8.9 (the user's wish): every mode asks, so a careless swipe or press of the top key
  // does not throw the user out; "Keep in background" only in periodic mode (elsewhere
  // nothing would run in the background).
  askExit() {
    if (this.closed) return false
    if (this.screen === 'exitAsk') return true
    this.exitReturn = this.screen
    this.go('exitAsk')
    return true
  },

  exitRows() {
    const { t } = this
    const periodic = this.settings.autonomy === 'periodic'
    const rows = [...this.infoRows('q', t(periodic ? 'exitQuestion' : 'exitQuestionPlain')), { kind: 'gap', id: 'gap' },
      { kind: 'button', id: 'exit', label: t('exitStop'), primary: true, tap: () => this.leave('exit') }]
    if (periodic) rows.push({ kind: 'button', id: 'background', label: t('exitBackground'), tap: () => this.leave('background') })
    rows.push({ kind: 'button', id: 'stay', label: t('cancel'), tap: () => this.go(this.exitReturn || 'main') })
    return rows
  },

  // 0.8.6: the BLE connection and its profile are released before the app goes, and the app
  // makes no new attempt (asleep), so nothing is left behind if the system keeps the page
  // or kills it without onDestroy.
  leave(how) {
    this.exitMode = how
    this.asleep = true
    this.clearRetry()
    this.releaseReadHold()
    if (how === 'exit') {
      // the session is over: no reopening on waking, no screen to come back to
      try { if (typeof display.setWakeUpRelaunch === 'function') display.setWakeUpRelaunch({ relaunch: false }) } catch (_) {}
      if (this.settings.resume) { this.settings.resume = null; this.save() }
    }
    if (how === 'exit') this.cancelAlarm()
    if (how === 'background') this.armNext()
    try { this.link.disconnect() } catch (_) {}
    setTimeout(() => {
      try {
        const router = require('@zos/router')
        const fn = how === 'exit' ? router && (router.exit || router.home) : router && (router.home || router.exit)
        if (fn) fn()
      } catch (_) {}
    }, LEAVE_MS)
  },

  back() {
    if (this.screen === 'exitAsk') {
      this.go(this.exitReturn || 'main')
      return true
    }
    if (this.panelOpen) {
      this.closePanel()
      return true
    }
    if (this.popup) {
      this.closePopup()
      return true
    }
    if (this.screen === 'voiceReview') { // 0.12.0: like "Cancel"
      this.voiceCancel()
      return true
    }
    if (this.screen === 'keyboard') {
      const kb = this.kb
      this.kbStop()
      if (kb && kb.back) kb.back()
      else this.go('settings')
      return true
    }
    const dynamic = { chat: this.chatReturn, gps: this.gpsReturn, gpsWarn: this.gpsReturn, contacts: this.contactsReturn,
      beacon: this.beaconReturn, where: this.whereReturn, radar: this.radarReturn, clearAsk: this.clearReturn }
    const parent = dynamic[this.screen] || PARENT[this.screen]
    if (!parent) return false
    if (this.screen === 'gpsWarn') this.gpsWarnDone = null // a swipe is "cancel"
    this.go(parent)
    return true
  },

  save() {
    try { writeFileSync({ path: SETTINGS_FILE, data: serializeSettings(this.settings), options: { encoding: 'utf8' } }) }
    catch (_) {}
  },

  note(key, args = []) {
    this.log.push({ time: clock(new Date()), key, args })
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT)
    this.schedule()
  },

  // A method, not a getter: Page({...appPage}) would evaluate a getter while copying.
  palette() {
    return SKINS[this.settings.skin] || SKINS.green
  },

  schedule() {
    if (this.timer !== null || this.closed) return
    this.timer = setTimeout(() => { this.timer = null; this.paint() }, 150)
  },

  // Reuse unchanged native widgets; only text values change between paints.
  // 0.8.2: a widget that moved or changed colour is updated in place (setProperty MORE),
  // TEXT too, instead of deleted and created again: rows shifting below an expanded message
  // cost one call each. A tap counts only if the finger stayed within DRAG_PX (a drag over
  // a button, as when scrolling or swiping, is no tap); a downward swipe over a widget of
  // the chat panel closes it.
  put(key, kind, style, text, onTap, onHold) {
    const target = this.target || null
    const shape = JSON.stringify(style)
    let slot = this.slots[key]
    if (slot && (slot.target !== target || slot.kind !== kind)) { ui.deleteWidget(slot.widget); slot = null }
    if (slot && slot.shape !== shape) {
      let moved = false
      if (ui.prop.MORE !== undefined) {
        try { slot.widget.setProperty(ui.prop.MORE, style); slot.shape = shape; moved = true } catch (_) {}
      }
      if (!moved) { ui.deleteWidget(slot.widget); slot = null }
    }
    if (!slot) {
      const options = text === undefined ? style : { ...style, text }
      slot = { widget: (target || ui).createWidget(kind, options), shape, text, kind, target,
        where: target ? this.targetName || 'layer' : 'page' }
      this.slots[key] = slot
      if (onTap) this.listenTap(key, slot)
    } else if (text !== undefined && slot.text !== text) {
      slot.widget.setProperty(ui.prop.TEXT, text)
      slot.text = text
    }
    slot.tap = onTap
    slot.hold = onHold || null
    slot.swipeDown = this.swipeDown
    slot.used = true
  },

  // 0.8.3: a tap is a press and a release on the same widget, with the finger kept still:
  // - the release must follow a press on this widget (19 Dec: a swipe down over the chat
  //   panel ended on a button that never had the press, and its CLICK_UP opened it);
  // - no MOVE farther than DRAG_PX, no MOVE_OUT, and the release (CLICK_UP has x, y)
  //   within DRAG_PX of the press;
  // - no tap while the panel slides or settles (tapBlockUntil).
  // A press made before or during a block does not count either.
  // 0.9.1: a press held HOLD_MS with the finger still, on a widget with slot.hold (a chat on
  // the main screen), runs that instead of the tap; scrolling or moving cancels it.
  listenTap(key, slot) {
    let x0 = null, y0 = null, downAt = 0, moved = false, swiped = false
    let holdTimer = null, held = false
    const cancelHold = () => { if (holdTimer) clearTimeout(holdTimer); holdTimer = null }
    // strict once a press was seen in this place (page, rows, panel, popup): should the
    // watch not report presses in a container, its taps keep working as before
    const strict = () => ui.event.CLICK_DOWN !== undefined && this.pressSeen.has(slot.where)
    const on = (event, cb) => { if (event !== undefined) slot.widget.addEventListener(event, cb) }
    const swipe = () => {
      if (swiped || !slot.swipeDown || this.closed) return
      swiped = true
      slot.swipeDown()
    }
    on(ui.event.CLICK_DOWN, info => {
      moved = swiped = held = false
      downAt = Date.now()
      this.pressSeen.add(slot.where)
      x0 = info && typeof info.x === 'number' ? info.x : 0
      y0 = info && typeof info.y === 'number' ? info.y : 0
      cancelHold()
      if (!slot.hold) return
      const pressAt = downAt
      holdTimer = setTimeout(() => {
        holdTimer = null
        if (moved || y0 === null || this.closed || this.slots[key] !== slot || !slot.hold) return
        if (Date.now() < this.tapBlockUntil || this.scrolledLately(pressAt)) return
        held = true
        this.touched()
        if (this.checking) this.endCheck()
        const before = this.paints
        try { slot.hold() } catch (err) { this.note('evError', [String(err && err.message || err)]) }
        if (this.paints === before) this.paint()
      }, HOLD_MS)
    })
    on(ui.event.MOVE, info => {
      if (y0 === null || !info || typeof info.y !== 'number') return
      const dy = info.y - y0, dx = typeof info.x === 'number' ? info.x - x0 : 0
      if (Math.abs(dy) > DRAG_PX || Math.abs(dx) > DRAG_PX) { moved = true; cancelHold() }
      if (dy > SWIPE_PX) swipe()
    })
    on(ui.event.MOVE_OUT, () => { if (y0 !== null) { moved = true; cancelHold() } })
    slot.widget.addEventListener(ui.event.CLICK_UP, info => {
      cancelHold()
      if (held) { // the long press ran: this release is no tap
        held = false
        x0 = y0 = null
        return
      }
      const pressed = y0 !== null, pressAt = downAt
      let dragged = moved
      if (pressed && info && typeof info.y === 'number') {
        const dy = info.y - y0, dx = typeof info.x === 'number' ? info.x - x0 : 0
        if (Math.abs(dy) > DRAG_PX || Math.abs(dx) > DRAG_PX) dragged = true
        if (dy > SWIPE_PX) swipe()
      }
      x0 = y0 = null
      moved = false
      if (strict() && !pressed) return
      if (dragged || this.tapTimer !== null || this.closed) return
      const now = Date.now()
      if (now < this.tapBlockUntil || (pressed && pressAt < this.tapBlockUntil)) return
      if (this.scrolledLately(pressAt)) return
      const action = slot.tap
      this.tapTimer = setTimeout(() => {
        this.tapTimer = null
        if (this.closed || this.slots[key] !== slot || !action) return
        this.touched()
        if (this.checking) this.endCheck() // a touch during a periodic check: a normal session
        const before = this.paints
        try { action() }
        catch (err) { this.note('evError', [String(err && err.message || err)]) }
        if (this.paints === before) this.paint() // go() already painted: no second paint
      }, 0)
    })
  },

  text(id, x, y, w, h, value, size, color, align = ui.align.LEFT, tap, hold) {
    this.put(id, ui.widget.TEXT, { x, y, w, h, color, text_size: size, align_h: align, align_v: ui.align.CENTER_V }, String(value), tap, hold)
  },

  rect(id, x, y, w, h, color) {
    this.put(id, ui.widget.FILL_RECT, { x, y, w, h, radius: 0, color })
  },

  circle(id, x, y, radius, color) {
    this.put(id, ui.widget.CIRCLE, { center_x: x, center_y: y, radius, color })
  },

  button(id, x, y, w, label, tap, primary = false, colors = this.palette()) {
    const h = this.z(47)
    this.rect(id + '_bg', x, y, w, h, primary ? colors.accent : colors.button)
    const fits = Math.floor(w / this.z(11))
    const color = primary ? colors.onAccent : colors.accent
    // 0.8.1: at the larger sizes a label that does not fit scrolls slowly (the TEXT widget's
    // own scrolling, text_style.NONE), so its value stays readable
    if (label.length > fits && this.scaleFactor() > 1) {
      const style = { x: x + 8, y, w: w - 16, h, color, text_size: this.z(20), align_h: ui.align.LEFT, align_v: ui.align.CENTER_V }
      if (ui.text_style && ui.text_style.NONE !== undefined) style.text_style = ui.text_style.NONE
      this.put(id + '_label', ui.widget.TEXT, style, String(label), tap)
      return
    }
    this.text(id + '_label', x, y, w, h, short(label, fits), this.z(20), color, ui.align.CENTER_H, tap)
  },

  // 0.8.0: interface size (Settings → Interface size): rows, fonts, buttons and keys.
  scaleFactor() {
    return SCALES[this.settings.scale] || 1
  },

  z(n) {
    return Math.round(n * this.scaleFactor())
  },

  // Characters of a line at the current size.
  chars(n) {
    return Math.max(8, Math.floor(n / this.scaleFactor()))
  },

  // The rows container (VIEW_CONTAINER, API 2.0); none in old test mocks: then the page
  // scrolls as in 0.7.0.
  ensureView() {
    if (this.view) return true
    if (!ui.widget || ui.widget.VIEW_CONTAINER === undefined) return false
    try {
      // 0.8.4: its scrolling is watched: no taps (the Reply strip either) while it moves
      const moving = () => { this.scrollAt = Date.now() }
      this.view = ui.createWidget(ui.widget.VIEW_CONTAINER, { x: 0, y: VIEW_TOP, w: 390, h: this.viewBottom() - VIEW_TOP,
        scroll_enable: 1, scroll_frame_func: moving, scroll_complete_func: moving })
    } catch (_) { this.view = null }
    return !!this.view
  },

  // Where the rows end on the screen: above the chat's strip.
  viewBottom() {
    return this.screen === 'chat' ? 450 - STRIP_H : 450
  },

  // Scrolls the rows: offset pixels from their top.
  scrollRows(offset) {
    const v = this.view
    try {
      if (!v) {
        if (this.pageApi && this.pageApi.scrollTo) this.pageApi.scrollTo({ y: -offset })
      } else if (ui.prop.POS_Y !== undefined) {
        v.setProperty(ui.prop.POS_Y, -offset)
      } else {
        v.setProperty(ui.prop.MORE, { pos_y: -offset })
      }
    } catch (_) {}
  },

  // Gear from native circles (no image asset, so it follows the skin).
  gear(cx, cy) {
    const p = this.palette()
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4
      this.circle('gearTooth' + i, Math.round(cx + 15 * Math.cos(a)), Math.round(cy + 15 * Math.sin(a)), 5, p.accent)
    }
    this.circle('gearBody', cx, cy, 13, p.accent)
    this.circle('gearHole', cx, cy, 5, 0x000000)
    this.text('gearTap', cx - 32, cy - 32, 64, 64, ' ', 18, p.accent, ui.align.CENTER_H, () => this.go('settings'))
  },

  header(title, gear = false, width = gear ? 270 : W, chars = 18) {
    const p = this.palette()
    this.text('title', X, 94, width, 46, short(title, chars), 31, p.accent)
    if (gear) this.gear(342, 117)
    this.rect('rule', X, 146, W, 2, p.line)
  },

  go(screen) {
    if (this.screen === 'keyboard' && screen !== 'keyboard') this.kbStop()
    this.lockScroll(false)
    this.screen = screen
    this.offset = 0
    if (screen === 'gps') this.gpsPoll()
    if (screen === 'beacon') this.beaconPoll()
    if (screen === 'where' || screen === 'radar') this.startSensors()
    else this.stopSensors()
    if (screen === 'posSource' && this.link.state === 'online') this.sync.refreshGps()
    try { if (this.pageApi && this.pageApi.scrollTo) this.pageApi.scrollTo({ y: 0 }) } catch (_) {}
    // Reset between screens so the background always precedes the touchable text.
    for (const key of Object.keys(this.slots)) ui.deleteWidget(this.slots[key].widget)
    this.slots = {}
    if (this.view) {
      try { ui.deleteWidget(this.view) } catch (_) {}
      this.view = null
    }
    for (const name of ['panelLayer', 'popupLayer']) {
      if (this[name]) {
        try { ui.deleteWidget(this[name]) } catch (_) {}
        this[name] = null
      }
    }
    this.panelOpen = false
    if (this.slideTimer) clearTimeout(this.slideTimer)
    this.slideTimer = null
    this.paint()
  },

  paint() {
    if (this.closed) return
    this.paints++
    Object.values(this.slots).forEach(slot => { slot.used = false })
    const rows = SCROLLING.includes(this.screen) ? this.rowsFor(this.screen) : null
    const paged = rows && ui.widget.VIEW_CONTAINER === undefined // old mocks: the page scrolls
    const bottom = paged ? Math.max(450, ROWS_TOP + this.rowsHeight(rows) + 20) : 450
    this.rect('background', 0, 80, 390, bottom - 80, 0x000000)
    if (rows) this.rowsView(rows)
    if (this.screen === 'chat') this.chatFooter()
    if (this.screen === 'pairing') this.pairingView()
    if (this.screen === 'keyboard') this.keyboardView()
    else this.popupView()
    for (const key of Object.keys(this.slots)) {
      if (!this.slots[key].used) {
        ui.deleteWidget(this.slots[key].widget)
        delete this.slots[key]
      }
    }
    if (this.scrollEndPending) {
      this.scrollEndPending = false
      if (this.screen === 'chat') this.scrollToEnd()
    }
    // layers whose widgets are gone go too (their children were deleted just above)
    for (const name of ['panelLayer', 'popupLayer']) {
      if (this[name] && !this[name + 'Used']) {
        try { ui.deleteWidget(this[name]) } catch (_) {}
        this[name] = null
      }
      this[name + 'Used'] = false
    }
  },

  statusText() {
    const { t, link } = this
    const node = this.settings.node
    if (!node) return t('nodeNone')
    const name = node.name || node.mac
    if (link.state === 'online') return t('nodeOnline', name)
    if (['scanning', 'connecting', 'confirm', 'securing'].includes(link.state) && link.goal === 'reconnect') {
      return t('nodeConnecting', name)
    }
    return t('nodeOffline', name)
  },

  // Settings (0.6.0): a scrolling list; the remote node and the contacts are new.
  // 0.8.0: the connection to the node first (it left the main screen).
  connectionRows() {
    const { t, link } = this
    const p = this.palette()
    const online = link.state === 'online'
    const busy = ['scanning', 'connecting', 'confirm', 'securing'].includes(link.state)
    const rows = [{ kind: 'info', id: 'status', text: this.statusText(), color: online ? TITLE_GREEN : p.dim }]
    if (this.profileStuck && !online) rows.push(...this.infoRows('stuck', t('profileStuck'), WARN))
    if (!this.settings.node) rows.push({ kind: 'button', id: 'conn', label: t('openPairing'), tap: () => this.go('pairing'), primary: true })
    else if (online) rows.push({ kind: 'button', id: 'conn', label: t('disconnect'), tap: () => this.userDisconnect() })
    else if (busy) rows.push({ kind: 'button', id: 'conn', label: t('cancel'), tap: () => this.userDisconnect() })
    else rows.push({ kind: 'button', id: 'conn', label: t('connect'), tap: () => this.userConnect(), primary: true })
    return rows
  },

  settingsRows() {
    const { t } = this
    return [
      ...this.connectionRows(),
      { kind: 'gap', id: 'gapConn' },
      { kind: 'button', id: 'remote', label: t('remoteNode'), tap: () => this.openNode() },
      { kind: 'button', id: 'contacts', label: t('contacts'), tap: () => this.openContacts() },
      { kind: 'button', id: 'telemetry', label: t('telemetry'), tap: () => this.openTelemetry() },
      { kind: 'button', id: 'beacon', label: t('beacon'), tap: () => this.openBeacon('settings') },
      { kind: 'button', id: 'posSource', label: t('posSource') + ': ' + t(this.settings.posSource === 'watch' ? 'posWatch' : 'posNode'),
        tap: () => this.go('posSource') },
      { kind: 'button', id: 'autonomy', label: t('autonomy') + ': ' + t('mode_' + this.settings.autonomy), tap: () => this.go('autonomy') },
      { kind: 'button', id: 'scale', label: t('scale') + ': ' + t('scale_' + this.settings.scale), tap: () => this.go('scale') },
      { kind: 'button', id: 'journal', label: t('journal'), tap: () => this.go('journal') },
      { kind: 'button', id: 'voiceLab', label: t('labTitle'), tap: () => this.openLab() },
      { kind: 'button', id: 'language', label: t('language') + ': ' + languageName(this.settings.language), tap: () => this.go('language') },
      { kind: 'button', id: 'pairing', label: t('pairing'), tap: () => this.go('pairing') },
      { kind: 'button', id: 'skins', label: t('skins') + ': ' + t(this.palette().label), tap: () => this.go('skins') },
      { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }
    ]
  },

  languageRows() {
    return [...LANGUAGES.map((lang, i) => ({ kind: 'button', id: 'lang' + i, label: lang.name,
      primary: lang.code === this.settings.language, tap: () => this.pickLanguage(lang.code) })),
    { kind: 'gap', id: 'gap' }, { kind: 'button', id: 'back', label: this.t('back'), tap: () => this.back() }]
  },

  pickLanguage(code) {
    this.settings.language = code
    this.t = translator(code)
    this.save()
    this.note('evLanguage', [languageName(code)])
    this.go('settings')
  },

  skinsRows() {
    const { t } = this
    return [...SKIN_ORDER.map((name, i) => ({ kind: 'button', id: 'skin' + i, colors: SKINS[name], primary: true,
      label: (name === this.settings.skin ? '• ' : '') + t(SKINS[name].label), tap: () => this.pickSkin(name) })),
    { kind: 'gap', id: 'gap' }, { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }]
  },

  // ---- 0.8.0: interface size --------------------------------------------------------------
  scaleRows() {
    const { t } = this
    return [...SCALE_ORDER.map((name, i) => ({ kind: 'button', id: 'sc' + i, primary: name === this.settings.scale,
      label: (name === this.settings.scale ? '• ' : '') + t('scale_' + name), tap: () => {
        this.settings.scale = name
        this.save()
        this.go('scale')
      } })),
    ...this.infoRows('scNote', t('scaleNote')), { kind: 'gap', id: 'gap' },
    { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }]
  },

  pickSkin(name) {
    this.settings.skin = name
    this.save()
    this.note('evSkin', [this.t(SKINS[name].label)])
    this.go('settings')
  },

  forgetNode() {
    this.link.forget()
    this.settings.node = null
    this.save()
    this.note('evForgot')
  },

  paragraph(id, value, y, color, max = 6) {
    wrap(value, 30).slice(0, max).forEach((line, i) => this.text(id + i, X, y + i * 28, W, 28, line, 19, color))
  },

  pairingView() {
    const { t, link } = this
    const p = this.palette()
    this.header(t('pairingTitle'))
    const state = link.state
    if (state === 'scanning' || state === 'found') return this.deviceList()
    if (state === 'connecting') {
      this.paragraph('info', t('connectingTo', link.label()), 164, p.text)
      this.button('cancel', X, FOOT, W, t('cancel'), () => link.disconnect())
      return
    }
    if (state === 'confirm') {
      this.paragraph('info', t('confirmText'), 156, p.text, 7)
      this.button('done', X, FOOT, 165, t('done'), () => link.confirmed(), true)
      this.button('cancel', 201, FOOT, 165, t('cancel'), () => link.disconnect())
      return
    }
    if (state === 'securing') {
      this.paragraph('info', t('securing'), 164, p.text)
      this.button('cancel', X, FOOT, W, t('cancel'), () => link.disconnect())
      return
    }
    if (state === 'online') {
      this.paragraph('info', t('paired', link.label()), 164, p.accent, 2)
      this.paragraph('check', t(link.checked ? 'evCheckOk' : 'evCheckSent'), 222, p.dim, 2)
      if (link.info) this.paragraph('address', t('evInfo', link.info.delivery), 284, p.dim, 2)
      this.button('back', X, FOOT, 165, t('back'), () => this.back(), true)
      this.button('forget', 201, FOOT, 165, t('forget'), () => this.forgetNode())
      return
    }
    // idle or failed
    if (state === 'failed') this.paragraph('failed', t('failed') + ': ' + (link.error || '—'), 156, p.accent, 3)
    else this.paragraph('hint', t('rebootHint'), 156, p.text, 3)
    const node = this.settings.node
    this.text('saved', X, 250, W, 28, short(t('savedNode', node ? (node.name || node.mac) : t('none')), 32), 19, p.dim)
    this.button('search', X, 300, node ? 165 : W, t(state === 'failed' ? 'again' : 'search'), () => link.scan(), true)
    if (node) this.button('forget', 201, 300, 165, t('forget'), () => this.forgetNode())
    this.button('back', X, FOOT, W, t('back'), () => this.back())
  },

  deviceList() {
    const { t, link } = this
    const p = this.palette()
    const devices = link.devices
    const total = Math.max(1, Math.ceil(devices.length / PER_PAGE))
    this.offset = Math.min(this.offset, total - 1)
    if (!devices.length) {
      this.text('empty', X, 170, W, 34, link.state === 'scanning' ? t('searching') : t('noDevices'), 21, p.text)
    }
    devices.slice(this.offset * PER_PAGE, (this.offset + 1) * PER_PAGE).forEach((dev, i) => {
      const index = this.offset * PER_PAGE + i
      const y = 154 + i * 54
      const open = () => link.pairWith(index)
      const saved = this.settings.node && this.settings.node.mac === dev.mac
      this.text('name' + i, X, y, 236, 28, (saved ? '• ' : '') + short(deviceLabel(dev), 18), 21, p.accent, ui.align.LEFT, open)
      this.text('rssi' + i, 262, y, 104, 28, typeof dev.rssi === 'number' ? dev.rssi + ' dBm' : '—', 17, p.dim, ui.align.RIGHT, open)
      this.text('mac' + i, X, y + 26, W, 24, dev.mac, 16, p.dim, ui.align.LEFT, open)
      this.rect('sep' + i, X, y + 51, W, 1, p.line)
    })
    // Rows end at y = 316; paging sits between the list and the footer.
    const scanning = link.state === 'scanning'
    if (total > 1) {
      if (this.offset > 0) this.button('prev', X, 318, 165, '<', () => { this.offset--; this.paint() })
      if (this.offset + 1 < total) this.button('next', 201, 318, 165, '>', () => { this.offset++; this.paint() })
    }
    this.button('scan', X, FOOT, 165, t(scanning ? 'stop' : 'again'), () => scanning ? link.stopScan() : link.scan(), !scanning)
    this.button('back', 201, FOOT, 165, t('back'), () => this.back())
  },

  // ---- 0.6.0: rows of the scrolling screens --------------------------------------------
  rowsFor(screen) {
    if (screen === 'main') return this.mainRows()
    if (screen === 'chat') return this.chatRows()
    if (screen === 'gps') return this.gpsRows()
    if (screen === 'gpsSend') return this.gpsSendRows()
    if (screen === 'gpsWarn') return this.gpsWarnRows()
    if (screen === 'journal') return this.journalRows()
    if (screen === 'voiceReview') return this.voiceReviewRows()
    if (screen === 'telemetry') return this.telemetryRows()
    if (screen === 'settings') return this.settingsRows()
    if (screen === 'node') return this.nodeRows()
    if (screen === 'pick') return this.pickRows()
    if (screen === 'apply') return this.applyRows()
    if (screen === 'contacts') return this.contactsRows()
    if (screen === 'contact') return this.contactRows()
    if (screen === 'language') return this.languageRows()
    if (screen === 'skins') return this.skinsRows()
    if (screen === 'scale') return this.scaleRows()
    if (screen === 'autonomy') return this.autonomyRows()
    if (screen === 'beacon') return this.beaconRows()
    if (screen === 'beaconPick') return this.beaconPickRows()
    if (screen === 'exitAsk') return this.exitRows()
    if (screen === 'where') return this.whereRows()
    if (screen === 'radar') return this.radarRows()
    if (screen === 'posSource') return this.posSourceRows()
    if (screen === 'clearAsk') return this.clearRows()
    if (screen === 'voiceLab') return this.labRows()
    return []
  },

  rowH(r) {
    return r.h || this.z(ROW[r.kind] || 0)
  },

  rowsHeight(rows) {
    return rows.reduce((h, r) => h + this.rowH(r), 0)
  },

  rowsTitle() {
    const { t } = this
    if (this.screen === 'settings') return t('settings')
    if (this.screen === 'node') return t('remoteNode')
    if (this.screen === 'pick') return this.pickTitle()
    if (this.screen === 'apply') return t('applyTitle')
    if (this.screen === 'contacts') return t('contacts')
    if (this.screen === 'contact') return this.contactTitle()
    if (this.screen === 'gps' || this.screen === 'gpsWarn') return 'GPS'
    if (this.screen === 'gpsSend') return t('sendOnceTitle')
    if (this.screen === 'journal') return t('journal')
    if (this.screen === 'voiceReview') return t('vrTitle')
    if (this.screen === 'telemetry') return t('telemetry')
    if (this.screen === 'language') return t('language')
    if (this.screen === 'skins') return t('skinsTitle')
    if (this.screen === 'scale') return t('scale')
    if (this.screen === 'autonomy') return t('autonomy')
    if (this.screen === 'beacon' || this.screen === 'beaconPick') return t('beacon')
    if (this.screen === 'exitAsk') return 'Reticulim Watch'
    if (this.screen === 'where') return this.whereHash ? this.labelFor(this.whereHash) : t('where')
    if (this.screen === 'radar') return t('radar')
    if (this.screen === 'posSource') return t('posSource')
    if (this.screen === 'clearAsk') return this.clearHash ? this.labelFor(this.clearHash) : ''
    if (this.screen === 'voiceLab') return t('labTitle')
    return ''
  },

  rowsView(rows) {
    const p = this.palette()
    if (this.screen === 'main') this.mainHeader()
    else if (this.screen === 'chat') this.chatHeader()
    else this.header(this.rowsTitle())
    const inView = this.ensureView()
    const top = inView ? ROWS_TOP - VIEW_TOP : ROWS_TOP
    this.target = inView ? this.view : null
    this.targetName = 'rows'
    // inside the container: a black ground as tall as the rows and a margin below them
    if (inView) this.rect('viewBg', 0, 0, 390, Math.max(this.viewBottom() - VIEW_TOP, top + this.rowsHeight(rows) + 40), 0x000000)
    let y = top
    try {
      for (const r of rows) {
        if (r.kind === 'button') this.button(r.id, X, y, W, r.label, r.tap, !!r.primary, r.colors || p)
        else if (r.kind === 'slider') this.slider(r, y)
        else if (r.kind === 'info') {
          this.text(r.id, X, y, W, this.z(28), short(r.text, this.chars(34)), this.z(18), r.color || p.dim, ui.align.LEFT, r.tap)
        } else if (r.kind === 'para') this.para(r, y, r.color || p.dim)
        else if (r.kind === 'title') {
          this.text(r.id, X, y, W, this.z(32), short(r.text, this.chars(26)), this.z(22), r.color || p.accent)
        } else if (r.kind === 'contact') this.contactRow(r, y)
        else if (r.kind === 'feed') this.feedRow(r, y)
        else if (r.kind === 'msg') this.bubble(r, y)
        else if (r.kind === 'where') this.whereRow(r, y)
        else if (r.kind === 'radar') this.radarRow(r, y)
        y += this.rowH(r)
      }
    } finally {
      this.target = null
      this.targetName = null
    }
    this.rowsBottom = y
  },

  // A paragraph as info rows (32 characters at the normal size).
  infoRows(id, text, color) {
    return wrap(text, this.chars(32)).map((line, i) => ({ kind: 'info', id: id + i, text: line, color }))
  },

  // 0.11.3: a paragraph in one TEXT the watch wraps itself, as tall as its lines (the
  // journal: its entries were cut into rows of 32 characters, and at a larger size each
  // row again to 27 with "…", so the middle of a long line was lost).
  paraRow(id, text, color) {
    return { kind: 'para', id, text, color, h: this.paraHeight(text) + this.z(6) }
  },

  // Our estimate (wrapped at word boundaries, 24 px a line), or the watch's own layout
  // when it is taller; kept like the bubbles' heights.
  paraHeight(text) {
    const size = this.z(18)
    const k = 'p|' + size + '|' + text
    let h = this.wrapCache.get(k)
    if (h === undefined) {
      h = wrap(text, this.chars(30)).length * this.z(24)
      try {
        if (typeof ui.getTextLayout === 'function') {
          const l = ui.getTextLayout(text, { text_size: size, text_width: W, wrapped: 1 })
          if (l && l.height > h) h = Math.ceil(l.height)
        }
      } catch (_) {}
      if (this.wrapCache.size > 400) this.wrapCache.clear()
      this.wrapCache.set(k, h)
    }
    return h
  },

  para(r, y, color) {
    const style = { x: X, y, w: W, h: r.h, color, text_size: this.z(18), align_h: ui.align.LEFT,
      align_v: ui.align.TOP !== undefined ? ui.align.TOP : ui.align.CENTER_V }
    if (ui.text_style && ui.text_style.WRAP !== undefined) style.text_style = ui.text_style.WRAP
    this.put(r.id, ui.widget.TEXT, style, r.text, r.tap)
  },

  // ---- remote node ---------------------------------------------------------------------
  openNode() {
    this.go('node')
    this.loadNode()
  },

  // CONFIG and NAME from the node; the draft starts as their copy.
  loadNode() {
    const n = { status: 'loading', orig: null, draft: null, name: '', draftName: '', message: '', error: '' }
    this.nodeState = n
    if (this.link.state !== 'online') {
      n.status = 'offline'
      this.paint()
      return
    }
    let left = 2
    const done = () => {
      if (--left > 0 || this.nodeState !== n || n.status !== 'loading') return
      n.status = n.orig ? 'ready' : 'error'
      this.schedule()
    }
    this.link.request('CONFIG', line => {
      const c = nc.parseConfig(line)
      if (c) { n.orig = c; n.draft = { ...c } } else n.error = line || this.t('noReply')
      done()
    })
    this.link.request('NAME', line => {
      const name = nc.parseName(line, utf8)
      if (name !== null) { n.name = name; n.draftName = name }
      done()
    })
    setTimeout(() => {
      if (this.nodeState !== n || n.status !== 'loading') return
      n.status = 'error'
      n.error = this.t('noReply')
      this.schedule()
    }, REPLY_MS)
    this.paint()
  },

  nodeChangeCount() {
    const n = this.nodeState
    if (!n || !n.orig || !n.draft) return 0
    return nc.changed(n.orig, n.draft).length + (n.draftName !== n.name ? 1 : 0)
  },

  setDraft(field, value) {
    const n = this.nodeState
    if (!n || !n.draft) return
    n.draft[field] = value
    n.message = ''
  },

  nodeRows() {
    const { t } = this
    const p = this.palette()
    const n = this.nodeState
    const back = { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }
    if (!n || n.status === 'offline') {
      return [...this.infoRows('offline', t('notOnline'), p.text),
        { kind: 'button', id: 'refresh', label: t('refresh'), tap: () => this.loadNode() }, back]
    }
    if (n.status === 'loading') return [{ kind: 'info', id: 'loading', text: t('loading'), color: p.text }, back]
    if (n.status === 'sending') return [{ kind: 'info', id: 'sending', text: t('sending'), color: p.text }]
    if (n.status === 'error' || !n.draft) {
      return [...this.infoRows('error', t('nodeError', n.error), WARN),
        { kind: 'button', id: 'refresh', label: t('refresh'), tap: () => this.loadNode(), primary: true }, back]
    }
    const d = n.draft, o = n.orig
    const w = nc.warnings(d)
    const b = nc.band(d)
    // "• " marks what differs from the node
    const mark = (changed, text) => (changed ? '• ' : '') + text
    const pickRow = (field, label, value) => ({ kind: 'button', id: 'f_' + field,
      label: mark(o[field] !== d[field], label + ': ' + value), tap: () => this.pick(field) })
    const toggle = (field, label) => ({ kind: 'button', id: 'f_' + field,
      label: mark(o[field] !== d[field], label + ': ' + t(d[field] ? 'on' : 'off')), tap: () => this.setDraft(field, !d[field]) })
    const rows = []
    if (n.message) rows.push(...this.infoRows('msg', n.message, n.messageColor || p.accent))
    rows.push({ kind: 'button', id: 'f_name', label: mark(n.draftName !== n.name, t('fName') + ': ' + (n.draftName || '—')),
      tap: () => this.editName() })
    rows.push(pickRow('freq', t('fFreq'), nc.mhz(d.freq) + ' ' + t('mhzUnit')))
    rows.push(pickRow('bw', t('fBw'), nc.khz(d.bw) + ' ' + t('khzUnit')))
    rows.push(pickRow('sf', t('fSf'), String(d.sf)))
    rows.push(pickRow('cr', t('fCr'), '4/' + d.cr))
    rows.push(this.sliderRow('txp', t('fTxp'), d.txp + ' ' + t('dbmUnit'), w.power))
    rows.push(this.sliderRow('air', t('fAir'), nc.percent(d.air) + ' %', w.airtime))
    rows.push(this.sliderRow('led', t('fLed'), d.led + ' %', false))
    rows.push(toggle('silent', t('fSilent')))
    rows.push({ kind: 'button', id: 'f_gps', label: mark(o.gps !== d.gps, t('fGps') + ': ' + t(d.gps ? 'on' : 'off')),
      tap: () => {
        if (d.gps) return this.setDraft('gps', false)
        // switching on: the same warning as from a chat (0.7.0)
        this.gpsReturn = 'node'
        this.gpsWarnDone = () => { this.setDraft('gps', true); this.go('node') }
        this.go('gpsWarn')
      } })
    rows.push({ kind: 'info', id: 'eurule', text: b ? t('ruleLine', nc.rule(b)) : t('noRule'), color: w.band ? WARN : p.dim })
    if (o.battery) rows.push({ kind: 'info', id: 'battery', text: t('battery', o.battery.percent, o.battery.mv) })
    rows.push({ kind: 'gap', id: 'gap' })
    const count = this.nodeChangeCount()
    if (count) {
      rows.push({ kind: 'button', id: 'apply', label: t('apply', count), tap: () => this.go('apply'), primary: true })
      rows.push({ kind: 'button', id: 'discard', label: t('resetDraft'),
        tap: () => { n.draft = { ...o }; n.draftName = n.name; n.message = '' } })
    } else {
      rows.push({ kind: 'button', id: 'refresh', label: t('refresh'), tap: () => this.loadNode() })
    }
    rows.push(back)
    return rows
  },

  sliderRow(field, label, value, warn) {
    const n = this.nodeState
    const s = nc.steps(field, n.draft[field])
    return { kind: 'slider', id: 's_' + field, field, warn, value, values: s.values, index: s.index,
      label: (n.orig[field] !== n.draft[field] ? '• ' : '') + label }
  },

  // Label and value, then [−] track [+]: tap or drag on the track, or step with −/+.
  slider(r, y) {
    const p = this.palette()
    const color = r.warn ? WARN : p.accent
    this.text(r.id + '_label', X, y, 210, this.z(30), short(r.label, this.chars(19)), this.z(19), p.text)
    this.text(r.id + '_value', X + 210, y, W - 210, this.z(30), r.value, this.z(19), color, ui.align.RIGHT)
    const by = y + this.z(38), bw = 56
    this.button(r.id + '_minus', X, by, bw, '-', () => this.stepSlider(r, -1))
    this.button(r.id + '_plus', X + W - bw, by, bw, '+', () => this.stepSlider(r, 1))
    const tx = X + bw + 20, tw = W - 2 * bw - 40
    const frac = r.values.length > 1 ? r.index / (r.values.length - 1) : 0
    const cx = tx + Math.round(tw * frac)
    const mid = by + Math.round(this.z(47) / 2)
    this.rect(r.id + '_track', tx, mid - 3, tw, 7, p.line)
    this.rect(r.id + '_fill', tx, mid - 3, Math.max(1, cx - tx), 7, color)
    this.circle(r.id + '_thumb', cx, mid, this.z(14), color)
    this.touch(r.id + '_touch', tx - 16, by - 4, tw + 32, this.z(56), (x, final) => this.slideTo(r, (x - tx) / tw, final))
  },

  stepSlider(r, delta) {
    const i = Math.max(0, Math.min(r.values.length - 1, r.index + delta))
    this.setDraft(r.field, r.values[i])
  },

  slideTo(r, frac, final) {
    const i = Math.max(0, Math.min(r.values.length - 1, Math.round(frac * (r.values.length - 1))))
    const n = this.nodeState
    if (n && n.draft && r.values[i] !== n.draft[r.field]) this.setDraft(r.field, r.values[i])
    if (final) this.paint()
    else this.schedule()
  },

  // A transparent area that reports the x of presses and moves (the slider track). It is
  // drawn after the track and the thumb, so it stays on top of them.
  touch(id, x, y, w, h, onPos) {
    this.put(id, ui.widget.TEXT, { x, y, w, h, color: 0x000000, text_size: 12, align_h: ui.align.LEFT,
      align_v: ui.align.CENTER_V }, ' ')
    const slot = this.slots[id]
    slot.onPos = onPos
    if (slot.listening) return
    slot.listening = true
    const fire = (info, final) => {
      if (this.closed || this.slots[id] !== slot || !slot.onPos || !info || typeof info.x !== 'number') return
      try { slot.onPos(info.x, final) } catch (err) { this.note('evError', [String(err && err.message || err)]) }
    }
    const on = (event, cb) => { if (event !== undefined) slot.widget.addEventListener(event, cb) }
    const end = () => { this.sliding = false; this.slideEnd = Date.now(); this.lockScroll(false) }
    on(ui.event.CLICK_DOWN, info => { this.sliding = true; this.lockScroll(true); fire(info, false) })
    on(ui.event.MOVE, info => fire(info, false))
    on(ui.event.CLICK_UP, info => { fire(info, true); end() })
    on(ui.event.MOVE_OUT, end) // the finger left the track
  },

  // While a slider is dragged the page must not scroll.
  lockScroll(lock) {
    if (!lock && !this.scrollLocked) return
    this.scrollLocked = lock
    try { if (this.pageApi && this.pageApi.setScrollLock) this.pageApi.setScrollLock({ lock }) } catch (_) {}
  },

  pick(field) {
    this.picking = field
    this.go('pick')
  },

  pickTitle() {
    const key = { freq: 'fFreq', bw: 'fBw', sf: 'fSf', cr: 'fCr' }[this.picking]
    return key ? this.t(key) : ''
  },

  pickRows() {
    const { t } = this
    const n = this.nodeState
    const back = { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }
    const field = this.picking
    const list = { freq: nc.FREQUENCIES, bw: nc.BANDWIDTHS, sf: nc.SFS, cr: nc.CRS }[field]
    if (!n || !n.draft || !list) return [back]
    const d = n.draft
    const label = v => {
      if (field === 'freq') {
        const b = nc.band({ ...d, freq: v })
        return nc.mhz(v) + ' ' + t('mhzUnit') + ' · ' + (b ? nc.rule(b).replace(' / ', '/') : '—')
      }
      if (field === 'bw') return nc.khz(v) + ' ' + t('khzUnit')
      return field === 'sf' ? 'SF ' + v : '4/' + v
    }
    return [...nc.choices(list, d[field]).map((v, i) => ({ kind: 'button', id: 'opt' + i,
      label: (v === d[field] ? '• ' : '') + label(v), primary: v === d[field],
      tap: () => { this.setDraft(field, v); this.go('node') } })), back]
  },

  applyRows() {
    const { t } = this
    const p = this.palette()
    const n = this.nodeState
    const cancel = { kind: 'button', id: 'cancel', label: t('cancel'), tap: () => this.go('node') }
    if (!n || !n.draft) return [cancel]
    const o = n.orig, d = n.draft
    const onOff = v => t(v ? 'on' : 'off')
    // "Мощность: 14 → 15 дБм": the unit once, after the new value
    const fmt = {
      freq: v => nc.mhz(v), bw: v => nc.khz(v), sf: v => String(v), cr: v => '4/' + v,
      txp: v => String(v), air: v => nc.percent(v), led: v => String(v), silent: onOff, gps: onOff
    }
    const unit = { freq: ' ' + t('mhzUnit'), bw: ' ' + t('khzUnit'), txp: ' ' + t('dbmUnit'), air: ' %', led: ' %' }
    const names = { freq: 'fFreq', bw: 'fBw', sf: 'fSf', cr: 'fCr', txp: 'fTxp', air: 'fAir', led: 'fLed',
      silent: 'fSilent', gps: 'fGps' }
    const rows = []
    if (n.draftName !== n.name) rows.push(...this.infoRows('cn', t('fName') + ': ' + n.name + ' → ' + n.draftName, p.text))
    for (const k of nc.changed(o, d)) {
      rows.push({ kind: 'info', id: 'c_' + k, text: t(names[k]) + ': ' + fmt[k](o[k]) + ' → ' + fmt[k](d[k]) + (unit[k] || ''),
        color: p.text })
    }
    if (!rows.length) rows.push({ kind: 'info', id: 'none', text: t('noChanges') })
    const w = nc.warnings(d), b = nc.band(d)
    if (w.band) rows.push(...this.infoRows('wb', t('warnBand'), WARN))
    if (w.airtime) rows.push(...this.infoRows('wa', t('warnAir', nc.percent(b.duty)), WARN))
    if (w.power) rows.push(...this.infoRows('wp', t('warnPower', b.dbm), WARN))
    if (nc.radioChanged(o, d)) rows.push(...this.infoRows('wr', t('warnRadio'), WARN))
    // 0.8.1: the beacon with the new radio settings (the node's own formula, nodeconfig.mjs)
    const bc = this.sync.beacon
    if (bc && bc.count && bc.tel && (nc.radioChanged(o, d) || o.air !== d.air)) {
      const max = nc.beaconCapacity(d, bc.interval, bc.tel)
      if (max < bc.count) rows.push(...this.infoRows('wbeacon', t('warnBeacon', max, bc.count), WARN))
    }
    rows.push({ kind: 'gap', id: 'gap' })
    if (n.status === 'sending') rows.push({ kind: 'info', id: 'sending', text: t('sending'), color: p.accent })
    else if (this.nodeChangeCount()) rows.push({ kind: 'button', id: 'send', label: t('send'), tap: () => this.sendNode(), primary: true })
    rows.push(cancel)
    return rows
  },

  // One SET with what changed, then NAME hex: if the name changed; the replies become the
  // new state (the node may round values), a refusal is shown as the node wrote it.
  sendNode() {
    const { t } = this
    const n = this.nodeState
    if (!n || !n.draft || n.status === 'sending') return
    const finish = (message, ok) => {
      if (this.nodeState !== n) return
      n.status = 'ready'
      n.message = message
      n.messageColor = ok ? null : WARN
      if (ok) this.note('evApplied')
      if (this.screen === 'apply' || this.screen === 'node') this.go('node')
      else this.schedule()
    }
    if (this.link.state !== 'online') return finish(t('notOnline'), false)
    const token = n.sendToken = (n.sendToken || 0) + 1
    n.status = 'sending'
    let result = 'applied'
    const nameStep = () => {
      if (n.draftName === n.name) return finish(t(result), true)
      const sent = this.link.request(nc.nameCommand(n.draftName), line => {
        if (n.sendToken !== token) return
        const name = nc.parseName(line, utf8)
        if (name === null) return finish(t('applyFailed', line || t('noReply')), false)
        n.name = name
        n.draftName = name
        if (/ unsaved$/.test(line)) result = 'appliedUnsaved'
        finish(t(result), true)
      })
      if (!sent) finish(t('notOnline'), false)
    }
    const cmd = nc.setCommand(n.orig, n.draft)
    if (!cmd) nameStep()
    else if (!this.link.request(cmd, line => {
      if (n.sendToken !== token) return
      const c = nc.parseConfig(line)
      if (!c) return finish(t('applyFailed', line || t('noReply')), false)
      n.orig = c
      n.draft = { ...c }
      if (c.unsaved) result = 'appliedUnsaved'
      nameStep()
    })) return finish(t('notOnline'), false)
    setTimeout(() => {
      if (n.sendToken !== token || n.status !== 'sending') return
      n.sendToken++
      finish(t('applyFailed', t('noReply')), false)
    }, REPLY_MS)
  },

  editName() {
    const n = this.nodeState
    if (!n || !n.draft) return
    this.openKeyboard({ title: this.t('enterName'), mode: textMode(n.draftName), text: n.draftName, maxBytes: nc.NAME_MAX,
      validate: text => nc.nameValid(text) ? null : this.t('nameInvalid'),
      onDone: text => { n.draftName = text; n.message = ''; this.go('node') },
      back: () => this.go('node') })
  },

  // ---- contacts --------------------------------------------------------------------------
  // from: the screen a swipe returns to (settings, or main by the header icon, 0.7.0)
  openContacts(from = 'settings') {
    this.contactsReturn = from
    this.go('contacts')
    this.loadContacts()
  },

  // The node's contacts (CONTACTS, then CONTACT for each of the first page of up to 13).
  loadContacts() {
    const c = { status: 'loading', node: [], count: 0 }
    this.contactState = c
    if (this.link.state !== 'online') {
      c.status = 'offline'
      this.paint()
      return
    }
    const fail = () => {
      if (this.contactState !== c || c.status !== 'loading') return
      c.status = 'error'
      this.schedule()
    }
    const sent = this.link.request('CONTACTS', line => {
      const list = parseContacts(line)
      if (!list) return fail()
      c.count = list.count
      let left = list.hashes.length
      const found = new Map()
      if (!left) {
        c.status = 'ready'
        this.schedule()
        return
      }
      const done = () => {
        if (--left > 0 || this.contactState !== c || c.status !== 'loading') return
        c.node = list.hashes.map(h => found.get(h)).filter(Boolean)
        c.status = 'ready'
        this.schedule()
      }
      for (const h of list.hashes) {
        const ok = this.link.request('CONTACT ' + h, l => {
          const contact = parseContact(l)
          if (contact) found.set(contact.hash, contact)
          done()
        })
        if (!ok) return fail()
      }
    })
    if (!sent) fail()
    setTimeout(fail, REPLY_MS)
    this.paint()
  },

  contactsRows() {
    const { t } = this
    const p = this.palette()
    const c = this.contactState || { status: 'offline', node: [], count: 0 }
    const list = mergeContacts(this.settings.contacts, c.node)
    // 0.7.0: chats with someone neither aliased nor known to the node stay reachable here
    const listed = new Set(list.map(e => e.hash))
    for (const hash of this.chats.chats()) {
      if (!listed.has(hash)) list.push({ hash, alias: '', name: '', time: 0, onNode: false, label: this.labelFor(hash) })
    }
    const rows = [{ kind: 'button', id: 'add', label: t('add'), tap: () => this.addContact(), primary: true },
      { kind: 'button', id: 'radar', label: t('radar'), tap: () => this.openRadar('contacts') }]
    if (c.status === 'loading') rows.push({ kind: 'info', id: 'state', text: t('loading'), color: p.text })
    if (c.status === 'offline') rows.push(...this.infoRows('state', t('contactsOffline')))
    if (c.status === 'error') rows.push(...this.infoRows('state', t('nodeError', t('noReply')), WARN))
    if (!list.length && c.status !== 'loading') rows.push({ kind: 'info', id: 'empty', text: t('contactsEmpty'), color: p.text })
    list.forEach((entry, i) => rows.push({ kind: 'contact', id: 'ct' + i, entry, tap: () => this.openChat(entry.hash) }))
    if (c.count > c.node.length) rows.push({ kind: 'info', id: 'more', text: t('moreOnNode', c.count - c.node.length) })
    // 0.8.0: the announces the node heard (the former main screen feed), newest first
    rows.push({ kind: 'gap', id: 'gapFeed' }, { kind: 'title', id: 'feedTitle', text: t('feed') })
    if (!this.sync.heard.length) rows.push(...this.infoRows('feedEmpty', this.link.state === 'online' ? t('feedEmpty') : t('feedOffline')))
    this.sync.heard.forEach((h, i) => {
      rows.push({ kind: 'feed', id: 'hd' + i, hash: h.hash, label: this.labelFor(h.hash),
        sub: this.ago(h.time) + ' · ' + t('hops', h.hops), tap: () => this.openChat(h.hash) })
    })
    rows.push({ kind: 'gap', id: 'gap' }, { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() })
    return rows
  },

  contactRow(r, y) {
    const e = r.entry
    const sub = e.hash.slice(0, 12) + '… · ' + this.t(e.onNode ? 'onNode' : 'watchOnly')
    // 0.7.0: unread messages: orange for a trusted contact (with an alias), grey otherwise
    const count = this.chats.unread(e.hash)
    const dot = count ? (e.alias ? ORANGE : GREY) : null
    this.feedRow({ id: r.id, label: e.label, sub, dot, count, tap: r.tap }, y)
  },

  openContact(hash) {
    this.contactHash = hash
    this.go('contact')
  },

  contactEntry() {
    const c = this.contactState
    const hash = this.contactHash
    const e = mergeContacts(this.settings.contacts, c ? c.node : []).find(x => x.hash === hash)
    if (e || !hash) return e || null
    // 0.7.0: someone who wrote or announced, not (yet) a contact: the card gives the alias
    const heard = this.sync.heard.find(h => h.hash === hash)
    return { hash, alias: '', name: heard ? heard.name : '', time: heard ? heard.time : 0, onNode: false,
      label: this.labelFor(hash) }
  },

  contactTitle() {
    const e = this.contactEntry()
    return e ? e.label : this.t('contacts')
  },

  contactRows() {
    const { t } = this
    const p = this.palette()
    const e = this.contactEntry()
    const back = { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }
    if (!e) return [back]
    const rows = []
    if (e.alias) rows.push({ kind: 'info', id: 'alias', text: t('alias', e.alias), color: p.text })
    if (e.name) rows.push({ kind: 'info', id: 'aname', text: t('nodeNameLine', e.name), color: p.text })
    rows.push({ kind: 'info', id: 'addr', text: t('address') + ':' })
    rows.push({ kind: 'info', id: 'addr1', text: e.hash.slice(0, 16), color: p.accent })
    rows.push({ kind: 'info', id: 'addr2', text: e.hash.slice(16), color: p.accent })
    rows.push({ kind: 'info', id: 'heard', text: e.time ? t('heard', dateText(e.time)) : t('never') })
    rows.push({ kind: 'gap', id: 'gap' })
    rows.push({ kind: 'button', id: 'alias_edit', label: t('setAlias'), tap: () => this.editAlias(e.hash, e.alias || e.name, false), primary: true })
    if (e.alias) {
      rows.push({ kind: 'button', id: 'alias_del', label: t('deleteAlias'), tap: () => {
        removeAlias(this.settings, e.hash)
        this.save()
        this.note('evAliasRemoved', [e.alias])
        if (!e.onNode) this.go('contacts')
      } })
    }
    rows.push(back)
    return rows
  },

  addContact() {
    this.openKeyboard({ title: this.t('enterAddress'), mode: 'hex', text: '', maxBytes: 32,
      validate: text => HASH.test(text) ? null : this.t('hexCount', text.length),
      onDone: hash => this.editAlias(hash, '', true),
      back: () => this.go('contacts') })
  },

  editAlias(hash, current, fresh) {
    const ret = fresh ? 'contacts' : 'contact'
    this.openKeyboard({ title: this.t('enterAlias'), mode: textMode(current), text: current || '', maxBytes: ALIAS_MAX * 2,
      validate: text => aliasValid(text) ? null : this.t('aliasInvalid'),
      onDone: alias => {
        if (!setAlias(this.settings, hash, alias)) {
          this.kb.error = this.t('contactsFull')
          return
        }
        this.save()
        this.note('evAliasSaved', [alias])
        this.contactHash = hash
        this.go(ret)
      },
      back: () => this.go(ret) })
  },

  // ---- 0.7.0: main screen with the announce feed, chats, GPS, telemetry, journal --------
  aliasOf(hash) {
    const c = this.settings.contacts.find(x => x.hash === hash)
    return c ? c.alias : ''
  },

  // Trusted: a contact the user gave an alias (orange dots, the GPS icon in its chat).
  trusted(hash) {
    return !!this.aliasOf(hash)
  },

  labelFor(hash) {
    const alias = this.aliasOf(hash)
    if (alias) return alias
    const heard = this.sync.heard.find(h => h.hash === hash)
    if (heard && heard.name) return heard.name
    const known = this.contactState && this.contactState.node.find(c => c.hash === hash)
    return known && known.name ? known.name : hash.slice(0, 8) + '…'
  },

  unreadTrusted() {
    return this.chats.unreadTotal(this.settings.contacts.map(c => c.hash))
  },

  ago(unix) {
    if (!unix) return '—'
    const s = Math.max(0, Math.floor(Date.now() / 1000) - unix)
    if (s < 60) return this.t('agoNow')
    if (s < 3600) return this.t('agoMin', Math.floor(s / 60))
    if (s < 86400) return this.t('agoHour', Math.floor(s / 3600))
    return dateText(unix)
  },

  // 0.8.0: "Reticulim Watch". Not connected: a red R; connecting: a yellow R; connected:
  // all of it green, in every skin (decided 15 Dec 2026). The orange dot (unread from a
  // trusted contact) sits on the contacts icon.
  // 0.8.8 (the user's wish): the title shows the link's state instead of "Reticulim Watch":
  // "Connecting to the node" (yellow) and "Reading data" (green) with dots that come one by
  // one, "Online" (green), "Offline" / "No node" (red).
  headerState() {
    const state = this.link.state
    if (!this.settings.node) return { key: 'hdrNoNode', color: TITLE_RED, busy: false }
    if (['scanning', 'connecting', 'confirm', 'securing'].includes(state)) return { key: 'hdrConnecting', color: TITLE_YELLOW, busy: true }
    if (state !== 'online') return { key: 'hdrOffline', color: TITLE_RED, busy: false }
    // reading: the inbox sync or replies still awaited, shown at least READING_MS
    const now = Date.now()
    // (a reply that never comes ends the "reading" READING_WAIT_MS after the request)
    const waiting = this.link.waiting && this.link.waiting.length && now - (this.link.lastRequestAt || 0) < READING_WAIT_MS
    if (this.sync.syncing || waiting) this.readingUntil = now + READING_MS
    if (now < (this.readingUntil || 0)) return { key: 'hdrReading', color: TITLE_GREEN, busy: true }
    return { key: 'hdrOnline', color: TITLE_GREEN, busy: false }
  },

  headerTitle() {
    const h = this.headerState()
    const dots = h.busy ? '.'.repeat(this.dotPhase % 4) : ''
    // the size that fits the text with all three dots (once per text): the dots never cut
    const label = this.t(h.key)
    this.hdrFit = this.hdrFit || {}
    if (!this.hdrFit[label]) {
      const sizes = [HEADER_SIZE, HEADER_SIZE - 2, HEADER_SIZE - 3]
      this.hdrFit[label] = sizes.find(n => this.textWidth(label + (h.busy ? '...' : ''), n) <= 226) || sizes[2]
    }
    this.text('title', X, 94, 230, 46, label + dots, this.hdrFit[label], h.color)
    // the dots step while the state is busy; a paint draws the next text
    if (h.busy && !this.dotTimer && !this.closed) {
      this.dotTimer = setTimeout(() => {
        this.dotTimer = null
        this.dotPhase = (this.dotPhase + 1) % 4
        if (!this.closed && this.screen === 'main') this.headerTitle()
      }, DOT_MS)
    }
  },

  mainHeader() {
    const p = this.palette()
    this.headerTitle()
    // contacts: a head and shoulders of native shapes, so it follows the skin
    this.circle('peopleHead', 282, 109, 7, p.accent)
    this.put('peopleBody', ui.widget.FILL_RECT, { x: 270, y: 119, w: 24, h: 13, radius: 6, color: p.accent })
    if (this.unreadTrusted()) this.circle('unreadDot', 297, 104, 7, ORANGE)
    this.text('peopleTap', 252, 85, 60, 64, ' ', 18, p.accent, ui.align.CENTER_H, () => this.openContacts('main'))
    this.gear(342, 117)
    this.rect('rule', X, 146, W, 2, p.line)
  },

  // Width of a text on the screen (getTextLayout, API 2.0), else an estimate.
  textWidth(text, size) {
    try {
      if (typeof ui.getTextLayout === 'function') {
        const l = ui.getTextLayout(text, { text_size: size, text_width: 0, wrapped: 0 })
        if (l && l.width > 0) return Math.ceil(l.width)
      }
    } catch (_) {}
    return Math.round(size * 0.62 * text.length)
  },

  // "5 min ago · You: yes" or "2 h ago · test 3": the last message of a chat (the time
  // first, so a long text is cut, not the time).
  lastLine(hash) {
    const last = this.chats.last(hash)
    if (!last) return this.t('noMessages')
    return this.ago(last.time) + ' · ' + (last.dir === 'out' ? this.t('you') + ': ' : '') + last.text.replace(/\s+/g, ' ')
  },

  // 0.8.0 main screen: the trusted contacts (an alias on the watch; orange dot: unread),
  // unread first, then by their last message; below them strangers who wrote and are not
  // read yet (grey dot). Announces are under Contacts → Nearby; connecting is in Settings.
  mainRows() {
    const { t } = this
    const rows = []
    if (!this.settings.node) {
      rows.push(...this.infoRows('nonode', t('mainNoNode')))
      rows.push({ kind: 'button', id: 'pair', label: t('openPairing'), tap: () => this.go('pairing'), primary: true })
      rows.push({ kind: 'gap', id: 'gap0' })
    }
    const time = hash => { const l = this.chats.last(hash); return l ? l.time : 0 }
    const trusted = this.settings.contacts.slice().sort((a, b) =>
      (this.chats.unread(b.hash) ? 1 : 0) - (this.chats.unread(a.hash) ? 1 : 0) || time(b.hash) - time(a.hash) ||
      a.alias.localeCompare(b.alias))
    trusted.forEach((c, i) => {
      rows.push({ kind: 'feed', id: 'tc' + i, hash: c.hash, label: c.alias, sub: this.feedLine(c.hash),
        dot: this.chats.unread(c.hash) ? ORANGE : null, count: this.chats.unread(c.hash), tap: () => this.openChat(c.hash),
        hold: () => this.askClear(c.hash) })
    })
    const strangers = this.chats.chats().filter(h => !this.trusted(h) && this.chats.unread(h))
    strangers.forEach((hash, i) => {
      rows.push({ kind: 'feed', id: 'st' + i, hash, label: this.labelFor(hash),
        sub: t('wrote', this.chats.unread(hash)) + ' · ' + this.ago(time(hash)), dot: GREY, count: this.chats.unread(hash),
        tap: () => this.openChat(hash), hold: () => this.askClear(hash) })
    })
    if (!trusted.length && !strangers.length) rows.push(...this.infoRows('empty', t('noTrusted')))
    return rows
  },

  // Two lines (name, detail), a dot on the right, a rule below: contacts, chats, announces.
  // 0.8.8: an unread chat shows how many messages it has unread, in a badge of the dot's
  // colour (orange: trusted, grey: stranger); 99+ above 99.
  feedRow(r, y) {
    const p = this.palette()
    const z = n => this.z(n)
    const badge = r.dot && r.count ? (r.count > 99 ? '99+' : String(r.count)) : ''
    const bw = badge ? z(26) + (badge.length - 1) * z(9) : 0
    this.text(r.id + '_l', X, y, W - 14 - bw, z(30), short(r.label, this.chars(badge ? 22 : 26)), z(21), p.accent, ui.align.LEFT, r.tap, r.hold)
    this.text(r.id + '_s', X, y + z(30), W - 30, z(24), short(r.sub, this.chars(34)), z(16), p.dim, ui.align.LEFT, r.tap, r.hold)
    if (badge) {
      const h = z(26), bx = X + W - bw, by = y + z(9)
      this.put(r.id + '_dot', ui.widget.FILL_RECT, { x: bx, y: by, w: bw, h, radius: Math.floor(h / 2), color: r.dot })
      this.text(r.id + '_n', bx, by, bw, h, badge, z(16), 0x000000, ui.align.CENTER_H, r.tap, r.hold)
    } else if (r.dot) {
      this.circle(r.id + '_dot', X + W - 10, y + z(22), z(8), r.dot)
    }
    this.rect(r.id + '_sep', X, y + z(58), W, 1, p.line)
  },

  // 0.9.0: the last message, or the position when it came after it: "3 min ago · ◎ 1.2 km NE"
  feedLine(hash) {
    const pos = this.positions.get(hash)
    const last = this.chats.last(hash)
    if (!pos || (last && last.time > pos.at)) return this.lastLine(hash)
    const own = this.ownPosition()
    return this.ago(pos.at) + ' · ◎' + (own.error ? '' : ' ' + this.distanceText(own, pos))
  },

  // ---- 0.9.0: where a contact is, the radar, the own position ------------------------------
  // "1.2 km NE"
  distanceText(own, pos) {
    return formatDistance(distance(own, pos), this.t) + ' ' + this.t('dir_' + point(bearing(own, pos)))
  },

  whereLabel(hash) {
    const pos = this.positions.get(hash)
    const own = this.ownPosition()
    if (!pos) return this.t('whereOpen')
    return own.error ? this.t('whereBtnNoOwn', this.ago(pos.at)) : this.t('whereBtn', this.distanceText(own, pos), this.ago(pos.at))
  },

  // The node's GPS as a source: { ok } or { reason } (an i18n key).
  nodePosState() {
    const g = this.sync.gps || {}
    const fresh = typeof g.lat === 'number' && Date.now() - (g.at || 0) < OWN_FRESH_MS
    if (this.link.state !== 'online' && !fresh) return { reason: 'ownNodeOffline' }
    if (g.state === 'off') return { reason: 'ownNodeGpsOff' }
    if (g.state !== 'fix' || !fresh) return { reason: 'ownNodeNoFix' }
    return { ok: true }
  },

  // { lat, lon, alt, source, age (s) } or { error } (an i18n key), by the setting.
  ownPosition() {
    const now = Date.now()
    if (this.settings.posSource === 'watch') {
      const f = this.watchFix
      if (!this.settings.watchGps) return { error: 'ownWatchOff' }
      if (f && now - f.at < OWN_FRESH_MS) return { lat: f.lat, lon: f.lon, source: 'watch', age: (now - f.at) / 1000 }
      return { error: this.geo ? 'ownWatchSearching' : 'ownWatchIdle' }
    }
    const state = this.nodePosState()
    if (!state.ok) return { error: state.reason }
    const g = this.sync.gps
    return { lat: g.lat, lon: g.lon, alt: g.alt, source: 'node', age: (now - g.at) / 1000 }
  },

  openWhere(hash, from) {
    this.whereHash = hash
    this.whereReturn = from || (this.screen === 'where' ? this.whereReturn : this.screen)
    this.go('where')
    if (this.link.state === 'online') this.sync.loadPosition(hash)
  },

  openRadar(from) {
    this.radarReturn = from || this.screen
    this.go('radar')
  },

  // Compass, and the own position while "Where" or the radar is open: the watch's GPS runs
  // only then (it costs battery), the node's is asked every OWN_POLL_MS.
  startSensors() {
    let sensor = null
    try { sensor = require('@zos/sensor') || null } catch (_) {}
    if (!this.compass && sensor && typeof sensor.Compass === 'function') {
      try {
        this.compass = new sensor.Compass()
        this.compassCb = () => this.headingChanged()
        this.compass.onChange(this.compassCb)
        this.compass.start()
        this.headingChanged()
      } catch (_) { this.compass = null }
    }
    if (this.settings.posSource === 'watch' && this.settings.watchGps) {
      if (!this.geo && sensor && typeof sensor.Geolocation === 'function') {
        try {
          this.geo = new sensor.Geolocation()
          this.geoCb = () => this.watchGpsChanged()
          this.geo.start()
          this.geo.onChange(this.geoCb)
          this.watchGpsChanged()
        } catch (_) { this.geo = null }
      }
    } else {
      this.stopWatchGps()
      if (this.settings.posSource !== 'watch') this.ownPoll()
    }
  },

  // 0.9.1: the app switches the watch's GPS on itself (on "Where" and the radar); this
  // switch, on those screens, keeps it off until switched on again (kept in the settings).
  setWatchGps(on) {
    this.settings.watchGps = on
    this.save()
    if (on) this.startSensors()
    else {
      this.stopWatchGps()
      this.watchFix = null
    }
  },

  watchGpsRow() {
    const on = this.settings.watchGps
    return { kind: 'button', id: 'wgps', label: this.t(on ? 'watchGpsStop' : 'watchGpsStart'), primary: !on,
      tap: () => this.setWatchGps(!on) }
  },

  stopSensors() {
    if (this.compass) {
      try { this.compass.offChange(this.compassCb) } catch (_) {}
      try { this.compass.stop() } catch (_) {}
      this.compass = null
    }
    this.heading = null
    this.stopWatchGps()
    if (this.ownTimer) clearTimeout(this.ownTimer)
    this.ownTimer = null
  },

  stopWatchGps() {
    if (!this.geo) return
    try { this.geo.offChange(this.geoCb) } catch (_) {}
    try { this.geo.stop() } catch (_) {}
    this.geo = null
  },

  ownPoll() {
    if (this.ownTimer) clearTimeout(this.ownTimer)
    this.ownTimer = setTimeout(() => {
      this.ownTimer = null
      if (this.closed || (this.screen !== 'where' && this.screen !== 'radar')) return
      if (this.link.state === 'online' && this.sync.gps.state !== 'off') this.sync.refreshGps()
      this.ownPoll()
    }, OWN_POLL_MS)
  },

  headingChanged() {
    let angle = null
    try {
      if (this.compass && this.compass.getStatus()) {
        const v = this.compass.getDirectionAngle()
        if (typeof v === 'number' && Number.isFinite(v)) angle = normalize(v)
      }
    } catch (_) {}
    if (angle === null) {
      if (this.heading !== null) { this.heading = null; this.schedule() }
      return
    }
    if (this.heading !== null && Math.abs(signedAngle(angle - this.heading)) < HEADING_STEP) return
    this.heading = angle
    this.schedule()
  },

  watchGpsChanged() {
    try {
      if (!this.geo || this.geo.getStatus() !== 'A') return
      const lat = this.geo.getLatitude(), lon = this.geo.getLongitude()
      if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return
      this.watchFix = { lat, lon, at: Date.now() }
      this.schedule()
    } catch (_) {}
  },

  askPosition(hash) {
    this.askState[hash] = { at: Date.now(), error: null, sending: true }
    this.sync.askPosition(hash, error => {
      this.askState[hash] = { at: Date.now(), error, sending: false }
      this.schedule()
    })
  },

  ownLine(own) {
    const { t } = this
    if (own.error) return { text: t('whereNoOwn', t(own.error)), color: WARN }
    return { text: t('ownFrom', t(own.source === 'watch' ? 'posWatch' : 'posNode'), this.duration(Math.round(own.age))) }
  },

  whereRows() {
    const { t } = this
    const p = this.palette()
    const hash = this.whereHash
    const pos = hash ? this.positions.get(hash) : null
    const own = this.ownPosition()
    const rows = [{ kind: 'where', id: 'wh', h: 300, pos, own }]
    const o = this.ownLine(own)
    rows.push(...this.infoRows('own', o.text, o.color || p.dim))
    if (pos && !own.error && this.heading === null) rows.push(...this.infoRows('cmp', t('compassOff'), p.dim))
    const asked = hash ? this.askState[hash] : null
    const ask = asked && Date.now() - asked.at < ASK_SHOW_MS ? asked : null // the answer comes as !LOC
    if (ask && ask.sending) rows.push(...this.infoRows('ask', t('askSending'), p.text))
    else if (ask && ask.error) rows.push(...this.infoRows('ask', t('askFailed', ask.error === 'link' ? t('notOnline') : ask.error), WARN))
    else if (ask) rows.push(...this.infoRows('ask', t('askSent'), p.dim))
    rows.push({ kind: 'gap', id: 'gap' })
    if (hash) rows.push({ kind: 'button', id: 'ask', label: t('askPos'), primary: !pos, tap: () => this.askPosition(hash) })
    if (this.settings.posSource === 'watch') rows.push(this.watchGpsRow())
    if (own.error) rows.push({ kind: 'button', id: 'src', label: t('posSource'), tap: () => this.go('posSource') })
    rows.push({ kind: 'button', id: 'radar', label: t('radar'), tap: () => this.openRadar('where') })
    rows.push({ kind: 'button', id: 'back', label: t('back'), tap: () => this.back() })
    return rows
  },

  // The arrow to the contact: north up without a compass (the "N" mark at the top), with it
  // the arrow points where to go as the watch is held (the "N" mark turns with the ring).
  whereRow(r, y) {
    const { t } = this
    const p = this.palette()
    const { pos, own } = r
    const cx = 195, cy = y + 150, ring = 74
    let head = t('whereNoPeer'), sub = '', sub2 = ''
    let angle = null
    if (pos) {
      const age = Math.floor(Date.now() / 1000) - pos.at
      sub = (pos.acc ? '±' + formatDistance(pos.acc, t) + ' · ' : '') + this.ago(pos.at)
      const extra = []
      if (!own.error && typeof own.alt === 'number' && typeof pos.alt === 'number' && pos.alt) {
        const d = Math.round(pos.alt - own.alt)
        extra.push(t('whereAlt', (d > 0 ? '+' : '') + t('distM', String(d))))
      }
      if (pos.speed >= 1) extra.push(t('whereSpeed', String(Math.round(pos.speed))))
      sub2 = extra.join(' · ')
      if (own.error) head = t('whereNoOwnShort')
      else {
        const b = bearing(own, pos)
        head = this.distanceText(own, pos)
        angle = Math.round(normalize(b - (this.heading === null ? 0 : this.heading)))
        r.stale = age > STALE_S
      }
    }
    this.text(r.id + '_head', X, y, W, 44, head, 30, pos ? p.accent : p.text, ui.align.CENTER_H)
    this.circle(r.id + '_ring', cx, cy, ring + 3, p.line)
    this.circle(r.id + '_disc', cx, cy, ring - 1, 0x000000)
    const north = this.heading === null ? 0 : -this.heading
    const nx = cx + Math.round((ring + 16) * Math.sin(north * Math.PI / 180))
    const ny = cy - Math.round((ring + 16) * Math.cos(north * Math.PI / 180))
    this.text(r.id + '_n', nx - 20, ny - 14, 40, 28, t('dir_N'), 18, this.heading === null ? p.dim : WARN, ui.align.CENTER_H)
    if (angle !== null && ui.widget.IMG !== undefined) {
      const skin = SKINS[this.settings.skin] ? this.settings.skin : 'green'
      this.put(r.id + '_arrow_' + (r.stale ? 'grey' : skin), ui.widget.IMG, { x: cx - ARROW / 2, y: cy - ARROW / 2,
        w: ARROW, h: ARROW, center_x: ARROW / 2, center_y: ARROW / 2, angle, src: 'arrow-' + (r.stale ? 'grey' : skin) + '.png' })
    } else if (angle === null) {
      this.circle(r.id + '_dot', cx, cy, 6, p.dim)
    }
    if (sub) this.text(r.id + '_sub', X, y + 240, W, 28, short(sub, this.chars(34)), 18, p.dim, ui.align.CENTER_H)
    if (sub2) this.text(r.id + '_sub2', X, y + 266, W, 28, short(sub2, this.chars(34)), 18, p.dim, ui.align.CENTER_H)
  },

  radarRows() {
    const { t } = this
    const p = this.palette()
    const own = this.ownPosition()
    const all = this.positions.all()
    const rows = [{ kind: 'radar', id: 'rd', h: 300, own, all }]
    const o = this.ownLine(own)
    rows.push(...this.infoRows('own', o.text, o.color || p.dim))
    if (!own.error && this.heading === null) rows.push(...this.infoRows('cmp', t('compassOff'), p.dim))
    if (!all.length) rows.push(...this.infoRows('empty', t('radarEmpty'), p.text))
    all.forEach((pos, i) => {
      const sub = (own.error ? '' : this.distanceText(own, pos) + ' · ') + this.ago(pos.at)
      rows.push({ kind: 'feed', id: 'rp' + i, hash: pos.hash, label: this.labelFor(pos.hash), sub,
        dot: this.trusted(pos.hash) ? ORANGE : GREY, tap: () => this.openWhere(pos.hash, 'radar') })
    })
    if (this.settings.posSource === 'watch') rows.push(this.watchGpsRow())
    if (own.error) rows.push({ kind: 'button', id: 'src', label: t('posSource'), tap: () => this.go('posSource') })
    rows.push({ kind: 'gap', id: 'gap' }, { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() })
    return rows
  },

  // Rings around the user, the contacts as dots by distance and direction (heading up with
  // the compass, north up without); the outer ring's distance below it.
  radarRow(r, y) {
    const { t } = this
    const p = this.palette()
    const cx = 195, cy = y + 140, R = 120
    for (const [i, k] of [[0, 1], [1, 2 / 3], [2, 1 / 3]]) {
      this.circle(r.id + '_ring' + i, cx, cy, Math.round(R * k) + 1, p.line)
      this.circle(r.id + '_hole' + i, cx, cy, Math.round(R * k) - 1, 0x000000)
    }
    const turn = this.heading === null ? 0 : this.heading
    const north = -turn * Math.PI / 180
    this.text(r.id + '_n', cx - 20 + Math.round((R + 14) * Math.sin(north)), cy - 14 - Math.round((R + 14) * Math.cos(north)),
      40, 28, t('dir_N'), 18, this.heading === null ? p.dim : WARN, ui.align.CENTER_H)
    this.circle(r.id + '_me', cx, cy, 6, p.accent)
    const own = r.own
    if (own.error) {
      this.text(r.id + '_scale', X, y + 270, W, 28, t('whereNoOwnShort'), 18, p.dim, ui.align.CENTER_H)
      return
    }
    const shown = r.all.map(pos => ({ pos, d: distance(own, pos), b: bearing(own, pos) }))
    const radius = niceRadius(Math.max(1, ...shown.map(s => s.d)))
    this.text(r.id + '_scale', X, y + 270, W, 28, t('radarScale', formatDistance(radius, t)), 18, p.dim, ui.align.CENTER_H)
    shown.forEach((s, i) => {
      const a = (s.b - turn) * Math.PI / 180
      const k = Math.min(1, s.d / radius) * R
      const x = cx + Math.round(k * Math.sin(a)), dy = cy - Math.round(k * Math.cos(a))
      const open = () => this.openWhere(s.pos.hash, 'radar')
      const stale = Math.floor(Date.now() / 1000) - s.pos.at > STALE_S
      this.put(r.id + '_dot' + i, ui.widget.CIRCLE, { center_x: x, center_y: dy, radius: 9,
        color: stale ? GREY : this.trusted(s.pos.hash) ? ORANGE : p.text }, undefined, open)
      this.text(r.id + '_lbl' + i, x + 11, dy - 14, 110, 28, short(this.labelFor(s.pos.hash), 7), 16, p.text, ui.align.LEFT, open)
    })
  },

  posSourceRows() {
    const { t } = this
    const p = this.palette()
    const src = this.settings.posSource
    const pick = value => () => {
      this.settings.posSource = value
      this.save()
      this.go('posSource')
    }
    const node = this.nodePosState()
    const rows = [...this.infoRows('note', t('posSourceNote'), p.text), { kind: 'gap', id: 'gap0' }]
    if (node.ok) {
      rows.push({ kind: 'button', id: 'node', label: (src === 'node' ? '• ' : '') + t('posNode'), primary: src === 'node', tap: pick('node') })
    } else {
      rows.push(...this.infoRows('nodeNo', t('posNodeNo', t(node.reason)), src === 'node' ? WARN : p.dim))
    }
    rows.push({ kind: 'button', id: 'watch', label: (src === 'watch' ? '• ' : '') + t('posWatch'), primary: src === 'watch', tap: pick('watch') })
    rows.push(...this.infoRows('warn', t('posWatchWarn'), ORANGE))
    rows.push({ kind: 'gap', id: 'gap' }, { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() })
    return rows
  },

  // ---- 0.9.1: a long press on a chat of the main screen: clear its history ----------------
  askClear(hash) {
    this.clearHash = hash
    this.clearReturn = this.screen === 'clearAsk' ? this.clearReturn : this.screen
    this.tick()
    this.go('clearAsk')
  },

  clearRows() {
    const { t } = this
    const p = this.palette()
    const hash = this.clearHash
    const count = hash ? this.chats.messages(hash).length : 0
    return [...this.infoRows('q', t('clearQuestion', this.labelFor(hash)), p.text),
      ...this.infoRows('n', t('clearNote', count), p.dim), { kind: 'gap', id: 'gap' },
      { kind: 'button', id: 'clear', label: t('clearDo'), primary: true, tap: () => this.clearChat(hash) },
      { kind: 'button', id: 'stay', label: t('cancel'), tap: () => this.back() }]
  },

  // Only the watch's copy: the node keeps no read messages; the alias, the position and
  // messages still queued on the node stay (their delivery is no longer followed).
  clearChat(hash) {
    if (!hash) return this.back()
    const label = this.labelFor(hash)
    this.voiceOutbox.removeChat(hash) // 0.12.0: its recordings too
    this.chats.remove(hash)
    this.wrapCache.clear()
    this.expanded = new Set()
    this.note('evCleared', [label])
    this.go(this.clearReturn || 'main')
  },

  // A short buzz for a long press (a light scene if the watch has one, else none).
  tick() {
    try {
      const sensor = require('@zos/sensor')
      if (!sensor || !sensor.Vibrator || sensor.VIBRATOR_SCENE_SHORT_LIGHT === undefined) return
      if (!this.vibrator) this.vibrator = new sensor.Vibrator()
      this.vibrator.start({ mode: sensor.VIBRATOR_SCENE_SHORT_LIGHT })
    } catch (_) {}
  },

  // ---- 0.10.0: voice step 0, the lab: the watch's recording, its sending, what it plays ----
  openLab() {
    if (!this.lab) this.lab = { state: 'idle', size: this.labFileSize(), seconds: 0, sent: 0, total: 0, info: '', play: '' }
    this.go('voiceLab')
  },

  // The Recorder writes data://voice-test.opus; @zos/fs paths are relative to the data
  // directory (tried with the prefix too, should the watch want it).
  labFileSize() {
    for (const path of [VOICE_FILE, 'data://' + VOICE_FILE]) {
      try {
        const fs = require('@zos/fs')
        const st = fs && fs.statSync ? fs.statSync({ path }) : null
        if (st && st.size > 0) return st.size
      } catch (_) {}
    }
    const bytes = this.labBytes()
    return bytes ? bytes.length : 0
  },

  labBytes() {
    for (const path of [VOICE_FILE, 'data://' + VOICE_FILE]) {
      try {
        const data = readFileSync({ path })
        if (data instanceof ArrayBuffer && data.byteLength) return new Uint8Array(data)
        if (data && data.buffer instanceof ArrayBuffer && data.byteLength) return new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength)
      } catch (_) {}
    }
    return null
  },

  // The recorder, or a text saying what is missing (0.10.1: the first test only said "no
  // recorder"); an exception (a missing permission) comes up to labRecord.
  labRecorder() {
    if (this.recorder) return this.recorder
    const media = require('@zos/media')
    if (!media || typeof media.create !== 'function') return 'no @zos/media'
    if (!media.id || media.id.RECORDER === undefined) return 'no id.RECORDER'
    if (!media.codec || media.codec.OPUS === undefined) return 'no codec.OPUS'
    const r = media.create(media.id.RECORDER)
    if (!r) return 'create(RECORDER) gave nothing'
    this.recorder = r
    if (r.event) {
      // 0.12.0: one Recorder for the lab and the chats: its events go to whoever started it
      // (recSession: { onStart(ok), onStop() })
      r.addEventListener(r.event.START, ok => {
        const s = this.recSession
        if (s && s.onStart) s.onStart(ok)
      })
      r.addEventListener(r.event.STOP, () => {
        const s = this.recSession
        if (s && s.onStop) s.onStop()
      })
    }
    return r
  },

  // 0.10.2: the 10 s count from START: the first recording held 7.3 s for a timer that said 10
  labStarted(ok) {
    if (ok === false) return this.labFail('start')
    const lab = this.lab
    if (lab && lab.state === 'recording' && !lab.startedEvent) {
      lab.startedEvent = true
      lab.startDelay = (Date.now() - lab.pressed) / 1000
      lab.started = Date.now()
    }
  },

  labFail(why) {
    if (this.labTimer) clearTimeout(this.labTimer)
    this.labTimer = null
    this.lab.state = 'error'
    this.lab.info = this.t('labError', why)
    this.schedule()
  },

  // 0.10.1: the microphone permission first (asked once if the watch wants to ask)
  withMic(then) {
    let called = false
    const go = () => {
      if (called) return
      called = true
      then()
    }
    try {
      const granted = typeof app.queryPermission === 'function' ? app.queryPermission({ permissions: [MIC_PERMISSION] }) : null
      if (Array.isArray(granted) && granted[0] === 2) return go()
      if (typeof app.requestPermission === 'function') {
        const r = app.requestPermission({ permissions: [MIC_PERMISSION], callback: () => go() })
        if (r === 1 || r === 2) go() // nothing to ask, or granted: at once; 0: the answer comes to the callback
        return
      }
    } catch (_) {}
    go()
  },

  labRecord() {
    this.withMic(() => this.labStart())
  },

  labStart() {
    const lab = this.lab
    let r = null, media = null
    try {
      media = require('@zos/media')
      r = this.labRecorder()
    } catch (err) { return this.labFail(String(err && err.message || err)) }
    if (typeof r === 'string') return this.labFail(r)
    // 22 Dec 2026: the Recorder writes over the old file without cutting it, so a shorter
    // recording kept the end of a longer one (two recordings of 27912 bytes ended with the
    // same 192 bytes as one of 21 Dec). The old file goes first.
    lab.removed = false
    for (const path of [VOICE_FILE, 'data://' + VOICE_FILE]) {
      try {
        const fs = require('@zos/fs')
        if (fs && fs.rmSync && fs.rmSync({ path }) === 0) lab.removed = true
      } catch (_) {}
    }
    this.recSession = { onStart: ok => this.labStarted(ok), onStop: () => this.labStopped() }
    try {
      r.setFormat(media.codec.OPUS, { target_file: 'data://' + VOICE_FILE })
      lab.state = 'recording'
      lab.pressed = lab.started = Date.now()
      lab.startedEvent = false
      lab.startDelay = null
      lab.stopHandled = false
      r.start()
    } catch (err) { return this.labFail(String(err && err.message || err)) }
    if (lab.state !== 'recording') return
    this.holdForReading()
    const tick = () => {
      this.labTimer = setTimeout(() => {
        this.labTimer = null
        if (lab.state !== 'recording') return
        if (Date.now() - lab.started >= VOICE_MAX_S * 1000) return this.labStop()
        this.schedule()
        tick()
      }, 1000)
    }
    tick()
    this.schedule()
  },

  labStop() {
    const lab = this.lab
    if (lab.state !== 'recording') return
    if (this.labTimer) clearTimeout(this.labTimer)
    this.labTimer = null
    lab.seconds = Math.min(VOICE_MAX_S, (Date.now() - lab.started) / 1000)
    lab.state = 'stopping'
    try { this.recorder.stop() } catch (_) {}
    // the file is complete once STOP came; should it not come, look a little later
    setTimeout(() => this.labStopped(), 800)
  },

  labStopped() {
    const lab = this.lab
    if (!lab || lab.stopHandled || (lab.state !== 'stopping' && lab.state !== 'recording')) return
    if (lab.state === 'recording') lab.seconds = Math.min(VOICE_MAX_S, (Date.now() - lab.started) / 1000)
    lab.stopHandled = true
    lab.size = this.labFileSize()
    // the length of the sound itself, from its packets (the timer may differ)
    const bytes = lab.size ? this.labBytes() : null
    const length = bytes ? recordingLength(bytes) : null
    if (length) lab.seconds = length.seconds
    lab.state = lab.size ? 'recorded' : 'error'
    lab.info = lab.size ? '' : this.t('labError', 'empty file')
    this.note('evLabRecorded', [lab.size, lab.seconds.toFixed(1), lab.startDelay === null ? '?' : lab.startDelay.toFixed(1)])
    this.schedule()
  },

  // 0.11.0: in binary (VOICE BIN) with the write size of this link; a node without VOICE
  // BIN (older firmware) gets the text pieces of 0.10. 0.11.2: as one stream, checked only
  // by the CRC at the end (the user's wish: a failed recording is simply sent again or
  // recorded anew). 0.11.4: its writes go the way the Bluetooth test found (link.fast).
  labSend() {
    const lab = this.lab
    const bytes = this.labBytes()
    if (!bytes || !bytes.length) return this.labFail('no file')
    lab.state = 'sending'
    lab.sent = 0
    lab.total = bytes.length
    this.holdForReading()
    const progress = (sent, total) => {
      lab.sent = sent
      lab.total = total
      this.holdForReading() // the screen stays on while it goes
      this.schedule()
    }
    const finished = binary => (error, result) => {
      if (error === 'old' && binary) return sendFile(this.link, bytes, progress, finished(false))
      if (error) {
        this.note('evLabFailed', [error === 'link' ? this.t('notOnline') : error])
        return this.labFail(error === 'link' ? this.t('notOnline') : error)
      }
      lab.state = 'sent'
      lab.ms = result.ms
      const args = [result.size, (result.ms / 1000).toFixed(1), (result.size / 1024 / (result.ms / 1000)).toFixed(2), result.crc]
      const mode = binary ? this.t('labStream', result.chunk, this.fastName(result.fast)) : this.t('labText')
      lab.info = this.t('labSent', ...args) + ' · ' + mode
      this.note('evLabSent', args) // 0.10.2: kept in the journal (the first figures were lost)
      this.note('evLabMode', [mode])
      this.schedule()
    }
    sendFileStream(this.link, bytes, progress, finished(true))
    this.schedule()
  },

  // 0.11.0: which RX write sizes reach the node whole on this link; the largest is kept
  // (settings.bleWrite) and used from now on, as far as the link's MTU allows (bleOnline).
  // 0.11.4: then the writes without an answer (Write Commands, probeFast): the way that went
  // through fastest is kept (settings.bleFast) for binary transfers. (0.11.2 tried several
  // Write Requests at once: the watch drops them.)
  labBle() {
    const lab = this.lab
    lab.ble = { state: 'testing' }
    this.holdForReading()
    probeWrites(this.link, (result, error) => {
      if (!result) {
        lab.ble = { state: 'error', error: error === 'old' ? this.t('labBleOld') : error === 'link' ? this.t('notOnline') : error }
        return this.schedule()
      }
      lab.ble = { state: 'fast', ...result }
      this.settings.bleWrite = result.best
      this.link.chunk = result.best
      this.save()
      const sizes = result.results.map(r => r.size + (r.ok ? ' ok ' + r.ms + ' ms' : ' no')).join(', ')
      this.note('evBleTest', [result.mtu, result.interval, sizes, result.best])
      this.schedule()
      probeFast(this.link, (fast, error) => {
        this.holdForReading()
        if (!fast) {
          lab.ble = { ...lab.ble, state: 'done', fastError: error === 'old' ? this.t('labBleOld') : error === 'link' ? this.t('notOnline') : error }
          return this.schedule()
        }
        lab.ble = { ...lab.ble, state: 'done', fast }
        this.settings.bleFast = fast.best
        this.save()
        const runs = fast.runs.map(r => (r.mode || 'req') + (r.ok ? ' ok ' + r.ms + ' ms ' + rate(fast.size, r.ms) + ' KB/s' : ' no: ' + r.error)).join(', ')
        this.note('evFastTest', [fast.size, this.fastSingle(fast), runs, this.fastName(fast.best)])
        this.schedule()
      })
    })
    this.schedule()
  },

  // A new link (0.11.0): writes as large as the Bluetooth test allowed, if this link's MTU
  // (the node's BLE reply) takes them; 20 otherwise (link.mjs starts every link with 20).
  // 0.11.4: and the way of writing the test found (link.mjs starts every link with '').
  bleOnline() {
    // 0.12.0: not tested yet (a fresh install): Write Commands if the watch has them, and
    // writes as large as the MTU allows; a failure falls back by itself (link.mjs)
    const canCommand = this.link.canCommand()
    this.link.fast = bleChoice(this.settings, canCommand).fast
    if ((this.settings.bleWrite || 244) <= 20) return
    this.link.request('BLE', line => {
      const m = /^BLE connected=\d mtu=(\d+)/.exec(line || '')
      if (!m) return
      const size = bleChoice(this.settings, canCommand, Number(m[1])).chunk
      if (size > 20) this.link.chunk = size
      this.note('evBleChunk', [this.link.chunk, Number(m[1])])
    })
  },

  // 0.11.4: the way of writing, for people: '' with an answer, 'c4' without ×4, 'b8' burst 8
  fastName(code) {
    const m = /^([cb])(\d+)$/.exec(code || '')
    if (!m) return this.t('fastOff')
    return this.t(m[1] === 'c' ? 'fastCounted' : 'fastBurst', m[2])
  },

  // What the one Write Command did (the second step of the test)
  fastSingle(fast) {
    if (!fast.exists) return this.t('labFastNone')
    if (!fast.single) return '' // the first stream (with an answer) did not go through
    return this.t('labFastSingle', this.t(fast.single.delivered ? 'labFastArrived' : 'labFastLost'),
      this.t(fast.single.completes ? 'labFastYes' : 'labFastNo'), fast.single.reply || '—')
  },

  // A test sound; copy: first copied from the assets into the data directory (the way a
  // file from the node would come) and played from there.
  labPlay(label, file, copy = false) {
    let src = file
    if (copy) {
      try {
        const fs = require('@zos/fs')
        const st = fs.statAssetsSync({ path: file })
        const fd = fs.openAssetsSync({ path: file })
        const buffer = new ArrayBuffer(st.size)
        fs.readSync({ fd, buffer, options: { offset: 0, length: st.size, position: 0 } })
        fs.closeSync({ fd })
        writeFileSync({ path: LAB_COPY, data: buffer })
        src = 'data://' + LAB_COPY
      } catch (err) {
        this.lab.play = this.t('labPlayFail', label, 'copy: ' + String(err && err.message || err))
        return this.schedule()
      }
    }
    this.playFile(src, (key, arg) => {
      this.lab.play = this.t({ preparing: 'labPrep', playing: 'labPlaying', done: 'labPlayed', fail: 'labPlayFail' }[key], label, arg)
      this.schedule()
    })
  },

  labRows() {
    const { t } = this
    const p = this.palette()
    const lab = this.lab
    const online = this.link.state === 'online'
    let status = lab.info
    if (lab.state === 'recording') status = t('labRecording', Math.min(VOICE_MAX_S, Math.floor((Date.now() - lab.started) / 1000)), VOICE_MAX_S)
    else if (lab.state === 'stopping') status = t('labStopping')
    else if (lab.state === 'sending') status = t('labSending', lab.sent, lab.total)
    else if (!status) {
      status = !lab.size ? t('labIdle') : lab.startDelay === null || lab.startDelay === undefined
        ? t('labRecorded', lab.size, lab.seconds ? lab.seconds.toFixed(1) : '?')
        : t('labRecordedDelay', lab.size, lab.seconds.toFixed(1), lab.startDelay.toFixed(1))
    }
    const rows = [...this.infoRows('intro', t('labIntro'), p.dim),
      ...this.infoRows('st', status, lab.state === 'error' ? WARN : lab.state === 'recording' ? ORANGE : p.text)]
    const busy = lab.state === 'sending' || lab.state === 'stopping'
    // 0.11.2: the Bluetooth test sends its own streams: no recording goes meanwhile
    const testing = !!lab.ble && (lab.ble.state === 'testing' || lab.ble.state === 'fast')
    if (lab.state === 'recording') rows.push({ kind: 'button', id: 'rec', label: t('labStop'), primary: true, tap: () => this.labStop() })
    else if (!busy) rows.push({ kind: 'button', id: 'rec', label: t('labRecord', VOICE_MAX_S), primary: !lab.size, tap: () => this.labRecord() })
    if (lab.size && !busy && lab.state !== 'recording') {
      rows.push({ kind: 'button', id: 'playRec', label: t('labPlayRec'), tap: () => this.labPlay(t('labRecordingName'), 'data://' + VOICE_FILE) })
      if (online && !testing) rows.push({ kind: 'button', id: 'send', label: t('labSend'), primary: true, tap: () => this.labSend() })
      else if (online) rows.push(...this.infoRows('wait', t('labBleTesting'), p.dim))
      else rows.push(...this.infoRows('off', t('notOnline'), p.dim))
    }
    // 0.11.0: the Bluetooth test (write sizes) and what it found
    rows.push({ kind: 'gap', id: 'gapBle' }, { kind: 'title', id: 'bleTitle', text: t('labBleTitle') })
    const ble = lab.ble
    let bleText = t('labBleNow', this.link.chunk, this.settings.bleWrite || t('bleAuto'), this.fastName(this.link.fast))
    const fastTexts = []
    if (ble && ble.state === 'testing') bleText = t('labBleTesting')
    else if (ble && ble.state === 'error') bleText = t('labError', ble.error)
    else if (ble && (ble.state === 'fast' || ble.state === 'done')) {
      bleText = t('labBleResult', ble.mtu, ble.interval, ble.results.map(r => r.size + (r.ok ? ' ✓' : ' ✗')).join(' · '), ble.best)
      // 0.11.4: the writes without an answer, KB/s for each way tried
      if (ble.state === 'fast') fastTexts.push(t('labFastTesting'))
      else if (ble.fastError) fastTexts.push(t('labFastFail', ble.fastError))
      else if (ble.fast) {
        if (this.fastSingle(ble.fast)) fastTexts.push(this.fastSingle(ble.fast))
        fastTexts.push(t('labFastResult', ble.fast.runs.map(r => this.fastName(r.mode) + ' ' +
          (r.ok ? rate(ble.fast.size, r.ms) + ' ✓' : '✗ ' + r.error)).join(' · '), this.fastName(ble.fast.best)))
      }
    }
    rows.push(...this.infoRows('ble', bleText, ble && ble.state === 'error' ? WARN : p.text))
    // whole paragraphs, wrapped by the watch (0.11.3: rows of 32 characters cut them)
    fastTexts.forEach((text, i) => rows.push(this.paraRow('fast' + i, text, ble.fastError ? WARN : p.text)))
    if (online && !busy && !testing) rows.push({ kind: 'button', id: 'bleTest', label: t('labBleTest'), tap: () => this.labBle() })
    rows.push({ kind: 'gap', id: 'gap0' }, { kind: 'title', id: 'fmt', text: t('labFormats') })
    if (lab.play) rows.push(...this.infoRows('play', lab.play, p.dim)) // what the last play did
    LAB_SOUNDS.forEach(([label, file], i) => rows.push({ kind: 'button', id: 'snd' + i, label, tap: () => this.labPlay(label, file) }))
    rows.push({ kind: 'button', id: 'copy', label: t('labCopy'), tap: () => this.labPlay(t('labCopy'), 'voice-mp3-16k.mp3', true) })
    rows.push({ kind: 'gap', id: 'gap' }, { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() })
    return rows
  },

  // ---- chat ------------------------------------------------------------------------------
  openChat(hash) {
    if (this.screen !== 'contact' && this.screen !== 'keyboard' && this.screen !== 'gps' && this.screen !== 'gpsSend') {
      this.chatReturn = this.screen === 'contacts' ? 'contacts' : 'main'
    }
    this.chatHash = hash
    this.chatLimit = CHAT_PAGE
    this.expanded = new Set()
    this.chats.markRead(hash)
    this.go('chat')
    this.scrollToEnd()
    if (this.trusted(hash) && this.link.state === 'online') this.sync.refreshGps()
  },

  // The newest messages are at the bottom of a chat.
  // The last message above the Reply button: scroll so that the bottom of the rows shows.
  scrollToEnd() {
    const rows = this.rowsFor('chat')
    const viewH = this.view ? this.viewBottom() - VIEW_TOP : this.viewBottom() - ROWS_TOP
    const end = this.rowsHeight(rows) + 20 + (this.view ? ROWS_TOP - VIEW_TOP : 0)
    if (end > viewH) this.scrollRows(end - viewH)
  },

  gpsColor() {
    const state = this.sync.gps.state
    return state === 'fix' ? GREEN : state === 'search' ? BLUE : GREY
  },

  chatHeader() {
    const p = this.palette()
    const trusted = this.trusted(this.chatHash)
    // 0.8.1: the name no longer opens the card (it was hit by accident while scrolling)
    this.text('title', X, 94, trusted ? 270 : W, 46, short(this.labelFor(this.chatHash), trusted ? 14 : 18), 31, p.accent)
    if (trusted) {
      this.circle('gpsIcon', 342, 117, 17, this.gpsColor())
      this.text('gpsIconLabel', 318, 100, 48, 34, 'GPS', 13, 0x000000, ui.align.CENTER_H, () => this.openGps('chat'))
    }
    this.rect('rule', X, 146, W, 2, p.line)
  },

  chatRows() {
    const { t } = this
    const hash = this.chatHash
    const rows = []
    if (!hash) return rows
    if (this.chats.unread(hash)) this.chats.markRead(hash) // a message came in while it is open
    const all = this.chats.messages(hash)
    const shown = all.slice(-this.chatLimit)
    if (all.length > shown.length) {
      rows.push({ kind: 'button', id: 'earlier', label: t('earlier', all.length - shown.length),
        tap: () => { this.chatLimit += CHAT_PAGE } })
    }
    if (!all.length) rows.push({ kind: 'info', id: 'noMessages', text: t('noMessages') })
    const z = n => this.z(n)
    shown.forEach(m => {
      if (m.kind === 'voice') { // 0.12.0: one line, a tap plays it; a failed one has "Retry"
        const text = this.voiceBubbleText(m)
        const textH = this.textHeight('v' + m.id, text, 1)
        rows.push({ kind: 'msg', id: 'm' + m.id, message: m, text, textH, open: false, h: z(14) + textH + z(26), more: null,
          tap: () => this.voiceToggle(m) })
        if (m.state === 'failed' && !m.gone) {
          rows.push({ kind: 'button', id: 'retry' + m.id, label: t('voiceRetry'), tap: () => this.voiceOutbox.retry(hash, m.id) })
        }
        return
      }
      const lines = this.wrapped(m)
      // 0.8.1: a long message: its first lines, the last ending in "…"; the filled corner at
      // the bottom right shows it whole and folds it again
      const long = lines.length > BUBBLE_LINES
      const open = long && this.expanded.has(m.id)
      const shownLines = !long || open ? lines : [...lines.slice(0, BUBBLE_LINES - 1), lines[BUBBLE_LINES - 1] + '…']
      const text = shownLines.join('\n')
      const textH = this.textHeight(m.id + (open ? '+' : '-'), text, shownLines.length)
      // ids by message (0.8.2): "Earlier" adds rows at the top without touching the others
      rows.push({ kind: 'msg', id: 'm' + m.id, message: m, text, textH, open, h: z(14) + textH + z(26) + (long ? CORNER_PAD : 0),
        more: !long ? null : open ? () => { this.expanded.delete(m.id) } : () => { this.expanded.add(m.id) } })
    })
    // 0.9.0: the contact's last known position, newest at the bottom: opens "Where"
    if (this.positions.get(hash)) {
      rows.push({ kind: 'button', id: 'where', label: this.whereLabel(hash), tap: () => this.openWhere(hash, 'chat') })
    }
    // Reply, Card and Back are in the strip and its panel below the rows (chatFooter)
    rows.push({ kind: 'gap', id: 'gap' })
    return rows
  },

  // A message's lines at the current size, kept (0.8.2: wrapping every message on every
  // paint was a good part of the chat's slowness).
  wrapped(m) {
    const key = m.id + '|' + this.chars(24)
    let lines = this.wrapCache.get(key)
    if (!lines) {
      if (this.wrapCache.size > 400) this.wrapCache.clear()
      lines = wrap(m.kind === 'position' ? '◎ ' + m.text : m.text, this.chars(24))
      this.wrapCache.set(key, lines)
    }
    return lines
  },

  // Height of a bubble's text: the watch's own layout when it has one (a line wider than
  // our estimate wraps once more), else 24 px a line; kept like the lines.
  textHeight(key, text, lines) {
    const size = this.z(18)
    const k = 'h|' + key + '|' + size
    let h = this.wrapCache.get(k)
    if (h === undefined) {
      h = lines * this.z(24)
      try {
        if (typeof ui.getTextLayout === 'function') {
          const l = ui.getTextLayout(text, { text_size: size, text_width: BUBBLE_W - 20, wrapped: 1 })
          if (l && l.height > h) h = Math.ceil(l.height)
        }
      } catch (_) {}
      this.wrapCache.set(k, h)
    }
    return h
  },

  // 0.8.2: one TEXT for the whole message (it was one per line: a chat of 30 messages had
  // over a hundred widgets), the time and state below, and for a long one the filled corner.
  bubble(r, y) {
    const p = this.palette()
    const m = r.message
    const out = m.dir === 'out'
    const w = BUBBLE_W, x = out ? X + W - w : X
    const z = n => this.z(n)
    this.put(r.id + '_bg', ui.widget.FILL_RECT, { x, y, w, h: r.h - 8, radius: 10, color: out ? p.accent : p.button })
    const style = { x: x + 10, y: y + 6, w: w - 20, h: r.textH, color: out ? p.onAccent : p.text, text_size: z(18),
      align_h: ui.align.LEFT, align_v: ui.align.TOP !== undefined ? ui.align.TOP : ui.align.CENTER_V }
    if (ui.text_style && ui.text_style.WRAP !== undefined) style.text_style = ui.text_style.WRAP
    this.put(r.id + '_t', ui.widget.TEXT, style, r.text, r.tap) // r.tap: a voice message plays (0.12.0)
    const time = m.time ? clock(new Date(m.time * 1000)).slice(0, 5) : ''
    const state = out ? ' · ' + (m.kind === 'voice' ? this.voiceState(m) : this.t('state_' + (m.state || 'queued'))) : ''
    this.text(r.id + '_meta', x + 10, y + 6 + r.textH, w - (r.more ? CORNER + 20 : 20), z(22), time + state, z(14),
      out ? p.onAccent : p.dim, out && !r.more ? ui.align.RIGHT : ui.align.LEFT)
    if (r.more) {
      // a filled triangle in the bubble's bottom right corner (assets/bip6/corner-*.png,
      // tools/make_assets.py) with a chevron: down to unfold, up to fold; a large touch area
      const bottom = y + r.h - 8
      const skin = SKINS[this.settings.skin] ? this.settings.skin : 'green'
      if (ui.widget.IMG !== undefined) {
        // the image in the key: a new src is a new widget (an IMG may not take src by MORE)
        this.put(r.id + '_corner_' + (r.open ? 'up' : 'down'), ui.widget.IMG, { x: x + w - CORNER, y: bottom - CORNER,
          src: 'corner-' + skin + '-' + (out ? 'out' : 'in') + '-' + (r.open ? 'up' : 'down') + '.png' })
      } else {
        this.put(r.id + '_corner', ui.widget.FILL_RECT, { x: x + w - 44, y: bottom - 44, w: 44, h: 44, radius: 10,
          color: out ? p.onAccent : p.accent })
      }
      // 0.8.3: the touch area keyed by the state too, so it is made after the new image and
      // lies above it (19 Dec: folding failed: the image made on unfolding covered it)
      // 0.8.4: a larger touch area (160 x 120): the whole lower right of the bubble
      this.text(r.id + '_more_' + (r.open ? 'up' : 'down'), x + w - 160, bottom - 120, 160, 120, ' ', 18, p.accent,
        ui.align.CENTER_H, r.more)
    }
  },

  writeReply() {
    const hash = this.chatHash
    this.openKeyboard({ title: this.t('replyTo', this.labelFor(hash)), mode: 'ru', text: '', maxBytes: PUT_MAX,
      validate: text => text.trim() ? null : this.t('replyEmpty'),
      onDone: text => {
        this.sync.sendText(hash, text, error => {
          if (error) this.note('evError', [this.t('sendFailed', error)])
          this.schedule()
        })
        this.openChat(hash)
      },
      back: () => this.openChat(hash) })
  },

  // ---- GPS -------------------------------------------------------------------------------
  openGps(from) {
    this.gpsReturn = from
    this.gpsWarnDone = null
    if (this.link.state === 'online') this.sync.refreshGps()
    this.go(this.sync.gps.state === 'off' ? 'gpsWarn' : 'gps')
  },

  // While the GPS menu is open: the node's GPS state every 5 s (satellites in view while
  // it searches; the state itself also comes as !GPS events).
  gpsPoll() {
    if (this.gpsTimer) clearTimeout(this.gpsTimer)
    this.gpsTimer = setTimeout(() => {
      this.gpsTimer = null
      if (this.closed || this.screen !== 'gps') return
      if (this.link.state === 'online' && this.sync.gps.state !== 'off') this.sync.refreshGps()
      this.gpsPoll()
    }, GPS_POLL_MS)
  },

  // While the beacon screen is open: its state every 5 s (the last pulse, the next one).
  beaconPoll() {
    if (this.beaconTimer) clearTimeout(this.beaconTimer)
    this.beaconTimer = setTimeout(() => {
      this.beaconTimer = null
      if (this.closed || this.screen !== 'beacon') return
      if (this.link.state === 'online' && this.sync.beacon) this.sync.loadBeacon()
      this.beaconPoll()
    }, GPS_POLL_MS)
  },

  // The warning before the GPS goes on (from a chat, or from the node settings: done).
  gpsWarnRows() {
    const { t } = this
    const rows = [...this.infoRows('w', t('gpsWarning'), WARN)]
    rows.push({ kind: 'gap', id: 'gap' })
    rows.push({ kind: 'button', id: 'on', label: t('gpsOn'), primary: true, tap: () => {
      const done = this.gpsWarnDone
      this.gpsWarnDone = null
      if (done) return done()
      this.sync.setGps(true, error => { if (error) this.note('evError', [String(error)]) })
      this.go(this.gpsReturn === 'chat' ? 'gps' : this.gpsReturn)
    } })
    rows.push({ kind: 'button', id: 'cancel', label: t('cancel'), tap: () => { this.gpsWarnDone = null; this.go(this.gpsReturn) } })
    return rows
  },

  gpsRows() {
    const { t } = this
    const p = this.palette()
    const g = this.sync.gps
    const back = { kind: 'button', id: 'back', label: t('back'), tap: () => this.go(this.gpsReturn) }
    const off = { kind: 'button', id: 'off', label: t('gpsOff'), tap: () => {
      this.sync.setGps(false, error => { if (error) this.note('evError', [String(error)]) })
    } }
    if (g.state === 'off') {
      return [{ kind: 'info', id: 's', text: t('gpsStateOff'), color: GREY },
        { kind: 'button', id: 'on', label: t('gpsOn'), primary: true, tap: () => this.go('gpsWarn') }, back]
    }
    if (g.state === 'unknown') return [{ kind: 'info', id: 's', text: t('gpsStateUnknown') }, back]
    const rows = [{ kind: 'info', id: 's', text: t(g.state === 'fix' ? 'gpsStateFix' : 'gpsStateSearch'),
      color: g.state === 'fix' ? GREEN : BLUE }]
    if (g.view !== null && g.view !== undefined) rows.push(...this.infoRows('v', t('gpsView', g.view, g.snr || 0)))
    if (g.state === 'fix' && g.sats !== null && g.sats !== undefined) rows.push(...this.infoRows('u', t('gpsSats', g.sats)))
    rows.push({ kind: 'gap', id: 'gap' })
    const hash = this.gpsReturn === 'chat' ? this.chatHash : null
    if (hash) rows.push({ kind: 'button', id: 'where', label: t('whereOpen'), tap: () => this.openWhere(hash, 'gps') })
    if (g.state === 'fix' && hash) {
      rows.push({ kind: 'button', id: 'send', label: t('sendOnce'), primary: true, tap: () => this.go('gpsSend') })
    }
    // 0.8.0: the beacon for this contact (on the node: it goes on while the watch is closed)
    if (hash && this.trusted(hash) && this.sync.beacon) {
      const b = this.sync.beacon
      const on = this.sync.beaconOn(hash)
      if (on) rows.push(...this.infoRows('bOn', t('beaconOnFor', Math.round(b.interval / 60)), GREEN))
      if (this.beaconError) rows.push(...this.infoRows('bErr', this.beaconError, WARN))
      rows.push({ kind: 'button', id: 'beacon', label: t(on ? 'beaconStop' : 'beaconStart'), primary: !on,
        tap: () => this.beaconDo((on ? 'DEL ' : 'ADD ') + hash) })
      // 0.8.1: the beacon's global settings only under Settings (decided 16 Dec 2026)
    }
    rows.push(off, back)
    return rows.map(r => r.id === 's' ? { ...r, color: r.color || p.text } : r)
  },

  // ---- 0.8.0: GPS beacon (BEACON on the node) ----------------------------------------------
  beaconErrorText(error) {
    const { t } = this
    const air = /^AIRTIME (\d+)$/.exec(error || '')
    if (air) return t('beaconAirtime', air[1])
    if (error === 'FULL') return t('beaconFull')
    if (error === 'GPS_OFF') return t('gpsStateOff')
    if (error === 'NOFIX') return t('gpsStateSearch')
    if (error === 'link') return t('notOnline')
    return t('applyFailed', error)
  },

  beaconDo(args, after) {
    this.beaconError = ''
    this.sync.beaconCommand(args, error => {
      if (error) this.beaconError = this.beaconErrorText(error)
      if (after && !error) after()
      this.schedule()
    })
  },

  openBeacon(from) {
    this.beaconReturn = from
    this.beaconError = ''
    this.beaconLoading = this.link.state === 'online'
    this.go('beacon')
    if (this.beaconLoading) {
      this.sync.loadBeacon(error => {
        this.beaconLoading = false
        if (error && !this.sync.beacon) this.beaconError = error === 'link' ? this.t('notOnline') : this.t('beaconUnsupported')
        this.schedule()
      })
    }
  },

  beaconRows() {
    const { t } = this
    const p = this.palette()
    const b = this.sync.beacon
    const back = { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }
    if (this.link.state !== 'online') return [...this.infoRows('off', t('notOnline'), p.text), back]
    if (!b) return [...this.infoRows('l', this.beaconError || t('loading'), this.beaconError ? WARN : p.text), back]
    const rows = []
    if (this.beaconError) rows.push(...this.infoRows('err', this.beaconError, WARN))
    // 0.8.1: how much of the airtime the beacon takes: normal up to 3/4 of its half,
    // orange near the limit, red over it (more recipients than allowed: served in turn)
    const level = this.beaconLevel(b)
    const color = level === 'over' ? WARN : level === 'near' ? ORANGE : b.count ? GREEN : p.text
    rows.push(...this.infoRows('count', t('beaconCount', b.count, b.max), color))
    if (b.share !== null && b.count) rows.push(...this.infoRows('share', t('beaconShare', b.share), color))
    if (level === 'over') rows.push(...this.infoRows('over', t('beaconOver', b.max), WARN))
    else if (level === 'near') rows.push(...this.infoRows('near', t('beaconNear'), ORANGE))
    b.hashes.forEach((hash, i) => rows.push({ kind: 'feed', id: 'br' + i, hash, label: this.labelFor(hash),
      sub: t('beaconTapRemove'), tap: () => this.beaconDo('DEL ' + hash) }))
    rows.push({ kind: 'button', id: 'interval', label: t('beaconInterval') + ': ' + t('minutes', Math.round(b.interval / 60)),
      tap: () => this.go('beaconPick') })
    rows.push({ kind: 'button', id: 'still', label: t('beaconStill') + ': ' + t(b.still ? 'on' : 'off'),
      tap: () => this.beaconDo('SET still=' + (b.still ? 0 : 1)) })
    if (b.gps === 'off') rows.push(...this.infoRows('gps', t('beaconGpsOff'), WARN))
    if (b.pulses) rows.push(...this.infoRows('last', t('beaconLast', b.lastSent, b.lastProved)))
    if (b.count && b.next !== null) rows.push(...this.infoRows('next', t('beaconNext', this.duration(b.next))))
    if (b.msgMs) rows.push(...this.infoRows('air', t('beaconAir', b.msgMs)))
    rows.push({ kind: 'gap', id: 'gap' })
    if (b.count) {
      rows.push({ kind: 'button', id: 'now', label: t('beaconNow'), tap: () => this.beaconDo('NOW') })
      rows.push({ kind: 'button', id: 'off', label: t('beaconOff'), tap: () => this.beaconDo('OFF') })
    }
    rows.push(...this.infoRows('note', t('beaconNote')))
    rows.push(back)
    return rows
  },

  // over: more recipients than the airtime allows; near: 3/4 of the beacon's half or more,
  // or at the maximum.
  beaconLevel(b) {
    if (!b || !b.count) return 'ok'
    if (b.count > b.max) return 'over'
    if ((b.share !== null && b.share >= 38) || b.count === b.max) return 'near'
    return 'ok'
  },

  // "4 min 12 s" style for the next pulse.
  duration(seconds) {
    const m = Math.floor(seconds / 60), s = seconds % 60
    return m ? this.t('minutes', m) + (s ? ' ' + s + ' ' + this.t('secUnit') : '') : s + ' ' + this.t('secUnit')
  },

  beaconPickRows() {
    const { t } = this
    const b = this.sync.beacon
    const back = { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }
    if (!b) return [back]
    const rows = []
    if (this.beaconError) rows.push(...this.infoRows('err', this.beaconError, WARN))
    const caps = b.caps.length ? b.caps : BEACON_INTERVALS.map(interval => ({ interval, max: null }))
    const p = this.palette()
    caps.forEach((c, i) => {
      const label = t('minutes', Math.round(c.interval / 60)) + (c.max === null ? '' : ' · ' + t('beaconUpTo', c.max))
      // 0.8.1: red where the recipients already there would not fit
      const tooFew = c.max !== null && c.max < b.count
      rows.push({ kind: 'button', id: 'iv' + i, label: (c.interval === b.interval ? '• ' : '') + label,
        primary: c.interval === b.interval, colors: tooFew ? { ...p, accent: WARN, button: 0x3a1210 } : null,
        tap: () => this.beaconDo('SET interval=' + c.interval, () => this.go('beacon')) })
    })
    rows.push(...this.infoRows('note', t('beaconPickNote')), back)
    return rows
  },

  gpsSendRows() {
    const { t } = this
    const hash = this.chatHash
    const rows = [...this.infoRows('q', t('sendPositionTo', this.labelFor(hash))), ...this.infoRows('n', t('positionNote'), WARN)]
    rows.push({ kind: 'gap', id: 'gap' })
    rows.push({ kind: 'button', id: 'send', label: t('send'), primary: true, tap: () => {
      // 0.8.0: with a text, so Sideband shows a message (a position alone is silent there)
      this.sync.sendPosition(hash, t('positionSent'), error => {
        if (error) this.note('evError', [t('sendFailed', error)])
        this.schedule()
      }, t('positionText'))
      this.openChat(hash)
    } })
    rows.push({ kind: 'button', id: 'cancel', label: t('cancel'), tap: () => this.go('gps') })
    return rows
  },

  // ---- journal (the former console of the main screen) ----------------------------------
  journalRows() {
    const p = this.palette()
    const rows = []
    const entries = this.log.slice(-40)
    if (!entries.length) rows.push({ kind: 'info', id: 'empty', text: this.t('consoleEmpty') })
    // 0.11.3: each entry whole, wrapped by the watch (it was cut with "…")
    entries.forEach((entry, i) => rows.push(this.paraRow('j' + i, entry.time + ' ' + this.t(entry.key, ...entry.args), p.text)))
    rows.push({ kind: 'button', id: 'back', label: this.t('back'), tap: () => this.back() })
    return rows
  },

  // ---- telemetry settings (on the node: TEL) ---------------------------------------------
  openTelemetry() {
    const s = { status: 'loading', tel: null, error: '' }
    this.telState = s
    this.go('telemetry')
    if (this.link.state !== 'online') { s.status = 'offline'; this.paint(); return }
    if (!this.link.request('TEL', line => this.telReply(s, line))) s.status = 'offline'
    setTimeout(() => { if (this.telState === s && s.status === 'loading') { s.status = 'error'; s.error = this.t('noReply'); this.schedule() } }, REPLY_MS)
  },

  telReply(s, line) {
    if (this.telState !== s) return
    const tel = nc.parseTel(line, utf8)
    if (tel) { s.tel = tel; s.status = 'ready'; s.error = '' }
    else { s.error = line || this.t('noReply'); if (!s.tel) s.status = 'error' }
    this.schedule()
  },

  telSet(key, value) {
    const s = this.telState
    if (!s || !this.link.request(nc.telCommand(key, value), line => this.telReply(s, line))) {
      if (s) s.error = this.t('notOnline')
    }
  },

  telemetryRows() {
    const { t } = this
    const p = this.palette()
    const s = this.telState
    const back = { kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }
    if (!s || s.status === 'offline') return [...this.infoRows('o', t('notOnline'), p.text), back]
    if (s.status === 'loading') return [{ kind: 'info', id: 'l', text: t('loading'), color: p.text }, back]
    if (s.status === 'error') return [...this.infoRows('e', t('nodeError', s.error), WARN), back]
    const tel = s.tel
    const rows = [...this.infoRows('intro', t('telIntro'))]
    if (s.error) rows.push(...this.infoRows('err', t('applyFailed', s.error), WARN))
    const precision = [t('precExact'), t('prec100'), t('prec1km')]
    rows.push({ kind: 'button', id: 'prec', label: t('precision') + ': ' + precision[tel.prec],
      tap: () => this.telSet('prec', (tel.prec + 1) % 3) })
    const names = { alt: 'telAlt', spd: 'telSpd', crs: 'telCrs', bat: 'telBat', temp: 'telTemp', sig: 'telSig',
      status: 'telStatus', node: 'telNode' }
    for (const key of nc.TEL_FLAGS) {
      rows.push({ kind: 'button', id: 't_' + key, label: t(names[key]) + ': ' + t(tel[key] ? 'on' : 'off'),
        tap: () => this.telSet(key, !tel[key]) })
    }
    rows.push({ kind: 'button', id: 't_text', label: t('statusText') + ': ' + (tel.text || '—'), tap: () => {
      this.openKeyboard({ title: t('statusText'), mode: textMode(tel.text), text: tel.text, maxBytes: nc.STATUS_MAX,
        validate: text => !text || nc.nameValid(text) ? null : t('nameInvalid'),
        onDone: text => { this.go('telemetry'); this.telSet('text', text) },
        back: () => this.go('telemetry') })
    } })
    rows.push(...this.infoRows('sig', t('telSigNote')))
    rows.push(back)
    return rows
  },

  // ---- keyboard ----------------------------------------------------------------------------
  openKeyboard(options) {
    this.kbStop()
    this.kb = { ...options, error: '',
      keyboard: new Keyboard({ mode: options.mode, text: options.text, maxBytes: options.maxBytes }) }
    this.go('keyboard')
  },

  kbStop() {
    if (this.kbTimer !== null) clearTimeout(this.kbTimer)
    this.kbTimer = null
  },

  // After a letter: end its cycle (and redraw) when the pause is over.
  kbArm() {
    this.kbStop()
    const k = this.kb && this.kb.keyboard
    if (!k || !k.pending) return
    this.kbTimer = setTimeout(() => {
      this.kbTimer = null
      if (!this.closed && this.screen === 'keyboard' && k.tick(Date.now())) this.paint()
    }, TAP_MS + 20)
  },

  kbKey(action) {
    const kb = this.kb
    if (!kb) return
    action(kb.keyboard)
    kb.error = ''
    this.kbArm()
  },

  kbDone() {
    const kb = this.kb
    if (!kb) return
    kb.keyboard.commit()
    const error = kb.validate ? kb.validate(kb.keyboard.text) : null
    if (error) {
      kb.error = error
      return
    }
    this.kbStop()
    kb.onDone(kb.keyboard.text)
  },

  // No header: the field, a hint line and twelve keys (sixteen for hex) fill the screen.
  keyboardView() {
    const kb = this.kb
    if (!kb) return
    const p = this.palette()
    const k = kb.keyboard
    const chars = Array.from(k.text)
    const tail = chars.length > 19 ? '…' + chars.slice(-18).join('') : k.text
    this.rect('kb_field', X, 86, W, 40, p.button)
    this.text('kb_text', X + 8, 86, W - 16, 40, tail + '|', 22, p.text)
    let hint, color = p.dim
    if (kb.error) {
      hint = kb.error
      color = WARN
    } else if (k.pending) {
      const cycle = Array.from(LAYOUTS[k.mode][k.pending.key]).map(ch => ch === ' ' ? '_' : k.kase === 'lower' ? ch : ch.toUpperCase())
      hint = cycle.map((ch, i) => i === k.pending.index ? '[' + ch + ']' : ch).join(' ')
      color = p.accent
    } else {
      hint = kb.title + ' · ' + (k.mode === 'hex' ? k.text.length + '/32' : utf8Length(k.text) + '/' + k.maxBytes)
    }
    this.text('kb_hint', X, 128, W, 26, short(hint, 34), 17, color)
    // the keys scroll in the container when they are large (Interface size)
    const inView = this.ensureView()
    this.kbTop = inView ? 158 - VIEW_TOP : 158
    this.target = inView ? this.view : null
    this.targetName = 'rows'
    try {
      if (inView) this.rect('viewBg', 0, 0, 390, Math.max(450 - VIEW_TOP, this.kbTop + 4 * this.z(60) + this.z(47) + 20), 0x000000)
      if (k.mode === 'hex') this.hexKeys()
      else this.textKeys()
    } finally {
      this.target = null
      this.targetName = null
    }
  },

  // y of key row i, and of the row below the keys
  kbRow(i) {
    return this.kbTop + i * this.z(60)
  },

  textKeys() {
    const k = this.kb.keyboard
    const cols = [X, 140, 256], rows = [0, 1, 2, 3].map(i => this.kbRow(i)), kw = 110, kh = this.z(56)
    for (let key = 0; key < 9; key++) {
      this.kbButton('kb' + key, cols[key % 3], rows[Math.floor(key / 3)], kw, kh, keyLabel(k.mode, key, k.kase),
        () => this.kbKey(kk => kk.press(key, Date.now())))
    }
    const letters = k.mode === 'en' ? ['abc', 'Abc', 'ABC'] : ['абв', 'Абв', 'АБВ']
    const caseLabel = k.mode === 'num' ? '—' : letters[['lower', 'once', 'caps'].indexOf(k.kase)]
    this.kbButton('kb_case', cols[0], rows[3], kw, kh, caseLabel, () => this.kbKey(kk => kk.shift()))
    this.kbButton('kb9', cols[1], rows[3], kw, kh, keyLabel(k.mode, 9, k.kase), () => this.kbKey(kk => kk.press(9, Date.now())))
    this.kbButton('kb_del', cols[2], rows[3], kw, kh, '←', () => this.kbKey(kk => kk.backspace()))
    this.kbButton('kb_mode', X, this.kbRow(4), 165, this.z(47), MODE_LABELS[k.mode], () => this.kbKey(kk => kk.nextMode()))
    this.kbButton('kb_ok', 201, this.kbRow(4), 165, this.z(47), this.t('done'), () => this.kbDone(), true)
  },

  hexKeys() {
    const rows = [0, 1, 2, 3].map(i => this.kbRow(i)), kw = 81, kh = this.z(56)
    for (let key = 0; key < 16; key++) {
      this.kbButton('kb' + key, X + (key % 4) * 87, rows[Math.floor(key / 4)], kw, kh, keyLabel('hex', key),
        () => this.kbKey(kk => kk.press(key, Date.now())))
    }
    this.kbButton('kb_del', X, this.kbRow(4), 165, this.z(47), '←', () => this.kbKey(kk => kk.backspace()))
    this.kbButton('kb_ok', 201, this.kbRow(4), 165, this.z(47), this.t('done'), () => this.kbDone(), true)
  },

  kbButton(id, x, y, w, h, label, tap, primary = false) {
    const p = this.palette()
    this.rect(id + '_bg', x, y, w, h, primary ? p.accent : p.button)
    this.text(id + '_label', x, y, w, h, label, this.z(22), primary ? p.onAccent : p.accent, ui.align.CENTER_H, tap)
  },

  onDestroy() {
    this.closed = true
    for (const name of this.displayResets || []) {
      try { display[name]() } catch (_) {}
    }
    try { if (this.gestureListening) interaction.offGesture() } catch (_) {}
    try { if (this.keyListening) interaction.offKey() } catch (_) {}
    if (this.timer !== null) clearTimeout(this.timer)
    if (this.tapTimer !== null) clearTimeout(this.tapTimer)
    if (this.gpsTimer) clearTimeout(this.gpsTimer)
    if (this.popupTimer) clearTimeout(this.popupTimer)
    if (this.beaconTimer) clearTimeout(this.beaconTimer)
    if (this.slideTimer) clearTimeout(this.slideTimer)
    if (this.checkTimer) clearTimeout(this.checkTimer)
    if (this.dotTimer) clearTimeout(this.dotTimer)
    if (this.readTimer) clearTimeout(this.readTimer) // the page's bright time goes with it
    if (this.pausedTimer) clearTimeout(this.pausedTimer)
    this.stopSensors()
    if (this.labTimer) clearTimeout(this.labTimer)
    try { if (this.recorder && this.lab && this.lab.state === 'recording') this.recorder.stop() } catch (_) {}
    this.clearRetry()
    try { if (this.player) this.player.stop() } catch (_) {}
    // Periodic mode (0.8.4): the next check is set when the system closed the app because the
    // screen went off (by itself or by the palm) or when "Keep in background" was chosen; not
    // when the user left it (the exit question, or the home key / a swipe the app did not
    // see: the page goes while the screen is on). 0.8.2-0.8.3 armed it on every exit, and the
    // watch kept waking every minute after the user had left the app.
    if (this.settings.autonomy === 'periodic' && !this.settings.manualOffline) {
      if (this.asleep && !this.exitMode && this.settings.alarmId) {} // paused: its alarm stands
      else if (this.leftBy() === 'system') this.armNext()
      else this.cancelAlarm()
    }
    this.stopScreenWatch()
    this.kbStop()
    if (this.link) this.link.close()
  }
}

// 0.12.0: voice messages in chats (chat-voice.js)
Object.assign(appPage, chatVoice)
