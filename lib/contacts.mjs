import { fromHex, utf8 } from './link.mjs'

// Contacts screen (0.6.0, 14 Dec 2026): the aliases kept on the watch (settings.contacts)
// together with the contacts the node knows (CONTACTS / CONTACT over the link: the
// announced name and when the node last heard from them). Pure logic; tests in
// test/contacts.test.mjs.

// "CONTACTS <count> <skip> <hash> ..." -> { count, skip, hashes }
export function parseContacts(line) {
  const m = /^CONTACTS (\d+) (\d+)((?: [0-9a-f]{32})*)$/.exec(typeof line === 'string' ? line : '')
  if (!m) return null
  return { count: Number(m[1]), skip: Number(m[2]), hashes: m[3].trim().split(' ').filter(Boolean) }
}

// "CONTACT <hash> <Unix time> <name hex>" -> { hash, time, name }
export function parseContact(line) {
  const m = /^CONTACT ([0-9a-f]{32}) (\d+) ?([0-9a-f]*)$/.exec(typeof line === 'string' ? line : '')
  if (!m || m[3].length % 2) return null
  return { hash: m[1], time: Number(m[2]), name: m[3] ? utf8(fromHex(m[3])) : '' }
}

// One list: aliased contacts first (in alias order), then the node's other contacts in
// its order (most recently heard first). label: alias, else the announced name, else the
// start of the address.
export function mergeContacts(aliases, nodeContacts) {
  const byHash = new Map((nodeContacts || []).map(c => [c.hash, c]))
  const out = aliases.map(a => {
    const n = byHash.get(a.hash)
    return { hash: a.hash, alias: a.alias, name: n ? n.name : '', time: n ? n.time : 0, onNode: !!n }
  }).sort((x, y) => x.alias.localeCompare(y.alias))
  const aliased = new Set(aliases.map(a => a.hash))
  for (const c of nodeContacts || []) {
    if (!aliased.has(c.hash)) out.push({ hash: c.hash, alias: '', name: c.name, time: c.time, onNode: true })
  }
  return out.map(c => ({ ...c, label: c.alias || c.name || c.hash.slice(0, 8) + '…' }))
}
