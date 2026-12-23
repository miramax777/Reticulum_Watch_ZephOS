import { sendFileStream } from './voice.mjs'

// Voice messages in chats (0.12.0, 22 Dec 2026). The user's choices: hold "Reply" to record,
// a review screen before sending, and a message not delivered in 10 minutes shows as failed
// with "Retry". The recording stays on the watch (voice-<id>.opus) to be listened to again.
//
// A voice message goes to the node as one stream for its contact (voice.mjs sendFileStream,
// VOICE BIN ... TO <hash> <id>); the node transcodes it to Codec2 and sends it by itself, so
// the watch may sleep after the upload. States in the chat store (chats.mjs):
//   queued    the recording waits on the watch (the link is down, or the node is busy with
//             the one before: ERR VOICE BUSY, tried again after BUSY_RETRY_MS);
//   sent      the node has it (transcoding, waiting for its turn, on its way);
//   delivered !DLV <id> (sync.mjs) or VOICESTATE <id> DELIVERED;
//   failed    the upload failed, the node gave up (!NDLV <id>, VOICESTATE FAILED), or the
//             node no longer knows it (VOICESTATE UNKNOWN: restarted). retry() sends it again.
// Pure logic around the link: files = { read(name) -> Uint8Array | null, remove(name) },
// timers = { set(fn, ms) -> id, clear(id) }. Tests: test/voicemsg.test.mjs.
export const VOICE_KEEP = 20        // recordings kept on the watch; older ones are removed
export const BUSY_RETRY_MS = 15000  // ERR VOICE BUSY: the node still has the one before

export function voiceFile(id) {
  return 'voice-' + id + '.opus'
}

export class VoiceOutbox {
  constructor(link, options) {
    this.link = link
    this.chats = options.chats
    this.files = options.files
    this.onChange = options.onChange || (() => {})
    this.onNote = options.onNote || (() => {})
    this.now = options.now || (() => Date.now())
    this.timers = options.timers || { set: (f, ms) => setTimeout(f, ms), clear: id => clearTimeout(id) }
    this.current = null // the upload going on: { id, hash, sent, total }
    this.timer = null
  }

  // A recording for hash, already in its file voiceFile(id); label: its text for the lists.
  add(hash, { id, seconds, size, label }) {
    const ok = this.chats.addOutgoing(hash, { id, time: Math.floor(this.now() / 1000), text: label, kind: 'voice',
      state: 'queued', seconds, size })
    if (!ok) return false
    this.prune()
    this.onChange()
    this.pump()
    return true
  }

  // The oldest voice message waiting on the watch.
  next() {
    let best = null
    for (const id of Object.keys(this.chats.pending)) {
      const p = this.chats.pendingMessage(id)
      if (!p || p.message.kind !== 'voice' || p.message.state !== 'queued') continue
      if (!best || p.message.time < best.message.time) best = p
    }
    return best
  }

  pump() {
    if (this.current || this.timer || this.link.state !== 'online') return
    const next = this.next()
    if (!next) return
    const { hash, message } = next
    const bytes = this.files.read(voiceFile(message.id))
    if (!bytes || !bytes.length) {
      this.fail(hash, message, 'file')
      return this.pump()
    }
    this.current = { id: message.id, hash, sent: 0, total: bytes.length }
    this.onChange()
    sendFileStream(this.link, bytes, sent => {
      if (this.current && this.current.id === message.id) this.current.sent = sent
      this.onChange()
    }, error => {
      this.current = null
      if (!error) {
        this.chats.setState(message.id, 'sent')
        this.onNote('evVoiceUploaded', [message.id.slice(0, 8)])
      } else if (error === 'ERR VOICE BUSY') {
        this.timer = this.timers.set(() => { this.timer = null; this.pump() }, BUSY_RETRY_MS)
      } else if (error !== 'link') {
        // 'link': it stays queued and goes when the watch is back on the link
        this.fail(hash, message, error === 'old' ? 'old' : error)
      }
      this.onChange()
      if (!error) this.pump()
    }, false, { hash, id: message.id })
  }

  fail(hash, message, why) {
    this.chats.setState(message.id, 'failed')
    message.error = String(why).slice(0, 60)
    this.chats.touch(hash)
    this.onNote('evVoiceFailed', [message.id.slice(0, 8), message.error])
  }

  // The link is up: what waits goes; what the node has is asked after (VOICESTATE).
  online() {
    for (const id of Object.keys(this.chats.pending)) {
      const p = this.chats.pendingMessage(id)
      if (!p || p.message.kind !== 'voice' || p.message.state !== 'sent') continue
      this.link.request('VOICESTATE ' + id, line => {
        const m = /^VOICESTATE ([0-9a-f]{32}) (WAITING|SENDING|DELIVERED|FAILED|UNKNOWN)$/.exec(line || '')
        if (!m || m[1] !== id) return
        if (m[2] === 'DELIVERED') this.chats.setState(id, 'delivered')
        else if (m[2] === 'FAILED' || m[2] === 'UNKNOWN') {
          const again = this.chats.pendingMessage(id)
          if (again) this.fail(again.hash, again.message, m[2] === 'UNKNOWN' ? 'unknown' : 'undelivered')
        }
        this.onChange()
      })
    }
    this.pump()
  }

  // !NDLV <id>: the node gave the voice message up (!DLV goes to sync.mjs, as for texts).
  event(line) {
    const m = /^!NDLV ([0-9a-f]{32})$/.exec(line || '')
    if (!m) return false
    const p = this.chats.pendingMessage(m[1])
    if (p && p.message.kind === 'voice') {
      this.fail(p.hash, p.message, 'undelivered')
      this.onChange()
    }
    return true
  }

  // "Retry" on a failed voice message: it goes again (a new upload; the node sends it anew).
  retry(hash, id) {
    const m = this.chats.messages(hash).find(x => x.id === id)
    if (!m || m.kind !== 'voice' || m.state !== 'failed' || m.gone) return false
    this.chats.requeue(hash, id)
    if (this.timer) {
      this.timers.clear(this.timer)
      this.timer = null
    }
    this.onChange()
    this.pump()
    return true
  }

  // The upload of this message: { sent, total } or null.
  progress(id) {
    return this.current && this.current.id === id ? { sent: this.current.sent, total: this.current.total } : null
  }

  // Only the newest VOICE_KEEP recordings stay on the watch (none that still has to go).
  prune() {
    const all = []
    for (const hash of this.chats.chats()) {
      for (const m of this.chats.messages(hash)) {
        if (m.kind === 'voice' && !m.gone) all.push({ hash, m })
      }
    }
    all.sort((a, b) => b.m.time - a.m.time)
    for (const { hash, m } of all.slice(VOICE_KEEP)) {
      if (m.state === 'queued' || m.state === 'sent') continue
      try { this.files.remove(voiceFile(m.id)) } catch (_) {}
      m.gone = true
      this.chats.touch(hash)
    }
  }

  // A chat is cleared: its recordings go too.
  removeChat(hash) {
    for (const m of this.chats.messages(hash)) {
      if (m.kind === 'voice' && !m.gone) {
        try { this.files.remove(voiceFile(m.id)) } catch (_) {}
      }
    }
  }
}
