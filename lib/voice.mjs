// Voice messages, step 0 (21 Dec 2026): the watch's recording to the node over the command
// line, in base64 pieces (firmware/t114/voice.h):
//   VOICE BEGIN <size> -> ACK VOICE BEGIN
//   VOICE <offset> <base64> -> ACK VOICE <next>      (one piece at a time)
//   VOICE END <crc32> -> ACK VOICE END <size> <crc32>
// A piece is VOICE_PIECE bytes: 440 base64 characters, the line stays under the node's 480.
export const VOICE_PIECE = 330
export const VOICE_MAX_S = 10 // the user's limit for one voice message (21 Dec 2026)

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// bytes: Uint8Array -> base64 without padding
export function base64(bytes) {
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const v = bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2]
    out += ALPHABET[v >> 18 & 63] + ALPHABET[v >> 12 & 63] + ALPHABET[v >> 6 & 63] + ALPHABET[v & 63]
  }
  if (bytes.length - i === 1) {
    const v = bytes[i] << 16
    out += ALPHABET[v >> 18 & 63] + ALPHABET[v >> 12 & 63]
  } else if (bytes.length - i === 2) {
    const v = bytes[i] << 16 | bytes[i + 1] << 8
    out += ALPHABET[v >> 18 & 63] + ALPHABET[v >> 12 & 63] + ALPHABET[v >> 6 & 63]
  }
  return out
}

// The watch's recording (opus_demo framing, 21 Dec 2026: [length BE32][final range BE32]
// [Opus packet] ...): { packets, seconds } from the packets' TOC bytes, null if it is not that.
export function recordingLength(bytes) {
  let pos = 0, packets = 0, samples = 0
  while (pos + 8 <= bytes.length) {
    const length = (bytes[pos] << 24 | bytes[pos + 1] << 16 | bytes[pos + 2] << 8 | bytes[pos + 3]) >>> 0
    if (length < 1 || length > 1275 || pos + 8 + length > bytes.length) return null
    const toc = bytes[pos + 8], config = toc >> 3, code = toc & 3
    const ms = config < 12 ? [10, 20, 40, 60][config % 4] : config < 16 ? [10, 20][config % 2] : [2.5, 5, 10, 20][config % 4]
    const frames = code === 0 ? 1 : code < 3 ? 2 : (length > 1 ? bytes[pos + 9] & 63 : 0)
    samples += frames * ms * 16 // at 16 kHz
    packets++
    pos += 8 + length
  }
  return packets && pos === bytes.length ? { packets, seconds: samples / 16000 } : null
}

let table = null
// zlib's CRC32 -> 8 hex digits
export function crc32(bytes) {
  if (!table) {
    table = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c
    }
  }
  let crc = -1
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  return ((crc ^ -1) >>> 0).toString(16).padStart(8, '0')
}

// Sends bytes to the node; onProgress(sent, total); done(error | null, { size, crc, ms }).
// error: the node's reply ("ERR VOICE ORDER 330", ...) or 'link'.
export function sendFile(link, bytes, onProgress = () => {}, done = () => {}) {
  const size = bytes.length
  const crc = crc32(bytes)
  const started = Date.now()
  let finished = false
  const fail = error => {
    if (finished) return
    finished = true
    done(error || 'link')
  }
  const end = () => {
    if (!link.request('VOICE END ' + crc, line => {
      if (line === 'ACK VOICE END ' + size + ' ' + crc) {
        finished = true
        done(null, { size, crc, ms: Date.now() - started })
      } else fail(line)
    })) fail('link')
  }
  const next = offset => {
    if (offset >= size) return end()
    const piece = bytes.subarray(offset, Math.min(size, offset + VOICE_PIECE))
    const after = offset + piece.length
    if (!link.request('VOICE ' + offset + ' ' + base64(piece), line => {
      if (line !== 'ACK VOICE ' + after) return fail(line)
      onProgress(after, size)
      next(after)
    })) fail('link')
  }
  if (!size) return fail('empty')
  if (!link.request('VOICE BEGIN ' + size, line => line === 'ACK VOICE BEGIN' ? next(0) : fail(line))) fail('link')
}

// 0.11.2 (22 Dec 2026, the user's wish: a short recording is cheap to send again, so no
// confirmations on the way, only the CRC of the whole file at the end; firmware/t114/voice.h):
//   VOICE BIN <size> <crc32> [TEST] -> ACK VOICE BIN 0
//   all the raw bytes (link.chunk per write, as link.fast says)
//   -> the node's answer after the last byte: ACK VOICE END <size> <crc32>
//      (or ERR VOICE CRC <crc32>, ERR VOICE LOST <received>, ERR VOICE TIMEOUT <received>)
// (0.11.0 sent 4096-byte windows, each answered before the next: VOICE BIN <size>.)
// onProgress(confirmed bytes, size); done(error | null, { size, crc, ms, chunk, fast });
// error: the node's answer, 'link', 'empty', or 'old' (a node without the stream answers
// ERR INVALID), so the caller can send the text way (sendFile). test: the node only checks
// the bytes (the Bluetooth test, probeFast), it keeps nothing.
// to (0.12.0, a voice message in a chat): { hash, id }: VOICE BIN <size> <crc32> TO <hash>
// <id>: the node transcodes and sends it to that contact by itself under the watch's id
// (!DLV / !NDLV <id>); it answers ERR VOICE BUSY while the voice message before is still
// being transcoded or waiting for its turn, ERR VOICE MEMORY when it cannot keep it.
export function sendFileStream(link, bytes, onProgress = () => {}, done = () => {}, test = false, to = null) {
  const size = bytes.length
  const crc = crc32(bytes)
  const started = Date.now()
  let finished = false
  const fail = error => {
    if (finished) return
    finished = true
    if (link.raw) link.endRaw(true) // whatever is not sent yet must not reach the node as text
    done(error || 'link')
  }
  const answer = line => {
    if (finished) return
    if (line !== 'ACK VOICE END ' + size + ' ' + crc) {
      // 0.11.4: after seconds of quiet the node gave up: writes still in flight were lost
      if (/^ERR VOICE (TIMEOUT|LOST)/.test(line || '') && link.dropFlying) {
        fail(line)
        return link.dropFlying()
      }
      return fail(line)
    }
    finished = true
    link.endRaw() // the node is back to lines: the others' commands go now
    done(null, { size, crc, ms: Date.now() - started, chunk: link.chunk, fast: link.fast || '' })
  }
  if (!size) return fail('empty')
  if (link.state !== 'online') return fail('link')
  // from the BIN line on nothing else may reach the node until its answer
  link.beginRaw()
  const target = to ? ' TO ' + to.hash + ' ' + to.id : test ? ' TEST' : ''
  if (!link.request('VOICE BIN ' + size + ' ' + crc + target, line => {
    if (line !== 'ACK VOICE BIN 0') return fail(line === 'ERR INVALID' ? 'old' : line)
    // the answer is the next line after the BIN one; it comes after the last byte
    if (!link.expect(answer) || !link.sendBytes(bytes, null, sent => onProgress(sent, size))) fail('link')
  }, false, true)) fail('link')
}

// 0.11.4: Write Commands (no answer per write; Zepp's mstWriteCharacteristicWithoutResponse,
// not in its docs). 22 Dec 2026: Zepp drops a Write Request given while another is pending,
// so several requests at once (0.11.2) do not work. The test, one TEST stream of `writes`
// writes for each way (the node only checks them):
//   1. '' (Write Requests one at a time, as so far): the speed to beat;
//   2. if the watch has the call: one BLETEST line as a Write Command: does it arrive, does
//      the watch confirm it (a completion) and what does the call return;
//   3. confirmed: 'c1', 'c2', 'c4', 'c8' (commands, up to n waiting for their completion);
//      not confirmed: 'b2', 'b4', 'b8', 'b20' (k - 1 commands, then one request);
//      the first failure ends the list.
// done({ size, exists, single: { delivered, completes, reply }, runs: [{ mode, ok, ms,
// error }], best }) or done(null, error) ('old': the node has no stream; 'link').
// best: the fastest way, or within 10 % of it the one first tried, if it beats '' by 10 %
// (else ''); link.fast is set to it.
export const FAST_COUNTED = ['c1', 'c2', 'c4', 'c8']
export const FAST_BURSTS = ['b2', 'b4', 'b8', 'b20']

export function probeFast(link, done, clock = () => Date.now(), writes = 20,
  timers = { set: (f, ms) => setTimeout(f, ms), clear: id => clearTimeout(id) }) {
  const size = link.chunk * writes
  const bytes = new Uint8Array(size)
  for (let i = 0; i < size; i++) bytes[i] = (i * 151 + 7) & 255
  const out = { size, exists: !!link.canCommand(), single: null, runs: [], best: '' }
  const finish = () => {
    const base = out.runs.find(r => r.mode === '' && r.ok)
    const ok = out.runs.filter(r => r.ok && r.mode)
    const fastest = ok.length ? Math.min(...ok.map(r => r.ms)) : 0
    const pick = ok.find(r => r.ms <= fastest * 1.1)
    out.best = pick && (!base || pick.ms < base.ms * 0.9) ? pick.mode : ''
    link.fast = out.best
    done(out)
  }
  const stream = (mode, then) => {
    link.fast = mode
    const t0 = clock()
    sendFileStream(link, bytes, () => {}, error => {
      out.runs.push({ mode, ok: !error, ms: clock() - t0, error: error || null })
      then(error)
    }, true)
  }
  const variants = list => {
    const next = i => {
      if (i >= list.length) return finish()
      stream(list[i], error => error ? finish() : next(i + 1))
    }
    next(0)
  }
  const single = () => {
    const text = 'BLETEST ' + 'x'.repeat(link.chunk - 9) // with '\n': one write of chunk bytes
    const strays = link.strays
    let settled = false
    const after = delivered => timers.set(() => {
      out.single = { delivered, completes: link.strays > strays, reply: link.commandReplies.join(', ') }
      if (!delivered) return finish()
      variants(out.single.completes ? FAST_COUNTED : FAST_BURSTS)
    }, 1500) // a completion for it would have come by then
    const reply = line => {
      if (settled) return
      settled = true
      timers.clear(timer)
      link.endRaw()
      after(line === 'ACK BLETEST ' + (link.chunk - 1))
    }
    // nothing else meanwhile: if the line is lost, no other command's reply is taken for it
    link.beginRaw()
    if (!link.request(text, reply, true, true, true)) {
      link.endRaw()
      return done(null, 'link')
    }
    const timer = timers.set(() => {
      if (settled) return
      settled = true
      link.forgetReply(reply)
      link.endRaw()
      after(false)
    }, 3000)
  }
  if (link.state !== 'online') return done(null, 'link')
  link.fast = ''
  stream('', error => {
    if (error) {
      link.fast = ''
      return error === 'old' || error === 'link' ? done(null, error) : done(out)
    }
    if (!out.exists) return finish()
    single()
  })
}

// 0.11.0: which write sizes reach the node whole. BLE first (its MTU decides what may be
// tried), then BLETEST lines of each size in one write each; the node answers their
// length. done({ mtu, interval, results: [{ size, ok, ms }], best }) or done(null, error).
export const PROBE_SIZES = [20, 60, 100, 180, 244]

export function probeWrites(link, done, clock = () => Date.now()) {
  if (!link.request('BLE', line => {
    const m = /^BLE connected=\d mtu=(\d+) interval_ms=([\d.]+)/.exec(line || '')
    if (!m) return done(null, line === 'ERR INVALID' ? 'old' : line || 'link')
    const mtu = Number(m[1]), interval = Number(m[2])
    const sizes = PROBE_SIZES.filter(n => n <= mtu - 3)
    const results = []
    const next = i => {
      if (i >= sizes.length) {
        const ok = results.filter(r => r.ok)
        return done({ mtu, interval, results, best: ok.length ? ok[ok.length - 1].size : 20 })
      }
      const size = sizes[i]
      const text = 'BLETEST ' + 'x'.repeat(size - 9) // with '\n': size bytes in one write
      const t0 = clock()
      const sent = link.request(text, reply => {
        const ok = reply === 'ACK BLETEST ' + (size - 1)
        results.push({ size, ok, ms: clock() - t0 })
        if (!ok) return done({ mtu, interval, results, best: results.filter(r => r.ok).map(r => r.size).pop() || 20 })
        next(i + 1)
      }, true)
      if (!sent) done(null, 'link')
    }
    next(0)
  })) done(null, 'link')
}
