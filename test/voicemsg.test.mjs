// 0.12.0: voice messages in chats: the queue on the watch, the upload for a contact, the
// node's answers, VOICESTATE at connect, !NDLV, retry and the recordings kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatStore } from '../lib/chats.mjs'
import { crc32 } from '../lib/voice.mjs'
import { BUSY_RETRY_MS, VOICE_KEEP, VoiceOutbox, voiceFile } from '../lib/voicemsg.mjs'

const A = 'a'.repeat(32), B = 'b'.repeat(32)
const id = n => n.toString(16).padStart(32, '0')

function fixture() {
  const store = new Map()
  const chats = new ChatStore({ read: p => store.get(p), write: (p, v) => store.set(p, v) })
  const files = new Map()
  const lines = [], raw = []
  const link = {
    state: 'online', chunk: 244, fast: 'c1', raw: false, waiting: [], held: [],
    request(text, cb, whole, owner) {
      if (this.state !== 'online') return false
      if (this.raw && !owner) { this.held.push([text, cb]); return true }
      lines.push(text); this.waiting.push(cb); return true
    },
    beginRaw() { this.raw = true },
    endRaw() { this.raw = false; const h = this.held; this.held = []; h.forEach(([t, cb]) => this.request(t, cb)) },
    expect(cb) { this.waiting.push(cb); return true },
    sendBytes(bytes, onSent, onWrite) { raw.push({ bytes: Array.from(bytes), onWrite }); return true },
    dropFlying() {},
    reply(line) { this.waiting.shift()(line) }
  }
  const timers = []
  const t = { set(f, ms) { timers.push({ f, ms }); return timers.length }, clear(i) { if (timers[i - 1]) timers[i - 1].f = null } }
  const notes = []
  let now = 1797947825000
  const outbox = new VoiceOutbox(link, {
    chats, files: { read: name => files.get(name) || null, remove: name => files.delete(name) },
    now: () => now, timers: t, onNote: (k, a) => notes.push([k, ...a])
  })
  const record = (n, size = 600) => {
    const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 31 + n) & 255)
    files.set(voiceFile(id(n)), bytes)
    return bytes
  }
  return { chats, files, link, lines, raw, timers, notes, outbox, record, tick: ms => { now += ms } }
}

test('voice messages: one upload at a time for its contact, then the node sends it', () => {
  const { chats, link, lines, raw, outbox, record, notes, tick } = fixture()
  const one = record(1), two = record(2, 300)
  assert.equal(outbox.add(A, { id: id(1), seconds: 9.8, size: one.length, label: 'Голосовое 9,8 с' }), true)
  tick(1000)
  outbox.add(B, { id: id(2), seconds: 4, size: two.length, label: 'Голосовое 4,0 с' })
  // the first goes at once, the second waits for it
  assert.deepEqual(lines, ['VOICE BIN 600 ' + crc32(one) + ' TO ' + A + ' ' + id(1)])
  assert.deepEqual(outbox.progress(id(1)), { sent: 0, total: 600 })
  link.reply('ACK VOICE BIN 0')
  assert.deepEqual(raw[0].bytes, Array.from(one))
  raw[0].onWrite(244)
  assert.deepEqual(outbox.progress(id(1)), { sent: 244, total: 600 })
  link.reply('ACK VOICE END 600 ' + crc32(one))
  const m1 = chats.messages(A)[0]
  assert.deepEqual([m1.kind, m1.state, m1.seconds, m1.text], ['voice', 'sent', 9.8, 'Голосовое 9,8 с'])
  assert.equal(outbox.progress(id(1)), null)
  assert.ok(notes.some(n => n[0] === 'evVoiceUploaded'))
  // then the second; the node is still busy with the first: tried again later
  assert.equal(lines.at(-1), 'VOICE BIN 300 ' + crc32(two) + ' TO ' + B + ' ' + id(2))
  link.reply('ERR VOICE BUSY')
  assert.equal(chats.messages(B)[0].state, 'queued')
  assert.equal(lines.length, 2)
  // !DLV for the first (sync.mjs sets it)
  chats.setState(id(1), 'delivered')
  assert.equal(chats.messages(A)[0].state, 'delivered')
})

test('voice messages: busy retry, errors, !NDLV, VOICESTATE at connect, retry', () => {
  const f = fixture()
  const { chats, link, lines, outbox, record, timers, notes } = f
  const one = record(1)
  outbox.add(A, { id: id(1), seconds: 5, size: one.length, label: 'V 5' })
  link.reply('ERR VOICE BUSY')
  assert.equal(timers.at(-1).ms, BUSY_RETRY_MS)
  timers.at(-1).f()
  assert.equal(lines.length, 2) // again after the pause
  link.reply('ACK VOICE BIN 0')
  link.reply('ERR VOICE CRC 12345678')
  const m = chats.messages(A)[0]
  assert.deepEqual([m.state, m.error], ['failed', 'ERR VOICE CRC 12345678'])
  assert.ok(notes.some(n => n[0] === 'evVoiceFailed'))
  // Retry: queued, a new upload
  assert.equal(outbox.retry(A, id(1)), true)
  assert.equal(m.state, 'queued')
  assert.equal(m.error, undefined)
  assert.match(lines.at(-1), /^VOICE BIN 600 [0-9a-f]{8} TO a{32} 0{31}1$/)
  link.reply('ACK VOICE BIN 0')
  link.reply('ACK VOICE END 600 ' + crc32(one))
  assert.equal(m.state, 'sent')
  // the node gives it up: !NDLV
  assert.equal(outbox.event('!NDLV ' + id(1)), true)
  assert.deepEqual([m.state, m.error], ['failed', 'undelivered'])
  assert.equal(outbox.event('!DLV ' + id(1)), false) // not ours: sync.mjs
  assert.equal(outbox.retry(A, id(1)), true)
  link.reply('ACK VOICE BIN 0')
  link.reply('ACK VOICE END 600 ' + crc32(one))
  // the link drops and comes back: VOICESTATE for what the node has
  const two = record(2)
  link.state = 'idle'
  outbox.add(B, { id: id(2), seconds: 5, size: two.length, label: 'V 5' }) // waits: no link
  assert.equal(chats.messages(B)[0].state, 'queued')
  link.state = 'online'
  lines.length = 0
  outbox.online()
  assert.deepEqual(lines, ['VOICESTATE ' + id(1), 'VOICE BIN 600 ' + crc32(two) + ' TO ' + B + ' ' + id(2)])
  link.reply('VOICESTATE ' + id(1) + ' DELIVERED')
  assert.equal(m.state, 'delivered')
  // an upload broken by the link: it stays queued and goes at the next connect
  link.reply(null)
  assert.equal(chats.messages(B)[0].state, 'queued')
  lines.length = 0
  outbox.online()
  assert.deepEqual(lines, ['VOICE BIN 600 ' + crc32(two) + ' TO ' + B + ' ' + id(2)])
  link.reply('ACK VOICE BIN 0')
  link.reply('ACK VOICE END 600 ' + crc32(two))
  // the node restarted meanwhile: UNKNOWN is failed (Retry sends it again)
  lines.length = 0
  outbox.online()
  link.reply('VOICESTATE ' + id(2) + ' UNKNOWN')
  assert.deepEqual([chats.messages(B)[0].state, chats.messages(B)[0].error], ['failed', 'unknown'])
  // WAITING / SENDING change nothing
  outbox.retry(B, id(2))
  link.reply('ACK VOICE BIN 0')
  link.reply('ACK VOICE END 600 ' + crc32(two))
  outbox.online()
  link.reply('VOICESTATE ' + id(2) + ' SENDING')
  assert.equal(chats.messages(B)[0].state, 'sent')
})

test('voice messages: an older node, a missing file, the recordings kept, a chat cleared', () => {
  const { chats, files, link, lines, outbox, record, tick } = fixture()
  const one = record(1)
  outbox.add(A, { id: id(1), seconds: 5, size: one.length, label: 'V' })
  link.reply('ERR INVALID')
  assert.deepEqual([chats.messages(A)[0].state, chats.messages(A)[0].error], ['failed', 'old'])
  // no file: failed at once, the next one goes
  outbox.add(A, { id: id(2), seconds: 5, size: 10, label: 'V' })
  assert.deepEqual([chats.messages(A)[1].state, chats.messages(A)[1].error], ['failed', 'file'])
  // VOICE_KEEP recordings stay; older delivered or failed ones are removed, never queued ones
  lines.length = 0
  for (let n = 10; n < 10 + VOICE_KEEP + 2; n++) {
    tick(1000)
    record(n, 50)
    outbox.add(B, { id: id(n), seconds: 1, size: 50, label: 'V' })
    if (link.waiting.length) {
      link.reply('ACK VOICE BIN 0')
      link.reply('ACK VOICE END 50 ' + crc32(files.get(voiceFile(id(n)))))
      chats.setState(id(n), 'delivered')
    }
  }
  assert.equal(chats.messages(A)[0].gone, true) // the oldest, failed
  assert.equal(files.has(voiceFile(id(1))), false)
  assert.equal(files.has(voiceFile(id(10 + VOICE_KEEP + 1))), true)
  assert.equal(outbox.retry(A, id(1)), false) // nothing to send any more
  // clearing a chat removes its recordings
  const before = files.size
  outbox.removeChat(B)
  assert.ok(files.size < before)
  assert.equal(files.has(voiceFile(id(10 + VOICE_KEEP + 1))), false)
})
