// 2048 — mekanisme geser/gabung, skor, undo (15 langkah), kondisi menang/kalah di-port dari games/2048.html.
import { shell, rect, text, pill } from './util.js'

const C = { 0: '#24305a', 2: '#3b82f6', 4: '#06b6d4', 8: '#10b981', 16: '#84cc16', 32: '#eab308', 64: '#f97316', 128: '#ef4444', 256: '#ec4899', 512: '#d946ef', 1024: '#8b5cf6', 2048: '#f59e0b', 4096: '#f43f5e', 8192: '#14b8a6' }
const DIRS = { l: 0, u: 1, r: 2, d: 3 }
const KEY = { a: 'l', w: 'u', d: 'r', s: 'd' }
const MAX_MOVES = 20

export const meta = {
  id: '2048',
  title: '2048',
  help:
    '*Cara main 2048*\n' +
    '• Geser papan: *.atas* *.bawah* *.kiri* *.kanan* (atau *.w .a .d*, bawah pakai *.bawah*)\n' +
    '• Beberapa gerakan sekaligus: *.g wasd* atau *.kiri 3*\n' +
    '• Angka sama bertabrakan → bergabung. Capai *2048* untuk menang.\n' +
    '• *.undo* batalkan (maks 15) • *.greset* mulai baru • *.gstop* selesai',
}

export function create(opts = {}, ctx = {}) {
  let g, score, won, hist, modal
  let best = ctx.best || 0

  function add() {
    const e = []
    g.forEach((r, i) => r.forEach((v, j) => { if (!v) e.push([i, j]) }))
    if (!e.length) return
    const [i, j] = e[(Math.random() * e.length) | 0]
    g[i][j] = Math.random() < 0.9 ? 2 : 4
  }
  function init() { g = Array.from({ length: 4 }, () => Array(4).fill(0)); score = 0; won = false; hist = []; modal = null; add(); add(); sync() }
  function slide(a) {
    a = a.filter(Boolean)
    for (let i = 0; i < a.length - 1; i++) if (a[i] === a[i + 1]) { a[i] *= 2; score += a[i]; a.splice(i + 1, 1) }
    while (a.length < 4) a.push(0)
    return a
  }
  const get = (d, k, i) => (d === 0 ? [k, i] : d === 1 ? [i, k] : d === 2 ? [k, 3 - i] : [3 - i, k])
  function move(d) {
    const snap = { g: g.map((r) => r.slice()), score, won }
    const old = JSON.stringify(g)
    for (let k = 0; k < 4; k++) {
      const line = [0, 1, 2, 3].map((i) => { const [r, c] = get(d, k, i); return g[r][c] })
      const out = slide(line)
      out.forEach((v, i) => { const [r, c] = get(d, k, i); g[r][c] = v })
    }
    if (JSON.stringify(g) !== old) { hist.push(snap); if (hist.length > 15) hist.shift(); add(); sync(); return true }
    score = snap.score
    return false
  }
  function dead() {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      if (!g[i][j]) return false
      if (j < 3 && g[i][j] === g[i][j + 1]) return false
      if (i < 3 && g[i][j] === g[i + 1][j]) return false
    }
    return true
  }
  function sync() {
    if (score > best) best = score
    if (dead()) modal = 'dead'
    else if (!won && g.flat().includes(2048)) { won = true; modal = 'win' }
    else modal = null
  }

  function run(dirs) {
    let moved = 0, blocked = 0
    const s0 = score
    for (const d of dirs) {
      if (modal === 'dead') break
      if (modal === 'win') modal = null // "Lanjut" otomatis saat bergerak lagi
      if (move(DIRS[d])) moved++; else blocked++
      if (modal === 'win' || modal === 'dead') break
    }
    const out = []
    if (!moved && blocked) out.push('Tidak ada petak yang bergeser ke arah itu.')
    else if (score > s0) out.push(`+${score - s0} poin`)
    if (modal === 'win') out.push('🎉 *Kamu Menang!* Lanjutkan bergerak untuk mengejar skor lebih tinggi, atau *.greset* untuk baru.')
    if (modal === 'dead') out.push('💀 *Game Over* — tidak ada gerakan tersisa. *.undo* atau *.greset*.')
    return out.join('\n')
  }

  function handle(input) {
    if (input.kind === 'reset') { init(); return { msg: 'Game baru dimulai.' } }
    if (input.kind === 'undo') {
      if (!hist.length) return { error: 'Belum ada gerakan untuk dibatalkan.' }
      const h = hist.pop(); g = h.g; score = h.score; won = h.won; modal = null
      return { msg: 'Gerakan dibatalkan.' }
    }
    if (modal === 'dead' && ['dir', 'seq'].includes(input.kind)) return { error: 'Game over. Pakai *.undo* atau *.greset*.' }
    if (input.kind === 'dir') {
      const n = Math.max(1, Math.min(MAX_MOVES, input.n || 1))
      return { msg: run(Array(n).fill(input.dir)) }
    }
    if (input.kind === 'seq') {
      const dirs = [...String(input.text || '').toLowerCase()].filter((c) => KEY[c]).map((c) => KEY[c]).slice(0, MAX_MOVES)
      if (!dirs.length) return { error: 'Contoh: *.g wasd* (w=atas a=kiri s=bawah d=kanan)' }
      return { msg: run(dirs) }
    }
    return { error: '2048 dikendalikan dengan arah: *.atas* *.bawah* *.kiri* *.kanan*.' }
  }

  function view() {
    const w = 440, h = 560
    let b = ''
    b += rect(20, 50, 120, 58, '#16203d', { r: 12, stroke: '#2b3a67' })
    b += text(80, 70, 'SKOR', { anchor: 'middle', size: 11, fill: '#94a3b8' }) + text(80, 98, String(score), { anchor: 'middle', size: 22, weight: 700, fill: '#ffffff' })
    b += rect(150, 50, 120, 58, '#16203d', { r: 12, stroke: '#2b3a67' })
    b += text(210, 70, 'TERBAIK', { anchor: 'middle', size: 11, fill: '#94a3b8' }) + text(210, 98, String(best), { anchor: 'middle', size: 22, weight: 700, fill: '#ffffff' })
    b += pill(280, 62, 140, 34, `Undo: ${hist.length}`, { size: 13 })
    const bx = 25, by = 124, bs = 390, gap = 10, cs = (bs - gap * 5) / 4
    b += rect(bx, by, bs, bs, '#16203d', { r: 16, stroke: '#2b3a67' })
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const v = g[r][c], x = bx + gap + c * (cs + gap), y = by + gap + r * (cs + gap)
      b += rect(x, y, cs, cs, C[v] || '#a855f7', { r: 10 })
      if (v) b += text(x + cs / 2, y + cs / 2 + (v >= 1024 ? 9 : 12), String(v), { anchor: 'middle', size: v >= 1024 ? 26 : v >= 128 ? 30 : 34, weight: 800, fill: '#ffffff' })
    }
    if (modal) {
      b += rect(bx, by, bs, bs, '#020617', { r: 16, fo: 0.85 })
      if (modal === 'dead') {
        b += text(bx + bs / 2, by + bs / 2 - 14, 'Game Over', { anchor: 'middle', size: 36, weight: 800 })
        b += text(bx + bs / 2, by + bs / 2 + 18, `Skor: ${score}`, { anchor: 'middle', size: 18, fill: '#cbd5e1' })
        b += text(bx + bs / 2, by + bs / 2 + 50, '.undo atau .greset', { anchor: 'middle', size: 15, fill: '#94a3b8' })
      } else {
        b += text(bx + bs / 2, by + bs / 2 - 6, 'Kamu Menang! 🎉'.replace(' 🎉', ''), { anchor: 'middle', size: 34, weight: 800 })
        b += text(bx + bs / 2, by + bs / 2 + 28, 'Lanjut bergerak atau .greset', { anchor: 'middle', size: 15, fill: '#cbd5e1' })
      }
    }
    b += text(w / 2, by + bs + 34, '.atas  .bawah  .kiri  .kanan  •  .g wasd', { anchor: 'middle', size: 13, fill: '#94a3b8' })
    return { svg: shell({ w, h, title: 'FATX • 2048', body: b }), w, h }
  }

  function textView() {
    const cell = (v) => String(v || '·').padStart(5)
    return '```\n' + g.map((r) => r.map(cell).join('')).join('\n') + '\n```'
  }

  init()
  return {
    meta, handle, view, text: textView,
    isOver: () => modal === 'dead',
    status: () => (modal === 'dead' ? `Game over • Skor ${score}` : `Skor ${score} • Terbaik ${best}${won ? ' • 2048 tercapai 🏆' : ''}`),
    scoreLines: () => [`Skor: ${score}`, `Terbaik: ${best}`, `Tile tertinggi: ${Math.max(...g.flat())}`],
    score: () => score,
    best: () => best,
    result: () => ({ over: modal === 'dead', score }),
    notice: () => '',
  }
}
