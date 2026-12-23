export const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
const TX = NUS.replace('0001-', '0003-')
const RX = NUS.replace('0001-', '0002-')
const CCCD = '2902'
const NONE = 'не подтверждено'
const WAIT_RX = 'Ожидание записи RX'
const PERMISSIONS = ['device:os.ble']

function bytes(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (value instanceof Uint8Array) return value
  return null
}

function hex(view, sep = '') {
  return Array.from(view, n => ('0' + n.toString(16)).slice(-2)).join(sep)
}

function address(value) {
  const view = bytes(value)
  return view && view.length === 6 ? hex(view, ':') : ''
}

function isNus(value) {
  return typeof value === 'string' && value.toLowerCase().replace(/-/g, '') === NUS.replace(/-/g, '')
}

function initial() {
  return {
    phase: 'idle', note: 'Готово к поиску', permission: NONE, count: 0,
    nearby: [], noAddress: 0, truncated: false, devices: [], selected: 0, link: NONE, profile: NONE, read: NONE,
    pair: NONE, pairStarted: null, pairDrop: '', gatt: 'idle', error: ''
  }
}

// A request return, a native callback and an ATT value are separate observations.
export class Probe {
  constructor(ble, app, changed, clock = { set: setTimeout, clear: clearTimeout }, record = () => {}, journal = null) {
    this.ble = ble
    this.app = app
    this.changed = changed
    this.clock = clock
    this.record = record
    this.journal = journal
    this.state = initial()
    this.epoch = 0
    this.id = null
    this.handle = null
    // 0.8.6 (20 Dec 2026): a profile left by an earlier run that never cleaned up (killed
    // without onDestroy) makes mstBuildProfile return false for the same device until the
    // watch restarts. The app keeps its handle (onProfile) and destroys it before the next
    // build (stale).
    this.stale = null
    this.onProfile = null
    this.timer = null
    this.scanning = false
    this.listeners = false
    this.closed = false
  }

  trace(text) {
    if (this.journal) this.journal.add(text)
  }

  invoke(name, args = [], owner = this.ble) {
    const track = owner === this.ble && !['mstStartScan', 'mstStopScan'].includes(name)
    if (track) {
      this.trace('Вызов ' + name)
      this.record('Вызов ' + name, true)
    }
    if (!owner || typeof owner[name] !== 'function') throw Error('unavailable · ' + name)
    try {
      const result = owner[name](...args)
      if (track) this.trace(name + ' → ' + (result === undefined ? 'void' : String(result)))
      return result
    } catch (err) {
      if (track) this.trace(name + ' · исключение ' + String(err))
      throw Error(name + ' · ' + String(err))
    }
  }

  guarded(label, action) {
    return (...args) => {
      try { return action(...args) }
      catch (err) {
        if (!this.closed) this.error(label + ' · ' + String(err))
      }
    }
  }

  accepted(name, ...args) {
    const last = args.length - 1
    if (typeof args[last] === 'function') {
      args[last] = this.guarded(name + ' callback', args[last])
    }
    const result = this.invoke(name, args)
    if (result !== true) throw Error(name + ' → ' + String(result))
  }

  error(err) {
    this.state.error = String(err && err.message || err).slice(0, 300)
    this.trace('Ошибка · ' + this.state.error)
    this.record('Ошибка: ' + this.state.error, false)
    this.changed()
  }

  cancelTimer() {
    if (this.timer !== null) this.clock.clear(this.timer)
    this.timer = null
  }

  deadline(ms, callback) {
    this.cancelTimer()
    const epoch = this.epoch
    this.timer = this.clock.set(this.guarded('Таймер BLE', () => {
      if (this.epoch === epoch && !this.closed) callback()
    }), ms)
  }

  scan() {
    if (this.closed || !['idle', 'results'].includes(this.state.phase)) return
    if (this.journal) this.journal.startTime = null
    const epoch = ++this.epoch
    this.state = initial()
    this.state.phase = 'permission'
    this.state.note = 'Проверка доступа'
    const active = () => this.epoch === epoch && this.state.phase === 'permission'
    const start = () => { if (active()) this.startScan(epoch) }
    const denied = msg => {
      if (!active()) return
      this.cancelTimer()
      this.state.phase = 'idle'
      this.state.note = msg
      this.changed()
    }
    this.changed()
    let code
    try {
      code = this.invoke('queryPermission', [{ permissions: PERMISSIONS }], this.app)[0]
      this.state.permission = 'query → ' + code
    } catch (err) {
      this.state.permission = String(err.message || err)
    }
    // Some firmware reports the manifest permission as unknown. Probe the actual API.
    if (code !== 0) return start()
    try {
      this.deadline(30000, () => denied('Нет ответа на запрос доступа'))
      const result = this.invoke('requestPermission', [{
        permissions: PERMISSIONS,
        callback: this.guarded('requestPermission callback', codes => {
          if (!active()) return
          this.state.permission = 'callback → ' + String(codes)
          if (codes && codes[0] === 2) start()
          else denied('unavailable · доступ BLE')
        })
      }], this.app)
      if (!active()) return
      this.state.permission += ' / request → ' + result
      if (result === 2) start()
      else if (result !== 0) denied('unavailable · доступ BLE')
      else this.changed()
    } catch (err) { denied(String(err.message || err)) }
  }

  startScan(epoch) {
    this.cancelTimer()
    this.state.phase = 'scan'
    this.state.note = 'Поиск · 15 с'
    try {
      if (typeof this.ble.mstStopScan !== 'function') throw Error('unavailable · mstStopScan')
      this.accepted('mstStartScan', packet => {
        if (this.epoch !== epoch || this.state.phase !== 'scan') return
        this.advertisement(packet)
      })
      this.scanning = true
      this.deadline(15000, () => this.stopScan())
    } catch (err) {
      this.state.phase = 'results'
      this.state.note = 'Поиск не начался'
      this.error(err)
    }
    this.changed()
  }

  advertisement(packet) {
    if (!packet) return
    const s = this.state
    s.count++
    const mac = address(packet.dev_addr)
    if (!mac) {
      s.noAddress++
      this.changed()
      return
    }
    const name = typeof packet.dev_name === 'string' ? packet.dev_name.trim() : ''
    const uuids = Array.isArray(packet.service_uuid_array) ? packet.service_uuid_array.filter(x => typeof x === 'string') : []
    const data = Array.isArray(packet.service_data_array) ? packet.service_data_array : []
    const named = /^RNode(?:\s|$)/i.test(name)
    const nus = uuids.some(isNus) || data.some(x => x && isNus(x.uuid))
    let dev = s.nearby.find(item => item.mac === mac)
    if (!dev) {
      // Keep space for targets even when the non-target sample is full.
      if (!named && !nus && s.nearby.length - s.devices.length >= 40 ||
          (named || nus) && s.devices.length >= 24) {
        s.truncated = true
        this.changed()
        return
      }
      dev = { mac, addr: new Uint8Array(bytes(packet.dev_addr)).buffer, name: '', uuids: [], data: [], count: 0 }
      s.nearby.push(dev)
    }
    dev.named = dev.named || named
    dev.nus = dev.nus || nus
    if ((named || nus) && !s.devices.includes(dev)) {
      if (s.devices.length < 24) s.devices.push(dev)
      else s.truncated = true
    }
    dev.count++
    if (name) dev.name = name
    if (typeof packet.rssi === 'number') dev.rssi = packet.rssi
    for (const uuid of uuids) {
      if (!dev.uuids.includes(uuid) && dev.uuids.length < 16) dev.uuids.push(uuid)
    }
    for (const entry of data) {
      if (!entry || typeof entry.uuid !== 'string' || !bytes(entry.service_data)) continue
      const payload = hex(bytes(entry.service_data).subarray(0, 32))
      const line = entry.uuid + ' ' + payload + (entry.service_data.byteLength > 32 ? '…' : '')
      if (!dev.data.includes(line) && dev.data.length < 8) dev.data.push(line)
    }
    this.changed()
  }

  stopScan() {
    this.cancelTimer()
    if (this.scanning) {
      try { this.accepted('mstStopScan'); this.scanning = false }
      catch (err) {
        this.state.note = 'Повторите остановку'
        this.error(err)
        return false
      }
    }
    this.state.phase = 'results'
    this.state.note = 'Поиск завершён'
    this.changed()
    return true
  }

  select(index) {
    const s = this.state
    if (!['scan', 'results'].includes(s.phase) || !s.devices[index] || s.selected === index) return
    s.selected = index
    s.link = s.profile = s.read = s.pair = NONE
    delete s.nus
    s.pairStarted = null
    s.pairDrop = ''
    s.error = ''
    this.changed()
  }

  connect() {
    const s = this.state
    const dev = s.devices[s.selected]
    if (this.closed || !dev || !['scan', 'results'].includes(s.phase)) return
    if (!address(dev.addr)) return this.error('mstConnect · неверный адрес BLE')
    if (this.scanning && !this.stopScan()) return
    if (this.journal) this.journal.start(dev.name || 'Nordic UART')
    const epoch = ++this.epoch
    s.link = s.profile = s.read = s.pair = NONE
    delete s.nus
    s.pairStarted = null
    s.pairDrop = ''
    s.error = ''
    s.gatt = 'idle'
    s.phase = 'connecting'
    s.note = 'Ожидание соединения'
    this.deadline(15000, () => this.end('Тайм-аут соединения'))
    try {
      if (typeof this.ble.mstDisconnect !== 'function') throw Error('unavailable · mstDisconnect')
      this.accepted('mstConnect', dev.addr, result => {
        if (!result) {
          if (!this.closed && this.epoch === epoch) this.error('mstConnect callback · пустой результат')
          return
        }
        const { connected, connect_id: id } = result
        if (epoch !== this.epoch || this.closed) {
          if (connected === 0 && Number.isInteger(id) && id >= 0 && this.id !== id) {
            try { this.invoke('mstDisconnect', [id]) } catch (_) {}
          }
          return
        }
        const remote = address(result.dev_addr)
        if (remote && remote !== dev.mac) return
        if (this.id !== null && typeof id === 'number' && id !== this.id) return
        this.trace('callback connected=' + connected + ', id=' + id)
        if (connected === 0 && (!Number.isInteger(id) || id < 0)) {
          this.error('mstConnect callback · неверный connect_id: ' + id)
          return
        }
        if (connected === 0 && s.phase === 'connecting') {
          this.cancelTimer()
          this.id = id
          s.phase = 'connected'
          s.note = 'Соединено'
          s.link = 'observed · connected=0, id=' + id + (remote ? ', ' + remote : '')
          // The native BLE callback only records the link. GATT is user-initiated.
          this.record('connected=0, id=' + id, false)
        } else if (connected === 2 || connected === 1) {
          if (s.gatt === 'subscribing') {
            s.read = 'Разрыв до ответа TX CCCD'
            this.trace(s.read + ' · уведомлений ' + s.nus.count)
          }
          s.link = 'observed · connected=' + connected + (typeof id === 'number' ? ', id=' + id : '')
          this.id = null
          if (connected === 2 && s.pairStarted !== null) {
            const elapsed = Math.max(0, Date.now() - s.pairStarted)
            s.pairDrop = 'connected=2, через ' + elapsed + ' мс после запроса'
          }
          this.record(s.pairDrop ? s.pair + ' / ' + s.pairDrop : 'connected=' + connected, false)
          this.cancelTimer()
          ++this.epoch
          s.note = connected === 2 ? 'Связь закрыта' : 'Подключение отклонено'
          if (this.listeners || this.handle !== null) {
            s.phase = 'cleanup'
            this.deadline(0, () => this.end(s.note))
          } else {
            s.phase = 'results'
          }
        } else if (s.phase === 'connecting') {
          s.link = 'callback · connected=' + connected + ', id=' + id
        }
        this.changed()
      })
    } catch (err) {
      this.end('Ошибка подключения')
      this.error(err)
    }
    this.changed()
  }

  pair() {
    if (this.closed || this.state.phase !== 'connected' || ['preparing','reading'].includes(this.state.gatt)) return
    if (this.state.pairStarted !== null) return
    this.state.pairStarted = Date.now()
    let accepted = false
    try {
      const reply = this.invoke('mstPair', [this.id])
      accepted = reply === true
      this.state.pair = 'observed · mstPair → ' + String(reply)
      if (reply !== true) this.error(this.state.pair)
      else this.record('mstPair → true', false)
    } catch (err) {
      this.state.pair = String(err.message || err)
      this.error(err)
    }
    if (this.state.pairDrop) this.record(this.state.pair + ' / ' + this.state.pairDrop, false)
    this.changed()
    return accepted
  }

  end(note) {
    if (['connecting','connected','cleanup'].includes(this.state.phase)) this.trace(note)
    ++this.epoch
    this.cancelTimer()
    if (this.state.nus && this.state.nus.write === WAIT_RX) this.state.nus.write = 'Связь закрыта до ответа'
    const cleanup = (name, args, expectsTrue) => {
      try {
        if (expectsTrue) this.accepted(name, ...args)
        else this.invoke(name, args)
        return true
      } catch (err) { this.state.error = String(err.message || err); return false }
    }
    if (this.listeners) cleanup('mstOffAllCb', [])
    const had = this.handle !== null
    if (had) cleanup('mstDestroyProfileInstance', [this.handle])
    this.handle = null
    if (had && this.onProfile) { try { this.onProfile(null) } catch (_) {} }
    this.listeners = false
    if (this.scanning && cleanup('mstStopScan', [], true)) this.scanning = false
    if (this.id !== null && cleanup('mstDisconnect', [this.id], true)) this.id = null
    this.state.phase = (this.id !== null || this.scanning) ? 'cleanup' : 'results'
    this.state.note = note
    if (!this.closed) this.changed()
  }

  close() {
    this.closed = true
    this.end('Выход')
  }
}

function nusProfile(id, dev, pair, includeRx) {
  const descriptor = { uuid: CCCD, permission: 32 }
  const tx = { uuid: TX, permission: 32, desc: 1, len: 1, list: [descriptor] }
  const characteristics = [tx]
  if (includeRx) characteristics.push({ uuid: RX, permission: 32, desc: 0, len: 0 })
  const service = { uuid: NUS, permission: 0, len1: characteristics.length, len2: characteristics.length, list: characteristics }
  return {
    pair, id, profile: dev.name || 'undefined', dev: dev.addr,
    len: 1, list: [{ uuid: true, size: 1, len: 1, list: [service] }]
  }
}

export class NusProbe extends Probe {
  pairBeforeProfile() {
    const s = this.state
    if (this.closed || s.phase !== 'connected' || s.gatt !== 'idle') return
    s.nus = { mode: 'C · mstPair', count: 0 }
    this.trace('Режим C · сначала Pair')
    s.gatt = 'pair-request'
    const accepted = this.pair()
    if (s.phase === 'connected' && !accepted) s.gatt = 'pair-error'
    this.changed()
  }

  // Some bindings return void for registration/writes. Their callback carries the result.
  submit(name, ...args) {
    const reply = this.invoke(name, args)
    if (reply !== undefined && reply !== true) throw Error(name + ' → ' + String(reply))
  }

  listen(name, fn) {
    const epoch = this.epoch
    this.submit(name, this.guarded(name, (...args) => {
      if (!this.closed && this.epoch === epoch && this.state.phase === 'connected') fn(...args)
    }))
  }

  fail(field, err) {
    this.cancelTimer()
    this.state.gatt = 'failed'
    this.state[field] = String(err.message || err)
    this.error(err)
  }

  buildProfile(pair, includeRx = false) {
    const s = this.state
    const afterPair = s.gatt === 'pair-request' && pair === false
    if (this.closed || s.phase !== 'connected' || (s.gatt !== 'idle' && !afterPair) || typeof pair !== 'boolean') return
    const dev = s.devices[s.selected]
    if (!dev || !address(dev.addr) || !Number.isInteger(this.id) || this.id < 0) {
      return this.error('mstBuildProfile · нет соединения или адреса')
    }
    const profile = nusProfile(this.id, dev, pair, includeRx)
    if (!afterPair) s.nus = { mode: pair ? 'B · pair=true' : 'A · pair=false', count: 0 }
    if (includeRx) {
      s.nus.mode = 'D · TX + RX'
      s.nus.write = 'Готов к записи'
    }
    this.trace(s.nus.mode + ' · профиль NUS')
    s.gatt = 'registering'
    s.profile = 'Ожидание prepare'
    try {
      for (const name of ['mstOffAllCb', 'mstDestroyProfileInstance', 'mstBuildProfile']) {
        if (typeof this.ble[name] !== 'function') throw Error('unavailable · ' + name)
      }
      if (Number.isInteger(this.stale) && this.stale > 0) {
        const old = this.stale
        this.stale = null
        try { this.invoke('mstDestroyProfileInstance', [old]) } catch (_) {}
        this.trace('Старый профиль ' + old + ' удалён')
        if (this.onProfile) { try { this.onProfile(null) } catch (_) {} }
      }
      this.listen('mstOnPrepare', (first, status) => {
        if (s.gatt !== 'preparing') return
        const handle = typeof first === 'object' && first !== null ? first.profile : first
        if (typeof first === 'object' && first !== null) status = first.status
        this.trace('prepare status=' + status + ', p=' + handle)
        this.cancelTimer()
        if (status !== 0 || !Number.isInteger(handle) || handle <= 0) {
          return this.fail('profile', Error('mstOnPrepare · status=' + status + ', profile=' + handle))
        }
        this.handle = handle
        if (this.onProfile) { try { this.onProfile(handle) } catch (_) {} }
        s.gatt = 'ready'
        s.profile = 'prepare=0, p=' + handle
        this.record(s.profile, false)
        this.changed()
      })
      this.listeners = true
      this.deadline(50, () => {
        s.gatt = 'preparing'
        this.deadline(60000, () => {
          s.profile = 'prepare · тайм-аут'
          this.trace(s.profile)
          this.record(s.profile, false)
          this.changed()
        })
        try { this.submit('mstBuildProfile', profile) }
        catch (err) { this.fail('profile', err) }
      })
    } catch (err) { this.fail('profile', err) }
    this.changed()
  }

  subscribe() {
    const s = this.state
    if (this.closed || s.phase !== 'connected' || s.gatt !== 'ready' || this.handle === null) return
    this.trace('Нажата Подписка TX')
    s.gatt = 'registering-tx'
    const matchesTx = (handle, uuid) => handle === this.handle && String(uuid).toLowerCase() === TX
    try {
      this.listen('mstOnDescWriteComplete', (first, uuid, descriptor, status) => {
        if (s.gatt !== 'subscribing') return
        let handle = first
        if (first && typeof first === 'object') {
          handle = first.profile
          uuid = first.chara
          descriptor = first.desc
          status = first.status
        }
        const target = matchesTx(handle, uuid) && ['2902', '0x2902', '00002902-0000-1000-8000-00805f9b34fb'].includes(String(descriptor).toLowerCase())
        this.trace((target ? 'Ответ TX CCCD' : 'Другой дескриптор') + ' · status=' + status + ', p=' + handle)
        if (!target) return
        this.cancelTimer()
        if (status !== 0) return this.fail('read', Error('TX CCCD · status=' + status))
        s.gatt = 'subscribed'
        s.read = 'TX CCCD · status=0'
        this.record(s.read, false)
        this.changed()
      })
      this.listen('mstOnCharaNotification', (first, uuid, data, length) => {
        let handle = first
        if (first && typeof first === 'object') {
          handle = first.profile
          uuid = first.uuid
          data = first.data
          length = first.length
        }
        if (!['subscribing','subscribed'].includes(s.gatt) || !matchesTx(handle, uuid)) return
        const payload = bytes(data)
        if (!payload || !payload.length || (length !== undefined && length !== payload.length)) return
        s.nus.count++
        if (s.nus.count === 1) this.trace('Первое уведомление TX · байт ' + payload.length)
        // Optional hook for the user app; the diagnostic app only counts notifications.
        if (typeof this.onData === 'function') this.onData(Uint8Array.from(payload))
        this.changed()
      })
      s.gatt = 'subscribing'
      s.read = 'Ожидание TX CCCD'
      this.deadline(60000, () => {
        s.read = 'TX CCCD · тайм-аут'
        this.trace(s.read)
        this.record(s.read, false)
        this.changed()
      })
      this.submit('mstWriteDescriptor', this.handle, TX, CCCD, new Uint8Array([1, 0]).buffer, 2)
    } catch (err) { this.fail('read', err) }
    this.changed()
  }

  // The diagnostic app allows exactly one RX write per profile (button "Записать в RX").
  writeDetect() {
    const s = this.state
    if (!s.nus || s.nus.write !== 'Готов к записи') return
    // RNode KISS DETECT inquiry. Completion here measures the GATT write.
    this.send([0xc0, 0x08, 0x73, 0xc0])
  }

  // RX write after subscription on a profile built with RX. One write at a time; the
  // outcome goes to state.nus.write and, for the user app, to onWrite(status)
  // (0 = Write Response received, -1 = timeout or local error). Returns true if sent.
  // many (0.11.2): also while earlier writes wait for their completion; the completions are
  // counted in order (they carry no id), the timeout covers the oldest one and, when it
  // fires, ends them all with one -1. (22 Dec: Zepp drops a Write Request given while
  // another is pending, so the link no longer does that with requests.)
  // command (0.11.4): a Write Command (mstWriteCharacteristicWithoutResponse, not in the
  // Zepp docs; the easy-ble library calls it): counted, it waits for a completion as a
  // request does; not counted, nothing is waited for. Its native reply is kept in
  // commandReplies, completions nobody waits for are counted in strays (the lab's test).
  send(bytes, many = false, command = false, counted = true) {
    const s = this.state
    if (this.flyingEpoch !== this.epoch) {
      this.flying = 0
      this.flyingEpoch = this.epoch
    }
    if (this.closed || s.phase !== 'connected' || s.gatt !== 'subscribed' || !s.nus ||
        s.nus.write === undefined || (counted && this.flying && !many) || this.handle === null) return false
    const name = command ? 'mstWriteCharacteristicWithoutResponse' : 'mstWriteCharacteristic'
    let counting = false
    try {
      if (command && typeof this.ble[name] !== 'function') throw Error('unavailable · ' + name)
      this.listenWrites()
      if (counted) {
        s.nus.write = WAIT_RX
        this.flying++
        counting = true
        this.writeMany = many || command
        if (this.flying === 1) this.deadline(10000, () => this.writeDone(-1, 'RX · тайм-аут'))
      }
      const frame = Uint8Array.from(bytes)
      const reply = this.invoke(name, [this.handle, RX, frame.buffer, frame.length])
      if (command) {
        this.commandReplies = this.commandReplies || []
        const text = reply === undefined ? 'undefined' : String(reply)
        if (!this.commandReplies.includes(text) && this.commandReplies.length < 4) this.commandReplies.push(text)
        // false or a negative code (easy-ble's BX_CORE codes: -4 busy, ...) is a refusal
        if (reply === false || (typeof reply === 'number' && reply < 0)) throw Error(name + ' → ' + text)
      } else if (reply !== undefined && reply !== true) throw Error(name + ' → ' + String(reply))
    } catch (err) {
      // the call failed here: the caller sees false (and no onWrite for this write); the
      // writes before it are still on their way
      if (counting) this.flying--
      if (!this.flying) this.cancelTimer()
      const result = String(err.message || err)
      s.nus.write = this.flying ? WAIT_RX : result
      this.trace(result)
      this.record(result, false)
      this.changed()
      return false
    }
    if (!many && !command) this.changed()
    return true
  }

  // One completion listener per connection (0.11.4; it was set again before each write).
  listenWrites() {
    if (this.writeListener === this.epoch) return
    this.listen('mstOnCharaWriteComplete', (first, uuid, status) => {
      const handle = typeof first === 'object' && first !== null ? first.profile : first
      if (first && typeof first === 'object') {
        uuid = first.uuid || first.chara
        status = first.status
      }
      if (handle !== this.handle || String(uuid).toLowerCase() !== RX) return
      this.writeDone(status, status === 0 ? 'Запись RX подтверждена' : 'RX · status=' + String(status))
    })
    this.writeListener = this.epoch
  }

  // A completion (or the timeout, -1): the oldest write in flight is done; with an error all
  // of them are. One nobody waits for (a Write Command's, a late one) only counts as a stray.
  writeDone(status, result) {
    const s = this.state
    if (!this.flying || s.phase !== 'connected' || !s.nus || s.nus.write !== WAIT_RX) {
      if (status !== -1) this.strays = (this.strays || 0) + 1
      return
    }
    this.flying = status === 0 ? this.flying - 1 : 0
    if (this.flying) this.deadline(10000, () => this.writeDone(-1, 'RX · тайм-аут'))
    else this.cancelTimer()
    s.nus.write = this.flying ? WAIT_RX : result
    if (!this.writeMany || status !== 0) {
      this.trace(status === 0 || status === -1 ? result : 'Ответ RX · status=' + status)
      this.record(result, false)
    }
    if (typeof this.onWrite === 'function') this.onWrite(status)
    this.changed()
  }

  // 0.11.4: the writes in flight will not be answered any more (the node gave up the
  // transfer): nothing waits for them; a late completion is a stray.
  forgetWrites() {
    if (!this.flying) return
    this.flying = 0
    this.cancelTimer()
    if (this.state.nus) this.state.nus.write = 'RX · сброшено'
  }

  // 0.11.4: whether this watch has the Write Command call at all
  canCommand() {
    return !!this.ble && typeof this.ble.mstWriteCharacteristicWithoutResponse === 'function'
  }
}
