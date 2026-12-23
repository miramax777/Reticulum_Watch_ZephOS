const LIMIT = 64

// Keep the last connection attempt across report navigation and application restarts.
export class BleJournal {
  constructor(saved = '') {
    this.startTime = null
    this.entries = []
    this.skipped = 0
    this.name = ''
    this.dirty = false
    if (!saved) return
    try {
      const s = JSON.parse(saved)
      if (!Array.isArray(s.entries) || s.entries.length > LIMIT ||
          !s.entries.every(e => Array.isArray(e) && Number.isFinite(e[0]) && e[0] >= 0 &&
            typeof e[1] === 'string' && e[1].length <= 120)) return
      this.entries = s.entries
      this.name = typeof s.name === 'string' ? s.name.slice(0, 32) : ''
      this.skipped = Number.isInteger(s.skipped) && s.skipped > 0 ? s.skipped : 0
    } catch (_) {}
  }

  start(name) {
    this.startTime = Date.now()
    this.name = name.slice(0, 32)
    this.entries = []
    this.skipped = 0
    this.add('Подключить · ' + this.name)
  }

  add(text) {
    if (this.startTime === null) return
    const last = this.entries[this.entries.length - 1]
    const ms = Math.max(last ? last[0] : 0, Date.now() - this.startTime)
    if (this.entries.length === LIMIT) { this.entries.shift(); this.skipped++ }
    this.entries.push([ms, text.slice(0, 120)])
    this.dirty = true
  }

  serialize() {
    return JSON.stringify({ name:this.name, skipped:this.skipped, entries:this.entries })
  }
}
