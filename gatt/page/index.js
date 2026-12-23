import { NusProbe } from '../../lib/probe.mjs'
import { probePage } from '../../lib/probe-page.js'

Page({
  ...probePage,
  makeProbe(...args) { return new NusProbe(...args) },
  experimental: true,
  gatt() {
    const s = this.probe.state
    const connected = s.phase === 'connected'
    const stage = {
      idle: 'Выберите режим', registering: 'Подготовка NUS', preparing: 'Подготовка NUS',
      ready: 'Профиль готов', 'registering-tx': 'Подписка TX', subscribing: 'Подписка TX',
      subscribed: 'TX подписан', failed: 'Ошибка BLE', 'pair-request': 'Запрос Pair', 'pair-error': 'Ошибка Pair'
    }
    const title = connected ? stage[s.gatt] : s.note
    this.header('NORDIC UART / ' + (s.nus ? s.nus.mode : '0.3.4'), title)
    let lines = s.nus
      ? [s.profile, s.read, 'Уведомлений TX: ' + s.nus.count]
      : []
    if (s.gatt === 'subscribed' && s.nus.write) lines[0] = s.nus.write
    if (['pair-request','pair-error'].includes(s.gatt)) {
      lines = [s.pair.replace('observed · ', ''), connected && !s.error ? 'Ждите SEC_UPDATE на плате' : s.note, s.pairDrop || '']
    }
    lines.forEach((line, i) => this.text('gatt'+i,24,168+i*32,342,30,line,19))
    if (connected && s.gatt === 'idle') {
      this.button('d',24,198,342,'D · Проверить RX',() => { this.probe.buildProfile(false, true); this.paint() })
      this.button('c',24,253,342,'C · Сначала Pair',() => { this.probe.pairBeforeProfile(); this.paint() })
      this.button('a',24,308,165,'A · Без пары',() => { this.probe.buildProfile(false); this.paint() },true)
      this.button('b',201,308,165,'B · С парой',() => { this.probe.buildProfile(true); this.paint() })
    }
    if (connected && s.gatt === 'pair-request') {
      this.button('prepare',24,308,342,'Профиль NUS',() => { this.probe.buildProfile(false); this.paint() })
    }
    if (connected && s.gatt === 'ready') {
      this.button('tx',24,257,342,'Подписка TX',() => { this.probe.subscribe(); this.paint() },true)
    }
    if (connected && s.gatt === 'subscribed' && s.nus.write === 'Готов к записи') {
      this.button('write',24,257,342,'Записать в RX',() => { this.probe.writeDetect(); this.paint() },true)
    }
    this.button('back',24,367,165,'Назад',() => this.go('home'))
    this.button('report',201,367,165,'Отчёт',() => this.openReport(null))
  }
})
