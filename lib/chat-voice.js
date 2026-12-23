import { readFileSync, writeFileSync } from '@zos/fs'
import { VOICE_MAX_S, recordingLength } from './voice.mjs'
import { randomId } from './chats.mjs'
import { voiceFile } from './voicemsg.mjs'

// Voice messages in chats (0.12.0, 22 Dec 2026), page methods mixed into appPage. The
// user's choices: hold "Reply" in the chat strip to record (push-to-talk, up to 10 s), then
// a review screen (listen, send, record again, cancel); sending goes through the voice outbox
// (voicemsg.mjs), the recording stays on the watch to be listened to again.
export const VOICE_REC = 'voice-rec.opus' // the Recorder's file for the recording under review
export const VOICE_HOLD_MS = 500          // "Reply" held this long (finger still) records
const MIN_SECONDS = 1                     // a shorter recording is no message (0.12.1: 0.6 before)
const EMPTY_RETRY_MS = 400                // an empty file after STOP is read once more after this
const STOP_GRACE_MS = 800                 // the file is complete once STOP came; else after this
const HINT_MS = 2500                      // "too short" shows this long in the strip
const RECORDING = ['starting', 'recording', 'stopping']

// A file of the app's data directory as bytes (@zos/fs takes the name with or without the
// data:// prefix, depending on the call), or null.
export function readData(name) {
  for (const path of [name, 'data://' + name]) {
    try {
      const data = readFileSync({ path })
      if (data instanceof ArrayBuffer && data.byteLength) return new Uint8Array(data)
      if (data && data.buffer instanceof ArrayBuffer && data.byteLength) return new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength)
    } catch (_) {}
  }
  return null
}

export function removeData(name) {
  let removed = false
  for (const path of [name, 'data://' + name]) {
    try {
      const fs = require('@zos/fs')
      if (fs && fs.rmSync && fs.rmSync({ path }) === 0) removed = true
    } catch (_) {}
  }
  return removed
}

export const chatVoice = {
  voiceRecording() {
    return !!this.vrec && RECORDING.includes(this.vrec.state)
  },

  // The strip: "Reply" held on a chat.
  voiceHold(hash) {
    if (!hash || this.voiceRecording()) return
    this.withMic(() => this.voiceRecStart(hash, 'hold'))
  },

  // ... and let go: the recording ends (one made with the button on the review screen does
  // not end this way).
  voiceRelease() {
    const v = this.vrec
    if (!v || v.mode !== 'hold') return
    if (v.state === 'starting' || v.state === 'recording') this.voiceRecStop()
  },

  voiceRecStart(hash, mode) {
    let r = null, media = null
    try {
      media = require('@zos/media')
      r = this.labRecorder()
    } catch (err) { return this.voiceRecFail(hash, String(err && err.message || err)) }
    if (typeof r === 'string') return this.voiceRecFail(hash, r)
    this.voiceStopPlay()
    // the Recorder writes over an old file without cutting it (22 Dec 2026): it goes first
    removeData(VOICE_REC)
    const v = { hash, mode, state: 'starting', pressed: Date.now(), started: 0, seconds: 0, size: 0 }
    this.vrec = v
    this.recSession = { onStart: ok => this.voiceRecStarted(v, ok), onStop: () => this.voiceRecStopped(v) }
    try {
      r.setFormat(media.codec.OPUS, { target_file: 'data://' + VOICE_REC })
      r.start()
    } catch (err) { return this.voiceRecFail(hash, String(err && err.message || err)) }
    if (this.vrec !== v || !RECORDING.includes(v.state)) return
    this.holdForReading()
    const tick = () => {
      this.vrecTimer = setTimeout(() => {
        this.vrecTimer = null
        if (this.vrec !== v || !RECORDING.includes(v.state)) return
        if (v.state === 'recording' && Date.now() - v.started >= VOICE_MAX_S * 1000) return this.voiceRecStop()
        this.holdForReading()
        this.schedule()
        tick()
      }, 500)
    }
    tick()
    this.schedule()
  },

  // The Recorder's START: from here the 10 s count, and a short buzz: "speak now".
  voiceRecStarted(v, ok) {
    if (this.vrec !== v || v.state !== 'starting') return
    if (ok === false) return this.voiceRecFail(v.hash, 'start')
    v.state = 'recording'
    v.started = Date.now()
    this.vibrate()
    this.schedule()
  },

  voiceRecStop() {
    const v = this.vrec
    if (!v || (v.state !== 'starting' && v.state !== 'recording')) return
    if (v.state === 'starting') v.tooShort = true // let go before the Recorder began
    else v.seconds = Math.min(VOICE_MAX_S, (Date.now() - v.started) / 1000)
    v.state = 'stopping'
    if (this.vrecTimer) clearTimeout(this.vrecTimer)
    this.vrecTimer = null
    try { this.recorder.stop() } catch (_) {}
    setTimeout(() => this.voiceRecStopped(v), STOP_GRACE_MS)
    this.schedule()
  },

  voiceRecStopped(v) {
    if (this.vrec !== v || v.stopHandled || (v.state !== 'stopping' && v.state !== 'recording')) return
    if (v.state === 'recording') v.seconds = Math.min(VOICE_MAX_S, (Date.now() - v.started) / 1000) // 10 s reached
    v.stopHandled = true
    if (this.vrecTimer) clearTimeout(this.vrecTimer)
    this.vrecTimer = null
    this.voiceRecCheck(v, 0)
  },

  // The file after STOP. 0.12.1 (22 Dec 2026): a hold of about a second left an empty file
  // and the user saw "Error: empty file" in English: an empty one is read once more a
  // little later (the Recorder may still be writing it), then it is simply too short.
  voiceRecCheck(v, tries) {
    if (this.vrec !== v) return
    const bytes = readData(VOICE_REC)
    if ((!bytes || !bytes.length) && tries < 1) {
      setTimeout(() => this.voiceRecCheck(v, tries + 1), EMPTY_RETRY_MS)
      return
    }
    const length = bytes ? recordingLength(bytes) : null
    if (length) v.seconds = length.seconds // the sound itself, from its packets
    v.size = bytes ? bytes.length : 0
    if (!v.size || v.tooShort || v.seconds < MIN_SECONDS) {
      removeData(VOICE_REC)
      this.note('evVoiceShort')
      if (v.mode === 'tap') {
        v.state = 'error'
        v.error = this.t('recTooShort')
        return this.schedule()
      }
      this.vrec = null
      this.voiceHint = { text: this.t('recTooShort'), until: Date.now() + HINT_MS }
      setTimeout(() => this.schedule(), HINT_MS + 50)
      return this.schedule()
    }
    v.state = 'ready'
    this.note('evVoiceRecorded', [v.size, v.seconds.toFixed(1)])
    if (this.screen === 'voiceReview') this.schedule()
    else this.go('voiceReview')
  },

  voiceRecFail(hash, why) {
    if (this.vrecTimer) clearTimeout(this.vrecTimer)
    this.vrecTimer = null
    // 0.12.1: the reasons the app knows in the app's language; the watch's own texts as they are
    const known = { start: 'recStartFail', 'no file': 'recLost' }
    const error = known[why] ? this.t(known[why]) : this.t('labError', why)
    this.vrec = { hash, mode: 'tap', state: 'error', error, seconds: 0, size: 0 }
    this.note('evVoiceRecFail', [why])
    this.go('voiceReview')
  },

  // The strip's text while "Reply" is held, or a short hint after.
  voiceStripLabel() {
    const v = this.vrec
    if (v && v.hash === this.chatHash && v.mode === 'hold' && RECORDING.includes(v.state)) {
      if (v.state === 'starting') return this.t('recStarting')
      if (v.state === 'stopping') return this.t('labStopping')
      return this.t('recRunning', Math.min(VOICE_MAX_S, Math.floor((Date.now() - v.started) / 1000)))
    }
    if (this.voiceHint && Date.now() < this.voiceHint.until) return this.voiceHint.text
    return null
  },

  // "Voice 9.8 s" (a decimal comma where the language writes one)
  voiceLabel(seconds) {
    return this.t('voiceLabel', this.voiceSeconds(seconds))
  },

  voiceSeconds(seconds) {
    const text = (Number(seconds) || 0).toFixed(1)
    return this.settings.language === 'en' ? text : text.replace('.', ',')
  },

  // ---- the review screen ---------------------------------------------------------------
  voiceReviewRows() {
    const { t } = this
    const p = this.palette()
    const v = this.vrec
    const rows = []
    if (!v) return [{ kind: 'button', id: 'back', label: t('back'), tap: () => this.back() }]
    const who = this.labelFor(v.hash)
    if (RECORDING.includes(v.state)) {
      const s = v.state === 'recording' ? Math.min(VOICE_MAX_S, Math.floor((Date.now() - v.started) / 1000)) : 0
      rows.push(this.paraRow('vrInfo', t('vrRecording', who, s, VOICE_MAX_S), p.text))
      if (v.state !== 'stopping') rows.push({ kind: 'button', id: 'vrStop', label: t('labStop'), primary: true, tap: () => this.voiceRecStop() })
      return rows
    }
    if (v.state === 'error') {
      rows.push(this.paraRow('vrError', v.error || t('labError', '?'), 0xff6b5c))
      rows.push({ kind: 'button', id: 'vrRedo', label: t('vrRedo'), primary: true, tap: () => this.voiceRedo() })
      rows.push({ kind: 'button', id: 'vrCancel', label: t('cancel'), tap: () => this.voiceCancel() })
      return rows
    }
    rows.push(this.paraRow('vrInfo', t('vrInfo', who, this.voiceSeconds(v.seconds), Math.max(1, Math.round(v.size / 1024))), p.text))
    const playing = this.playing && this.playing.key === 'rec'
    rows.push({ kind: 'button', id: 'vrPlay', label: playing ? t('vrStopPlay') : t('vrListen'), tap: () => this.voicePlayRec() })
    rows.push({ kind: 'button', id: 'vrSend', label: t('vrSend'), primary: true, tap: () => this.voiceSend() })
    rows.push({ kind: 'button', id: 'vrRedo', label: t('vrRedo'), tap: () => this.voiceRedo() })
    rows.push({ kind: 'button', id: 'vrCancel', label: t('cancel'), tap: () => this.voiceCancel() })
    return rows
  },

  voiceSend() {
    const v = this.vrec
    if (!v || v.state !== 'ready') return
    const bytes = readData(VOICE_REC)
    if (!bytes) {
      v.state = 'error'
      v.error = this.t('recLost')
      return this.schedule()
    }
    const id = randomId()
    try {
      writeFileSync({ path: voiceFile(id), data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })
    } catch (err) {
      v.state = 'error'
      v.error = this.t('labError', String(err && err.message || err))
      return this.schedule()
    }
    this.voiceStopPlay()
    removeData(VOICE_REC)
    this.vrec = null
    this.voiceOutbox.add(v.hash, { id, seconds: v.seconds, size: bytes.length, label: this.voiceLabel(v.seconds) })
    this.openChat(v.hash)
  },

  // Record again: with the button "Stop" on this screen (no finger held here).
  voiceRedo() {
    const v = this.vrec
    if (!v) return
    this.voiceStopPlay()
    this.withMic(() => this.voiceRecStart(v.hash, 'tap'))
  },

  voiceCancel() {
    const v = this.vrec
    this.voiceStopPlay()
    if (v && RECORDING.includes(v.state)) {
      try { this.recorder.stop() } catch (_) {}
    }
    if (this.vrecTimer) clearTimeout(this.vrecTimer)
    this.vrecTimer = null
    removeData(VOICE_REC)
    this.vrec = null
    if (v && v.hash) this.openChat(v.hash)
    else this.go('main')
  },

  // ---- listening -----------------------------------------------------------------------
  voicePlayRec() {
    if (this.playing && this.playing.key === 'rec') return this.voiceStopPlay()
    this.voicePlay('rec', 'data://' + VOICE_REC)
  },

  // A voice message's bubble tapped: it plays, a second tap stops it.
  voiceToggle(m) {
    if (this.playing && this.playing.key === m.id) return this.voiceStopPlay()
    if (m.gone) {
      this.note('evVoiceGone')
      return this.schedule()
    }
    this.voicePlay(m.id, 'data://' + voiceFile(m.id))
  },

  voicePlay(key, file) {
    const playing = { key }
    this.playing = playing
    this.holdForReading()
    this.playFile(file, (state, arg) => {
      if (this.playing !== playing) return
      // 0.12.1: the watch's volume in the journal (the user found playback very quiet with
      // the system volume at its maximum; the recording itself is quiet, see README)
      if (state === 'playing') {
        let volume = null
        try { volume = this.player.getVolume() } catch (_) {}
        if (typeof volume === 'number' && volume !== this.voiceVolumeNoted) {
          this.voiceVolumeNoted = volume
          this.note('evVoiceVolume', [volume])
        }
      }
      if (state === 'done') this.playing = null
      else if (state === 'fail') {
        this.playing = null
        this.note('evVoicePlayFail', [arg])
      }
      this.schedule()
    })
    this.schedule()
  },

  voiceStopPlay() {
    if (!this.playing) return
    this.playing = null
    try { if (this.player) this.player.stop() } catch (_) {}
    this.schedule()
  },

  // ---- in the chat ---------------------------------------------------------------------
  // A voice message's bubble line: ▶ to play, ■ while it plays.
  voiceBubbleText(m) {
    const playing = this.playing && this.playing.key === m.id
    return (m.gone ? '' : playing ? '■ ' : '▶ ') + m.text
  },

  // Its state under the bubble: the upload in per cent, else as for texts.
  voiceState(m) {
    const progress = this.voiceOutbox ? this.voiceOutbox.progress(m.id) : null
    if (progress && progress.total) return this.t('voiceUploading', Math.floor(progress.sent * 100 / progress.total))
    if (m.gone && m.state !== 'failed') return this.t('state_' + (m.state || 'queued')) + ' · ' + this.t('voiceGone')
    return this.t('state_' + (m.state || 'queued'))
  }
}
