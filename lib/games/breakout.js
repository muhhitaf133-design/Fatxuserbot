// Breakout — fisika bola, pantulan dayung, tabrakan bata, nyawa, level dan skor di-port dari
// games/breakout.html (dt = 1 frame). Kontrol via chat: geser dayung dengan langkah 28 px
// (sama dengan tombol panah versi asli) atau posisi mutlak 0–100%, lalu bola berjalan FRAMES frame.
import { shell, rect, circle, text, hsl } from './util.js'

const W = 360, H = 540
const R = 7, PW = 78, PH = 12, PY = H - 32, COLS = 8, ROWS = 6, BW = W / COLS, BH = 20, TOP = 58
const KEY_STEP = 28
const FRAMES = 14
const MAX_UNITS = 12

export const meta = {
  id: 'breakout',
  title: 'Breakout',
  help:
    '*Cara main Breakout*\n' +
    '• *.luncur* meluncurkan bola (juga untuk main lagi saat game over)\n' +
    `• *.kiri* / *.kanan* geser dayung 1 langkah lalu bola jalan ${FRAMES} frame; *.kiri 3* = 3 langkah\n` +
    '• *.pos 50* taruh dayung di posisi 0–100% (50 = tengah) lalu bola jalan\n' +
    '• Rangkaian: *.g aad.dd* (a=kiri, d=kanan, titik=diam)  • *.tunggu 2* = biarkan bola jalan\n' +
    '• Panah kuning = arah bola. Pecahkan semua bata, jangan sampai bola jatuh.\n' +
    '• *.greset* mulai baru • *.gstop* selesai',
}

export function create(opts = {}, ctx = {}) {
  let px, ball, bricks, score, lives, level, state
  let best = ctx.best || 0

  function build() {
    bricks = []
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) bricks.push({ x: c * BW + 2.5, y: TOP + r * (BH + 4), w: BW - 5, h: BH, hue: r * 40 + level * 24, alive: true })
  }
  function serve() {
    px = W / 2
    const spd = 4.8 + Math.min(2.2, level * 0.35)
    const angle = (Math.random() < 0.5 ? -1 : 1) * 0.48
    ball = { x: px, y: PY - R - 1, vx: Math.sin(angle) * spd, vy: -Math.cos(angle) * spd }
    state = 'ready'
  }
  function init() { score = 0; lives = 3; level = 0; build(); serve() }

  function step(dt) {
    if (state !== 'play') { if (state === 'ready') { ball.x = px; ball.y = PY - R - 1 } return null }
    ball.x += ball.vx * dt; ball.y += ball.vy * dt
    if (ball.x < R) { ball.x = R; ball.vx = Math.abs(ball.vx) }
    else if (ball.x > W - R) { ball.x = W - R; ball.vx = -Math.abs(ball.vx) }
    if (ball.y < R) { ball.y = R; ball.vy = Math.abs(ball.vy) }
    if (ball.vy > 0 && ball.y + R >= PY && ball.y - R <= PY + PH && ball.x + R >= px - PW / 2 && ball.x - R <= px + PW / 2) {
      ball.y = PY - R
      const off = Math.max(-0.92, Math.min(0.92, (ball.x - px) / (PW / 2)))
      const sp = Math.min(8.5, Math.hypot(ball.vx, ball.vy) * 1.012)
      ball.vx = off * sp * 0.82
      ball.vy = -Math.max(2.2, Math.sqrt(Math.max(1, sp * sp - ball.vx * ball.vx)))
    }
    for (const b of bricks) {
      if (!b.alive) continue
      const nx = Math.max(b.x, Math.min(ball.x, b.x + b.w)), ny = Math.max(b.y, Math.min(ball.y, b.y + b.h))
      const dx = ball.x - nx, dy = ball.y - ny
      if (dx * dx + dy * dy <= R * R) {
        b.alive = false; score += 10
        const ox = Math.min(ball.x + R - b.x, b.x + b.w - (ball.x - R))
        const oy = Math.min(ball.y + R - b.y, b.y + b.h - (ball.y - R))
        if (ox < oy) ball.vx *= -1; else ball.vy *= -1
        if (Math.abs(ball.vy) < 1.8) ball.vy = (ball.vy < 0 ? -1 : 1) * 1.8
        break
      }
    }
    if (!bricks.some((b) => b.alive)) { level++; build(); serve(); return 'level' }
    if (ball.y > H + R) {
      lives--
      if (lives <= 0) { state = 'over'; if (score > best) best = score; return 'over' }
      serve(); return 'lost'
    }
    return null
  }

  function advance(frames) {
    const events = []
    const s0 = score
    for (let i = 0; i < frames; i++) {
      const e = step(1)
      if (e) { events.push(e); break }
    }
    const out = []
    if (score > s0) out.push(`🧱 Bata pecah! Skor +${score - s0}`)
    if (events.includes('level')) out.push(`🎉 Level selesai! Masuk level ${level + 1}. Ketik *.luncur*.`)
    if (events.includes('lost')) out.push(`💔 Bola jatuh! Sisa nyawa ${lives}. Ketik *.luncur*.`)
    if (events.includes('over')) out.push('💀 *GAME OVER*')
    return out.join('\n')
  }
  const movePaddle = (dx) => { px = Math.max(PW / 2, Math.min(W - PW / 2, px + dx)) }

  function handle(input) {
    if (input.kind === 'reset') { init(); return { msg: 'Game baru dimulai. Ketik *.luncur*.' } }
    if (input.kind === 'launch' || input.kind === 'flap') {
      if (state === 'over') { init(); return { msg: 'Game baru dimulai. Ketik *.luncur* untuk meluncurkan bola.' } }
      if (state === 'ready') { state = 'play'; return { msg: advance(FRAMES) } }
      return { msg: advance(FRAMES) }
    }
    if (state === 'over') { return { error: 'Game over. Ketik *.luncur* atau *.greset* untuk main lagi.' } }
    if (input.kind === 'dir' && (input.dir === 'l' || input.dir === 'r')) {
      const n = Math.max(1, Math.min(MAX_UNITS, input.n || 1))
      movePaddle((input.dir === 'l' ? -1 : 1) * KEY_STEP * n)
      return { msg: state === 'ready' ? 'Dayung digeser. Ketik *.luncur* untuk mulai.' : advance(FRAMES) }
    }
    if (input.kind === 'pos') {
      const pct = Math.max(0, Math.min(100, input.n ?? 50))
      px = Math.max(PW / 2, Math.min(W - PW / 2, (pct / 100) * W))
      return { msg: state === 'ready' ? 'Dayung diposisikan. Ketik *.luncur* untuk mulai.' : advance(FRAMES) }
    }
    if (input.kind === 'wait') {
      if (state === 'ready') return { error: 'Bola belum diluncurkan. Ketik *.luncur*.' }
      let msg = ''
      for (let i = 0; i < Math.max(1, Math.min(6, input.n || 1)); i++) { const m = advance(FRAMES); if (m) { msg = m; if (state !== 'play') break } }
      return { msg }
    }
    if (input.kind === 'seq') {
      const chars = String(input.text || '').toLowerCase().replace(/[^ad.]/g, '').slice(0, MAX_UNITS)
      if (!chars) return { error: 'Contoh: *.g aad.dd* (a=kiri, d=kanan, titik=diam)' }
      if (state === 'ready') state = 'play'
      let msg = ''
      for (const ch of chars) {
        if (ch === 'a') movePaddle(-KEY_STEP); else if (ch === 'd') movePaddle(KEY_STEP)
        const m = advance(FRAMES)
        if (m) msg += (msg ? '\n' : '') + m
        if (state !== 'play') break
      }
      return { msg }
    }
    return { error: 'Kontrol Breakout: *.kiri* *.kanan* *.pos 0-100* *.luncur* *.tunggu*' }
  }

  function infoLine() {
    if (state === 'over') return `Skor ${score} • Terbaik ${best}`
    if (state === 'ready') return `Dayung x=${Math.round((px / W) * 100)}% • ketik .luncur untuk mulai`
    return `Bola x=${Math.round((ball.x / W) * 100)}% (${ball.vy < 0 ? 'naik' : 'turun'}) • dayung x=${Math.round((px / W) * 100)}%`
  }

  function view() {
    const pad = 20, w = W + pad * 2, h = H + 120
    const ox = pad, oy = 52
    let b = `<g transform="translate(${ox},${oy})"><clipPath id="bc"><rect width="${W}" height="${H}" rx="16"/></clipPath><g clip-path="url(#bc)">`
    b += rect(0, 0, W, H, '#0f172a')
    for (const k of bricks) if (k.alive) b += rect(k.x, k.y, k.w, k.h, hsl(k.hue, 82, 58), { r: 5 })
    b += rect(px - PW / 2, PY, PW, PH, '#f8fafc', { r: 6 })
    if (state === 'play') {
      const len = 5.5, mag = Math.hypot(ball.vx, ball.vy) || 1
      const ax = ball.x + (ball.vx / mag) * len * 6, ay = ball.y + (ball.vy / mag) * len * 6
      b += `<path d="M${ball.x.toFixed(1)} ${ball.y.toFixed(1)}L${ax.toFixed(1)} ${ay.toFixed(1)}" stroke="#facc15" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="4 4"/>`
    }
    b += circle(ball.x, ball.y, R, '#38bdf8')
    b += text(14, 28, 'Skor ' + score, { size: 15, weight: 700, fill: '#e2e8f0' })
    b += text(W / 2, 28, 'Level ' + (level + 1), { anchor: 'middle', size: 15, weight: 700, fill: '#e2e8f0' })
    b += `<g fill="#fb7185">` + Array.from({ length: Math.max(0, lives) }, (_, i) => `<path transform="translate(${W - 20 - i * 20},13) scale(0.9)" d="M8 14.5 1.6 8A4 4 0 0 1 8 3a4 4 0 0 1 6.4 5z"/>`).join('') + `</g>`
    if (state === 'ready') b += text(W / 2, H / 2 + 42, 'Ketik .luncur untuk mulai', { anchor: 'middle', size: 17, weight: 700 })
    if (state === 'over') {
      b += rect(30, H / 2 - 75, W - 60, 155, '#020617', { r: 14, fo: 0.8 })
      b += text(W / 2, H / 2 - 22, 'GAME OVER', { anchor: 'middle', size: 30, weight: 700 })
      b += text(W / 2, H / 2 + 16, `Skor ${score}  •  Terbaik ${best}`, { anchor: 'middle', size: 17, fill: '#cbd5e1' })
      b += text(W / 2, H / 2 + 52, 'Ketik .luncur untuk main lagi', { anchor: 'middle', size: 15, fill: '#38bdf8' })
    }
    b += `</g><rect width="${W}" height="${H}" rx="16" fill="none" stroke="#2b3a67" stroke-width="2"/></g>`
    b += text(w / 2, oy + H + 26, infoLine(), { anchor: 'middle', size: 12, fill: '#94a3b8' })
    b += text(w / 2, oy + H + 46, '.kiri  .kanan  .pos 0-100  .luncur  .tunggu', { anchor: 'middle', size: 12, fill: '#64748b' })
    return { svg: shell({ w, h, title: 'FATX • Breakout', body: b }), w, h }
  }

  function textView() { return `🧱 Skor ${score} • Level ${level + 1} • Nyawa ${'♥'.repeat(Math.max(0, lives))}\n${infoLine()}` }

  init()
  return {
    meta, handle, view, text: textView,
    isOver: () => state === 'over',
    status: () => `Skor ${score} • Level ${level + 1} • Nyawa ${Math.max(0, lives)} • Terbaik ${best}`,
    scoreLines: () => [`Skor: ${score}`, `Level: ${level + 1}`, `Nyawa: ${Math.max(0, lives)}`, `Terbaik: ${best}`],
    score: () => score,
    best: () => best,
    result: () => ({ over: state === 'over', score }),
    notice: () => '',
  }
}
