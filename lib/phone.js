// Pusat pembacaan, normalisasi, dan resolusi nomor WhatsApp (PN <-> LID).
// Aman terhadap karakter tersembunyi hasil copy-paste WA, format lokal 08xxx,
// spasi/tanda hubung, link wa.me, nomor internasional, dan mencegah @lid berubah jadi nomor palsu.
import path from 'node:path'
import config from '../config.js'
import { atomicWriteJson, readJsonSafe } from './healing.js'
import { jidNormalizedUser } from './wa.js'

const LID_MAP_FILE = path.join(config.dataDir, 'lid-map.json')
const MAX_LID_ENTRIES = 5000

const INVISIBLE_RE = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00ad]/g
const HYPHEN_RE = /[\u2010-\u2015\u2212]/g
const FULLWIDTH_DIGIT_RE = /[\uff10-\uff19]/g

let lidToPn = null
let saveTimer = null
let exitHookAttached = false

function ensureLidMap() {
  if (lidToPn) return lidToPn
  const raw = readJsonSafe(LID_MAP_FILE, {})
  lidToPn = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  if (!exitHookAttached) {
    exitHookAttached = true
    process.on('exit', flushLidMap)
  }
  return lidToPn
}

export function flushLidMap() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!lidToPn) return
  try {
    atomicWriteJson(LID_MAP_FILE, lidToPn)
  } catch {}
}

export function reloadLidMap() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const raw = readJsonSafe(LID_MAP_FILE, {})
  lidToPn = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return lidToPn
}

function scheduleSaveLidMap() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    flushLidMap()
  }, 1500)
  saveTimer.unref?.()
}

export function cleanInvisible(input) {
  return String(input ?? '')
    .replace(INVISIBLE_RE, '')
    .replace(HYPHEN_RE, '-')
    .replace(/\u00a0/g, ' ')
    .replace(FULLWIDTH_DIGIT_RE, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30))
    .trim()
}

export const isLidJid = (jid) => cleanInvisible(jid).toLowerCase().endsWith('@lid')
export const isPnJid = (jid) => /@(s\.whatsapp\.net|c\.us)$/i.test(cleanInvisible(jid))
export const isGroupJid = (jid) => cleanInvisible(jid).toLowerCase().endsWith('@g.us')
export const isSpecialJid = (jid) => {
  const s = cleanInvisible(jid).toLowerCase()
  return !s || s === 'status@broadcast' || s.endsWith('@g.us') || s.endsWith('@newsletter') || s.endsWith('@broadcast')
}

export function normJid(jid) {
  const s = cleanInvisible(jid)
  if (!s) return ''
  try {
    return jidNormalizedUser(s)
  } catch {
    const [user = '', server = ''] = s.split('@')
    return server ? `${user.split(':')[0]}@${server}` : user.split(':')[0]
  }
}

export function bareUser(jid) {
  const s = cleanInvisible(jid)
  return s ? s.split('@')[0].split(':')[0] : ''
}

export function rememberLidMapping(lid, pn) {
  const lidNorm = normJid(lid)
  const pnNorm = normJid(pn)
  if (!isLidJid(lidNorm) || !isPnJid(pnNorm)) return false
  const digits = bareUser(pnNorm).replace(/\D/g, '')
  if (digits.length < 8 || digits.length > 15) return false
  const cleanPn = `${digits}@s.whatsapp.net`
  const map = ensureLidMap()
  if (map[lidNorm] === cleanPn) return false
  map[lidNorm] = cleanPn
  const keys = Object.keys(map)
  if (keys.length > MAX_LID_ENTRIES) {
    for (const k of keys.slice(0, keys.length - MAX_LID_ENTRIES)) delete map[k]
  }
  scheduleSaveLidMap()
  return true
}

export function getCachedPn(lid) {
  const lidNorm = normJid(lid)
  if (!isLidJid(lidNorm)) return ''
  return ensureLidMap()[lidNorm] || ''
}

export function learnFromGroupMeta(meta) {
  const list = meta?.participants
  if (!Array.isArray(list)) return 0
  let learned = 0
  for (const p of list) {
    const lid = [p?.lid, p?.id].find((x) => x && isLidJid(x))
    const pn = [p?.phoneNumber, p?.jid, p?.id].find((x) => x && isPnJid(x))
    if (lid && pn && rememberLidMapping(lid, pn)) learned++
  }
  return learned
}

// Normalisasi nomor telepon ke digit E.164 tanpa '+' (mis. '6281234567890').
// Menolak @lid (kecuali allowLid: true), @g.us, @newsletter, dan format duit seperti '50.000'.
export function normalizePhone(raw, { defaultCC = '62', minLen = 8, maxLen = 15, allowLid = false } = {}) {
  let s = cleanInvisible(raw)
  if (!s || isSpecialJid(s)) return ''

  if (isLidJid(s)) {
    if (!allowLid) return ''
    const d = bareUser(s).replace(/\D/g, '')
    return d.length >= minLen && d.length <= maxLen ? d : ''
  }

  if (isPnJid(s)) {
    let d = bareUser(s).replace(/\D/g, '')
    if (defaultCC === '62' && /^620\d{7,13}$/.test(d)) d = `62${d.slice(3)}`
    return d.length >= minLen && d.length <= maxLen ? d : ''
  }

  const waMatch =
    s.match(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?[^#\s]*phone=)(\+?[\d\s\-()]+)/i) ||
    s.match(/^tel:(\+?[\d\s\-()]+)$/i)
  if (waMatch) s = waMatch[1]

  if (s.startsWith('@')) s = s.slice(1)
  if (/[a-zA-Z]/.test(s)) return ''

  // Tolak format tanggal (YYYY-MM-DD / DD-MM-YYYY) agar tidak terbaca sebagai nomor WA
  if (/^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})$/.test(s)) return ''

  // Tolak format ribuan murni seperti '50.000' atau '10.000.000' tanpa prefix '+', '0', atau '62'
  if (/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(s) && !s.startsWith('0')) return ''

  if (!/^[+\d\s\-().]+$/.test(s)) return ''

  let d = s.replace(/\D/g, '')
  if (!d) return ''

  if (d.startsWith('00') && d.length >= minLen + 2) {
    d = d.slice(2)
  } else if (d.startsWith('0') && defaultCC) {
    d = `${defaultCC}${d.slice(1)}`
  } else if (defaultCC === '62' && /^620\d{7,13}$/.test(d)) {
    d = `62${d.slice(3)}`
  }

  // Tidak otomatis menambah '62' ke awalan 81/82/84/86 dll agar nomor luar negeri tidak rusak.
  return d.length >= minLen && d.length <= maxLen ? d : ''
}

export function toPnJid(raw, opts = {}) {
  const d = normalizePhone(raw, { ...opts, allowLid: false })
  return d ? `${d}@s.whatsapp.net` : ''
}

// Ambil semua nomor telepon dari teks bebas, termasuk yang punya spasi/strip:
// "+62 812-3456-7890, 0851 1234 5678" -> ['6281234567890', '6285112345678']
export function extractPhones(text, opts = {}) {
  let s = cleanInvisible(text)
  if (!s) return []
  const found = []
  const seen = new Set()
  const push = (val) => {
    const n = normalizePhone(val, { ...opts, allowLid: false })
    if (n && !seen.has(n)) {
      seen.add(n)
      found.push(n)
    }
  }

  s = s.replace(/https?:\/\/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?[^#\s]*phone=)(\+?\d[\d\-]{6,18}\d)/gi, (_, p) => {
    push(p)
    return ' '
  })

  s = s.replace(/(?:^|[\s,;])((?:\+|00)?\d{1,4}(?:[\s\-()]+\d{1,5}){2,5})(?=$|[\s,;])/g, (match, grp) => {
    if (/^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}-\d{4})$/.test(grp.trim())) return ' '
    push(grp)
    return ' '
  })

  for (const tok of s.split(/[\s,;]+/)) {
    if (!tok) continue
    push(tok)
  }
  return found
}

export function pnDigitsOnly(jidOrRaw) {
  return normalizePhone(jidOrRaw, { allowLid: false })
}

// Resolusi lengkap JID/LID/string nomor -> nomor telepon asli (PN) jika tersedia.
// Tidak pernah mengubah @lid menjadi <angka_lid>@s.whatsapp.net palsu.
export async function resolveToPn(sock, raw, { meta = null, key = null, isGroup = false } = {}) {
  const s = cleanInvisible(raw)
  if (!s || isSpecialJid(s)) {
    return { jid: '', pn: '', number: '', lid: '', lidId: '', isLid: false }
  }

  if (meta) learnFromGroupMeta(meta)
  const normalized = normJid(s)

  if (isPnJid(normalized)) {
    const d = normalizePhone(normalized, { allowLid: false })
    const pn = d ? `${d}@s.whatsapp.net` : ''
    return { jid: pn || normalized, pn, number: d, lid: '', lidId: '', isLid: false }
  }

  if (isLidJid(normalized)) {
    let pn = ''

    const alt = key ? normJid(isGroup ? key.participantAlt : key.remoteJidAlt) : ''
    if (alt && isPnJid(alt)) pn = alt

    if (!pn && Array.isArray(meta?.participants)) {
      const part = meta.participants.find((p) => {
        const ids = [p?.id, p?.lid, p?.phoneNumber].filter(Boolean).map(normJid)
        return ids.includes(normalized)
      })
      const pPn = [part?.phoneNumber, part?.jid, part?.id].map(normJid).find(isPnJid)
      if (pPn) pn = pPn
    }

    if (!pn) pn = getCachedPn(normalized)

    if (!pn && sock?.signalRepository?.lidMapping?.getPNForLID) {
      try {
        const mapped = await sock.signalRepository.lidMapping.getPNForLID(normalized)
        const mappedNorm = normJid(mapped)
        if (mappedNorm && isPnJid(mappedNorm)) pn = mappedNorm
        else if (mappedNorm) {
          const d = normalizePhone(mappedNorm, { allowLid: false })
          if (d) pn = `${d}@s.whatsapp.net`
        }
      } catch {}
    }

    if (pn) {
      const d = normalizePhone(pn, { allowLid: false })
      const cleanPn = d ? `${d}@s.whatsapp.net` : ''
      if (cleanPn) {
        rememberLidMapping(normalized, cleanPn)
        return { jid: cleanPn, pn: cleanPn, number: d, lid: normalized, lidId: bareUser(normalized), isLid: false }
      }
    }

    const lidId = bareUser(normalized)
    return { jid: normalized, pn: '', number: '', lid: normalized, lidId, isLid: true }
  }

  const d = normalizePhone(s, { allowLid: false })
  const pn = d ? `${d}@s.whatsapp.net` : ''
  return { jid: pn, pn, number: d, lid: '', lidId: '', isLid: false }
}

export function formatMention(resolved) {
  if (!resolved) return { tag: '@unknown', display: 'tidak diketahui', mentionJid: '' }
  if (resolved.pn && resolved.number) {
    return { tag: `@${resolved.number}`, display: `+${resolved.number}`, mentionJid: resolved.pn }
  }
  const lidId = resolved.lidId || bareUser(resolved.lid || resolved.jid)
  return { tag: `@${lidId}`, display: `LID:${lidId}`, mentionJid: resolved.lid || resolved.jid }
}

export function buildVcard(name, rawNumber) {
  const number = normalizePhone(rawNumber, { allowLid: false })
  const safeName = cleanInvisible(name || `+${number}`).replace(/[\r\n;]/g, ' ').slice(0, 80)
  return `BEGIN:VCARD\nVERSION:3.0\nFN:${safeName}\nTEL;type=CELL;type=VOICE;waid=${number}:+${number}\nEND:VCARD`
}
