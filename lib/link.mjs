import { NusProbe } from './probe.mjs'

// User-facing link to one Reticulim node, built on the NusProbe calls verified on the
// Bip 6 (24 Nov 2026). The proven fresh pairing is an explicit mstPair, the user compares
// the code and confirms on both devices, then the NUS profile is built and TX subscribed.
// The SMP result is not visible to apps; the subscription to TX, which needs level 4 on
// the node, is what confirms the pairing. A saved node reconnects without mstPair.
//
// States: idle, scanning, found, connecting, confirm, securing, online, failed.
//
// Protocol v0: the node runs its USB console commands (INFO, PUT, NEXT, GET, CANCEL,
// FORGET, TIME, RNS, RADIO, ANNOUNCE, INBOX, READ, LIST, DONE) received over NUS RX and
// answers one line per command over TX. After connecting the app sends DETECT, INFO,
// TIME <Unix seconds> and EVENTS ON (0.7.0; the inbox goes into the chats, sync.mjs);
// lines starting with '!' are the node's events, not replies. Lines end with
// '\n'. Writes are split into 20-byte pieces (default ATT MTU) and sent one at a time,
// each waiting for its Write Response. The 4-byte KISS DETECT probe stays a separate write.
// 0.11.0: the piece size is chunk (20 until the app sets more: the lab's Bluetooth test
// found larger writes to pass, and the node's BLE reply shows the MTU of this link);
// sendBytes() sends raw bytes the same way (VOICE BIN), expect() waits for a reply line
// without sending a command (the node's ACK after a window of raw bytes).
// 0.11.4: the bytes of a binary transfer may go as Write Commands (fast; the lab's
// Bluetooth test finds whether and how the watch takes them); command lines never do.
export const DETECT_REQUEST = [0xc0, 0x08, 0x73, 0xc0]
export const DETECT_RESPONSE = [0xc0, 0x08, 0x46, 0xc0]
export const WRITE_CHUNK = 20
const LINE_LIMIT = 600

function same(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

function printable(bytes) {
  if (bytes.length && bytes.every(b => b >= 0x20 && b < 0x7f)) return String.fromCharCode(...bytes)
  return Array.from(bytes, b => ('0' + b.toString(16)).slice(-2)).join(' ')
}

// UTF-8 bytes to a string (LXMF message text). Broken sequences become U+FFFD.
export function utf8(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i]
    let cp, n
    if (b < 0x80) { cp = b; n = 1 }
    else if (b >= 0xc2 && b < 0xe0) { cp = b & 0x1f; n = 2 }
    else if (b >= 0xe0 && b < 0xf0) { cp = b & 0x0f; n = 3 }
    else if (b >= 0xf0 && b < 0xf5) { cp = b & 0x07; n = 4 }
    else { out += '\ufffd'; i++; continue }
    let ok = i + n <= bytes.length
    for (let k = 1; ok && k < n; k++) {
      const c = bytes[i + k]
      if ((c & 0xc0) !== 0x80) ok = false
      else cp = (cp << 6) | (c & 0x3f)
    }
    if (!ok) { out += '\ufffd'; i++; continue }
    out += String.fromCodePoint(cp)
    i += n
  }
  return out
}

export function fromHex(text) {
  const bytes = []
  for (let i = 0; i + 1 < text.length; i += 2) bytes.push(parseInt(text.slice(i, i + 2), 16))
  return bytes
}

export function deviceLabel(dev) {
  return dev && (dev.name || dev.mac) || ''
}

const LINKED = ['connecting', 'confirm', 'securing', 'online']

// 0.11.4: 'c<n>' / 'b<k>' (NodeLink.fast) -> { counted, n }; '' or anything else: null
export function fastMode(code) {
  const m = /^([cb])([1-9]\d?)$/.exec(code || '')
  return m ? { counted: m[1] === 'c', n: Number(m[2]) } : null
}

export class NodeLink {
  constructor(ble, app, options = {}) {
    this.onChange = options.onChange || (() => {})
    this.onEvent = options.onEvent || (() => {})
    this.onPaired = options.onPaired || (() => {})
    this.onOnline = options.onOnline || (() => {})   // 0.7.0: after INFO, TIME and EVENTS ON
    this.onNodeEvent = options.onNodeEvent || (() => {}) // 0.7.0: '!' lines (node.cpp pushEvent)
    this.node = options.node || null
    this.state = 'idle'
    this.goal = null     // 'pair': the user picks a device; 'reconnect': the saved node
    this.target = null   // { mac, name } of the device being connected
    this.fresh = false   // explicit mstPair: the device is not the saved node
    this.checked = false // the node answered the DETECT link check
    this.seen = new Set()
    this.error = ''
    this.busy = false
    this.pending = false
    this.opening = false
    this.outbox = []     // RX writes waiting for their turn (arrays of bytes, or a function to call)
    this.flying = []     // 0.11.2: writes sent and not yet confirmed, oldest first: { fast, done }
    this.chunk = WRITE_CHUNK // bytes per RX write
    // 0.11.4: how the bytes of a binary transfer go (the lab's Bluetooth test finds it,
    // settings.bleFast): '' one Write Request at a time, each answered (always works);
    // 'c<n>': Write Commands the watch confirms, up to n at once; 'b<k>': k - 1 Write
    // Commands, then one Write Request whose answer ends the burst. Command lines always go
    // one request at a time. (0.11.2's depth for requests is gone: Zepp drops a request
    // given while another is pending.)
    this.fast = ''
    this.raw = false     // 0.11.0: a binary transfer owns RX (beginRaw); other commands wait in held
    this.rawSent = false // 0.11.2: its bytes have started: the node owes it a last answer
    this.held = []
    this.inbox = ''      // TX text received after the last complete line
    this.info = null     // { identity, delivery } from the node's INFO reply
    this.now = options.now || (() => Date.now()) // wall clock in ms, given to the node
    this.waiting = []    // reply callbacks (or null) of the commands sent, oldest first
    this.inboxCount = 0  // LXMF messages waiting on the node (INBOX reply)
    this.message = null  // the last one READ: { id, source, time, flags, text }
    this.probe = new NusProbe(ble, app, () => this.sync(), options.clock)
    this.probe.onData = payload => this.received(payload)
    // 0.8.6: the BLE profile handle, kept by the app over runs (see NusProbe.stale)
    this.probe.stale = Number.isInteger(options.staleProfile) && options.staleProfile > 0 ? options.staleProfile : null
    this.probe.onProfile = options.onProfile || null
    this.probe.onWrite = status => this.written(status)
  }

  get devices() {
    return this.probe.state.devices
  }

  label() {
    return deviceLabel(this.target)
  }

  event(key, ...args) {
    this.onEvent(key, args)
  }

  // NusProbe reports changes synchronously, also from inside the calls made here.
  sync() {
    if (this.busy) { this.pending = true; return }
    this.busy = true
    try {
      do { this.pending = false; this.step() } while (this.pending)
    } finally { this.busy = false }
    this.onChange()
  }

  step() {
    const s = this.probe.state
    if (s.error && s.error !== this.error) {
      this.error = s.error
      this.event('evError', s.error)
    }
    if (this.opening) return
    switch (this.state) {
    case 'scanning':
      return this.scanned(s)
    case 'connecting':
      if (s.phase === 'connected') return this.connected()
      if (s.phase !== 'connecting') return this.dropped()
      return
    case 'confirm':
      if (s.phase !== 'connected') return this.dropped()
      if (s.gatt === 'pair-error') return this.failed()
      return
    case 'securing':
      if (s.phase !== 'connected') return this.dropped()
      if (s.gatt === 'ready') this.probe.subscribe()
      else if (s.gatt === 'subscribed') this.secured()
      else if (s.gatt === 'failed') this.failed()
      return
    case 'online':
      if (s.phase !== 'connected') return this.dropped()
      return
    default:
      return
    }
  }

  scanned(s) {
    for (const dev of s.devices) {
      if (this.seen.has(dev.mac)) continue
      this.seen.add(dev.mac)
      if (this.goal === 'pair') this.event('evFound', deviceLabel(dev))
    }
    if (this.goal === 'reconnect' && ['scan', 'results'].includes(s.phase)) {
      const index = s.devices.findIndex(d => d.mac === this.target.mac)
      if (index >= 0) return this.open(index)
    }
    if (s.phase === 'results' || s.phase === 'idle') {
      if (this.goal === 'reconnect') {
        this.state = 'idle'
        this.event('evNotFound', this.label())
      } else {
        this.state = 'found'
        this.event('evScanEnd', s.devices.length)
      }
    }
  }

  open(index) {
    const dev = this.probe.state.devices[index]
    if (!dev) return
    // Keep the advertised name of the saved node if this report has none yet.
    const name = dev.name || (this.target && this.target.mac === dev.mac ? this.target.name : '')
    this.target = { mac: dev.mac, name }
    this.fresh = this.goal === 'pair' && !(this.node && this.node.mac === dev.mac)
    this.checked = false
    this.info = null
    this.reset()
    if (this.goal === 'pair') this.event('evConnecting', this.label())
    this.state = 'connecting'
    this.opening = true
    try {
      this.probe.select(index)
      this.probe.connect()
    } finally { this.opening = false }
    this.pending = true
  }

  connected() {
    this.event('evConnected', this.label())
    if (this.fresh) {
      this.state = 'confirm'
      this.probe.pairBeforeProfile()
      this.event('evPairRequest')
    } else {
      this.state = 'securing'
      this.probe.buildProfile(false, true)
    }
  }

  secured() {
    this.state = 'online'
    this.chunk = WRITE_CHUNK // a new link: 20 until the app has seen this link's MTU (0.11.0)
    this.fast = ''           // and Write Requests until the app sets the saved way (0.11.4)
    this.event('evSecured')
    if (!this.node || this.node.mac !== this.target.mac || this.node.name !== this.target.name) {
      this.node = { mac: this.target.mac, name: this.target.name }
      this.onPaired(this.node)
      this.event('evSaved', this.label())
    }
    this.check()
    this.request('INFO')
    // The node has no clock of its own: Reticulum and LXMF timestamps use the watch's time.
    this.request('TIME ' + Math.floor(this.now() / 1000))
    // 0.7.0 (15 Dec 2026): the node pushes events ('!' lines) to this link from now on;
    // the app takes the inbox into its chats (sync.mjs) instead of showing one message.
    this.request('EVENTS ON', () => this.onOnline())
  }

  received(payload) {
    const bytes = Array.from(payload)
    if (!this.inbox && same(bytes, DETECT_RESPONSE)) {
      this.checked = true
      this.event('evCheckOk')
      return
    }
    this.inbox += String.fromCharCode(...bytes)
    let end
    while ((end = this.inbox.indexOf('\n')) >= 0) {
      const line = this.inbox.slice(0, end).replace(/\r$/, '')
      this.inbox = this.inbox.slice(end + 1)
      if (line) this.line(line)
    }
    if (this.inbox.length > LINE_LIMIT) {
      this.line(this.inbox)
      this.inbox = ''
    }
  }

  // The node answers every command line with exactly one line, in order (0.6.0: the
  // callbacks of request() rely on it).
  line(text) {
    // An event answers no command, so it takes no reply callback.
    if (text.startsWith('!')) {
      try { this.onNodeEvent(text) } catch (err) { this.event('evError', String(err && err.message || err)) }
      return
    }
    const waiter = this.waiting.length ? this.waiting.shift() : null
    this.handle(text, !!waiter)
    if (waiter) {
      try { waiter(text) } catch (err) { this.event('evError', String(err && err.message || err)) }
    }
  }

  handle(text, quiet = false) {
    const info = /^IDENTITY ([0-9a-f]{32}) DELIVERY ([0-9a-f]{32})$/.exec(text)
    if (info) {
      this.info = { identity: info[1], delivery: info[2] }
      this.event('evInfo', info[2])
      return
    }
    if (/^TIME OK \d+$/.test(text)) {
      this.event('evTime')
      return
    }
    const inbox = /^INBOX (\d+)$/.exec(text)
    if (inbox) {
      this.inboxCount = Number(inbox[1])
      this.event('evInbox', String(this.inboxCount))
      return
    }
    // MSG <id> <source> <Unix time> <flags> <content hex> (firmware/t114/console.h)
    const msg = /^MSG ([0-9a-f]{32}) ([0-9a-f]{32}) (\d+) ([0-9a-f]{2}) ([0-9a-f]*)$/.exec(text)
    if (msg) {
      const message = { id: msg[1], source: msg[2], time: Number(msg[3]), flags: parseInt(msg[4], 16),
        text: utf8(fromHex(msg[5])) }
      this.message = message
      this.event('evMessage', message.source.slice(0, 8), message.text)
      return
    }
    // A reply someone waits for is theirs; the journal shows the others.
    if (!quiet) this.event('evData', printable(Array.from(text, c => c.charCodeAt(0) & 0xff)))
  }

  enqueue(chunks) {
    this.outbox.push(...chunks)
    this.pump()
  }

  get writing() {
    return this.flying.length > 0
  }

  // Sends what is due: a function in the outbox runs once everything before it is
  // confirmed; byte arrays go one at a time, the bytes of a binary transfer (sendBytes) as
  // fast says.
  pump() {
    for (;;) {
      const next = this.outbox[0]
      if (typeof next === 'function') {
        if (this.flying.length) return
        this.outbox.shift()() // sent up to here
        continue
      }
      if (!next || this.state !== 'online') return
      if (next.command) { // 0.11.4: the lab's one line as a Write Command; nothing waits for it
        if (this.flying.length) return
        this.outbox.shift()
        // refused: its reply will not come (the lab gives it up after 3 s); the write size
        // and the other commands are not to blame
        if (!this.probe.send(next, false, true, false)) this.event('evError', 'RX command')
        continue
      }
      const mode = this.raw && next.raw ? fastMode(this.fast) : null
      if (mode && !mode.counted) return this.pumpBurst(mode.n)
      const limit = mode ? mode.n : 1
      if (this.flying.length >= limit) return
      this.outbox.shift()
      const write = { fast: !!mode, done: next.done || null }
      this.flying.push(write)
      if (!this.probe.send(next, !!mode, !!mode, true)) {
        this.flying.pop()
        return this.writeFailed('RX', write)
      }
    }
  }

  // 'b<k>': with nothing in flight, up to k - 1 of the file's writes as Write Commands, then
  // the next as a Write Request: its answer comes after all of them went. The file's last
  // write is always a request; a command the watch refuses goes as the request instead.
  pumpBurst(k) {
    if (this.flying.length) return
    for (let sent = 0; sent < k - 1; sent++) {
      const next = this.outbox[0], after = this.outbox[1]
      if (!after || typeof after === 'function' || !after.raw) break
      this.outbox.shift()
      if (!this.probe.send(next, false, true, false)) {
        this.outbox.unshift(next)
        break
      }
    }
    const next = this.outbox.shift()
    const write = { fast: true, done: next.done || null }
    this.flying.push(write)
    if (!this.probe.send(next, false, false, true)) {
      this.flying.pop()
      this.writeFailed('RX', write)
    }
  }

  // Write Response for the oldest write in flight: the next ones go, or the rest is dropped.
  written(status) {
    const write = this.flying.shift()
    if (status !== 0) return this.writeFailed('RX status=' + status, write)
    if (write && write.done) {
      try { write.done() } catch (err) { this.event('evError', String(err && err.message || err)) }
    }
    this.pump()
  }

  // A write that failed (or was refused): what waits is dropped. Commands: their callbacks
  // get null, later lines would be misread. 0.11.2: in a binary transfer whose bytes have
  // started, its callback stays, as the node answers it anyway (END, TIMEOUT or LOST), and
  // other commands stay held until then. 0.11.4: a failure in a fast transfer turns the fast
  // way off (Write Requests one at a time again) instead of the larger writes (0.11.0:
  // back to 20).
  writeFailed(text, write = null) {
    const fast = (write && write.fast) || this.flying.some(w => w.fast) || (this.raw && this.rawSent && !!this.fast)
    this.flying = []
    this.outbox = []
    this.event('evError', text)
    if (fast) {
      if (this.fast) {
        this.fast = ''
        this.event('evFastOff')
      }
    } else if (this.chunk > WRITE_CHUNK) {
      this.chunk = WRITE_CHUNK
      this.event('evWriteSmall', WRITE_CHUNK)
    }
    if (this.raw && this.rawSent) return
    this.flush()
  }

  // 0.11.4: the node gave the transfer up (ERR VOICE TIMEOUT or LOST, after seconds of
  // quiet): writes still counted as in flight were lost on the watch and will not be
  // answered (22 Dec: one dropped write kept the link waiting 10 s).
  dropFlying() {
    if (!this.flying.length) return
    this.flying = []
    this.probe.forgetWrites()
    this.pump()
  }

  // 0.11.4: a reply that will not come (the lab's Write Command line did not arrive). Not
  // forget(): that one forgets the saved node.
  forgetReply(onReply) {
    const i = this.waiting.indexOf(onReply)
    if (i >= 0) this.waiting.splice(i, 1)
  }

  canCommand() {
    return this.probe.canCommand()
  }

  get strays() {
    return this.probe.strays || 0
  }

  get commandReplies() {
    return this.probe.commandReplies || []
  }

  // 0.11.0: raw bytes to RX in chunk-sized writes; onSent() once the last one is confirmed.
  // 0.11.2: onWrite(sent) after each confirmed write (the bytes confirmed so far).
  sendBytes(bytes, onSent = null, onWrite = null) {
    if (this.state !== 'online') return false
    const chunks = []
    for (let i = 0; i < bytes.length; i += this.chunk) {
      const chunk = Array.from(bytes.subarray(i, i + this.chunk))
      chunk.raw = this.raw // the fast way is for these only
      const upTo = Math.min(bytes.length, i + this.chunk)
      if (onWrite) chunk.done = () => onWrite(upTo)
      chunks.push(chunk)
    }
    if (onSent) chunks.push(onSent)
    if (this.raw) this.rawSent = true
    this.enqueue(chunks)
    return true
  }

  // 0.11.0: from VOICE BIN to its last ACK the node takes every byte as the file's, so the
  // commands of others (sync, events) wait in held and go after endRaw().
  beginRaw() {
    this.raw = true
    this.rawSent = false
  }

  // drop (0.11.2): the transfer failed; its bytes not sent yet are dropped (the node, back
  // to lines, would read them as commands).
  endRaw(drop = false) {
    if (drop && this.raw) this.outbox = this.outbox.filter(entry => typeof entry === 'function')
    this.raw = false
    this.rawSent = false
    const held = this.held
    this.held = []
    for (const [text, onReply, whole] of held) {
      if (!this.request(text, onReply, whole) && onReply) onReply(null)
    }
  }

  // 0.11.0: the next reply line goes to onReply (no command is sent for it).
  expect(onReply) {
    if (this.state !== 'online') return false
    this.waiting.push(onReply)
    return true
  }

  // Sends one command line to the node; its reply arrives as an evData or evInfo event,
  // and to onReply(line) if given (onReply(null) if the link goes before the reply).
  // whole (0.11.0, the Bluetooth test): the line in one write, whatever chunk is.
  // owner (0.11.0): the binary transfer's own lines pass while it holds the others.
  // command (0.11.4, the Bluetooth test): the line as a Write Command (with whole).
  request(text, onReply = null, whole = false, owner = false, command = false) {
    if (this.state !== 'online' || /[^\x20-\x7e]/.test(text)) return false
    if (this.raw && !owner) {
      this.held.push([text, onReply, whole])
      return true
    }
    const bytes = Array.from(text + '\n', c => c.charCodeAt(0))
    const chunks = []
    const size = whole ? bytes.length : this.chunk
    for (let i = 0; i < bytes.length; i += size) {
      const chunk = bytes.slice(i, i + size)
      if (command) chunk.command = true
      chunks.push(chunk)
    }
    this.waiting.push(onReply)
    this.lastRequestAt = Date.now() // 0.8.8: the title shows "Reading data" a while after it
    this.enqueue(chunks)
    return true
  }

  // Replies that will not come any more: their callbacks get null.
  flush() {
    const held = this.held
    this.held = []
    this.raw = false
    this.rawSent = false
    for (const [, onReply] of held) {
      if (!onReply) continue
      try { onReply(null) } catch (_) {}
    }
    const waiting = this.waiting
    this.waiting = []
    for (const waiter of waiting) {
      if (!waiter) continue
      try { waiter(null) } catch (_) {}
    }
  }

  reset() {
    this.outbox = []
    this.flying = []
    this.inbox = ''
    this.flush()
  }

  dropped() {
    const linked = LINKED.includes(this.state)
    this.state = 'idle'
    this.reset()
    if (linked) this.event('evDisconnected')
  }

  failed() {
    this.failCount = (this.failCount || 0) + 1
    this.state = 'failed'
    this.reset()
    this.probe.end('Сбой')
  }

  begin(goal) {
    if (!['idle', 'found', 'failed'].includes(this.state)) return false
    if (!['idle', 'results'].includes(this.probe.state.phase)) this.probe.end('Перезапуск')
    this.goal = goal
    this.seen.clear()
    this.error = ''
    this.state = 'scanning'
    if (goal === 'pair') this.event('evScan')
    else this.event('evConnecting', this.label())
    this.probe.scan()
    this.sync()
    return true
  }

  // Pairing screen: search for nodes, then pairWith(index) from the list.
  scan() {
    return this.begin('pair')
  }

  pairWith(index) {
    if (!['scanning', 'found'].includes(this.state) || !this.probe.state.devices[index]) return
    this.goal = 'pair'
    this.open(index)
    this.sync()
  }

  // The user compared and confirmed the code on both devices (or no code was shown).
  confirmed() {
    if (this.state !== 'confirm') return
    this.state = 'securing'
    this.probe.buildProfile(false, true)
    this.sync()
  }

  stopScan() {
    if (this.state !== 'scanning') return
    this.probe.stopScan()
    this.sync()
  }

  // Main screen: connect to the saved node (short scan for its address first).
  reconnect() {
    if (!this.node) return false
    this.target = { mac: this.node.mac, name: this.node.name }
    return this.begin('reconnect')
  }

  check() {
    if (this.state !== 'online') return false
    this.event('evCheckSent')
    this.enqueue([DETECT_REQUEST.slice()])
    return true
  }

  disconnect() {
    const was = this.state
    this.state = 'idle'
    this.reset()
    if (LINKED.includes(was)) this.event('evDisconnected')
    if (was === 'scanning') this.probe.stopScan()
    else if (LINKED.includes(was) || was === 'failed') this.probe.end('Отключено')
    this.sync()
  }

  forget() {
    if (this.node && this.target && this.target.mac === this.node.mac && LINKED.includes(this.state)) {
      this.disconnect()
    }
    this.node = null
  }

  close() {
    this.probe.close()
  }
}
