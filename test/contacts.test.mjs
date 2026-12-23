import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeContacts, parseContact, parseContacts } from '../lib/contacts.mjs'
import { CONTACTS_MAX, defaults, parseSettings, removeAlias, serializeSettings, setAlias } from '../lib/settings.mjs'

const A = 'bb295188792e7180ab77f94e95d56a60', B = 'a852481a3f660a36d21fc263b3d2bc15', C = 'c0'.repeat(16)

test('node contact replies (console.cpp executeContacts)', () => {
  assert.deepEqual(parseContacts('CONTACTS 2 0 ' + A + ' ' + B), { count: 2, skip: 0, hashes: [A, B] })
  assert.deepEqual(parseContacts('CONTACTS 0 0'), { count: 0, skip: 0, hashes: [] })
  assert.equal(parseContacts('ERR STORAGE'), null)
  // name "Anonymous Peer" as hex; an empty name leaves a trailing space
  assert.deepEqual(parseContact('CONTACT ' + A + ' 1797265057 416e6f6e796d6f75732050656572'),
    { hash: A, time: 1797265057, name: 'Anonymous Peer' })
  assert.deepEqual(parseContact('CONTACT ' + B + ' 0 '), { hash: B, time: 0, name: '' })
  assert.deepEqual(parseContact('CONTACT ' + B + ' 5 d09cd0b0d0ba').name, 'Мак')
  assert.equal(parseContact('ERR UNKNOWN_ID ' + A), null)
})

test('aliases on the watch: set, rename, remove, limits, saved and read back', () => {
  const s = defaults()
  assert.equal(setAlias(s, A, 'Денис'), true)
  assert.equal(setAlias(s, B, 'Mac A7BB'), true)
  assert.equal(setAlias(s, A, 'Денис дом'), true) // rename moves it to the front
  assert.deepEqual(s.contacts, [{ hash: A, alias: 'Денис дом' }, { hash: B, alias: 'Mac A7BB' }])
  assert.equal(setAlias(s, 'xyz', 'bad'), false)
  assert.equal(setAlias(s, C, ' edge'), false)
  assert.equal(setAlias(s, C, ''), false)
  assert.equal(setAlias(s, C, 'x'.repeat(33)), false)
  const back = parseSettings(serializeSettings(s))
  assert.deepEqual(back.contacts, s.contacts)
  assert.equal(removeAlias(back, B), true)
  assert.equal(removeAlias(back, B), false)
  // damaged entries are dropped one by one, duplicates once, at most CONTACTS_MAX
  const many = Array.from({ length: CONTACTS_MAX + 5 }, (_, i) => ({ hash: i.toString(16).padStart(32, '0'), alias: 'n' + i }))
  const parsed = parseSettings(JSON.stringify({ contacts: [{ hash: A, alias: 'ok' }, { hash: A, alias: 'dup' }, { hash: 'x' }, 5, ...many] }))
  assert.equal(parsed.contacts.length, CONTACTS_MAX)
  assert.deepEqual(parsed.contacts[0], { hash: A, alias: 'ok' })
  assert.deepEqual(parseSettings('{}').contacts, [])
  const full = defaults()
  for (const c of many.slice(0, CONTACTS_MAX)) setAlias(full, c.hash, c.alias)
  assert.equal(setAlias(full, C, 'one more'), false)
})

test('merged list: aliases first in alias order, then the node contacts in its order', () => {
  const list = mergeContacts([{ hash: B, alias: 'Яна' }, { hash: C, alias: 'Андрей' }],
    [{ hash: A, name: 'Anonymous Peer', time: 9 }, { hash: B, name: 'Mac A7BB', time: 8 }])
  assert.deepEqual(list.map(c => c.label), ['Андрей', 'Яна', 'Anonymous Peer'])
  assert.deepEqual(list.map(c => c.onNode), [false, true, true])
  assert.equal(list[1].name, 'Mac A7BB')
  assert.equal(mergeContacts([], [{ hash: C, name: '', time: 0 }])[0].label, 'c0c0c0c0…')
})
