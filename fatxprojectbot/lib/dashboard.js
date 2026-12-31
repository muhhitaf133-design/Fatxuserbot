// Membuat gambar dashboard menu dari foto owner (assets/menu.jpg).
// Bila belum ada foto, memakai assets/default-bg.svg.
import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'

export function findMenuPhoto() {
  for (const f of ['menu.jpg', 'menu.jpeg', 'menu.png', 'menu.webp']) {
    const p = path.join(config.assetsDir, f)
    if (fs.existsSync(p)) return p
  }
  return path.join(config.assetsDir, 'default-bg.svg')
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])
const FONT = "font-family=\"DejaVu Sans, Noto Sans, Liberation Sans, sans-serif\""

export function overlaySvg(i) {
  const cards = [
    ['ROLE', String(i.role || 'MEMBER').toUpperCase()],
    ['AKTIF', i.uptime],
    ['PREFIX', i.prefix],
    ['MODE', i.mode],
    ['FITUR', i.total],
    ['KATEGORI', i.categories],
  ]
  const cardSvg = cards
    .map(([label, value], n) => {
      const x = 92 + (n % 2) * 308
      const y = 368 + Math.floor(n / 2) * 98
      return `<rect x="${x}" y="${y}" width="290" height="82" rx="10" fill="#18191e" fill-opacity="0.92" stroke="#2c2e38" stroke-width="1"/>
<text x="${x + 18}" y="${y + 28}" ${FONT} font-size="13" font-weight="700" fill="#9ca3af" letter-spacing="1.8">${esc(label)}</text>
<text x="${x + 18}" y="${y + 62}" ${FONT} font-size="25" font-weight="700" fill="#fafafa">${esc(String(value).slice(0, 18))}</text>`
    })
    .join('\n')

  return `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
<rect x="48" y="48" width="696" height="624" rx="14" fill="#101115" fill-opacity="0.86" stroke="#2b2d37" stroke-width="1.5"/>
<text x="92" y="114" ${FONT} font-size="16" font-weight="700" fill="#e11d48" letter-spacing="4">USERBOT SYSTEM</text>
<text x="92" y="198" ${FONT} font-size="68" font-weight="800" fill="#f4f4f5" letter-spacing="-1">${esc(i.name)}</text>
<text x="92" y="256" ${FONT} font-size="24" font-weight="600" fill="#d4d4d8">${esc(i.greeting)}, ${esc(String(i.user).slice(0, 18))}</text>
<rect x="92" y="286" width="72" height="4" rx="2" fill="#e11d48"/>
<rect x="172" y="287" width="528" height="1" fill="#272932"/>
${cardSvg}
<circle cx="1010" cy="340" r="206" fill="none" stroke="#f4f4f5" stroke-opacity="0.85" stroke-width="2.5"/>
<circle cx="1010" cy="340" r="216" fill="none" stroke="#e11d48" stroke-opacity="0.55" stroke-width="1.5"/>
<text x="1010" y="608" ${FONT} font-size="22" font-weight="700" fill="#fafafa" text-anchor="middle" letter-spacing="3">v${esc(i.version)}</text>
<text x="1010" y="646" ${FONT} font-size="19" font-weight="600" fill="#d4d4d8" text-anchor="middle">開発者  ${esc(i.developer || '')}</text>
</svg>`
}

export async function buildDashboard(info) {
  const sharp = (await import('sharp')).default
  const W = 1280
  const H = 720
  const D = 400
  const photo = info.photoPath && fs.existsSync(info.photoPath) ? info.photoPath : findMenuPhoto()
  const bg = await sharp(photo).resize(W, H, { fit: 'cover' }).blur(10).modulate({ brightness: 0.45, saturation: 0.9 }).toBuffer()
  const circle = await sharp(photo)
    .resize(D, D, { fit: 'cover' })
    .composite([{ input: Buffer.from(`<svg width="${D}" height="${D}"><circle cx="${D / 2}" cy="${D / 2}" r="${D / 2}"/></svg>`), blend: 'dest-in' }])
    .png()
    .toBuffer()
  return sharp(bg)
    .composite([
      { input: circle, left: 810, top: 140 },
      { input: Buffer.from(overlaySvg(info)), left: 0, top: 0 },
    ])
    .jpeg({ quality: 90 })
    .toBuffer()
}
