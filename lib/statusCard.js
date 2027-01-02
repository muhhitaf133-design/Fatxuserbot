// Kartu visual status bot (.botinfo) bergaya dark-glass modern (SVG -> PNG via sharp).
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

const FONT = "font-family=\"DejaVu Sans, Noto Sans, Liberation Sans, sans-serif\""

function rowBox(x, y, w, h, icon, label, value, accent = '#818cf8') {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#0d1124" fill-opacity="0.9" stroke="#252c4d" stroke-width="1.5"/>
<rect x="${x + 14}" y="${y + 15}" width="32" height="32" rx="9" fill="#171d3a" stroke="#2d3661" stroke-width="1"/>
<text x="${x + 30}" y="${y + 36}" ${FONT} font-size="14" font-weight="700" fill="${accent}" text-anchor="middle">${esc(icon)}</text>
<text x="${x + 58}" y="${y + 27}" ${FONT} font-size="11" font-weight="700" fill="#64748b" letter-spacing="1.2">${esc(label)}</text>
<text x="${x + 58}" y="${y + 49}" ${FONT} font-size="19" font-weight="700" fill="#f8fafc">${esc(String(value).slice(0, 22))}</text>`
}

function lineItem(x, y, w, icon, label, value, accent = '#818cf8') {
  return `<rect x="${x + 14}" y="${y + 10}" width="32" height="32" rx="9" fill="#171d3a" stroke="#2d3661" stroke-width="1"/>
<text x="${x + 30}" y="${y + 31}" ${FONT} font-size="14" font-weight="700" fill="${accent}" text-anchor="middle">${esc(icon)}</text>
<text x="${x + 58}" y="${y + 32}" ${FONT} font-size="16" font-weight="600" fill="#94a3b8">${esc(label)}</text>
<text x="${x + w - 18}" y="${y + 32}" ${FONT} font-size="16" font-weight="700" fill="#f8fafc" text-anchor="end">${esc(String(value).slice(0, 34))}</text>`
}

function execBox(x, y, w, icon, label, value) {
  return `<rect x="${x}" y="${y}" width="${w}" height="62" rx="14" fill="#0f142b" stroke="#252c4d" stroke-width="1.2"/>
<rect x="${x + 12}" y="${y + 15}" width="32" height="32" rx="9" fill="#171d3a" stroke="#2d3661" stroke-width="1"/>
<text x="${x + 28}" y="${y + 36}" ${FONT} font-size="13" font-weight="700" fill="#818cf8" text-anchor="middle">${esc(icon)}</text>
<text x="${x + 54}" y="${y + 26}" ${FONT} font-size="11" font-weight="700" fill="#64748b" letter-spacing="1.1">${esc(label)}</text>
<text x="${x + 54}" y="${y + 47}" ${FONT} font-size="16" font-weight="700" fill="#f8fafc">${esc(String(value).slice(0, 20))}</text>`
}

export function statusCardSvg(d) {
  const W = 720
  const H = 1380

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#0b0f26"/>
    <stop offset="50%" stop-color="#070a18"/>
    <stop offset="100%" stop-color="#090c1e"/>
  </linearGradient>
  <radialGradient id="glowTop" cx="50%" cy="6%" r="55%">
    <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.38"/>
    <stop offset="100%" stop-color="#070a18" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="badgeGrad" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#6366f1"/>
    <stop offset="100%" stop-color="#4338ca"/>
  </linearGradient>
  <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
    <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#1e293b" stroke-opacity="0.35" stroke-width="1"/>
  </pattern>
</defs>

<rect width="${W}" height="${H}" fill="url(#bg)"/>
<rect width="${W}" height="${H}" fill="url(#grid)"/>
<rect width="${W}" height="500" fill="url(#glowTop)"/>
<rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="28" fill="none" stroke="#2d3661" stroke-width="2"/>

<!-- Header -->
<rect x="34" y="38" width="68" height="68" rx="18" fill="url(#badgeGrad)"/>
<rect x="49" y="56" width="8" height="30" rx="3" fill="#fff"/>
<rect x="64" y="64" width="8" height="22" rx="3" fill="#fff"/>
<rect x="79" y="52" width="8" height="34" rx="3" fill="#fff"/>
<text x="120" y="64" ${FONT} font-size="13" font-weight="700" fill="#a5b4fc" letter-spacing="2.2">${esc(String(d.brand || 'FATX').toUpperCase())} • INFO</text>
<text x="120" y="96" ${FONT} font-size="28" font-weight="800" fill="#ffffff">${esc(d.title || 'FATX Status')}</text>

<rect x="572" y="50" width="114" height="38" rx="19" fill="#171d3a" stroke="#374375" stroke-width="1.5"/>
<circle cx="595" cy="69" r="5" fill="#38bdf8"/>
<text x="610" y="75" ${FONT} font-size="14" font-weight="700" fill="#cbd5e1" letter-spacing="1.2">INFO</text>

<!-- DETAIL -->
<rect x="34" y="136" width="6" height="20" rx="3" fill="#38bdf8"/>
<text x="50" y="152" ${FONT} font-size="14" font-weight="700" fill="#94a3b8" letter-spacing="2">DETAIL</text>

${rowBox(34, 170, 318, 66, '⌘', 'PREFIX', d.prefix)}
${rowBox(368, 170, 318, 66, '✦', 'FITUR', d.features)}
${rowBox(34, 248, 318, 66, '●', 'USER TERDAFTAR', d.users)}
${rowBox(368, 248, 318, 66, '◷', 'SESI GAME', d.gameSessions)}

<rect x="34" y="328" width="652" height="106" rx="18" fill="#0d1124" fill-opacity="0.9" stroke="#252c4d" stroke-width="1.5"/>
${lineItem(34, 330, 652, '⏱', 'Uptime', d.uptime)}
<line x1="52" y1="381" x2="668" y2="381" stroke="#1e293b" stroke-width="1"/>
${lineItem(34, 381, 652, '⚙', 'Mode', d.mode)}

<!-- SERVER -->
<rect x="34" y="458" width="6" height="20" rx="3" fill="#38bdf8"/>
<text x="50" y="474" ${FONT} font-size="14" font-weight="700" fill="#94a3b8" letter-spacing="2">SERVER</text>

<rect x="34" y="492" width="652" height="398" rx="18" fill="#0d1124" fill-opacity="0.9" stroke="#252c4d" stroke-width="1.5"/>
${lineItem(34, 496, 652, '⬡', 'Node', d.node)}
<line x1="52" y1="548" x2="668" y2="548" stroke="#1e293b" stroke-width="1"/>
${lineItem(34, 548, 652, '▤', 'OS', d.os)}
<line x1="52" y1="600" x2="668" y2="600" stroke="#1e293b" stroke-width="1"/>
<rect x="48" y="610" width="32" height="32" rx="9" fill="#171d3a" stroke="#2d3661" stroke-width="1"/>
<text x="64" y="631" ${FONT} font-size="14" font-weight="700" fill="#818cf8" text-anchor="middle">▣</text>
<text x="92" y="631" ${FONT} font-size="16" font-weight="600" fill="#94a3b8">CPU</text>
<text x="92" y="662" ${FONT} font-size="16" font-weight="700" fill="#f8fafc">${esc(String(d.cpu || '-').slice(0, 48))}</text>
<line x1="52" y1="680" x2="668" y2="680" stroke="#1e293b" stroke-width="1"/>
${lineItem(34, 682, 652, '∿', 'Load', d.load)}
<line x1="52" y1="734" x2="668" y2="734" stroke="#1e293b" stroke-width="1"/>
${lineItem(34, 734, 652, '▦', 'RAM server', d.ramServer)}
<line x1="52" y1="786" x2="668" y2="786" stroke="#1e293b" stroke-width="1"/>
${lineItem(34, 786, 652, '◈', 'RAM bot', d.ramBot)}
<line x1="52" y1="838" x2="668" y2="838" stroke="#1e293b" stroke-width="1"/>
${lineItem(34, 838, 652, '🌐', 'Web Portal', d.portal)}

<!-- DETAIL EKSEKUSI -->
<rect x="34" y="914" width="652" height="296" rx="20" fill="#0b0f22" fill-opacity="0.92" stroke="#252c4d" stroke-width="1.5"/>
<circle cx="58" cy="942" r="9" fill="#0284c7"/>
<text x="58" y="946" ${FONT} font-size="11" font-weight="800" fill="#fff" text-anchor="middle">i</text>
<text x="78" y="947" ${FONT} font-size="13" font-weight="700" fill="#cbd5e1" letter-spacing="2">DETAIL EKSEKUSI</text>

${execBox(50, 968, 304, '>_', 'PERINTAH', d.command)}
${execBox(366, 968, 304, 'i', 'KATEGORI', d.category)}
${execBox(50, 1044, 304, '☺', 'DIMINTA OLEH', d.requester)}
${execBox(366, 1044, 304, '💬', 'CHAT', d.chatType)}
${execBox(50, 1120, 304, '⏱', 'WAKTU PROSES', d.execMs)}
${execBox(366, 1120, 304, '🕒', 'WAKTU', d.clock)}

<!-- Footer -->
<text x="360" y="1310" ${FONT} font-size="16" font-weight="600" fill="#64748b" text-anchor="middle">${esc(d.footer || 'Fatxuserbot')}</text>
<text x="360" y="1340" ${FONT} font-size="13" font-weight="600" fill="#475569" text-anchor="middle">Ketuk tombol di bawah untuk aksi cepat</text>
</svg>`
}

export async function buildStatusCard(data) {
  const sharp = (await import('sharp')).default
  return sharp(Buffer.from(statusCardSvg(data)))
    .png({ compressionLevel: 9 })
    .toBuffer()
}
