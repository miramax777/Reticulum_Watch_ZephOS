import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

test('watch UI opens the GATT experiment, subscribes manually and recovers its last step at startup', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const files = new Map()
  const widgets = new Set()
  const callbacks = {}
  const displayCalls = []
  let wristResult = 0
  function displayCall(name, options) {
    displayCalls.push([name, options])
    return name === 'pauseDropWristScreenOff' ? wristResult : 0
  }
  let page, writeArgs
  const addr = Uint8Array.of(1, 2, 3, 4, 5, 6).buffer
  const modules = {
    '@zos/app': { queryPermission: () => [2] },
    '@zos/display': Object.fromEntries([
      'setPageBrightTime', 'pauseDropWristScreenOff', 'pausePalmScreenOff',
      'resetPageBrightTime', 'resetDropWristScreenOff', 'resetPalmScreenOff'
    ].map(name => [name, options => displayCall(name, options)])),
    '@zos/fs': {
      readFileSync: ({path}) => files.get(path),
      writeFileSync: ({path, data}) => files.set(path, data)
    },
    '@zos/ui': {
      widget: { TEXT: 1, FILL_RECT: 2 }, align: {}, event: {}, prop: {},
      createWidget(kind, options) {
        const w = {
          text: options.text,
          setProperty(_, text) { this.text = text },
          addEventListener(_, cb) { this.click = cb }
        }
        widgets.add(w)
        return w
      },
      deleteWidget(w) { widgets.delete(w) }
    },
    '@zos/ble': {
      mstStartScan(cb) { callbacks.ad = cb; return true },
      mstStopScan() { return true },
      mstConnect(_, cb) { callbacks.link = cb; cb({connected:0, connect_id:0, dev_addr:addr}); return true },
      mstPair() { return true },
      mstOnPrepare(cb) { callbacks.prepare = cb; return true },
      mstBuildProfile() { return true },
      mstOnCharaNotification() {},
      mstOnDescWriteComplete(cb) { callbacks.write = cb },
      mstWriteDescriptor(...args) { writeArgs = args },
      mstOffAllCb() {}, mstDestroyProfileInstance() {}, mstDisconnect() { return true }
    }
  }
  globalThis.pageModules = modules
  globalThis.Page = def => { page = def }
  globalThis.require = key => modules[key]
  const hooks = registerHooks({
    resolve(key, ctx, next) {
      if (!(key in modules)) return next(key, ctx)
      const exports = Object.keys(modules[key]).join(', ')
      const source = 'export const {' + exports + '} = globalThis.pageModules[' + JSON.stringify(key) + ']'
      return { shortCircuit:true, url:'data:text/javascript,' + encodeURIComponent(source) }
    }
  })
  t.after(() => {
    hooks.deregister()
    delete globalThis.pageModules
    delete globalThis.Page
    delete globalThis.require
  })
  await import('../gatt/page/index.js')
  const find = text => Array.from(widgets).find(w => w.text === text)
  const tap = text => { assert.ok(find(text)?.click, text); find(text).click(); t.mock.timers.tick(0) }
  page.build()
  assert.deepEqual(displayCalls, [
    ['setPageBrightTime', { brightTime: 2147483000 }],
    ['pauseDropWristScreenOff', { duration: 0 }],
    ['pausePalmScreenOff', { duration: 0 }]
  ])
  tap('Начать поиск')
  callbacks.ad({ dev_name:'RNode A7BB', dev_addr:addr })
  t.mock.timers.tick(180)
  tap('Подключить')
  tap('Проверки')
  tap('A · Без пары')
  t.mock.timers.tick(50)
  const marker = files.get('last-ble-step.txt')
  assert.equal(marker, 'A · pair=false / Вызов mstBuildProfile')
  callbacks.prepare({profile:4, status:0})
  t.mock.timers.tick(180)
  tap('Подписка TX')
  assert.equal(files.get('last-ble-step.txt'), 'A · pair=false / Вызов mstWriteDescriptor')
  callbacks.write({profile:4, chara:writeArgs[1], desc:'2902', status:0})
  t.mock.timers.tick(180)
  assert.ok(find('TX подписан'))
  tap('Отчёт')
  assert.ok(find('Последний шаг BLE'))
  tap('Журнал')
  assert.ok(find('Журнал BLE'))
  assert.ok(JSON.parse(files.get('ble-session.json')).entries.some(([, event]) => event === 'Ответ TX CCCD · status=0, p=4'))
  tap('Назад')
  tap('След. >')
  assert.ok(find('Nordic UART'))
  page.onDestroy()
  assert.deepEqual(displayCalls.slice(3).map(([name]) => name),
    ['resetPageBrightTime', 'resetDropWristScreenOff', 'resetPalmScreenOff'])
  // Emulate a cold startup after native execution stopped at the saved build marker.
  widgets.clear()
  files.set('last-ble-step.txt', marker)
  page.build()
  tap('Отчёт')
  assert.ok(find('Последний шаг BLE'))
  assert.ok(Array.from(widgets).some(w => String(w.text).includes('mstBuildProfile')))
  page.onDestroy()

  widgets.clear()
  page.build()
  tap('Начать поиск')
  callbacks.ad({ dev_name:'RNode CMP', dev_addr:addr })
  t.mock.timers.tick(180)
  tap('Подключить')
  tap('Проверки')
  tap('C · Сначала Pair')
  assert.ok(find('mstPair → true'))
  assert.equal(find('Подписка TX'), undefined)
  tap('Профиль NUS')
  t.mock.timers.tick(50)
  assert.equal(files.get('last-ble-step.txt'), 'C · mstPair / Вызов mstBuildProfile')
  callbacks.prepare({profile:5, status:0})
  t.mock.timers.tick(180)
  tap('Подписка TX')
  callbacks.write({profile:5, chara:writeArgs[1], desc:'2902', status:0})
  t.mock.timers.tick(180)
  assert.ok(find('TX подписан'))
  page.onDestroy()

  // Bip 6 reports a disconnect after the protected CCCD write, without an ATT callback.
  widgets.clear()
  page.build()
  tap('Начать поиск')
  callbacks.ad({ dev_name:'RNode Z', dev_addr:addr })
  t.mock.timers.tick(180)
  tap('Подключить')
  tap('Проверки')
  tap('A · Без пары')
  t.mock.timers.tick(50)
  callbacks.prepare({profile:6, status:0})
  t.mock.timers.tick(180)
  tap('Подписка TX')
  t.mock.timers.tick(30000)
  callbacks.link({connected:2, connect_id:0})
  callbacks.write({profile:6, chara:writeArgs[1], desc:'2902', status:0})
  t.mock.timers.tick(180)
  tap('Отчёт')
  tap('Журнал')
  const saved = files.get('ble-session.json')
  const entries = JSON.parse(saved).entries
  const when = text => entries.find(([,e]) => e === text)[0]
  assert.equal(when('callback connected=2, id=0') - when('Вызов mstWriteDescriptor'), 30000)
  assert.ok(entries.some(([,e]) => e === 'Разрыв до ответа TX CCCD · уведомлений 0'))
  assert.ok(entries.every(([,e]) => !e.includes('Ответ TX CCCD') && !e.includes('mstPair')))
  assert.equal(entries[0][1], 'Подключить · RNode Z')
  assert.ok(find('< Пред.'))
  while (find('< Пред.')) tap('< Пред.')
  assert.ok(Array.from(widgets).some(w => String(w.text).includes('Подключить · RNode Z')))
  page.onDestroy()
  widgets.clear()
  page.build()
  tap('Отчёт')
  tap('Журнал')
  assert.ok(find('Журнал BLE'))
  assert.deepEqual(page.journal.entries, entries)
  page.onDestroy()

  // The page keeps its connection history even if one display setting fails. (This used to
  // run on the old base client page/index.js, which is now the Reticulim user app; the
  // behaviour belongs to the shared probe-page.js, so the GATT page is used.)
  files.clear()
  widgets.clear()
  wristResult = -1
  page.build()
  tap('Начать поиск')
  callbacks.ad({ dev_name:'RNode Z', dev_addr:addr })
  t.mock.timers.tick(180)
  tap('Подключить')
  page.onDestroy()
  assert.deepEqual(displayCalls.slice(-2).map(([name]) => name),
    ['resetPageBrightTime', 'resetPalmScreenOff'])
  widgets.clear()
  page.build()
  tap('Отчёт')
  tap('Журнал')
  assert.ok(page.journal.entries.some(([,e]) => e === 'callback connected=0, id=0'))
  tap('Назад')
  while (find('След. >')) tap('След. >')
  assert.ok(find('Экран'))
  assert.ok(find('pauseDropWristScreenOff →'))
  page.onDestroy()
})
