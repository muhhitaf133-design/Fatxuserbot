import fs from 'node:fs'
import readline from 'node:readline'
import config from './config.js'
import logger from './lib/logger.js'
import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
  makeCacheableSignalKeyStore,
  getBinaryNodeChild,
} from './lib/wa.js'
import { settings } from './lib/store.js'
import { onParticipants } from './lib/participants.js'
import { loadPlugins } from './lib/loader.js'
import { requestPairing } from './lib/pairing.js'
import {
  handleMessage,
  trackSent,
  clearGroupCache,
  clearExpiredCaches,
  markViewOnceUnavailable,
  cacheViewOnceMessage,
  getStoredMessage,
} from './lib/handler.js'
import { noteConnection, recordHeal, startWatchdog } from './lib/healing.js'
import { log, num, sleep } from './lib/utils.js'
import { ensureTools } from './lib/bootstrap.js'
import { getBrowserIdentity, registerRvo } from './src/rvo/index.js'
import { disableNewsletter } from './lib/newsletter.js'
import { verifyBrandIntegrity } from './lib/brand.js'
import { printConsoleBanner } from './lib/consoleBanner.js'
import { connectedBanner, pairingBanner, startupBanner } from './lib/consoleUi.js'
import { clearMainSession, resumeSavedJadibots } from './lib/jadibot.js'
import { startTelegramBot } from './lib/telegram.js'
import { startDailyReportScheduler } from './lib/dailyReport.js'
import { autoRestoreMissingFromGitHub, startGithubBackupScheduler } from './lib/githubBackup.js'
import { setPortalConnectionChecker, startWebPortal } from './lib/webPortal.js'

const ask = (q) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    rl.question(q, (a) => {
      rl.close()
      resolve(a.trim())
    })
  })

let pairingNumber = String(config.pairingNumber || '').replace(/\D/g, '')
let activeSock = null
let reconnectTimer = null
let reconnectAttempt = 0
let starting = false

const DEVICE_PROFILES = {
  android: Browsers.android('14'),
  ipad: ['iPad', 'IPAD', '17.0'],
  tablet: ['Android', 'ANDROID_TABLET', '14'],
  chrome: Browsers.ubuntu('Chrome'),
}

function resolveBrowser() {
  const key = String(settings.get('deviceProfile') || 'android').toLowerCase()
  return { key: DEVICE_PROFILES[key] ? key : 'android', browser: DEVICE_PROFILES[key] || DEVICE_PROFILES.android }
}

function cleanupSocket(sock) {
  if (!sock) return
  try {
    sock.ev?.removeAllListeners?.()
  } catch {}
  try {
    sock.ws?.close?.()
  } catch {}
}

function scheduleReconnect(customDelayMs) {
  if (reconnectTimer) return
  reconnectAttempt++
  const base = customDelayMs ?? Math.min(30000, 2000 * 2 ** Math.min(4, reconnectAttempt - 1))
  const delayMs = base + Math.floor(Math.random() * 1000)
  log(`🔄 Menyambung ulang dalam ${(delayMs / 1000).toFixed(1)} detik (percobaan #${reconnectAttempt})...`)
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    start().catch((e) => {
      recordHeal('reconnect-error', e.message)
      scheduleReconnect()
    })
  }, delayMs)
}

async function start() {
  if (starting) return
  starting = true
  try {
    cleanupSocket(activeSock)
    activeSock = null
    noteConnection('connecting')

    const { state, saveCreds } = await useMultiFileAuthState(config.sessionDir)
    const { version } = await fetchLatestBaileysVersion().catch(() => ({}))

    if (!state.creds.registered && !pairingNumber) {
      pairingNumber = (await ask('Masukkan nomor WhatsApp yang akan dihubungkan (contoh 6281234567890): ')).replace(/\D/g, '')
    }

    // Identitas bawaan dipakai, kecuali owner memilih sendiri lewat .device
    const chosen = settings.get('deviceProfileSet') ? resolveBrowser() : null
    const profileKey = chosen?.key || 'bawaan'
    const browser = chosen?.browser || getBrowserIdentity(Boolean(state.creds.registered))
    const sock = makeWASocket({
      version,
      logger,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      browser,
      markOnlineOnConnect: settings.get('alwaysOnline') !== false,
      syncFullHistory: false,
      getMessage: async (key) => getStoredMessage(key),
    })
    activeSock = sock
    disableNewsletter(sock)
    trackSent(sock)

    if (!sock.authState.creds.registered) {
      await sleep(3000)
      try {
        const code = await requestPairing(sock, pairingNumber)
        pairingBanner(code, pairingNumber)
        setTimeout(() => {
          if (activeSock === sock && !sock.authState.creds.registered) process.exit(2)
        }, 120000).unref()
      } catch (e) {
        log(`Gagal meminta kode pairing (${profileKey}):`, e.message, '- mencoba lagi...')
        await sleep(3000)
        process.exit(2)
      }
    }

    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
      if (sock !== activeSock) return
      if (connection === 'open') {
        reconnectAttempt = 0
        noteConnection('open')
        log(`✅ ${config.bot.name} terhubung sebagai ${sock.user?.id} | prefix: ${settings.get('prefix').join(' ')} | mode: ${settings.get('mode')}`)
        connectedBanner([['Nomor', `+${num(sock.user?.id)}`], ['Prefix', settings.get('prefix').join(' ')], ['Mode', settings.get('mode')]])
      }
      if (connection === 'close') {
        noteConnection('close')
        const code = lastDisconnect?.error?.output?.statusCode
        if (code === DisconnectReason.loggedOut) {
          log('Sesi keluar (logout). Menghapus sesi dan memulai ulang untuk pairing baru...')
          clearMainSession()
          process.exit(2)
        }
        log(`Koneksi terputus (${code ?? 'unknown'})`)
        scheduleReconnect(code === DisconnectReason.restartRequired ? 1500 : undefined)
      }
    })

    // Pesan sekali-lihat: untuk perangkat tertaut WhatsApp hanya mengirim stub <unavailable type="view_once">
    // (tanpa isi/kunci media). Dicatat agar .rvo bisa menjelaskan penyebab yang sebenarnya.
    sock.ws.on('CB:message', (node) => {
      try {
        const t = getBinaryNodeChild(node, 'unavailable')?.attrs?.type
        if (t && /view_once/i.test(t)) {
          markViewOnceUnavailable(node.attrs?.id)
          log(`👁️  Pesan sekali-lihat dari ${num(node.attrs?.participant || node.attrs?.from)} tidak dikirim WhatsApp ke perangkat tertaut (type=${t}) — isinya hanya ada di HP utama.`)
        }
      } catch {}
    })

    registerRvo(sock)

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const m of messages) {
        if (type === 'notify') handleMessage(sock, m).catch((e) => log('handler error:', e.message))
        else {
          try {
            cacheViewOnceMessage(sock, m, { allowForward: false })
          } catch {}
        }
      }
    })

    sock.ev.on('messages.update', (updates) => {
      for (const u of updates) {
        if (!u?.key || !u?.update?.message) continue
        try {
          cacheViewOnceMessage(sock, { key: u.key, message: u.update.message }, { allowForward: true })
        } catch {}
      }
    })

    sock.ev.on('group-participants.update', (ev) => onParticipants(sock, ev).catch(() => {}))
    sock.ev.on('groups.update', (list) => list.forEach((g) => g.id && clearGroupCache(g.id)))

    sock.ev.on('call', async (calls) => {
      if (!settings.get('antiCall')) return
      for (const c of calls) {
        if (c.status !== 'offer') continue
        await sock.rejectCall(c.id, c.from).catch(() => {})
        await sock.sendMessage(c.from, { text: config.messages.antiCall }).catch(() => {})
      }
    })
  } finally {
    starting = false
  }
}

verifyBrandIntegrity()
await printConsoleBanner()
startupBanner([
  ['Versi', config.bot.version],
  ['Node', process.version],
  ['Waktu', new Date().toLocaleString('id-ID', { timeZone: config.bot.timezone, dateStyle: 'medium', timeStyle: 'short' })],
])
await ensureTools()
await autoRestoreMissingFromGitHub()
const total = await loadPlugins()
log(`🔌 ${total} fitur dimuat`)
setPortalConnectionChecker(() => Boolean(activeSock?.user))
startWebPortal()
startTelegramBot()
startGithubBackupScheduler()
startDailyReportScheduler()
startWatchdog({
  onStaleSocket: () => {
    cleanupSocket(activeSock)
    activeSock = null
    scheduleReconnect(1500)
  },
  clearCaches: clearExpiredCaches,
})
await start()
resumeSavedJadibots().catch((e) => log('auto-resume jadibot gagal:', e.message))

process.on('unhandledRejection', (e) => log('unhandledRejection:', e?.message || e))
process.on('uncaughtException', (e) => log('uncaughtException:', e?.message || e))
