// 0.10.0: voice step 0: base64, CRC32 and sending a file to the node in pieces.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VOICE_PIECE, base64, crc32, probeFast, probeWrites, recordingLength, sendFile, sendFileStream } from '../lib/voice.mjs'

test('voice: base64 as the node decodes it, CRC32 as zlib', () => {
  for (let n = 0; n < 40; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255)
    assert.equal(base64(bytes), Buffer.from(bytes).toString('base64').replace(/=+$/, ''))
  }
  assert.equal(base64(Uint8Array.of(0xfb, 0xff, 0xbf)), '+/+/')
  assert.equal(crc32(new TextEncoder().encode('123456789')), 'cbf43926')
  assert.equal(crc32(new Uint8Array(0)), '00000000')
  assert.equal(crc32(Uint8Array.of(0)), 'd202ef8d')
  // a piece of VOICE_PIECE bytes stays under the node's line limit (480 with the end)
  assert.ok(('VOICE 2097152 ' + base64(new Uint8Array(VOICE_PIECE))).length < 479)
})

test('voice: sendFile in pieces, one at a time, with progress, errors stop it', () => {
  const sent = []
  const link = {
    online: true,
    waiting: [],
    request(text, cb) { if (!this.online) return false; sent.push(text); this.waiting.push(cb); return true },
    reply(line) { this.waiting.shift()(line) }
  }
  const bytes = Uint8Array.from({ length: 700 }, (_, i) => i & 255)
  const progress = []
  let result = null, error = 'none'
  sendFile(link, bytes, (a, b) => progress.push([a, b]), (e, r) => { error = e; result = r })
  assert.deepEqual(sent, ['VOICE BEGIN 700'])
  link.reply('ACK VOICE BEGIN')
  assert.equal(sent[1], 'VOICE 0 ' + base64(bytes.subarray(0, 330)))
  assert.equal(sent.length, 2) // one piece at a time
  link.reply('ACK VOICE 330')
  assert.equal(sent[2], 'VOICE 330 ' + base64(bytes.subarray(330, 660)))
  link.reply('ACK VOICE 660')
  assert.equal(sent[3], 'VOICE 660 ' + base64(bytes.subarray(660)))
  link.reply('ACK VOICE 700')
  assert.equal(sent[4], 'VOICE END ' + crc32(bytes))
  assert.deepEqual(progress, [[330, 700], [660, 700], [700, 700]])
  link.reply('ACK VOICE END 700 ' + crc32(bytes))
  assert.equal(error, null)
  assert.deepEqual([result.size, result.crc], [700, crc32(bytes)])

  // the node refuses a piece: the transfer stops with its reply
  sent.length = 0
  sendFile(link, bytes, () => {}, e => { error = e })
  link.reply('ACK VOICE BEGIN')
  link.reply('ERR VOICE ORDER 0')
  assert.equal(error, 'ERR VOICE ORDER 0')
  assert.equal(sent.length, 2)
  // the link goes: null reply
  sendFile(link, bytes, () => {}, e => { error = e })
  link.reply(null)
  assert.equal(error, 'link')
  // offline at once, an empty file
  link.online = false
  sendFile(link, bytes, () => {}, e => { error = e })
  assert.equal(error, 'link')
  sendFile(link, new Uint8Array(0), () => {}, e => { error = e })
  assert.equal(error, 'empty')
})

test('voice: the length of a watch recording from its packets (opus_demo framing)', () => {
  // 364 packets of SILK WB 20 ms (TOC 0x48), as the first recording on the watch (21 Dec 2026)
  const parts = []
  for (let i = 0; i < 364; i++) {
    const n = 15 + (i % 50)
    parts.push(0, 0, 0, n, 1, 2, 3, 4, 0x48, ...new Array(n - 1).fill(i & 255))
  }
  const r = recordingLength(Uint8Array.from(parts))
  assert.deepEqual([r.packets, r.seconds.toFixed(2)], [364, '7.28'])
  // two 20 ms frames in one packet (code 1), 40 ms SILK (config 10)
  assert.equal(recordingLength(Uint8Array.of(0, 0, 0, 2, 0, 0, 0, 0, 0x49, 7)).seconds, 0.04)
  assert.equal(recordingLength(Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 0, 0x50)).seconds, 0.04)
  // not the watch's framing: null
  assert.equal(recordingLength(Uint8Array.of(0x4f, 0x67, 0x67, 0x53, 0, 2)), null)
  assert.equal(recordingLength(new Uint8Array(0)), null)
  assert.equal(recordingLength(Uint8Array.of(0, 0, 0, 9, 0, 0, 0, 0, 0x48)), null) // cut short
})

test('voice 0.11.2: sendFileStream, no ACKs on the way, the node\'s answer at the end', () => {
  const lines = [], raw = []
  const link = {
    state: 'online', chunk: 100, fast: 'c4', raw: false, waiting: [], held: [], dropped: 0, flyingDropped: 0,
    request(text, cb, whole, owner) {
      if (this.state !== 'online') return false
      if (this.raw && !owner) { this.held.push(text); return true }
      lines.push(text); this.waiting.push(cb); return true
    },
    beginRaw() { this.raw = true },
    endRaw(drop) { if (drop) this.dropped++; this.raw = false; const h = this.held; this.held = []; h.forEach(t => this.request(t, () => {})) },
    expect(cb) { this.waiting.push(cb); return true },
    sendBytes(bytes, onSent, onWrite) { raw.push({ bytes: Array.from(bytes), onWrite }); return true },
    dropFlying() { this.flyingDropped++ },
    reply(line) { this.waiting.shift()(line) }
  }
  const bytes = Uint8Array.from({ length: 9000 }, (_, i) => (i * 13) & 255)
  const crc = crc32(bytes)
  const progress = []
  let error = 'none', result = null
  sendFileStream(link, bytes, (a, b) => progress.push([a, b]), (e, r) => { error = e; result = r })
  assert.deepEqual(lines, ['VOICE BIN 9000 ' + crc])
  link.request('LIST', () => {}) // someone else's command waits
  link.reply('ACK VOICE BIN 0')
  // all the bytes at once; the link reports each confirmed write
  assert.equal(raw.length, 1)
  assert.deepEqual(raw[0].bytes, Array.from(bytes))
  raw[0].onWrite(4400)
  raw[0].onWrite(9000)
  assert.deepEqual(progress, [[4400, 9000], [9000, 9000]])
  assert.deepEqual(lines, ['VOICE BIN 9000 ' + crc]) // no END line: the node answers by itself
  link.reply('ACK VOICE END 9000 ' + crc)
  assert.equal(error, null)
  assert.deepEqual([result.size, result.crc, result.chunk, result.fast], [9000, crc, 100, 'c4'])
  assert.deepEqual(lines, ['VOICE BIN 9000 ' + crc, 'LIST']) // the held one after the answer
  assert.equal(link.dropped, 0)
  // the node's answer is an error (CRC, LOST, TIMEOUT): the transfer stops, what is not sent is dropped
  for (const answer of ['ERR VOICE CRC 12345678', 'ERR VOICE LOST 4880', 'ERR VOICE TIMEOUT 244']) {
    sendFileStream(link, bytes, () => {}, e => { error = e })
    link.reply('ACK VOICE BIN 0')
    link.reply(answer)
    assert.equal(error, answer)
    assert.equal(link.raw, false)
  }
  assert.equal(link.dropped, 3)
  // 0.11.4: after TIMEOUT or LOST (seconds of quiet on the node) writes still in flight are lost
  assert.equal(link.flyingDropped, 2)
  // TEST: the lab's queue test
  lines.length = 0
  sendFileStream(link, bytes, () => {}, e => { error = e }, true)
  assert.deepEqual(lines, ['VOICE BIN 9000 ' + crc + ' TEST'])
  link.reply('ACK VOICE BIN 0')
  link.reply('ACK VOICE END 9000 ' + crc)
  assert.equal(error, null)
  // an older node: 'old', so the caller sends text; 0.11.0 firmware with windows is not used
  sendFileStream(link, bytes, () => {}, e => { error = e })
  link.reply('ERR INVALID')
  assert.equal(error, 'old')
  sendFileStream(link, bytes, () => {}, e => { error = e })
  link.reply('ACK VOICE BIN 4096')
  assert.equal(error, 'ACK VOICE BIN 4096')
  assert.equal(link.raw, false)
  // the link goes while the bytes are on their way
  sendFileStream(link, bytes, () => {}, e => { error = e })
  link.reply('ACK VOICE BIN 0')
  link.reply(null)
  assert.equal(error, 'link')
  link.state = 'idle'
  sendFileStream(link, bytes, () => {}, e => { error = e })
  assert.equal(error, 'link')
})

test('voice 0.11.4: probeFast: Write Requests, one Write Command, then the ways of commands', () => {
  let now = 0
  const runs = []
  const timers = []
  const link = {
    state: 'online', chunk: 244, fast: 'b8', raw: false, waiting: [], lines: [], strays: 0, commandReplies: ['undefined'],
    can: true, forgotten: 0,
    canCommand() { return this.can },
    request(text, cb, whole, owner, command) { this.lines.push([text, !!command]); this.waiting.push(cb); return true },
    beginRaw() { this.raw = true },
    endRaw() { this.raw = false },
    expect(cb) { this.waiting.push(cb); return true },
    forgetReply(cb) { const i = this.waiting.indexOf(cb); if (i >= 0) { this.waiting.splice(i, 1); this.forgotten++ } },
    sendBytes(bytes) { runs.push({ fast: this.fast, size: bytes.length, crc: crc32(bytes) }); return true },
    reply(line) { this.waiting.shift()(line) }
  }
  const t = { set(f, ms) { timers.push({ f, ms }); return timers.length }, clear(id) { if (timers[id - 1]) timers[id - 1].f = null } }
  const fire = () => { const x = timers.shift(); if (x && x.f) x.f() }
  const answer = (ms, line) => {
    link.reply('ACK VOICE BIN 0')
    now += ms
    const run = runs.at(-1)
    link.reply(line || 'ACK VOICE END ' + run.size + ' ' + run.crc)
  }
  let result = null, error = 'none'
  probeFast(link, (r, e) => { result = r; error = e }, () => now, 20, t)
  assert.equal(link.fast, '') // the first stream with Write Requests
  assert.match(link.lines[0][0], /^VOICE BIN 4880 [0-9a-f]{8} TEST$/)
  answer(3700)
  // one line as a Write Command, nothing else meanwhile
  assert.deepEqual(link.lines[1], ['BLETEST ' + 'x'.repeat(235), true])
  assert.equal(link.raw, true)
  link.strays++ // the watch confirmed it
  link.reply('ACK BLETEST 243')
  assert.equal(link.raw, false)
  fire() // 3 s timeout, cleared
  fire() // 1.5 s for a confirmation
  answer(1200)
  answer(700)
  answer(400)
  answer(390) // c8: not worth it, within 10 % of c4
  assert.deepEqual(runs.map(r => r.fast), ['', 'c1', 'c2', 'c4', 'c8'])
  assert.equal(error, undefined)
  assert.deepEqual(result.single, { delivered: true, completes: true, reply: 'undefined' })
  assert.deepEqual(result.runs.map(r => [r.mode, r.ok, r.ms]), [['', true, 3700], ['c1', true, 1200], ['c2', true, 700], ['c4', true, 400], ['c8', true, 390]])
  assert.equal(result.best, 'c4')
  assert.equal(link.fast, 'c4')
  // not confirmed: bursts; one that fails ends the list, the best before it stays
  runs.length = 0
  link.lines.length = 0
  probeFast(link, r => { result = r }, () => now, 20, t)
  answer(3700)
  link.reply('ACK BLETEST 243')
  fire()
  fire()
  answer(1500)
  answer(900)
  answer(3000, 'ERR VOICE TIMEOUT 4392')
  assert.deepEqual(runs.map(r => r.fast), ['', 'b2', 'b4', 'b8'])
  assert.equal(result.single.completes, false)
  assert.deepEqual(result.runs.at(-1), { mode: 'b8', ok: false, ms: 3000, error: 'ERR VOICE TIMEOUT 4392' })
  assert.equal(result.best, 'b4')
  // the Write Command did not arrive: its reply is given up after 3 s, only Write Requests
  runs.length = 0
  link.lines.length = 0
  probeFast(link, r => { result = r }, () => now, 20, t)
  answer(3700)
  fire() // 3 s without the node's answer
  assert.equal(link.forgotten, 1)
  assert.equal(link.waiting.length, 0)
  fire()
  assert.deepEqual(result.single, { delivered: false, completes: false, reply: 'undefined' })
  assert.equal(result.best, '')
  assert.equal(link.fast, '')
  // no such call on this watch: only the first stream
  link.can = false
  runs.length = 0
  probeFast(link, r => { result = r }, () => now, 20, t)
  answer(3700)
  assert.deepEqual([result.exists, result.single, result.runs.length, result.best], [false, null, 1, ''])
  // faster ways that are not 10 % faster than Write Requests are not taken
  link.can = true
  probeFast(link, r => { result = r }, () => now, 20, t)
  answer(1000)
  link.reply('ACK BLETEST 243')
  fire()
  fire()
  answer(950)
  answer(960)
  answer(970)
  answer(980)
  assert.equal(result.best, '')
  // an older node, no link
  probeFast(link, (r, e) => { result = r; error = e }, () => now, 20, t)
  link.reply('ERR INVALID')
  assert.deepEqual([result, error], [null, 'old'])
  link.state = 'idle'
  probeFast(link, (r, e) => { result = r; error = e }, () => now, 20, t)
  assert.deepEqual([result, error], [null, 'link'])
})

test('voice 0.11.0: probeWrites tries the sizes the MTU allows, one write each', () => {
  const sent = []
  const link = {
    waiting: [],
    request(text, cb, whole) { sent.push([text.length + 1, !!whole]); this.waiting.push(cb); return true },
    reply(line) { this.waiting.shift()(line) }
  }
  let result = null, error = null
  probeWrites(link, (r, e) => { result = r; error = e }, () => 0)
  link.reply('BLE connected=1 mtu=104 interval_ms=15.00 data_length=27 phy=1')
  link.reply('ACK BLETEST 19')
  link.reply('ACK BLETEST 59')
  link.reply('ACK BLETEST 99')
  assert.deepEqual(sent, [[4, false], [20, true], [60, true], [100, true]]) // 180 and 244 do not fit MTU 104
  assert.deepEqual([result.mtu, result.interval, result.best], [104, 15, 100])
  // a size that comes broken: the largest good one before it
  sent.length = 0
  probeWrites(link, r => { result = r }, () => 0)
  link.reply('BLE connected=1 mtu=247 interval_ms=30.00 data_length=251 phy=2')
  link.reply('ACK BLETEST 19')
  link.reply('ACK BLETEST 40')
  assert.equal(result.best, 20)
  assert.deepEqual(result.results.map(r => r.ok), [true, false])
  // an older node
  probeWrites(link, (r, e) => { result = r; error = e })
  link.reply('ERR INVALID')
  assert.equal(result, null)
  assert.equal(error, 'old')
})
