// Snake — aturan di-port dari games/snake.html: papan 21×21, ular awal 3 petak, makanan acak,
// tidak boleh berbalik arah, mati jika menabrak dinding/badan. Di WhatsApp permainan berjalan
// per langkah (tiap perintah = ubah arah + maju n petak), bukan real-time.
import { shell, rect, circle, text, pill, hsl } from './util.js'

const N = 21
const V = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] }
const KEY = { w: 'u', a: 'l', s: 'd', d: 'r' }
const NAME = { u: 'atas', d: 'bawah', l: 'kiri', r: 'kanan' }
const MAX_STEPS = 12

export const meta = {
  id: 'snake',
  title: 'Snake',
  help:
    '*Cara main Snake*\n' +
    '• Arah: *.atas* *.bawah* *.kiri* *.kanan* (atau *.w .a .d*, bawah pakai *.bawah*), tambah jumlah langkah: *.kanan 3*\n' +
    '• Rangkaian: *.g wwaass* (tiap huruf = ubah arah + 1 langkah), *.g d4* = ke kanan 4 langkah\n' +
    '• Makan 🔴 untuk menambah skor. Jangan tabrak dinding atau badan sendiri.\n' +
    '• *.greset* mulai baru • *.gstop* selesai',
}

export function create(opts = {}, ctx = {}) {
  let snake, dir, queue, food, score, over, steps
  let best = ctx.best || 0

  function place() { do { food = [(Math.random() * N) | 0, (Math.random() * N) | 0] } while (snake.some((s) => s[0] === food[0] && s[1] === food[1])) }
  function reset() { snake = [[10, 10], [9, 10], [8, 10]]; dir = V.r; queue = []; score = 0; over = false; steps = 0; place() }
  // Aturan asli: arah sama diabaikan (ular tetap lurus), berbalik 180° ditolak.
  function turn(d) {
    const v = V[d], last = queue.length ? queue[queue.length - 1] : dir
    if (v[0] === last[0] && v[1] === last[1]) return 'same'
    if (v[0] === -last[0] && v[1] === -last[1]) return 'reverse'
    if (queue.length < 2) queue.push(v)
    return 'ok'
  }
  function tick() {
    if (over) return
    if (queue.length) dir = queue.shift()
    const h = [snake[0][0] + dir[0], snake[0][1] + dir[1]]
    const ate = h[0] === food[0] && h[1] === food[1]
    const body = ate ? snake : snake.slice(0, -1)
    if (h[0] < 0 || h[1] < 0 || h[0] >= N || h[1] >= N || body.some((s) => s[0] === h[0] && s[1] === h[1])) {
      over = true
      if (score > best) best = score
      return
    }
    snake.unshift(h)
    steps++
    if (ate) { score++; place() } else snake.pop()
  }

  // Satu aksi = (arah, jumlah langkah). Arah 'f' = lurus terus.
  function run(actions) {
    let msg = [], ate0 = score
    for (const [d, n] of actions) {
      if (over) break
      if (d !== 'f' && turn(d) === 'reverse') { msg.push(`↩️ Tidak bisa berbalik ke ${NAME[d]}.`); continue }
      for (let i = 0; i < n && !over; i++) tick()
    }
    if (score > ate0) msg.push(`🔴 Makan! Skor +${score - ate0}`)
    if (over) msg.push('💀 *GAME OVER*')
    return msg.join('\n')
  }

  function handle(input) {
    if (input.kind === 'reset') { reset(); return { msg: 'Game baru dimulai.' } }
    if (over && ['dir', 'seq', 'wait'].includes(input.kind)) { reset(); return { msg: 'Game baru dimulai (permainan sebelumnya sudah berakhir).' } }
    if (input.kind === 'dir') {
      const n = Math.max(1, Math.min(MAX_STEPS, input.n || 1))
      return { msg: run([[input.dir, n]]) }
    }
    if (input.kind === 'wait') return { msg: run([['f', Math.max(1, Math.min(MAX_STEPS, input.n || 1))]]) }
    if (input.kind === 'seq') {
      const acts = []
      let total = 0
      for (const m of String(input.text || '').toLowerCase().matchAll(/([wasd.])(\d{0,2})/g)) {
        const n = m[2] ? Math.max(1, +m[2]) : 1
        total += n
        if (total > 30) break
        acts.push([m[1] === '.' ? 'f' : KEY[m[1]], n])
      }
      if (!acts.length) return { error: 'Contoh: *.g wwaass* atau *.g d4w2*' }
      return { msg: run(acts) }
    }
    return { error: 'Snake dikendalikan dengan arah: *.atas* *.bawah* *.kiri* *.kanan* (atau *.g wasd*).' }
  }

  function view() {
    const S = 420 / N, w = 460, h = 552
    let b = ''
    b += pill(20, 50, 250, 34, `Skor: ${score}  •  Terbaik: ${best}`, { size: 14 })
    b += pill(280, 50, 160, 34, `Langkah: ${steps}`, { size: 14 })
    const ox = 20, oy = 96
    b += rect(ox - 2, oy - 2, 424, 424, '#0f172a', { r: 14, stroke: '#2b3a67', sw: 2 })
    let grid = ''
    for (let i = 0; i <= N; i++) grid += `<path d="M${ox + i * S} ${oy}V${oy + 420}M${ox} ${oy + i * S}H${ox + 420}" stroke="#ffffff" stroke-opacity="0.04" stroke-width="1" fill="none"/>`
    b += grid
    b += circle(ox + food[0] * S + S / 2, oy + food[1] * S + S / 2, S / 2 - 3, '#fb7185')
    snake.forEach((s, i) => { b += rect(ox + s[0] * S + 1.5, oy + s[1] * S + 1.5, S - 3, S - 3, i ? hsl(175 + i * 3, 85, 52) : '#ffffff', { r: 6 }) })
    // mata di kepala
    if (over) {
      b += rect(ox, oy + 145, 420, 130, '#020617', { fo: 0.8 })
      b += text(ox + 210, oy + 196, 'GAME OVER', { anchor: 'middle', size: 32, weight: 700 })
      b += text(ox + 210, oy + 236, `Skor ${score} • Ketik .greset atau arah untuk main lagi`, { anchor: 'middle', size: 14, fill: '#cbd5e1' })
    }
    b += text(w / 2, oy + 420 + 28, `Arah sekarang: ${NAME[Object.keys(V).find((k) => V[k][0] === dir[0] && V[k][1] === dir[1])]}  •  .atas .bawah .kiri .kanan`, { anchor: 'middle', size: 12, fill: '#94a3b8' })
    return { svg: shell({ w, h, title: 'FATX • Snake', body: b }), w, h }
  }

  function textView() {
    const rows = []
    for (let y = 0; y < N; y++) {
      let r = ''
      for (let x = 0; x < N; x++) {
        if (snake[0][0] === x && snake[0][1] === y) r += '🟩'
        else if (snake.some((s) => s[0] === x && s[1] === y)) r += '🟢'
        else if (food[0] === x && food[1] === y) r += '🔴'
        else r += '⬛'
      }
      rows.push(r)
    }
    return rows.join('\n')
  }

  reset()
  return {
    meta, handle, view, text: textView,
    isOver: () => over,
    status: () => (over ? `Game over • Skor ${score}` : `Skor ${score} • Terbaik ${Math.max(best, score)}`),
    scoreLines: () => [`Skor: ${score}`, `Terbaik: ${best}`, `Panjang ular: ${snake.length}`],
    score: () => score,
    best: () => best,
    result: () => ({ over, score }),
    notice: () => '',
  }
}
