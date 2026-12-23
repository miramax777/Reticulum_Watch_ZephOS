import test from 'node:test'
import assert from 'node:assert/strict'
import { Probe, NusProbe, NUS } from '../lib/probe.mjs'

const mac = Uint8Array.of(1, 2, 3, 4, 5, 6).buffer
const other = Uint8Array.of(6, 5, 4, 3, 2, 1).buffer
const target = { dev_name: 'RNode 6955', dev_addr: mac, rssi: -61 }

function fixture(overrides = {}, access = {}, Controller = Probe) {
  const events = {}
  const calls = []
  const ble = {
    mstStartScan(cb) { events.ad = cb; return true },
    mstStopScan() { calls.push('stop'); return true },
    mstConnect(addr, cb) { events.link = cb; calls.push(['connect', addr]); return true },
    mstOnPrepare(cb) { events.prepare = cb; return true },
    mstBuildProfile(obj) { calls.push(obj); return true },
    mstOnDescWriteComplete(cb) { events.write = cb; return true },
    mstOnCharaNotification(cb) { events.notify = cb },
    mstWriteDescriptor(...args) { calls.push(args) },
    mstOffAllCb() { calls.push('off') },
    mstDestroyProfileInstance(id) { calls.push(['destroy', id]) },
    mstDisconnect(id) { calls.push(['disconnect', id]); return true },
    mstPair(id) { calls.push(['pair', id]); return true },
    ...overrides
  }
  const timers = new Map()
  let n = 0
  const clock = {
    set(cb) { timers.set(++n, cb); return n },
    clear(id) { timers.delete(id) }
  }
  const p = new Controller(ble, { queryPermission: () => [2], ...access }, () => {}, clock)
  const expire = () => {
    const [id, cb] = timers.entries().next().value
    timers.delete(id)
    cb()
  }
  const connect = () => {
    p.scan()
    events.ad(target)
    p.connect()
    events.link({ connected: 0, connect_id: 0, dev_addr: mac })
  }
  return { p, ble, events, calls, timers, expire, connect }
}

test('scan filters by name, advertised UUID or service data, merges split reports by address', () => {
  const { p, events, calls, expire } = fixture()
  p.scan()
  events.ad({ dev_addr: other, dev_name: 'Headphones' })
  events.ad(target)
  events.ad({ dev_addr: mac, service_uuid_array: [NUS.toUpperCase()], rssi: 0 })
  events.ad({ dev_addr: other, service_data_array: [{ uuid: NUS, service_data: Uint8Array.of(15).buffer }] })
  expire()
  events.ad(target)
  assert.equal(p.state.phase, 'results')
  assert.equal(p.state.count, 4)
  assert.equal(p.state.devices.length, 2)
  assert.deepEqual(p.state.devices[0].uuids, [NUS.toUpperCase()])
  assert.equal(p.state.devices[0].rssi, 0)
  assert.equal(p.state.devices[0].name, 'RNode 6955')
  assert.equal(p.state.devices[1].data[0], NUS + ' 0f')
  p.select(1)
  p.connect()
  assert.deepEqual(calls, ['stop', ['connect', other]])
  assert.equal(p.state.link, 'не подтверждено')
})

test('empty scan times out without fabricating negative capability evidence', () => {
  const { p, expire } = fixture()
  p.scan()
  expire()
  assert.equal(p.state.count, 0)
  assert.equal(p.state.link, 'не подтверждено')
  assert.equal(p.state.devices.length, 0)
})

test('missing, false and throwing central APIs leave an explicit cause', () => {
  for (const [start, error] of [[undefined, /unavailable/], [() => false, /false/],
    [() => { throw Error('SecurityError') }, /SecurityError/]]) {
    const { p } = fixture({ mstStartScan: start })
    p.scan()
    assert.equal(p.state.phase, 'results')
    assert.match(p.state.error, error)
    assert.equal(p.state.count, 0)
  }
})

test('permission denial, delayed grant, synchronous callback and stale grant', () => {
  for (const result of [0, 2, 'sync', 'stale']) {
    let grant
    const { p } = fixture({}, {
      queryPermission: () => [0],
      requestPermission({ callback }) {
        grant = callback
        if (result === 'sync') callback([2])
        return 0
      }
    })
    p.scan()
    if (result === 'stale') p.end('Отменено')
    grant([result === 'stale' ? 2 : result])
    const expected = result === 'stale' ? 'results' : result === 0 ? 'idle' : 'scan'
    assert.equal(p.state.phase, expected)
  }
})

test('each GATT mode matches the Easy BLE generator and waits for explicit TX subscription', async () => {
  const { registerHooks } = await import('node:module')
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== '@zos/ble') return next(specifier, context)
      const mock = 'export function mstConnect(addr, cb) { cb({dev_addr:addr, connected:0, connect_id:0}) }'
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(mock) }
    }
  })
  let reference
  const tx = NUS.replace('0001-', '0003-')
  try {
    const { BLEMaster } = await import('@silver-zepp/easy-ble')
    const master = new BLEMaster()
    // Easy BLE 1.7.8-e references three undeclared, unused retry arguments
    // in its connect wrapper. Only its generated profile is under test.
    try {
      Object.assign(globalThis, { attempt: 1, max_attempts: 1, timeout_duration: 0 })
      master.connect('01:02:03:04:05:06', () => {})
    } finally {
      delete globalThis.attempt
      delete globalThis.max_attempts
      delete globalThis.timeout_duration
    }
    reference = master.generateProfileObject({ [NUS]: { [tx]: ['2902'] } })
    assert.equal(reference.pair, true)
  } finally { hooks.deregister() }
  for (const pair of [false, true]) {
    const { p, events, calls, timers, expire, connect } = fixture({}, {}, NusProbe)
    connect()
    p.subscribe()
    assert.deepEqual(calls, ['stop', ['connect', mac]])
    assert.equal(events.prepare, undefined)
    p.buildProfile(pair)
    events.prepare(1, 0) // ignored until the build request
    assert.equal(calls.length, 2)
    expire()
    p.buildProfile(!pair)
    assert.deepEqual(calls[2], { ...reference, profile: target.dev_name, pair })
    if (pair) events.prepare({profile: 42, status: 0})
    else events.prepare(42, 0)
    assert.equal(p.state.gatt, 'ready')
    assert.equal(events.write, undefined)
    assert.equal(timers.size, 0)
    p.subscribe()
    p.subscribe()
    assert.equal(calls.length, 4)
    assert.deepEqual(calls[3], [42, tx, '2902', Uint8Array.of(1, 0).buffer, 2])
    for (const wrong of [[3, tx, '2902'], [42, NUS, '2902'], [42, tx, '2901']]) {
      events.write(...wrong, 0)
      assert.equal(p.state.gatt, 'subscribing')
    }
    if (pair) events.write({profile:42, chara:tx, desc:'2902', status:0})
    else events.write(42, tx.toUpperCase(), '00002902-0000-1000-8000-00805f9b34fb', 0)
    assert.equal(p.state.gatt, 'subscribed')
    assert.equal(timers.size, 0)
    const data = Uint8Array.of(1, 2).buffer
    events.notify(6, tx, data, 2)
    events.notify(42, tx, data, 0)
    assert.equal(p.state.nus.count, 0)
    if (pair) events.notify({profile:42, uuid:tx, data, length:2})
    else events.notify(42, tx, data, 2)
    assert.equal(p.state.nus.count, 1)
    p.close()
    events.notify(42, tx, data, 2)
    assert.equal(p.state.nus.count, 1)
    assert.deepEqual(calls.slice(-3), ['off', ['destroy', 42], ['disconnect', 0]])
  }
})

test('RX trial sends one DETECT frame only after subscription and waits for its own write result', () => {
  const tx = NUS.replace('0001-', '0003-')
  const rx = NUS.replace('0001-', '0002-')
  for (const outcome of ['positional', 'object', 'timeout', 'error', 'disconnect']) {
    const { p, connect, calls, events, expire } = fixture({
      mstOnCharaWriteComplete(cb) { events.rx = cb },
      mstWriteCharacteristic(...args) { calls.push(args) }
    }, {}, NusProbe)
    connect()
    p.buildProfile(false, true)
    expire()
    const service = calls[2].list[0].list[0]
    assert.deepEqual([service.len1, service.len2], [2, 2])
    assert.deepEqual(service.list[1], {uuid: rx, permission: 32, desc: 0, len: 0})
    events.prepare(42, 0)
    p.writeDetect()
    assert.equal(events.rx, undefined)
    p.subscribe()
    events.write(42, tx, '2902', 0)
    p.writeDetect()
    const [handle, uuid, frame, length] = calls.at(-1)
    assert.deepEqual([handle, uuid, Array.from(new Uint8Array(frame)), length], [42, rx, [192, 8, 115, 192], 4])
    const before = calls.length
    p.writeDetect()
    assert.equal(calls.length, before)
    events.rx(41, rx, 0)
    events.rx(42, tx, 0)
    assert.equal(p.state.nus.write, 'Ожидание записи RX')
    if (outcome === 'disconnect') {
      events.link({ connected: 2, connect_id: 0 })
      expire()
    } else if (outcome === 'timeout') expire()
    else if (outcome === 'object') events.rx({profile: 42, chara: rx.toUpperCase(), status: 0})
    else events.rx(42, rx, outcome === 'error' ? 3 : 0)
    events.rx(42, rx, 0) // Late or duplicate completions cannot replace an outcome.
    const expected = {timeout: 'RX · тайм-аут', error: 'RX · status=3', disconnect: 'Связь закрыта до ответа'}
    assert.equal(p.state.nus.write, expected[outcome] || 'Запись RX подтверждена')
  }
})

test('failed or absent descriptor confirmation does not report subscription', () => {
  for (const status of [undefined, 5]) {
    const { p, connect, events, expire, calls } = fixture({}, {}, NusProbe)
    connect()
    p.buildProfile(false)
    expire()
    events.prepare(42, 0)
    p.subscribe()
    expire()
    assert.match(p.state.read, /тайм-аут/)
    events.write(...calls.at(-1).slice(0, 3), status)
    assert.equal(p.state.gatt, 'failed')
    assert.match(p.state.read, new RegExp('status=' + status))
  }
})

test('disconnect, failure, missing GATT API, timeouts and late callbacks', () => {
  const { p, events, calls, connect, expire } = fixture({}, {}, NusProbe)
  connect()
  p.buildProfile(false)
  expire()
  expire()
  assert.match(p.state.profile, /тайм-аут/)
  events.prepare(4, 8)
  assert.match(p.state.profile, /status=8/)
  assert.equal(p.state.read, 'не подтверждено')
  events.link({ connected: 2, connect_id: 0, dev_addr: mac })
  expire() // teardown outside the native link callback
  assert.equal(p.state.phase, 'results')
  assert.match(p.state.link, /connected=2/)
  events.prepare(4, 0)
  assert.match(p.state.profile, /status=8/)
  p.connect()
  expire()
  events.link({ connected: 0, connect_id: 3, dev_addr: mac })
  assert.deepEqual(calls.at(-1), ['disconnect', 3])
  p.connect()
  events.link({ connected: 1 })
  assert.match(p.state.link, /connected=1/)
  const missing = fixture({ mstBuildProfile: undefined }, {}, NusProbe)
  missing.connect()
  missing.p.buildProfile(false)
  assert.equal(missing.p.state.phase, 'connected')
  assert.match(missing.p.state.profile, /unavailable · mstBuildProfile/)
})

test('failed stop or disconnect permits cleanup retry and blocks overlapping sessions', () => {
  const f = fixture({ mstStopScan: () => false })
  f.p.scan()
  f.events.ad(target)
  f.p.connect()
  assert.equal(f.p.state.phase, 'scan')
  assert.match(f.p.state.error, /mstStopScan/)
  assert.equal(f.events.link, undefined)
  f.ble.mstStopScan = () => true
  f.p.stopScan()
  f.connect()
  f.ble.mstDisconnect = () => false
  f.p.end('Завершение')
  assert.equal(f.p.state.phase, 'cleanup')
  f.ble.mstDisconnect = () => true
  f.p.end('Завершение')
  assert.equal(f.p.state.phase, 'results')
})

test('destroy ignores late scan results, releases a late connection, cancels clocks', () => {
  const { p, events, calls, timers } = fixture()
  p.scan()
  events.ad(target)
  p.connect()
  p.close()
  events.ad(target)
  events.link({ connected: 0, connect_id: 6, dev_addr: mac })
  assert.equal(p.state.count, 1)
  assert.deepEqual(calls.at(-1), ['disconnect', 6])
  assert.equal(timers.size, 0)
})

test('96 advertising callbacks with no matches retain inspectable evidence', () => {
  const { p, events, expire } = fixture()
  p.scan()
  for (let i = 0; i < 95; i++) events.ad({ dev_addr: mac, dev_name: 'Sensor', rssi: -66 })
  events.ad({ rssi: -70 })
  expire()
  assert.equal(p.state.count, 96)
  assert.equal(p.state.devices.length, 0)
  assert.equal(p.state.nearby.length, 1)
  assert.equal(p.state.nearby[0].count, 95)
  assert.equal(p.state.noAddress, 1)
  p.connect()
  assert.equal(events.link, undefined)
  p.scan()
  assert.equal(p.state.nearby.length, 0)
})

test('a busy scan reserves space for a late RNode and promotes split advertisements', () => {
  const { p, events } = fixture()
  p.scan()
  for (let n = 0; n < 50; n++) events.ad({ dev_addr: Uint8Array.of(n,0,0,0,0,0).buffer })
  assert.equal(p.state.nearby.length, 40)
  assert.ok(p.state.truncated)
  events.ad(target)
  events.ad({ dev_addr: Uint8Array.of(0,0,0,0,0,0).buffer, service_uuid_array: [NUS] })
  assert.equal(p.state.devices.length, 2)
  assert.equal(p.state.devices[1].count, 2)
  assert.equal(p.state.devices[0].named, true)
  assert.equal(p.state.devices[1].nus, true)
})

test('baseline connect, duplicate callback, remote loss and reconnect never start GATT or pair', () => {
  const { p, calls, connect, events, timers } = fixture()
  connect()
  events.link({ connected: 0, connect_id: 0, dev_addr: mac })
  assert.equal(timers.size, 0)
  events.link({ connected: 2, connect_id: 0, dev_addr: mac })
  assert.equal(p.buildProfile, undefined)
  assert.equal(p.readDescriptor, undefined)
  p.pair()
  assert.equal(p.state.phase, 'results')
  assert.deepEqual(calls, ['stop', ['connect', mac]])
  p.connect()
  events.link({ connected: 0, connect_id: 1, dev_addr: mac })
  p.end('Сеанс завершён')
  assert.deepEqual(calls.slice(2), [['connect', mac], ['disconnect', 1]])
  assert.equal(events.prepare, undefined)
})

test('disconnect invalidates pending GATT before deferred native cleanup', () => {
  const { p, events, connect, expire, calls } = fixture({}, {}, NusProbe)
  connect()
  p.buildProfile(false)
  assert.equal(calls.length, 2)
  events.link({ connected: 2, connect_id: 0 })
  events.prepare(42, 0)
  p.subscribe()
  assert.equal(events.write, undefined)
  assert.equal(calls.includes('off'), false)
  expire()
  assert.equal(calls.at(-1), 'off')
  assert.equal(p.state.phase, 'results')
})

test('invalid connection IDs and profile handles are reported before the next native operation', () => {
  const { p, events, calls, expire } = fixture({}, {}, NusProbe)
  p.scan()
  events.ad(target)
  p.connect()
  events.link({ connected: 0, connect_id: -1, dev_addr: mac })
  assert.match(p.state.error, /connect_id: -1/)
  p.buildProfile(false)
  assert.equal(calls.length, 2)
  events.link({ connected: 0, connect_id: 0, dev_addr: mac })
  p.buildProfile(false)
  expire()
  events.prepare(0, 0)
  assert.match(p.state.error, /mstOnPrepare.*profile=0/)
  p.subscribe()
  assert.equal(events.write, undefined)
})

test('native callback JS exceptions become a report and a diagnostic marker', () => {
  const { p, events } = fixture()
  const marks = []
  p.record = (label, immediate) => marks.push([label, immediate])
  p.scan()
  events.ad({ get dev_addr() { throw Error('unreadable') } })
  assert.match(p.state.error, /mstStartScan callback.*unreadable/)
  assert.equal(marks.at(-1)[1], false)
  events.ad(target)
  p.connect()
  assert.deepEqual(marks.at(-1), ['Вызов mstConnect', true])
})

test('requested pairing is independent of GATT and exposes a JS exception', () => {
  const { p, events, connect } = fixture({ mstPair() { throw Error('denied') } })
  connect()
  p.pair()
  assert.match(p.state.error, /mstPair.*denied/)
  assert.equal(events.prepare, undefined)
  assert.equal(p.state.phase, 'connected')
})

test('pair records both the call result and link loss, including synchronous disconnect', () => {
  for (const sync of [true, false]) {
    for (const reply of [true, false]) {
      const { p, ble, connect, events } = fixture()
      const marks = []
      p.record = step => marks.push(step)
      connect()
      const lost = () => events.link({ connected: 2, connect_id: 0 })
      ble.mstPair = () => { if (sync) lost(); return reply }
      p.pair()
      if (!sync) lost()
      assert.match(p.state.link, /connected=2/)
      assert.equal(p.state.pair, 'observed · mstPair → ' + reply)
      assert.match(p.state.pairDrop, /connected=2, через \d+ мс/)
      assert.match(marks.at(-1), new RegExp('mstPair → ' + reply + '.*connected=2'))
      assert.equal(p.state.phase, 'results')
    }
  }
})

test('pair is manual and single-shot per link, and a new link has its own diagnostics', () => {
  const { p, events, calls, connect } = fixture()
  connect()
  p.pair()
  p.pair()
  assert.equal(calls.filter(x => x[0] === 'pair').length, 1)
  events.link({ connected: 2, connect_id: 0 })
  p.connect()
  events.link({connected: 0, connect_id: 7})
  assert.equal(p.state.pairDrop, '')
  assert.equal(p.state.pairStarted, null)
  p.pair()
  assert.deepEqual(calls.at(-1), ['pair', 7])
})

test('explicit Pair on a fresh link leaves GATT untouched until manual prepare', () => {
  const { p, connect, calls, expire, events, timers } = fixture({}, {}, NusProbe)
  connect()
  p.pairBeforeProfile()
  p.pairBeforeProfile()
  p.buildProfile(true)
  p.subscribe()
  assert.equal(timers.size, 0)
  assert.deepEqual(calls, ['stop', ['connect', mac], ['pair', 0]])
  p.buildProfile(false)
  expire()
  assert.equal(calls[3].pair, false)
  assert.equal(p.state.nus.mode, 'C · mstPair')
  events.prepare({ profile: 4, status: 0 })
  assert.equal(calls.length, 4)
  p.subscribe()
  assert.equal(calls[4][0], 4)
})

test('rejected or disconnected explicit Pair cannot continue into a profile build', () => {
  for (const disconnect of [true, false]) {
    const { p, connect, events, ble, timers } = fixture({}, {}, NusProbe)
    connect()
    ble.mstPair = () => {
      if (disconnect) events.link({connected: 2, connect_id: 0})
      return disconnect
    }
    p.pairBeforeProfile()
    p.buildProfile(false)
    assert.equal(disconnect ? p.state.phase : p.state.gatt, disconnect ? 'results' : 'pair-error')
    assert.equal(events.prepare, undefined)
    assert.equal(timers.size, 0)
  }
})
