// 0.9.0: distances and directions, the watch's position store, the LOC and GPS replies.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bearing, distance, formatDistance, niceRadius, normalize, point, signedAngle } from '../lib/geo.mjs'
import { POSITIONS_FILE, POSITIONS_MAX, PositionStore } from '../lib/positions.mjs'
import { parseGps, parseLoc } from '../lib/sync.mjs'
import { translator } from '../lib/i18n.mjs'

test('geo: distance, bearing, compass points, radius, text', () => {
  const valencia = { lat: 39.477873, lon: -0.327779 }
  // one degree of latitude ~ 111.2 km; along the equator one degree of longitude the same
  assert.ok(Math.abs(distance({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }) - 111195) < 5)
  assert.ok(Math.abs(distance({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 111195) < 5)
  assert.equal(distance(valencia, valencia), 0)
  assert.ok(Math.abs(distance(valencia, { lat: 39.485473, lon: -0.317879 }) - 1198) < 2)
  // from this point in Valencia to Madrid's centre: about 306 km to the west-north-west
  // (the same pair in Python's math with the same mean radius: 306119 m, 291.02 degrees)
  const madrid = { lat: 40.4168, lon: -3.7038 }
  assert.ok(Math.abs(distance(valencia, madrid) - 306119) < 2)
  assert.ok(Math.abs(bearing(valencia, madrid) - 291.02) < 0.05)
  assert.equal(Math.round(bearing({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })), 0)
  assert.equal(Math.round(bearing({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })), 90)
  assert.equal(Math.round(bearing({ lat: 0, lon: 0 }, { lat: -1, lon: 0 })), 180)
  assert.equal(Math.round(bearing({ lat: 0, lon: 0 }, { lat: 0, lon: -1 })), 270)
  assert.deepEqual([normalize(-90), normalize(450), signedAngle(270), signedAngle(-190), signedAngle(180)], [270, 90, -90, 170, 180])
  assert.deepEqual([0, 22, 23, 45, 90, 135, 180, 225, 270, 315, 338, 359].map(point),
    ['N', 'N', 'NE', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'N'])
  assert.deepEqual([1, 50, 51, 999, 1001, 1198, 7000, 400000, 1e9].map(niceRadius), [50, 50, 100, 1000, 2000, 2000, 10000, 500000, 20000000])
  const ru = translator('ru'), en = translator('en')
  assert.deepEqual([3.4, 8.5, 12, 856, 999, 1000, 1198, 2000, 9960, 12400].map(m => formatDistance(m, ru)),
    ['3 м', '9 м', '10 м', '860 м', '1000 м', '1 км', '1,2 км', '2 км', '10 км', '12 км'])
  assert.equal(formatDistance(1198, en), '1.2 km')
  assert.equal(formatDistance(NaN, en), '—')
})

test('positions: kept per contact, newest wins, survives a restart, bounded', () => {
  const files = new Map()
  const io = { read: p => files.get(p), write: (p, d) => files.set(p, d) }
  const store = new PositionStore(io)
  const A = 'a1'.repeat(16), B = 'b2'.repeat(16)
  assert.equal(store.get(A), null)
  assert.equal(store.set(A, { lat: 1, lon: 2, at: 100 }), true)
  assert.equal(store.set(A, { lat: 1, lon: 2, at: 100 }), false) // the same again
  assert.equal(store.set(A, { lat: 5, lon: 5, at: 90 }), false)  // older
  assert.equal(store.set(A, { lat: 1.5, lon: 2, at: 100 }), true) // same time, moved: taken
  assert.equal(store.set(B, { lat: 3, lon: 4, at: 200 }), true)
  assert.equal(store.set('nothex', { lat: 3, lon: 4, at: 200 }), false)
  assert.equal(store.set(B, { lat: NaN, lon: 4, at: 300 }), false)
  assert.deepEqual(store.all().map(p => p.hash), [B, A])
  const again = new PositionStore(io)
  assert.deepEqual(again.get(A), { lat: 1.5, lon: 2, at: 100 })
  files.set(POSITIONS_FILE, '{broken')
  assert.equal(new PositionStore(io).all().length, 0)
  const many = new PositionStore({ read: () => undefined, write: () => {} })
  for (let i = 0; i < POSITIONS_MAX + 5; i++) many.set(i.toString(16).padStart(32, '0'), { lat: 0, lon: 0, at: i })
  assert.equal(many.all().length, POSITIONS_MAX)
  assert.equal(many.get('0'.repeat(32)), null) // the oldest went
})

test('replies: LOC and GPS with a fix', () => {
  const p = parseLoc('LOC 2 3 ' + 'c3'.repeat(16) + ' -33868723 151209295 -1234 300 0 0 0 1797264490 0 -1 0')
  assert.deepEqual(p, { index: 2, count: 3, hash: 'c3'.repeat(16), lat: -33.868723, lon: 151.209295, alt: -12.34, acc: 3,
    speed: 0, course: 0, fix: 0, time: 1797264490, received: 0, battery: null, verified: false })
  assert.equal(parseLoc('LOC 3'), null)
  assert.equal(parseLoc('ERR INVALID'), null)
  const g = parseGps('GPS on fix=1 lat=-33.868723 lon=151.209295 alt=-12.3m sats=7 hdop=1.20 speed=0.0km/h course=0.0 age=4s view=12 snr=31 nmea=107/0')
  assert.deepEqual([g.state, g.lat, g.lon, g.alt, g.age, g.sats], ['fix', -33.868723, 151.209295, -12.3, 4, 7])
  const s = parseGps('GPS on fix=0 sats=2 hdop=9.00 view=6 snr=20 nmea=140/0')
  assert.equal(s.state, 'search')
  assert.equal(s.lat, undefined)
})
