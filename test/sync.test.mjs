import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatStore, CHAT_MAX, INDEX_FILE } from '../lib/chats.mjs'
import { NodeSync, parseGps, parseHeard, PUT_MAX } from '../lib/sync.mjs'
import { utf8Hex } from '../lib/keyboard.mjs'

const A = 'bb295188792e7180ab77f94e95d56a60', B = 'a852481a3f660a36d21fc263b3d2bc15'
const id = n => n.toString(16).padStart(32, '0')

// A node that answers as console.cpp / node.cpp do (PartMax 187 bytes per piece).
function fakeNode() {
  const node = { inbox: [], queue: {}, heard: [], gps: 'GPS off', log: [], online: true, done: [] }
  node.answer = line => {
    node.log.push(line)
    let m
    if (line === 'LIST') return 'LIST ' + node.inbox.length + ' 0' + node.inbox.slice(0, 13).map(x => ' ' + x.id).join('')
    if ((m = /^READ (\w+)$/.exec(line))) {
      const x = node.inbox.find(y => y.id === m[1])
      if (!x) return 'ERR UNKNOWN_ID ' + m[1]
      const hex = utf8Hex(x.text), first = hex.slice(0, 2 * 187)
      return `MSG ${x.id} ${x.source} ${x.time} ${hex.length > first.length ? '03' : '01'} ${first}`
    }
    if ((m = /^PART (\w+) (\d+)$/.exec(line))) {
      const x = node.inbox.find(y => y.id === m[1])
      const hex = utf8Hex(x.text), off = Number(m[2])
      return `PART ${x.id} ${off} ${hex.length / 2} ${hex.slice(2 * off, 2 * off + 2 * 187)}`
    }
    if ((m = /^DONE (\w+)$/.exec(line))) {
      node.inbox = node.inbox.filter(y => y.id !== m[1])
      node.done.push(m[1])
      return 'ACK DONE ' + m[1]
    }
    if (line === 'HEARD') return 'HEARD ' + node.heard.length
    if ((m = /^HEARD (\d+)$/.exec(line))) {
      const h = node.heard[Number(m[1])]
      return h ? `HEARD ${m[1]} ${node.heard.length} ${h.hash} ${h.time} 1 -37 50 ${utf8Hex(h.name)}` : 'ERR INVALID'
    }
    if (line === 'GPS') return node.gps
    if ((m = /^PUT (\w+) (\w+) (\w+)$/.exec(line))) { node.queue[m[1]] = 'QUEUED'; return 'ACK STORED ' + m[1] }
    if ((m = /^SENDLOC (\w+)$/.exec(line))) {
      if (node.gps === 'GPS off') return 'ERR GPS_OFF'
      if (!/fix=1/.test(node.gps)) return 'ERR NOFIX'
      node.queue[id(0xfe)] = 'QUEUED'
      return 'ACK STORED ' + id(0xfe)
    }
    if ((m = /^GET (\w+)$/.exec(line))) return node.queue[m[1]] ? node.queue[m[1]] + ' ' + m[1] + ' x' : 'ERR UNKNOWN_ID ' + m[1]
    if ((m = /^SET gps=(\d)$/.exec(line))) { node.gps = m[1] === '1' ? 'GPS on nodata' : 'GPS off'; return 'CONFIG freq=868300000 gps=' + m[1] }
    return 'ERR INVALID'
  }
  // NodeLink.request as the app sees it: in order, the reply asynchronously.
  node.link = {
    request(line, cb) {
      if (!node.online) return false
      queueMicrotask(() => { const reply = node.answer(line); if (cb) cb(reply) })
      return true
    }
  }
  return node
}

function memoryIo() {
  const files = new Map()
  return { files, read: p => files.get(p), write: (p, d) => files.set(p, d) }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))
async function idle() { for (let i = 0; i < 50; i++) await settle() }

test('inbox sync: every message read whole (READ + PART), kept, DONE on the node', async () => {
  const node = fakeNode()
  const io = memoryIo()
  const chats = new ChatStore(io)
  const long = 'Проверка '.repeat(60) // 1020 bytes: READ + 5 PART pieces
  node.inbox.push({ id: id(1), source: A, time: 100, text: 'Привет' }, { id: id(2), source: A, time: 101, text: long },
    { id: id(3), source: B, time: 102, text: 'from B' })
  let changes = 0
  const sync = new NodeSync(node.link, { chats, onChange: () => changes++ })
  sync.online()
  await idle()
  assert.deepEqual(node.inbox, [])
  assert.deepEqual(node.done, [id(1), id(2), id(3)])
  assert.deepEqual(chats.messages(A).map(m => m.text), ['Привет', long])
  assert.equal(chats.unread(A), 2)
  assert.equal(chats.unread(B), 1)
  assert.equal(node.log.filter(l => l.startsWith('PART ' + id(2))).length, 5)
  assert.ok(changes > 0)
  // a repeated message (sync cut before DONE) is not doubled
  node.inbox.push({ id: id(1), source: A, time: 100, text: 'Привет' })
  sync.event('!MSG ' + id(1) + ' ' + A)
  await idle()
  assert.equal(chats.messages(A).length, 2)
  assert.equal(chats.unread(A), 2)
  // events during a run start another run after it
  node.inbox.push({ id: id(4), source: B, time: 103, text: 'one' })
  sync.event('!MSG ' + id(4) + ' ' + B)
  node.inbox.push({ id: id(5), source: B, time: 104, text: 'two' })
  sync.event('!MSG ' + id(5) + ' ' + B)
  await idle()
  assert.deepEqual(chats.messages(B).map(m => m.text), ['from B', 'one', 'two'])
  // saved: a new store reads the same
  const again = new ChatStore(io)
  assert.equal(again.unread(B), 3)
  assert.deepEqual(again.messages(A).map(m => m.text), ['Привет', long])
  assert.deepEqual(again.chats(), [B, A])
  again.markRead(B)
  assert.equal(new ChatStore(io).unread(B), 0)
  assert.equal(new ChatStore(io).unreadTotal([A, B]), 2)
})

test('sending, delivery events, pending checks, position, GPS state, feed', async () => {
  const node = fakeNode()
  const io = memoryIo()
  const chats = new ChatStore(io)
  const sync = new NodeSync(node.link, { chats, now: () => 1797265000000 })
  let result = 'x'
  sync.sendText(A, 'Ответ', e => { result = e })
  await idle()
  assert.equal(result, null)
  const out = chats.messages(A)[0]
  assert.deepEqual([out.dir, out.text, out.state, out.time], ['out', 'Ответ', 'queued', 1797265000])
  assert.match(node.log.at(-1), new RegExp('^PUT ' + out.id + ' ' + A + ' ' + utf8Hex('Ответ') + '$'))
  sync.event('!DLV ' + out.id)
  assert.equal(chats.messages(A)[0].state, 'delivered')
  assert.deepEqual(chats.pending, {})
  sync.sendText(A, 'я'.repeat(97), e => { result = e }) // 194 bytes
  assert.equal(result, 'size')
  sync.sendText(A, 'я'.repeat(PUT_MAX / 2), e => { result = e })
  await idle()
  assert.equal(result, null)
  // at the next connect, open ones are asked after with GET
  const open = chats.messages(A)[1].id
  node.queue[open] = 'DELIVERED'
  const later = new NodeSync(node.link, { chats: new ChatStore(io) })
  later.online()
  await idle()
  assert.ok(node.log.includes('GET ' + open))
  assert.equal(later.chats.messages(A)[1].state, 'delivered')
  // position: refused while GPS is off or searching, sent with a fix
  sync.sendPosition(A, 'Позиция', e => { result = e })
  await idle()
  assert.equal(result, 'GPS_OFF')
  sync.setGps(true, e => { result = e })
  await idle()
  assert.equal(result, null)
  assert.equal(sync.gps.state, 'search')
  sync.sendPosition(A, 'Позиция', e => { result = e })
  await idle()
  assert.equal(result, 'NOFIX')
  node.gps = 'GPS on fix=1 lat=39.477873 lon=-0.327779 alt=17.5m sats=4 view=12 snr=28 hdop=2.80 speed=0.0km/h course=0.0 age=0s nmea=107/0'
  sync.event('!GPS fix')
  await idle()
  assert.deepEqual([sync.gps.state, sync.gps.view, sync.gps.sats], ['fix', 12, 4])
  sync.sendPosition(A, 'Позиция', e => { result = e })
  await idle()
  assert.equal(result, null)
  const pos = chats.messages(A).at(-1)
  assert.deepEqual([pos.kind, pos.text, pos.id], ['position', 'Позиция', id(0xfe)])
  sync.event('!GPS off')
  assert.equal(sync.gps.state, 'off')
  // the announce feed: the whole list at connect, the newest after !HEARD
  node.heard = [{ hash: A, time: 200, name: 'Anonymous Peer' }, { hash: B, time: 150, name: 'Mac A7BB' }]
  sync.loadHeard()
  await idle()
  assert.deepEqual(sync.heard.map(h => h.name), ['Anonymous Peer', 'Mac A7BB'])
  node.heard = [{ hash: B, time: 300, name: 'Mac A7BB' }, { hash: A, time: 200, name: 'Anonymous Peer' }]
  sync.event('!HEARD ' + B)
  await idle()
  assert.deepEqual(sync.heard.map(h => [h.name, h.time]), [['Mac A7BB', 300], ['Anonymous Peer', 200]])
  assert.deepEqual([sync.heard[0].rssi, sync.heard[0].snr, sync.heard[0].hops], [-37, 12.5, 1])
  // no link: nothing queued
  node.online = false
  sync.sendText(A, 'x', e => { result = e })
  assert.equal(result, 'link')
})

test('reply parsers and store limits', () => {
  assert.deepEqual(parseGps('GPS off'), { state: 'off' })
  assert.equal(parseGps('GPS on nodata').state, 'search')
  assert.deepEqual(parseGps('GPS on fix=0 sats=0 view=6 snr=41 hdop=25.50 nmea=697/0'),
    { state: 'search', view: 6, snr: 41, sats: 0 })
  assert.equal(parseGps('ERR INVALID'), null)
  assert.deepEqual(parseHeard('HEARD 1 2 a8000000000000000000000000000000 110 0 -128 -128 '),
    { index: 1, count: 2, hash: 'a8000000000000000000000000000000', time: 110, hops: 0, rssi: null, snr: null, name: '' })
  const io = memoryIo()
  const chats = new ChatStore(io)
  for (let i = 0; i < CHAT_MAX + 5; i++) chats.addIncoming(A, { id: id(i + 1), time: i, text: 't' + i })
  assert.equal(chats.messages(A).length, CHAT_MAX)
  assert.equal(chats.messages(A)[0].text, 't5')
  assert.equal(chats.addIncoming('bad', { id: id(1), time: 0, text: 'x' }), false)
  io.files.set(INDEX_FILE, '{broken')
  assert.deepEqual(new ChatStore(io).chats(), [])
  chats.remove(A)
  assert.equal(chats.unread(A), 0)
})
