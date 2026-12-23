import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAT_MAX, ChatStore, INDEX_FILE, TEXT_MAX, randomId } from '../lib/chats.mjs'

const A = 'bb295188792e7180ab77f94e95d56a60'
const B = 'c0ffee00c0ffee00c0ffee00c0ffee00'
const id = n => n.toString(16).padStart(32, '0')

function memory() {
  const files = new Map()
  return { files, read: path => files.get(path), write: (path, data) => files.set(path, data) }
}

test('chat store: incoming, dedupe, unread, read, order', () => {
  const io = memory()
  const chats = new ChatStore(io)
  assert.equal(chats.addIncoming(A, { id: id(1), time: 200, text: 'second' }), true)
  assert.equal(chats.addIncoming(A, { id: id(2), time: 100, text: 'first' }), true)
  // the same message again (a sync repeated after a lost DONE): kept once
  assert.equal(chats.addIncoming(A, { id: id(1), time: 200, text: 'second' }), false)
  assert.equal(chats.addIncoming(B, { id: id(3), time: 300, text: 'b' }), true)
  assert.deepEqual(chats.messages(A).map(m => m.text), ['first', 'second'])
  assert.deepEqual([chats.unread(A), chats.unread(B), chats.unreadTotal(), chats.unreadTotal([A])], [2, 1, 3, 2])
  assert.deepEqual(chats.chats(), [B, A]) // newest first
  assert.equal(chats.markRead(A), true)
  assert.equal(chats.markRead(A), false)
  assert.equal(chats.unreadTotal([A, 'ffffffffffffffffffffffffffffffff']), 0)
  // bad hashes and ids are refused
  assert.equal(chats.addIncoming('xyz', { id: id(4), time: 1, text: 'x' }), false)
  assert.equal(chats.addIncoming(A, { id: 'short', time: 1, text: 'x' }), false)
  // a very long text is cut
  chats.addIncoming(A, { id: id(5), time: 400, text: 'x'.repeat(TEXT_MAX + 10) })
  assert.equal(chats.messages(A).at(-1).text.length, TEXT_MAX)
})

test('chat store: outgoing states and pending, kept over a restart', () => {
  const io = memory()
  const chats = new ChatStore(io)
  chats.addOutgoing(A, { id: id(10), time: 50, text: 'hi' })
  chats.addOutgoing(A, { id: id(11), time: 60, text: 'Позиция', kind: 'position' })
  assert.deepEqual(Object.keys(chats.pending), [id(10), id(11)])
  assert.equal(chats.unread(A), 0) // own messages are not unread
  assert.equal(chats.setState(id(10), 'sent'), true)
  assert.equal(chats.setState(id(10), 'bogus'), false)
  assert.equal(chats.setState(id(10), 'delivered'), true)
  assert.equal(chats.setState(id(10), 'failed'), false) // no longer pending
  assert.deepEqual(Object.keys(chats.pending), [id(11)])
  const again = new ChatStore(io)
  assert.deepEqual(again.messages(A).map(m => [m.text, m.state, m.kind]),
    [['hi', 'delivered', 'text'], ['Позиция', 'queued', 'position']])
  assert.deepEqual(Object.keys(again.pending), [id(11)])
  again.remove(A)
  assert.deepEqual([again.chats(), again.messages(A), Object.keys(again.pending)], [[], [], []])
  assert.deepEqual(new ChatStore(io).chats(), [])
})

test('chat store: the oldest messages drop out; broken files are ignored', () => {
  const io = memory()
  const chats = new ChatStore(io)
  for (let i = 0; i < CHAT_MAX + 5; i++) chats.addIncoming(A, { id: id(100 + i), time: 1000 + i, text: 'm' + i })
  const list = new ChatStore(io).messages(A)
  assert.equal(list.length, CHAT_MAX)
  assert.equal(list[0].text, 'm5')
  assert.equal(new ChatStore(io).unread(A), CHAT_MAX) // no more unread than kept
  // broken JSON, wrong shapes: an empty store, no exception
  io.files.set(INDEX_FILE, '{not json')
  assert.deepEqual(new ChatStore(io).chats(), [])
  io.files.set(INDEX_FILE, JSON.stringify({ chats: { nothex: { unread: 3 }, [B]: { unread: -2, time: 'x' } }, pending: { bad: B } }))
  const odd = new ChatStore(io)
  assert.deepEqual([odd.chats(), odd.unread(B), Object.keys(odd.pending)], [[B], 0, []])
  io.files.set('chat-' + B + '.json', JSON.stringify([{ id: id(1), text: 'ok', time: 1 }, { text: 'no id' }, 7, null]))
  assert.deepEqual(odd.messages(B).map(m => m.text), ['ok'])
  // random ids: 32 hex characters
  assert.match(randomId(), /^[0-9a-f]{32}$/)
  assert.notEqual(randomId(), randomId())
})
