import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { NUS } from '../lib/probe.mjs'
import { SETTINGS_FILE } from '../lib/settings.mjs'

const TX = NUS.replace('0001-', '0003-')
const RX = NUS.replace('0001-', '0002-')

test('Reticulim app: gear menu, language and skin choice, pairing and reconnect at start', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const files = new Map()
  const widgets = new Set()
  const ble = {}
  const calls = []
  const addr = Uint8Array.of(1, 2, 3, 4, 5, 6).buffer
  let gesture = null
  let key = null
  const exits = []
  const modules = {
    '@zos/app': { queryPermission: () => [2] },
    '@zos/display': Object.fromEntries(['setPageBrightTime', 'pauseDropWristScreenOff', 'pausePalmScreenOff',
      'resetPageBrightTime', 'resetDropWristScreenOff', 'resetPalmScreenOff'].map(n => [n, () => 0])),
    '@zos/fs': {
      readFileSync: ({ path }) => files.get(path),
      writeFileSync: ({ path, data }) => files.set(path, data)
    },
    '@zos/interaction': {
      onGesture({ callback }) { gesture = callback }, offGesture() { gesture = null },
      onKey({ callback }) { key = callback }, offKey() { key = null }, GESTURE_RIGHT: 4, KEY_BACK: 8, KEY_HOME: 9,
      KEY_EVENT_CLICK: 1
    },
    '@zos/router': { exit() { exits.push('exit') }, home() { exits.push('home') } },
    '@zos/ui': {
      widget: { TEXT: 1, FILL_RECT: 2, CIRCLE: 3, VIEW_CONTAINER: 4 }, align: { LEFT: 0, CENTER_H: 1, RIGHT: 2, CENTER_V: 3 },
      event: { CLICK_UP: 1 }, prop: { TEXT: 1 },
      createWidget(kind, options) {
        const make = (k, o, parent) => {
          const w = {
            kind: k, options: o, text: o.text, parent,
            setProperty(_, text) { this.text = text },
            addEventListener(_, cb) { this.click = cb },
            // VIEW_CONTAINER (0.8.0): rows are created inside it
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
      mstConnect(_, cb) { ble.link = cb; calls.push('connect'); return true },
      mstPair(id) { calls.push(['pair', id]); return true },
      mstOnPrepare(cb) { ble.prepare = cb; return true },
      mstBuildProfile() { calls.push('profile'); return ble.buildResult === undefined ? true : ble.buildResult },
      mstOnCharaNotification(cb) { ble.notify = cb },
      mstOnDescWriteComplete(cb) { ble.desc = cb },
      mstOnCharaWriteComplete(cb) { ble.rx = cb },
      mstWriteDescriptor() { calls.push('cccd') },
      mstWriteCharacteristic(...args) { calls.push(['rx', ...args]) },
      mstOffAllCb() {}, mstDestroyProfileInstance(h) { calls.push(['destroy', h]) }, mstDisconnect() { calls.push('disconnect'); return true }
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
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) }
    }
  })
  t.after(() => {
    hooks.deregister()
    delete globalThis.pageModules
    delete globalThis.Page
    delete globalThis.require
  })
  await import('../page/index.js')
  const texts = () => Array.from(widgets).filter(w => w.kind === 1).map(w => w.text)
  const has = text => texts().some(x => x === text)
  const find = text => Array.from(widgets).find(w => w.kind === 1 && w.text === text)
  const settle = () => t.mock.timers.tick(200)
  const tap = text => { assert.ok(find(text)?.click, 'no tap target: ' + text + ' in ' + texts().join(' | ')); find(text).click(); t.mock.timers.tick(0); settle() }
  const tapGear = () => { page.slots.gearTap.widget.click(); t.mock.timers.tick(0); settle() }
  const accent = () => Array.from(widgets).find(w => w.kind === 3).options.color

  const starts = text => texts().some(x => x.startsWith(text))
  const titleColor = () => page.slots.title.widget.options.color
  const title = () => page.slots.title.widget.text
  // First start: Russian, green, no node; 0.8.8: the title is the state ("No node", red),
  // the rows in a container below the header, a pairing button.
  page.build()
  settle()
  assert.equal(title(), 'Нет ноды')
  assert.equal(titleColor(), 0xff3b30)
  assert.ok(starts('Нода не сопряжена') && has('Сопряжение'))
  assert.equal(find('Сопряжение').parent.kind, 4)
  assert.equal(page.slots.title.widget.parent, null) // the header stays on the page
  assert.equal(texts().some(x => /Приложение запущено$/.test(x)), false)
  // circles: the contacts icon's head, the gear (8 teeth, body, hole)
  assert.equal(Array.from(widgets).filter(w => w.kind === 3).length, 11)
  assert.equal(accent(), 0x69ff76)

  // Gear → settings → journal: the former console with the start message.
  tapGear()
  tap('Журнал')
  assert.ok(texts().some(x => /^\d\d:\d\d:\d\d Приложение запущено$/.test(x)))
  assert.equal(gesture(4), true)
  settle()

  // Settings → language → English; the menu returns to settings in English.
  assert.ok(has('Язык: Русский'))
  tap('Язык: Русский')
  assert.ok(has('Українська') && has('English') && has('Deutsch'))
  tap('English')
  assert.ok(has('Language: English'))
  assert.equal(JSON.parse(files.get(SETTINGS_FILE)).language, 'en')

  // Skin → red; colours change everywhere.
  tap('Skins: Green')
  tap('Red')
  assert.ok(has('Skins: Red'))
  assert.equal(JSON.parse(files.get(SETTINGS_FILE)).skin, 'red')

  // Swipe right steps back to the main screen; there (0.8.9) it asks whether to leave, in
  // every mode: here "Always online", so no "Keep in background". A swipe or "Cancel" stays.
  assert.equal(gesture(4), true)
  settle()
  assert.ok(starts('No node paired'))
  assert.equal(accent(), 0xff5c5c)
  assert.equal(gesture(4), true)
  settle()
  assert.equal(page.screen, 'exitAsk')
  assert.ok(has('Leave Reticulim Watch? Messages') && has('Exit') && has('Cancel') && !has('Keep in background'))
  assert.equal(gesture(4), true)
  settle()
  assert.equal(page.screen, 'main')
  // the top key asks too, from any screen, and "Cancel" goes back where it was
  tapGear()
  assert.equal(key(9, 1), true)
  settle()
  assert.equal(page.screen, 'exitAsk')
  assert.equal(key(9, 1), true) // pressed again: still the question
  tap('Cancel')
  settle()
  assert.equal(page.screen, 'settings')
  assert.equal(gesture(4), true)
  settle()
  assert.equal(page.screen, 'main')
  assert.equal(exits.length, 0)

  // Pairing from the settings menu.
  tapGear()
  tap('Device pairing')
  assert.ok(has('Fully restart the watch before'))
  tap('Search')
  ble.ad({ dev_name: 'RNode Reticulim', dev_addr: addr, rssi: -50 })
  settle()
  tap('RNode Reticulim')
  ble.link({ connected: 0, connect_id: 2, dev_addr: addr })
  settle()
  assert.ok(calls.some(c => c[0] === 'pair'))
  tap('Done')
  t.mock.timers.tick(50)
  ble.prepare(9, 0)
  ble.desc(9, TX, '2902', 0)
  settle()
  assert.ok(has('Paired: RNode Reticulim'))
  assert.deepEqual(JSON.parse(files.get(SETTINGS_FILE)).node, { mac: '01:02:03:04:05:06', name: 'RNode Reticulim' })
  const write = calls.find(c => c[0] === 'rx')
  assert.equal(write[2], RX)
  ble.rx(9, RX, 0)
  // Protocol v0: after the DETECT write the app asks INFO; the reply comes in 20-byte pieces.
  assert.deepEqual(Array.from(new Uint8Array(calls.filter(c => c[0] === 'rx').at(-1)[3])),
    Array.from('INFO\n', c => c.charCodeAt(0)))
  ble.rx(9, RX, 0)
  ble.notify(9, TX, Uint8Array.of(0xc0, 0x08, 0x46, 0xc0).buffer, 4)
  const info = 'IDENTITY 9877cd99922271e0938596eb046d061e DELIVERY 6f447b7c1e8c27fd259e5ed03a848add\n'
  for (let i = 0; i < info.length; i += 20) {
    const piece = Uint8Array.from(info.slice(i, i + 20), c => c.charCodeAt(0))
    ble.notify(9, TX, piece.buffer, piece.length)
  }
  settle()
  assert.ok(texts().some(x => x.startsWith('Node LXMF address:')))
  // 0.8.0: "Back" (not "Main screen") returns to the settings, where the connection is now
  assert.equal(has('Main screen'), false)
  tap('Back')
  assert.ok(has('RNode Reticulim · secured') && has('Disconnect') && has('Remote node'))
  assert.deepEqual(page.log.slice(-2).map(e => e.key), ['evCheckOk', 'evInfo'])
  // 0.11.3: a journal entry is one text, wrapped by the watch (it was cut at 32 characters)
  tap('Journal')
  assert.ok(texts().some(x => /^\d\d:\d\d:\d\d Node answered: link works$/.test(x)))
  assert.equal(gesture(4), true)
  settle()
  tap('Disconnect')
  assert.ok(has('RNode Reticulim · offline') && has('Connect'))
  assert.equal(JSON.parse(files.get(SETTINGS_FILE)).manualOffline, true)
  // 0.8.2: disconnected by hand: no reconnect, also not later
  t.mock.timers.tick(70000)
  assert.ok(has('RNode Reticulim · offline'))
  assert.equal(gesture(4), true)
  settle()
  assert.equal(titleColor(), 0xff3b30)
  page.onDestroy()

  // Next start after a manual disconnect: it stays offline until "Connect".
  widgets.clear()
  calls.length = 0
  page.build()
  settle()
  assert.equal(titleColor(), 0xff3b30)
  assert.equal(calls.includes('connect'), false)
  tapGear()
  tap('Connect')
  assert.equal(JSON.parse(files.get(SETTINGS_FILE)).manualOffline, false)
  assert.equal(gesture(4), true)
  settle()
  assert.equal(titleColor(), 0xffd60a) // connecting: yellow, its dots come one by one
  assert.match(title(), /^Connecting to node\.{0,3}$/)
  const before = title()
  t.mock.timers.tick(400)
  assert.notEqual(title(), before)
  assert.equal(accent(), 0xff5c5c)
  ble.ad({ dev_addr: addr, service_uuid_array: [NUS] })
  ble.link({ connected: 0, connect_id: 4, dev_addr: addr })
  t.mock.timers.tick(50)
  ble.prepare(11, 0)
  ble.desc(11, TX, '2902', 0)
  settle()
  // connected: green, also in the red skin; "Reading data" while the replies come, then
  // "Online"
  assert.equal(titleColor(), 0x34c759)
  assert.match(title(), /^Reading data\.{0,3}$/)
  t.mock.timers.tick(6000) // (this mock never answers: the "reading" ends 5 s after the last request)
  assert.equal(title(), 'Online')
  assert.ok(starts('Доверенных пока нет') || starts('No trusted contacts yet'))
  assert.equal(calls.some(c => c[0] === 'pair'), false)
  // 0.8.2: a link that drops without the user's "Disconnect" is tried again by itself
  ble.link({ connected: 1, connect_id: 4, dev_addr: addr })
  settle()
  assert.equal(titleColor(), 0xff3b30)
  t.mock.timers.tick(2000)
  settle()
  assert.equal(titleColor(), 0xffd60a) // a new attempt after 2 s
  page.onDestroy()

  // Next start (not disconnected by hand): the saved node reconnects without mstPair.
  widgets.clear()
  calls.length = 0
  page.build()
  settle()
  assert.equal(titleColor(), 0xffd60a)
  page.onDestroy()

  // 0.8.6: the profile handle is kept; a run that ended without cleaning up leaves it in the
  // settings, and the next build destroys it first
  assert.equal(JSON.parse(files.get(SETTINGS_FILE)).bleProfile, 0) // cleaned up above
  files.set(SETTINGS_FILE, JSON.stringify({ ...JSON.parse(files.get(SETTINGS_FILE)), bleProfile: 77 }))
  widgets.clear()
  calls.length = 0
  page.build()
  settle()
  ble.ad({ dev_addr: addr, service_uuid_array: [NUS] })
  ble.link({ connected: 0, connect_id: 5, dev_addr: addr })
  t.mock.timers.tick(50)
  assert.deepEqual(calls.filter(c => c[0] === 'destroy' || c === 'profile'), [['destroy', 77], 'profile'])
  ble.prepare(13, 0)
  assert.equal(JSON.parse(files.get(SETTINGS_FILE)).bleProfile, 13)
  page.onDestroy()
  assert.equal(JSON.parse(files.get(SETTINGS_FILE)).bleProfile, 0)

  // mstBuildProfile -> false twice: no more automatic attempts, the settings say to restart
  // the watch; "Connect" tries again
  ble.buildResult = false
  widgets.clear()
  calls.length = 0
  page.build()
  const attempt = id => {
    settle()
    ble.ad({ dev_addr: addr, service_uuid_array: [NUS] })
    ble.link({ connected: 0, connect_id: id, dev_addr: addr })
    t.mock.timers.tick(50)
    settle()
  }
  attempt(6)
  t.mock.timers.tick(2000)
  attempt(7)
  assert.equal(calls.filter(c => c === 'profile').length, 2)
  t.mock.timers.tick(120000)
  settle()
  assert.equal(calls.filter(c => c === 'connect').length, 2) // no third attempt
  assert.equal(page.log.some(e => e.key === 'evProfileStuck'), true)
  tapGear()
  assert.ok(texts().some(x => x.startsWith('The watch Bluetooth holds') || x.startsWith('Bluetooth часов держит')))
  ble.buildResult = undefined

  // 0.8.9: "Exit" in "Always online" leaves the app (router.exit after the link is released)
  assert.equal(key(9, 1), true)
  settle()
  tap('Exit')
  t.mock.timers.tick(400)
  assert.deepEqual(exits, ['exit'])
  page.onDestroy()
})
