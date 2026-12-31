// Menyiapkan yt-dlp dan ffmpeg otomatis (cocok untuk panel Pterodactyl yang tidak punya keduanya).
// yt-dlp SELALU dipakai dari folder bin/ (bukan versi bawaan sistem yang biasanya sudah usang)
// dan diperbarui otomatis, karena YouTube/TikTok sering berubah dan versi lama pasti error.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import config from '../config.js'
import { log } from './utils.js'

const sh = (cmd, args, timeout = 15000) =>
  new Promise((r) => execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (e, stdout, stderr) => r({ ok: !e, stdout: String(stdout || ''), stderr: String(stderr || '') })))

const works = async (cmd, arg = '-version') => (await sh(cmd, [arg])).ok

// Kemampuan yt-dlp yang terdeteksi (diisi saat start, dipakai lib/media.js)
export const caps = { version: '', jsRuntimes: false, impersonate: false, node: process.execPath }

const BIN_DIR = path.resolve('bin')
const LOCAL = path.join(BIN_DIR, 'yt-dlp')
const STAMP = path.join(BIN_DIR, '.checked')
const touch = () => { try { fs.writeFileSync(STAMP, String(Date.now())) } catch {} }

function assetNames() {
  const arm = os.arch() === 'arm64'
  return arm ? ['yt-dlp_linux_aarch64', 'yt-dlp_musllinux_aarch64'] : ['yt-dlp_linux', 'yt-dlp_musllinux']
}

async function download() {
  fs.mkdirSync(BIN_DIR, { recursive: true })
  let lastErr
  for (const file of assetNames()) {
    try {
      log(`⬇️  Mengunduh yt-dlp (${file})...`)
      const r = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${file}`, { redirect: 'follow', signal: AbortSignal.timeout(180000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const tmp = LOCAL + '.new'
      fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()))
      fs.chmodSync(tmp, 0o755)
      if (!(await works(tmp, '--version'))) throw new Error('binary tidak bisa dijalankan di server ini')
      fs.renameSync(tmp, LOCAL)
      return true
    } catch (e) {
      lastErr = e
      log(`⚠️  ${file} gagal: ${e.message}`)
    }
  }
  throw lastErr
}

// Perbarui yt-dlp. Mengembalikan teks hasil untuk ditampilkan.
export async function updateYtdlp() {
  const before = caps.version
  if (fs.existsSync(LOCAL) && config.tools.ytdlp === LOCAL) {
    const r = await sh(LOCAL, ['-U'], 120000)
    if (!r.ok) {
      // -U gagal (mis. tidak ada izin tulis): unduh ulang manual
      await download()
    }
  } else {
    const r = await sh(config.tools.ytdlp, ['-U'], 120000)
    if (!r.ok) throw new Error((r.stderr || 'update gagal').trim().split('\n').pop())
  }
  await detect()
  touch()
  return caps.version === before ? `yt-dlp sudah versi terbaru (${caps.version})` : `yt-dlp diperbarui ${before} → ${caps.version}`
}

async function detect() {
  const v = await sh(config.tools.ytdlp, ['--version'])
  caps.version = v.stdout.trim()
  const help = (await sh(config.tools.ytdlp, ['--help'], 30000)).stdout
  caps.jsRuntimes = /--js-runtimes/.test(help)
  const imp = (await sh(config.tools.ytdlp, ['--list-impersonate-targets'], 30000)).stdout
  caps.impersonate = /curl_cffi/i.test(imp) && !/curl_cffi\s+\(unavailable\)/i.test(imp)
}

async function ensureYtdlp() {
  const custom = config.tools.ytdlp && config.tools.ytdlp !== 'yt-dlp' // path khusus dari pengguna
  if (!custom) {
    try {
      if (!fs.existsSync(LOCAL)) await download()
      config.tools.ytdlp = LOCAL
    } catch (e) {
      // gagal unduh: pakai yt-dlp bawaan sistem bila ada
      if (!(await works('yt-dlp', '--version'))) throw e
      log('⚠️  Memakai yt-dlp bawaan sistem (mungkin usang):', e.message)
    }
  }
  await detect()
  // perbarui bila binary lokal berumur > 12 jam
  if (config.tools.ytdlp === LOCAL) {
    const last = fs.existsSync(STAMP) ? Number(fs.readFileSync(STAMP, 'utf8')) || 0 : fs.statSync(LOCAL).mtimeMs
    const age = Date.now() - last
    if (age > 12 * 3600 * 1000) await updateYtdlp().then((m) => log('🔄', m), (e) => log('⚠️  Update yt-dlp gagal:', e.message))
  }
  if (!caps.jsRuntimes) log('⚠️  yt-dlp ini terlalu lama untuk YouTube. Jalankan .updateytdlp')
}

async function ensureFfmpeg() {
  if (await works(config.tools.ffmpeg)) return
  const mod = await import('ffmpeg-static')
  if (!mod.default) throw new Error('ffmpeg-static tidak menyediakan binary')
  config.tools.ffmpeg = mod.default
}

export async function ensureTools() {
  await ensureYtdlp().then(
    () => log(`✅ yt-dlp siap (${caps.version}${caps.jsRuntimes ? ', js-runtime: node' : ''})`),
    (e) => log('⚠️  yt-dlp belum siap, downloader nonaktif:', e.message),
  )
  await ensureFfmpeg().then(() => log('✅ ffmpeg siap'), (e) => log('⚠️  ffmpeg belum siap, fitur media terbatas:', e.message))
  // pembaruan berkala (YouTube/TikTok sering berubah)
  setInterval(() => updateYtdlp().then((m) => log('🔄', m), () => {}), 12 * 3600 * 1000).unref()
}
