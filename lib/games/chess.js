// Catur — aturan, validasi langkah (legal/skak/rokade/en passant/promosi), dan AI minimax
// di-port apa adanya dari games/chess.html. Yang berubah hanya lapisan antarmukanya:
// input lewat chat, tampilan lewat SVG.
import { shell, rect, circle, text, pill, wrap } from './util.js'

const W = 'w', B = 'b'
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
const col = (p) => (p === p.toUpperCase() ? W : B)
const rc = (i) => [i >> 3, i & 7]
const on = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8
const KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]
const KG = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]
const DG = [[-1, -1], [-1, 1], [1, -1], [1, 1]]
const OR = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 }
const SVG_PATHS = {
  P: 'M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z',
  R: 'M9 39h27v-3H9v3zm3-3v-4h21v4H12zm-1-22V9h4v2h5V9h5v2h5V9h4v5l-3 3v12l3 3v2H11v-2l3-3V17l-3-3z',
  N: 'M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3',
  B: 'M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zm6-4c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2zM25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z',
  Q: 'M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16.5 4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm16 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12zm0 0c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z',
  K: 'M22.5 11.63V6M20 8h5M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z',
}

// ------------------------------------------------------------------ Mesin catur (asli)
const posKey = (s) => s.b.map((x) => x || '.').join('') + s.turn + JSON.stringify(s.cas) + s.ep
function init() {
  const b = Array(64).fill(null)
  let i = 0
  for (const ch of START) {
    if (ch === '/') continue
    if (/\d/.test(ch)) { i += +ch; continue }
    b[i++] = ch
  }
  return { b, turn: W, cas: { K: 1, Q: 1, k: 1, q: 1 }, ep: -1, half: 0 }
}
function attacked(b, sq, by) {
  const [r, c] = rc(sq), pr = by === W ? r + 1 : r - 1, U = by === W ? (s) => s : (s) => s.toLowerCase()
  for (const dc of [-1, 1]) if (on(pr, c + dc) && b[pr * 8 + c + dc] === U('P')) return true
  for (const [dr, dc] of KN) if (on(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === U('N')) return true
  for (const [dr, dc] of KG) if (on(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === U('K')) return true
  for (const [ds, t] of [[DG, 'B'], [OR, 'R']]) for (const [dr, dc] of ds) {
    let rr = r + dr, cc = c + dc
    while (on(rr, cc)) { const p = b[rr * 8 + cc]; if (p) { if (p === U(t) || p === U('Q')) return true; break } rr += dr; cc += dc }
  }
  return false
}
function pseudo(s) {
  const { b, turn: me, cas, ep } = s, out = [], en = me === W ? B : W
  for (let i = 0; i < 64; i++) {
    const p = b[i]
    if (!p || col(p) !== me) continue
    const [r, c] = rc(i), t = p.toUpperCase()
    if (t === 'P') {
      const d = me === W ? -1 : 1, st = me === W ? 6 : 1, la = me === W ? 0 : 7
      const add = (to, x = {}) => {
        if (rc(to)[0] === la) { for (const pr of ['Q', 'R', 'B', 'N']) out.push({ from: i, to, promo: pr, ...x }) }
        else out.push({ from: i, to, ...x })
      }
      if (on(r + d, c) && !b[(r + d) * 8 + c]) { add((r + d) * 8 + c); if (r === st && !b[(r + 2 * d) * 8 + c]) out.push({ from: i, to: (r + 2 * d) * 8 + c, dbl: 1 }) }
      for (const dc of [-1, 1]) {
        if (!on(r + d, c + dc)) continue
        const to = (r + d) * 8 + c + dc, q = b[to]
        if (q && col(q) !== me) add(to)
        else if (to === ep) out.push({ from: i, to, ep: 1 })
      }
    } else if (t === 'N' || t === 'K') {
      for (const [dr, dc] of t === 'N' ? KN : KG) {
        if (!on(r + dr, c + dc)) continue
        const q = b[(r + dr) * 8 + c + dc]
        if (!q || col(q) !== me) out.push({ from: i, to: (r + dr) * 8 + c + dc })
      }
      if (t === 'K') {
        if (me === W && i === 60 && !attacked(b, 60, en)) {
          if (cas.K && !b[61] && !b[62] && b[63] === 'R' && !attacked(b, 61, en) && !attacked(b, 62, en)) out.push({ from: 60, to: 62, castle: 1 })
          if (cas.Q && !b[59] && !b[58] && !b[57] && b[56] === 'R' && !attacked(b, 59, en) && !attacked(b, 58, en)) out.push({ from: 60, to: 58, castle: 1 })
        }
        if (me === B && i === 4 && !attacked(b, 4, en)) {
          if (cas.k && !b[5] && !b[6] && b[7] === 'r' && !attacked(b, 5, en) && !attacked(b, 6, en)) out.push({ from: 4, to: 6, castle: 1 })
          if (cas.q && !b[3] && !b[2] && !b[1] && b[0] === 'r' && !attacked(b, 3, en) && !attacked(b, 2, en)) out.push({ from: 4, to: 2, castle: 1 })
        }
      }
    } else {
      for (const [dr, dc] of t === 'B' ? DG : t === 'R' ? OR : DG.concat(OR)) {
        let rr = r + dr, cc = c + dc
        while (on(rr, cc)) {
          const q = b[rr * 8 + cc]
          if (!q) out.push({ from: i, to: rr * 8 + cc })
          else { if (col(q) !== me) out.push({ from: i, to: rr * 8 + cc }); break }
          rr += dr; cc += dc
        }
      }
    }
  }
  return out
}
function make(s, m) {
  const b = s.b.slice(), p = b[m.from], me = s.turn, cas = { ...s.cas }, cap = b[m.to] || m.ep
  let ep = -1
  b[m.to] = m.promo ? (me === W ? m.promo : m.promo.toLowerCase()) : p
  b[m.from] = null
  if (m.ep) b[m.to + (me === W ? 8 : -8)] = null
  if (m.castle) {
    if (m.to === 62) { b[61] = b[63]; b[63] = null }
    else if (m.to === 58) { b[59] = b[56]; b[56] = null }
    else if (m.to === 6) { b[5] = b[7]; b[7] = null }
    else { b[3] = b[0]; b[0] = null }
  }
  if (m.dbl) ep = (m.from + m.to) / 2
  if (p === 'K') cas.K = cas.Q = 0
  if (p === 'k') cas.k = cas.q = 0
  for (const q of [m.from, m.to]) { if (q === 63) cas.K = 0; if (q === 56) cas.Q = 0; if (q === 7) cas.k = 0; if (q === 0) cas.q = 0 }
  return { b, turn: me === W ? B : W, cas, ep, half: (p.toUpperCase() === 'P' || cap) ? 0 : (s.half || 0) + 1 }
}
const ksq = (b, c) => b.indexOf(c === W ? 'K' : 'k')
const inCheck = (s) => attacked(s.b, ksq(s.b, s.turn), s.turn === W ? B : W)
const legal = (s) => pseudo(s).filter((m) => { const n = make(s, m); return !attacked(n.b, ksq(n.b, s.turn), s.turn === W ? B : W) })
function insufficient(b) {
  const pcs = b.filter(Boolean)
  if (pcs.length <= 2) return true
  if (pcs.length === 3 && pcs.some((p) => 'NBnb'.includes(p))) return true
  return false
}
function evalS(s) {
  let v = 0
  for (let i = 0; i < 64; i++) {
    const p = s.b[i]
    if (!p) continue
    const t = p.toUpperCase(), [r, c] = rc(i)
    let x = VAL[t]
    const ctr = 3.5 - Math.abs(r - 3.5) + 3.5 - Math.abs(c - 3.5)
    if (t === 'N' || t === 'B') x += ctr * 6
    if (t === 'P') x += ctr * 2 + (col(p) === W ? (6 - r) : (r - 1)) * 5
    if (t === 'K') x -= ctr * 2
    v += col(p) === W ? x : -x
  }
  return v
}
function search(s, d, a, b) {
  const ms = legal(s)
  if (!ms.length) return inCheck(s) ? (s.turn === W ? -99999 - d : 99999 + d) : 0
  if (d === 0) return evalS(s)
  ms.sort((x, y) => ((s.b[y.to] ? 10 : 0) + (y.promo ? 8 : 0)) - ((s.b[x.to] ? 10 : 0) + (x.promo ? 8 : 0)))
  if (s.turn === W) { let best = -1e9; for (const m of ms) { best = Math.max(best, search(make(s, m), d - 1, a, b)); a = Math.max(a, best); if (a >= b) break } return best }
  let best = 1e9
  for (const m of ms) { best = Math.min(best, search(make(s, m), d - 1, a, b)); b = Math.min(b, best); if (a >= b) break }
  return best
}
function aiMove(s, d) {
  const ms = legal(s).sort(() => Math.random() - 0.5)
  ms.sort((x, y) => ((s.b[y.to] ? 10 : 0) + (y.promo === 'Q' ? 8 : 0)) - ((s.b[x.to] ? 10 : 0) + (x.promo === 'Q' ? 8 : 0)))
  let bm = null, bv = s.turn === W ? -1e9 : 1e9
  for (const m of ms) { const v = search(make(s, m), d - 1, -1e9, 1e9); if (s.turn === W ? v > bv : v < bv) { bv = v; bm = m } }
  return bm
}
const sqn = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3))
const sqIndex = (name) => (8 - +name[1]) * 8 + 'abcdefgh'.indexOf(name[0])
const SIDE_NAME = { w: 'Putih', b: 'Hitam' }

// ------------------------------------------------------------------ Game
export const meta = {
  id: 'chess',
  title: 'Catur',
  twoPlayer: true,
  sides: ['Putih', 'Hitam'],
  help:
    '*Cara main Catur*\n' +
    '• Pilih bidak: *.mv e2* (tampil langkah legalnya)\n' +
    '• Jalankan: *.mv e4* setelah memilih, atau langsung *.mv e2 e4* / *.mv e2e4*\n' +
    '• Rokade: *.mv o-o* atau *.mv o-o-o* • Promosi: *.mv e7e8q* (q/r/b/n)\n' +
    '• *.undo* batalkan • *.g putar* putar papan • *.greset* mulai baru • *.menyerah* selesai',
}

export function create(opts = {}, ctx = {}) {
  const g = {
    mode: opts.mode === '2p' ? '2p' : 'ai',
    level: Math.max(1, Math.min(3, +opts.level || 2)),
    human: opts.side === 'b' ? B : opts.side === 'random' ? (Math.random() < 0.5 ? W : B) : W,
  }
  let S, sel, hint, hist, names, last, over, result, posCount, flip, pendingPromo, notice
  const humanFixed = g.human

  function reset() {
    g.human = humanFixed
    S = init(); hist = []; names = []; last = null; sel = -1; hint = []; over = false; result = ''
    pendingPromo = null; notice = ''
    posCount = new Map([[posKey(S), 1]])
    flip = g.mode === 'ai' && g.human === B
    if (g.mode === 'ai' && g.human === B) {
      const m = aiMove(S, g.level)
      if (m) { apply(m); notice = `Bot membuka dengan ${names[names.length - 1]}` }
    }
  }
  function checkEnd() {
    const ms = legal(S), chk = inCheck(S)
    if (!ms.length) { over = true; result = chk ? `Skakmat! ${S.turn === W ? 'Hitam' : 'Putih'} menang 🎉` : 'Remis (stalemate) 🤝'; return }
    if (insufficient(S.b)) { over = true; result = 'Remis (materi tidak cukup) 🤝'; return }
    if ((S.half || 0) >= 100) { over = true; result = 'Remis (aturan 50 langkah) 🤝'; return }
    if ((posCount.get(posKey(S)) || 0) >= 3) { over = true; result = 'Remis (pengulangan 3x) 🤝'; return }
  }
  function apply(m) {
    hist.push({ S, last, n: names.slice(), pc: new Map(posCount) })
    names.push((S.b[m.from].toUpperCase() === 'P' ? '' : S.b[m.from].toUpperCase()) + sqn(m.from) + (S.b[m.to] || m.ep ? 'x' : '-') + sqn(m.to) + (m.promo ? '=' + m.promo : ''))
    S = make(S, m)
    const pk = posKey(S)
    posCount.set(pk, (posCount.get(pk) || 0) + 1)
    last = m; sel = -1; hint = []
    checkEnd()
  }
  function statusLine() {
    if (over) return result
    return (S.turn === W ? 'Giliran Putih' : 'Giliran Hitam') + (inCheck(S) ? ' — SKAK!' : '')
  }
  function captured() {
    const start = { P: 8, N: 2, B: 2, R: 2, Q: 1, p: 8, n: 2, b: 2, r: 2, q: 1 }, cur = {}
    S.b.forEach((p) => { if (p) cur[p] = (cur[p] || 0) + 1 })
    let diff = 0
    const byWhite = [], byBlack = []
    for (const k of ['Q', 'R', 'B', 'N', 'P']) {
      const lostW = start[k] - (cur[k] || 0), lostB = start[k.toLowerCase()] - (cur[k.toLowerCase()] || 0)
      diff += (lostB - lostW) * VAL[k] / 100
      for (let i = 0; i < lostB; i++) byWhite.push(k.toLowerCase())
      for (let i = 0; i < lostW; i++) byBlack.push(k)
    }
    return { diff, byWhite, byBlack }
  }

  // --- input
  function parseMove(args) {
    let s = args.join('').toLowerCase().replace(/[\s\-x:=>,]/g, '')
    if (/^(0|o){2,3}$/.test(s)) {
      const king = S.turn === W ? 60 : 4
      s = sqn(king) + sqn(king + (s.length === 3 ? -2 : 2))
    }
    const promo = /[qrbn]$/.test(s) && /[a-h][1-8][qrbn]$/.test(s) ? s.slice(-1).toUpperCase() : null
    const sqs = s.match(/[a-h][1-8]/g) || []
    return { sqs, promo, only: /^[qrbn]$/.test(s) ? s.toUpperCase() : null, raw: s }
  }
  function tryMove(from, to, promo) {
    const p = S.b[from]
    if (!p || col(p) !== S.turn) return { error: `Tidak ada bidak ${SIDE_NAME[S.turn]} di ${sqn(from)}.` }
    const ms = legal(S).filter((m) => m.from === from && m.to === to)
    if (!ms.length) return { error: `${sqn(from)}→${sqn(to)} bukan langkah legal${inCheck(S) ? ' (rajamu sedang diskak)' : ''}.` }
    if (ms.length > 1) {
      if (promo && ms.find((m) => m.promo === promo)) return { move: ms.find((m) => m.promo === promo) }
      pendingPromo = ms
      return { ask: true }
    }
    return { move: ms[0] }
  }
  function afterHuman(m) {
    const mine = names.length
    apply(m)
    let msg = `${SIDE_NAME[col(S.b[m.to])]}: ${names[mine]}`
    if (!over && g.mode === 'ai' && S.turn !== g.human) {
      const m2 = aiMove(S, g.level)
      if (m2) { apply(m2); msg += `\nBot: ${names[names.length - 1]}` }
    }
    return msg
  }

  function handle(input) {
    notice = ''
    if (input.kind === 'undo') {
      if (!hist.length) return { error: 'Belum ada langkah untuk dibatalkan.' }
      let n = g.mode === 'ai' ? 2 : 1
      while (n-- && hist.length) { const h = hist.pop(); S = h.S; last = h.last; names = h.n; posCount = h.pc }
      over = false; result = ''; sel = -1; hint = []; pendingPromo = null
      return { msg: 'Langkah dibatalkan.' }
    }
    if (input.kind === 'reset') { reset(); return { msg: 'Papan direset. Permainan baru dimulai.' + (notice ? '\n' + notice : '') } }
    if (input.kind === 'seq') {
      if (/^(putar|flip|balik)/i.test(input.text || '')) { flip = !flip; return { msg: 'Papan diputar.' } }
      return { error: 'Aksi tidak dikenal. Pakai *.g putar* atau *.mv e2e4*.' }
    }
    if (input.kind !== 'pick') return { error: 'Catur dimainkan dengan *.mv* (contoh: *.mv e2e4*). Ketik *.mv bantuan*.' }
    if (over) return { error: 'Permainan sudah selesai. Ketik *.greset* untuk main lagi.' }
    const pm = parseMove(input.args || [])
    if (pendingPromo) {
      const pick = pm.only || pm.promo
      const m = pick && pendingPromo.find((x) => x.promo === pick)
      if (!m) return { error: 'Pilih promosi pion: *.mv q* (Menteri), *r* (Benteng), *b* (Gajah), *n* (Kuda).' }
      pendingPromo = null
      return { msg: afterHuman(m) }
    }
    if (!pm.sqs.length) return { error: 'Format langkah: *.mv e2e4*, atau pilih dulu *.mv e2* lalu *.mv e4*.' }
    if (pm.sqs.length >= 2) {
      const r = tryMove(sqIndex(pm.sqs[0]), sqIndex(pm.sqs[1]), pm.promo)
      if (r.error) return { error: r.error }
      if (r.ask) return { msg: 'Promosi pion! Pilih bidak: *.mv q* / *r* / *b* / *n*' }
      return { msg: afterHuman(r.move) }
    }
    const i = sqIndex(pm.sqs[0]), p = S.b[i]
    if (sel >= 0 && hint.includes(i)) {
      const r = tryMove(sel, i, pm.promo)
      if (r.error) return { error: r.error }
      if (r.ask) return { msg: 'Promosi pion! Pilih bidak: *.mv q* / *r* / *b* / *n*' }
      return { msg: afterHuman(r.move) }
    }
    if (p && col(p) === S.turn) {
      sel = i
      hint = legal(S).filter((m) => m.from === i).map((m) => m.to)
      if (!hint.length) { sel = -1; return { error: `Bidak di ${sqn(i)} tidak punya langkah legal.` } }
      return { msg: `Dipilih ${sqn(i)}. Langkah legal: ${[...new Set(hint)].map(sqn).join(', ')}\nLanjut: *.mv ${[...new Set(hint)].map(sqn)[0]}* (atau kotak lain)` }
    }
    sel = -1; hint = []
    return { error: `Tidak ada bidak ${SIDE_NAME[S.turn]} di ${sqn(i)}.` }
  }

  // --- tampilan
  function view() {
    const SQ = 56, BX = 26, BY = 128, w = 500
    const chk = inCheck(S) ? ksq(S.b, S.turn) : -1
    const uniq = new Set(hint)
    let body = ''
    const turnSide = S.turn === W ? 'Putih' : 'Hitam'
    body += rect(BX, 50, 448, 46, '#111933', { r: 12, stroke: '#26335e', fo: 0.85 })
    body += text(BX + 14, 79, statusLine(), { size: 17, weight: 700, fill: over ? '#facc15' : '#e2e8f0' })
    const cp = captured()
    const capIcons = (arr, x0, y0) => arr.map((k, i) => `<g transform="translate(${x0 + i * 13},${y0}) scale(0.3)"><path d="${SVG_PATHS[k.toUpperCase()]}" fill="${k === k.toUpperCase() ? '#ffffff' : '#1e293b'}" stroke="${k === k.toUpperCase() ? '#0f172a' : '#e2e8f0'}" stroke-width="2.4" stroke-linejoin="round"/></g>`).join('')
    body += capIcons(cp.byWhite.slice(0, 9), BX + 280, 52)
    body += capIcons(cp.byBlack.slice(0, 9), BX + 280, 72)
    if (cp.diff) body += text(BX + 440, 66, (cp.diff > 0 ? '+' : '') + cp.diff, { anchor: 'end', size: 13, weight: 700, fill: '#94a3b8' })
    body += rect(BX - 3, BY - 3, SQ * 8 + 6, SQ * 8 + 6, '#334155', { r: 10 })
    for (let k = 0; k < 64; k++) {
      const i = flip ? 63 - k : k, p = S.b[i], [r, c] = rc(i)
      const x = BX + (k % 8) * SQ, y = BY + ((k / 8) | 0) * SQ
      let fill = (r + c) % 2 ? '#9f744c' : '#ebd9b7'
      if (i === sel) fill = '#facc15'
      if (i === chk) fill = '#ef4444'
      body += rect(x, y, SQ, SQ, fill)
      if (last && (i === last.from || i === last.to)) body += rect(x, y, SQ, SQ, '#4ade80', { fo: 0.34 })
      if ((k % 8) === 0) body += text(x + 3, y + 12, String(8 - r), { size: 10, weight: 700, fill: (r + c) % 2 ? '#f3e5cb' : '#7c5633', fo: 0.8 })
      if (((k / 8) | 0) === 7) body += text(x + SQ - 3, y + SQ - 4, 'abcdefgh'[c], { size: 10, weight: 700, anchor: 'end', fill: (r + c) % 2 ? '#f3e5cb' : '#7c5633', fo: 0.8 })
      if (uniq.has(i)) {
        if (p) body += `<circle cx="${x + SQ / 2}" cy="${y + SQ / 2}" r="${SQ * 0.43 - 2}" fill="none" stroke="#0f172a" stroke-opacity="0.38" stroke-width="4"/>`
        else body += circle(x + SQ / 2, y + SQ / 2, SQ * 0.14, '#0f172a', { fo: 0.34 })
      }
      if (p) {
        const isW = col(p) === W, s = (SQ * 0.82) / 45
        body += `<g transform="translate(${(x + SQ * 0.09).toFixed(2)},${(y + SQ * 0.09).toFixed(2)}) scale(${s.toFixed(4)})"><path d="${SVG_PATHS[p.toUpperCase()]}" fill="${isW ? '#ffffff' : '#1e293b'}" stroke="${isW ? '#0f172a' : '#e2e8f0'}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></g>`
      }
    }
    // daftar langkah
    const line = names.map((n, idx) => (idx % 2 === 0 ? `${idx / 2 + 1}. ${n}` : n)).join('  ')
    const lines = wrap(line || 'Belum ada langkah', 62)
    const shown = lines.slice(-3)
    const hBox = 16 + shown.length * 18
    body += rect(BX, BY + SQ * 8 + 16, 448, hBox, '#0f172a', { r: 8, fo: 0.6 })
    shown.forEach((l, i) => { body += text(BX + 10, BY + SQ * 8 + 16 + 20 + i * 18, l, { size: 12, fill: '#94a3b8' }) })
    const h = BY + SQ * 8 + 16 + hBox + 16
    const info = g.mode === 'ai'
      ? `Lawan Bot (${['', 'Mudah', 'Sedang', 'Sulit'][g.level]}) • Kamu: ${SIDE_NAME[g.human]}`
      : `2 Pemain • Giliran: ${turnSide}`
    body += text(w / 2, 114, info, { anchor: 'middle', size: 12, fill: '#94a3b8' })
    return { svg: shell({ w, h, title: 'FATX • Catur', body }), w, h }
  }

  function textView() {
    const rows = []
    const order = flip ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7]
    const U = { P: '♙', N: '♘', B: '♗', R: '♖', Q: '♕', K: '♔', p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' }
    for (const r of order) {
      const cs = flip ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7]
      rows.push(`${8 - r} ` + cs.map((c) => { const p = S.b[r * 8 + c]; return p ? U[p] : (r + c) % 2 ? '▒' : '·' }).join(' '))
    }
    const files = (flip ? 'hgfedcba' : 'abcdefgh').split('').join(' ')
    return '```\n' + rows.join('\n') + '\n  ' + files + '\n```'
  }

  reset()
  return {
    meta, handle, view, text: textView,
    turn: () => (S.turn === W ? 0 : 1),
    multiplayer: () => g.mode === '2p',
    sideName: (i) => (i === 0 ? 'Putih' : 'Hitam'),
    isOver: () => over,
    status: () => `${statusLine()}${g.mode === 'ai' ? ` • Kamu ${SIDE_NAME[g.human]}` : ''}`,
    scoreLines() {
      const cp = captured()
      return [`Langkah: ${names.length}`, `Materi: ${cp.diff > 0 ? 'Putih unggul +' + cp.diff : cp.diff < 0 ? 'Hitam unggul +' + -cp.diff : 'seimbang'}`]
    },
    notice: () => notice,
    modeLabel: () => (g.mode === 'ai' ? `vs Bot (${['', 'Mudah', 'Sedang', 'Sulit'][g.level]})` : '2 pemain'),
    result: () => ({ over, win: over && /menang/.test(result) }),
    _debug: { get S() { return S }, legal: () => legal(S) },
  }
}
