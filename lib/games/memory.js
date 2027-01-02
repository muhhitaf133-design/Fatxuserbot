// Memory Cards — pasangan kartu acak, hitung langkah (tiap 2 kartu = 1 langkah), waktu, dan rekor
// langkah di-port dari games/memory.html. Kartu dipilih dengan nomor; kartu yang tidak cocok tetap
// terbuka di gambar berikutnya lalu tertutup lagi pada perintah selanjutnya (menggantikan timer 650 ms).
// Ikon digambar sebagai vektor SVG agar tidak bergantung pada font emoji di VPS/Pterodactyl.
import { shell, rect, text, pill, shuffle } from './util.js'

const ICONS = [
  // 0 apel
  `<path d="M20 13c-4-3-11-1-11 7 0 8 5 15 8 15 1.5 0 2-1 3-1s1.5 1 3 1c3 0 8-7 8-15 0-8-7-10-11-7z" fill="#ef4444"/><path d="M21 12c0-4 2-7 6-8 0 4-2 7-6 8z" fill="#22c55e"/><path d="M20 13l1-6" stroke="#78350f" stroke-width="2" stroke-linecap="round"/>`,
  // 1 roket
  `<path d="M20 3c6 5 8 12 7 20H13c-1-8 1-15 7-20z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.2"/><path d="M20 3c2 1.5 4 3.5 5 6H15c1-2.5 3-4.5 5-6z" fill="#ef4444"/><circle cx="20" cy="15" r="3.2" fill="#38bdf8"/><path d="M13 20l-5 9 6-3zM27 20l5 9-6-3z" fill="#ef4444"/><path d="M17 25h6l-3 10z" fill="#f59e0b"/>`,
  // 2 headphone
  `<path d="M8 25v-5a12 12 0 0 1 24 0v5" stroke="#a5b4fc" stroke-width="3.2" fill="none"/><rect x="5" y="22" width="8" height="13" rx="3" fill="#6366f1"/><rect x="27" y="22" width="8" height="13" rx="3" fill="#6366f1"/>`,
  // 3 kucing
  `<polygon points="8,18 10,5 18,11" fill="#fb923c"/><polygon points="32,18 30,5 22,11" fill="#fb923c"/><circle cx="20" cy="23" r="13" fill="#fb923c"/><circle cx="15" cy="21" r="2" fill="#0f172a"/><circle cx="25" cy="21" r="2" fill="#0f172a"/><polygon points="18,25 22,25 20,27.5" fill="#f472b6"/><path d="M20 27.5v2M7 24l7 1M7 29l7-2M33 24l-7 1M33 29l-7-2" stroke="#fff" stroke-width="1.2" stroke-linecap="round" fill="none"/>`,
  // 4 kaktus
  `<rect x="15" y="5" width="10" height="29" rx="5" fill="#22c55e"/><path d="M15 21h-4a3 3 0 0 1-3-3v-6" stroke="#22c55e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M25 17h4a3 3 0 0 0 3-3V9" stroke="#22c55e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><rect x="10" y="32" width="20" height="6" rx="2" fill="#b45309"/>`,
  // 5 bola
  `<circle cx="20" cy="20" r="15" fill="#ffffff" stroke="#334155" stroke-width="1.5"/><polygon points="20,12 27,17 24.5,25 15.5,25 13,17" fill="#0f172a"/><path d="M20 12V6M27 17l6-2M24.5 25l4 5M15.5 25l-4 5M13 17l-6-2" stroke="#334155" stroke-width="1.5" fill="none"/>`,
  // 6 pizza
  `<path d="M20 37L5 11a22 22 0 0 1 30 0z" fill="#fbbf24"/><path d="M5 11a22 22 0 0 1 30 0" stroke="#b45309" stroke-width="4" fill="none"/><circle cx="14" cy="16" r="3" fill="#dc2626"/><circle cx="26" cy="16" r="3" fill="#dc2626"/><circle cx="20" cy="26" r="3" fill="#dc2626"/>`,
  // 7 dadu
  `<rect x="5" y="5" width="30" height="30" rx="6" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/><g fill="#0f172a"><circle cx="12" cy="12" r="2.6"/><circle cx="28" cy="12" r="2.6"/><circle cx="20" cy="20" r="2.6"/><circle cx="12" cy="28" r="2.6"/><circle cx="28" cy="28" r="2.6"/></g>`,
  // 8 petir
  `<polygon points="23,3 8,22 18,22 15,37 32,16 21,16" fill="#facc15" stroke="#ca8a04" stroke-width="1.5" stroke-linejoin="round"/>`,
  // 9 berlian
  `<polygon points="10,6 30,6 37,15 20,36 3,15" fill="#22d3ee" stroke="#0e7490" stroke-width="1.5" stroke-linejoin="round"/><path d="M3 15h34M10 6l5 9 5 21M30 6l-5 9-5 21M15 15l5-9 5 9" stroke="#0e7490" stroke-opacity="0.6" stroke-width="1.2" fill="none"/>`,
]

export const meta = {
  id: 'memory',
  title: 'Memory Cards',
  lowerIsBetter: true,
  help:
    '*Cara main Memory Cards*\n' +
    '• Buka kartu dengan nomornya: *.buka 3* lalu *.buka 7*, atau dua sekaligus *.buka 3 7*\n' +
    '• Dua kartu sama = cocok dan tetap terbuka. Kartu tidak cocok tertutup lagi di perintah berikutnya.\n' +
    '• Selesaikan dengan langkah sesedikit mungkin (2 kartu = 1 langkah).\n' +
    '• Ukuran: *.memory* (4×4) atau *.memory 10* (4×5)\n' +
    '• *.greset* acak ulang • *.gstop* selesai',
}

export function create(opts = {}, ctx = {}) {
  const pairs = +opts.pairs === 10 ? 10 : 8
  let cards, openIdx, matchedSet, moves, startAt, endAt, matched, mismatch, winMsg
  let best = ctx.best || null

  function reset() {
    const base = [...Array(pairs).keys()]
    cards = shuffle([...base, ...base])
    openIdx = []; matchedSet = new Set(); moves = 0; startAt = 0; endAt = 0; matched = 0; mismatch = null; winMsg = ''
  }
  const sec = () => (startAt ? Math.floor(((endAt || Date.now()) - startAt) / 1000) : 0)

  function flip(i) {
    if (!startAt) startAt = Date.now()
    openIdx.push(i)
    if (openIdx.length === 2) {
      moves++
      const [a, b] = openIdx
      if (cards[a] === cards[b]) {
        matchedSet.add(a); matchedSet.add(b); openIdx = []; matched++
        if (matched === pairs) {
          endAt = Date.now()
          winMsg = `Selesai dalam ${moves} langkah (${sec()} detik)! 🎉`
          if (!best || moves < best) best = moves
        }
        return 'match'
      }
      mismatch = [a, b]
      openIdx = []
      return 'miss'
    }
    return 'open'
  }

  function handle(input) {
    if (input.kind === 'reset') { reset(); return { msg: 'Kartu diacak ulang.' } }
    if (input.kind !== 'pick') return { error: `Buka kartu dengan nomor 1–${pairs * 2}. Contoh: *.buka 3 7*` }
    if (matched === pairs) return { error: 'Semua pasangan sudah ditemukan! Ketik *.greset* untuk main lagi.' }
    const nums = [...String((input.args || []).join(' ')).matchAll(/\d+/g)].map((m) => +m[0])
    if (!nums.length) return { error: `Sebutkan nomor kartu 1–${pairs * 2}. Contoh: *.buka 3 7*` }
    const total = pairs * 2
    for (const n of nums.slice(0, 2)) if (n < 1 || n > total) return { error: `Nomor kartu harus 1–${total}.` }
    const out = []
    for (let k = 0; k < nums.length; k++) {
      const n = nums[k], i = n - 1
      if (mismatch) mismatch = null // menutup pasangan yang tidak cocok (setara timer 650 ms)
      if (matchedSet.has(i)) { out.push(`Kartu ${n} sudah cocok.`); continue }
      if (openIdx.includes(i)) { out.push(`Kartu ${n} sudah terbuka.`); continue }
      const r = flip(i)
      if (r === 'open') { out.push(`Kartu ${n} dibuka.`); continue }
      out.push(r === 'match' ? `✅ Cocok! Kartu ${n} berpasangan.` : `❌ Tidak cocok (kartu ${mismatch.map((x) => x + 1).join(' & ')}). Akan tertutup lagi.`)
      if (k < nums.length - 1) out.push('Nomor sisanya diabaikan; lihat hasilnya dulu.')
      break
    }
    if (winMsg) out.push(winMsg)
    return { msg: out.join('\n') }
  }

  function view() {
    const cs = 84, gap = 10, cols = 4, rows = cards.length / 4
    const gw = cols * cs + (cols - 1) * gap, w = 440, bx = (w - gw) / 2, by = 136
    const h = by + rows * cs + (rows - 1) * gap + 70
    let b = ''
    b += pill(20, 52, 130, 34, `Langkah: ${moves}`, { size: 13 })
    b += pill(160, 52, 130, 34, `Waktu: ${sec()}d`, { size: 13 })
    b += pill(300, 52, 120, 34, `Terbaik: ${best || '-'}`, { size: 13 })
    b += text(w / 2, 112, matched === pairs ? 'Selesai! 🎉'.replace(' 🎉', '') : `Cocok: ${matched}/${pairs}`, { anchor: 'middle', size: 14, weight: 700, fill: '#4ade80' })
    for (let i = 0; i < cards.length; i++) {
      const r = (i / cols) | 0, c = i % cols, x = bx + c * (cs + gap), y = by + r * (cs + gap)
      const isOpen = openIdx.includes(i) || (mismatch && mismatch.includes(i)), isMatch = matchedSet.has(i)
      if (isOpen || isMatch) {
        b += rect(x, y, cs, cs, isMatch ? '#064e3b' : '#16203d', { r: 12, stroke: isMatch ? '#10b981' : '#3b82f6', sw: 2 })
        const s = 52 / 40
        b += `<g transform="translate(${x + (cs - 52) / 2},${y + (cs - 52) / 2}) scale(${s})">${ICONS[cards[i]]}</g>`
        b += text(x + 8, y + 15, String(i + 1), { size: 11, weight: 700, fill: '#94a3b8' })
      } else {
        b += rect(x, y, cs, cs, '#232f66', { r: 12, stroke: '#6366f1', sw: 1.5 })
        b += text(x + cs / 2, y + cs / 2 + 11, String(i + 1), { anchor: 'middle', size: 30, weight: 700, fill: '#a5b4fc' })
      }
    }
    const fy = by + rows * cs + (rows - 1) * gap + 34
    b += text(w / 2, fy, winMsg ? winMsg.replace(' 🎉', '') : `Buka kartu: .buka 3 7  (nomor 1–${cards.length})`, { anchor: 'middle', size: 14, weight: winMsg ? 700 : 400, fill: winMsg ? '#4ade80' : '#94a3b8' })
    return { svg: shell({ w, h, title: 'FATX • Memory', body: b }), w, h }
  }

  function textView() {
    const names = ['🍎', '🚀', '🎧', '🐱', '🌵', '⚽', '🍕', '🎲', '⚡', '💎']
    const rows = []
    for (let r = 0; r < cards.length / 4; r++) {
      rows.push([0, 1, 2, 3].map((c) => {
        const i = r * 4 + c
        return openIdx.includes(i) || matchedSet.has(i) || (mismatch && mismatch.includes(i)) ? names[cards[i]] : String(i + 1).padStart(2, '0')
      }).join('  '))
    }
    return '```\n' + rows.join('\n') + '\n```'
  }

  reset()
  return {
    meta, handle, view, text: textView,
    isOver: () => matched === pairs,
    status: () => (matched === pairs ? winMsg : `Langkah ${moves} • Cocok ${matched}/${pairs} • Waktu ${sec()}d • Terbaik ${best || '-'}`),
    scoreLines: () => [`Langkah: ${moves}`, `Pasangan: ${matched}/${pairs}`, `Waktu: ${sec()} detik`, `Rekor: ${best || '-'} langkah`],
    score: () => moves,
    best: () => best,
    result: () => ({ over: matched === pairs, score: moves, win: matched === pairs }),
    _debug: { cards: () => cards.slice() },
    closedCards: () => cards.map((_, i) => (matchedSet.has(i) || openIdx.includes(i) ? null : i + 1)).filter(Boolean),
    notice: () => '',
  }
}
