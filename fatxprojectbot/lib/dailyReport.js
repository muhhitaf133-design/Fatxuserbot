// Pencatat aktivitas harian ringan & penjadwal laporan harian otomatis ke chat pribadi owner.
import config from '../config.js'
import { getGithubBackupStatus } from './githubBackup.js'
import { getActiveSock } from './handler.js'
import { listJadibots } from './jadibot.js'
import { settings } from './store.js'
import { fmtBytes, log, runtime } from './utils.js'

function tz() {
  return config.bot?.timezone || 'Asia/Makassar'
}

function localParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const get = (t) => parts.find((p) => p.type === t)?.value || '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hm: `${get('hour')}:${get('minute')}`,
  }
}

const stats = {
  date: localParts().date,
  messages: 0,
  commands: 0,
  errors: 0,
  cmdCounts: new Map(),
}

function rollDayIfNeeded() {
  const today = localParts().date
  if (stats.date !== today) {
    stats.date = today
    stats.messages = 0
    stats.commands = 0
    stats.errors = 0
    stats.cmdCounts.clear()
  }
}

export function recordDailyMessage() {
  rollDayIfNeeded()
  stats.messages++
}

export function recordDailyCommand(cmd) {
  rollDayIfNeeded()
  stats.commands++
  if (!cmd) return
  const key = String(cmd).toLowerCase()
  stats.cmdCounts.set(key, (stats.cmdCounts.get(key) || 0) + 1)
}

export function recordDailyError() {
  rollDayIfNeeded()
  stats.errors++
}

export function buildDailyReportText() {
  rollDayIfNeeded()
  const mem = process.memoryUsage()
  const jadibots = listJadibots()
  const gh = getGithubBackupStatus()
  const topCmds = [...stats.cmdCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cmd, n], i) => `${i + 1}. \`${cmd}\` (${n}x)`)

  const ghLine = gh.configured
    ? `${gh.lastStatus} (${gh.repo})`
    : 'belum diatur'

  const autoOn = settings.get('autoReport') ? `ON (${settings.get('autoReportTime') || '21:00'})` : 'OFF'
  const dateLabel = new Date().toLocaleString('id-ID', {
    timeZone: tz(),
    dateStyle: 'full',
    timeStyle: 'short',
  })

  return (
    `📊 *LAPORAN HARIAN ${config.bot?.name || 'FATX'}*\n` +
    `🗓️ ${dateLabel}\n\n` +
    `⚙️ *Sistem*\n` +
    `• Uptime: *${runtime(process.uptime())}*\n` +
    `• RAM: *${fmtBytes(mem.rss)}* (heap ${fmtBytes(mem.heapUsed)})\n` +
    `• Jadibot aktif: *${jadibots.length}*\n` +
    `• Backup GitHub: *${ghLine}*\n\n` +
    `📈 *Aktivitas Hari Ini*\n` +
    `• Pesan diproses: *${stats.messages.toLocaleString('id-ID')}*\n` +
    `• Perintah dijalankan: *${stats.commands.toLocaleString('id-ID')}*\n` +
    `• Error perintah: *${stats.errors}*\n` +
    (topCmds.length ? `• Top fitur:\n${topCmds.map((x) => `  ${x}`).join('\n')}\n` : '') +
    `\n🔔 Auto-lapor: *${autoOn}*`
  )
}

let reportTimer = null
let lastSentDate = ''

export function startDailyReportScheduler() {
  if (reportTimer) return
  reportTimer = setInterval(async () => {
    try {
      if (!settings.get('autoReport')) return
      const targetHm = String(settings.get('autoReportTime') || '21:00')
      const { date, hm } = localParts()
      if (hm !== targetHm || lastSentDate === date) return

      const sock = getActiveSock('main')
      const ownerNum = String(config.owner?.[0]?.number || '').replace(/\D/g, '')
      const targetJid = ownerNum ? `${ownerNum}@s.whatsapp.net` : sock?.user?.id
      if (!sock || !targetJid) return

      lastSentDate = date
      await sock.sendMessage(targetJid, { text: buildDailyReportText() })
      log(`📊 Laporan harian terkirim otomatis ke +${ownerNum || 'self'}`)
    } catch (e) {
      log('⚠️ Gagal kirim laporan harian otomatis:', e?.message || e)
    }
  }, 60_000)
  reportTimer.unref?.()
}
