import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { normalizePhone, pnDigitsOnly } from './phone.js'
import { num } from './utils.js'

const CHAT_META_REFRESH_MS = 10 * 60 * 1000
const MAX_BODY_CHARS = 1000

const chatMaps = new Map()
const saveTimers = new Map()
const resolvingGroups = new Set()

const botKeyOf = (bot) => String(bot || '').replace(/\D/g, '') || 'main'

export function getHistoryDir(bot) {
  const n = String(bot || '').replace(/\D/g, '')
  return n
    ? path.join(config.dataDir, 'history', 'jadibot', n)
    : path.join(config.dataDir, 'history', 'main')
}

export function deleteHistoryStore(bot) {
  const n = String(bot || '').replace(/\D/g, '')
  if (!n) return
  chatMaps.delete(n)
  clearTimeout(saveTimers.get(n))
  saveTimers.delete(n)
  fs.rmSync(getHistoryDir(n), { recursive: true, force: true })
}

function tz() {
  return config.bot?.timezone || 'Asia/Makassar'
}

export function localDateIso(ms = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms))
  const get = (t) => parts.find((p) => p.type === t)?.value || '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function localTimeStr(ms = Date.now()) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: tz(),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(new Date(ms))
    .replace('.', ':')
}

export function parseDateInput(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)
  if (!m) return null
  const dd = Number(m[1])
  const mm = Number(m[2])
  const yyyy = Number(m[3])
  const check = new Date(Date.UTC(yyyy, mm - 1, dd))
  if (check.getUTCFullYear() !== yyyy || check.getUTCMonth() !== mm - 1 || check.getUTCDate() !== dd) {
    return null
  }
  const pad = (n) => String(n).padStart(2, '0')
  return {
    iso: `${yyyy}-${pad(mm)}-${pad(dd)}`,
    display: `${pad(dd)}-${pad(mm)}-${yyyy}`,
  }
}

function loadChats(bot) {
  const key = botKeyOf(bot)
  if (chatMaps.has(key)) return chatMaps.get(key)
  const file = path.join(getHistoryDir(bot), 'chats.json')
  let data = {}
  try {
    if (fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}
  } catch {}
  chatMaps.set(key, data)
  return data
}

function scheduleSaveChats(bot) {
  const key = botKeyOf(bot)
  if (saveTimers.has(key)) return
  const t = setTimeout(() => {
    saveTimers.delete(key)
    try {
      const dir = getHistoryDir(bot)
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, 'chats.json')
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(loadChats(bot), null, 2))
      fs.renameSync(tmp, file)
    } catch {}
  }, 1000)
  t.unref?.()
  saveTimers.set(key, t)
}

function describeMessage({ body, media, type }) {
  const cleanBody = String(body || '').trim().replace(/\s+/g, ' ').slice(0, MAX_BODY_CHARS)
  if (media) {
    const label =
      media.type === 'audio' && media.ptt
        ? 'vn'
        : media.type === 'document' && media.fileName
          ? `dokumen: ${media.fileName}`
          : media.type || 'media'
    return cleanBody ? `[${label}] ${cleanBody}` : `[${label}]`
  }
  if (cleanBody) return cleanBody
  if (type === 'locationMessage' || type === 'liveLocationMessage') return '[lokasi]'
  if (type === 'contactMessage' || type === 'contactsArrayMessage') return '[kontak]'
  if (type === 'pollCreationMessage' || type === 'pollCreationMessageV3') return '[polling]'
  return `[${String(type || 'pesan').replace(/Message$/i, '')}]`
}

export function recordHistoryMessage({
  bot = '',
  jid,
  isGroup = false,
  key,
  sender,
  pushName = '',
  body = '',
  media = null,
  type = '',
  timestamp = Date.now(),
  peerPn = '',
  resolveGroupName = null,
}) {
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return

  const ts = Number(timestamp) > 1e12 ? Number(timestamp) : Number(timestamp) > 1e9 ? Number(timestamp) * 1000 : Date.now()
  const senderPnDigits = pnDigitsOnly(sender?.pn)
  const senderDigits = senderPnDigits || num(sender?.id) || 'unknown'
  const senderIsLid = !senderPnDigits && String(sender?.id || '').endsWith('@lid')
  const fromMe = Boolean(key?.fromMe)

  const chats = loadChats(bot)
  const existing = chats[jid] || { jid, name: '', phone: '', isGroup: Boolean(isGroup), updatedAt: 0 }

  if (isGroup) {
    existing.isGroup = true
    const lockKey = `${botKeyOf(bot)}:${jid}`
    const stale = !existing.name || Date.now() - Number(existing.updatedAt || 0) > CHAT_META_REFRESH_MS
    if (stale && typeof resolveGroupName === 'function' && !resolvingGroups.has(lockKey)) {
      resolvingGroups.add(lockKey)
      Promise.resolve(resolveGroupName())
        .then((subject) => {
          if (subject) {
            existing.name = String(subject).trim()
            existing.updatedAt = Date.now()
            chats[jid] = existing
            scheduleSaveChats(bot)
          }
        })
        .catch(() => {})
        .finally(() => resolvingGroups.delete(lockKey))
    }
  } else {
    existing.isGroup = false
    const peerDigits = pnDigitsOnly(peerPn) || (!fromMe ? senderPnDigits : pnDigitsOnly(jid))
    if (peerDigits) existing.phone = peerDigits
    if (!fromMe && pushName && pushName !== 'Kak') existing.name = String(pushName).trim()
    existing.updatedAt = Date.now()
  }

  chats[jid] = existing
  scheduleSaveChats(bot)

  const entry = {
    t: ts,
    id: key?.id || '',
    chatJid: jid,
    chatName: existing.name || '',
    chatPhone: existing.phone || '',
    isGroup: Boolean(isGroup),
    sender: senderDigits,
    isLid: senderIsLid,
    senderName: fromMe ? 'Anda' : String(pushName || '').trim(),
    fromMe,
    text: describeMessage({ body, media, type }),
  }

  const dir = getHistoryDir(bot)
  const file = path.join(dir, `${localDateIso(ts)}.ndjson`)
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.promises.appendFile(file, `${JSON.stringify(entry)}\n`, 'utf8').catch(() => {})
  } catch {}
}

function readDayEntries(bot, dateIso) {
  const file = path.join(getHistoryDir(bot), `${dateIso}.ndjson`)
  if (!fs.existsSync(file)) return []
  const raw = fs.readFileSync(file, 'utf8')
  const out = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line))
    } catch {}
  }
  return out
}

export function queryHistory({ bot = '', target = '', targetJid = '', dateIso }) {
  const all = readDayEntries(bot, dateIso)
  if (!all.length) {
    return { ok: false, reason: 'Belum ada riwayat pesan tersimpan pada tanggal tersebut.' }
  }

  const chats = loadChats(bot)

  if (targetJid) {
    const entries = all.filter((e) => e.chatJid === targetJid)
    if (!entries.length) return { ok: false, reason: 'Tidak ada pesan di chat ini pada tanggal tersebut.' }
    const info = chats[targetJid] || {}
    const label = info.name || entries.find((e) => e.chatName)?.chatName || (info.phone ? `+${info.phone}` : num(targetJid))
    return { ok: true, label, chatJid: targetJid, entries }
  }

  const qRaw = String(target || '').trim()
  const qLow = qRaw.toLowerCase()
  const qPhone = normalizePhone(qRaw)

  const dayChats = new Map()
  for (const e of all) {
    if (!dayChats.has(e.chatJid)) {
      const saved = chats[e.chatJid] || {}
      dayChats.set(e.chatJid, {
        jid: e.chatJid,
        isGroup: Boolean(e.isGroup || saved.isGroup),
        name: saved.name || e.chatName || '',
        phone: saved.phone || e.chatPhone || (!e.isGroup ? pnDigitsOnly(e.chatJid) : ''),
        count: 0,
      })
    }
    const c = dayChats.get(e.chatJid)
    c.count += 1
    if (!c.name && e.chatName) c.name = e.chatName
  }

  const candidates = [...dayChats.values()]
  const exact = candidates.filter((c) => {
    const cPhone = normalizePhone(c.phone || (!c.isGroup ? c.jid : ''))
    return (
      c.jid.toLowerCase() === qLow ||
      (c.name && c.name.toLowerCase() === qLow) ||
      (qPhone && cPhone && cPhone === qPhone)
    )
  })

  const partial = exact.length
    ? exact
    : candidates.filter((c) => {
        const cPhone = normalizePhone(c.phone || (!c.isGroup ? c.jid : ''))
        return (
          (c.name && c.name.toLowerCase().includes(qLow)) ||
          (qPhone.length >= 6 && cPhone && cPhone.includes(qPhone))
        )
      })

  if (partial.length === 1) {
    const chosen = partial[0]
    const entries = all.filter((e) => e.chatJid === chosen.jid)
    const label = chosen.name || (chosen.phone ? `+${chosen.phone}` : num(chosen.jid))
    return { ok: true, label, chatJid: chosen.jid, isGroup: chosen.isGroup, entries }
  }

  if (partial.length > 1) {
    return {
      ok: true,
      ambiguous: true,
      matches: partial.map((c) => ({
        label: c.name || (c.phone ? `+${c.phone}` : num(c.jid)),
        phone: c.phone,
        isGroup: c.isGroup,
        count: c.count,
      })),
    }
  }

  const bySender = all.filter((e) => {
    const sPhone = normalizePhone(e.sender)
    return (
      (qPhone.length >= 6 && sPhone && sPhone.includes(qPhone)) ||
      (e.senderName && e.senderName.toLowerCase().includes(qLow))
    )
  })
  if (bySender.length) {
    return { ok: true, label: `Pengirim "${qRaw}"`, chatJid: '', entries: bySender }
  }

  return {
    ok: false,
    reason: `Tidak ditemukan riwayat untuk "${qRaw}" pada tanggal tersebut.`,
    available: candidates.slice(0, 10).map((c) => c.name || (c.phone ? `+${c.phone}` : num(c.jid))),
  }
}

export function listHistorySummary(bot = '') {
  const dir = getHistoryDir(bot)
  const dates = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.ndjson$/.test(f))
        .sort()
        .reverse()
        .map((f) => {
          const [y, m, d] = f.slice(0, 10).split('-')
          return `${d}-${m}-${y}`
        })
    : []

  const chats = Object.values(loadChats(bot))
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
    .slice(0, 20)
    .map((c) => ({
      label: c.name || (c.phone ? `+${c.phone}` : num(c.jid)),
      phone: c.phone,
      isGroup: Boolean(c.isGroup),
    }))

  return { dates, chats }
}

export function flushHistory() {
  for (const [key, timer] of saveTimers.entries()) {
    clearTimeout(timer)
    saveTimers.delete(key)
    try {
      const bot = key === 'main' ? '' : key
      const dir = getHistoryDir(bot)
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, 'chats.json')
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(loadChats(bot), null, 2))
      fs.renameSync(tmp, file)
    } catch {}
  }
}

export function reloadHistory() {
  for (const timer of saveTimers.values()) clearTimeout(timer)
  saveTimers.clear()
  chatMaps.clear()
}
