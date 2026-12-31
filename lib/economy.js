import { collection } from './db.js'
import { num } from './utils.js'

const col = collection('economy', {})

export const CURRENCY_SYMBOL = 'FC'
export const CURRENCY_NAME = 'FatzCoin'

export const SHOP_ITEMS = {
  beliung: { price: 1500, desc: 'Menambah hasil .nambang sebesar 40%' },
  pancing: { price: 1500, desc: 'Menambah hasil .mancing sebesar 40%' },
  pedang: { price: 2000, desc: 'Menambah hasil .berburu dan peluang menang .duel' },
  tameng: { price: 1200, desc: 'Melindungi dompet dari .rob selama 24 jam' },
}

export const keyOf = (jid) => num(jid) || String(jid || '').replace(/\D/g, '')

export function getAccount(jid, name = '') {
  const k = keyOf(jid)
  if (!k) return null
  if (!col.data[k]) {
    col.data[k] = {
      name: name || k,
      wallet: 0,
      bank: 0,
      bankLimit: 50000,
      shieldUntil: 0,
      streakDaily: 0,
      lastDaily: 0,
      lastWork: 0,
      lastMine: 0,
      lastFish: 0,
      lastHunt: 0,
      lastMulung: 0,
      lastRob: 0,
      level: 1,
      xp: 0,
      wins: 0,
      losses: 0,
      items: {},
    }
    col.save()
  }
  const u = col.data[k]
  if (name && name !== 'Kak') u.name = name
  u.items ||= {}
  u.level = Math.max(1, Number(u.level) || 1)
  u.xp = Math.max(0, Number(u.xp) || 0)
  return u
}

export const saveEconomy = () => col.save()

export const fmtCoin = (n) => `${Math.floor(Number(n) || 0).toLocaleString('id-ID')} ${CURRENCY_SYMBOL}`

export function parseBet(arg, maxBalance, minBet = 10) {
  const s = String(arg || '').trim().toLowerCase()
  if (!s) return null
  if (s === 'all' || s === 'semua' || s === 'max') return maxBalance >= minBet ? Math.floor(maxBalance) : -1
  const mult = s.endsWith('k') ? 1000 : s.endsWith('m') ? 1000000 : 1
  const raw = Number(mult > 1 ? s.slice(0, -1) : s)
  if (!Number.isFinite(raw) || raw <= 0) return null
  const val = Math.floor(raw * mult)
  return val >= minBet ? val : null
}

export function cooldownLeft(user, field, durationMs) {
  const prev = Number(user[field] || 0)
  const diff = durationMs - (Date.now() - prev)
  if (diff <= 0) return ''
  const sec = Math.ceil(diff / 1000)
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return [h && `${h} jam`, m && `${m} menit`, `${s} detik`].filter(Boolean).join(' ')
}

export function topRich(limit = 10) {
  return Object.entries(col.data)
    .map(([id, u]) => ({
      id,
      name: u.name || id,
      wallet: u.wallet || 0,
      bank: u.bank || 0,
      total: (u.wallet || 0) + (u.bank || 0),
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit)
}

// ------------------------------------------------------------------ XP & Level
export const MAX_LEVEL = 100
// XP yang dibutuhkan untuk naik dari level `level` ke level berikutnya
export const xpNeeded = (level) => Math.floor(100 * Math.pow(Math.max(1, level), 1.35))
// Bonus pendapatan kerja: +2% per level (maks +50%)
export const levelBonus = (level) => 1 + Math.min(Math.max(level - 1, 0), 25) * 0.02
export const levelReward = (level) => level * 250

export const xpBar = (u, size = 10) => {
  const need = xpNeeded(u.level)
  const filled = Math.min(size, Math.floor((u.xp / need) * size))
  return `${'█'.repeat(filled)}${'░'.repeat(size - filled)} ${u.xp}/${need}`
}

// Tambah XP; otomatis naik level (bisa lebih dari satu) dan memberi hadiah koin.
// Mengembalikan { levelUps, coins } untuk ditampilkan di pesan.
export function addXp(u, amount) {
  const res = { levelUps: 0, coins: 0 }
  u.xp = Math.max(0, (Number(u.xp) || 0) + Math.floor(amount))
  while (u.level < MAX_LEVEL && u.xp >= xpNeeded(u.level)) {
    u.xp -= xpNeeded(u.level)
    u.level += 1
    res.levelUps += 1
    res.coins += levelReward(u.level)
    u.wallet += levelReward(u.level)
  }
  if (u.level >= MAX_LEVEL) u.xp = Math.min(u.xp, xpNeeded(MAX_LEVEL))
  return res
}

export const levelUpText = (u, r) =>
  r?.levelUps ? `\n\n🎉 *LEVEL UP!* Sekarang level *${u.level}*  (hadiah *+${fmtCoin(r.coins)}*)` : ''

export function topLevel(limit = 10) {
  return Object.entries(col.data)
    .map(([id, u]) => ({ id, name: u.name || id, level: Number(u.level) || 1, xp: Number(u.xp) || 0 }))
    .sort((a, b) => b.level - a.level || b.xp - a.xp)
    .slice(0, limit)
}

export const findAccount = (jid) => {
  const k = keyOf(jid)
  return k && col.data[k] ? col.data[k] : null
}
