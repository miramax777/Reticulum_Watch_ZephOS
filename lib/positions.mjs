// Last known positions of contacts on the watch (0.9.0, 20 Dec 2026): what the node got in
// FIELD_TELEMETRY (LOC, !LOC), one per contact, kept in its own file. The node keeps them
// in RAM only; the watch's copy survives its restarts (not a reinstall of the app).
export const POSITIONS_FILE = 'reticulim-positions.json'
export const POSITIONS_MAX = 64
const HASH = /^[0-9a-f]{32}$/

// A position: { lat, lon (degrees), alt (m), acc (m), speed (km/h), course (degrees),
// fix, time, received (Unix s from the node, 0: unknown), battery (% or null), verified,
// at (Unix s: the fix, else the telemetry time, else when it came), got (Unix s, watch) }
export class PositionStore {
  // io: { read(path) -> text | undefined, write(path, text) }
  constructor(io) {
    this.io = io
    this.items = {}
    let raw = null
    try { raw = JSON.parse(io.read(POSITIONS_FILE) || 'null') } catch (_) {}
    if (raw && typeof raw === 'object') {
      for (const [hash, p] of Object.entries(raw)) {
        if (HASH.test(hash) && p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.at)) this.items[hash] = p
      }
    }
  }

  get(hash) {
    return this.items[hash] || null
  }

  // newest first
  all() {
    return Object.entries(this.items).map(([hash, p]) => ({ hash, ...p })).sort((a, b) => b.at - a.at)
  }

  // false if it is the one already kept or older than it
  set(hash, p) {
    if (!HASH.test(hash) || !p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return false
    const old = this.items[hash]
    if (old && (p.at < old.at || (p.at === old.at && p.lat === old.lat && p.lon === old.lon))) return false
    this.items[hash] = p
    const all = this.all()
    for (const extra of all.slice(POSITIONS_MAX)) delete this.items[extra.hash]
    this.save()
    return true
  }

  save() {
    try { this.io.write(POSITIONS_FILE, JSON.stringify(this.items)) } catch (_) {}
  }
}
