// Chat history on the watch (0.7.0, 15 Dec 2026). The node is only a receive buffer: the
// watch takes every message from its inbox (sync.mjs) and keeps it here, then the node
// marks it removed (DONE). Files of the app (data://): an index with the unread counts and
// the last message of every chat, and one file per chat, so opening a chat reads one small
// file. Lost when the app is removed (zeus preview reinstalls it): a copy on the node's
// coming external flash is planned. Pure logic: io = { read(path) -> string|undefined,
// write(path, string) }. Tests: test/chats.test.mjs.
export const INDEX_FILE = 'reticulim-chats.json'
export const CHAT_MAX = 200     // messages kept per chat, the oldest drop out
export const TEXT_MAX = 4096    // characters kept of one message
export const STATES = ['queued', 'sent', 'delivered', 'failed']

const HASH = /^[0-9a-f]{32}$/
const chatFile = hash => 'chat-' + hash + '.json'

export function randomId(random = Math.random) {
  let id = ''
  for (let i = 0; i < 32; i++) id += Math.floor(random() * 16).toString(16)
  return id
}

export class ChatStore {
  constructor(io) {
    this.io = io
    this.index = {}    // hash -> { unread, last: { time, text, dir }, time }
    this.pending = {}  // id of an outgoing message -> hash, until it is delivered or failed
    this.cache = {}    // hash -> message array, loaded on first use
    this.load()
  }

  load() {
    let raw = null
    try { raw = JSON.parse(this.io.read(INDEX_FILE) || 'null') } catch (_) {}
    if (!raw || typeof raw !== 'object') return
    for (const [hash, c] of Object.entries(raw.chats || {})) {
      if (!HASH.test(hash) || !c || typeof c !== 'object') continue
      this.index[hash] = { unread: Number(c.unread) > 0 ? Math.floor(Number(c.unread)) : 0,
        time: Number(c.time) || 0, last: c.last && typeof c.last.text === 'string' ? c.last : null }
    }
    for (const [id, hash] of Object.entries(raw.pending || {})) {
      if (HASH.test(id) && HASH.test(hash)) this.pending[id] = hash
    }
  }

  saveIndex() {
    try { this.io.write(INDEX_FILE, JSON.stringify({ version: 1, chats: this.index, pending: this.pending })) } catch (_) {}
  }

  messages(hash) {
    if (!this.cache[hash]) {
      let list = []
      try { list = JSON.parse(this.io.read(chatFile(hash)) || '[]') } catch (_) {}
      this.cache[hash] = Array.isArray(list) ? list.filter(m => m && typeof m.text === 'string' && HASH.test(m.id)) : []
    }
    return this.cache[hash]
  }

  saveChat(hash) {
    try { this.io.write(chatFile(hash), JSON.stringify(this.messages(hash))) } catch (_) {}
  }

  chats() {
    return Object.keys(this.index).sort((a, b) => this.index[b].time - this.index[a].time)
  }

  // The last message of a chat ({ time, text, dir }) or null; for the main screen's list.
  last(hash) {
    return this.index[hash] ? this.index[hash].last : null
  }

  unread(hash) {
    return this.index[hash] ? this.index[hash].unread : 0
  }

  // Unread messages in the chats of these hashes (or all).
  unreadTotal(hashes) {
    const list = hashes ? hashes.filter(h => this.index[h]) : Object.keys(this.index)
    return list.reduce((n, h) => n + this.index[h].unread, 0)
  }

  add(hash, message) {
    const list = this.messages(hash)
    if (list.some(m => m.id === message.id)) return false
    list.push(message)
    list.sort((a, b) => a.time - b.time)
    if (list.length > CHAT_MAX) list.splice(0, list.length - CHAT_MAX)
    const entry = this.index[hash] || (this.index[hash] = { unread: 0, time: 0, last: null })
    if (message.time >= entry.time) {
      entry.time = message.time
      entry.last = { time: message.time, text: message.text.slice(0, 40), dir: message.dir }
    }
    this.saveChat(hash)
    return true
  }

  // A message taken from the node's inbox; false if it was already here (a repeated sync).
  addIncoming(hash, { id, time, text }) {
    if (!HASH.test(hash) || !HASH.test(id)) return false
    const added = this.add(hash, { id, dir: 'in', time: Number(time) || 0, text: String(text).slice(0, TEXT_MAX) })
    if (added) {
      this.index[hash].unread = Math.min(this.index[hash].unread + 1, this.messages(hash).length)
      this.saveIndex()
    }
    return added
  }

  // kind: 'text' or 'position'; state queued until the node reports it delivered.
  // 0.12.0: 'voice' with seconds and size (its recording is the watch's file voice-<id>.opus,
  // voicemsg.mjs); text is its label for the lists ("Voice 9.8 s").
  addOutgoing(hash, { id, time, text, kind = 'text', state = 'queued', seconds, size }) {
    if (!HASH.test(hash) || !HASH.test(id)) return false
    const message = { id, dir: 'out', time: Number(time) || 0, text: String(text), kind, state }
    if (kind === 'voice') {
      message.seconds = Number(seconds) || 0
      message.size = Number(size) || 0
    }
    const added = this.add(hash, message)
    if (added) {
      if (state === 'queued' || state === 'sent') this.pending[id] = hash
      this.saveIndex()
    }
    return added
  }

  setState(id, state) {
    if (!STATES.includes(state)) return false
    const hash = this.pending[id]
    if (!hash) return false
    const m = this.messages(hash).find(x => x.id === id)
    if (!m) return false
    m.state = state
    if (state === 'delivered' || state === 'failed') delete this.pending[id]
    this.saveChat(hash)
    this.saveIndex()
    return true
  }

  // 0.12.0: an outgoing message still open (queued or sent) by its id, or null
  pendingMessage(id) {
    const hash = this.pending[id]
    if (!hash) return null
    const m = this.messages(hash).find(x => x.id === id)
    return m ? { hash, message: m } : null
  }

  // 0.12.0: a failed message goes again (a voice message the user retries): queued
  requeue(hash, id) {
    const m = HASH.test(hash) ? this.messages(hash).find(x => x.id === id && x.dir === 'out') : null
    if (!m) return false
    m.state = 'queued'
    delete m.error
    this.pending[id] = hash
    this.saveChat(hash)
    this.saveIndex()
    return true
  }

  // 0.12.0: changes of a message kept (a voice message's error, its recording gone)
  touch(hash) {
    this.saveChat(hash)
  }

  markRead(hash) {
    if (!this.index[hash] || !this.index[hash].unread) return false
    this.index[hash].unread = 0
    this.saveIndex()
    return true
  }

  remove(hash) {
    delete this.index[hash]
    delete this.cache[hash]
    for (const [id, h] of Object.entries(this.pending)) if (h === hash) delete this.pending[id]
    try { this.io.write(chatFile(hash), '[]') } catch (_) {}
    this.saveIndex()
  }
}
