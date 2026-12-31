// Helper SVG bersama untuk semua game. Tampilan game dibuat sebagai SVG tunggal, lalu
// dirender jadi PNG oleh Chromium (Puppeteer) — atau oleh sharp bila Chromium tidak tersedia.
// Catatan kompatibilitas librsvg (sharp): hindari warna hex 8 digit, paint-order, dan @font-face;
// opasitas selalu lewat atribut fill-opacity / opacity.

export const FONT = "system-ui,'Segoe UI','DejaVu Sans','Liberation Sans',Arial,Helvetica,sans-serif"

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360
  s /= 100
  l /= 100
  const k = (n) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')
}

export const rect = (x, y, w, h, fill, o = {}) =>
  `<rect x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" width="${+w.toFixed(2)}" height="${+h.toFixed(2)}"${o.r ? ` rx="${o.r}"` : ''} fill="${fill}"${o.fo != null ? ` fill-opacity="${o.fo}"` : ''}${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw || 1}"` : ''}${o.extra ? ' ' + o.extra : ''}/>`

export const circle = (cx, cy, r, fill, o = {}) =>
  `<circle cx="${+cx.toFixed(2)}" cy="${+cy.toFixed(2)}" r="${+r.toFixed(2)}" fill="${fill}"${o.fo != null ? ` fill-opacity="${o.fo}"` : ''}${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw || 1}"` : ''}/>`

// Teks. Opsi stroke menggambar teks dua kali (garis tepi dulu, lalu isi) sebagai pengganti paint-order.
// Emoji dibuang dari teks gambar: VPS/Pterodactyl sering tidak punya font emoji (muncul kotak kosong).
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu
export const noEmoji = (s) => String(s ?? '').replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim()

export function text(x, y, str, o = {}) {
  const attrs = `x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" text-anchor="${o.anchor || 'start'}" font-size="${o.size || 14}" font-weight="${o.weight || 400}"`
  const body = esc(noEmoji(str))
  let out = ''
  if (o.stroke) out += `<text ${attrs} fill="none" stroke="${o.stroke}" stroke-width="${o.sw || 4}" stroke-linejoin="round">${body}</text>`
  out += `<text ${attrs} fill="${o.fill || '#f8fafc'}"${o.fo != null ? ` fill-opacity="${o.fo}"` : ''}>${body}</text>`
  return out
}

export const pill = (x, y, w, h, label, o = {}) =>
  rect(x, y, w, h, '#16203d', { r: 10, stroke: '#2b3a67' }) + text(x + w / 2, y + h / 2 + 5, label, { anchor: 'middle', size: o.size || 14, weight: 600, fill: o.fill || '#e2e8f0' })

export function shell({ w, h, title, body, defs = '' }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${FONT}">
<defs>
<radialGradient id="bg" cx="50%" cy="0%" r="100%"><stop offset="0" stop-color="#161f42"/><stop offset="0.7" stop-color="#080c1a"/></radialGradient>
<linearGradient id="ttl" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#a855f7"/></linearGradient>
${defs}
</defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>
<text x="${w / 2}" y="34" text-anchor="middle" font-size="24" font-weight="700" fill="url(#ttl)">${esc(title)}</text>
${body}
</svg>`
}

// Pecah teks panjang menjadi beberapa baris berdasarkan jumlah karakter.
export function wrap(str, max) {
  const out = []
  let line = ''
  for (const w of String(str).split(' ')) {
    if ((line + ' ' + w).trim().length > max) {
      if (line) out.push(line)
      line = w
    } else line = (line + ' ' + w).trim()
  }
  if (line) out.push(line)
  return out
}
