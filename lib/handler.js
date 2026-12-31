import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import logger from './logger.js'
import { settingsFor, runWithSettings } from './store.js'
import { getCommand } from './loader.js'
import { getContentType, jidNormalizedUser, normalizeMessageContent } from './wa.js'
import { bodyOf, ctxInfo, downloadMediaBuffer, getQuoted, isViewOnce, mediaOf, unwrapMessage } from './message.js'
import { detectCrashMessage } from './anticrash.js'
import { isNewsletterMessage } from './newsletter.js'
import { recordStreakMessage } from './streak.js'
import { getUserRole } from './access.js'
import { subbotNumberOf } from './prefix.js'
import { clearAfk, getAfk, shouldNotifyAfk } from './afk.js'
import { withBannerPayload } from './banners.js'
import { attachBrandLabel, DEVELOPER_WA, verifyBrandIntegrity } from './brand.js'
import { recordDailyCommand, recordDailyError, recordDailyMessage } from './dailyReport.js'
import { recordHistoryMessage } from './history.js'
import { extractPhones, getCachedPn, isLidJid, learnFromGroupMeta, normJid, pnDigitsOnly, rememberLidMapping, resolveToPn } from './phone.js'
import { log, num, runtime } from './utils.js'

const norm = (j) => (j ? jidNormalizedUser(j) : null)

const botKeyOf = (sockOrBot) => (typeof sockOrBot === 'string' ? sockOrBot || 'main' : subbotNumberOf(sockOrBot) || 'main')

// ID pesan yang dikirim bot sendiri (agar tidak diproses ulang) + cache pesan terbaru terpisah per bot
export const sentIds = new Set()
const recentMsgs = new Map()
const recentMsgsById = new Map()

function rememberMessage(m, bot = 'main') {
  const id = m?.key?.id
  if (!id || !m?.message) return
  const b = botKeyOf(bot)
  const k = `${b}:${norm(m.key.remoteJid) || ''}:${id}`
  recentMsgs.set(k, m)
  recentMsgsById.set(`${b}:${id}`, m)
  if (recentMsgs.size > 400) recentMsgs.delete(recentMsgs.keys().next().value)
  if (recentMsgsById.size > 400) recentMsgsById.delete(recentMsgsById.keys().next().value)
}

export function getStoredMessage(key, bot = 'main') {
  if (!key?.id) return undefined
  const b = botKeyOf(bot)
  const k = `${b}:${norm(key.remoteJid) || ''}:${key.id}`
  return recentMsgs.get(k)?.message || recentMsgsById.get(`${b}:${key.id}`)?.message
}

const activeSocks = new Map()
export const getActiveSock = (bot = 'main') => activeSocks.get(botKeyOf(bot)) || null

export function trackSent(sock) {
  const orig = sock.sendMessage.bind(sock)
  const b = botKeyOf(sock)
  activeSocks.set(b, sock)
  sock.sendMessage = async (...args) => {
    const res = await orig(...args)
    if (res?.key?.id) {
      sentIds.add(res.key.id)
      if (sentIds.size > 1000) sentIds.delete(sentIds.values().next().value)
      rememberMessage(res, b)
    }
    return res
  }
}

// ------------------------------------------------- Cache pesan sekali-lihat (memori + disk, per bot)
// WhatsApp tidak selalu menyertakan kunci media saat pesan sekali-lihat dibalas, jadi data pesannya
// disimpan di RAM & data/vo-cache.json agar .rvo tetap bisa membukanya bahkan setelah restart.
const voCache = new Map()
const VO_TTL = 6 * 60 * 60 * 1000
const VO_TYPES = ['image', 'video', 'audio', 'document', 'sticker']
const VO_FILE = path.join(config.dataDir, 'vo-cache.json')
let voSaveTimer = null

function loadVoCache() {
  try {
    if (!fs.existsSync(VO_FILE)) return
    const arr = JSON.parse(fs.readFileSync(VO_FILE, 'utf8'))
    const now = Date.now()
    for (const item of Array.isArray(arr) ? arr : []) {
      if (item?.id && item?.m?.message && now - Number(item.t || 0) < VO_TTL) {
        const b = botKeyOf(item.bot)
        voCache.set(`${b}:${item.id}`, { id: item.id, bot: b, t: item.t, m: item.m, jid: item.jid })
      }
    }
  } catch {}
}
loadVoCache()

function scheduleVoSave() {
  if (voSaveTimer) return
  voSaveTimer = setTimeout(() => {
    voSaveTimer = null
    try {
      fs.mkdirSync(config.dataDir, { recursive: true })
      const now = Date.now()
      const entries = [...voCache.values()]
        .filter((e) => now - e.t < VO_TTL)
        .slice(-150)
        .map((e) => ({ id: e.id, bot: e.bot, t: e.t, jid: e.jid, m: e.m }))
      fs.writeFileSync(VO_FILE, JSON.stringify(entries))
    } catch {}
  }, 500)
  voSaveTimer.unref?.()
}

export function takeViewOnce(id, bot = 'main') {
  const key = `${botKeyOf(bot)}:${id}`
  const e = voCache.get(key)
  if (e) {
    if (Date.now() - e.t >= VO_TTL) {
      voCache.delete(key)
      return null
    }
    return e.m
  }
  return recentMsgsById.get(key) || null
}

export function takeLastViewOnce(jid, bot = 'main') {
  const b = botKeyOf(bot)
  const target = norm(jid)
  const now = Date.now()
  let latest = null
  for (const [k, e] of voCache.entries()) {
    if (now - e.t >= VO_TTL) {
      voCache.delete(k)
      continue
    }
    if (e.bot === b && (!target || e.jid === target)) latest = e.m
  }
  return latest
}

// ID pesan sekali-lihat yang oleh WhatsApp TIDAK dikirim isinya ke perangkat tertaut (bot ini).
// WhatsApp hanya mengirim isinya ke HP utama; bot hanya menerima stub kosong bertipe "view_once".
const voUnavailable = new Map()
export function markViewOnceUnavailable(id, bot = 'main') {
  const k = `${botKeyOf(bot)}:${id}`
  if (!id || voCache.has(k)) return
  voUnavailable.set(k, Date.now())
  if (voUnavailable.size > 500) voUnavailable.delete(voUnavailable.keys().next().value)
}
export const isViewOnceUnavailable = (id, bot = 'main') => voUnavailable.has(`${botKeyOf(bot)}:${id}`)

function rememberViewOnce(m, bot = 'main') {
  const id = m?.key?.id
  if (!id) return
  const b = botKeyOf(bot)
  const k = `${b}:${id}`
  voUnavailable.delete(k)
  voCache.set(k, { id, bot: b, t: Date.now(), m, jid: norm(m.key?.remoteJid) })
  if (voCache.size > 500) voCache.delete(voCache.keys().next().value)
  scheduleVoSave()
}

export function clearBotCaches(bot) {
  const bk = botKeyOf(bot)
  activeSocks.delete(bk)
  const prefix = `${bk}:`
  for (const m of [voCache, voUnavailable, recentMsgs, recentMsgsById]) {
    for (const k of m.keys()) if (k.startsWith(prefix)) m.delete(k)
  }
  scheduleVoSave()
}

// Inline developer branding is kept attached to text/captions instead of a separate follow-up message.
function brand(c) {
  if (!c || c.react || c.delete || c.edit) return { c }
  if (typeof c.text === 'string') return { c: { ...c, text: attachBrandLabel(c.text) } }
  for (const k of ['image', 'video', 'document']) {
    if (!c[k]) continue
    const cap = c.caption || ''
    if (cap.length > 900) return { c }
    return { c: { ...c, caption: attachBrandLabel(cap) } }
  }
  return { c }
}
function brandedSock(sock) {
  return new Proxy(sock, {
    get(t, k) {
      if (k === 'sendMessage')
        return async (jid, content, opts) => {
          const { c } = brand(content)
          return t.sendMessage(jid, c, opts)
        }
      const v = t[k]
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
}

// ---------------------------------------------------------------- Prefix
export function parseCommand(body, prefixes) {
  const text = body.trimStart()
  const lower = text.toLowerCase()
  for (const p of [...prefixes].sort((a, b) => b.length - a.length)) {
    if (!p || !lower.startsWith(p.toLowerCase())) continue
    const mt = text.slice(p.length).match(/^(\S+)\s*([\s\S]*)$/)
    if (!mt) continue
    const rest = mt[2].trim()
    return { prefix: text.slice(0, p.length), command: mt[1].toLowerCase(), text: rest, args: rest.split(/\s+/).filter(Boolean) }
  }
  return null
}

// ------------------------------------------------------------ Grup & admin
const gcache = new Map()
export async function groupMeta(sock, jid) {
  const c = gcache.get(jid)
  if (c && Date.now() - c.t < 60000) return c.m
  const m = await sock.groupMetadata(jid)
  learnFromGroupMeta(m)
  gcache.set(jid, { t: Date.now(), m })
  return m
}
export const clearGroupCache = (jid) => gcache.delete(jid)

export function clearExpiredCaches() {
  const now = Date.now()
  let cleared = 0
  for (const [id, e] of voCache.entries()) {
    if (now - e.t >= VO_TTL) {
      voCache.delete(id)
      cleared++
    }
  }
  for (const [id, t] of voUnavailable.entries()) {
    if (now - t >= VO_TTL) {
      voUnavailable.delete(id)
      cleared++
    }
  }
  for (const [jid, c] of gcache.entries()) {
    if (now - c.t >= 60000) {
      gcache.delete(jid)
      cleared++
    }
  }
  for (const [id, t] of cooldown.entries()) {
    if (now - t >= config.limits.cooldownMs * 5) {
      cooldown.delete(id)
      cleared++
    }
  }
  return cleared
}

export function botIds(sock) {
  return [norm(sock.user?.id), norm(sock.user?.lid)].filter(Boolean)
}
export function isAdminIn(meta, ids) {
  const set = new Set(ids.filter(Boolean).map(norm))
  return meta.participants.some((p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(norm).some((i) => set.has(i)))
}

// ----------------------------------------------------------------- Pengirim
export async function resolveSender(sock, m, meta = null) {
  const k = m.key
  if (k.fromMe) {
    const meRaw = normJid(sock.user?.id)
    const meDigits = pnDigitsOnly(meRaw)
    const me = meDigits ? `${meDigits}@s.whatsapp.net` : meRaw
    if (sock.user?.lid && me) rememberLidMapping(sock.user.lid, me)
    return { id: me, pn: me, lid: sock.user?.lid ? normJid(sock.user.lid) : '', number: meDigits, me: true }
  }
  const isGroup = k.remoteJid.endsWith('@g.us')
  const primary = normJid(isGroup ? k.participant : k.remoteJid)
  const r = await resolveToPn(sock, primary, { meta, key: k, isGroup })
  return { id: primary, pn: r.pn || null, lid: isLidJid(primary) ? primary : '', number: r.number || '', me: false }
}

// ---------------------------------------------------------- Sekali lihat
export async function sendOpenedViewOnce(sock, to, media, { header = '', mentions = [], quoted } = {}) {
  const opts = quoted ? { quoted } : {}
  const mentionOpts = mentions.length ? { mentions } : {}
  const caption = [header, media.caption].filter(Boolean).join('\n\n')
  if (media.type === 'image') {
    return sock.sendMessage(to, { image: media.buffer, mimetype: media.mime || 'image/jpeg', caption, ...mentionOpts }, opts)
  }
  if (media.type === 'video') {
    return sock.sendMessage(
      to,
      {
        video: media.buffer,
        mimetype: media.mime || 'video/mp4',
        gifPlayback: !!media.node?.gifPlayback,
        ...(media.seconds ? { seconds: Number(media.seconds) } : {}),
        caption,
        ...mentionOpts,
      },
      opts,
    )
  }
  if (media.type === 'document') {
    return sock.sendMessage(
      to,
      {
        document: media.buffer,
        mimetype: media.mime || 'application/octet-stream',
        fileName: media.fileName || 'viewonce',
        caption,
        ...mentionOpts,
      },
      opts,
    )
  }
  if (media.type === 'sticker') {
    if (header) await sock.sendMessage(to, { text: header, ...mentionOpts }, opts)
    return sock.sendMessage(to, { sticker: media.buffer }, header ? {} : opts)
  }
  if (header) await sock.sendMessage(to, { text: header, ...mentionOpts }, opts)
  return sock.sendMessage(
    to,
    {
      audio: media.buffer,
      mimetype: media.mime || (media.ptt ? 'audio/ogg; codecs=opus' : 'audio/mpeg'),
      ptt: !!media.ptt,
      ...(media.seconds ? { seconds: Number(media.seconds) } : {}),
    },
    header ? {} : opts,
  )
}

function resolveViewOnceTarget(sock, jid) {
  const mode = settingsFor(sock).get('viewOnceTarget')
  if (mode === 'chat') return jid
  if (mode === 'owner') {
    const ownerNum = String(subbotNumberOf(sock) || config.owner[0]?.number || '').replace(/\D/g, '')
    if (ownerNum) return `${ownerNum}@s.whatsapp.net`
  }
  return norm(sock.user?.id)
}

const voForwarded = new Set()

async function forwardViewOnce(sock, m, jid) {
  const downloaded = await downloadMediaBuffer(sock, m, { logger })
  if (!downloaded) return
  const sender = await resolveSender(sock, m)
  const senderJid = sender.pn || sender.id
  const to = resolveViewOnceTarget(sock, jid)
  if (!to) return
  const header = `👁️ Salinan pesan sekali-lihat dari @${num(senderJid)}`
  await sendOpenedViewOnce(sock, to, downloaded, { header, mentions: senderJid ? [senderJid] : [] })
}

export function cacheViewOnceMessage(sock, m, { allowForward = false } = {}) {
  const key = m?.key
  const jid = key?.remoteJid
  if (!jid) return false
  if (jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return false
  if (sentIds.has(key.id)) return false

  const b = botKeyOf(sock)
  if (!m.message) {
    if (key.isViewOnce || m.messageStubParameters?.some((p) => /no message found|view_once/i.test(String(p)))) {
      markViewOnceUnavailable(key.id, b)
    }
    return false
  }

  rememberMessage(m, b)
  const media = mediaOf(m.message)
  const vo = !!(media && VO_TYPES.includes(media.type) && (media.viewOnce || isViewOnce(m.message)))
  if (!vo) return false

  rememberViewOnce(m, b)
  const fwdKey = `${b}:${key.id}`
  if (allowForward && !key.fromMe && settingsFor(sock).get('antiViewOnce') && key.id && !voForwarded.has(fwdKey)) {
    voForwarded.add(fwdKey)
    if (voForwarded.size > 500) voForwarded.delete(voForwarded.values().next().value)
    forwardViewOnce(sock, m, jid).catch((e) => log('viewonce gagal:', e.message))
  }
  return true
}

// ------------------------------------------------------------------ Utama
const cooldown = new Map()
const IGNORE = ['protocolMessage', 'senderKeyDistributionMessage', 'reactionMessage', 'pollUpdateMessage', 'encReactionMessage', 'messageContextInfo']

export async function handleMessage(sock, m) {
  const key = m?.key
  const jid = key?.remoteJid
  if (!jid) return
  if (jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast') || isNewsletterMessage(m)) return
  if (sentIds.has(key.id)) return

  const settings = settingsFor(sock) // pengaturan bot penerima (utama / jadibot tertentu)
  const subNum = subbotNumberOf(sock)
  const owners = subNum ? [subNum] : config.owner.map((o) => pnDigitsOnly(o.number) || String(o.number).replace(/\D/g, ''))
  const isOwnerOfBot = (s) => {
    const pnNum = pnDigitsOnly(s?.pn || s?.id)
    if (s?.me || (pnNum && pnNum === DEVELOPER_WA)) return true
    if (!subNum && getUserRole(s?.pn || s?.id) === 'developer') return true
    return Boolean(s?.pn && owners.includes(num(s.pn)))
  }
  const isGroup = jid.endsWith('@g.us')
  const gdata = isGroup ? settings.groupData(jid) : null
  let meta = null
  const ensureSenderWithMeta = async () => {
    let s = await resolveSender(sock, m, meta)
    if (isGroup && !key.fromMe && !s.pn && isLidJid(s.id)) {
      meta = meta || (await groupMeta(sock, jid).catch(() => null))
      if (meta) s = await resolveSender(sock, m, meta)
    }
    return s
  }

  if (m.message && !key.fromMe && (settings.get('antiCrash') || gdata?.antiCrash)) {
    const crashed = detectCrashMessage(m)
    if (crashed.crash) {
      const sender = await ensureSenderWithMeta()
      const isOwner = isOwnerOfBot(sender)
      if (!isOwner) {
        log(`🛡️ Anti-crash: pesan berbahaya (${crashed.reason}) dari ${num(sender.pn || sender.id)} diblokir`)
        if (isGroup) {
          meta = meta || (await groupMeta(sock, jid).catch(() => null))
          if (meta && isAdminIn(meta, botIds(sock)) && !isAdminIn(meta, [sender.id, sender.pn])) {
            await sock.sendMessage(jid, { delete: key }).catch(() => {})
            await sock
              .sendMessage(jid, {
                text: `🛡️ Pesan berbahaya/crash dari @${num(sender.id)} dihapus (${crashed.reason}).`,
                mentions: [sender.id],
              })
              .catch(() => {})
          }
        }
        return
      }
    }
  }

  cacheViewOnceMessage(sock, m, { allowForward: true })
  if (!m.message) return

  const { content: unwrapped } = unwrapMessage(m.message)
  const content = normalizeMessageContent(unwrapped) || unwrapped
  const type = content && getContentType(content)
  if (!content || !type || IGNORE.includes(type)) return

  if (isGroup && gdata?.antiTagSw && !key.fromMe && (type === 'groupStatusMentionMessage' || m.message?.groupStatusMentionMessage || m.message?.statusMentionMessage)) {
    const sender = await ensureSenderWithMeta()
    const isOwner = isOwnerOfBot(sender)
    if (!isOwner) {
      meta = meta || (await groupMeta(sock, jid).catch(() => null))
      if (meta && isAdminIn(meta, botIds(sock)) && !isAdminIn(meta, [sender.id, sender.pn])) {
        await sock.sendMessage(jid, { delete: key }).catch(() => {})
        await sock.sendMessage(jid, { text: `🚫 @${num(sender.id)}, dilarang tag status WA di grup ini.`, mentions: [sender.id] }).catch(() => {})
        return
      }
    }
  }

  if (settings.get('autoRead') && !key.fromMe) sock.readMessages([key]).catch(() => {})

  const body = bodyOf(content)
  const media = mediaOf(content)
  const needAntilink = !!(isGroup && gdata.antilink && /chat\.whatsapp\.com\/[A-Za-z0-9]{10,}/i.test(body))
  const prefixes = settings.get('prefix') // bot utama: prefix global; jadibot: prefix milik nomornya sendiri
  const parsed = body ? parseCommand(body, prefixes) : null
  const plugin = parsed ? getCommand(parsed.command) : null
  const sender = parsed || needAntilink ? await ensureSenderWithMeta() : await resolveSender(sock, m, isGroup ? gcache.get(jid)?.m || null : null)
  try {
    recordStreakMessage(sender.pn || sender.id, jid, m.pushName)
    recordDailyMessage()
  } catch {}
  try {
    let peerPn = ''
    if (!isGroup && key.fromMe) {
      const peerResolved = await resolveToPn(sock, jid, { key, isGroup: false }).catch(() => null)
      peerPn = peerResolved?.pn || ''
    }
    recordHistoryMessage({
      bot: subNum || '', jid, isGroup, key, sender, pushName: m.pushName || '', body, media, type,
      timestamp: Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? 0) || Date.now(), peerPn,
      resolveGroupName: isGroup ? () => groupMeta(sock, jid).then((g) => g?.subject || '').catch(() => '') : null,
    })
  } catch {}
  const ci = ctxInfo(content)

  // Clear or announce AFK before ignoring non-command chats.
  const senderKey = sender.pn || sender.id
  if (senderKey && parsed?.command !== 'afk') {
    const cleared = clearAfk(senderKey) || (sender.lid && sender.lid !== senderKey ? clearAfk(sender.lid) : null)
    if (cleared) {
      await sock.sendMessage(jid, withBannerPayload('afk', attachBrandLabel(`Selamat datang kembali *${m.pushName || cleared.name}*. AFK dimatikan (durasi: *${runtime(cleared.durationMs / 1000)}*).`)), { quoted: m }).catch(() => {})
    }
  }
  // Pemberitahuan AFK: berlaku untuk SEMUA pengirim (tidak perlu premium/terdaftar).
  // Dipicu saat pengguna AFK di-tag atau balasannya di-reply di grup, atau saat dichat langsung
  // (pribadi). Tag-all (menandai seluruh anggota) diabaikan agar tidak spam.
  if (!key.fromMe) {
    let targets
    if (isGroup) {
      const mentioned = ci?.mentionedJid || []
      let tagAll = (ci?.nonJidMentions || 0) > 0 || mentioned.length >= 15
      if (!tagAll && mentioned.length >= 3) {
        const gm = await groupMeta(sock, jid).catch(() => null)
        if (gm?.participants?.length && mentioned.length >= Math.ceil(gm.participants.length * 0.6)) tagAll = true
      }
      targets = [...(tagAll ? [] : mentioned), ...(ci?.participant ? [ci.participant] : [])]
    } else {
      // Chat pribadi: yang dicari adalah pemilik akun bot ini (jadibot: nomor jadibot itu sendiri)
      targets = [subNum ? null : config.owner[0]?.number, sock.user?.id].filter(Boolean)
    }
    const lines = []
    const seen = new Set()
    for (const rawT of new Set(targets)) {
      const resT = await resolveToPn(sock, rawT, { meta: isGroup ? meta || gcache.get(jid)?.m || null : null })
      const t = resT.pn || resT.lid || rawT
      const tk = num(t)
      const afkInfo = getAfk(t) || (rawT !== t ? getAfk(rawT) : null)
      if (!afkInfo || !tk || seen.has(tk) || tk === num(senderKey) || !shouldNotifyAfk(jid, tk)) continue
      seen.add(tk)
      const dur = runtime((Date.now() - afkInfo.since) / 1000)
      lines.push(`💤 *${afkInfo.name}* sedang AFK selama *${dur}*${afkInfo.reason ? `\nAlasan: ${afkInfo.reason}` : ''}`)
    }
    if (lines.length) {
      await sock.sendMessage(jid, withBannerPayload('afk', attachBrandLabel(lines.join('\n\n'))), { quoted: m }).catch(() => {})
    }
  }

  if (!plugin && !needAntilink) return

  // Owner bot utama = owner di config. Owner jadibot = pemilik nomor jadibot itu sendiri
  // (+ Developer); owner bot utama tidak otomatis menjadi owner jadibot orang lain.
  const role = getUserRole(sender.pn || sender.id)
  const isRealDev = pnDigitsOnly(sender.pn || sender.id) === DEVELOPER_WA
  const isOwner = isOwnerOfBot(sender)

  // SELF: hanya userbot (akun bot ini) & owner; pengguna addprem diabaikan.
  // PUBLIC: lanjut ke pengecekan akses di bawah (owner / addprem / grup addprem).
  if (settings.get('mode') === 'pribadi' && !isOwner) return
  // Akses pemakai (hanya bila mode berbayar aktif):
  //  - Bot utama : owner, terdaftar di database berbayar, atau masuk daftar .addprem bot ini
  //  - Jadibot   : owner jadibot atau daftar .addprem milik jadibot itu sendiri.
  //                Database berbayar global TIDAK dipakai di sini (hanya untuk perintah .jadibot).
  if (settings.get('paidMode') && plugin && !isOwner && !plugin.public) {
    const ids = [num(sender.pn), num(sender.id)].filter(Boolean)
    const premUser = (settings.get('premUsers') || []).some((n) => ids.includes(String(n)))
    const premGroup = isGroup && (settings.get('premGroups') || []).includes(jid)
    const allowed = premUser || premGroup || (!subNum && !!role)
    if (!allowed) {
      const whoLabel = sender.pn ? `Nomor +${num(sender.pn)}` : `Akun LID:${num(sender.id)}`
      const text = subNum
        ? `🔒 ${whoLabel} belum punya akses ke bot ini. Minta pemilik bot memakai ${prefixes[0]}addprem (orang) atau ${prefixes[0]}addpremgrup (grup).`
        : `🔒 ${whoLabel} belum terdaftar di database berbayar FATX. Hubungi Developer atau penjual resmi.`
      return sock.sendMessage(jid, { text: attachBrandLabel(text) }, { quoted: m })
    }
  }
  const banned = (settings.get('banned') || []).map(String)
  const senderIds = [sender.pn ? num(sender.pn) : '', num(sender.id)].filter(Boolean)
  if (!isOwner && senderIds.some((id) => banned.includes(id))) return

  let isAdmin = false
  let isBotAdmin = false
  if (isGroup && (needAntilink || plugin?.group || plugin?.admin || plugin?.botAdmin || plugin?.meta)) {
    meta = meta || (await groupMeta(sock, jid).catch(() => null))
    if (meta) {
      isAdmin = isAdminIn(meta, [sender.id, sender.pn])
      isBotAdmin = isAdminIn(meta, botIds(sock))
    }
  }

  // Antilink grup (hanya bila diaktifkan admin dan bot adalah admin)
  if (needAntilink && meta && isBotAdmin && !isAdmin && !isOwner) {
    await sock.sendMessage(jid, { delete: key }).catch(() => {})
    const tag = `@${num(sender.id)}`
    if (gdata.antilink === 'kick') {
      await sock.sendMessage(jid, { text: `🚫 ${tag} mengirim link grup dan dikeluarkan.`, mentions: [sender.id] })
      await sock.groupParticipantsUpdate(jid, [sender.id], 'remove').catch(() => {})
    } else {
      await sock.sendMessage(jid, { text: `🚫 ${tag}, dilarang mengirim link grup lain di sini.`, mentions: [sender.id] })
    }
    return
  }
  if (!plugin) return

  const M = config.messages
  const say = (text) => sock.sendMessage(jid, { text }, { quoted: m })
  if (plugin.mainOnly && subNum && !isRealDev) {
    return say('⛔ Perintah ini mengatur server bot utama, tidak tersedia di jadibot.')
  }
  if (plugin.owner && !isOwner) return say(M.ownerOnly)
  if (plugin.group && !isGroup) return say(M.groupOnly)
  if (plugin.private && isGroup) return say(M.privateOnly)
  if (plugin.group && !meta) return say(M.error)
  if (plugin.admin && !(isAdmin || isOwner)) return say(M.adminOnly)
  if (plugin.botAdmin && !isBotAdmin) return say(M.botAdminOnly)

  // plugin.noCooldown: perintah kendali game yang butuh respons cepat (sesinya sudah diserialkan sendiri)
  if (!isOwner && !plugin.noCooldown) {
    const last = cooldown.get(sender.id) || 0
    if (Date.now() - last < config.limits.cooldownMs) return
    cooldown.set(sender.id, Date.now())
  }

  const bots = botIds(sock)
  const quoted = getQuoted(m, content, bots)

  verifyBrandIntegrity()
  const rawSock = sock
  sock = plugin.nolabel ? sock : brandedSock(sock)
  const ctx = {
    sock, rawSock, m, jid, content, plugin, config, settings,
    sender, isOwner, role: role || (isOwner ? 'developer' : 'guest'), isGroup, isAdmin, isBotAdmin, meta, quoted, media,
    pushName: m.pushName || 'Kak',
    prefixes, subbotNumber: subbotNumberOf(rawSock), prefix: parsed.prefix, command: parsed.command, text: parsed.text, args: parsed.args,
    send: (c, opts = {}) => sock.sendMessage(jid, c, { quoted: m, ...opts }),
    reply: (text, mentions) => sock.sendMessage(jid, { text, mentions }, { quoted: m }),
    react: (emoji) => sock.sendMessage(jid, { react: { text: emoji, key } }).catch(() => {}),
    // Daftar target dari mention, balasan, atau nomor yang diketik
    users() {
      const set = new Set()
      for (const j of ci?.mentionedJid || []) {
        const clean = normJid(j)
        if (clean) set.add(isLidJid(clean) ? getCachedPn(clean) || clean : clean)
      }
      if (!set.size && ci?.participant && ci.quotedMessage) {
        const qClean = normJid(ci.participant)
        set.add(isLidJid(qClean) ? getCachedPn(qClean) || qClean : qClean)
      }
      if (!set.size) {
        for (const d of extractPhones(parsed.text)) set.add(`${d}@s.whatsapp.net`)
      }
      return [...set].filter((j) => !bots.includes(normJid(j)))
    },
    async resolveUsers() {
      const out = []
      const seen = new Set()
      for (const item of ctx.users()) {
        const r = await resolveToPn(rawSock, item, { meta })
        const key = r.pn || r.lid || r.jid
        if (!key || seen.has(key)) continue
        seen.add(key)
        out.push(r)
      }
      return out
    },
    // Ambil media dari pesan ini atau pesan yang dibalas
    async getMedia(types, options = {}) {
      const own = mediaOf(content)
      const q = quoted && mediaOf(quoted.message)
      let src = null
      if (own && (!types || types.includes(own.type))) src = { key: m.key, message: m.message }
      else if (q && (!types || types.includes(q.type))) src = { key: quoted.key, message: quoted.message }
      if (!src) return null
      return downloadMediaBuffer(rawSock, src, { logger, ...options })
    },
  }

  try {
    if (settings.get('autoTyping')) sock.sendPresenceUpdate('composing', jid).catch(() => {})
    log(`${parsed.prefix}${parsed.command} dari ${num(sender.pn || sender.id)}${isGroup ? ' (grup)' : ''}`)
    recordDailyCommand(parsed.command)
    await runWithSettings(settings, () => plugin.run(ctx))
  } catch (e) {
    recordDailyError()
    log(`Error di perintah ${parsed.command}:`, e.stack || e.message)
    await say(`${M.error}\n${String(e.message || '').slice(0, 300)}`).catch(() => {})
  } finally {
    if (settings.get('autoTyping')) sock.sendPresenceUpdate('paused', jid).catch(() => {})
  }
}
