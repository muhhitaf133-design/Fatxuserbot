import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'

const BRAILLE_MAP = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]

export function findConsolePhoto() {
  for (const name of ['console.jpg', 'console.jpeg', 'console.png', 'console.webp']) {
    const p = path.join(config.assetsDir, name)
    if (fs.existsSync(p)) return p
  }
  for (const name of ['menu.jpg', 'menu.jpeg', 'menu.png', 'menu.webp']) {
    const p = path.join(config.assetsDir, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

/**
 * Mengubah gambar menjadi ASCII titik-titik (Unicode Braille 2x4) dengan Floyd-Steinberg dithering.
 */
export async function renderDotAscii(input, { cols = 38, color = true, invert = false } = {}) {
  const sharp = (await import('sharp')).default
  const safeCols = Math.max(20, Math.min(90, Math.floor(Number(cols) || 38)))
  const rotated = await sharp(input).rotate().toBuffer()
  const meta = await sharp(rotated).metadata()

  const pxW = safeCols * 2
  const rawH = Math.max(4, Math.round(((meta.height || pxW) / (meta.width || pxW)) * pxW))
  const pxH = Math.max(4, Math.round(rawH / 4) * 4)

  const { data, info } = await sharp(rotated)
    .resize(pxW, pxH, { fit: 'cover' })
    .flatten({ background: '#000000' })
    .normalize()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const w = info.width
  const h = info.height
  const ch = info.channels

  const luma = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const o = i * ch
    const yVal = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]
    luma[i] = invert ? 255 - yVal : yVal
  }

  const bits = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x
      const oldVal = luma[idx]
      const newVal = oldVal >= 128 ? 255 : 0
      bits[idx] = newVal ? 1 : 0
      const err = oldVal - newVal
      if (x + 1 < w) luma[idx + 1] += err * (7 / 16)
      if (y + 1 < h) {
        if (x > 0) luma[idx + w - 1] += err * (3 / 16)
        luma[idx + w] += err * (5 / 16)
        if (x + 1 < w) luma[idx + w + 1] += err * (1 / 16)
      }
    }
  }

  const lines = []
  for (let by = 0; by < h; by += 4) {
    let line = ''
    for (let bx = 0; bx < w; bx += 2) {
      let mask = 0
      let rSum = 0
      let gSum = 0
      let bSum = 0
      let litCount = 0

      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const idx = (by + dy) * w + (bx + dx)
          if (bits[idx]) {
            mask |= BRAILLE_MAP[dy][dx]
            const o = idx * ch
            rSum += data[o]
            gSum += data[o + 1]
            bSum += data[o + 2]
            litCount++
          }
        }
      }

      const glyph = String.fromCharCode(0x2800 + mask)
      if (color && litCount > 0) {
        const r = Math.round(rSum / litCount)
        const g = Math.round(gSum / litCount)
        const b = Math.round(bSum / litCount)
        line += `\x1b[38;2;${r};${g};${b}m${glyph}`
      } else {
        line += glyph
      }
    }
    lines.push(color ? `${line}\x1b[0m` : line)
  }

  return lines.join('\n')
}

export async function printConsoleBanner(opts = {}) {
  const photo = opts.photoPath || findConsolePhoto()
  if (!photo || !fs.existsSync(photo)) return false
  const cols = Number(opts.cols || process.env.FATX_CONSOLE_COLS || 38)
  const color = opts.color !== undefined ? Boolean(opts.color) : process.env.FATX_CONSOLE_COLOR !== '0'
  try {
    const art = await renderDotAscii(photo, { cols, color })
    const label = `${config.bot?.name || 'FATX'} v${config.bot?.version || '1.0.5'} • ${config.bot?.developer || 'Fatzreal'}`
    console.log(`\n${art}\n\x1b[36m${label}\x1b[0m\n`)
    return true
  } catch {
    return false
  }
}
