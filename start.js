// Supervisor Auto-Healing: menjalankan index.js dengan MALLOC_ARENA_MAX=2
// (mencegah crash glibc munmap_chunk di Docker), mencatat statistik crash, dan
// menyalakan ulang otomatis dengan jeda backoff eksponensial.
// Kode keluar 0 = berhenti total (.shutdown), 2 = restart cepat yang diminta.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const DATA_DIR = path.resolve('data')
const HEAL_FILE = path.join(DATA_DIR, 'healing.json')
const BACKOFF_MS = [2000, 4000, 8000, 15000, 30000]

let crashes = []
let restarts = 0

function saveTelemetry(patch) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    let cur = {}
    try {
      cur = JSON.parse(fs.readFileSync(HEAL_FILE, 'utf8'))
    } catch {}
    fs.writeFileSync(HEAL_FILE, JSON.stringify({ ...cur, ...patch }, null, 2))
  } catch {}
}

function run() {
  const child = spawn(process.execPath, ['index.js'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      MALLOC_ARENA_MAX: process.env.MALLOC_ARENA_MAX || '2',
      FATX_RESTART_COUNT: String(restarts),
    },
  })

  child.on('exit', (code, signal) => {
    if (code === 0) return process.exit(0)
    restarts++
    const now = Date.now()
    crashes = crashes.filter((t) => now - t < 120000)

    if (code === 2) {
      saveTelemetry({ restarts, lastRestartAt: now, lastExitCode: code, lastSignal: signal || null })
      return setTimeout(run, 1500)
    }

    crashes.push(now)
    const idx = Math.min(BACKOFF_MS.length - 1, Math.max(0, crashes.length - 1))
    const delayMs = crashes.length > 10 ? 60000 : BACKOFF_MS[idx]
    saveTelemetry({
      restarts,
      consecutiveRecentCrashes: crashes.length,
      lastCrashAt: now,
      lastExitCode: code,
      lastSignal: signal || null,
    })
    console.error(`[AUTO-HEAL] Bot berhenti (code=${code ?? 'null'}, signal=${signal ?? 'none'}). Memulai ulang dalam ${delayMs / 1000} detik...`)
    setTimeout(run, delayMs)
  })
}

run()
