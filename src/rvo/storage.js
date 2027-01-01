import fs from 'node:fs'
import path from 'node:path'

export const RVO_RETENTION_MS = 21 * 24 * 60 * 60 * 1000 // simpan 3 minggu di storage panel

const EXT_MAP = {
  image: 'jpg',
  video: 'mp4',
  audio: 'ogg',
  sticker: 'webp',
  document: 'bin',
}

// bot = nomor jadibot (kosong = bot utama). Tiap jadibot punya folder sendiri di luar folder utama,
// sehingga tidak bisa membaca kiriman yang diterima bot lain.
export function getRvoDir(bot) {
  const base = path.resolve(process.env.RVO_DIR || './rvo')
  const n = String(bot || '').replace(/\D/g, '')
  return n ? path.join(`${base}-jadibot`, n) : base
}

export function deleteRvoStore(bot) {
  if (String(bot || '').replace(/\D/g, '')) fs.rmSync(getRvoDir(bot), { recursive: true, force: true })
}

function indexFile(dir) {
  return path.join(dir, 'index.json')
}

function readIndex(dir) {
  try {
    const raw = fs.readFileSync(indexFile(dir), 'utf8')
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function writeIndex(dir, list) {
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(dir, 'index.tmp.json')
  fs.writeFileSync(tmp, JSON.stringify(list))
  fs.renameSync(tmp, indexFile(dir))
}

function extFromMeta(meta = {}) {
  const mime = String(meta.mimetype || '').toLowerCase()
  if (mime.includes('png')) return 'png'
  if (mime.includes('webp')) return 'webp'
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg'
  if (mime.includes('mp4')) return 'mp4'
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
  if (mime.includes('ogg') || mime.includes('opus')) return 'ogg'
  if (mime.includes('pdf')) return 'pdf'
  return EXT_MAP[meta.type] || 'bin'
}

function cleanSeg(val, fallback = 'unknown') {
  return String(val || fallback).replace(/[^a-zA-Z0-9_-]/g, '_') || fallback
}

export const shortRvoId = (id) => String(id || '').slice(-6)

export function formatRvoList(chatJid, bot, prefix, limit = 30) {
  const all = listRvoMedia(chatJid, Infinity, bot)
  if (!all.length) return 'Belum ada pesan sekali lihat yang tersimpan di penyimpanan bot ini.'
  const rows = all.slice(0, limit).map((x, idx) => {
    const mins = Math.max(1, Math.round((Date.now() - x.timestamp) / 60000))
    const age = mins >= 1440 ? `${Math.floor(mins / 1440)} hari` : mins >= 60 ? `${Math.floor(mins / 60)} jam` : `${mins} mnt`
    const left = Math.max(1, Math.ceil((x.timestamp + RVO_RETENTION_MS - Date.now()) / 86400000))
    const from = /^\d+$/.test(String(x.sender || ''))
      ? (x.isLid ? `LID:${x.sender}` : `+${x.sender}`)
      : x.sender
    const cap = x.caption ? `\n  Caption: ${String(x.caption).slice(0, 40)}` : ''
    return `${idx + 1}. ID *${shortRvoId(x.id)}* [${x.type}]\n  Dari: ${from}${cap}\n  ${age} lalu • terhapus otomatis dalam ${left} hari`
  })
  const more = all.length > limit ? ` (menampilkan ${limit} terbaru)` : ''
  return (
    `*PESAN SEKALI LIHAT*: ${all.length} tersimpan${more}\n\n` +
    `${rows.join('\n\n')}\n\n` +
    `Panggil ulang: ${prefix}rvo <nomor/ID>\nKirim ke DM: ${prefix}rvo <nomor/ID> pm`
  )
}

export function cleanupExpiredRvo(maxAgeMs = RVO_RETENTION_MS, bot) {
  const dir = getRvoDir(bot)
  if (!fs.existsSync(dir)) return { removed: 0, freedBytes: 0 }

  const cutoff = Date.now() - maxAgeMs
  let removed = 0
  let freedBytes = 0
  const keptPaths = new Set()
  const index = readIndex(dir)
  const freshIndex = []

  for (const item of index) {
    const fp = item?.filePath ? path.resolve(item.filePath) : ''
    const exists = fp && fp.startsWith(dir + path.sep) && fs.existsSync(fp)
    const ts = Number(item?.timestamp || 0)
    if (!exists || ts < cutoff) {
      if (exists) {
        try {
          freedBytes += fs.statSync(fp).size
          fs.unlinkSync(fp)
          removed++
        } catch {}
      }
      continue
    }
    keptPaths.add(fp)
    freshIndex.push(item)
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const sub = path.join(dir, entry.name)
    for (const file of fs.readdirSync(sub, { withFileTypes: true })) {
      if (!file.isFile()) continue
      const full = path.join(sub, file.name)
      try {
        const st = fs.statSync(full)
        if (st.mtimeMs < cutoff || (!keptPaths.has(full) && !index.length && st.mtimeMs < cutoff)) {
          freedBytes += st.size
          fs.unlinkSync(full)
          removed++
        }
      } catch {}
    }
    try {
      if (!fs.readdirSync(sub).length) fs.rmdirSync(sub)
    } catch {}
  }

  if (freshIndex.length !== index.length || removed > 0) {
    writeIndex(dir, freshIndex)
  }
  return { removed, freedBytes }
}

export function cleanupAllExpiredRvo(maxAgeMs = RVO_RETENTION_MS) {
  let removed = 0
  let freedBytes = 0
  const mainRes = cleanupExpiredRvo(maxAgeMs, '')
  removed += mainRes.removed
  freedBytes += mainRes.freedBytes

  const base = path.resolve(process.env.RVO_DIR || './rvo')
  const jadibotRoot = `${base}-jadibot`
  if (fs.existsSync(jadibotRoot)) {
    for (const entry of fs.readdirSync(jadibotRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const res = cleanupExpiredRvo(maxAgeMs, entry.name)
      removed += res.removed
      freedBytes += res.freedBytes
    }
  }
  return { removed, freedBytes }
}

export async function saveRvoMedia(buffer, meta = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('Empty RVO media buffer')
  }
  cleanupExpiredRvo(RVO_RETENTION_MS, meta.bot)

  const rvoDir = getRvoDir(meta.bot)
  const senderClean = cleanSeg(meta.sender, 'unknown')
  const targetDir = path.join(rvoDir, senderClean)
  fs.mkdirSync(targetDir, { recursive: true })

  const ts = Number(meta.timestamp) || Date.now()
  const idClean = meta.id ? `${cleanSeg(meta.id)}_` : ''
  const ext = extFromMeta(meta)
  const filePath = path.join(targetDir, `${idClean}${ts}.${ext}`)
  fs.writeFileSync(filePath, buffer)

  const list = readIndex(rvoDir).filter((x) => !(meta.id && x.id === meta.id))
  list.push({
    id: meta.id || `${senderClean}-${ts}`,
    chatJid: meta.chatJid || '',
    sender: meta.sender || 'unknown',
    isLid: Boolean(meta.isLid),
    senderJid: meta.senderJid || '',
    timestamp: ts,
    type: meta.type || 'document',
    mimetype: meta.mimetype || '',
    ptt: Boolean(meta.ptt),
    seconds: Number(meta.seconds) || 0,
    gifPlayback: Boolean(meta.gifPlayback),
    caption: meta.caption || '',
    filePath,
  })
  writeIndex(rvoDir, list)
  return filePath
}

export function findRvoMedia({ id, chatJid, query, bot } = {}) {
  cleanupExpiredRvo(RVO_RETENTION_MS, bot)
  const rvoDir = getRvoDir(bot)
  const list = readIndex(rvoDir)
  if (!list.length) return null

  const normChat = (j) => String(j || '').split(':')[0]
  const targetChat = chatJid ? normChat(chatJid) : ''
  const q = String(query || '').trim().toLowerCase()
  const revAll = [...list].reverse()
  const revScoped = targetChat ? revAll.filter((x) => normChat(x.chatJid) === targetChat) : revAll

  let hit = null
  if (id) {
    hit = revAll.find((x) => x.id === id)
  }
  if (!hit && /^\d{1,3}$/.test(q)) {
    const idx = Number(q) - 1
    hit = revScoped[idx] || revAll[idx] || null
  }
  if (!hit && q) hit = revAll.find((x) => shortRvoId(x.id).toLowerCase() === q)
  if (!hit && q) {
    hit = revAll.find(
      (x) =>
        String(x.id).toLowerCase().includes(q) ||
        String(x.sender).toLowerCase().includes(q) ||
        String(x.caption || '').toLowerCase().includes(q),
    )
  }
  if (!hit && targetChat) {
    hit = revScoped[0] || null
  }
  if (!hit && !id && !q) {
    hit = revAll[0] || null
  }
  if (!hit?.filePath || !fs.existsSync(hit.filePath)) return null

  const buffer = fs.readFileSync(hit.filePath)
  if (!buffer.length) return null

  const senderDigits = /^\d+$/.test(String(hit.sender || '')) ? String(hit.sender) : ''
  const participant = hit.senderJid || (senderDigits && !hit.isLid ? `${senderDigits}@s.whatsapp.net` : undefined)

  return {
    buffer,
    type: hit.type,
    mime: hit.mimetype,
    ptt: Boolean(hit.ptt),
    seconds: Number(hit.seconds) || 0,
    node: { gifPlayback: Boolean(hit.gifPlayback) },
    caption: hit.caption || '',
    sender: hit.sender,
    isLid: Boolean(hit.isLid),
    chatJid: hit.chatJid,
    timestamp: hit.timestamp,
    filePath: hit.filePath,
    key: { id: hit.id, remoteJid: hit.chatJid, participant },
  }
}

export function listRvoMedia(chatJid, limit = 10, bot) {
  cleanupExpiredRvo(RVO_RETENTION_MS, bot)
  const rvoDir = getRvoDir(bot)
  const list = readIndex(rvoDir)
  const normChat = (j) => String(j || '').split(':')[0]
  const filtered = chatJid ? list.filter((x) => normChat(x.chatJid) === normChat(chatJid)) : list
  return [...filtered].reverse().slice(0, limit)
}
