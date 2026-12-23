// Distances and directions on the watch (0.9.0, 20 Dec 2026): from the user's own position
// (the node's GPS or the watch's) to a contact's last known one. Spherical Earth (mean
// radius): over a few kilometres the error is a few metres, far below GPS accuracy.
const R = 6371008.8
const rad = d => d * Math.PI / 180
const deg = r => r * 180 / Math.PI

// a, b: { lat, lon } in degrees -> metres
export function distance(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat)
  const dp = p2 - p1, dl = rad(b.lon - a.lon)
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Initial bearing from a to b, degrees clockwise from north, 0 <= x < 360.
export function bearing(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon)
  const y = Math.sin(dl) * Math.cos(p2)
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)
  return normalize(deg(Math.atan2(y, x)))
}

export function normalize(d) {
  const v = d % 360
  return v < 0 ? v + 360 : v
}

// -180 < x <= 180
export function signedAngle(d) {
  const v = normalize(d)
  return v > 180 ? v - 360 : v
}

// The eight points of the compass: index into N, NE, E, SE, S, SW, W, NW.
export const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export function point(d) {
  return POINTS[Math.round(normalize(d) / 45) % 8]
}

// The radar's outer ring: the smallest of these that holds the farthest contact.
const RADII = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000,
  5000000, 20000000]
export function niceRadius(m) {
  for (const r of RADII) if (m <= r) return r
  return RADII[RADII.length - 1]
}

// Metres as text: "850 m", "1.2 km" ("2 km") below 10 km, "12 km"; unit words and the decimal mark
// from the language (t('distM'), t('distKm'), t('dec')).
export function formatDistance(m, t) {
  if (!(m >= 0)) return '—'
  if (m < 1000) return t('distM', String(m < 10 ? Math.round(m) : Math.round(m / 10) * 10))
  if (m < 10000) {
    const v = Math.round(m / 100) / 10
    return t('distKm', Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', t('dec')))
  }
  return t('distKm', String(Math.round(m / 1000)))
}
