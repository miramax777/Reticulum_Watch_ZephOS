import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { NUS } from '../lib/probe.mjs'
import { SETTINGS_FILE } from '../lib/settings.mjs'

// 0.6.0 screens on the mocked watch: settings list, remote node (pickers, sliders, toggle,
// apply with SET and NAME), the keyboard, contacts from the node and aliases on the watch.
const TX = NUS.replace('0001-', '0003-')
const A = 'bb295188792e7180ab77f94e95d56a60'
const CONFIG = 'CONFIG freq=868300000 bw=125000 sf=7 cr=5 txp=14 air=1.0 rule=1.0/14 warn=- led=30 silent=0 gps=1 battery=94%/4099mV'

test('settings menu: remote node, keyboard, contacts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1797265000000 })
  const files = new Map()
  const widgets = new Set()
  const ble = {}
  const calls = []
  const addr = Uint8Array.of(1, 2, 3, 4, 5, 6).buffer
  let gesture = null
  const scrolls = []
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
      onKey() {}, offKey() {}, GESTURE_RIGHT: 4, KEY_BACK: 8, KEY_EVENT_CLICK: 1
    },
    '@zos/page': { scrollTo: o => scrolls.push(o.y), setScrollLock() {} },
    '@zos/ui': {
      widget: { TEXT: 1, FILL_RECT: 2, CIRCLE: 3, VIEW_CONTAINER: 4 }, align: { LEFT: 0, CENTER_H: 1, RIGHT: 2, CENTER_V: 3 },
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
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) + '#menu' }
    }
  })
  t.after(() => {
    hooks.deregister()
    delete globalThis.pageModules
    delete globalThis.Page
    delete globalThis.require
  })
  await import('../page/index.js?menu')
  const texts = () => Array.from(widgets).filter(w => w.kind === 1).map(w => w.text)
  const has = text => texts().some(x => x === text)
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
  // 0.8.2: the chat's panel opens by a pull upwards on the strip
  const pullPanel = () => {
    const strip = page.slots.strip.widget
    strip.on[2]({ x: 195, y: 430 })
    strip.on[3]({ x: 195, y: 396 })
    strip.on[1]({ x: 195, y: 396 })
    for (let i = 0; i < 50; i++) t.mock.timers.tick(10) // the panel slides and settles
  }
  // What the watch wrote to RX, as text; every write is acknowledged so the next follows.
  let sentUpTo = 0
  const sent = () => {
    for (let i = 0; i < 100; i++) {
      const before = calls.length
      ble.rx(11, NUS.replace('0001-', '0002-'), 0)
      if (calls.length === before) break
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

  // A saved node, Russian: the app reconnects at start.
  files.set(SETTINGS_FILE, JSON.stringify({ language: 'ru', skin: 'green', node: { mac: '01:02:03:04:05:06', name: 'RNode Reticulim' },
    bleWrite: 20, bleFast: '' })) // the Bluetooth test's outcome: no BLE command at connect
  page.build()
  settle()
  ble.ad({ dev_addr: addr, dev_name: 'RNode Reticulim' })
  ble.link({ connected: 0, connect_id: 4, dev_addr: addr })
  t.mock.timers.tick(50)
  ble.prepare(11, 0)
  ble.desc(11, TX, '2902', 0)
  settle()
  assert.equal(page.slots.title.widget.options.color, 0x34c759) // 0.8.0: the title is green when connected
  assert.match(sent(), /INFO\nTIME \d+\nEVENTS ON\n$/)
  ble.notify(11, TX, Uint8Array.of(0xc0, 0x08, 0x46, 0xc0).buffer, 4)
  reply('IDENTITY 9877cd99922271e0938596eb046d061e DELIVERY 6f447b7c1e8c27fd259e5ed03a848add')
  reply('TIME OK 1797265000')
  reply('EVENTS ON')
  // 0.7.0: once events are on, the watch takes the inbox, the feed and the GPS state
  assert.equal(sent(), 'LIST\nHEARD\nGPS\nBEACON\nLOC\n')
  reply('LIST 0 0')
  reply('HEARD 0')
  reply('GPS off')
  reply('ERR INVALID') // firmware without the beacon
  reply('ERR INVALID') // ... and without LOC (0.9.0)

  // Settings: a list with the new entries; going there scrolls to the top.
  tapSlot('gearTap')
  assert.ok(has('Удалённая нода') && has('Контакты') && has('Телеметрия') && has('Журнал'))
  assert.ok(has('Язык: Русский') && has('Назад') && has('GPS маяк') && has('Автономность: Всегда на связи'))
  assert.ok(has('RNode Reticulim · защищено') && has('Отключить') && has('Размер интерфейса: Обычный'))
  assert.equal(scrolls.at(-1), 0)
  // 0.8.0: the rows scroll in their container: its ground is as tall as them plus a margin
  const bg = page.slots.viewBg.widget
  assert.equal(bg.parent.kind, 4)
  assert.equal(bg.options.h, 8 + 30 + 55 + 14 + 13 * 55 + 40) // 0.9.0: + My position; 0.10.0: + Voice: test

  // Remote node: CONFIG and NAME are read.
  tap('Удалённая нода')
  assert.ok(has('Загрузка…'))
  assert.equal(sent(), 'CONFIG\nNAME\n')
  reply(CONFIG)
  reply('NAME 5265746963756c696d2054313134 "Reticulim T114"')
  assert.ok(has('Имя: Reticulim T114') && has('Частота: 868.300 МГц') && has('Полоса: 125 кГц'))
  assert.ok(has('SF: 7') && has('CR: 4/5') && has('Тихий режим: выкл') && has('GPS: вкл'))
  assert.ok(has('Мощность') && has('14 дБм') && has('1.0 %') && has('30 %'))
  assert.ok(has('Правило ЕС: 1.0% / 14 dBm') && has('Батарея: 94 % (4099 мВ)') && has('Обновить'))

  // Slider: + steps the power; above the sub-band rule its value turns red.
  tapSlot('s_txp_plus_label')
  assert.ok(has('15 дБм') && has('• Мощность') && has('Применить (1)'))
  assert.equal(find('15 дБм').options.color, 0xff6b5c)
  // tap on the track: the left end is -9 dBm, the middle about 7 dBm; then back with +.
  const touch = page.slots.s_txp_touch.widget
  const track = page.slots.s_txp_track.widget.options
  touch.on[2]({ x: track.x, y: 0 })
  assert.equal(gesture(4), true) // a right swipe while sliding does not leave the screen
  touch.on[1]({ x: track.x, y: 0 })
  assert.ok(has('-9 дБм') && has('Мощность') === false && has('• Мощность'))
  assert.equal(gesture(4), true) // just after the slide: still swallowed
  settle()
  assert.ok(has('• Мощность'))
  t.mock.timers.tick(600)
  touch.on[1]({ x: track.x + Math.round(track.w / 2), y: 0 })
  assert.ok(has('7 дБм'))
  for (let i = 0; i < 8; i++) tapSlot('s_txp_plus_label')
  assert.ok(has('15 дБм'))

  // Picker: SF 9; a toggle: silent mode.
  tap('SF: 7')
  assert.ok(has('• SF 7') && has('SF 12'))
  tap('SF 9')
  assert.ok(has('• SF: 9'))
  tap('Тихий режим: выкл')
  assert.ok(has('• Тихий режим: вкл') && has('Применить (3)'))

  // Apply: the changes and warnings, one SET, the reply becomes the new state.
  tap('Применить (3)')
  assert.ok(has('SF: 7 → 9') && has('Мощность: 14 → 15 дБм') && has('Тихий режим: выкл → вкл'))
  assert.ok(has('Мощность выше правила (14 дБм)'))
  assert.ok(texts().some(x => x.startsWith('После смены частоты')))
  tap('Отправить')
  assert.equal(sent(), 'SET sf=9 txp=15 silent=1\n')
  reply(CONFIG.replace('sf=7', 'sf=9').replace('txp=14', 'txp=15').replace('silent=0', 'silent=1'))
  assert.ok(has('Настройки применены') && has('SF: 9') && has('Тихий режим: вкл') && has('Обновить'))

  // Name with the keyboard: clear, switch to РУС, type "Нода" by multi-tap.
  tap('Имя: Reticulim T114')
  assert.ok(has('Reticulim T114|') && has('Имя ноды · 14/32') && has('ENG'))
  for (let i = 0; i < 14; i++) tap('←')
  tap('ENG')
  tap('123')
  assert.ok(has('РУС') && has('5 мноп'))
  tap('абв') // next letter upper case
  tap('5 МНОП'); tap('5 МНОП')
  assert.ok(has('Н|') && has('М [Н] О П 5')) // the hint shows the key's cycle
  t.mock.timers.tick(1100) // the pause ends the letter, case back to lower
  tap('5 мноп'); tap('5 мноп'); tap('5 мноп')
  t.mock.timers.tick(1100)
  tap('3 деёжз')
  tap('2 абвг')
  assert.ok(has('Нода|'))
  tap('Готово')
  assert.ok(has('• Имя: Нода') && has('Применить (1)'))
  tap('Применить (1)')
  assert.ok(has('Имя: Reticulim T114 → Нода'))
  tap('Отправить')
  assert.equal(sent(), 'NAME hex:d09dd0bed0b4d0b0\n')
  reply('NAME d09dd0bed0b4d0b0 "Нода"')
  assert.ok(has('Имя: Нода') && has('Настройки применены'))

  // The other pickers: frequencies with their EU rule, bandwidths, coding rates.
  tap('Частота: 868.300 МГц')
  assert.ok(has('• 868.300 МГц · 1.0%/14 dBm') && has('869.525 МГц · 10.0%/27 dBm'))
  tap('869.525 МГц · 10.0%/27 dBm')
  assert.ok(has('• Частота: 869.525 МГц') && has('Правило ЕС: 10.0% / 27 dBm'))
  assert.equal(find('15 дБм').options.color === 0xff6b5c, false) // 15 dBm is allowed at 869.525
  tap('Полоса: 125 кГц')
  assert.ok(has('7.8 кГц') && has('62.5 кГц') && has('• 125 кГц'))
  tap('Назад')
  tap('CR: 4/5')
  tap('4/8')
  assert.ok(has('• CR: 4/8') && has('Применить (2)'))
  tap('Сбросить изменения')
  assert.ok(has('Частота: 868.300 МГц') && has('CR: 4/5') && has('Обновить'))

  // Contacts: the node's list, then an alias for its contact.
  assert.equal(gesture(4), true)
  settle()
  tap('Контакты')
  assert.equal(sent(), 'CONTACTS\n')
  reply('CONTACTS 1 0 ' + A)
  assert.equal(sent(), 'CONTACT ' + A + '\n')
  reply('CONTACT ' + A + ' 1797265057 416e6f6e796d6f75732050656572')
  assert.ok(has('Anonymous Peer') && has('bb295188792e… · на ноде'))
  // 0.7.0: a contact opens its chat; the card is one tap further
  tap('Anonymous Peer')
  assert.ok(has('Сообщений пока нет') && has('Ответить') && !has('GPS')) // no alias: not trusted, no GPS icon
  pullPanel() // the card is in the panel above the strip
  tap('Карточка контакта')
  assert.ok(has('Имя в анонсе: Anonymous Peer') && has('bb295188792e7180') && has('ab77f94e95d56a60'))
  tap('Задать псевдоним')
  assert.ok(has('Anonymous Peer|'))
  for (let i = 0; i < 14; i++) tap('←')
  tap('abc') // EN, upper case once
  tap('6 MNO')
  t.mock.timers.tick(1100)
  tap('2 abc')
  t.mock.timers.tick(1100)
  tap('2 abc'); tap('2 abc'); tap('2 abc')
  assert.ok(has('Mac|'))
  tap('Готово')
  assert.ok(has('Псевдоним: Mac') && has('Удалить псевдоним'))
  assert.deepEqual(JSON.parse(files.get(SETTINGS_FILE)).contacts, [{ hash: A, alias: 'Mac' }])
  // back to the chat: now trusted, with the GPS icon (grey: off)
  assert.equal(gesture(4), true)
  settle()
  assert.ok(has('Mac') && has('GPS'))
  assert.equal(page.slots.gpsIcon.widget.options.color, 0x8a8a8a)

  // A new contact by address (hex keys) and alias; only on the watch.
  assert.equal(gesture(4), true)
  settle()
  assert.ok(has('Mac') && has('bb295188792e… · на ноде'))
  tap('Добавить')
  for (let i = 0; i < 5; i++) tap('c')
  tap('Готово')
  assert.ok(has('Знаков: 5 из 32'))
  for (let i = 0; i < 27; i++) tap('c')
  assert.ok(has('Адрес получателя · 32/32'))
  tap('Готово')
  assert.ok(has('Псевдоним · 0/64'))
  tap('абв')
  tap('9 ЬЭЮЯ'); tap('9 ЬЭЮЯ'); tap('9 ЬЭЮЯ'); tap('9 ЬЭЮЯ')
  t.mock.timers.tick(1100)
  tap('5 мноп'); tap('5 мноп')
  tap('Готово')
  assert.ok(has('Ян') && has('cccccccccccc… · только на часах'))
  assert.deepEqual(JSON.parse(files.get(SETTINGS_FILE)).contacts.map(c => c.alias), ['Ян', 'Mac'])
  // the keyboard's back gesture cancels without saving
  tap('Добавить')
  assert.equal(gesture(4), true)
  settle()
  assert.ok(has('Добавить') && has('Ян'))
  // deleting the alias of a watch-only contact removes it from the list
  tap('Ян')
  pullPanel()
  tap('Карточка контакта')
  assert.ok(has('Псевдоним: Ян') && has('Нода его не слышала'))
  tap('Удалить псевдоним')
  assert.ok(has('Добавить') && !has('Ян') && has('Mac'))
  assert.deepEqual(JSON.parse(files.get(SETTINGS_FILE)).contacts.map(c => c.alias), ['Mac'])

  // Without the link: the node screen says so, the contacts show the watch's aliases.
  tap('Назад')
  ble.link({ connected: 1, connect_id: 4, dev_addr: addr })
  settle()
  tap('Удалённая нода')
  assert.ok(texts().some(x => x.startsWith('Нода не подключена')) && has('Обновить'))
  tap('Назад')
  tap('Контакты')
  assert.ok(texts().some(x => x.startsWith('Нода не подключена: показаны')) && has('Mac'))
  page.onDestroy()
})
