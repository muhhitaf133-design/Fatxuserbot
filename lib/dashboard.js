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
  const W = 720
  const H = 1120
  const cards = [
    ['STATUS', String(i.role || 'MEMBER').toUpperCase()],
    ['MODE', String(i.mode || 'Global')],
    ['TOTAL FITUR', String(i.total || '0')],
    ['RUNTIME', String(i.uptime || '0m')],
  ]
  const cardSvg = cards
    .map(([label, value], n) => {
      const col = n % 2
      const row = Math.floor(n / 2)
      const x = 36 + col * 332
      const y = 510 + row * 116
      return `<rect x="${x}" y="${y}" width="316" height="98" rx="16" fill="#0f1520" stroke="#1e293b" stroke-width="1.5"/>
<text x="${x + 22}" y="${y + 34}" ${FONT} font-size="14" font-weight="700" fill="#64748b" letter-spacing="1.6">${esc(label)}</text>
<text x="${x + 22}" y="${y + 72}" ${FONT} font-size="25" font-weight="700" fill="#f8fafc">${esc(String(value).slice(0, 18))}</text>`
    })
    .join('\n')

  const timeStr = esc(i.clock || i.time || '')
  const dateStr = esc(i.date || '')
  const tipStr = esc(i.tip || 'Ketuk BUKA MENU di bawah untuk pilih kategori')
  const footerHint = esc(i.hint || 'Tap ✦ BUKA MENU di pesan berikutnya, atau ketik .menu1 – .menu' + (i.catCount || '10'))
  const devStr = esc(i.developer || '')

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#0b101b"/>
    <stop offset="100%" stop-color="#070a12"/>
  </linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#bgGrad)"/>
<rect x="16" y="16" width="${W - 32}" height="${H - 32}" rx="28" fill="#0c111c" stroke="#1e293b" stroke-width="2"/>
<text x="38" y="424" ${FONT} font-size="34" font-weight="800" fill="#ffffff" letter-spacing="-0.5">${esc(i.name)}.</text>
<text x="38" y="464" ${FONT} font-size="20" font-weight="500" fill="#94a3b8">Halo, ${esc(String(i.user || 'Kak').slice(0, 20))}! Mau dibantu apa hari ini?</text>
${cardSvg}
<rect x="36" y="742" width="648" height="74" rx="16" fill="#0f1520" stroke="#1e293b" stroke-width="1.5"/>
<text x="58" y="771" ${FONT} font-size="13" font-weight="700" fill="#64748b" letter-spacing="1.6">PREFIX &amp; KATEGORI</text>
<text x="58" y="801" ${FONT} font-size="21" font-weight="700" fill="#e2e8f0">${esc(i.prefix || '.')}   •   ${esc(i.categories || '')}</text>
<rect x="36" y="834" width="648" height="76" rx="18" fill="#06201c" stroke="#10b981" stroke-opacity="0.55" stroke-width="1.5"/>
<circle cx="64" cy="872" r="6" fill="#10b981"/>
<text x="86" y="882" ${FONT} font-size="30" font-weight="800" fill="#34d399" letter-spacing="1">${timeStr}</text>
<text x="658" y="879" ${FONT} font-size="18" font-weight="600" fill="#94a3b8" text-anchor="end">${dateStr}</text>
<rect x="36" y="928" width="648" height="62" rx="16" fill="#0f1520" stroke="#1e293b" stroke-width="1.5"/>
<circle cx="62" cy="959" r="5" fill="#10b981"/>
<text x="82" y="966" ${FONT} font-size="18" font-weight="500" fill="#cbd5e1">${tipStr}</text>
<text x="360" y="1034" ${FONT} font-size="15" font-weight="500" fill="#64748b" text-anchor="middle">${footerHint}</text>
<text x="360" y="1064" ${FONT} font-size="14" font-weight="600" fill="#475569" text-anchor="middle">✦ ${devStr} • v${esc(i.version || '1.0')}</text>
</svg>`
}

export async function buildDashboard(info) {
  const sharp = (await import('sharp')).default
  const W = 720
  const H = 1120
  const BW = 648
  const BH = 320
  const photo = info.photoPath && fs.existsSync(info.photoPath) ? info.photoPath : findMenuPhoto()
  const mask = Buffer.from(`<svg width="${BW}" height="${BH}"><rect x="0" y="0" width="${BW}" height="${BH}" rx="20" ry="20"/></svg>`)
  const banner = await sharp(photo)
    .resize(BW, BH, { fit: 'cover' })
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer()

  return sharp(Buffer.from(overlaySvg(info)))
    .composite([{ input: banner, left: 36, top: 44 }])
    .jpeg({ quality: 92 })
    .toBuffer()
}
