// Tic Tac Toe — papan, garis kemenangan, AI minimax (sulit) / acak 45% (santai), skor sesi
// di-port dari games/tictactoe.html. Mode: lawan Bot atau 2 pemain.
import { shell, rect, text, pill } from './util.js'

const L = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
const win = (b) => { for (const l of L) if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return l; return null }
function mm(b, p, depth = 0) {
  const w = win(b)
  if (w) return b[w[0]] === 'O' ? 10 - depth : depth - 10
  if (b.every(Boolean)) return 0
  let best = p === 'O' ? -99 : 99
  for (let i = 0; i < 9; i++) if (!b[i]) {
    b[i] = p
    const v = mm(b, p === 'O' ? 'X' : 'O', depth + 1)
    b[i] = null
    best = p === 'O' ? Math.max(best, v) : Math.min(best, v)
  }
  return best
}

export const meta = {
  id: 'tictactoe',
  title: 'Tic Tac Toe',
  twoPlayer: true,
  sides: ['X', 'O'],
  help:
    '*Cara main Tic Tac Toe*\n' +
    '• Pilih kotak 1–9 (kiri-atas = 1, kanan-bawah = 9): *.mv 5* atau *.isi 5*\n' +
    '• Susun 3 simbol sebaris untuk menang. Kamu memakai *X* dan jalan duluan.\n' +
    '• Mode 2 pemain: lawan ketik *.gabung* untuk memakai *O* (tanpa lawan, kamu jalankan kedua sisi bergantian).\n' +
    '• *.greset* = ronde berikutnya (skor tetap) • *.gstop* selesai',
}

export function create(opts = {}, ctx = {}) {
  const vs = opts.mode === '2p' ? 2 : 1
  const diff = opts.level === 'easy' ? 'easy' : 'hard'
  let B, turn, over, wl = null, status = '', sc = { X: 0, O: 0, S: 0 }

  function reset() { B = Array(9).fill(null); turn = 'X'; over = false; wl = null; status = 'Giliran X' }
  function play(i) {
    B[i] = turn
    const w = win(B)
    if (w) { over = true; wl = w; sc[turn]++; status = `${turn} menang! 🎉`; return }
    if (B.every(Boolean)) { over = true; sc.S++; status = 'Seri 🤝'; return }
    turn = turn === 'X' ? 'O' : 'X'
    status = `Giliran ${turn}`
  }
  function bot() {
    const empty = B.map((v, i) => (v ? null : i)).filter((i) => i !== null)
    if (!empty.length) return null
    if (diff === 'easy' && Math.random() < 0.45) { const i = empty[(Math.random() * empty.length) | 0]; play(i); return i }
    let bestMoves = [], bv = -99
    for (const i of empty) {
      B[i] = 'O'
      const v = mm(B, 'X', 0)
      B[i] = null
      if (v > bv) { bv = v; bestMoves = [i] } else if (v === bv) bestMoves.push(i)
    }
    const i = bestMoves[(Math.random() * bestMoves.length) | 0]
    play(i)
    return i
  }

  function handle(input) {
    if (input.kind === 'reset') { reset(); return { msg: `Ronde baru. ${status}` } }
    if (input.kind !== 'pick') return { error: 'Pilih kotak dengan *.mv 1-9*.' }
    if (over) return { error: 'Ronde selesai. Ketik *.greset* untuk ronde berikutnya.' }
    const n = parseInt(String((input.args || [])[0] || '').replace(/\D/g, ''), 10)
    if (!(n >= 1 && n <= 9)) return { error: 'Pilih angka kotak 1–9. Contoh: *.mv 5*' }
    const i = n - 1
    if (B[i]) return { error: `Kotak ${n} sudah terisi (${B[i]}).` }
    const mark = turn
    play(i)
    let msg = `${mark} → kotak ${n}`
    if (!over && vs === 1 && turn === 'O') { const j = bot(); msg += `\nBot (O) → kotak ${j + 1}` }
    return { msg }
  }

  function view() {
    const w = 440, h = 590
    let b = ''
    b += text(w / 2, 76, vs === 1 ? `Lawan Bot (${diff === 'hard' ? 'Sulit' : 'Santai'})` : '2 Pemain', { anchor: 'middle', size: 13, fill: '#94a3b8' })
    b += text(w / 2, 112, status, { anchor: 'middle', size: 22, weight: 700, fill: over ? '#facc15' : '#f8fafc' })
    const bx = 45, by = 132, cs = 110, gap = 10
    for (let i = 0; i < 9; i++) {
      const r = (i / 3) | 0, c = i % 3, x = bx + c * (cs + gap), y = by + r * (cs + gap), v = B[i]
      const hot = wl && wl.includes(i)
      b += rect(x, y, cs, cs, hot ? '#312e81' : '#16203d', { r: 16, stroke: hot ? '#a855f7' : '#2b3a67', sw: 1.5 })
      if (v) b += text(x + cs / 2, y + cs / 2 + 26, v, { anchor: 'middle', size: 76, weight: 800, fill: v === 'X' ? '#38bdf8' : '#f472b6' })
      else if (!over) b += text(x + cs / 2, y + cs / 2 + 12, String(i + 1), { anchor: 'middle', size: 34, weight: 700, fill: '#475569' })
    }
    const sy = by + 3 * cs + 2 * gap + 30
    b += rect(bx, sy, 350, 38, '#111933', { r: 12, stroke: '#26335e', fo: 0.85 })
    b += text(bx + 40, sy + 25, `X: ${sc.X}`, { size: 15, weight: 700, fill: '#38bdf8' })
    b += text(bx + 175, sy + 25, `O: ${sc.O}`, { size: 15, weight: 700, fill: '#f472b6', anchor: 'middle' })
    b += text(bx + 310, sy + 25, `Seri: ${sc.S}`, { size: 15, weight: 700, fill: '#e2e8f0', anchor: 'end' })
    b += text(w / 2, sy + 66, over ? 'Ketik .greset untuk ronde berikutnya' : 'Pilih kotak: .mv 1-9', { anchor: 'middle', size: 13, fill: '#94a3b8' })
    return { svg: shell({ w, h, title: 'FATX • Tic Tac Toe', body: b }), w, h }
  }

  function textView() {
    const s = (v, i) => v || String(i + 1)
    return '```\n' + [0, 1, 2].map((r) => [0, 1, 2].map((c) => s(B[r * 3 + c], r * 3 + c)).join(' | ')).join('\n---------\n') + '\n```'
  }

  reset()
  return {
    meta, handle, view, text: textView,
    turn: () => (turn === 'X' ? 0 : 1),
    multiplayer: () => vs === 2,
    sideName: (i) => (i === 0 ? 'X' : 'O'),
    isOver: () => over,
    status: () => `${status} • X ${sc.X} – O ${sc.O} – Seri ${sc.S}`,
    scoreLines: () => [`Skor sesi → X: ${sc.X} • O: ${sc.O} • Seri: ${sc.S}`],
    result: () => ({ over, winner: over && wl ? turn : null, win: over && !!wl && turn === 'X', vs }),
    emptyCells: () => (over ? [] : B.map((v, i) => (v ? null : i + 1)).filter(Boolean)),
    notice: () => '',
  }
}
