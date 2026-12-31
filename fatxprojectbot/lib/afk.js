import { collection } from './db.js'
import { num } from './utils.js'

const col = collection('afk', {})
const notifyCooldown = new Map()

const keyOf = (jid) => num(jid) || String(jid || '').replace(/\D/g, '')

export function setAfk(jid, { reason = '', name = '' } = {}) {
  const k = keyOf(jid)
  if (!k) return null
  col.data[k] = {
    enabled: true,
    since: Date.now(),
    reason: String(reason || '').trim(),
    name: name || k,
  }
  col.save()
  return col.data[k]
}

export function clearAfk(jid) {
  const k = keyOf(jid)
  const prev = k ? col.data[k] : null
  if (!prev?.enabled) return null
  const durationMs = Math.max(1000, Date.now() - Number(prev.since || Date.now()))
  delete col.data[k]
  col.save()
  return { ...prev, durationMs }
}

export function getAfk(jid) {
  const k = keyOf(jid)
  const entry = k ? col.data[k] : null
  return entry?.enabled ? entry : null
}

export function shouldNotifyAfk(chatJid, targetKey) {
  const ck = `${chatJid}:${targetKey}`
  const last = notifyCooldown.get(ck) || 0
  if (Date.now() - last < 60000) return false
  notifyCooldown.set(ck, Date.now())
  return true
}
