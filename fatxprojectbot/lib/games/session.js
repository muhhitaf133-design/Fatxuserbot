// Manajemen sesi game. Satu sesi = satu permainan milik satu pengguna di satu chat.
// Kunci sesi: `${chat}|${pengguna}`, jadi pengguna berbeda (atau chat berbeda) tidak saling mengganggu.
// Game 2 pemain punya dua slot pemain; slot kedua boleh kosong (mode bergantian di satu akun).
const LIMITS = {
  idleMs: Number(process.env.FATX_GAME_SESSION_IDLE_MS) || 20 * 60 * 1000,
  max: Number(process.env.FATX_GAME_MAX_SESSIONS) || 80,
  maxQueue: 4,
}
const sessions = new Set()
const index = new Map()
let seq = 0
const key = (chat, user) => `${chat}|${user}`

export class Session {
  constructor({ chat, user, name, def, game }) {
    this.id = ++seq
    this.chat = chat
    this.def = def
    this.game = game
    this.players = [{ jid: user, name }, null]
    this.created = Date.now()
    this.last = Date.now()
    this.chain = Promise.resolve()
    this.pending = 0
    this.recorded = null
  }
  get owner() { return this.players[0].jid }
  touch() { this.last = Date.now() }
  has(user) { return this.players.some((p) => p?.jid === user) }
  multiplayer() { return !!this.game.multiplayer?.() }
  // Pemain yang berhak jalan pada giliran saat ini. Slot kedua kosong -> pemilik menjalankan kedua sisi.
  currentPlayer() {
    const t = this.game.turn?.() ?? 0
    return this.players[t] || this.players[0]
  }
  canMove(user) { return this.multiplayer() ? this.currentPlayer().jid === user : this.owner === user }
  sideOf(user) { return this.players.findIndex((p) => p?.jid === user) }
  mentions() { return this.players.filter(Boolean).map((p) => p.jid) }
  // Eksekusi berurutan per sesi: dua perintah beruntun tidak bisa saling menimpa.
  run(fn) {
    if (this.pending >= LIMITS.maxQueue) return Promise.reject(new Error('BUSY'))
    this.pending++
    const job = this.chain.then(fn)
    this.chain = job.then(() => {}, () => {})
    return job.finally(() => { this.pending-- })
  }
}

export const find = (chat, user) => index.get(key(chat, user)) || null
// Sesi dipisah per bot: kunci "chat" berbentuk `<bot>|<jid chat>`.
export const roomOf = (bot, jid) => `${bot || 'main'}|${jid}`
// Apakah pengguna sedang bermain di chat ini lewat BOT LAIN? (bot ini lalu diam saja)
export const playingElsewhere = (bot, jid, user) =>
  all().some((s) => s.chat !== roomOf(bot, jid) && s.chat.endsWith(`|${jid}`) && s.has(user))
export const count = () => sessions.size
export const all = () => [...sessions]

export function create({ chat, user, name, def, game }) {
  if (sessions.size >= LIMITS.max) sweep(true)
  if (sessions.size >= LIMITS.max) throw new Error('FULL')
  const s = new Session({ chat, user, name, def, game })
  sessions.add(s)
  index.set(key(chat, user), s)
  return s
}

export function remove(s) {
  sessions.delete(s)
  for (const p of s.players) if (p && index.get(key(s.chat, p.jid)) === s) index.delete(key(s.chat, p.jid))
}

// Pengguna meninggalkan sesi: pemilik = sesi dihapus; pemain kedua = slotnya dikosongkan.
export function leave(s, user) {
  if (s.owner === user) { remove(s); return 'removed' }
  const i = s.players.findIndex((p) => p?.jid === user)
  if (i > 0) { index.delete(key(s.chat, user)); s.players[i] = null; return 'left' }
  return null
}

export function seat(s, user, name) {
  s.players[1] = { jid: user, name }
  index.set(key(s.chat, user), s)
}

// Sesi 2 pemain di chat ini yang masih menunggu lawan.
export function findOpen(chat, exceptUser, ownerHint) {
  const open = all().filter((s) => s.chat === chat && s.multiplayer() && !s.players[1] && s.owner !== exceptUser)
  if (ownerHint) return open.find((s) => s.owner === ownerHint) || null
  return open.sort((a, b) => b.last - a.last)[0] || null
}

export function sweep(force = false) {
  const now = Date.now()
  let n = 0
  for (const s of [...sessions]) if (now - s.last > LIMITS.idleMs) { remove(s); n++ }
  if (force && sessions.size >= LIMITS.max) {
    const oldest = all().sort((a, b) => a.last - b.last)[0]
    if (oldest) { remove(oldest); n++ }
  }
  return n
}

const timer = setInterval(() => sweep(), 60 * 1000)
timer.unref?.()
export const limits = LIMITS
