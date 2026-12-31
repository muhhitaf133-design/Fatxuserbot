// Pembungkus yt-dlp dan ffmpeg. yt-dlp menangani TikTok, Instagram, YouTube,
// Facebook, Twitter/X, SoundCloud, dan ratusan situs lain.
//
// Strategi anti-gagal:
//  • YouTube  : runtime JS (node) untuk yt-dlp + beberapa "player client" bergantian + cookies.txt otomatis.
//  • TikTok   : link pendek (vt/vm.tiktok.com) di-resolve sendiri, lalu yt-dlp (biasa & impersonate),
//               lalu layanan cadangan (tikwm) bila server ditolak TikTok.
//  • Pesan error dijelaskan dengan bahasa yang jelas (bukan sekadar "Link tidak didukung").
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import dns from 'node:dns/promises'
import net from 'node:net'
import path from 'node:path'
import config from '../config.js'
import { caps } from './bootstrap.js'
import { fmtBytes, getBuffer, log, sleep } from './utils.js'

const MB = 1024 * 1024
const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'

export function run(cmd, args, { timeout = 120000, maxBuffer = 64 * MB } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer }, (err, stdout, stderr) => {
      if (!err) return resolve({ stdout, stderr })
      err.full = String(stderr || err.message)
      if (err.code === 'ENOENT') err.message = `"${cmd}" belum terpasang. Lihat README bagian Instalasi.`
      else if (err.killed) err.message = 'Proses terlalu lama dan dihentikan (timeout).'
      else {
        const lines = err.full.trim().split('\n').filter(Boolean)
        err.message = lines.slice(-2).join('\n').replace(/^ERROR:\s*/i, '').slice(0, 300)
      }
      reject(err)
    })
  })
}

export const ff = (args, opts) => run(config.tools.ffmpeg, ['-y', '-loglevel', 'error', ...args], { timeout: 180000, ...opts })

// Antrian: batasi jumlah download yang berjalan bersamaan
let active = 0
const waiting = []
export async function limited(fn) {
  if (active >= config.limits.concurrent) await new Promise((r) => waiting.push(r))
  else active++
  try {
    return await fn()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}

// ------------------------------------------------------------------ Opsi umum yt-dlp
// cookies.txt dicari otomatis: config.tools.cookies, ./cookies.txt, ./data/cookies.txt
export function cookiesPath() {
  const list = [config.tools.cookies, 'cookies.txt', path.join(config.dataDir, 'cookies.txt')].filter(Boolean).map((p) => path.resolve(p))
  return list.find((p) => fs.existsSync(p))
}

// `dir` = folder kerja sementara. cookies disalin ke sana karena yt-dlp menulis ulang file cookies
// saat selesai (dua proses bersamaan bisa merusak file aslinya).
function common(dir) {
  const a = ['--no-warnings', '--no-progress', '--no-colors', '--socket-timeout', '20', '--retries', '3']
  // YouTube sekarang butuh runtime JavaScript untuk memecahkan tantangan. Bot ini jalan di Node, jadi pakai itu.
  if (caps.jsRuntimes) a.push('--js-runtimes', `node:${caps.node}`)
  if (config.tools.ffmpeg && (config.tools.ffmpeg !== 'ffmpeg' || fs.existsSync(config.tools.ffmpeg))) {
    a.push('--ffmpeg-location', config.tools.ffmpeg)
  }
  const ck = cookiesPath()
  if (ck && dir) {
    const copy = path.join(dir, 'cookies.txt')
    try {
      fs.copyFileSync(ck, copy)
      a.push('--cookies', copy)
    } catch {}
  }
  if (config.tools.proxy) a.push('--proxy', config.tools.proxy)
  return a
}

export const hostOf = (u) => {
  try {
    return new URL(u).hostname.toLowerCase()
  } catch {
    return ''
  }
}
export const isYouTube = (u) => /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(hostOf(u))
export const isTikTok = (u) => /(^|\.)tiktok\.com$/.test(hostOf(u))

// Blokir alamat internal (SSRF): tanpa ini siapa pun di mode global bisa menyuruh server
// membuka 127.0.0.1 / jaringan privat / metadata cloud lewat .dl
const PRIVATE = [
  /^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^::1?$/, /^f[cd][0-9a-f]{2}:/i, /^fe80:/i, /^::ffff:(127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\./i,
]
export async function assertPublicUrl(url) {
  let u
  try {
    u = new URL(url)
  } catch {
    throw new Error('Link tidak valid.')
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Hanya link http/https yang didukung.')
  if (process.env.FATX_ALLOW_PRIVATE === '1') return
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address)
  if (!addrs.length) throw new Error('Alamat situs tidak ditemukan.')
  if (addrs.some((a) => PRIVATE.some((re) => re.test(a)))) throw new Error('Link itu mengarah ke alamat internal dan ditolak.')
}
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fatx-dl-'))
export const rmDir = (dir) => {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {}
}

// ------------------------------------------------------------------ Pesan error yang jelas
export function explainError(raw) {
  const t = String(raw?.full || raw?.message || raw || '')
  if (/confirm your age|age-restricted|inappropriate for some users/i.test(t)) return 'Video dibatasi usia: hanya bisa diunduh bila owner memasang cookies.txt dari akun yang sudah login.'
  if (/Sign in to confirm|not a bot|--cookies-from-browser|--cookies for the authentication/i.test(t))
    return 'YouTube menolak server bot ini (verifikasi anti-bot untuk IP server/VPS). Owner perlu menaruh file cookies.txt di folder bot (lihat README: "Cookies YouTube") atau memakai proxy residensial.'
  if (/Private video|members-only|Join this channel|If you've been granted access/i.test(t)) return 'Video itu privat / khusus member, tidak bisa diunduh.'
  if (/not made this video available in your country|geo.?restrict|blocked it in your country/i.test(t)) return 'Video ini diblokir di wilayah server bot.'
  if (/Video unavailable|has been removed|account associated.*terminated|copyright/i.test(t)) return 'Video tidak tersedia (dihapus / diblokir pemiliknya).'
  if (/live event will begin|Premieres in|is live/i.test(t)) return 'Video ini siaran langsung / belum tayang, belum bisa diunduh.'
  if (/Requested format is not available|No video formats|n challenge|Signature solving/i.test(t))
    return 'Format video tidak bisa diambil. Biasanya yt-dlp usang: coba .updateytdlp lalu ulangi.'
  if (/HTTP Error 429|Too Many Requests/i.test(t)) return 'Terlalu banyak permintaan ke situs tujuan. Coba lagi beberapa menit lagi.'
  if (/IP address is blocked|blocked from accessing this post/i.test(t)) return 'Situs menolak IP server bot ini. Coba lagi nanti atau pakai proxy.'
  if (/Unsupported URL/i.test(t)) return 'Link tidak dikenali atau tidak bisa dibuka dari server bot. Pastikan link-nya lengkap dan postingan tidak privat.'
  if (/login|log in|private|Requires authentication|rate-limit reached/i.test(t)) return 'Konten ini butuh login (privat). Owner bisa menaruh cookies.txt agar bisa diakses.'
  if (/timeout|timed out/i.test(t)) return 'Proses terlalu lama dan dihentikan. Coba lagi.'
  return String(raw?.message || raw || 'Unduhan gagal.').slice(0, 300)
}

// ------------------------------------------------------------------ Pencarian
async function searchWith(prefix, query, n) {
  const dir = tmpDir()
  try {
    const { stdout } = await run(config.tools.ytdlp, [...common(dir), '--flat-playlist', '-J', `${prefix}${n}:${query}`], { timeout: 60000 })
    return (JSON.parse(stdout).entries || []).filter(Boolean)
  } finally {
    rmDir(dir)
  }
}

export async function search(query, n = 5) {
  const entries = await searchWith('ytsearch', query, n)
  return entries.map((e) => ({
    id: e.id,
    title: e.title,
    duration: e.duration,
    channel: e.channel || e.uploader || '-',
    views: e.view_count,
    url: e.url?.startsWith('http') ? e.url : `https://www.youtube.com/watch?v=${e.id}`,
  }))
}

// Cadangan untuk lagu bila YouTube menolak server: cari di SoundCloud.
// Utamakan durasi yang mirip, lalu lagu penuh (>= 45 detik), lalu hasil pertama yang tersedia.
export async function searchSoundCloud(query, wantSec) {
  const entries = await searchWith('scsearch', query, 6)
  const ok = entries
    .map((e) => ({
      id: e.id,
      title: e.title,
      duration: Number(e.duration) || 0,
      channel: e.uploader || e.channel || '-',
      url: e.webpage_url || (e.url?.startsWith('http') ? e.url : null),
    }))
    .filter((r) => r.url)
  if (!ok.length) return null
  if (!wantSec) return ok.find((r) => r.duration >= 45) || ok[0]
  return (
    ok.find((r) => r.duration >= wantSec * 0.7 && r.duration <= wantSec * 1.4) ||
    ok.find((r) => r.duration >= 45) ||
    ok[0]
  )
}

// ------------------------------------------------------------------ Unduh via yt-dlp
async function ytdlpDownload(url, { audio = false, maxItems = config.limits.maxItems, extra = [] } = {}) {
  const dir = tmpDir()
  const args = [
    ...common(dir),
    ...extra,
    '-o', path.join(dir, '%(autonumber)03d-%(id)s.%(ext)s'),
    '--max-filesize', `${config.limits.maxFileMB}M`,
    '--playlist-end', String(maxItems),
  ]
  if (isYouTube(url)) args.push('--no-playlist')
  if (audio) args.push('-x', '--audio-format', 'mp3', '--audio-quality', '5', '-f', 'ba/b')
  else args.push('-f', 'bv*+ba/b', '-S', 'res:720,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4')
  args.push('--', url)
  try {
    await run(config.tools.ytdlp, args, { timeout: config.limits.downloadTimeoutMs })
  } catch (e) {
    rmDir(dir)
    throw e
  }
  const files = fs
    .readdirSync(dir)
    .filter((f) => !f.endsWith('.part') && f !== 'cookies.txt')
    .sort()
    .map((f) => path.join(dir, f))
  return { dir, files }
}

// YouTube: coba beberapa "player client" bergantian. Tiap client punya kelemahan berbeda terhadap
// pemblokiran IP server, jadi bila satu ditolak, yang lain sering lolos.
const YT_ATTEMPTS = [
  [], // bawaan yt-dlp (tv_samsung + visionos, atau client login bila ada cookies)
  ['--extractor-args', 'youtube:player_client=android_vr,tv,tv_simply'],
  ['--extractor-args', 'youtube:player_client=web_safari,mweb,web_embedded'],
]
const YT_FATAL = /Private video|has been removed|account associated.*terminated|copyright|Premieres in|live event will begin|members-only/i

async function fetchYouTube(url, opts) {
  let last
  const t0 = Date.now()
  for (const [i, extra] of YT_ATTEMPTS.entries()) {
    if (i && Date.now() - t0 > config.limits.downloadTimeoutMs) break // jangan menahan antrian terlalu lama
    try {
      const res = await ytdlpDownload(url, { ...opts, extra })
      if (res.files.length) return res
      rmDir(res.dir)
      last = new Error('Tidak ada file yang berhasil diunduh (mungkin melebihi batas ukuran).')
      break
    } catch (e) {
      last = e
      log(`yt-dlp YouTube percobaan ${i + 1}/${YT_ATTEMPTS.length} gagal:`, String(e.full || e.message).trim().split('\n').slice(-3).join(' | ').slice(0, 400))
      if (YT_FATAL.test(e.full || e.message)) break
    }
  }
  last.message = explainError(last)
  last._explained = true
  throw last
}

// ------------------------------------------------------------------ TikTok
// Ikuti redirect link pendek (vt./vm.tiktok.com) sendiri, ambil URL video asli.
export async function resolveTikTok(url) {
  let cur = url
  for (let i = 0; i < 6; i++) {
    if (!isTikTok(cur)) break // tidak pernah mengikuti redirect keluar dari tiktok.com
    const r = await fetch(cur, {
      redirect: 'manual',
      headers: { 'user-agent': MOBILE_UA, 'accept-language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000),
    })
    const loc = r.headers.get('location')
    if (loc && r.status >= 300 && r.status < 400) {
      const next = new URL(loc, cur).toString()
      if (!isTikTok(next)) break
      cur = next
      if (/\/(video|photo)\/\d+/.test(cur)) break
      continue
    }
    if (r.ok) {
      // hanya tag canonical / og:url (bukan sembarang link di halaman, agar tidak salah ambil video lain)
      const html = (await r.text()).slice(0, 400000)
      const m = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) || html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i)
      if (m && isTikTok(m[1]) && /\/(video|photo)\/\d+/.test(m[1])) cur = m[1]
    }
    break
  }
  return isTikTok(cur) && /\/(video|photo)\/\d+/.test(cur) ? cur.split('?')[0] : url
}

// Layanan cadangan (tikwm) bila TikTok menolak IP server.
async function tikwmDownload(url, { audio = false, maxItems = config.limits.maxItems } = {}) {
  let j
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://www.tikwm.com/api/', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': MOBILE_UA },
      body: new URLSearchParams({ url, hd: '1' }),
      signal: AbortSignal.timeout(25000),
    })
    j = await r.json().catch(() => null)
    if (j?.code === 0 && j.data) break
    if (/limit/i.test(j?.msg || '')) {
      await sleep(1500) // batas 1 permintaan/detik
      continue
    }
    break
  }
  if (!j || j.code !== 0 || !j.data) throw new Error(j?.msg || 'layanan cadangan TikTok tidak merespons')
  const d = j.data
  const abs = (u) => (u ? (u.startsWith('http') ? u : new URL(u, 'https://www.tikwm.com').toString()) : null)
  const dir = tmpDir()
  const files = []
  const save = async (u, name) => {
    const buf = await getBuffer(u)
    if (buf.length > config.limits.maxFileMB * MB) throw new Error(`Ukuran file ${fmtBytes(buf.length)} melebihi batas ${config.limits.maxFileMB} MB.`)
    const f = path.join(dir, name)
    fs.writeFileSync(f, buf)
    files.push(f)
  }
  try {
    if (audio) {
      const m = abs(d.music || d.music_info?.play)
      if (!m) throw new Error('Audio TikTok tidak tersedia.')
      await save(m, `001-${d.id}.mp3`)
    } else if (Array.isArray(d.images) && d.images.length) {
      for (const [i, u] of d.images.slice(0, maxItems).entries()) await save(abs(u), `${String(i + 1).padStart(3, '0')}-${d.id}.jpg`)
    } else {
      const v = abs(d.hdplay || d.play || d.wmplay)
      if (!v) throw new Error('Video TikTok tidak tersedia.')
      await save(v, `001-${d.id}.mp4`)
    }
  } catch (e) {
    rmDir(dir)
    throw e
  }
  return { dir, files }
}

async function fetchTikTok(url, opts) {
  const canonical = await resolveTikTok(url).catch((e) => {
    log('resolve TikTok gagal:', e.message)
    return url
  })
  const attempts = [[]]
  if (caps.impersonate) attempts.push(['--impersonate', 'chrome'])
  let last
  for (const [i, extra] of attempts.entries()) {
    try {
      const res = await ytdlpDownload(canonical, { ...opts, extra })
      if (res.files.length) return res
      rmDir(res.dir)
    } catch (e) {
      last = e
      log(`yt-dlp TikTok percobaan ${i + 1}/${attempts.length} gagal:`, String(e.full || e.message).trim().split('\n').slice(-2).join(' | ').slice(0, 300))
    }
  }
  try {
    log('TikTok: memakai layanan cadangan (tikwm)')
    return await tikwmDownload(canonical, opts)
  } catch (e) {
    log('tikwm gagal:', e.message)
    last ||= e
  }
  const raw = String(last.full || last.message)
  last.message = /Unsupported URL|tikwm|layanan cadangan|Url parsing|Video TikTok/i.test(raw)
    ? 'Video TikTok tidak bisa diambil dari server bot ini (TikTok menolak server, layanan cadangan juga gagal). Pastikan postingan publik, lalu coba lagi nanti.'
    : explainError(last)
  last._explained = true
  throw last
}

// ------------------------------------------------------------------ Pintu utama
export async function fetchMedia(url, opts = {}) {
  url = String(url).replace(/[)\]>.,;!]+$/, '')
  try {
    await assertPublicUrl(url)
    if (isTikTok(url)) return await fetchTikTok(url, opts)
    if (isYouTube(url)) return await fetchYouTube(url, opts)
    return await ytdlpDownload(url, opts)
  } catch (e) {
    if (!e._explained) {
      log('unduhan gagal:', String(e.full || e.message).trim().split('\n').slice(-3).join(' | ').slice(0, 500))
      e.message = explainError(e)
      e._explained = true
    }
    throw e
  }
}

export function kindOf(file) {
  const e = path.extname(file).toLowerCase()
  if (['.mp4', '.mkv', '.webm', '.mov'].includes(e)) return 'video'
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(e)) return 'image'
  if (['.mp3', '.m4a', '.opus', '.ogg', '.aac', '.wav'].includes(e)) return 'audio'
  return 'document'
}

export async function sendFile(ctx, file, caption = '', fileName) {
  const size = fs.statSync(file).size
  if (size > config.limits.maxFileMB * MB) throw new Error(`Ukuran file ${fmtBytes(size)} melebihi batas ${config.limits.maxFileMB} MB.`)
  const src = { url: file }
  const kind = kindOf(file)
  const ext = path.extname(file).toLowerCase()
  if (kind === 'video') return ctx.send({ video: src, caption, mimetype: 'video/mp4' })
  if (kind === 'image') return ctx.send({ image: src, caption })
  if (kind === 'audio')
    return ctx.send({
      audio: src,
      mimetype: ext === '.mp3' ? 'audio/mpeg' : ext === '.m4a' ? 'audio/mp4' : 'audio/ogg',
      fileName: fileName || path.basename(file),
    })
  return ctx.send({ document: src, mimetype: 'application/octet-stream', fileName: fileName || path.basename(file), caption })
}
