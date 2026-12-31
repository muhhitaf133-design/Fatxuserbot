import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ff } from './media.js'
import { log, rmFiles, tmpFile } from './utils.js'

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sticker-worker.js')
const ZENZXZ_BASE = 'https://api.zenzxz.my.id/maker'

/** Runs lib/sticker-worker.js in an isolated process so native sharp/webp errors cannot crash the bot. */
export function runStickerWorker(mode, inBuffer, meta = {}) {
  return new Promise((resolve, reject) => {
    const inPath = inBuffer ? tmpFile('bin') : ''
    const outPath = tmpFile(mode === 'toimg' || mode === 'bratframe' ? 'png' : 'webp')
    if (inBuffer) fs.writeFileSync(inPath, inBuffer)
    execFile(process.execPath, [WORKER, mode, inPath, outPath, JSON.stringify(meta)], { timeout: 60000 }, (err, _so, se) => {
      try {
        if (err) return reject(new Error((se || err.message || 'sticker worker failed').trim()))
        resolve(fs.readFileSync(outPath))
      } finally {
        rmFiles(inPath, outPath)
      }
    })
  })
}

function isMediaBuffer(buf, contentType) {
  if (!Buffer.isBuffer(buf) || buf.length < 200) return false
  const ct = String(contentType || '').toLowerCase()
  if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) return false
  return true
}

/** Fetches a Brat image or video buffer from api.zenzxz.my.id; returns null when unavailable. */
export async function fetchZenzxzBrat(endpoint, text, { timeoutMs = 9000, fetchImpl = fetch } = {}) {
  const clean = String(text || '').trim()
  if (!clean) return null
  try {
    const url = `${ZENZXZ_BASE}/${endpoint}?text=${encodeURIComponent(clean)}`
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return null
    const contentType = res.headers?.get?.('content-type') || ''
    const buffer = Buffer.from(await res.arrayBuffer())
    if (!isMediaBuffer(buffer, contentType)) return null
    return { buffer, contentType: contentType.toLowerCase() }
  } catch (e) {
    log(`brat API (${endpoint}) fallback lokal:`, e.message)
    return null
  }
}

async function convertVideoBuffer(inBuf, inExt, targetFormat) {
  const inPath = tmpFile(inExt)
  const outPath = tmpFile(targetFormat)
  fs.writeFileSync(inPath, inBuf)
  try {
    if (targetFormat === 'webp') {
      await ff([
        '-i', inPath,
        '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '75', '-loop', '0', '-an',
        '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=white',
        outPath,
      ])
    } else {
      await ff([
        '-i', inPath,
        '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '32', '-an',
        '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=white',
        outPath,
      ])
    }
    return fs.readFileSync(outPath)
  } finally {
    rmFiles(inPath, outPath)
  }
}

/** Generates a Brat image sticker buffer (tries api.zenzxz.my.id/maker/brat, falls back to local renderer). */
export async function generateBratImage(text, { bg = '#ffffff', useApi = true, fetchImpl = fetch } = {}) {
  if (useApi && bg === '#ffffff') {
    const api = await fetchZenzxzBrat('brat', text, { fetchImpl })
    if (api) {
      if (api.contentType.includes('webp')) return { buffer: api.buffer, ext: 'webp', source: 'api' }
      const webp = await runStickerWorker('sticker', api.buffer, { pack: 'FATX', author: 'Brat', type: 'FULL', quality: 82 })
      return { buffer: webp, ext: 'webp', source: 'api' }
    }
  }
  const buffer = await runStickerWorker('brat', null, { text, bg })
  return { buffer, ext: 'webp', source: 'local' }
}

/** Generates an animated Brat sticker/video buffer ('webp' for WhatsApp, 'webm' for Telegram). */
export async function generateBratVideo(text, { bg = '#ffffff', format = 'webp', useApi = true, fetchImpl = fetch } = {}) {
  if (useApi && bg === '#ffffff') {
    const api = await fetchZenzxzBrat('bratvid', text, { fetchImpl })
    if (api) {
      const isWebm = api.contentType.includes('webm') || (api.buffer[0] === 0x1a && api.buffer[1] === 0x45)
      const isWebp = api.contentType.includes('webp')
      if (format === 'webm' && isWebm) return { buffer: api.buffer, ext: 'webm', source: 'api' }
      if (format === 'webp' && isWebp) return { buffer: api.buffer, ext: 'webp', source: 'api' }
      const inExt = isWebm ? 'webm' : isWebp ? 'webp' : api.contentType.includes('gif') ? 'gif' : 'mp4'
      const converted = await convertVideoBuffer(api.buffer, inExt, format)
      return { buffer: converted, ext: format, source: 'api' }
    }
  }

  const words = String(text || '').trim().split(/\s+/).filter(Boolean).slice(0, 12)
  const dir = tmpFile('bratd')
  fs.mkdirSync(dir, { recursive: true })
  const out = tmpFile(format)
  try {
    for (let i = 0; i < words.length; i++) {
      const chunk = words.slice(0, i + 1).join(' ')
      const frame = await runStickerWorker('bratframe', null, { text: chunk, bg })
      fs.writeFileSync(path.join(dir, `f_${String(i + 1).padStart(3, '0')}.png`), frame)
    }
    const fps = format === 'webm' && words.length > 6 ? String(Math.max(2, Math.ceil(words.length / 2.8))) : '2'
    if (format === 'webm') {
      await ff([
        '-framerate', fps,
        '-i', path.join(dir, 'f_%03d.png'),
        '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '32', '-an',
        out,
      ])
    } else {
      await ff([
        '-framerate', fps,
        '-i', path.join(dir, 'f_%03d.png'),
        '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '75', '-loop', '0', '-an',
        out,
      ])
    }
    return { buffer: fs.readFileSync(out), ext: format, source: 'local' }
  } finally {
    rmFiles(dir, out)
  }
}
