import * as app from '@zos/app'
import { readFileSync, writeFileSync } from '@zos/fs'
import * as ui from '@zos/ui'
import * as display from '@zos/display'
import { BleJournal } from './ble-journal.mjs'

// The Bip 6 firmware draws the application title and clock over the top of the page.
const X = 24, W = 342
const GREEN = 0x69ff76, TEXT = 0xc7ffce, DIM = 0x8fc89b, LINE = 0x32633b
const FOOT = 367
const PER_PAGE = 3
const STEP_FILE = 'last-ble-step.txt'
const JOURNAL_FILE = 'ble-session.json'
// Maximum page timeout supported by Zepp OS, in milliseconds.
const MAX_BRIGHT_TIME = 2147483000

function short(value, length) {
  const str = String(value)
  return str.length <= length ? str : str.slice(0, length - 1) + '…'
}

function reason(dev) {
  if (dev.named && dev.nus) return 'Имя RNode и UUID NUS'
  if (dev.named) return 'Совпало имя RNode'
  if (dev.nus) return 'Совпал UUID Nordic UART'
  return 'Имя RNode и NUS не обнаружены'
}

function signal(dev) {
  return typeof dev.rssi === 'number' ? dev.rssi + ' dBm' : 'RSSI неизвестен'
}

// Split at word boundaries when possible, including long unbroken UUIDs and hex.
function wrap(value, width = 27) {
  let str = String(value)
  const parts = []
  while (str.length > width) {
    const space = str.lastIndexOf(' ', width)
    const cut = space > width / 2 ? space : width
    parts.push(str.slice(0, cut))
    str = str.slice(cut).trimStart()
  }
  parts.push(str)
  return parts
}

function reports(s, peer, lastStep, experimental, displayErrors) {
  const groups = peer ? [
    ['Реклама', [
      ['Имя', peer.name || 'Имя не передано'], ['Адрес', peer.mac],
      ['Последний RSSI', signal(peer)], ['Пакетов', peer.count], ['Фильтр', reason(peer)]
    ]],
    ['Сервисы в рекламе', peer.uuids.length ? peer.uuids.map((u,i) => ['UUID ' + (i+1), u]) : [['UUID', 'Не наблюдались']]],
    ['Данные сервисов', peer.data.length ? peer.data.map((v,i) => ['Запись ' + (i+1), v]) : [['Service data', 'Не наблюдались']]]
  ] : [
    ['Последний шаг BLE', [['Этап', lastStep || 'Пока нет записи']]],
    ['Сканирование', [
      ['Результат', s.note], ['Разрешение BLE', s.permission],
      ['Пакеты без адреса', s.noAddress], ['Список адресов', s.truncated ? 'Достигнут лимит записей' : 'Все полученные адреса учтены']
    ]],
    ['Соединение', [['Последний callback', s.link], ['Профиль Nordic UART', experimental ? s.profile : 'Проверка отключена в 0.2.2: перезапуск Bip 6']]],
    ...(experimental && s.pairStarted === null ? [] : [['Сопряжение', [['Запрос pair', s.pair], ['Разрыв после запроса', s.pairDrop || 'не наблюдался'], ['Статус pairing / bond', 'unavailable · нет метода SDK'], ['Все GATT-сервисы', 'unavailable · нет перечисления']]]])
  ]
  if (!peer && s.nus) {
    groups.splice(1, 0, ['Nordic UART', [
      ['Режим', s.nus.mode], ['Подготовка', s.profile], ['Подписка TX', s.read],
      ['Уведомлений TX', s.nus.count], ...(s.nus.write ? [['Запись RX', s.nus.write]] : [])
    ]])
  }
  if (!peer && s.error) groups.unshift(['Ошибка API', [['Операция', s.error]]])
  if (!peer && displayErrors.length) groups.push(['Экран', displayErrors.map(err => ['Настройка экрана', err])])
  const pages = []
  for (const [title, fields] of groups) {
    let lines = []
    for (const [key, val] of fields) {
      const parts = wrap(val)
      while (parts.length) {
        if (lines.length > 4) { pages.push({title, lines}); lines = [] }
        lines.push({text:key, small:true})
        for (const text of parts.splice(0, 6 - lines.length)) lines.push({text})
      }
    }
    if (lines.length) pages.push({title, lines})
  }
  return pages
}

export const probePage = {
  keepScreenOn() {
    this.displayErrors = []
    this.displayResets = []
    const settings = [
      ['setPageBrightTime', {brightTime: MAX_BRIGHT_TIME}, 'resetPageBrightTime'],
      ['pauseDropWristScreenOff', {duration: 0}, 'resetDropWristScreenOff'],
      ['pausePalmScreenOff', {duration: 0}, 'resetPalmScreenOff']
    ]
    for (const [name, options, reset] of settings) {
      try {
        const result = display[name](options)
        if (result === 0) this.displayResets.push(reset)
        else this.displayErrors.push(name + ' → ' + String(result))
      } catch (err) { this.displayErrors.push(name + ' · ' + String(err)) }
    }
  },

  build() {
    this.keepScreenOn()
    this.screen = 'home'
    this.slots = {}
    this.timer = null
    this.tapTimer = null
    this.faultWidget = null
    this.offset = 0
    this.detail = 0
    this.peer = null
    let ble = {}
    this.loadError = ''
    try { ble = require('@zos/ble') || {} }
    catch (err) { this.loadError = 'unavailable · @zos/ble · ' + String(err.message || err) }
    this.lastStep = ''
    this.pendingStep = ''
    this.journalPage = null
    this.journalSaveError = false
    let saved = ''
    try { saved = readFileSync({path: JOURNAL_FILE, options:{encoding:'utf8'}}) } catch (_) {}
    this.journal = new BleJournal(saved)
    try {
      this.lastStep = readFileSync({path: STEP_FILE, options: {encoding: 'utf8'}}) || ''
    } catch (_) {}
    this.probe = this.makeProbe(ble, app, () => this.schedule(), undefined, (step, immediate) => {
      const trial = this.probe && this.probe.state.nus
      this.pendingStep = trial ? trial.mode + ' / ' + step : step
      if (immediate) {
        this.saveStep()
        this.saveJournal()
      }
    }, this.journal)
    if (this.loadError) {
      this.probe.state.note = 'Модуль BLE недоступен'
      this.probe.state.error = this.loadError
    }
    this.paint()
  },

  saveStep() {
    if (!this.pendingStep) return
    const step = this.pendingStep
    this.pendingStep = ''
    try {
      writeFileSync({path: STEP_FILE, data: step, options: {encoding: 'utf8'}})
      this.lastStep = step
    } catch (_) { this.lastStep = step + ' (только в памяти)' }
  },

  saveJournal() {
    if (!this.journal || !this.journal.dirty) return
    try {
      writeFileSync({path:JOURNAL_FILE, data:this.journal.serialize(), options:{encoding:'utf8'}})
      this.journal.dirty = false
      this.journalSaveError = false
    } catch (_) { this.journalSaveError = true }
  },

  schedule() {
    if (this.timer !== null) return
    this.timer = setTimeout(() => { this.timer = null; this.paint() }, 180)
  },

  // Reuse unchanged native widgets during scans. Only text values change per packet.
  put(key, kind, style, text, onTap) {
    const shape = JSON.stringify(style)
    let slot = this.slots[key]
    if (slot && slot.shape !== shape) { ui.deleteWidget(slot.widget); slot = null }
    if (!slot) {
      const options = text === undefined ? style : { ...style, text }
      slot = { widget: ui.createWidget(kind, options), shape, text }
      this.slots[key] = slot
      if (onTap) slot.widget.addEventListener(ui.event.CLICK_UP, () => {
        if (this.tapTimer !== null || this.probe.closed) return
        const action = slot.tap
        const caption = slot.text
        this.tapTimer = setTimeout(() => {
          this.tapTimer = null
          if (this.probe.closed || this.slots[key] !== slot || slot.text !== caption) return
          try { action() }
          catch (err) { this.probe.error(caption + ' · ' + String(err)); this.paint() }
        }, 0)
      })
    } else if (slot.text !== text) {
      slot.widget.setProperty(ui.prop.TEXT, text)
      slot.text = text
    }
    slot.tap = onTap
    slot.used = true
  },

  text(id, x, y, w, h, value, size, color = TEXT, align = ui.align.LEFT, tap) {
    this.put(id, ui.widget.TEXT, {x, y, w, h, color, text_size:size, align_h:align, align_v:ui.align.CENTER_V}, String(value), tap)
  },

  rect(id, x, y, w, h, color) {
    this.put(id, ui.widget.FILL_RECT, {x, y, w, h, radius:0, color})
  },

  button(id, x, y, w, label, tap, primary = false) {
    const h = 47
    this.rect(id + '_bg', x, y, w, h, primary ? GREEN : 0x15341c)
    this.text(id + '_label', x,y,w,h,label,20,primary ? 0x071a09 : GREEN,ui.align.CENTER_H,tap)
  },

  go(screen) {
    this.screen = screen
    // Reset between screens so the background always precedes the touchable text.
    for (const key of Object.keys(this.slots)) ui.deleteWidget(this.slots[key].widget)
    this.slots = {}
    this.paint()
  },

  openReport(peer) {
    this.peer = peer
    this.detail = 0
    this.go('report')
  },

  paint() {
    if (this.probe.closed || this.faultWidget) return
    try { this.draw() }
    catch (err) {
      const error = 'Экран ' + this.screen + ' · ' + String(err)
      this.pendingStep = error
      this.saveStep()
      // If the normal renderer itself failed, use independent native widgets.
      try {
        ui.createWidget(ui.widget.FILL_RECT, {x:0,y:80,w:390,h:370,color:0x000000})
        this.faultWidget = ui.createWidget(ui.widget.TEXT, {
          x:X,y:95,w:W,h:280,text:['Ошибка интерфейса', ...wrap(error).slice(0,6)].join('\n'),
          text_size:20,color:GREEN
        })
      } catch (_) {}
    }
  },

  draw() {
    this.saveStep()
    this.saveJournal()
    Object.values(this.slots).forEach(slot => { slot.used = false })
    this.rect('background',0,80,390,370,0x000000)
    if (this.screen === 'home') this.home()
    if (this.screen === 'gatt') this.gatt()
    if (this.screen === 'nearby') this.nearby()
    if (this.screen === 'peer') this.peerView()
    if (this.screen === 'report') this.report()
    if (this.screen === 'journal') this.showJournal()
    for (const key of Object.keys(this.slots)) {
      if (!this.slots[key].used) {
        ui.deleteWidget(this.slots[key].widget)
        delete this.slots[key]
      }
    }
  },

  header(label, title) {
    this.text('context', X,82,W,26,label,18,DIM)
    this.text('headline', X,108,W,46,short(title,23),31,GREEN)
    this.rect('rule', X,158,W,2,LINE)
  },

  home() {
    const s = this.probe.state
    const dev = s.devices[s.selected]
    const scanning = s.phase === 'scan'
    const connected = s.phase === 'connected'
    const initial = s.phase === 'idle' && s.note === 'Готово к поиску'
    const finished = s.phase === 'results' && s.note === 'Поиск завершён'
    let title = s.note
    if (scanning && !s.error) title = 'Поиск устройств'
    if (finished) title = dev ? 'Есть совпадение' : 'Совпадений нет'
    if (initial) title = 'Поиск RNode'
    this.header(scanning ? 'BLE / ПОИСК ДО 15 С' : 'BLE / ДИАГНОСТИКА', title)
    const stats = [
      ['Пакеты', s.count], [s.truncated ? 'В списке' : 'Адреса', s.nearby.length], ['Кандидаты', s.devices.length]
    ]
    stats.forEach(([key,val],i) => {
      const x = X + i * 116
      this.text('n'+i,x,169,108,44,val,35,i === 2 ? GREEN : TEXT)
      this.text('k'+i,x,213,108,28,key,18,DIM)
    })
    let line1, line2
    if (s.error) {
      line1 = 'Ошибка BLE · см. «Отчёт»'
      line2 = s.error
    } else if (dev) {
      line1 = (dev.name || 'Nordic UART') + '   ' + signal(dev)
      line2 = connected ? 'BLE id ' + this.probe.id : s.pairDrop || reason(dev)
    } else if (s.noAddress && !s.nearby.length) {
      line1 = 'Пакетов без адреса: ' + s.noAddress
      line2 = 'Подключение требует адреса'
    } else if (s.truncated || s.noAddress) {
      line1 = 'Нет совпадений среди адресов'
      line2 = s.truncated ? 'Лимит списка · см. отчёт' : 'Без адреса: ' + s.noAddress + ' пак.'
    } else if (s.count) {
      line1 = 'В рекламе нет имени RNode'
      line2 = 'или UUID Nordic UART'
    } else if (finished) {
      line1 = 'Часы не получили рекламу BLE'
      line2 = 'Проверьте питание и BLE узла'
    } else {
      line1 = 'Фильтр: имя RNode или UUID NUS'
      line2 = scanning ? 'Ожидание первого пакета…' : 'Длительность поиска: 15 секунд'
    }
    this.text('l1',X,248,W,27,short(line1,30),20,TEXT)
    this.text('l2',X,276,W,27,short(line2,32),19,DIM)
    const busy = ['connecting','permission','cleanup','connected'].includes(s.phase)
    const canConnect = dev && ['scan','results'].includes(s.phase)
    if (!this.loadError) {
      const scanAction = () => {
        if (scanning) this.probe.stopScan()
        else if (busy) this.probe.end('Сеанс завершён')
        else { this.offset = 0; this.probe.scan() }
        this.paint()
      }
      const action = scanning ? 'Стоп' : connected ? 'Отключить' : s.phase === 'cleanup' ? 'Завершить' : busy ? 'Отменить' : initial ? 'Начать поиск' : 'Новый поиск'
      if (canConnect || connected) {
        this.button('main',X,310,165,canConnect ? 'Подключить' : 'Проверки',() => { if (canConnect) { this.probe.connect(); this.paint() } else this.go('gatt') },true)
        this.button('stop',201,310,165,action,scanAction)
      } else this.button('main',X,310,W,action,scanAction,true)
    }
    this.button('near',X,FOOT,165,'Устройства',() => { this.offset=0; this.go('nearby') })
    this.button('info',201,FOOT,165,'Отчёт',() => this.openReport(null))
  },

  gatt() {
    const s = this.probe.state
    const connected = s.phase === 'connected'
    this.header('BLE / СОПРЯЖЕНИЕ', s.note)
    this.text('pairLabel',X,165,W,24,'Ответ на mstPair',17,DIM)
    this.text('pairResult',X,190,W,30,short(s.pair,30),20)
    this.text('linkLabel',X,225,W,24,'Событие соединения',17,DIM)
    this.text('linkResult',X,250,W,30,short(s.link.replace('observed · ',''),31),20)
    const detail = s.pairDrop || s.error || 'Проверка GATT отключена'
    wrap(detail).slice(0,2).forEach((line,i) => this.text('pairDetail'+i,X,294+i*27,W,27,line,19,DIM))
    this.button('back',X,FOOT,165,'Назад',() => this.go('home'))
    if (connected && s.pairStarted === null) {
      this.button('pair',201,FOOT,165,'Запрос pair',() => { this.probe.pair(); this.paint() })
    } else {
      this.button('report',201,FOOT,165,'Отчёт',() => this.openReport(null))
    }
  },

  nearby() {
    const s = this.probe.state
    const list = s.devices.concat(s.nearby.filter(dev => !s.devices.includes(dev)))
    const total = Math.max(1, Math.ceil(list.length / PER_PAGE))
    this.offset = Math.min(this.offset, total - 1)
    this.header('BLE / АДРЕСА', 'Устройства  ' + (this.offset+1) + '/' + total)
    if (!list.length) {
      this.text('empty',X,185,W,37,'Адресов пока нет',25)
      this.text('why',X,230,W,36,'Пакетов без адреса: ' + s.noAddress,20,DIM)
    }
    list.slice(this.offset*PER_PAGE, (this.offset+1)*PER_PAGE).forEach((dev,i) => {
      const y = 167 + i*63
      const match = s.devices.includes(dev)
      const name = dev.name || 'Без имени'
      const open = () => { this.peer = dev; this.go('peer') }
      this.text('name'+i,X,y,230,32,(match ? '> ' : '') + short(name,17),22,match ? GREEN : TEXT,ui.align.LEFT,open)
      this.text('signal'+i,255,y,111,32,dev.rssi === undefined ? '—' : signal(dev),19,DIM,ui.align.RIGHT,open)
      this.text('mac'+i,X,y+31,W,26,dev.mac + '  /  ' + dev.count + ' пак.',17,DIM,ui.align.LEFT,open)
      this.rect('sep'+i,X,y+59,W,1,LINE)
    })
    this.nav(this.offset,total,() => this.go('home'), n => { this.offset=n; this.paint() })
  },

  peerView() {
    const d = this.peer
    const s = this.probe.state
    const index = s.devices.indexOf(d)
    this.header('BLE / УСТРОЙСТВО', d.name || 'Без имени')
    this.text('addr',X,171,W,39,d.mac,26)
    this.text('radio',X,215,W,31,signal(d) + '   /   ' + d.count + ' пак.',22)
    this.text('match',X,255,W,30,reason(d),19,index >= 0 ? GREEN : DIM)
    const canConnect = index >= 0 && ['scan','results'].includes(s.phase)
    if (canConnect) this.button('join',X,310,W,'Подключить',() => {
      this.probe.select(index)
      this.probe.connect()
      this.go('home')
    },true)
    this.button('back',X,FOOT,165,'К списку',() => this.go('nearby'))
    this.button('ad',201,FOOT,165,'Реклама',() => this.openReport(d))
  },

  nav(page, total, back, turn) {
    this.button('back',X,FOOT,112,'Назад',back)
    if (page > 0) this.button('prev',145,FOOT,106,'< Пред.',() => turn(page-1))
    if (page+1 < total) this.button('next',260,FOOT,106,'След. >',() => turn(page+1))
  },

  report() {
    const pages = reports(this.probe.state, this.peer, this.lastStep, this.experimental, this.displayErrors)
    this.detail = Math.min(this.detail, pages.length-1)
    const page = pages[this.detail]
    this.header('BLE / ОТЧЁТ   ' + (this.detail+1) + '/' + pages.length, page.title)
    page.lines.forEach((line,i) => this.text('row'+i,X,169+i*31,W,31,line.text,line.small ? 17 : 21,line.small ? DIM : TEXT))
    this.nav(this.detail,pages.length,() => this.go(this.peer ? 'peer' : 'home'), n => { this.detail=n; this.paint() })
    if (this.journal && !this.peer && this.detail === 0) {
      this.button('journal',145,FOOT,106,'Журнал',() => { this.journalPage = null; this.go('journal') })
    }
  },

  showJournal() {
    const log = this.journal
    const pages = [[]]
    let lines = pages[0]
    if (log.skipped) lines.push('Ранних записей пропущено: ' + log.skipped)
    for (const [ms, event] of log.entries) {
      const entry = wrap('+' + ms + '  ' + event, 32)
      if (lines.length && lines.length + entry.length > 6) { lines = []; pages.push(lines) }
      lines.push(...entry)
    }
    if (!log.entries.length) lines.push('Пока нет попытки подключения')
    const page = this.journalPage === null ? pages.length - 1 : Math.min(this.journalPage, pages.length - 1)
    this.header((this.journalSaveError ? 'ТОЛЬКО В ПАМЯТИ' : 'BLE / ВРЕМЯ В МС') + '   ' + (page+1) + '/' + pages.length, 'Журнал BLE')
    pages[page].forEach((line,i) => this.text('log'+i,X,169+i*31,W,31,line,18))
    this.nav(page,pages.length,() => this.go('report'), n => {
      this.journalPage = n === pages.length-1 ? null : n
      this.paint()
    })
  },

  onDestroy() {
    for (const name of this.displayResets || []) {
      try { display[name]() } catch (_) {}
    }
    this.displayResets = []
    if (this.timer !== null) clearTimeout(this.timer)
    if (this.tapTimer !== null) clearTimeout(this.tapTimer)
    if (this.probe) this.probe.close()
    this.saveStep()
    this.saveJournal()
  }
}
