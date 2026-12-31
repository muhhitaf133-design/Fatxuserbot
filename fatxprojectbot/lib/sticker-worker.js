// Worker terisolasi untuk sharp & wa-sticker-formatter agar crash native C++ (seperti munmap_chunk)
// tidak pernah menjatuhkan proses utama bot WhatsApp.
import fs from 'node:fs'

const [, , mode, inPath, outPath, metaJson] = process.argv
const meta = metaJson ? JSON.parse(metaJson) : {}

async function applyExif(webpBuf, meta = {}) {
  if (!meta.pack && !meta.author) return webpBuf
  try {
    const { Sticker, StickerTypes } = await import('wa-sticker-formatter')
    const st = new Sticker(webpBuf, {
      pack: meta.pack || 'FATX',
      author: meta.author || 'Bot',
      type: StickerTypes.FULL,
      quality: 90,
    })
    return await st.toBuffer()
  } catch {
    return webpBuf
  }
}

const escXml = (s) =>
  String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

function wrapLines(text, maxChars, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) {
      lines.push(line)
      line = w
    } else line = (line + ' ' + w).trim()
  }
  if (line) lines.push(line)
  return lines.slice(0, maxLines)
}

function renderBratSvg(text, bg = '#ffffff') {
  const raw = String(text || 'fatx').trim().slice(0, 140)
  const wordCount = raw.split(/\s+/).filter(Boolean).length
  const maxChars = raw.length <= 16 ? 10 : raw.length <= 45 ? 14 : 18
  const shown = wrapLines(raw, maxChars, 7)
  const longest = Math.max(...shown.map((l) => l.length), 1)
  const fsPx = Math.max(36, Math.min(96, Math.round(450 / Math.max(4.5, longest * 0.56)), Math.round(420 / Math.max(1.8, shown.length * 1.15))))
  const lineH = fsPx * 1.1
  const totalH = shown.length * lineH
  const startY = Math.round(256 - totalH / 2 + lineH * 0.5)
  const singleShort = wordCount <= 2 && shown.length === 1
  const anchor = singleShort ? 'middle' : 'start'
  const xPos = singleShort ? 256 : 36
  const tspans = shown
    .map((l, idx) => `<text x="${xPos}" y="${Math.round(startY + idx * lineH)}" text-anchor="${anchor}" dominant-baseline="central" font-family="Arial Narrow, Liberation Sans Narrow, Nimbus Sans Narrow, DejaVu Sans, sans-serif" font-weight="400" font-size="${fsPx}" letter-spacing="-1.2" fill="#000000">${escXml(l)}</text>`)
    .join('')
  return `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect width="512" height="512" fill="${bg}"/>${tspans}</svg>`
}

if (mode === 'brat') {
  const svg = renderBratSvg(meta.text, meta.bg || '#ffffff')
  const sharp = (await import('sharp')).default
  const raw = await sharp(Buffer.from(svg)).blur(1.25).webp({ quality: 82 }).toBuffer()
  const out = await applyExif(raw, { pack: meta.pack || 'FATX', author: meta.author || 'Brat' })
  fs.writeFileSync(outPath, out)
} else if (mode === 'bratframe') {
  const svg = renderBratSvg(meta.text, meta.bg || '#ffffff')
  const sharp = (await import('sharp')).default
  const out = await sharp(Buffer.from(svg)).blur(1.15).png().toBuffer()
  fs.writeFileSync(outPath, out)
} else if (mode === 'qc') {
  const name = String(meta.name || 'User').slice(0, 28)
  const time = String(meta.time || '12:00').slice(0, 8)
  const shown = wrapLines(String(meta.text || 'Halo!').slice(0, 240), 23, 6)
  const initial = (name.replace(/^\+/, '')[0] || 'U').toUpperCase()
  const bubbleH = Math.max(118, 86 + shown.length * 36)
  const totalH = Math.max(200, bubbleH + 44)
  const linesSvg = shown
    .map((l, idx) => `<text x="132" y="${108 + idx * 36}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="500" font-size="27" fill="#e9edef">${escXml(l)}</text>`)
    .join('')
  const sharp = (await import('sharp')).default
  const hasAvatarFile = inPath && fs.existsSync(inPath) && fs.statSync(inPath).size > 0
  const composites = []
  if (hasAvatarFile) {
    try {
      const avRaw = fs.readFileSync(inPath)
      const circleMask = Buffer.from('<svg width="72" height="72"><circle cx="36" cy="36" r="36"/></svg>')
      const avCircle = await sharp(avRaw)
        .resize(72, 72, { fit: 'cover' })
        .composite([{ input: circleMask, blend: 'dest-in' }])
        .png()
        .toBuffer()
      composites.push({ input: avCircle, left: 16, top: 30 })
    } catch {}
  }
  const hasAvatar = composites.length > 0
  const avatarFallback = `<circle cx="52" cy="66" r="36" fill="#00a884"/><text x="52" y="77" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="32" fill="#ffffff">${escXml(initial)}</text>`
  const svg = `<svg width="512" height="${totalH}" xmlns="http://www.w3.org/2000/svg">
<rect width="512" height="${totalH}" fill="none"/>
${hasAvatar ? '' : avatarFallback}
<path d="M 106 32 L 88 32 Q 106 48 106 66 Z" fill="#202c33"/>
<rect x="106" y="32" width="386" height="${bubbleH}" rx="20" fill="#202c33"/>
<text x="132" y="68" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="24" fill="#25d366">${escXml(name)}</text>
${linesSvg}
<text x="472" y="${20 + bubbleH}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-weight="500" font-size="18" fill="#8696a0">${escXml(time)}</text>
</svg>`
  let img = sharp(Buffer.from(svg))
  if (hasAvatar) img = img.composite(composites)
  const raw = await img
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 90 })
    .toBuffer()
  const out = await applyExif(raw, meta)
  fs.writeFileSync(outPath, out)
} else if (mode === 'smeme') {
  const buf = fs.readFileSync(inPath)
  const sharp = (await import('sharp')).default
  const base = await sharp(buf).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
  const topLines = wrapLines(String(meta.top || '').toUpperCase().slice(0, 60), 16, 2)
  const botLines = wrapLines(String(meta.bottom || '').toUpperCase().slice(0, 60), 16, 2)
  const draw = (lines, startY) =>
    lines
      .map((l, i) => `<text x="256" y="${startY + i * 48}" text-anchor="middle" font-family="DejaVu Sans, Arial Black, sans-serif" font-weight="900" font-size="44" fill="#ffffff" stroke="#000000" stroke-width="8" paint-order="stroke">${escXml(l)}</text>`)
      .join('')
  const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">${draw(topLines, 58)}${draw(botLines, botLines.length > 1 ? 430 : 472)}</svg>`
  const raw = await sharp(base).composite([{ input: Buffer.from(svg), left: 0, top: 0 }]).webp({ quality: 85 }).toBuffer()
  const out = await applyExif(raw, meta)
  fs.writeFileSync(outPath, out)
} else {
  const buf = fs.readFileSync(inPath)
  if (mode === 'toimg') {
    const sharp = (await import('sharp')).default
    const out = await sharp(buf).png().toBuffer()
    fs.writeFileSync(outPath, out)
  } else {
    const { Sticker, StickerTypes } = await import('wa-sticker-formatter')
    const st = new Sticker(buf, {
      pack: meta.pack || 'FATX',
      author: meta.author || 'Bot',
      type: StickerTypes[meta.type || 'FULL'] || StickerTypes.FULL,
      quality: meta.quality ?? 60,
    })
    fs.writeFileSync(outPath, await st.toBuffer())
  }
}
