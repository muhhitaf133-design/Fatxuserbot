// Flappy Bird — fisika di-port dari games/flappy.html: gravitasi 0.40, lompat -7.2, celah 162,
// kecepatan 2.55, jarak pipa 228, tabrakan lingkaran-persegi. Karena WhatsApp tidak real-time,
// waktu dibagi per "langkah" (STEP frame): tiap huruf pada perintah = (lompat atau diam) lalu
// simulasi STEP frame dengan aturan yang sama persis dengan versi asli (dt = 1 frame).
import { shell, rect, circle, text, pill } from './util.js'

const W = 360, H = 640, GROUND = H - 90, G = 0.40, JUMP = -7.2, GAP = 162, SPEED = 2.55, BX = 92, PW = 54
const STEP = 10 // frame per langkah
const MAX_SEQ = 14

export const meta = {
  id: 'flappy',
  title: 'Flappy Bird',
  help:
    '*Cara main Flappy Bird*\n' +
    `• *.flap* = lompat lalu waktu berjalan ${STEP} frame\n` +
    '• Rangkaian: *.flap f..f.* → *f* = lompat, *.* = biarkan jatuh (tiap karakter ±0,17 detik game)\n' +
    '• Boleh juga *.g f..f.* atau *.tunggu 2* (biarkan jatuh)\n' +
    '• Lewati celah pipa untuk menambah skor. Menyentuh pipa/tanah = game over.\n' +
    '• *.greset* mulai baru • *.gstop* selesai',
}

function hitCircleRect(cx, cy, cr, rx, ry, rw, rh) {
  const nx = Math.max(rx, Math.min(cx, rx + rw)), ny = Math.max(ry, Math.min(cy, ry + rh))
  const dx = cx - nx, dy = cy - ny
  return dx * dx + dy * dy < cr * cr
}

export function create(opts = {}, ctx = {}) {
  let bird, pipes, score, state, animT, pipeDist
  let best = ctx.best || 0

  function reset() { bird = { y: 290, v: 0, r: 13 }; pipes = []; score = 0; pipeDist = 90; state = 'ready'; animT = 0 }
  function die() { if (state === 'over') return; state = 'over'; if (score > best) best = score }
  function update(dt) {
    animT += dt
    if (state === 'ready') { bird.y = 290 + Math.sin(animT / 12) * 8; return }
    if (state === 'over') return
    bird.v += G * dt; bird.y += bird.v * dt
    pipeDist += SPEED * dt
    if (pipeDist >= 228) {
      pipeDist = 0
      const top = 68 + Math.random() * (GROUND - GAP - 136)
      pipes.push({ x: W + 12, top, done: false })
    }
    for (const p of pipes) {
      p.x -= SPEED * dt
      if (!p.done && p.x + PW < BX) { p.done = true; score++ }
      if (
        hitCircleRect(BX, bird.y, bird.r, p.x, 0, PW, p.top) ||
        hitCircleRect(BX, bird.y, bird.r, p.x - 4, p.top - 24, PW + 8, 24) ||
        hitCircleRect(BX, bird.y, bird.r, p.x, p.top + GAP, PW, GROUND - (p.top + GAP)) ||
        hitCircleRect(BX, bird.y, bird.r, p.x - 4, p.top + GAP, PW + 8, 24)
      ) die()
    }
    pipes = pipes.filter((p) => p.x > -74)
    if (bird.y + bird.r >= GROUND) { bird.y = GROUND - bird.r; die() }
    if (bird.y - bird.r < 0) { bird.y = bird.r; bird.v = 0 }
  }
  function flap() { if (state === 'ready') { state = 'play'; bird.v = JUMP } else if (state === 'play') bird.v = JUMP }
  function advance(frames) { for (let i = 0; i < frames && state !== 'over'; i++) update(1) }

  function runSeq(seq) {
    const s0 = score
    for (const ch of seq) {
      if (state === 'over') break
      if (ch === 'f') flap()
      advance(STEP)
    }
    const out = []
    if (score > s0) out.push(`✅ Lolos pipa! Skor +${score - s0}`)
    if (state === 'over') out.push(bird.y + bird.r >= GROUND ? '💥 Menabrak tanah — *GAME OVER*' : '💥 Menabrak pipa — *GAME OVER*')
    return out.join('\n')
  }

  function handle(input) {
    if (input.kind === 'reset') { reset(); return { msg: 'Game baru dimulai.' } }
    if (state === 'over' && ['flap', 'seq', 'wait'].includes(input.kind)) { reset(); return { msg: 'Game baru dimulai. Ketuk lagi untuk terbang!' } }
    if (input.kind === 'flap' || input.kind === 'seq') {
      let seq = String(input.text || '').toLowerCase().replace(/[1^u]/g, 'f').replace(/[^f.]/g, (c) => (/[0_\-\s]/.test(c) ? '.' : ''))
      if (!seq) seq = 'f'
      if (seq.length > MAX_SEQ) seq = seq.slice(0, MAX_SEQ)
      return { msg: runSeq(seq) }
    }
    if (input.kind === 'wait') return { msg: runSeq('.'.repeat(Math.max(1, Math.min(MAX_SEQ, input.n || 1)))) }
    return { error: 'Flappy dikendalikan dengan *.flap* (lompat). Contoh: *.flap f..f.*' }
  }

  function nextPipe() { return pipes.find((p) => p.x + PW >= BX - bird.r) }
  function infoLine() {
    const p = nextPipe()
    if (state === 'over') return `Skor ${score} • Terbaik ${best}`
    if (!p) return state === 'ready' ? 'Siap! Ketik .flap untuk mulai terbang.' : `Burung y=${Math.round(bird.y)} • pipa belum muncul`
    return `Burung y=${Math.round(bird.y)} • celah pipa y=${Math.round(p.top)}–${Math.round(p.top + GAP)} • jarak ${Math.max(0, Math.round(p.x - BX))}px`
  }

  function view() {
    const pad = 20, w = W + pad * 2, h = H + 90
    let b = ''
    const ox = pad, oy = 52
    b += `<g transform="translate(${ox},${oy})"><clipPath id="fc"><rect width="${W}" height="${H}" rx="16"/></clipPath><g clip-path="url(#fc)">`
    b += `<rect width="${W}" height="${H}" fill="url(#sky)"/>`
    for (let i = 0; i < 4; i++) {
      const cx = ((i * 140 - animT * 0.3) % (W + 120) + W + 120) % (W + 120) - 60, cy = 80 + i * 55
      b += circle(cx, cy, 24, '#ffffff', { fo: 0.73 }) + circle(cx + 24, cy + 6, 20, '#ffffff', { fo: 0.73 }) + circle(cx - 24, cy + 6, 18, '#ffffff', { fo: 0.73 })
    }
    const pipe = (px, top) => {
      const st = { stroke: '#065f46', sw: 3 }, bt = top + GAP
      return rect(px, 0, PW, top, '#34d399', st) + rect(px - 4, top - 24, PW + 8, 24, '#34d399', st) + rect(px, bt, PW, GROUND - bt, '#34d399', st) + rect(px - 4, bt, PW + 8, 24, '#34d399', st)
    }
    pipes.forEach((p) => { b += pipe(p.x, p.top) })
    b += rect(0, GROUND, W, H - GROUND, '#e2d694') + rect(0, GROUND, W, 14, '#4ade80')
    const off = (state === 'over' ? 0 : animT * SPEED) % 24
    for (let i = -1; i < W / 24 + 2; i++) b += rect(i * 24 - off, GROUND + 14, 12, 6, '#cab96a')
    const rot = (Math.max(-0.5, Math.min(1.2, bird.v / 10)) * 180) / Math.PI
    b += `<g transform="translate(${BX},${bird.y.toFixed(1)}) rotate(${rot.toFixed(1)})">` +
      circle(0, 0, bird.r, '#fbbf24', { stroke: '#92400e', sw: 2 }) + circle(5, -5, 5, '#ffffff') + circle(7, -5, 2.2, '#0f172a') +
      `<polygon points="9,1 22,5 9,9" fill="#f97316"/>` + `<ellipse cx="-4" cy="${(3 + Math.sin(animT / 3) * 3).toFixed(1)}" rx="8" ry="4.5" fill="#fef3c7"/></g>`
    b += text(W / 2, 88, String(score), { anchor: 'middle', size: 52, weight: 700, stroke: '#0f172a', sw: 5, fill: '#ffffff' })
    if (state === 'ready') {
      b += text(W / 2, 380, 'Ketik .flap untuk terbang', { anchor: 'middle', size: 22, weight: 700, stroke: '#0f172a', sw: 4, fill: '#ffffff' })
      b += text(W / 2, 410, 'FATX • Flappy Bird', { anchor: 'middle', size: 15, stroke: '#0f172a', sw: 3, fill: '#ffffff' })
    }
    if (state === 'over') {
      const medal = score >= 40 ? '🏆 Platinum' : score >= 20 ? '🥇 Emas' : score >= 10 ? '🥈 Perak' : score >= 5 ? '🥉 Perunggu' : ''
      b += rect(36, 215, W - 72, 215, '#020617', { fo: 0.8 })
      b += text(W / 2, 265, 'GAME OVER', { anchor: 'middle', size: 32, weight: 700 })
      if (medal) b += text(W / 2, 298, medal.replace(/^\S+\s/, ''), { anchor: 'middle', size: 18, weight: 700, fill: '#fde047' })
      b += text(W / 2, 340, `Skor: ${score}   Terbaik: ${best}`, { anchor: 'middle', size: 20 })
      b += text(W / 2, 390, 'Ketik .flap untuk main lagi', { anchor: 'middle', size: 15, fill: '#cbd5e1' })
    }
    b += `</g><rect width="${W}" height="${H}" rx="16" fill="none" stroke="#2b3a67" stroke-width="2"/></g>`
    b += text(w / 2, oy + H + 26, infoLine(), { anchor: 'middle', size: 12, fill: '#94a3b8' })
    const defs = `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0ea5e9"/><stop offset="1" stop-color="#bae6fd"/></linearGradient>`
    return { svg: shell({ w, h, title: 'FATX • Flappy Bird', body: b, defs }), w, h }
  }

  function textView() {
    return `🐤 Skor ${score}\n${infoLine()}`
  }

  reset()
  return {
    meta, handle, view, text: textView,
    isOver: () => state === 'over',
    status: () => (state === 'over' ? `Game over • Skor ${score} • Terbaik ${best}` : `Skor ${score} • Terbaik ${best}`),
    scoreLines: () => [`Skor: ${score}`, `Terbaik: ${best}`, infoLine()],
    score: () => score,
    best: () => best,
    result: () => ({ over: state === 'over', score }),
    notice: () => infoLine(),
  }
}
