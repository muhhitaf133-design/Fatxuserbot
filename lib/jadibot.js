import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import logger from './logger.js'
import { isRegistered, normalize62 } from './access.js'
import { requestPairing } from './pairing.js'
import { disableNewsletter } from './newsletter.js'
import {
  cacheViewOnceMessage,
  clearBotCaches,
  clearGroupCache,
  getStoredMessage,
  handleMessage,
  markViewOnceUnavailable,
  trackSent,
} from './handler.js'
import { deleteHistoryStore } from './history.js'
import { onParticipants } from './participants.js'
import { deleteSubbotSettings, subbotSettings } from './store.js'
import { registerRvo, getBrowserIdentity } from '../src/rvo/index.js'
import { deleteRvoStore } from '../src/rvo/storage.js'
import { log, num, sleep } from './utils.js'
import {
  DisconnectReason,
  fetchLatestBaileysVersion,
  getBinaryNodeChild,
  makeCacheableSignalKeyStore,
  makeWASocket,
  useMultiFileAuthState,
} from './wa.js'

const subBots = new Map()
const JADIBOT_ROOT = path.join(config.sessionDir, 'jadibot')

// Hapus sesi autentikasi bot utama saja tanpa menyentuh subfolder session/jadibot/.
export function clearMainSession() {
  if (!fs.existsSync(config.sessionDir)) return
  for (const entry of fs.readdirSync(config.sessionDir)) {
    if (entry === 'jadibot') continue
    fs.rmSync(path.join(config.sessionDir, entry), { recursive: true, force: true })
  }
}
const MAX_JADIBOTS = Math.max(1, Number(process.env.FATX_MAX_JADIBOT || 10))
const PAIRING_TIMEOUT_MS = 120_000

function cleanupEntry(entry) {
  if (!entry) return
  if (entry.reconnectTimer) {
    clearTimeout(entry.reconnectTimer)
    entry.reconnectTimer = null
  }
  if (entry.pairingTimer) {
    clearTimeout(entry.pairingTimer)
    entry.pairingTimer = null
  }
  if (entry.sock) {
    try { entry.sock.ev?.removeAllListeners?.() } catch {}
    try { entry.sock.ws?.close?.() } catch {}
    entry.sock = null
  }
}

export function listJadibots() {
  return [...subBots.entries()].map(([number, info]) => ({
    number,
    status: info.status,
    startedAt: info.startedAt,
    jid: info.sock?.user?.id || '',
  }))
}

export async function stopJadibot(phoneInput) {
  const number = normalize62(phoneInput)
  if (!number) return { ok: false, reason: 'Nomor wajib diawali 62.' }
  const entry = subBots.get(number)
  if (!entry) return { ok: false, reason: `Jadibot +${number} tidak sedang aktif.` }
  entry.stopped = true
  cleanupEntry(entry)
  subBots.delete(number)
  return { ok: true, number }
}

export async function deleteJadibot(phoneInput) {
  const number = normalize62(phoneInput)
  if (!number) return { ok: false, reason: 'Nomor wajib diawali 62.' }
  await stopJadibot(number)
  const dir = path.join(JADIBOT_ROOT, number)
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true })
  deleteSubbotSettings(number)
  deleteRvoStore(number)
  deleteHistoryStore(number)
  clearBotCaches(number)
  return { ok: true, number }
}

export async function startJadibot(phoneInput, { onPairingCode, onConnected } = {}) {
  const number = normalize62(phoneInput)
  if (!number) return { ok: false, reason: 'Nomor jadibot harus diawali 62 (contoh: 6281234567890).' }
  if (!isRegistered(number)) {
    return { ok: false, reason: `Nomor +${number} belum terdaftar di database berbayar. Daftarkan dulu lewat bot Telegram atau Developer.` }
  }

  const existing = subBots.get(number)
  if (existing && ['open', 'connecting', 'reconnecting'].includes(existing.status)) {
    return { ok: false, reason: `Jadibot +${number} sudah aktif (status: ${existing.status}).` }
  }
  if (!existing && subBots.size >= MAX_JADIBOTS) {
    return { ok: false, reason: `Batas maksimal jadibot aktif (${MAX_JADIBOTS}) tercapai agar RAM server tetap stabil.` }
  }
  if (existing) {
    existing.stopped = true
    cleanupEntry(existing)
    subBots.delete(number)
  }

  const sessionDir = path.join(JADIBOT_ROOT, number)
  fs.mkdirSync(sessionDir, { recursive: true })

  const entry = {
    status: 'connecting',
    startedAt: Date.now(),
    stopped: false,
    sock: null,
    reconnectAttempt: 0,
    reconnectTimer: null,
    pairingTimer: null,
  }
  subBots.set(number, entry)

  const cfg = subbotSettings(number)

  const scheduleReconnect = (customDelayMs) => {
    if (entry.stopped || entry.reconnectTimer) return
    entry.status = 'reconnecting'
    entry.reconnectAttempt++
    const base = customDelayMs ?? Math.min(30000, 2000 * 2 ** Math.min(4, entry.reconnectAttempt - 1))
    const delayMs = base + Math.floor(Math.random() * 1000)
    entry.reconnectTimer = setTimeout(() => {
      entry.reconnectTimer = null
      connectSub().catch((e) => {
        log(`jadibot +${number} reconnect gagal:`, e.message)
        scheduleReconnect()
      })
    }, delayMs)
    entry.reconnectTimer.unref?.()
  }

  const connectSub = async () => {
    if (entry.stopped) return null
    cleanupEntry(entry)

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir)
    const { version } = await fetchLatestBaileysVersion().catch(() => ({}))

    const sock = makeWASocket({
      version,
      logger,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      browser: getBrowserIdentity(Boolean(state.creds.registered)),
      markOnlineOnConnect: cfg.get('alwaysOnline') !== false,
      syncFullHistory: false,
      getMessage: async (key) => getStoredMessage(key, number),
    })

    entry.sock = sock
    entry.status = 'connecting'
    sock.subbotNumber = number
    disableNewsletter(sock)
    trackSent(sock)
    registerRvo(sock)

    sock.ev.on('creds.update', () => {
      if (entry.stopped || entry.sock !== sock) return
      saveCreds()
    })

    sock.ws.on('CB:message', (node) => {
      if (entry.stopped || entry.sock !== sock) return
      try {
        const t = getBinaryNodeChild(node, 'unavailable')?.attrs?.type
        if (t && /view_once/i.test(t)) {
          markViewOnceUnavailable(node.attrs?.id, number)
          log(`👁️ [jadibot +${number}] View-once dari ${num(node.attrs?.participant || node.attrs?.from)} tidak dikirim WA ke perangkat tertaut (type=${t})`)
        }
      } catch {}
    })

    sock.ev.on('group-participants.update', (ev) => {
      if (entry.stopped || entry.sock !== sock) return
      onParticipants(sock, ev).catch(() => {})
    })
    sock.ev.on('groups.update', (list) => {
      if (entry.stopped || entry.sock !== sock) return
      list.forEach((g) => g.id && clearGroupCache(g.id))
    })
    sock.ev.on('call', async (calls) => {
      if (entry.stopped || entry.sock !== sock || !cfg.get('antiCall')) return
      for (const call of calls) {
        if (call.status !== 'offer') continue
        await sock.rejectCall(call.id, call.from).catch(() => {})
        await sock.sendMessage(call.from, { text: config.messages.antiCall }).catch(() => {})
      }
    })
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (entry.stopped || entry.sock !== sock) return
      for (const m of messages || []) {
        if (type === 'notify') handleMessage(sock, m).catch((e) => log(`jadibot ${number} err:`, e.message))
        else {
          try { cacheViewOnceMessage(sock, m, { allowForward: false }) } catch {}
        }
      }
    })
    sock.ev.on('messages.update', (updates) => {
      if (entry.stopped || entry.sock !== sock) return
      for (const u of updates || []) {
        if (!u?.key || !u?.update?.message) continue
        try { cacheViewOnceMessage(sock, { key: u.key, message: u.update.message }, { allowForward: true }) } catch {}
      }
    })

    sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
      if (entry.stopped || entry.sock !== sock) return
      if (connection === 'open') {
        entry.status = 'open'
        entry.reconnectAttempt = 0
        if (entry.pairingTimer) {
          clearTimeout(entry.pairingTimer)
          entry.pairingTimer = null
        }
        log(`🤖 Jadibot +${number} terhubung`)
        await onConnected?.(sock)
      } else if (connection === 'close') {
        entry.status = 'closed'
        const code = lastDisconnect?.error?.output?.statusCode
        if (entry.stopped || code === DisconnectReason.loggedOut) {
          cleanupEntry(entry)
          subBots.delete(number)
          if (code === DisconnectReason.loggedOut) {
            fs.rmSync(sessionDir, { recursive: true, force: true })
            deleteSubbotSettings(number)
            deleteRvoStore(number)
            deleteHistoryStore(number)
            clearBotCaches(number)
            log(`🤖 Jadibot +${number} logout — sesi, setting, history & RVO dibersihkan`)
          }
          return
        }
        scheduleReconnect(code === DisconnectReason.restartRequired ? 1500 : undefined)
      }
    })

    let pairingCode = ''
    if (!sock.authState.creds.registered) {
      await sleep(2500)
      if (entry.stopped || entry.sock !== sock) return { ok: false, reason: 'Sesi jadibot dibatalkan.' }
      try {
        pairingCode = await requestPairing(sock, number)
        await onPairingCode?.(pairingCode)
        entry.pairingTimer = setTimeout(() => {
          if (entry.sock === sock && !sock.authState.creds.registered) {
            log(`⏳ Pairing jadibot +${number} kedaluwarsa (2 menit), sesi dihentikan.`)
            stopJadibot(number).catch(() => {})
          }
        }, PAIRING_TIMEOUT_MS)
        entry.pairingTimer.unref?.()
      } catch (e) {
        await stopJadibot(number)
        return { ok: false, reason: `Gagal meminta kode pairing: ${e.message}` }
      }
    }

    return { ok: true, number, pairingCode }
  }

  try {
    return await connectSub()
  } catch (e) {
    entry.stopped = true
    cleanupEntry(entry)
    subBots.delete(number)
    return { ok: false, reason: e?.message || 'Gagal memulai jadibot.' }
  }
}

export async function resumeSavedJadibots() {
  if (!fs.existsSync(JADIBOT_ROOT)) return 0
  let resumed = 0
  for (const dir of fs.readdirSync(JADIBOT_ROOT, { withFileTypes: true })) {
    if (!dir.isDirectory() || subBots.size >= MAX_JADIBOTS) continue
    const number = normalize62(dir.name)
    if (!number || !isRegistered(number)) continue
    const credsPath = path.join(JADIBOT_ROOT, dir.name, 'creds.json')
    if (!fs.existsSync(credsPath)) continue
    try {
      const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'))
      if (!creds?.registered) continue
      const res = await startJadibot(number)
      if (res?.ok) resumed++
      await sleep(1500)
    } catch {}
  }
  if (resumed > 0) log(`🤖 Auto-resume ${resumed} sesi jadibot aktif`)
  return resumed
}
