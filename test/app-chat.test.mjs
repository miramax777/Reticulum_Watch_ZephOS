import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { NUS } from '../lib/probe.mjs'
import { SETTINGS_FILE } from '../lib/settings.mjs'
import { INDEX_FILE } from '../lib/chats.mjs'
import { crc32 } from '../lib/voice.mjs'

// 0.7.0/0.8.0 screens on the mocked watch against a scripted node: the inbox taken into the
// chats at connect, the main screen with the trusted contacts (orange) and strangers who
// wrote (grey), vibration and popup for new messages, a chat with a reply and its delivery,
// the GPS icon with the warning, one-time telemetry with a text, the GPS beacon, a long
// message in two parts (shown whole and collapsed again), strangers, contacts with the
// announces ("Nearby"), telemetry settings, the journal, battery modes with the alarm, the
// interface size, the GPS warning in the node settings, the chats kept in files over a
// restart, and the periodic check (alarm launch, screen off, notification, exit).
const TX = NUS.replace('0001-', '0003-')
const RX = NUS.replace('0001-', '0002-')
const A = 'bb295188792e7180ab77f94e95d56a60'   // "Mac": an alias on the watch, trusted
const S = 'c0ffee00c0ffee00c0ffee00c0ffee00'   // a stranger who wrote
const H = '1234567890abcdef1234567890abcdef'   // announced only
const H2 = 'fedcba0987654321fedcba0987654321'
const I1 = 'a1'.repeat(16), I2 = 'a2'.repeat(16), I3 = 'a3'.repeat(16), I4 = 'a4'.repeat(16), P = 'fe'.repeat(16)
const ORANGE = 0xff9a2e, GREY = 0x8a8a8a, BLUE = 0x3d8bff, GREEN = 0x2ecc40
const TITLE_GREEN = 0x34c759, TITLE_YELLOW = 0xffd60a
const NOW = 1797265000
const CONFIG = 'CONFIG freq=868300000 bw=125000 sf=7 cr=5 txp=14 air=1.0 rule=1.0/14 warn=- led=30 silent=0 gps=0 battery=94%/4099mV'
const FIX = 'GPS on fix=1 lat=39.477873 lon=-0.327779 alt=17.5m sats=7 hdop=1.20 speed=0.0km/h course=0.0 age=0s view=12 snr=31 nmea=107/0'
const TEL = 'TEL prec=0 alt=1 spd=1 crs=1 bat=1 temp=0 sig=0 status=0 node=0 text='
const BEACON0 = 'BEACON n=0 interval=600 still=1 max=6 caps=0,1,3,6,8,8,8 msg_ms=489 tel=72 share=0 next=- gps=off pulses=0 sent=0 proved=0 last=0/0'
const beaconWith = (extra, hashes) => BEACON0.replace('n=0', 'n=' + hashes.length).replace('next=-', 'next=588')
  .replace('share=0', 'share=' + Math.ceil(hashes.length * 489 * 100 / (600 * 10))) +
  (extra ? ' ' + extra : '') + hashes.map(h => ' ' + h).join('')
const hex = text => Buffer.from(text, 'utf8').toString('hex')
const msgLine = (id, src, time, text, flags = '00') => 'MSG ' + id + ' ' + src + ' ' + time + ' ' + flags + ' ' + hex(text)
const heardLine = (i, count, hash, time, hops, name) => 'HEARD ' + i + ' ' + count + ' ' + hash + ' ' + time + ' ' + hops + ' -97 26 ' + hex(name)

test('0.8.0: main screen, chats, GPS, beacon, telemetry, battery modes, size, check', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW * 1000 })
  const files = new Map()
  const widgets = new Set()
  const ble = {}
  const calls = []
  const addr = Uint8Array.of(1, 2, 3, 4, 5, 6).buffer
  let gesture = null
  const vib = [], alarms = [], cancelled = [], notes = [], exits = [], homes = [], relaunch = [], screenOff = []
  const sounds = [], permissions = []
  const screen = { on: true, cbs: new Set() }
  // 0.9.0: the compass and the watch's GPS ("Where", radar)
  const compass = { ok: false, angle: 0, on: false, cb: null }
  const geo = { on: false, status: 'V', lat: 0, lon: 0, cb: null }
  // 0.10.0: the Recorder (voice lab); it writes 1000 bytes when stopped
  const rec = { on: false, target: '' }
  const screenTo = on => { screen.on = on; for (const cb of screen.cbs) cb() }
  const displayCalls = {}
  const modules = {
    '@zos/app': { queryPermission: () => [2], requestPermission(o) { permissions.push(o.permissions); o.callback([2]); return 0 } },
    '@zos/media': {
      id: { PLAYER: 1, RECORDER: 2 },
      codec: { OPUS: 1 },
      create(kind) {
        const ev = {}
        if (kind === 2) {
          return {
            event: { START: 1, STOP: 2 },
            addEventListener(e, cb) { ev[e] = cb },
            setFormat(_, o) { rec.target = o.target_file },
            start() { rec.on = true; if (ev[1]) ev[1](true) },
            stop() {
              rec.on = false
              files.set(rec.target.replace('data://', ''), rec.empty ? new ArrayBuffer(0) : Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 255).buffer)
              if (ev[2]) ev[2]()
            }
          }
        }
        return {
          event: { PREPARE: 1, COMPLETE: 2 }, source: { FILE: 1 },
          addEventListener(e, cb) { ev[e] = cb },
          setSource(_, o) { this.file = o.file },
          prepare() { ev[1](true) },
          start() { sounds.push(this.file) },
          stop() {},
          getVolume() { return 100 }
        }
      }
    },
    '@zos/display': {
      ...Object.fromEntries(['setPageBrightTime', 'pauseDropWristScreenOff', 'pausePalmScreenOff',
        'resetPageBrightTime', 'resetDropWristScreenOff', 'resetPalmScreenOff'].map(n => [n, () => {
        displayCalls[n] = (displayCalls[n] || 0) + 1
        return 0
      }])),
      setWakeUpRelaunch(o) { relaunch.push(o.relaunch) },
      setScreenOff() { screenOff.push(true); return 0 }
    },
    '@zos/fs': {
      readFileSync: ({ path }) => files.get(path),
      writeFileSync: ({ path, data }) => files.set(path, data),
      statSync: ({ path }) => files.has(path) ? { size: files.get(path).byteLength ?? files.get(path).length } : undefined,
      rmSync: ({ path }) => files.delete(path) ? 0 : -1,
      statAssetsSync: () => ({ size: 64 }),
      openAssetsSync: () => 3,
      readSync: ({ buffer }) => { new Uint8Array(buffer).fill(9); return buffer.byteLength },
      closeSync: () => {}
    },
    '@zos/interaction': {
      onGesture({ callback }) { gesture = callback }, offGesture() { gesture = null },
      onKey() {}, offKey() {}, GESTURE_RIGHT: 4, KEY_BACK: 8, KEY_EVENT_CLICK: 1
    },
    '@zos/page': { scrollTo() {}, setScrollLock() {} },
    '@zos/sensor': {
      Vibrator: class { start(o) { vib.push(o) } }, VIBRATOR_SCENE_NOTIFICATION: 7,
      // 0.8.4: the screen's state decides whether leaving the app keeps the periodic checks
      Screen: class {
        getStatus() { return screen.on ? 1 : 2 }
        onChange(cb) { screen.cbs.add(cb) }
        offChange(cb) { screen.cbs.delete(cb) }
      },
      Compass: class {
        start() { compass.on = true }
        stop() { compass.on = false }
        onChange(cb) { compass.cb = cb }
        offChange() { compass.cb = null }
        getStatus() { return compass.ok }
        getDirectionAngle() { return compass.ok ? compass.angle : 'INVALID' }
      },
      Geolocation: class {
        start() { geo.on = true }
        stop() { geo.on = false }
        onChange(cb) { geo.cb = cb }
        offChange() { geo.cb = null }
        getStatus() { return geo.status }
        getLatitude() { return geo.lat }
        getLongitude() { return geo.lon }
      }
    },
    '@zos/alarm': {
      set(o) { alarms.push(o); return 40 + alarms.length }, cancel(id) { cancelled.push(id) }, REPEAT_MINUTE: 2
    },
    '@zos/notification': { notify(o) { notes.push(o); return 1 } },
    '@zos/router': { exit() { exits.push(true) }, home() { homes.push(true) } },
    '@zos/ui': {
      widget: { TEXT: 1, FILL_RECT: 2, CIRCLE: 3, VIEW_CONTAINER: 4, IMG: 5 },
      align: { LEFT: 0, CENTER_H: 1, RIGHT: 2, CENTER_V: 3 },
      event: { CLICK_UP: 1, CLICK_DOWN: 2, MOVE: 3, MOVE_OUT: 4 }, prop: { TEXT: 1, MORE: 2 },
      createWidget(kind, options) {
        const make = (k, o, parent) => {
          const w = {
            kind: k, options: { ...o }, text: o.text, on: {}, parent,
            setProperty(prop, value) { if (prop === 1) this.text = value; else Object.assign(this.options, value) },
            addEventListener(event, cb) { this.on[event] = cb; if (event === 1) this.click = cb },
            createWidget(ck, co) { return make(ck, co, this) }
          }
          widgets.add(w)
          return w
        }
        return make(kind, options, null)
      },
      deleteWidget(w) {
        widgets.delete(w)
        for (const c of Array.from(widgets)) if (c.parent === w) widgets.delete(c)
      }
    },
    '@zos/ble': {
      mstStartScan(cb) { ble.ad = cb; return true },
      mstStopScan() { return true },
      mstConnect(_, cb) { ble.link = cb; return true },
      mstPair() { return true },
      mstOnPrepare(cb) { ble.prepare = cb; return true },
      mstBuildProfile() { return true },
      mstOnCharaNotification(cb) { ble.notify = cb },
      mstOnDescWriteComplete(cb) { ble.desc = cb },
      mstOnCharaWriteComplete(cb) { ble.rx = cb },
      mstWriteDescriptor() {},
      mstWriteCharacteristic(...args) { calls.push(['rx', ...args]) },
      // 0.11.4: not in the Zepp docs; easy-ble calls it (a Write Command)
      mstWriteCharacteristicWithoutResponse(...args) { calls.push(['cmd', ...args]) },
      mstOffAllCb() {}, mstDestroyProfileInstance() {}, mstDisconnect() { return true }
    }
  }
  let page
  globalThis.pageModules = modules
  globalThis.Page = def => { page = def }
  globalThis.require = key => modules[key]
  const hooks = registerHooks({
    resolve(key, ctx, next) {
      if (!(key in modules)) return next(key, ctx)
      const exports = Object.keys(modules[key]).join(', ')
      const source = 'export const {' + exports + '} = globalThis.pageModules[' + JSON.stringify(key) + ']'
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) + '#chat' }
    }
  })
  t.after(() => {
    hooks.deregister()
    delete globalThis.pageModules
    delete globalThis.Page
    delete globalThis.require
    delete globalThis.getApp
  })
  await import('../page/index.js?chat')
  const texts = () => Array.from(widgets).filter(w => w.kind === 1).map(w => w.text)
  const has = text => texts().some(x => x === text)
  const starts = text => texts().some(x => x.startsWith(text))
  const find = text => Array.from(widgets).find(w => w.kind === 1 && w.text === text)
  const settle = () => t.mock.timers.tick(200)
  // 0.8.3: a tap is a press and a release on the same widget
  const press = w => {
    if (w.on[2]) w.on[2]({ x: 100, y: 200 })
    w.click({ x: 100, y: 200 })
    t.mock.timers.tick(0)
  }
  const tap = text => {
    assert.ok(find(text)?.click, 'no tap target: ' + text + ' in ' + texts().join(' | '))
    press(find(text))
  }
  const tapSlot = key => press(page.slots[key].widget)
  // 0.8.1: the green corner of a long message
  const tapMore = () => tapSlot(Object.keys(page.slots).find(k => k.includes('_more_')))
  // 0.8.2: one TEXT per message: its lines
  const linesOf = start => {
    const w = Array.from(widgets).find(x => x.kind === 1 && typeof x.text === 'string' && x.text.startsWith(start))
    return w ? w.text.split('\n') : []
  }
  // a finger on a widget: down at (x, y0), moves to y1, up
  // (mock timers run a timer set inside a timer only on a later tick: the panel's slide
  // takes several small ticks)
  const run = ms => { for (let i = 0; i < ms; i += 10) t.mock.timers.tick(10) }
  // (the panel takes taps only once it rests open: 400 ms after the pull)
  const drag = (w, y0, y1) => {
    w.on[2]({ x: 195, y: y0 })
    w.on[3]({ x: 195, y: y1 })
    w.on[1]({ x: 195, y: y1 })
    run(500)
  }
  const swipe = () => { assert.equal(gesture(4), true); for (let i = 0; i < 20; i++) t.mock.timers.tick(10) }
  // the dot next to a row with this label (null: none)
  const dotOf = label => {
    const key = Object.keys(page.slots).find(k => k.endsWith('_l') && page.slots[k].widget.text === label)
    const dot = key && page.slots[key.slice(0, -2) + '_dot']
    return dot ? dot.widget.options.color : null
  }
  const subOf = label => {
    const key = Object.keys(page.slots).find(k => k.endsWith('_l') && page.slots[k].widget.text === label)
    return key && page.slots[key.slice(0, -2) + '_s'] ? page.slots[key.slice(0, -2) + '_s'].widget.text : null
  }
  // 0.8.8: the unread count in the badge next to a row (null: no badge)
  const countOf = label => {
    const key = Object.keys(page.slots).find(k => k.endsWith('_l') && page.slots[k].widget.text === label)
    return key && page.slots[key.slice(0, -2) + '_n'] ? page.slots[key.slice(0, -2) + '_n'].widget.text : null
  }
  let sentUpTo = 0
  // every write is confirmed (0.11.2: also all of a queue, several in flight)
  const sent = () => {
    for (let i = 0; i < 400; i++) {
      const before = calls.length
      const flying = page && page.link ? page.link.flying.length : 0
      ble.rx(11, RX, 0)
      if (calls.length === before && flying <= 1) break
    }
    const text = calls.slice(sentUpTo).map(c => String.fromCharCode(...new Uint8Array(c[3]))).join('')
    sentUpTo = calls.length
    return text
  }
  const reply = line => {
    const bytes = Uint8Array.from(Buffer.from(line + '\n', 'utf8'))
    for (let i = 0; i < bytes.length; i += 20) ble.notify(11, TX, bytes.slice(i, i + 20).buffer, Math.min(20, bytes.length - i))
    settle()
  }
  const connect = () => {
    ble.ad({ dev_addr: addr, dev_name: 'RNode Reticulim' })
    ble.link({ connected: 0, connect_id: 4, dev_addr: addr })
    t.mock.timers.tick(50)
    ble.prepare(11, 0)
    ble.desc(11, TX, '2902', 0)
    settle()
    assert.match(sent(), /INFO\nTIME \d+\nEVENTS ON\n$/)
    ble.notify(11, TX, Uint8Array.of(0xc0, 0x08, 0x46, 0xc0).buffer, 4)
    reply('IDENTITY 9877cd99922271e0938596eb046d061e DELIVERY 6f447b7c1e8c27fd259e5ed03a848add')
    reply('TIME OK ' + NOW)
    reply('EVENTS ON')
  }
  const index = () => JSON.parse(files.get(INDEX_FILE))
  const settings = () => JSON.parse(files.get(SETTINGS_FILE))

  // A saved node and the alias "Mac"; an older chat with the stranger is already on the watch.
  // (0.12.0: with the Bluetooth test's outcome of a link that takes only 20-byte writes: no BLE
  // command at connect; the lab's part below runs the test)
  files.set(SETTINGS_FILE, JSON.stringify({ language: 'ru', skin: 'green',
    node: { mac: '01:02:03:04:05:06', name: 'RNode Reticulim' }, contacts: [{ hash: A, alias: 'Mac' }],
    bleWrite: 20, bleFast: '' }))
  const old = Array.from({ length: 34 }, (_, i) => ({ id: i.toString(16).padStart(32, '0'), dir: 'in', time: NOW - 9000 + i, text: 'old ' + i }))
  old[33].text = 'слово '.repeat(70).trim() // 18 lines: cut at 12 in its bubble
  files.set('chat-' + S + '.json', JSON.stringify(old))
  files.set(INDEX_FILE, JSON.stringify({ version: 1, chats: { [S]: { unread: 0, time: NOW - 8967, last: null } }, pending: {} }))
  page.build()
  settle()
  assert.equal(page.slots.title.widget.options.color, TITLE_YELLOW) // connecting
  assert.ok(displayCalls.setPageBrightTime >= 1) // "always online": the screen stays on
  connect()

  // Connect: the whole inbox comes over (READ, DONE, the next LIST), the feed, the GPS and
  // beacon state.
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 2 0 ' + I1 + ' ' + I2)
  reply('HEARD 1')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  assert.equal(sent(), 'READ ' + I1 + '\nHEARD 0\n')
  reply(msgLine(I1, A, NOW - 60, 'Привет, это Мак'))
  reply(heardLine(0, 1, H, NOW - 10, 2, 'Sideband Bob'))
  assert.equal(sent(), 'DONE ' + I1 + '\n')
  reply('ACK DONE ' + I1)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 1 0 ' + I2)
  assert.equal(sent(), 'READ ' + I2 + '\n')
  reply(msgLine(I2, S, NOW - 50, 'hello from a stranger'))
  assert.equal(sent(), 'DONE ' + I2 + '\n')
  reply('ACK DONE ' + I2)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  assert.equal(sent(), '')

  // Main screen (0.8.0): the trusted contacts with their last message (orange: unread),
  // then strangers who wrote (grey); no announces and no connect button here. Each new
  // message vibrated and showed the popup.
  assert.equal(page.slots.title.widget.options.color, TITLE_GREEN)
  assert.equal(dotOf('Mac'), ORANGE)
  assert.equal(subOf('Mac'), '1 мин назад · Привет, это Мак')
  assert.equal(dotOf('c0ffee00…'), GREY)
  assert.equal(subOf('c0ffee00…'), 'написал: 1 · только что')
  assert.equal(countOf('Mac'), '1')
  assert.equal(countOf('c0ffee00…'), '1')
  assert.ok(!has('Sideband Bob') && !has('Рядом') && !has('Отключить'))
  assert.equal(page.slots.unreadDot.widget.options.color, ORANGE)
  assert.deepEqual([index().chats[A].unread, index().chats[S].unread], [1, 1])
  assert.equal(vib.length, 2)
  assert.deepEqual(vib[0], { mode: 7 })
  assert.equal(page.slots.popName.widget.text, 'c0ffee00…')
  // 0.8.2: a full-screen card in its own layer: large name and text, Open and Close
  assert.deepEqual([page.slots.popText0.widget.text, page.slots.popText1.widget.text], ['hello from a', 'stranger'])
  assert.equal(page.slots.popName.widget.parent.kind, 4)
  assert.equal(page.slots.popName.widget.options.text_size, 32)
  assert.equal(page.slots.popText0.widget.options.text_size, 28)
  assert.ok(has('Открыть') && has('Закрыть'))
  assert.equal(page.slots.popBg.widget.options.h, 370)
  assert.equal(page.slots.tc0_l.widget.parent.kind, 4) // the rows are in the container
  t.mock.timers.tick(10000)
  settle()
  assert.equal(page.slots.popName, undefined) // the popup went after 5 s

  // Mac's chat: read; the GPS icon (grey: off) asks the node for the GPS state.
  tap('Mac')
  // 0.8.1: "Reply" is a strip at the bottom; the card and Back are in its panel
  assert.ok(has('Привет, это Мак') && has('Ответить') && !has('Карточка контакта') && has('GPS'))
  assert.equal(find('Ответить').parent, null)
  assert.equal(find('GPS').parent, null) // the GPS icon stays in the header
  assert.equal(page.slots.title.tap, undefined) // the name no longer opens the card
  // 0.8.2: no dots: "Reply" across the strip; a pull upwards opens the panel, which slides in
  assert.equal(page.slots.chatMenu, undefined)
  assert.equal(page.slots.strip.widget.options.w, 390)
  drag(page.slots.strip.widget, 430, 396)
  assert.ok(has('Карточка контакта') && has('Назад') && !starts('Ответ: Mac'))
  assert.equal(find('Карточка контакта').parent.kind, 4)
  assert.equal(page.slots.pBg.widget.parent.options.y + page.slots.pBg.widget.parent.options.h, 450)
  swipe() // closes the panel only
  assert.ok(!has('Карточка контакта') && has('Привет, это Мак'))
  // a swipe down over the panel, even starting on "Back", closes it and stays in the chat
  drag(page.slots.strip.widget, 430, 396)
  drag(find('Назад'), 300, 380)
  assert.ok(!has('Карточка контакта') && page.screen === 'chat')
  // a release on a button that had no press (a swipe ending on it) is no tap; neither is a
  // tap right after the panel opened (the pulling finger)
  drag(page.slots.strip.widget, 430, 396)
  find('Назад').click({ x: 195, y: 400 })
  run(50)
  assert.equal(page.screen, 'chat')
  swipe()
  const strip2 = page.slots.strip.widget
  strip2.on[2]({ x: 195, y: 430 })
  strip2.on[3]({ x: 195, y: 396 })
  strip2.on[1]({ x: 195, y: 396 })
  run(50)
  tap('Назад')
  run(50)
  assert.equal(page.screen, 'chat')
  swipe()
  // 0.8.4: while the chat scrolls (and just after) the strip takes no tap
  const view = page.view
  view.options.scroll_frame_func({ yoffset: -40 })
  press(page.slots.strip.widget)
  assert.ok(!starts('Ответ: Mac'))
  t.mock.timers.tick(500)
  view.options.scroll_complete_func({ yoffset: -80 })
  press(page.slots.strip.widget)
  assert.ok(!starts('Ответ: Mac'))
  t.mock.timers.tick(500)
  // and a release on the strip without a press on it is no tap either
  page.slots.strip.widget.click({ x: 195, y: 430 })
  t.mock.timers.tick(0)
  assert.ok(!starts('Ответ: Mac'))
  // a drag across a button is no tap
  drag(page.slots.strip.widget, 430, 396)
  const card = find('Карточка контакта')
  card.on[2]({ x: 100, y: 330 })
  card.on[3]({ x: 160, y: 330 })
  card.on[1]({ x: 160, y: 330 })
  run(100)
  assert.equal(page.screen, 'chat')
  swipe()
  assert.ok(texts().some(x => /^\d\d:\d\d$/.test(x)))
  assert.equal(page.slots.gpsIcon.widget.options.color, GREY)
  assert.equal(index().chats[A].unread, 0)
  assert.equal(sent(), 'GPS\n')
  reply('GPS off')

  // Reply "Да": PUT with a new id; queued, then delivered on !DLV.
  tap('Ответить')
  assert.ok(starts('Ответ: Mac · 0/192'))
  tap('абв')
  tap('3 ДЕЁЖЗ')
  t.mock.timers.tick(1100)
  tap('2 абвг')
  assert.ok(has('Да|'))
  tap('Готово')
  const put = new RegExp('^PUT ([0-9a-f]{32}) ' + A + ' d094d0b0\nGPS\n$').exec(sent())
  assert.ok(put)
  reply('ACK STORED ' + put[1])
  reply('GPS off')
  assert.ok(has('Да') && texts().some(x => /^\d\d:\d\d · в очереди$/.test(x)))
  assert.equal(index().pending[put[1]], A)
  reply('!DLV ' + put[1])
  assert.ok(texts().some(x => /^\d\d:\d\d · доставлено$/.test(x)))
  assert.equal(index().pending[put[1]], undefined)

  // 0.12.0: "Reply" held records a voice message (push-to-talk), then the review screen
  const strip = () => page.slots.strip.widget
  const vibs = vib.length, played = sounds.length
  strip().on[2]({ x: 195, y: 430 })
  t.mock.timers.tick(400)
  assert.equal(rec.on, false) // not yet: a tap is shorter
  t.mock.timers.tick(100)
  assert.equal(rec.on, true)
  assert.equal(rec.target, 'data://voice-rec.opus')
  assert.equal(vib.length, vibs + 1) // "speak now"
  t.mock.timers.tick(3000)
  settle()
  assert.ok(has('● Запись 3 с — отпустите'))
  assert.equal(page.slots.stripBg.widget.options.color, 0xff6b5c)
  strip().click({ x: 195, y: 430 }) // let go
  t.mock.timers.tick(0)
  assert.equal(rec.on, false)
  assert.equal(page.screen, 'voiceReview')
  assert.ok(starts('Голосовое для Mac: 3,2 с, 1 КБ') || starts('Голосовое для Mac: 3,'))
  assert.ok(has('Прослушать') && has('Отправить') && has('Перезаписать') && has('Отмена'))
  assert.ok(!starts('Ответ: Mac')) // the release was no tap
  tap('Прослушать')
  assert.equal(sounds.at(-1), 'data://voice-rec.opus')
  assert.ok(has('Остановить'))
  tap('Остановить')
  assert.ok(has('Прослушать'))
  // record again: with "Stop" on this screen
  tap('Перезаписать')
  assert.ok(starts('Голосовое для Mac: запись 0 с из 10') && has('Стоп'))
  t.mock.timers.tick(2000)
  tap('Стоп')
  assert.ok(starts('Голосовое для Mac: 2,'))
  // send: the recording goes to its own file, the chat shows it queued, the node gets it
  tap('Отправить')
  assert.equal(page.screen, 'chat')
  const voiceId = Object.keys(index().pending).find(k => files.has('voice-' + k + '.opus'))
  assert.ok(voiceId)
  assert.equal(files.has('voice-rec.opus'), false)
  const voiceCrc = crc32(new Uint8Array(files.get('voice-' + voiceId + '.opus')))
  assert.equal(sent(), 'VOICE BIN 1000 ' + voiceCrc + ' TO ' + A + ' ' + voiceId + '\n')
  reply('ACK VOICE BIN 0')
  assert.ok(texts().some(x => /^\d\d:\d\d · передача \d+ %$/.test(x)))
  assert.equal(sent().length, 1000)
  reply('ACK VOICE END 1000 ' + voiceCrc)
  assert.equal(sent(), 'GPS\n') // held while the file went
  reply('GPS off')
  assert.ok(has('▶ Голосовое 2,0 с') && texts().some(x => /^\d\d:\d\d · отправлено$/.test(x)))
  // its bubble plays it; a second tap stops it
  tap('▶ Голосовое 2,0 с')
  assert.equal(sounds.at(-1), 'data://voice-' + voiceId + '.opus')
  assert.ok(has('■ Голосовое 2,0 с'))
  tap('■ Голосовое 2,0 с')
  assert.ok(has('▶ Голосовое 2,0 с'))
  // the node gives it up: "not delivered" and "Retry"; the node still busy: tried again later
  reply('!NDLV ' + voiceId)
  assert.ok(texts().some(x => /^\d\d:\d\d · не доставлено$/.test(x)) && has('Повторить голосовое'))
  tap('Повторить голосовое')
  assert.equal(sent(), 'VOICE BIN 1000 ' + voiceCrc + ' TO ' + A + ' ' + voiceId + '\n')
  reply('ERR VOICE BUSY')
  assert.ok(texts().some(x => /^\d\d:\d\d · в очереди$/.test(x)) && !has('Повторить голосовое'))
  t.mock.timers.tick(15000)
  assert.equal(sent(), 'VOICE BIN 1000 ' + voiceCrc + ' TO ' + A + ' ' + voiceId + '\n')
  reply('ACK VOICE BIN 0')
  sent()
  reply('ACK VOICE END 1000 ' + voiceCrc)
  reply('!DLV ' + voiceId)
  assert.ok(texts().some(x => /^\d\d:\d\d · доставлено$/.test(x)))
  assert.equal(index().pending[voiceId], undefined)
  assert.equal(index().chats[A].last.text, 'Голосовое 2,0 с')
  // a hold let go at once is no message
  strip().on[2]({ x: 195, y: 430 })
  t.mock.timers.tick(500)
  strip().click({ x: 195, y: 430 })
  t.mock.timers.tick(0)
  assert.equal(page.screen, 'chat')
  settle()
  assert.ok(has('Слишком коротко — держите дольше'))
  t.mock.timers.tick(3000)
  settle()
  assert.ok(has('Ответить'))
  assert.ok(page.log.some(e => e.key === 'evVoiceShort'))
  // 0.12.1: a hold of about a second left an empty file ("Error: empty file", in English):
  // read again a little later, then "too short" in the app's language, in the chat
  rec.empty = true
  strip().on[2]({ x: 195, y: 430 })
  t.mock.timers.tick(500)
  t.mock.timers.tick(700)
  strip().click({ x: 195, y: 430 })
  t.mock.timers.tick(0)
  t.mock.timers.tick(400)
  settle()
  rec.empty = false
  assert.equal(page.screen, 'chat')
  assert.ok(has('Слишком коротко — держите дольше') && !texts().some(x => /empty|Ошибка/.test(x)))
  t.mock.timers.tick(3000)
  settle()
  // the watch's volume goes to the journal when a recording plays (once while it stays the same)
  assert.equal(page.log.filter(e => e.key === 'evVoiceVolume' && e.args[0] === 100).length, 1)
  vib.splice(vibs) // the "speak now" buzzes; the counts below are of message alerts
  sounds.splice(played)

  // The GPS icon while off: the warning first; a swipe cancels it.
  tap('GPS')
  assert.equal(sent(), 'GPS\n')
  reply('GPS off')
  assert.ok(starts('Включить GPS? Нода') && has('Включить GPS') && has('Отмена'))
  swipe()
  assert.ok(has('Привет, это Мак'))
  assert.equal(sent(), '')
  tap('GPS')
  assert.equal(sent(), 'GPS\n')
  reply('GPS off')
  tap('Включить GPS')
  assert.equal(sent(), 'SET gps=1\n')
  // shown as searching at once, before the node answers
  assert.ok(has('GPS ищет спутники…') && has('Выключить GPS') && !has('Разовая передача телеметрии'))
  assert.equal(find('GPS ищет спутники…').options.color, BLUE)
  reply(CONFIG.replace('gps=0', 'gps=1'))
  assert.equal(sent(), 'GPS\n')
  reply('GPS on fix=0 sats=0 hdop=99.99 view=5 snr=18 nmea=12/0')
  assert.ok(has('Видно спутников: 5 (18 дБГц)'))
  // while the menu is open: GPS again every 5 s
  t.mock.timers.tick(5000)
  assert.equal(sent(), 'GPS\n')
  reply('GPS on fix=0 sats=1 hdop=99.99 view=8 snr=24 nmea=40/0')
  assert.ok(has('Видно спутников: 8 (24 дБГц)'))
  // the fix: green, satellites, one-time telemetry and the beacon for this contact
  reply('!GPS fix')
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  assert.ok(has('GPS: координаты есть') && has('Видно спутников: 12 (31 дБГц)') && has('В решении спутников: 7'))
  assert.equal(find('GPS: координаты есть').options.color, GREEN)
  assert.ok(has('Разовая передача телеметрии') && has('Активировать GPS маяк') && !has('GPS маяк · Настройки'))
  tap('Разовая передача телеметрии')
  assert.ok(has('Отправить позицию контакту Mac?') && starts('Получатель увидит, где вы.') && has('Разовая передача'))
  tap('Отправить')
  // 0.8.0: with the text "📍 Позиция" as hex, so Sideband shows a message
  assert.equal(sent(), 'SENDLOC ' + A + ' hex:' + hex('📍 Позиция') + '\nGPS\n')
  reply('ACK STORED ' + P)
  reply(FIX)
  assert.ok(has('◎ Позиция отправлена') && has('Привет, это Мак'))
  assert.equal(page.slots.gpsIcon.widget.options.color, GREEN)
  assert.equal(index().pending[P], A)

  // The beacon: on for Mac from the GPS menu; its settings: interval (a refused one first),
  // "pause while not moving", send now, off.
  tap('GPS')
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  tap('Активировать GPS маяк')
  assert.equal(sent(), 'BEACON ADD ' + A + '\n')
  reply(beaconWith('', [A]))
  assert.ok(has('Маяк включён: каждые 10 мин') && has('Остановить маяк'))
  // the beacon's settings only under Settings (0.8.1)
  swipe()
  swipe()
  tapSlot('gearTap')
  tap('GPS маяк')
  assert.equal(sent(), 'BEACON\n')
  reply(beaconWith('', [A]))
  assert.ok(has('Получателей: 1 (можно до 6)') && has('Mac') && has('нажмите, чтобы убрать'))
  assert.ok(has('Маяк занимает 9 % лимита эфира'))
  assert.equal(find('Маяк занимает 9 % лимита эфира').options.color, GREEN)
  assert.ok(has('Интервал: 10 мин') && has('Не слать, пока стою: вкл') && has('Следующий через 9 мин 48 с'))
  assert.ok(has('Одна отправка ≈ 489 мс эфира') && has('Отправить сейчас') && has('Выключить маяк для всех'))
  tap('Интервал: 10 мин')
  assert.ok(has('1 мин · до 0') && has('5 мин · до 3') && has('• 10 мин · до 6') && has('60 мин · до 8'))
  assert.equal(page.slots.iv0_bg.widget.options.color, 0x3a1210) // too few for the recipient there: red
  assert.notEqual(page.slots.iv2_bg.widget.options.color, 0x3a1210)
  tap('1 мин · до 0')
  assert.equal(sent(), 'BEACON SET interval=60\n')
  reply('ERR AIRTIME 0')
  assert.ok(starts('Эфира хватит только на 0'))
  tap('5 мин · до 3')
  assert.equal(sent(), 'BEACON SET interval=300\n')
  reply(beaconWith('', [A]).replace('interval=600', 'interval=300').replace('max=6', 'max=3'))
  assert.ok(has('Интервал: 5 мин') && has('Получателей: 1 (можно до 3)'))
  tap('Не слать, пока стою: вкл')
  assert.equal(sent(), 'BEACON SET still=0\n')
  reply(beaconWith('', [A]).replace('interval=600', 'interval=300').replace('still=1', 'still=0'))
  assert.ok(has('Не слать, пока стою: выкл'))
  tap('Отправить сейчас')
  assert.equal(sent(), 'BEACON NOW\n')
  reply(beaconWith('', [A]).replace('pulses=0', 'pulses=1'))
  assert.ok(has('Последний раз: 0 из 0 дошли'))
  // while the screen is open the state is asked again every 5 s
  t.mock.timers.tick(5000)
  assert.equal(sent(), 'BEACON\n')
  reply(beaconWith('', [A]).replace('pulses=0', 'pulses=1').replace('last=0/0', 'last=1/1'))
  assert.ok(has('Последний раз: 1 из 1 дошли'))
  // near the limit: orange; over it (after slower radio settings): red, served in turn
  t.mock.timers.tick(5000)
  assert.equal(sent(), 'BEACON\n')
  reply(beaconWith('', [A, S]).replace('max=6', 'max=2').replace(/share=\d+/, 'share=33'))
  assert.equal(find('Получателей: 2 (можно до 2)').options.color, ORANGE)
  assert.ok(starts('Почти предел'))
  t.mock.timers.tick(5000)
  assert.equal(sent(), 'BEACON\n')
  reply(beaconWith('', [A, S]).replace('max=6', 'max=1').replace(/share=\d+/, 'share=66'))
  assert.equal(find('Получателей: 2 (можно до 1)').options.color, 0xff6b5c)
  assert.ok(starts('Получателей больше, чем'))
  t.mock.timers.tick(5000)
  assert.equal(sent(), 'BEACON\n')
  reply(beaconWith('', [A]))
  swipe() // back to the settings
  swipe()
  tap('Mac')
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  tap('GPS')
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  tap('Остановить маяк')
  assert.equal(sent(), 'BEACON DEL ' + A + '\n')
  reply(BEACON0)
  reply('LOC 0')
  assert.ok(has('Активировать GPS маяк') && !has('Остановить маяк'))
  swipe()

  // SENDLOC refused (the fix was lost): the journal says why
  tap('GPS')
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  tap('Разовая передача телеметрии')
  tap('Отправить')
  assert.equal(sent(), 'SENDLOC ' + A + ' hex:' + hex('📍 Позиция') + '\nGPS\n')
  reply('ERR NOFIX')
  reply('GPS on fix=0 sats=2 hdop=9.00 view=6 snr=20 nmea=140/0')
  assert.equal(page.log.at(-1).key, 'evError')
  assert.match(page.log.at(-1).args[0], /NOFIX/)
  assert.equal(page.slots.gpsIcon.widget.options.color, BLUE)
  // switched off from the GPS menu: grey again
  tap('GPS')
  assert.equal(sent(), 'GPS\n')
  reply('GPS on fix=0 sats=2 hdop=9.00 view=6 snr=20 nmea=140/0')
  tap('Выключить GPS')
  assert.equal(sent(), 'SET gps=0\n')
  assert.ok(has('GPS выключен') && has('Включить GPS'))
  reply(CONFIG)
  assert.equal(sent(), 'GPS\n')
  reply('GPS off')
  swipe()
  assert.equal(page.slots.gpsIcon.widget.options.color, GREY)

  // Back on the main screen: Mac is read (no orange dot anywhere), the stranger still grey.
  swipe()
  assert.equal(page.slots.unreadDot, undefined)
  assert.equal(dotOf('Mac'), null)
  assert.ok(/^.+ · Вы: Позиция отправле/.test(subOf('Mac'))) // the last message, own (cut at 34)
  assert.equal(dotOf('c0ffee00…'), GREY)
  // a new announce (!HEARD): kept for Contacts → Nearby
  reply('!HEARD ' + H2)
  assert.equal(sent(), 'HEARD 0\n')
  reply(heardLine(0, 2, H2, NOW - 5, 1, 'Ольга'))
  assert.deepEqual(page.sync.heard.map(h => h.name), ['Ольга', 'Sideband Bob'])
  // a long message from Mac (!MSG): its first part with MSG, the rest with PART; vibration
  // and the popup with its start
  const brightOnline = displayCalls.setPageBrightTime
  reply('!MSG ' + I3 + ' ' + A)
  assert.equal(displayCalls.setPageBrightTime, brightOnline) // 0.8.10: "Always online" is held anyway
  assert.equal(sent(), 'LIST\n')
  reply('LIST 1 0 ' + I3)
  assert.equal(sent(), 'READ ' + I3 + '\n')
  reply(msgLine(I3, A, NOW + 30, 'Длинное ', '02'))
  assert.equal(sent(), 'PART ' + I3 + ' 15\n')
  reply('PART ' + I3 + ' 15 33 ' + hex('сообщение'))
  assert.equal(sent(), 'DONE ' + I3 + '\n')
  reply('ACK DONE ' + I3)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  assert.equal(page.slots.unreadDot.widget.options.color, ORANGE)
  assert.equal(dotOf('Mac'), ORANGE)
  assert.equal(countOf('Mac'), '1') // the earlier ones were read
  assert.equal(vib.length, 3)
  assert.deepEqual([page.slots.popName.widget.text, page.slots.popText0.widget.text], ['Mac', 'Длинное сообщение'])
  // while the card is up, a swipe closes it (and stays on the screen)
  swipe()
  assert.equal(page.slots.popName, undefined)
  assert.equal(page.screen, 'main')

  // The stranger's chat: no GPS icon, the older messages behind "Earlier"; the card gives
  // the alias, which makes the stranger trusted.
  tap('c0ffee00…')
  assert.equal(sent(), '')
  assert.ok(has('hello from a stranger') && has('Ранее (15)') && !has('GPS') && !has('old 0'))
  // the long one: 12 lines, the last ending in "…"; the filled corner shows all 18 and folds
  assert.equal(linesOf('слово').length, 12)
  assert.equal(linesOf('слово').at(-1), 'слово слово слово слово…')
  const corner = Object.keys(page.slots).find(k => k.includes('_corner_down'))
  assert.equal(page.slots[corner].widget.kind, 5)
  assert.equal(page.slots[corner].widget.options.src, 'corner-green-in-down.png')
  tapMore()
  // 0.8.3: unfolded, the up image is new: the touch area must be made after it (above it)
  const order = Array.from(widgets)
  const up = Object.keys(page.slots).find(k => k.includes('_corner_up'))
  const area = Object.keys(page.slots).find(k => k.includes('_more_up'))
  assert.ok(up && area && order.indexOf(page.slots[area].widget) > order.indexOf(page.slots[up].widget))
  // 0.8.4: a larger corner (76 px) and touch area (160 x 120)
  assert.deepEqual([page.slots[area].widget.options.w, page.slots[area].widget.options.h], [160, 120])
  assert.equal(linesOf('слово').length, 18)
  assert.equal(linesOf('слово').at(-1), 'слово слово')
  tapMore()
  assert.equal(linesOf('слово').length, 12)
  tap('Ранее (15)')
  assert.ok(has('old 0') && !has('Ранее (15)'))
  drag(page.slots.strip.widget, 430, 396)
  tap('Карточка контакта')
  assert.ok(has('Нода его не слышала') && has('Задать псевдоним'))
  tap('Задать псевдоним')
  tap('абв')
  for (let i = 0; i < 4; i++) tap('9 ЬЭЮЯ')
  t.mock.timers.tick(1100)
  tap('5 мноп'); tap('5 мноп')
  tap('Готово')
  assert.ok(has('Псевдоним: Ян'))
  swipe()
  assert.ok(has('Ян') && has('GPS'))
  swipe()
  assert.equal(dotOf('Ян'), null)
  assert.equal(countOf('Ян'), null)
  assert.ok(/^[12] мин назад · hello from a/.test(subOf('Ян'))) // 0.12.0: the voice part above takes ~25 s
  assert.equal(dotOf('Mac'), ORANGE)

  // Contacts (the icon in the header): aliases with their dots, then the announces (Nearby).
  tapSlot('peopleTap')
  assert.equal(sent(), 'CONTACTS\n')
  reply('CONTACTS 0 0')
  assert.ok(has('Mac') && has('Ян') && has('Рядом') && has('Ольга') && has('Sideband Bob'))
  assert.match(subOf('Ольга'), /^(только что|1 мин назад) · хопов: 1$/)
  assert.equal(dotOf('Mac'), ORANGE)
  assert.equal(dotOf('Ян'), null)
  tap('Mac')
  assert.ok(has('Длинное сообщение'))
  assert.equal(sent(), 'GPS\n')
  reply('GPS off')
  swipe()
  assert.equal(dotOf('Mac'), null)

  // Telemetry settings: read with TEL, each tap one TEL key=value, the reply is the new state.
  swipe()
  tapSlot('gearTap')
  assert.ok(has('RNode Reticulim · защищено') && has('Отключить')) // the connection lives here now
  tap('Телеметрия')
  assert.equal(sent(), 'TEL\n')
  reply(TEL)
  assert.ok(has('Точность: точно') && has('Высота: вкл') && has('Батарея: вкл') && has('Температура ноды: выкл'))
  assert.ok(has('Сигнал: выкл') && has('Статус: выкл') && has('Состояние ноды: выкл') && has('Текст статуса: —'))
  tap('Точность: точно')
  assert.equal(sent(), 'TEL prec=1\n')
  reply(TEL.replace('prec=0', 'prec=1'))
  assert.ok(has('Точность: ~100 м'))
  tap('Температура ноды: выкл')
  assert.equal(sent(), 'TEL temp=1\n')
  reply(TEL.replace('prec=0', 'prec=1').replace('temp=0', 'temp=1'))
  assert.ok(has('Температура ноды: вкл'))
  tap('Текст статуса: —')
  tap('абв')
  tap('5 МНОП'); tap('5 МНОП'); tap('5 МНОП')
  t.mock.timers.tick(1100)
  tap('4 ийкл'); tap('4 ийкл'); tap('4 ийкл')
  assert.ok(has('Ок|'))
  tap('Готово')
  assert.equal(sent(), 'TEL text=d09ed0ba\n')
  reply(TEL.replace('prec=0', 'prec=1').replace('temp=0', 'temp=1').replace('text=', 'text=d09ed0ba'))
  assert.ok(has('Текст статуса: Ок'))
  tap('Сигнал: выкл')
  assert.equal(sent(), 'TEL sig=1\n')
  reply('ERR INVALID sig=1')
  assert.ok(has('Нода ответила: ERR INVALID sig=1') && has('Сигнал: выкл'))

  // Journal: the former console.
  swipe()
  tap('Журнал')
  assert.ok(texts().some(x => /^\d\d:\d\d:\d\d Приложение запущено$/.test(x)))
  swipe()

  // Battery modes: economy lets the screen go off (and may reopen after sleep); the
  // scheduled check (0.8.2) sets no alarm while the app is open, only when it closes.
  tap('Автономность: Всегда на связи')
  assert.ok(has('• Всегда на связи') && has('Экономный') && has('Проверка по расписанию'))
  assert.ok(has('Вибрация при сообщении: вкл') && has('Всплывающее окно: вкл'))
  const resets = displayCalls.resetPageBrightTime || 0
  tap('Экономный')
  assert.equal(settings().autonomy, 'economy')
  assert.equal(displayCalls.resetPageBrightTime, resets + 1) // the screen may go off again
  // 0.9.0: economy and periodic reopen the app on waking after the watch closed it (no
  // "Reopen after sleep" toggle any more)
  assert.equal(relaunch.at(-1), true)
  assert.ok(!has('Открывать снова после сна: выкл'))
  tap('Проверка по расписанию')
  assert.equal(relaunch.at(-1), true)
  assert.equal(alarms.length, 0)
  assert.ok(has('Проверять каждые: 5 мин') && starts('Проверка может на несколько'))
  tap('Проверять каждые: 5 мин')
  assert.equal(settings().checkMinutes, 10)
  assert.equal(alarms.length, 0)
  tap('Вибрация при сообщении: вкл')
  assert.equal(settings().vibrate, false)
  const vibOn = vib.length
  tap('Вибрация при сообщении: выкл')
  assert.equal(vib.length, vibOn + 1) // 0.8.8: switched on, it vibrates once to show it
  // 0.8.4: the sound: off -> click (played once) -> watch sound; 0.8.8: no "Test the click"
  tap('Звук при сообщении: выкл')
  assert.equal(settings().soundMode, 'click')
  assert.deepEqual(sounds, ['click.mp3'])
  assert.equal(page.log.at(-1).key, 'evSoundOk')
  assert.ok(!has('Проверить щелчок'))
  tap('Звук при сообщении: щелчок')
  assert.equal(settings().soundMode, 'system')
  assert.ok(starts('Звук и вибрацию'))
  tap('Звук при сообщении: звук часов')
  tap('Звук при сообщении: выкл')
  assert.equal(settings().soundMode, 'click')
  tap('Вид окна: на весь экран')
  assert.equal(settings().notifyStyle, 'system')
  assert.ok(permissions.some(p => p.includes('device:os.notification')))
  const kept = displayCalls.setPageBrightTime
  tap('Всегда на связи')
  assert.equal(settings().alarmId, 0)
  assert.equal(displayCalls.setPageBrightTime, kept + 1)
  swipe()

  // Interface size: larger buttons and keys; back to normal.
  tap('Размер интерфейса: Обычный')
  tap('Крупный')
  assert.equal(settings().scale, 'large')
  assert.equal(page.slots.back_bg.widget.options.h, 59) // 47 * 1.25
  swipe()
  // 0.11.3: a long journal entry stays whole at the larger size, in one wrapped TEXT
  // (22 Dec 2026 it was cut into rows of 32 characters and each again to 27 with "…")
  const longEntry = 'Bluetooth: без ответа, 4880 байт: одна дошла; req ok 5863 ms 0.81 KB/s, c2 no: ERR VOICE TIMEOUT 4636; дальше с ответом'
  page.note('evFastTest', [4880, 'одна дошла', 'req ok 5863 ms 0.81 KB/s, c2 no: ERR VOICE TIMEOUT 4636', 'с ответом'])
  tap('Журнал')
  const entry = Array.from(widgets).find(w => w.kind === 1 && typeof w.text === 'string' && w.text.endsWith(longEntry))
  assert.ok(entry, texts().join(' | '))
  assert.ok(/^\d\d:\d\d:\d\d Bluetooth/.test(entry.text) && !entry.text.includes('…'))
  assert.ok(entry.options.h >= 3 * 30) // three lines or more at 24 * 1.25 px
  swipe()
  tap('Телеметрия')
  assert.equal(sent(), 'TEL\n')
  reply(TEL)
  tap('Текст статуса: —')
  assert.equal(page.slots.kb0_bg.widget.options.h, 70) // 56 * 1.25
  assert.equal(page.slots.kb0_bg.widget.parent.kind, 4) // the keys scroll in the container
  swipe()
  swipe()
  tap('Размер интерфейса: Крупный') // 0.8.1: a long label scrolls (whole text) at the larger sizes
  tap('Обычный')
  assert.equal(page.slots.back_bg.widget.options.h, 47)
  swipe()

  // The node settings: switching GPS on there shows the same warning; only the draft changes.
  tap('Удалённая нода')
  assert.equal(sent(), 'CONFIG\nNAME\n')
  reply(CONFIG)
  reply('NAME 5265746963756c696d2054313134 "Reticulim T114"')
  tap('GPS: выкл')
  assert.ok(starts('Включить GPS? Нода'))
  swipe()
  assert.ok(has('GPS: выкл') && has('Обновить'))
  tap('GPS: выкл')
  tap('Отмена')
  assert.ok(has('GPS: выкл'))
  tap('GPS: выкл')
  tap('Включить GPS')
  assert.ok(has('• GPS: вкл') && has('Применить (1)'))
  assert.equal(sent(), '')
  tap('• GPS: вкл') // switching off needs no warning
  assert.ok(has('GPS: выкл') && has('Обновить'))
  // 0.8.1: slower radio settings with beacon recipients: the Apply screen warns (the node's
  // airtime formula on the watch)
  page.sync.beacon = { ...page.sync.beacon, count: 2, hashes: [A, S], tel: 72, interval: 600 }
  tap('SF: 7')
  tap('SF 12')
  tap('Применить (1)')
  assert.ok(starts('Маяк: эфира хватит на 0'))
  tap('Отмена')
  tap('Сбросить изменения')
  tap('SF: 7')
  tap('SF 8')
  tap('Применить (1)')
  assert.ok(!starts('Маяк: эфира')) // SF8 still fits two every 10 min at 1 %
  tap('Отмена')
  tap('Сбросить изменения')
  // a message with the system style: the watch's notification, no own vibration or card;
  // with the click
  const vibNow = vib.length
  reply('!MSG ' + I4.replace('a4', 'a5') + ' ' + A)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 1 0 ' + 'a5'.repeat(16))
  assert.equal(sent(), 'READ ' + 'a5'.repeat(16) + '\n')
  reply(msgLine('a5'.repeat(16), A, NOW + 300, 'системное окно'))
  assert.equal(sent(), 'DONE ' + 'a5'.repeat(16) + '\n')
  reply('ACK DONE ' + 'a5'.repeat(16))
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  assert.deepEqual([notes.at(-1).title, notes.at(-1).content], ['Mac', 'системное окно'])
  assert.deepEqual(notes.at(-1).actions, [{ text: 'Открыть', file: 'page/index', param: 'chat:' + A }])
  assert.equal(vib.length, vibNow)
  assert.equal(page.slots.popName, undefined)
  assert.equal(sounds.length, 2) // the system's own sound, not ours (2: the samples of the click above)
  page.onDestroy()

  // Restart without the node: the chats come back from the files; the connection is
  // cancelled in the settings.
  widgets.clear()
  page.build()
  settle()
  assert.equal(page.slots.title.widget.options.color, TITLE_YELLOW)
  tapSlot('gearTap')
  assert.ok(has('RNode Reticulim · подключение…'))
  tap('Отмена')
  assert.ok(has('RNode Reticulim · не подключена') && has('Подключить'))
  swipe()
  assert.equal(page.slots.title.widget.options.color, 0xff3b30)
  assert.ok(has('Mac') && has('Ян') && !has('Sideband Bob'))
  tap('Mac')
  assert.ok(has('Длинное сообщение') && has('Да') && has('◎ Позиция отправлена'))
  assert.ok(texts().some(x => /^\d\d:\d\d · доставлено$/.test(x)))
  assert.ok(has('Нет связи') && !has('Ответить'))
  page.onDestroy()

  // The periodic check (0.8.4): the alarm opened the app ("check"); the main screen shows
  // while the inbox comes over, a new message shows as the card with vibration and click;
  // the app then stays on the main screen and lets the screen go off; the system closing
  // it (screen off) sets the next check.
  globalThis.getApp = () => ({ globalData: { launch: 'check' } })
  const saved = settings()
  // "Cancel" above set manualOffline: a check then does not connect (0.8.2); not here
  files.set(SETTINGS_FILE, JSON.stringify({ ...saved, autonomy: 'periodic', alarmId: 43, manualOffline: false,
    soundMode: 'click', vibrate: true, notifyStyle: 'app' }))
  widgets.clear()
  const vibBefore = vib.length, soundsBefore = sounds.length
  const alarmsBefore = alarms.length, notesBefore = notes.length
  page.build()
  settle()
  assert.equal(screenOff.length, 0)
  assert.ok(page.slots.title && has('Mac')) // the main screen, not black
  // 0.8.7: no alarm while the app runs, a check included: the next one counts from the
  // moment the screen goes off
  assert.deepEqual(cancelled.slice(-1), [43])
  assert.equal(alarms.length, alarmsBefore)
  connect()
  // the position sent earlier is still open: asked after with GET
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nGET ' + P + '\nBEACON\nLOC\n')
  reply('LIST 1 0 ' + I4)
  reply('HEARD 0')
  reply('GPS off')
  reply('DELIVERED ' + P)
  reply(BEACON0)
  reply('LOC 0')
  assert.equal(sent(), 'READ ' + I4 + '\n')
  reply(msgLine(I4, A, NOW + 600, 'Вечером встреча'))
  assert.equal(sent(), 'DONE ' + I4 + '\n')
  reply('ACK DONE ' + I4)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  assert.equal(page.slots.popName.widget.text, 'Mac')
  assert.equal(page.slots.popText0.widget.text, 'Вечером встреча')
  assert.equal(vib.length, vibBefore + 1)
  assert.equal(sounds.length, soundsBefore + 1)
  assert.equal(notes.length, notesBefore) // no system notification
  const resetsBefore = displayCalls.resetPageBrightTime || 0
  t.mock.timers.tick(10000) // the card's 10 s are over
  settle()
  assert.equal(page.slots.popName, undefined)
  assert.equal(homes.length + exits.length, 0) // 0.8.4: stays on the main screen
  assert.ok(page.slots.title)
  assert.equal(displayCalls.resetPageBrightTime, resetsBefore + 1) // the screen may go off now
  // the screen goes off: at once the link goes and the next check is set from now (one-shot,
  // checkMinutes ahead); 0.9.0: the app pauses where it is (no watch face) and the watch
  // reopens it on waking
  const homesBefore = homes.length
  screenTo(false)
  assert.equal(page.link.state, 'idle')
  assert.equal(alarms.length, alarmsBefore + 1)
  assert.deepEqual([alarms.at(-1).url, alarms.at(-1).param, alarms.at(-1).delay, alarms.at(-1).repeat_type],
    ['page/index', 'check', 600, undefined])
  t.mock.timers.tick(400)
  assert.equal(homes.length + exits.length, homesBefore)
  assert.equal(relaunch.at(-1), true)
  // the page lived on and the screen comes on again: the session goes on, connected again,
  // with no alarm while it is open
  const cancelledBefore = cancelled.length
  screenTo(true)
  settle()
  assert.equal(page.checking, false)
  assert.ok(['scanning', 'connecting'].includes(page.link.state))
  assert.equal(cancelled.length, cancelledBefore + 1)
  assert.equal(settings().alarmId, 0)
  assert.ok(page.log.some(e => e.key === 'evResume'))
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  // dark again; the watch closes the paused page: its alarm stands (not set again)
  screenTo(false)
  const alarmsPaused = alarms.length
  page.onDestroy()
  assert.equal(alarms.length, alarmsPaused)
  assert.equal(alarms.at(-1).param, 'check')

  // A check without new messages stays on the main screen too.
  screen.on = true
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  const homesQuiet = homes.length
  t.mock.timers.tick(400)
  assert.equal(homes.length, homesQuiet)
  assert.equal(page.slots.popName, undefined)
  screenTo(false)
  page.onDestroy()

  // 0.8.5: a check follows the window setting: "system" gives the watch's notification, no
  // card; so does a check with the screen off (nobody would see the card)
  const checkWith = (patch, id, text) => {
    files.set(SETTINGS_FILE, JSON.stringify({ ...settings(), ...patch }))
    widgets.clear()
    page.build()
    settle()
    connect()
    assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
    reply('LIST 1 0 ' + id)
    reply('HEARD 0')
    reply('GPS off')
    reply(BEACON0)
  reply('LOC 0')
    assert.equal(sent(), 'READ ' + id + '\n')
    reply(msgLine(id, A, NOW + 650, text))
    assert.equal(sent(), 'DONE ' + id + '\n')
    reply('ACK DONE ' + id)
    assert.equal(sent(), 'LIST\n')
    reply('LIST 0 0')
  }
  screen.on = true
  let notesNow = notes.length
  checkWith({ notifyStyle: 'system' }, 'b1'.repeat(16), 'системное при проверке')
  assert.equal(notes.length, notesNow + 1)
  assert.deepEqual([notes.at(-1).title, notes.at(-1).content], ['Mac', 'системное при проверке'])
  assert.equal(page.slots.popName, undefined)
  screenTo(false)
  page.onDestroy()
  screen.on = false
  notesNow = notes.length
  checkWith({ notifyStyle: 'app' }, 'b2'.repeat(16), 'в темноте')
  assert.equal(notes.length, notesNow + 1)
  assert.equal(page.slots.popName, undefined)
  page.onDestroy()

  // A touch during a check makes it a normal session: "Open" on the card opens the chat.
  screen.on = true
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 1 0 ' + 'a6'.repeat(16))
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  assert.equal(sent(), 'READ ' + 'a6'.repeat(16) + '\n')
  reply(msgLine('a6'.repeat(16), A, NOW + 700, 'Иду'))
  assert.equal(sent(), 'DONE ' + 'a6'.repeat(16) + '\n')
  reply('ACK DONE ' + 'a6'.repeat(16))
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  tap('Открыть')
  assert.equal(page.screen, 'chat')
  assert.equal(page.checking, false)
  screenTo(false)
  page.onDestroy()

  // Leaving the app in periodic mode (0.8.4): a swipe back on the main screen asks first.
  // "Cancel" stays; "Exit" leaves and stops the checks; "Keep in background" goes to the
  // watch face and keeps them.
  globalThis.getApp = () => ({ globalData: { launch: '' } })
  screen.on = true
  widgets.clear()
  page.build()
  settle()
  assert.equal(settings().alarmId, 0) // an open app has no check alarm
  // 0.9.0: the screen went off in the chat opened from the card: the watch opened the app
  // again there (resume kept by the pause, used once)
  assert.equal(page.screen, 'chat')
  assert.ok(has('Иду'))
  assert.equal(settings().resume, null)
  assert.equal(gesture(4), true)
  settle()
  assert.equal(page.screen, 'main')
  assert.equal(gesture(4), true)
  settle()
  assert.ok(starts('Выйти из Reticulim Watch?') && has('Выйти') && has('Оставить в фоне') && has('Отмена'))
  tap('Отмена')
  assert.equal(page.screen, 'main')
  assert.equal(gesture(4), true)
  settle()
  tap('Выйти')
  t.mock.timers.tick(400) // 0.8.6: the BLE link is released first
  assert.equal(exits.length, 1)
  assert.equal(relaunch.at(-1), false) // 0.9.0: the session is over: no reopening on waking
  let count = alarms.length
  page.onDestroy()
  assert.equal(alarms.length, count) // no next check
  assert.equal(settings().alarmId, 0)

  widgets.clear()
  page.build()
  settle()
  assert.equal(gesture(4), true)
  settle()
  const homesBg = homes.length
  tap('Оставить в фоне')
  t.mock.timers.tick(400)
  assert.equal(homes.length, homesBg + 1)
  count = alarms.length
  page.onDestroy()
  assert.equal(alarms.length, count + 1) // the checks go on
  assert.ok(settings().alarmId > 0)

  // 0.8.7: left on the main screen, the screen goes off (by itself or by the palm): at once
  // no more reading from the node (a message now stays there, no sound) and the next check is
  // set from this moment; 0.9.0: the app stays where it is (paused), no watch face
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  const homesNow = homes.length, soundsNow = sounds.length, notesNow2 = notes.length
  count = alarms.length
  screenTo(false)
  assert.equal(page.link.state, 'idle')
  assert.equal(alarms.length, count + 1)
  assert.equal(page.log.at(-1).key, 'evSleep')
  reply('!MSG ' + 'c1'.repeat(16) + ' ' + A) // too late: the link is gone
  assert.equal(sent(), '')
  assert.equal(sounds.length, soundsNow)
  assert.equal(notes.length, notesNow2)
  t.mock.timers.tick(400)
  assert.equal(homes.length, homesNow)
  // 0.9.0: the watch shows the paused page again without a screen event: a touch goes on
  screen.on = true
  tapSlot('gearTap')
  assert.ok(['scanning', 'connecting'].includes(page.link.state))
  assert.equal(page.asleep, false)
  page.onDestroy()

  // 0.9.0: the watch keeps the paused page and its alarm does nothing: a little after the
  // alarm was due the page checks by itself, with the screen dark: the watch's notification
  // for the new message, then paused again with the next check set
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  screenTo(false)
  assert.equal(page.link.state, 'idle')
  const alarmsSelf = alarms.length, notesSelf = notes.length
  t.mock.timers.tick(10 * 60000 + 29000)
  assert.equal(page.link.state, 'idle') // not yet: the alarm's turn first
  t.mock.timers.tick(2000)
  assert.ok(['scanning', 'connecting'].includes(page.link.state))
  assert.ok(page.log.some(e => e.key === 'evCheckSelf'))
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  const K1 = 'e9'.repeat(16)
  reply('LIST 1 0 ' + K1)
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  assert.equal(sent(), 'READ ' + K1 + '\n')
  reply(msgLine(K1, A, NOW + 800, 'пока экран тёмный'))
  assert.equal(sent(), 'DONE ' + K1 + '\n')
  reply('ACK DONE ' + K1)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  assert.equal(notes.length, notesSelf + 1)
  assert.equal(notes.at(-1).content, 'пока экран тёмный')
  assert.equal(page.link.state, 'idle')
  assert.equal(alarms.length, alarmsSelf + 1)
  assert.equal(page.asleep, true)
  page.onDestroy()
  screen.on = true

  // 0.8.10: a message that comes with the screen on, just before the watch would dim it,
  // keeps the screen on READ_HOLD_MS (15 s) from the event and again from the card; then the
  // watch's own timeout is back. A palm during the hold still ends the session.
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  const J1 = 'd1'.repeat(16), J2 = 'd2'.repeat(16)
  const brightNow = displayCalls.setPageBrightTime || 0, resetNow = displayCalls.resetPageBrightTime || 0
  reply('!MSG ' + J1 + ' ' + A)
  assert.equal(displayCalls.setPageBrightTime, brightNow + 1) // held from the event on
  assert.equal(sent(), 'LIST\n')
  t.mock.timers.tick(1000)
  reply('LIST 1 0 ' + J1)
  assert.equal(sent(), 'READ ' + J1 + '\n')
  reply(msgLine(J1, A, NOW + 40, 'перед сном'))
  assert.equal(sent(), 'DONE ' + J1 + '\n')
  reply('ACK DONE ' + J1)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  assert.equal(page.slots.popText0.widget.text, 'перед сном')
  assert.equal(displayCalls.setPageBrightTime, brightNow + 1) // one hold, its time restarted
  t.mock.timers.tick(14000)
  assert.equal(displayCalls.resetPageBrightTime || 0, resetNow) // 15 s from the card: still held
  t.mock.timers.tick(1500)
  assert.equal(displayCalls.resetPageBrightTime, resetNow + 1) // the watch's timeout again
  assert.equal(page.link.state, 'online')
  // another one, and the palm at once: the hold ends, the app sleeps as before
  reply('!MSG ' + J2 + ' ' + A)
  assert.equal(displayCalls.setPageBrightTime, brightNow + 2)
  screenTo(false)
  assert.equal(displayCalls.resetPageBrightTime, resetNow + 2)
  assert.equal(page.link.state, 'idle')
  assert.equal(page.log.at(-1).key, 'evSleep')
  t.mock.timers.tick(20000)
  assert.equal(displayCalls.resetPageBrightTime, resetNow + 2)
  page.onDestroy()
  screen.on = true

  // Economy (0.8.7): the screen going off drops the link too (the system closes the app);
  // should the page live on, the screen coming on connects again.
  files.set(SETTINGS_FILE, JSON.stringify({ ...settings(), autonomy: 'economy' }))
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  count = alarms.length
  const homesEco = homes.length
  const brightEco = displayCalls.setPageBrightTime, resetEco = displayCalls.resetPageBrightTime
  reply('!MSG ' + 'e1'.repeat(16) + ' ' + A) // 0.8.10: held in economy too
  assert.equal(displayCalls.setPageBrightTime, brightEco + 1)
  assert.equal(sent(), 'LIST\n')
  reply('LIST 0 0')
  screenTo(false)
  assert.equal(displayCalls.resetPageBrightTime, resetEco + 1)
  assert.equal(page.link.state, 'idle')
  t.mock.timers.tick(400)
  assert.equal(homes.length, homesEco) // the system closes it, not the app
  assert.equal(alarms.length, count)
  screenTo(true)
  settle()
  assert.ok(['scanning', 'connecting'].includes(page.link.state))
  page.onDestroy()
  files.set(SETTINGS_FILE, JSON.stringify({ ...settings(), autonomy: 'periodic' }))

  // The home key or a swipe the app did not see: the page goes while the screen is on: the
  // user left; no next check.
  widgets.clear()
  page.build()
  settle()
  count = alarms.length
  page.onDestroy()
  assert.equal(alarms.length, count)
  assert.equal(settings().alarmId, 0)

  // The notification's "Open": the page starts with "chat:<hash>" and opens that chat; an
  // open app has no check alarm, closing it by the screen going off sets the next one.
  globalThis.getApp = () => ({ globalData: { launch: 'chat:' + A } })
  widgets.clear()
  const before = alarms.length
  page.build()
  settle()
  assert.equal(page.screen, 'chat')
  assert.ok(has('Вечером встреча'))
  assert.equal(settings().alarmId, 0)
  screenTo(false)
  page.onDestroy()
  assert.ok(alarms.length > before)
  assert.deepEqual([alarms.at(-1).param, alarms.at(-1).delay], ['check', 600])

  // 0.8.8: the badge says 99+ above 99 unread and is wider for more digits
  page.feedRow({ id: 'zz', label: 'Z', sub: '', dot: ORANGE, count: 7 }, 0)
  const w1 = page.slots.zz_dot.widget.options.w
  assert.equal(page.slots.zz_n.widget.text, '7')
  page.feedRow({ id: 'zz', label: 'Z', sub: '', dot: ORANGE, count: 150 }, 0)
  assert.equal(page.slots.zz_n.widget.text, '99+')
  assert.ok(page.slots.zz_dot.widget.options.w > w1)

  // 0.9.0: a position from Mac (!LOC): kept on the watch; on the main screen, in the chat
  // (opens "Where"), on the "Where" screen (distance, direction, arrow north up, then by the
  // compass), a position request (ASKLOC), the radar, the source of the own position.
  globalThis.getApp = () => ({ globalData: { launch: '' } })
  files.set(SETTINGS_FILE, JSON.stringify({ ...settings(), autonomy: 'online', posSource: 'node', resume: null }))
  screen.on = true
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply(FIX) // the node's own position: 39.477873, -0.327779, 17.5 m
  reply(BEACON0)
  reply('LOC 0')
  const locLine = 'LOC 0 1 ' + A + ' 39485473 -317879 2000 850 412 27050 ' + (NOW + 900) + ' ' + (NOW + 905) + ' ' + (NOW + 906) + ' 64 1'
  reply('!LOC ' + A)
  assert.equal(sent(), 'LOC ' + A + '\n')
  reply(locLine)
  const keptPos = JSON.parse(files.get('reticulim-positions.json'))[A]
  assert.deepEqual([keptPos.lat, keptPos.lon, keptPos.acc, keptPos.at, keptPos.battery, keptPos.verified], [39.485473, -0.317879, 8.5, NOW + 900, 64, true])
  settle()
  assert.ok(subOf('Mac').startsWith('только что · ◎ 1,2 км СВ'))
  // the chat: the position at the bottom
  tap('Mac')
  assert.equal(sent(), 'GPS\n') // a trusted chat asks for the GPS state
  reply(FIX)
  assert.ok(has('◎ 1,2 км СВ · только что'))
  tap('◎ 1,2 км СВ · только что')
  assert.equal(page.screen, 'where')
  assert.equal(sent(), 'LOC ' + A + '\n')
  reply(locLine)
  assert.equal(page.slots.title.widget.text, 'Mac')
  assert.equal(page.slots.wh_head.widget.text, '1,2 км СВ')
  const arrow = () => page.slots.wh_arrow_green.widget.options
  assert.equal(arrow().angle, 45)
  assert.equal(arrow().src, 'arrow-green.png')
  assert.ok(has('±9 м · только что') && has('высота +3 м · 4 км/ч'))
  assert.ok(has('Моя позиция: GPS ноды, 0 с назад'))
  assert.ok(starts('Компас не откалиброван'))
  assert.equal(compass.on, true)
  assert.equal(page.slots.wh_n.widget.options.y, page.slots.wh_ring.widget.options.center_y - 90 - 14) // N at the top
  // the compass calibrated, the watch's 12 o'clock to the east: the arrow turns left
  compass.ok = true
  compass.angle = 90
  compass.cb()
  settle()
  assert.equal(arrow().angle, 315)
  assert.ok(!starts('Компас не откалиброван'))
  compass.angle = 92 // under 4 degrees: nothing new
  compass.cb()
  settle()
  assert.equal(arrow().angle, 315)
  // the node's GPS is asked every 5 s while it is open
  t.mock.timers.tick(5000)
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  // a position request
  tap('Запросить позицию')
  assert.equal(sent(), 'ASKLOC ' + A + '\n')
  reply('ACK STORED ' + 'a7'.repeat(16))
  settle()
  assert.ok(starts('Запрос ушёл.'))
  // the radar: Mac to the north-east (heading 90: drawn up-left), the outer ring 2 km
  tap('Радар')
  assert.equal(page.screen, 'radar')
  assert.ok(has('Внешний круг: 2 км'))
  const dot = page.slots.rd_dot0.widget.options
  const me = page.slots.rd_me.widget.options
  assert.equal(dot.color, ORANGE)
  assert.ok(dot.center_x < me.center_x && dot.center_y < me.center_y)
  assert.equal(subOf('Mac'), '1,2 км СВ · только что')
  swipe()
  assert.equal(page.screen, 'where')
  swipe()
  assert.equal(page.screen, 'chat')
  assert.equal(compass.on, false) // off again outside "Where" and the radar
  swipe()
  // the source of the own position: the node's GPS is offered while it has a fresh fix
  tapSlot('gearTap')
  tap('Моя позиция: GPS ноды')
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  settle()
  assert.ok(has('• GPS ноды') && has('GPS часов') && starts('GPS часов заметно расходует'))
  tap('GPS часов')
  assert.equal(settings().posSource, 'watch')
  assert.equal(sent(), 'GPS\n') // drawn again: asked again
  // the node's GPS switched off meanwhile: not offered, the reason instead
  reply('GPS off')
  settle()
  assert.ok(has('• GPS часов'))
  assert.ok(!has('GPS ноды') && starts('GPS ноды сейчас недоступен: GPS') && has('на ноде выключен.'))
  swipe()
  assert.ok(has('Моя позиция: GPS часов'))
  swipe()
  // "Where" with the watch's GPS: it runs only there; searching, then a fix
  tap('Mac')
  assert.equal(sent(), 'GPS\n')
  reply(FIX)
  tap('◎ Позиция: только что')
  assert.equal(sent(), 'LOC ' + A + '\n')
  reply(locLine)
  assert.equal(geo.on, true)
  assert.ok(has('Нет своей позиции: GPS часов') && has('ищет спутники'))
  assert.equal(page.slots.wh_head.widget.text, 'Нет своей позиции')
  geo.status = 'A'
  geo.lat = 39.477873
  geo.lon = -0.327779
  geo.cb()
  settle()
  assert.equal(page.slots.wh_head.widget.text, '1,2 км СВ')
  assert.ok(has('Моя позиция: GPS часов, 0 с'))
  // 0.9.1: the app switches the watch's GPS on itself; the switch keeps it off (saved)
  tap('Выключить GPS часов')
  assert.equal(geo.on, false)
  assert.equal(settings().watchGps, false)
  assert.ok(has('Нет своей позиции: GPS часов') && has('выключен') && has('Включить GPS часов'))
  tap('Радар')
  assert.equal(geo.on, false) // still off on the radar
  assert.ok(has('Включить GPS часов'))
  swipe()
  tap('Включить GPS часов')
  assert.equal(geo.on, true)
  assert.equal(settings().watchGps, true)
  geo.cb()
  settle()
  assert.equal(page.slots.wh_head.widget.text, '1,2 км СВ')
  // economy: the screen goes off on "Where": the sensors stop; the watch closes the app and
  // opens it again on waking: back on "Where" for Mac
  page.settings.autonomy = 'economy'
  page.save()
  screenTo(false)
  assert.deepEqual([geo.on, compass.on], [false, false])
  assert.deepEqual([settings().resume.screen, settings().resume.hash], ['where', A])
  page.onDestroy()
  screen.on = true
  widgets.clear()
  page.build()
  settle()
  assert.equal(page.screen, 'where')
  assert.equal(page.whereHash, A)
  assert.equal(geo.on, true)
  swipe()
  assert.equal(geo.on, false)

  // 0.9.1: a long press on a chat of the main screen asks to clear its history; "Cancel"
  // keeps it, "Clear" empties the watch's copy (the contact stays); a tap after the long
  // press opens nothing, and a press that moves is no long press
  assert.equal(page.screen, 'main')
  const holdOn = (w, move = false) => {
    w.on[2]({ x: 100, y: 200 })
    t.mock.timers.tick(300)
    if (move) w.on[3]({ x: 100, y: 240 })
    t.mock.timers.tick(400)
    w.click({ x: 100, y: move ? 240 : 200 })
    t.mock.timers.tick(0)
  }
  const macRow = () => find('Mac')
  const before0 = page.chats.messages(A).length
  assert.ok(before0 > 0)
  holdOn(macRow(), true)
  assert.equal(page.screen, 'main') // moved: neither a long press nor a tap
  holdOn(macRow())
  assert.equal(page.screen, 'clearAsk')
  assert.ok(has('Очистить историю переписки с') && has('Mac?') && has('Очистить') && has('Отмена'))
  assert.ok(starts('Сообщений на часах: ' + before0 + '.'))
  tap('Отмена')
  assert.equal(page.screen, 'main')
  assert.equal(page.chats.messages(A).length, before0)
  holdOn(macRow())
  swipe() // a swipe back is "Cancel" too
  assert.equal(page.screen, 'main')
  holdOn(macRow())
  tap('Очистить')
  assert.equal(page.screen, 'main')
  assert.equal(page.chats.messages(A).length, 0)
  assert.equal(JSON.parse(files.get('chat-' + A + '.json')).length, 0)
  assert.ok(has('Mac')) // the contact stays
  assert.ok(page.positions.get(A)) // and its position
  assert.ok(page.log.some(e => e.key === 'evCleared'))
  page.onDestroy()

  // 0.10.0: voice step 0, the lab: record (stops by itself at 10 s), send in pieces with
  // the node's ACKs, play the recording and the test sounds, one from the data directory
  widgets.clear()
  page.build()
  settle()
  connect()
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply(BEACON0)
  reply('LOC 0')
  tapSlot('gearTap')
  tap('Голос: проверка')
  assert.ok(has('Записи пока нет'))
  // 0.10.1: a recorder the watch refuses (no permission): its own words on the screen
  const realCreate = modules['@zos/media'].create
  page.recorder = null // 0.12.0: the chat made it already; this is about the first one
  modules['@zos/media'].create = kind => { if (kind === 2) throw new Error('Permission Denied device:os.mic'); return realCreate(kind) }
  tap('Записать (до 10 с)')
  assert.ok(has('Ошибка: Permission Denied') || starts('Ошибка: Permission Denied'))
  modules['@zos/media'].create = realCreate
  files.set('voice-test.opus', new Uint8Array(27912).buffer) // an older, longer recording
  tap('Записать (до 10 с)')
  assert.equal(files.has('voice-test.opus'), false) // 0.11.0: removed before the Recorder starts
  assert.equal(page.lab.removed, true)
  assert.equal(rec.on, true)
  assert.equal(rec.target, 'data://voice-test.opus')
  assert.ok(has('Запись: 0 с из 10') && has('Стоп'))
  for (let i = 0; i < 11; i++) t.mock.timers.tick(1000)
  t.mock.timers.tick(1000)
  settle()
  assert.equal(rec.on, false)
  assert.ok(has('Записано: 1000 байт, 10.0 с'))
  tap('Отправить на ноду')
  const voiceBytes = new Uint8Array(files.get('voice-test.opus'))
  const crc = (() => {
    let c = -1
    for (const b of voiceBytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 }
    return ((c ^ -1) >>> 0).toString(16).padStart(8, '0')
  })()
  // 0.11.2: one stream with the CRC; an older node answers ERR INVALID and gets the text pieces
  assert.equal(sent(), 'VOICE BIN 1000 ' + crc + '\n')
  reply('ERR INVALID')
  assert.equal(sent(), 'VOICE BEGIN 1000\n')
  reply('ACK VOICE BEGIN')
  for (let off = 0; off < 1000; off += 330) {
    const end = Math.min(1000, off + 330)
    assert.equal(sent(), 'VOICE ' + off + ' ' + Buffer.from(voiceBytes.subarray(off, end)).toString('base64').replace(/=+$/, '') + '\n')
    reply('ACK VOICE ' + end)
  }
  assert.equal(sent(), 'VOICE END ' + crc + '\n')
  reply('ACK VOICE END 1000 ' + crc)
  settle()
  assert.ok(starts('Отправлено 1000 байт за'))
  assert.ok(page.log.some(e => e.key === 'evLabMode' && e.args[0] === 'текстом (base64)'))

  // 0.11.2: the stream: all the bytes, no ACKs on the way, the node's answer at the end
  const chars = (a, b) => String.fromCharCode(...voiceBytes.subarray(a, b))
  const writesBefore = calls.length
  tap('Отправить на ноду')
  assert.equal(sent(), 'VOICE BIN 1000 ' + crc + '\n')
  reply('ACK VOICE BIN 0')
  // a command of someone else (sync) waits until the node has answered
  page.link.request('HEARD 0', () => {})
  assert.ok(has('Отправка: 20 из 1000 байт') || starts('Отправка:'))
  assert.equal(sent(), chars(0, 1000))
  assert.equal(calls.length - writesBefore, 2 + 50) // the line (24 bytes: 2 writes), then 50 writes of 20 bytes
  assert.equal(sent(), '')
  reply('ACK VOICE END 1000 ' + crc)
  assert.equal(sent(), 'HEARD 0\n')
  reply('HEARD 0')
  settle()
  assert.ok(starts('Отправлено 1000 байт за'))
  assert.ok(page.log.some(e => e.key === 'evLabMode' && e.args[0] === 'поток по 20 байт, с ответом'))
  // the node finds the CRC wrong: the message, and the recording may go again
  tap('Отправить на ноду')
  sent()
  reply('ACK VOICE BIN 0')
  sent()
  reply('ERR VOICE CRC 12345678')
  settle()
  assert.ok(starts('Ошибка: ERR VOICE CRC 12345678'))
  assert.ok(page.log.some(e => e.key === 'evLabFailed' && e.args[0] === 'ERR VOICE CRC 12345678'))
  assert.ok(find('Отправить на ноду'))

  // 0.11.0: the Bluetooth test: BLE, then BLETEST lines of 20..244 bytes, one write each
  tap('Проверить Bluetooth')
  assert.equal(sent(), 'BLE\n')
  let bleWrites = calls.length
  reply('BLE connected=1 mtu=247 interval_ms=30.00 data_length=251 phy=2')
  for (const size of [20, 60, 100, 180, 244]) {
    const line = sent()
    assert.equal(calls.length - bleWrites, 1) // the whole line in one write
    assert.equal(line.length, size)
    assert.ok(line.startsWith('BLETEST x') && line.endsWith('x\n'))
    bleWrites = calls.length
    reply('ACK BLETEST ' + (size - 1))
  }
  // 0.11.4: then the writes without an answer: a TEST stream of 20 writes of 244 bytes with
  // Write Requests (as so far), one BLETEST line as a Write Command, then streams of Write
  // Commands (this mock confirms them: 'c1', 'c2', 'c4', 'c8')
  assert.equal(page.lab.ble.state, 'fast')
  assert.equal(find('Отправить на ноду'), undefined) // no recording goes meanwhile
  const kinds = from => calls.slice(from).map(c => c[0]).join('')
  let line = sent()
  let m = /^VOICE BIN 4880 ([0-9a-f]{8}) TEST\n$/.exec(line)
  assert.ok(m, line)
  let from = calls.length
  reply('ACK VOICE BIN 0')
  assert.equal(calls.length - from, 1) // Write Requests, one at a time
  assert.equal(sent().length, 4880)
  assert.equal(kinds(from), 'rx'.repeat(20))
  t.mock.timers.tick(3000)
  // the one Write Command (right after the answer): its line in one write; the node answers it
  from = calls.length
  reply('ACK VOICE END 4880 ' + m[1])
  line = sent()
  assert.equal(line.length, 244)
  assert.ok(line.startsWith('BLETEST x'))
  assert.equal(kinds(from), 'cmd')
  reply('ACK BLETEST 243')
  t.mock.timers.tick(1500)
  const speeds = { c1: 1200, c2: 700, c4: 400, c8: 390 }
  for (const mode of ['c1', 'c2', 'c4', 'c8']) {
    line = sent()
    m = /^VOICE BIN 4880 ([0-9a-f]{8}) TEST\n$/.exec(line)
    assert.ok(m, mode + ': ' + line)
    reply('ACK VOICE BIN 0')
    // n Write Commands at once before any is confirmed
    assert.equal(page.link.flying.length, Number(mode.slice(1)))
    from = calls.length
    assert.equal(sent().length, 4880)
    assert.equal(kinds(from), 'cmd'.repeat(20 - Number(mode.slice(1))))
    t.mock.timers.tick(speeds[mode])
    reply('ACK VOICE END 4880 ' + m[1])
  }
  settle()
  assert.equal(page.lab.ble.state, 'done')
  assert.equal(page.lab.ble.best, 244)
  assert.equal(page.settings.bleWrite, 244)
  assert.equal(page.link.chunk, 244)
  assert.equal(page.lab.ble.fast.single.delivered, true)
  assert.equal(page.lab.ble.fast.single.completes, true)
  assert.equal(page.lab.ble.fast.best, 'c4') // 8 is not faster by 10 %
  assert.equal(page.settings.bleFast, 'c4')
  assert.equal(page.link.fast, 'c4')
  assert.ok(starts('MTU 247, интервал 30 мс'))
  assert.ok(has('Без ответа: одна запись дошла, подтверждение часов: есть, вызов вернул: undefined'))
  assert.ok(texts().some(x => /^КБ\/с: с ответом [\d.]+ ✓ · без ответа ×1 [\d.]+ ✓ · без ответа ×2 [\d.]+ ✓ · без ответа ×4 [\d.]+ ✓ · без ответа ×8 [\d.]+ ✓; дальше без ответа ×4$/.test(x)))
  assert.ok(page.log.some(e => e.key === 'evBleTest'))
  assert.ok(page.log.some(e => e.key === 'evFastTest' && e.args[3] === 'без ответа ×4'))
  // the file now goes in Write Commands of 244 bytes, 4 at a time
  const before244 = calls.length
  tap('Отправить на ноду')
  assert.equal(sent(), 'VOICE BIN 1000 ' + crc + '\n')
  reply('ACK VOICE BIN 0')
  assert.equal(calls.length - before244, 1 + 4)
  assert.equal(sent(), chars(0, 1000))
  assert.deepEqual(calls.slice(before244 + 1).map(c => c[0] + c[4]), ['cmd244', 'cmd244', 'cmd244', 'cmd244', 'cmd24'])
  reply('ACK VOICE END 1000 ' + crc)
  settle()
  assert.ok(page.log.some(e => e.key === 'evLabMode' && e.args[0] === 'поток по 244 байт, без ответа ×4'))
  // a write the link does not take: back to 20 for everything; the first stream of the test
  // then fails (the node answers it with an error): Write Requests one at a time stay
  tap('Проверить Bluetooth')
  sent()
  reply('BLE connected=1 mtu=23 interval_ms=45.00 data_length=27 phy=1')
  sent()
  reply('ACK BLETEST 19')
  sent()
  reply('ACK VOICE BIN 0')
  sent()
  reply('ERR VOICE TIMEOUT 0')
  settle()
  assert.equal(page.lab.ble.best, 20)
  assert.equal(page.settings.bleWrite, 20)
  assert.equal(page.link.chunk, 20)
  assert.equal(page.settings.bleFast, '')
  assert.equal(page.link.fast, '')
  assert.ok(has('КБ/с: с ответом ✗ ERR VOICE TIMEOUT 0; дальше с ответом')) // one paragraph
  tap('Послушать запись')
  assert.equal(sounds.at(-1), 'data://voice-test.opus')
  assert.ok(has('Запись: играет'))
  tap('MP3 16 kHz')
  assert.equal(sounds.at(-1), 'voice-mp3-16k.mp3')
  assert.ok(has('MP3 16 kHz: играет'))
  tap('MP3 16 kHz из памяти')
  assert.equal(files.get('voice-copy.mp3').byteLength, 64)
  assert.equal(sounds.at(-1), 'data://voice-copy.mp3')
  page.onDestroy()
})

