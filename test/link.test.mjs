import test from 'node:test'
import assert from 'node:assert/strict'
import { NodeLink, DETECT_REQUEST, DETECT_RESPONSE } from '../lib/link.mjs'
import { NUS } from '../lib/probe.mjs'

const TX = NUS.replace('0001-', '0003-')
const RX = NUS.replace('0001-', '0002-')
const mac = Uint8Array.of(1, 2, 3, 4, 5, 6).buffer
const target = { dev_name: 'RNode Reticulim', dev_addr: mac, rssi: -55 }
const MAC = '01:02:03:04:05:06'

function fixture(options = {}) {
  const events = {}
  const calls = []
  const ble = {
    mstStartScan(cb) { events.ad = cb; return true },
    mstStopScan() { calls.push('stop'); return true },
    mstConnect(addr, cb) { events.link = cb; calls.push('connect'); return true },
    mstPair(id) { calls.push(['pair', id]); return true },
    mstOnPrepare(cb) { events.prepare = cb; return true },
    mstBuildProfile(obj) { calls.push(['profile', obj]); return true },
    mstOnDescWriteComplete(cb) { events.desc = cb; return true },
    mstOnCharaNotification(cb) { events.notify = cb },
    mstOnCharaWriteComplete(cb) { events.rx = cb },
    mstWriteDescriptor(...args) { calls.push(['cccd', ...args]) },
    mstWriteCharacteristic(...args) { calls.push(['rx', ...args]) },
    // 0.11.4: not in the Zepp docs (easy-ble calls it): a Write Command
    mstWriteCharacteristicWithoutResponse(...args) { calls.push(['cmd', ...args]); return options.commandReply ? options.commandReply() : undefined },
    mstOffAllCb() { calls.push('off') },
    mstDestroyProfileInstance(id) { calls.push(['destroy', id]) },
    mstDisconnect(id) { calls.push(['disconnect', id]); return true }
  }
  const timers = new Map()
  let n = 0
  const clock = { set(cb, ms) { timers.set(++n, { cb, ms }); return n }, clear(id) { timers.delete(id) } }
  const fire = ms => {
    for (const [id, t] of timers) if (ms === undefined || t.ms === ms) { timers.delete(id); t.cb(); return true }
    return false
  }
  const log = []
  const paired = []
  const counters = { online: 0 }
  const nodeEvents = []
  const link = new NodeLink(ble, { queryPermission: () => [2] }, {
    clock, node: options.node || null, now: () => 1795632000999,
    onEvent: (key, args) => log.push([key, ...args]),
    onPaired: node => paired.push(node),
    onOnline: () => counters.online++,
    onNodeEvent: line => nodeEvents.push(line)
  })
  // Connected link → profile prepared → TX CCCD written.
  const secure = () => {
    fire(50)
    events.prepare(42, 0)
    assert.deepEqual(calls.find(c => c[0] === 'cccd').slice(1, 4), [42, TX, '2902'])
    events.desc(42, TX, '2902', 0)
  }
  return { link, events, calls, log, paired, fire, secure, counters, nodeEvents }
}

test('fresh pairing: mstPair, user confirmation, level-4 subscription, saved node and link check', () => {
  const { link, events, calls, log, paired, secure, counters, nodeEvents } = fixture()
  const online = () => counters.online
  assert.equal(link.scan(), true)
  assert.equal(link.state, 'scanning')
  events.ad(target)
  assert.equal(link.devices.length, 1)
  link.pairWith(0)
  assert.equal(link.state, 'connecting')
  assert.ok(calls.includes('stop'))
  events.link({ connected: 0, connect_id: 7, dev_addr: mac })
  assert.equal(link.state, 'confirm')
  assert.deepEqual(calls.find(c => c[0] === 'pair'), ['pair', 7])
  assert.equal(calls.some(c => c[0] === 'profile'), false) // nothing until the user confirms
  link.confirmed()
  assert.equal(link.state, 'securing')
  const profile = calls.find(c => c[0] === 'profile')
  assert.equal(profile, undefined) // the profile is built 50 ms later (NusProbe deadline)
  secure()
  assert.equal(link.state, 'online')
  assert.deepEqual(paired, [{ mac: MAC, name: 'RNode Reticulim' }])
  const write = calls.find(c => c[0] === 'rx')
  assert.deepEqual([write[1], write[2], Array.from(new Uint8Array(write[3]))], [42, RX, DETECT_REQUEST])
  // Protocol v0: INFO waits until the DETECT write is acknowledged, then goes as one piece.
  assert.deepEqual(writes(calls), [DETECT_REQUEST])
  events.rx(42, RX, 0)
  assert.deepEqual(writes(calls).at(-1), Array.from(ascii('INFO\n')))
  events.rx(42, RX, 0)
  // Then the watch's clock (whole Unix seconds), for Reticulum and LXMF timestamps.
  assert.deepEqual(writes(calls).at(-1), Array.from(ascii('TIME 1795632000\n')))
  events.rx(42, RX, 0)
  // Then EVENTS ON (0.7.0): from now on the node pushes '!' lines to this link.
  assert.deepEqual(writes(calls).at(-1), Array.from(ascii('EVENTS ON\n')))
  events.rx(42, RX, 0)
  events.notify(42, TX, Uint8Array.from(DETECT_RESPONSE).buffer, 4)
  assert.equal(link.checked, true)
  // The reply arrives in 20-byte notifications and is assembled up to '\n'.
  notifyText(events, 'IDENTITY 9877cd99922271e0938596eb046d061e DELIVERY 6f447b7c1e8c27fd259e5ed03a848add\n')
  assert.deepEqual(link.info, { identity: '9877cd99922271e0938596eb046d061e', delivery: '6f447b7c1e8c27fd259e5ed03a848add' })
  notifyText(events, 'TIME OK 1795632000\n')
  assert.equal(online(), 0)
  // An event before the EVENTS ON reply takes no reply callback.
  notifyText(events, '!MSG c0c1c2c3c4c5c6c7c8c9cacbcccdcecf a852481a3f660a36d21fc263b3d2bc15\n')
  assert.deepEqual(nodeEvents, ['!MSG c0c1c2c3c4c5c6c7c8c9cacbcccdcecf a852481a3f660a36d21fc263b3d2bc15'])
  notifyText(events, 'EVENTS ON\n')
  assert.equal(online(), 1) // the app's sync starts here (sync.mjs)
  // A MSG reply (the sync reads it) is still parsed for the journal; nothing more is asked.
  const before0 = writes(calls).length
  notifyText(events, 'MSG c0c1c2c3c4c5c6c7c8c9cacbcccdcecf a852481a3f660a36d21fc263b3d2bc15 1795632000 01 ' +
    'd09fd180d0b8d0b2d0b5d18220d18120' + '4d6163\n')
  assert.deepEqual(link.message, { id: 'c0c1c2c3c4c5c6c7c8c9cacbcccdcecf', source: 'a852481a3f660a36d21fc263b3d2bc15',
    time: 1795632000, flags: 1, text: 'Привет с Mac' })
  notifyText(events, 'INBOX 3\n')
  assert.equal(link.inboxCount, 3)
  assert.equal(writes(calls).length, before0) // 0.7.0: no automatic READ or LIST any more
  notifyText(events, 'ERR STORAGE\r\nEMP')
  notifyText(events, 'TY\n')
  assert.deepEqual(log.map(e => e[0]), ['evScan', 'evFound', 'evConnecting', 'evConnected', 'evPairRequest',
    'evSecured', 'evSaved', 'evCheckSent', 'evCheckOk', 'evInfo', 'evTime', 'evMessage', 'evInbox', 'evData', 'evData'])
  assert.deepEqual(log.slice(-5), [['evTime'], ['evMessage', 'a852481a', 'Привет с Mac'], ['evInbox', '3'],
    ['evData', 'ERR STORAGE'], ['evData', 'EMPTY']])

  // A long command is split into 20-byte writes sent one after another.
  const put = 'PUT ' + '0'.repeat(32) + ' ' + '1'.repeat(32) + ' ' + 'ab'.repeat(20)
  const before = writes(calls).length
  assert.equal(link.request(put), true)
  assert.equal(link.request('NEXT'), true)
  for (let i = 0; i < 8; i++) events.rx(42, RX, 0)
  const sent = writes(calls).slice(before)
  assert.ok(sent.every(piece => piece.length <= 20))
  assert.equal(String.fromCharCode(...sent.flat()), put + '\nNEXT\n')
  assert.equal(link.request('NO\u0001CTRL'), false)

  // A failed write drops the rest of the queue and reports the status.
  link.request('A'.repeat(50))
  events.rx(42, RX, 3)
  const afterError = writes(calls).length
  events.rx(42, RX, 0)
  assert.equal(writes(calls).length, afterError)
  assert.deepEqual(log.at(-1), ['evError', 'RX status=3'])
})

function ascii(text) {
  return Uint8Array.from(text, c => c.charCodeAt(0))
}

function writes(calls) {
  return calls.filter(c => c[0] === 'rx').map(c => Array.from(new Uint8Array(c[3])))
}

function notifyText(events, text) {
  for (let i = 0; i < text.length; i += 20) {
    const piece = ascii(text.slice(i, i + 20))
    events.notify(42, TX, piece.buffer, piece.length)
  }
}

test('saved node reconnects without mstPair and is not saved again', () => {
  const { link, events, calls, log, paired, secure } = fixture({ node: { mac: MAC, name: 'RNode Reticulim' } })
  assert.equal(link.reconnect(), true)
  events.ad({ dev_addr: Uint8Array.of(9, 9, 9, 9, 9, 9).buffer, dev_name: 'RNode other' })
  assert.equal(link.state, 'scanning')
  events.ad({ dev_addr: mac, service_uuid_array: [NUS] }) // scan response without a name
  assert.equal(link.state, 'connecting')
  events.link({ connected: 0, connect_id: 3, dev_addr: mac })
  assert.equal(link.state, 'securing')
  secure()
  assert.equal(link.state, 'online')
  assert.equal(calls.some(c => c[0] === 'pair'), false)
  assert.deepEqual(paired, [])
  assert.equal(link.label(), 'RNode Reticulim')
  assert.deepEqual(log.map(e => e[0]), ['evConnecting', 'evConnected', 'evSecured', 'evCheckSent'])
})

test('replies reach the callback of their command, in order; a drop answers null (0.6.0)', () => {
  const { link, events, secure } = fixture({ node: { mac: MAC, name: 'RNode Reticulim' } })
  link.reconnect()
  events.ad({ dev_addr: mac, dev_name: 'RNode Reticulim' })
  events.link({ connected: 0, connect_id: 3, dev_addr: mac })
  secure()
  assert.equal(link.state, 'online')
  const notify = text => {
    const bytes = Uint8Array.from(text, c => c.charCodeAt(0))
    for (let i = 0; i < bytes.length; i += 20) events.notify(42, TX, bytes.slice(i, i + 20).buffer, Math.min(20, bytes.length - i))
  }
  const got = []
  // INFO, TIME and INBOX were sent at connect without callbacks; ours come after them.
  assert.equal(link.request('CONFIG', line => got.push(['config', line])), true)
  assert.equal(link.request('NAME', line => got.push(['name', line])), true)
  assert.equal(link.request('NAME \u0001'), false) // not ASCII: refused, no callback queued
  notify('IDENTITY 9877cd99922271e0938596eb046d061e DELIVERY 6f447b7c1e8c27fd259e5ed03a848add\n')
  notify('TIME OK 1795632000\n')
  notify('INBOX 0\n')
  assert.deepEqual(got, [])
  notify('CONFIG freq=868300000 bw=125000 sf=7 cr=5 txp=14 air=1.0 rule=1.0/14 warn=- led=30 silent=0 gps=1 battery=94%/4099mV\n')
  notify('NAME 4e "N"\n')
  assert.deepEqual(got.map(g => g[0]), ['config', 'name'])
  assert.match(got[0][1], /^CONFIG freq=868300000/)
  assert.equal(got[1][1], 'NAME 4e "N"')
  // a command still waiting when the link drops gets null
  link.request('CONTACTS', line => got.push(['contacts', line]))
  events.link({ connected: 1, connect_id: 3, dev_addr: mac })
  assert.equal(link.state, 'idle')
  assert.deepEqual(got.at(-1), ['contacts', null])
  assert.equal(link.waiting.length, 0)
})

test('saved node missing from the scan, dropped links and user cancel return to idle', () => {
  const missing = fixture({ node: { mac: MAC, name: 'N' } })
  missing.link.reconnect()
  missing.fire(15000)
  assert.equal(missing.link.state, 'idle')
  assert.deepEqual(missing.log.at(-1), ['evNotFound', 'N'])

  const dropped = fixture({ node: { mac: MAC, name: 'N' } })
  dropped.link.reconnect()
  dropped.events.ad(target)
  dropped.events.link({ connected: 0, connect_id: 3, dev_addr: mac })
  dropped.secure()
  assert.equal(dropped.link.state, 'online')
  dropped.events.link({ connected: 2, connect_id: 3 })
  assert.equal(dropped.link.state, 'idle')
  assert.equal(dropped.log.filter(e => e[0] === 'evDisconnected').length, 1)

  const cancel = fixture()
  cancel.link.scan()
  cancel.events.ad(target)
  cancel.link.pairWith(0)
  cancel.events.link({ connected: 0, connect_id: 5, dev_addr: mac })
  assert.equal(cancel.link.state, 'confirm')
  cancel.link.disconnect()
  assert.equal(cancel.link.state, 'idle')
  assert.ok(cancel.calls.some(c => c[0] === 'disconnect' && c[1] === 5))
  assert.equal(cancel.log.filter(e => e[0] === 'evDisconnected').length, 1)
  assert.equal(cancel.link.scan(), true) // a new search is possible right away
})

test('a refused TX subscription ends the attempt as failed with the error shown', () => {
  const { link, events, log, fire } = fixture()
  link.scan()
  events.ad(target)
  link.pairWith(0)
  events.link({ connected: 0, connect_id: 1, dev_addr: mac })
  link.confirmed()
  fire(50)
  events.prepare(42, 0)
  events.desc(42, TX, '2902', 5)
  assert.equal(link.state, 'failed')
  assert.ok(log.some(e => e[0] === 'evError' && /status=5/.test(e[1])))
  assert.equal(link.scan(), true)
})

test('utf8 decodes message text and replaces broken sequences', async () => {
  const { utf8 } = await import('../lib/link.mjs')
  assert.equal(utf8([0x48, 0x69]), 'Hi')
  assert.equal(utf8([0xd0, 0x9f, 0xd1, 0x80]), 'Пр')
  assert.equal(utf8([0xf0, 0x9f, 0x98, 0x80]), '\u{1F600}')
  assert.equal(utf8([0xd0]), '�')            // cut sequence
  assert.equal(utf8([0xff, 0x41]), '�A')     // invalid byte
  assert.equal(utf8([0xe0, 0x41, 0x42]), '�AB')
})

test('0.11.4: a binary transfer as Write Commands (confirmed, n at once) or in bursts ended by a request', () => {
  let refuse = 0
  const { link, events, calls, log, secure, fire } = fixture({ node: { mac: MAC, name: 'RNode Reticulim' },
    commandReply: () => (refuse-- > 0 ? false : undefined) })
  link.reconnect()
  events.ad(target)
  events.link({ connected: 0, connect_id: 3, dev_addr: mac })
  secure()
  for (let i = 0; i < 4; i++) events.rx(42, RX, 0) // DETECT, INFO, TIME, EVENTS ON
  notifyText(events, 'IDENTITY 9877cd99922271e0938596eb046d061e DELIVERY 6f447b7c1e8c27fd259e5ed03a848add\n')
  notifyText(events, 'TIME OK 1795632000\nEVENTS ON\n')
  assert.equal(link.waiting.length, 0)
  assert.equal(link.fast, '') // every link starts with Write Requests
  assert.equal(link.canCommand(), true)
  link.chunk = 100
  const kinds = from => calls.slice(from).filter(c => c[0] === 'rx' || c[0] === 'cmd').map(c => c[0])
  const bytesOf = from => calls.slice(from).filter(c => c[0] === 'rx' || c[0] === 'cmd').flatMap(c => Array.from(new Uint8Array(c[3])))
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 255)

  // 'c4': Write Commands the watch confirms, 4 at once; a command line still goes as one request
  link.fast = 'c4'
  let from = calls.length
  link.request('A'.repeat(250)) // 251 bytes: 3 writes
  assert.deepEqual(kinds(from), ['rx'])
  events.rx(42, RX, 0)
  events.rx(42, RX, 0)
  events.rx(42, RX, 0)
  notifyText(events, 'ERR INVALID\n')
  link.beginRaw()
  const confirmed = []
  let done = false
  from = calls.length
  link.sendBytes(bytes, () => { done = true }, n => confirmed.push(n))
  assert.deepEqual(kinds(from), ['cmd', 'cmd', 'cmd', 'cmd'])
  const held = []
  link.request('LIST', line => held.push(line)) // someone else's command waits
  events.rx(42, RX, 0)
  assert.equal(kinds(from).length, 5)
  assert.deepEqual(confirmed, [100])
  for (let i = 0; i < 9; i++) events.rx(42, RX, 0)
  assert.deepEqual(kinds(from), new Array(10).fill('cmd'))
  assert.deepEqual(confirmed, [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000])
  assert.equal(done, true)
  assert.deepEqual(bytesOf(from), Array.from(bytes))
  link.endRaw()
  assert.deepEqual(kinds(from).at(-1), 'rx') // LIST
  events.rx(42, RX, 0)
  notifyText(events, 'LIST 0 0\n')
  assert.deepEqual(held, ['LIST 0 0'])

  // 'b4': 3 Write Commands, then a Write Request; the next burst after its answer; the last
  // write of the file is always a request
  link.fast = 'b4'
  link.beginRaw()
  confirmed.length = 0
  from = calls.length
  link.sendBytes(bytes, null, n => confirmed.push(n))
  assert.deepEqual(kinds(from), ['cmd', 'cmd', 'cmd', 'rx'])
  events.rx(42, RX, 0)
  assert.deepEqual(kinds(from).slice(4), ['cmd', 'cmd', 'cmd', 'rx'])
  events.rx(42, RX, 0)
  assert.deepEqual(kinds(from).slice(8), ['cmd', 'rx'])
  events.rx(42, RX, 0)
  assert.deepEqual(confirmed, [400, 800, 1000])
  assert.deepEqual(bytesOf(from), Array.from(bytes))
  assert.equal(link.flying.length, 0)
  link.endRaw()

  // a command the watch refuses (the call returns false) goes as the burst's request
  link.beginRaw()
  refuse = 1
  from = calls.length
  link.sendBytes(bytes.subarray(0, 400))
  assert.deepEqual(kinds(from), ['cmd', 'rx']) // the refused call, then the same bytes as a request
  assert.deepEqual(bytesOf(from).slice(100), Array.from(bytes.subarray(0, 100)))
  events.rx(42, RX, 0)
  assert.deepEqual(kinds(from).slice(2), ['cmd', 'cmd', 'rx'])
  events.rx(42, RX, 0)
  link.endRaw()

  // a write that fails in a fast transfer: the fast way is off (not the write size), the
  // bytes not sent are dropped, the transfer's answer still reaches its callback
  link.fast = 'c4'
  link.beginRaw()
  const answers = []
  link.expect(line => answers.push(line))
  from = calls.length
  link.sendBytes(bytes)
  events.rx(42, RX, 0)
  events.rx(42, RX, 3)
  assert.deepEqual(log.slice(-2), [['evError', 'RX status=3'], ['evFastOff']])
  assert.deepEqual([link.fast, link.chunk, link.raw, link.outbox.length, link.flying.length], ['', 100, true, 0, 0])
  events.rx(42, RX, 0) // late completions change nothing: strays
  events.rx(42, RX, 0)
  assert.equal(kinds(from).length, 5)
  notifyText(events, 'ERR VOICE CRC 12345678\n')
  assert.deepEqual(answers, ['ERR VOICE CRC 12345678'])
  link.endRaw(true)

  // Write Commands that are never confirmed: the node gives up (TIMEOUT), dropFlying lets
  // the next commands go at once instead of after the 10 s timeout
  link.fast = 'c8'
  link.beginRaw()
  link.expect(line => answers.push(line))
  link.sendBytes(bytes)
  assert.equal(link.flying.length, 8)
  link.endRaw(true)
  from = calls.length
  link.request('LIST', line => held.push(line))
  assert.deepEqual(kinds(from), []) // waits for the writes in flight
  link.dropFlying()
  assert.deepEqual(kinds(from), ['rx'])
  events.rx(42, RX, 0)
  notifyText(events, 'ERR VOICE TIMEOUT 0\nLIST 0 0\n')
  assert.equal(answers.at(-1), 'ERR VOICE TIMEOUT 0')
  assert.equal(held.at(-1), 'LIST 0 0')
  assert.equal(fire(10000), false) // no timeout left

  // a counted command that is never confirmed and nobody gives up: one timeout for all
  link.fast = 'c2'
  link.beginRaw()
  link.expect(line => answers.push(line))
  link.sendBytes(bytes.subarray(0, 200))
  assert.equal(fire(10000), true)
  assert.deepEqual(log.slice(-2), [['evError', 'RX status=-1'], ['evFastOff']])
  notifyText(events, 'ERR VOICE TIMEOUT 0\n')
  link.endRaw()

  // the lab's one line as a Write Command: nothing waits for its write; a completion for it
  // is a stray; a reply that never comes can be forgotten
  const strays = link.strays
  from = calls.length
  const lost = () => {}
  link.request('BLETEST xx', lost, true, false, true)
  assert.deepEqual(kinds(from), ['cmd'])
  assert.equal(link.flying.length, 0)
  events.rx(42, RX, 0)
  assert.equal(link.strays, strays + 1)
  assert.equal(link.waiting.length, 1)
  link.forgetReply(lost)
  assert.equal(link.waiting.length, 0)
  assert.deepEqual(link.commandReplies, ['undefined', 'false'])
  // the watch refuses that line: noted, the write size and the waiting replies stay
  refuse = 1
  link.request('BLETEST yy', lost, true, false, true)
  assert.deepEqual(log.at(-1), ['evError', 'RX command'])
  assert.deepEqual([link.chunk, link.waiting.length], [100, 1])
  link.forgetReply(lost)
  assert.equal(link.state, 'online')

  // a failed write before the bytes (the BIN line): as any command, its callback gets null
  link.beginRaw()
  const bin = []
  link.request('VOICE BIN 1000 00000000', line => bin.push(line), false, true)
  events.rx(42, RX, 3)
  assert.deepEqual(bin, [null])
  assert.equal(link.raw, false)
  assert.equal(log.at(-1)[0], 'evWriteSmall') // not in a fast transfer: the size goes back to 20
  assert.equal(link.chunk, 20)
})
