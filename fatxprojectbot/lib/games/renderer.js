// Renderer gambar game. Urutan upaya:
//   1. Chromium headless lewat Puppeteer (satu browser bersama, halaman ditutup setelah tiap render,
//      browser ditutup otomatis saat idle agar RAM VPS bebas).
//   2. sharp (SVG -> PNG, sudah jadi dependensi proyek) bila Chromium tidak bisa dijalankan.
//   3. null -> pemanggil mengirim tampilan teks.
// Hanya satu render berjalan pada satu waktu (antrean) untuk membatasi pemakaian RAM/CPU.
import fs from 'node:fs'

const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d)
const IDLE_MS = num(process.env.FATX_GAME_IDLE_MS, 30000) // tutup Chromium setelah idle
const SCALE = num(process.env.FATX_GAME_SCALE, 1.5) // ketajaman gambar (1 = hemat, 2 = tajam)
const RENDER_TIMEOUT = num(process.env.FATX_GAME_TIMEOUT_MS, 25000)
const MAX_QUEUE = num(process.env.FATX_GAME_QUEUE, 8)
// FATX_GAME_RENDERER: sharp (bawaan, ringan) | auto (Chromium dulu, sharp cadangan) | chromium | text (hanya teks)
// Chromium TIDAK ikut dipasang secara bawaan (berat di disk/RAM). Untuk memakainya: pasang chromium sistem atau
// `npm i puppeteer-core`, lalu set FATX_GAME_RENDERER=auto.
const FORCE = String(process.env.FATX_GAME_RENDERER || 'sharp').toLowerCase()
const FAIL_LIMIT = 3 // setelah 3x gagal beruntun, Chromium dilewati sementara
const COOLDOWN_MS = 5 * 60 * 1000

const BASE_ARGS = [
  '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-software-rasterizer',
  '--disable-extensions', '--disable-background-networking', '--disable-default-apps', '--disable-sync', '--disable-translate',
  '--disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints', '--metrics-recording-only', '--mute-audio',
  '--no-first-run', '--no-zygote', '--hide-scrollbars', '--force-color-profile=srgb', '--renderer-process-limit=1',
  '--js-flags=--max-old-space-size=96',
]
const SYSTEM_PATHS = [
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  '/snap/bin/chromium', '/usr/lib/chromium/chromium', '/usr/lib/chromium-browser/chromium-browser',
  '/opt/google/chrome/chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

const stats = { via: null, exec: null, execSource: null, lastError: null, renders: 0, chromiumOk: 0, sharpOk: 0, failures: 0, disabledUntil: 0, lastMs: 0 }
let browser = null
let launching = null
let idleTimer = null
let puppeteerMod = null
let sharpMod = null
let chain = Promise.resolve()
let pending = 0

async function loadPuppeteer() {
  if (puppeteerMod) return puppeteerMod
  for (const name of ['puppeteer-core', 'puppeteer']) {
    try { const m = await import(name); puppeteerMod = m.default || m; return puppeteerMod } catch {}
  }
  throw new Error('Paket puppeteer-core belum terpasang (jalankan: npm install)')
}

async function resolveExecutable() {
  for (const k of ['FATX_CHROMIUM_PATH', 'CHROMIUM_PATH', 'PUPPETEER_EXECUTABLE_PATH', 'CHROME_PATH']) {
    const p = process.env[k]
    if (p && fs.existsSync(p)) return { path: p, source: `env ${k}`, args: [], headless: true }
  }
  for (const p of SYSTEM_PATHS) if (fs.existsSync(p)) return { path: p, source: 'sistem', args: [], headless: true }
  try {
    const m = await import('@sparticuz/chromium')
    const chromium = m.default || m
    try { chromium.setGraphicsMode = false } catch {}
    const p = await chromium.executablePath()
    if (p && fs.existsSync(p)) return { path: p, source: '@sparticuz/chromium', args: chromium.args || [], headless: chromium.headless ?? 'shell' }
  } catch (e) { stats.sparticuzError = String(e.message || e).slice(0, 160) }
  try {
    const pp = await loadPuppeteer()
    const p = pp.executablePath?.()
    if (p && fs.existsSync(p)) return { path: p, source: 'puppeteer bawaan', args: [], headless: true }
  } catch {}
  throw new Error('Chromium tidak ditemukan. Set FATX_CHROMIUM_PATH, pasang chromium, atau jalankan npm install (membawa @sparticuz/chromium).')
}

async function getBrowser() {
  if (browser?.connected !== false && browser) return browser
  if (launching) return launching
  launching = (async () => {
    const pp = await loadPuppeteer()
    const ex = await resolveExecutable()
    stats.exec = ex.path
    stats.execSource = ex.source
    const args = [...new Set([...BASE_ARGS, ...ex.args.filter((a) => !/single-process/.test(a))])]
    const b = await pp.launch({
      executablePath: ex.path, headless: ex.headless, args, timeout: 30000, protocolTimeout: RENDER_TIMEOUT,
      handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, defaultViewport: null,
    })
    b.on('disconnected', () => { if (browser === b) browser = null })
    browser = b
    return b
  })()
  try { return await launching } finally { launching = null }
}

export async function closeBrowser() {
  clearTimeout(idleTimer)
  idleTimer = null
  const b = browser
  browser = null
  if (!b) return
  try { await Promise.race([b.close(), new Promise((r) => setTimeout(r, 3000))]) } catch {}
  try { b.process()?.kill('SIGKILL') } catch {}
}
process.on('exit', () => { try { browser?.process()?.kill('SIGKILL') } catch {} })

const armIdle = () => {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => closeBrowser().catch(() => {}), IDLE_MS)
  idleTimer.unref?.()
}

async function viaChromium(svg, w, h) {
  const b = await getBrowser()
  const page = await b.newPage()
  try {
    await page.setJavaScriptEnabled(false)
    await page.setViewport({ width: Math.ceil(w), height: Math.ceil(h), deviceScaleFactor: SCALE })
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#080c1a}svg{display:block}</style></head><body>${svg}</body></html>`, { waitUntil: 'domcontentloaded', timeout: RENDER_TIMEOUT })
    const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: w, height: h }, captureBeyondViewport: false })
    return Buffer.from(buf)
  } finally {
    await page.close().catch(() => {}) // bersihkan halaman setelah render
  }
}

async function viaSharp(svg) {
  if (!sharpMod) sharpMod = (await import('sharp')).default
  return sharpMod(Buffer.from(svg), { density: Math.round(72 * SCALE) }).png({ compressionLevel: 9 }).toBuffer()
}

const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timeout ${ms}ms`)), ms).unref?.())])

async function doRender({ svg, w, h }) {
  const t0 = Date.now()
  stats.renders++
  if (FORCE === 'text') return { buffer: null, via: null, note: 'FATX_GAME_RENDERER=text' }
  if (FORCE !== 'sharp' && Date.now() >= stats.disabledUntil) {
    try {
      const buf = await withTimeout(viaChromium(svg, w, h), RENDER_TIMEOUT + 5000, 'Chromium')
      stats.chromiumOk++; stats.failures = 0; stats.via = 'chromium'; stats.lastError = null; stats.lastMs = Date.now() - t0
      armIdle()
      return { buffer: buf, via: 'chromium' }
    } catch (e) {
      stats.lastError = String(e.message || e).split('\n')[0].slice(0, 200)
      stats.failures++
      await closeBrowser() // browser bermasalah: tutup total, luncurkan ulang pada render berikutnya
      if (stats.failures >= FAIL_LIMIT) { stats.disabledUntil = Date.now() + COOLDOWN_MS; stats.failures = 0 }
    }
  }
  if (FORCE === 'chromium') return { buffer: null, via: null, note: stats.lastError || 'Chromium gagal (FATX_GAME_RENDERER=chromium)' }
  try {
    const buf = await withTimeout(viaSharp(svg), 15000, 'sharp')
    stats.sharpOk++; stats.via = 'sharp'; stats.lastMs = Date.now() - t0
    return { buffer: buf, via: 'sharp', note: stats.lastError }
  } catch (e) {
    stats.sharpError = String(e.message || e).slice(0, 160)
    return { buffer: null, via: null, note: stats.lastError || stats.sharpError }
  }
}

// view = { svg, w, h }. Selalu resolve (tidak melempar); buffer null bila semua cara gagal.
export function render(view) {
  if (pending >= MAX_QUEUE) return Promise.resolve({ buffer: null, via: null, note: 'Antrean render penuh, coba lagi sebentar.' })
  pending++
  const job = chain.then(() => doRender(view)).catch((e) => ({ buffer: null, via: null, note: String(e.message || e) }))
  chain = job.then(() => {}, () => {})
  return job.finally(() => { pending-- })
}

export const rendererStatus = () => ({ ...stats, force: FORCE, scale: SCALE, idleMs: IDLE_MS, pending, browserOpen: !!browser })
export const renderPending = () => pending
