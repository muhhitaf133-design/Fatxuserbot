// Persists JSON atomically with .bak recovery, cleans stale tmp/RVO files, and watches RSS/socket health.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import config from '../config.js'
import { cleanupAllExpiredRvo } from '../src/rvo/storage.js'
import { fmtBytes, log, runtime } from './utils.js'

const TEMP_MAX_AGE_MS = 30 * 60 * 1000
const CHECK_INTERVAL_MS = 5 * 60 * 1000
const STALE_CONN_MS = 3 * 60 * 1000

const state = {
  startedAt: Date.now(),
  restarts: Number(process.env.FATX_RESTART_COUNT || 0),
  totalHeals: 0,
  cleanedFiles: 0,
  freedBytes: 0,
  socketReconnects: 0,
  lastLagMs: 0,
  lastCheckAt: null,
  connectedAt: null,
  disconnectedAt: Date.now(),
  connState: 'connecting',
  events: [],
}

export function recordHeal(kind, detail) {
  state.totalHeals++
  state.events.push({ t: Date.now(), kind, detail })
  if (state.events.length > 25) state.events.shift()
  log(`🩹 Auto-heal [${kind}]: ${detail}`)
}

export function noteConnection(status) {
  state.connState = status
  if (status === 'open') {
    state.connectedAt = Date.now()
    state.disconnectedAt = null
  } else if (status === 'close' || status === 'connecting') {
    if (!state.disconnectedAt) state.disconnectedAt = Date.now()
    if (status === 'close') state.socketReconnects++
  }
}

export function readJsonSafe(file, fallback) {
  const bak = `${file}.bak`
  if (fs.existsSync(file)) {
    try {
      const raw = fs.readFileSync(file, 'utf8')
      if (raw.trim()) return JSON.parse(raw)
    } catch {}
    if (fs.existsSync(bak)) {
      try {
        const recovered = JSON.parse(fs.readFileSync(bak, 'utf8'))
        fs.copyFileSync(bak, file)
        recordHeal('json-recovery', `Memulihkan ${path.basename(file)} dari cadangan .bak`)
        return recovered
      } catch {}
    }
  } else if (fs.existsSync(bak)) {
    try {
      const recovered = JSON.parse(fs.readFileSync(bak, 'utf8'))
      fs.copyFileSync(bak, file)
      recordHeal('json-recovery', `Memulihkan ${path.basename(file)} yang hilang dari .bak`)
      return recovered
    } catch {}
  }
  return structuredClone(fallback)
}

export function atomicWriteJson(file, data) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const json = JSON.stringify(data, null, 2)
  const tmp = `${file}.tmp`
  const bak = `${file}.bak`
  fs.writeFileSync(tmp, json, 'utf8')
  if (fs.existsSync(file)) {
    try {
      const cur = fs.readFileSync(file, 'utf8')
      if (cur.trim()) {
        JSON.parse(cur)
        fs.copyFileSync(file, bak)
      }
    } catch {}
  }
  fs.renameSync(tmp, file)
}

function dirSize(target) {
  try {
    const st = fs.statSync(target)
    if (!st.isDirectory()) return st.size
    return fs.readdirSync(target).reduce((sum, f) => sum + dirSize(path.join(target, f)), 0)
  } catch {
    return 0
  }
}

export function cleanStaleTemp(maxAgeMs = TEMP_MAX_AGE_MS) {
  const now = Date.now()
  let removed = 0
  let freedBytes = 0
  const tmpRoot = os.tmpdir()

  const fatxTmp = path.join(tmpRoot, 'fatx')
  if (fs.existsSync(fatxTmp)) {
    for (const entry of fs.readdirSync(fatxTmp)) {
      const full = path.join(fatxTmp, entry)
      try {
        const st = fs.statSync(full)
        if (now - st.mtimeMs >= maxAgeMs) {
          freedBytes += dirSize(full)
          fs.rmSync(full, { recursive: true, force: true })
          removed++
        }
      } catch {}
    }
  }

  try {
    for (const entry of fs.readdirSync(tmpRoot)) {
      if (!/^fatx-(?:dl|tovid|flutter)-/.test(entry)) continue
      const full = path.join(tmpRoot, entry)
      try {
        const st = fs.statSync(full)
        if (now - st.mtimeMs >= maxAgeMs) {
          freedBytes += dirSize(full)
          fs.rmSync(full, { recursive: true, force: true })
          removed++
        }
      } catch {}
    }
  } catch {}

  if (removed > 0) {
    state.cleanedFiles += removed
    state.freedBytes += freedBytes
    recordHeal('tmp-cleanup', `Menghapus ${removed} berkas sementara (${fmtBytes(freedBytes)})`)
  }
  return { removed, freedBytes }
}

let watchdogStarted = false

export function startWatchdog({ onStaleSocket, clearCaches } = {}) {
  if (watchdogStarted) return
  watchdogStarted = true

  cleanupAllExpiredRvo()
  let expected = Date.now() + 30000
  setInterval(() => {
    const now = Date.now()
    state.lastLagMs = Math.max(0, now - expected)
    expected = now + 30000
  }, 30000).unref()

  // Pemeriksaan kesehatan & pemulihan berkala tiap 5 menit
  setInterval(() => {
    state.lastCheckAt = Date.now()
    cleanStaleTemp(TEMP_MAX_AGE_MS)
    try {
      const rvoPurge = cleanupAllExpiredRvo()
      if (rvoPurge.removed > 0) {
        recordHeal('rvo-retention', `Menghapus ${rvoPurge.removed} file RVO (>21 hari, ${fmtBytes(rvoPurge.freedBytes)})`)
      }
    } catch {}

    const rssMb = process.memoryUsage().rss / (1024 * 1024)
    if (rssMb > 950) {
      recordHeal('memory-restart', `RSS mencapai ${rssMb.toFixed(0)} MB, melakukan restart bersih`)
      setTimeout(() => process.exit(2), 500)
      return
    }
    if (rssMb > 700) {
      clearCaches?.()
      if (typeof global.gc === 'function') global.gc()
      recordHeal('memory-trim', `RSS tinggi (${rssMb.toFixed(0)} MB), cache sementara dibersihkan`)
    }

    if (state.connState !== 'open' && state.disconnectedAt && Date.now() - state.disconnectedAt > STALE_CONN_MS) {
      state.disconnectedAt = Date.now()
      recordHeal('socket-watchdog', 'Koneksi WhatsApp macet > 3 menit, memicu penyambungan ulang')
      try {
        onStaleSocket?.()
      } catch {}
    }
  }, CHECK_INTERVAL_MS).unref()
}

export function runManualHeal({ clearCaches } = {}) {
  const { removed, freedBytes } = cleanStaleTemp(0)
  const cleared = clearCaches?.() || 0
  if (typeof global.gc === 'function') global.gc()
  recordHeal('manual-heal', `Bersih ${removed} tmp (${fmtBytes(freedBytes)}), ${cleared} entri cache kedaluwarsa`)
  return { removed, freedBytes, cleared }
}

export function verifyDataIntegrity() {
  const files = ['settings.json', 'products.json', 'orders.json', 'testi.json']
  const report = []
  for (const name of files) {
    const f = path.join(config.dataDir, name)
    if (!fs.existsSync(f)) {
      report.push({ name, ok: true, status: 'kosong (default)' })
      continue
    }
    try {
      JSON.parse(fs.readFileSync(f, 'utf8'))
      report.push({ name, ok: true, status: fs.existsSync(`${f}.bak`) ? 'valid + backup' : 'valid' })
    } catch {
      report.push({ name, ok: false, status: 'rusak' })
    }
  }
  return report
}

export function getHealthReport() {
  const mem = process.memoryUsage()
  let crashInfo = null
  try {
    const hf = path.join(config.dataDir, 'healing.json')
    if (fs.existsSync(hf)) crashInfo = JSON.parse(fs.readFileSync(hf, 'utf8'))
  } catch {}
  return {
    uptime: runtime(process.uptime()),
    restarts: state.restarts,
    totalHeals: state.totalHeals,
    cleanedFiles: state.cleanedFiles,
    freedBytes: fmtBytes(state.freedBytes),
    socketReconnects: state.socketReconnects,
    connState: state.connState,
    lastLagMs: state.lastLagMs,
    rss: fmtBytes(mem.rss),
    heapUsed: fmtBytes(mem.heapUsed),
    dataIntegrity: verifyDataIntegrity(),
    crashInfo,
    recentEvents: state.events.slice(-6).reverse(),
  }
}
