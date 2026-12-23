import { fromHex, utf8 } from './link.mjs'
import { randomId } from './chats.mjs'
import { utf8Hex, utf8Length } from './keyboard.mjs'

// What the watch keeps in step with the node (0.7.0, 15 Dec 2026), over NodeLink.request:
// - the inbox: every message is read whole (READ, then PART for the rest), kept in the
//   chat store and removed on the node (DONE); at connect and on each !MSG event;
// - the announce feed (HEARD), refreshed on !HEARD;
// - outgoing messages: PUT queues a text, SENDLOC the position; !DLV marks them delivered,
//   and GET asks after the ones still open at connect;
// - the GPS state (GPS, then !GPS events): off, search or fix.
// Pure logic around the link; tests: test/sync.test.mjs.
export const PUT_MAX = 192 // bytes of UTF-8 text in one queued message (MaxBody on the node)
const TRUNCATED = 0x02     // MSG flag: more of the text follows (PART)
const HEARD_MAX = 24

export function parseMsg(line) {
  const m = /^MSG ([0-9a-f]{32}) ([0-9a-f]{32}) (\d+) ([0-9a-f]{2}) ([0-9a-f]*)$/.exec(line || '')
  return m ? { id: m[1], source: m[2], time: Number(m[3]), flags: parseInt(m[4], 16), hex: m[5] } : null
}

export function parsePart(line) {
  const m = /^PART ([0-9a-f]{32}) (\d+) (\d+) ([0-9a-f]*)$/.exec(line || '')
  return m ? { id: m[1], offset: Number(m[2]), total: Number(m[3]), hex: m[4] } : null
}

export function parseList(line) {
  const m = /^LIST (\d+) (\d+)((?: [0-9a-f]{32})*)$/.exec(line || '')
  return m ? { count: Number(m[1]), skip: Number(m[2]), ids: m[3].trim().split(' ').filter(Boolean) } : null
}

// "HEARD <i> <count> <hash> <time> <hops> <rssi> <snr*4> <name hex>"
export function parseHeard(line) {
  const m = /^HEARD (\d+) (\d+) ([0-9a-f]{32}) (\d+) (\d+) (-?\d+) (-?\d+) ?([0-9a-f]*)$/.exec(line || '')
  if (!m || m[8].length % 2) return null
  return { index: Number(m[1]), count: Number(m[2]), hash: m[3], time: Number(m[4]), hops: Number(m[5]),
    rssi: Number(m[6]) === -128 ? null : Number(m[6]), snr: Number(m[7]) === -128 ? null : Number(m[7]) / 4,
    name: m[8] ? utf8(fromHex(m[8])) : '' }
}

// GPS reply -> { state: 'off' | 'search' | 'fix', view, snr, sats } and with a fix (0.9.0)
// lat, lon (degrees), alt (m), age (s)
export function parseGps(line) {
  if (line === 'GPS off') return { state: 'off' }
  if (!/^GPS on/.test(line || '')) return null
  const num = key => { const m = new RegExp(' ' + key + '=(-?[\\d.]+)').exec(line); return m ? Number(m[1]) : null }
  const fix = / fix=1 /.test(line + ' ')
  const g = { state: fix ? 'fix' : 'search', view: num('view'), snr: num('snr'), sats: num('sats') }
  if (fix && num('lat') !== null && num('lon') !== null) {
    g.lat = num('lat')
    g.lon = num('lon')
    g.alt = num('alt')
    g.age = num('age') || 0
  }
  return g
}

// 0.9.0: a last known position from the node (firmware/t114/positions.h): "LOC <i> <count>
// <hash> <lat*1e6> <lon*1e6> <alt cm> <accuracy cm> <speed km/h*100> <course*100> <fix>
// <time> <received> <battery> <verified>" -> { index, count, hash, lat, lon, alt, acc, speed,
// course, fix, time, received, battery (null: unknown), verified }
export function parseLoc(line) {
  const m = /^LOC (\d+) (\d+) ([0-9a-f]{32}) (-?\d+) (-?\d+) (-?\d+) (\d+) (\d+) (-?\d+) (\d+) (\d+) (\d+) (-?\d+) ([01])$/.exec(line || '')
  if (!m) return null
  const n = i => Number(m[i])
  return { index: n(1), count: n(2), hash: m[3], lat: n(4) / 1e6, lon: n(5) / 1e6, alt: n(6) / 100, acc: n(7) / 100,
    speed: n(8) / 100, course: n(9) / 100, fix: n(10), time: n(11), received: n(12), battery: n(13) < 0 ? null : n(13),
    verified: m[14] === '1' }
}
export const LOC_MAX = 16

// BEACON reply (16 Dec 2026, firmware/t114/beacon.h): "BEACON n=2 interval=600 still=1
// max=6 caps=0,1,3,6,8,8,8 msg_ms=489 tel=72 share=17 next=312 gps=fix pulses=4 sent=8
// proved=7 last=2/2 <hash> ... [unsaved]" -> { count, interval, still, max, caps: [{ interval,
// max }], msgMs, tel (telemetry bytes), share (% of the airtime limit; null from older
// firmware), next, gps, pulses, sent, proved, lastSent, lastProved, hashes, unsaved }
export const BEACON_INTERVALS = [60, 120, 300, 600, 900, 1800, 3600]
export function parseBeacon(line) {
  if (typeof line !== 'string' || !line.startsWith('BEACON ')) return null
  const v = {}, hashes = []
  let unsaved = false
  for (const token of line.slice(7).split(' ')) {
    if (/^[0-9a-f]{32}$/.test(token)) hashes.push(token)
    else if (token === 'unsaved') unsaved = true
    else {
      const eq = token.indexOf('=')
      if (eq > 0) v[token.slice(0, eq)] = token.slice(eq + 1)
    }
  }
  const num = k => /^\d+$/.test(v[k] || '') ? Number(v[k]) : null
  if (num('n') === null || num('interval') === null) return null
  const last = /^(\d+)\/(\d+)$/.exec(v.last || '')
  const caps = (v.caps || '').split(',').filter(x => /^\d+$/.test(x)).map(Number)
  return {
    count: num('n'), interval: num('interval'), still: v.still === '1', max: num('max') || 0,
    caps: caps.length === BEACON_INTERVALS.length ? BEACON_INTERVALS.map((interval, i) => ({ interval, max: caps[i] })) : [],
    msgMs: num('msg_ms') || 0, tel: num('tel') || 0, share: num('share'), next: num('next'), gps: v.gps || 'off', pulses: num('pulses') || 0, sent: num('sent') || 0,
    proved: num('proved') || 0, lastSent: last ? Number(last[1]) : 0, lastProved: last ? Number(last[2]) : 0, hashes, unsaved
  }
}

export class NodeSync {
  // options: { chats, now() -> Unix ms, onChange(), onNote(key, args), onIncoming(source,
  // message) for every new message taken from the node, onSynced() when the inbox is empty,
  // onArriving() when the node says a message came (!MSG), before it is read; 0.9.0:
  // positions (PositionStore) and onPosition(hash) for each newer position kept }
  constructor(link, options) {
    this.link = link
    this.chats = options.chats
    this.now = options.now || (() => Date.now())
    this.onChange = options.onChange || (() => {})
    this.onNote = options.onNote || (() => {})
    this.onIncoming = options.onIncoming || (() => {})
    this.onSynced = options.onSynced || (() => {})
    this.onArriving = options.onArriving || (() => {})
    this.positions = options.positions || null
    this.onPosition = options.onPosition || (() => {})
    this.beacon = null     // BEACON reply, null: not known (older firmware answers ERR)
    this.heard = []        // newest first: { hash, name, time, hops, rssi, snr }
    this.gps = { state: 'unknown' }
    this.syncing = false
    this.again = false
  }

  // The link is up (after INFO, TIME, EVENTS ON): take the inbox, the feed, the GPS state
  // and the state of messages still open.
  online() {
    this.syncInbox()
    this.loadHeard()
    this.refreshGps()
    // voice messages are not in the node's queue: voicemsg.mjs asks after them (VOICESTATE)
    for (const id of Object.keys(this.chats.pending)) {
      const p = this.chats.pendingMessage(id)
      if (!p || p.message.kind !== 'voice') this.checkPending(id)
    }
    this.loadBeacon()
    this.loadPositions()
  }

  // A line that starts with '!' (NodeLink hands it over, it answers no command).
  event(line) {
    const msg = /^!MSG ([0-9a-f]{32}) ([0-9a-f]{32})$/.exec(line)
    if (msg) {
      this.onArriving()
      return this.syncInbox()
    }
    const heard = /^!HEARD ([0-9a-f]{32})$/.exec(line)
    if (heard) return this.loadHeardOne(0)
    const dlv = /^!DLV ([0-9a-f]{32})$/.exec(line)
    if (dlv) {
      if (this.chats.setState(dlv[1], 'delivered')) this.onChange()
      return
    }
    const loc = /^!LOC ([0-9a-f]{32})$/.exec(line)
    if (loc) return this.loadPosition(loc[1])
    const gps = /^!GPS (off|search|fix)$/.exec(line)
    if (gps) {
      this.gps = { ...this.gps, state: gps[1] }
      this.onChange()
      if (gps[1] !== 'off') this.refreshGps() // satellites in view
    }
  }

  // Every message of the inbox, the oldest first: read whole, keep, DONE. One run at a
  // time; an event during a run starts another one after it.
  syncInbox() {
    if (this.syncing) { this.again = true; return }
    this.syncing = true
    const finish = () => {
      this.syncing = false
      this.onChange()
      if (this.again) { this.again = false; this.syncInbox() } else this.onSynced()
    }
    const next = () => {
      if (!this.link.request('LIST', line => {
        const list = parseList(line)
        if (!list || !list.ids.length) return finish()
        this.fetch(list.ids[0], ok => ok ? next() : finish())
      })) finish()
    }
    next()
  }

  fetch(id, done) {
    const sent = this.link.request('READ ' + id, line => {
      const m = parseMsg(line)
      if (!m || m.id !== id) return done(false)
      const bytes = fromHex(m.hex)
      const complete = () => {
        const message = { id: m.id, time: m.time, text: utf8(bytes) }
        if (this.chats.addIncoming(m.source, message)) this.onIncoming(m.source, message)
        if (!this.link.request('DONE ' + id, reply => done(!!reply && reply.startsWith('ACK DONE')))) done(false)
      }
      if (!(m.flags & TRUNCATED)) return complete()
      const part = offset => {
        if (!this.link.request('PART ' + id + ' ' + offset, reply => {
          const p = parsePart(reply)
          if (!p || p.id !== id || p.offset !== offset) return done(false)
          const piece = fromHex(p.hex)
          for (const b of piece) bytes.push(b)
          if (!piece.length || offset + piece.length >= p.total) complete()
          else part(offset + piece.length)
        })) done(false)
      }
      part(bytes.length)
    })
    if (!sent) done(false)
  }

  loadHeard() {
    this.link.request('HEARD', line => {
      const m = /^HEARD (\d+)$/.exec(line || '')
      if (!m) return
      const count = Math.min(Number(m[1]), HEARD_MAX)
      const list = []
      let left = count
      if (!left) { this.heard = []; this.onChange(); return }
      for (let i = 0; i < count; i++) {
        this.link.request('HEARD ' + i, reply => {
          const h = parseHeard(reply)
          if (h) list[h.index] = h
          if (--left === 0) {
            this.heard = list.filter(Boolean)
            this.onChange()
          }
        })
      }
    })
  }

  // The newest announce (after !HEARD): replaces its old place in the feed.
  loadHeardOne(index) {
    this.link.request('HEARD ' + index, line => {
      const h = parseHeard(line)
      if (!h) return
      this.heard = [h, ...this.heard.filter(x => x.hash !== h.hash)].slice(0, HEARD_MAX)
      this.onChange()
    })
  }

  refreshGps() {
    this.link.request('GPS', line => {
      const g = parseGps(line)
      if (!g) return
      if (g.lat !== undefined) g.at = this.now() - g.age * 1000 // when the fix was taken
      this.gps = g
      this.onChange()
    })
  }

  // 0.9.0: the positions the node got from others (LOC); older firmware answers ERR.
  loadPositions() {
    if (!this.positions) return
    this.link.request('LOC', line => {
      const m = /^LOC (\d+)$/.exec(line || '')
      if (!m) return
      const count = Math.min(Number(m[1]), LOC_MAX)
      for (let i = 0; i < count; i++) this.link.request('LOC ' + i, reply => this.takePosition(parseLoc(reply)))
    })
  }

  // after !LOC <hash>
  loadPosition(hash) {
    if (!this.positions) return
    this.link.request('LOC ' + hash, reply => this.takePosition(parseLoc(reply)))
  }

  takePosition(p) {
    if (!p || !this.positions) return
    const got = Math.floor(this.now() / 1000)
    const { index, count, hash, ...rest } = p
    if (!this.positions.set(hash, { ...rest, at: p.fix || p.time || p.received || got, got })) return
    this.onPosition(hash)
    this.onChange()
  }

  // ASKLOC: a telemetry request to the contact (answered only if its Sideband allows
  // requests from us). done(error or null).
  askPosition(hash, done = () => {}) {
    const ok = this.link.request('ASKLOC ' + hash, line => {
      if (/^ACK STORED [0-9a-f]{32}$/.test(line || '')) done(null)
      else done(line ? line.replace(/^ERR /, '') : 'link')
    })
    if (!ok) done('link')
  }

  checkPending(id) {
    this.link.request('GET ' + id, line => {
      if (!line) return
      if (line.startsWith('DELIVERED ')) this.chats.setState(id, 'delivered')
      else if (line.startsWith('ERR UNKNOWN_ID') || line.startsWith('CANCELLED ')) this.chats.setState(id, 'failed')
      this.onChange()
    })
  }

  // A text to a contact: PUT with a new id, kept as queued. done(error or null).
  sendText(hash, text, done = () => {}) {
    if (!text || utf8Length(text) > PUT_MAX) return done('size')
    const id = randomId()
    const ok = this.link.request('PUT ' + id + ' ' + hash + ' ' + utf8Hex(text), line => {
      if (line === 'ACK STORED ' + id) {
        this.chats.addOutgoing(hash, { id, time: Math.floor(this.now() / 1000), text })
        this.onChange()
        done(null)
      } else done(line || 'link')
    })
    if (!ok) done('link')
  }

  // The node's position to a contact (SENDLOC: the node makes the telemetry by its TEL
  // settings). text (0.8.0): goes with it, so Sideband shows a message ("📍 Position");
  // as hex, the command line is ASCII. done(error or null): GPS_OFF, NOFIX, ...
  sendPosition(hash, label, done = () => {}, text = '') {
    const ok = this.link.request('SENDLOC ' + hash + (text ? ' hex:' + utf8Hex(text) : ''), line => {
      const m = /^ACK STORED ([0-9a-f]{32})$/.exec(line || '')
      if (m) {
        this.chats.addOutgoing(hash, { id: m[1], time: Math.floor(this.now() / 1000), text: label, kind: 'position' })
        this.onChange()
        done(null)
      } else done(line ? line.replace(/^ERR /, '') : 'link')
    })
    if (!ok) done('link')
  }

  // The new state shows at once (the GPS screen would show "off" until the reply); a
  // refused SET puts the old one back.
  // The beacon's state (BEACON) and its commands: ADD/DEL <hash>, OFF, NOW, SET key=value.
  // done(error or null); error: AIRTIME <max>, FULL, GPS_OFF, NOFIX, INVALID, link.
  loadBeacon(done = () => {}) {
    const ok = this.link.request('BEACON', line => {
      const b = parseBeacon(line)
      if (b) this.beacon = b
      this.onChange()
      done(b ? null : (line || 'link').replace(/^ERR /, ''))
    })
    if (!ok) done('link')
  }

  beaconCommand(args, done = () => {}) {
    const ok = this.link.request('BEACON ' + args, line => {
      const b = parseBeacon(line)
      if (b) this.beacon = b
      this.onChange()
      done(b ? null : (line || 'link').replace(/^ERR /, ''))
    })
    if (!ok) done('link')
  }

  beaconOn(hash) {
    return !!(this.beacon && this.beacon.hashes.includes(hash))
  }

  setGps(on, done = () => {}) {
    const before = this.gps
    this.gps = { state: on ? 'search' : 'off' }
    const ok = this.link.request('SET gps=' + (on ? 1 : 0), line => {
      if (line && line.startsWith('CONFIG ')) {
        this.refreshGps()
        done(null)
      } else {
        this.gps = before
        done(line || 'link')
      }
      this.onChange()
    })
    if (!ok) {
      this.gps = before
      return done('link')
    }
    this.onChange()
  }
}
