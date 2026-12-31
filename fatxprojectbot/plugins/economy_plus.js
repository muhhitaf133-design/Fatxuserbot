// Ekonomi tambahan: profil/level/XP, pekerjaan berlevel, dan perintah owner (tambah uang, dll).
import { replyBanner } from '../lib/banners.js'
import {
  CURRENCY_NAME,
  CURRENCY_SYMBOL,
  addXp,
  cooldownLeft,
  findAccount,
  fmtCoin,
  getAccount,
  keyOf,
  levelBonus,
  levelUpText,
  parseBet,
  saveEconomy,
  topLevel,
  xpBar,
  xpNeeded,
} from '../lib/economy.js'
import { normalizePhone, resolveToPn } from '../lib/phone.js'
import { boldFont, num, pick, rand } from '../lib/utils.js'

const E = { category: 'Mata Uang' }
const MIN = 60 * 1000

// ------------------------------------------------------------------ Pekerjaan
// failChance = peluang gagal (kena denda kecil, tetap dapat sedikit XP)
const JOBS = [
  {
    cmd: ['kuli', 'kulibangunan'], field: 'lastKuli', label: 'jadi kuli bangunan', icon: '🧱', minLevel: 1, cdMs: 3 * MIN, min: 150, max: 400, xp: 8, failChance: 0,
    ok: ['Anda mengaduk semen seharian', 'Anda mengangkut bata sampai pegal', 'Anda memasang keramik dengan rapi'],
  },
  {
    cmd: ['ngojek', 'ojek'], field: 'lastOjek', label: 'ngojek', icon: '🛵', minLevel: 1, cdMs: 4 * MIN, min: 300, max: 700, xp: 15, failChance: 0.15,
    ok: ['Anda mengantar penumpang ke bandara', 'Anda dapat penumpang jam sibuk', 'Anda dapat tip dari penumpang ramah'],
    fail: ['Ban motor bocor di tengah jalan', 'Penumpang kabur tanpa bayar', 'Anda kena tilang karena lawan arah'],
  },
  {
    cmd: ['kurir', 'antarpaket'], field: 'lastKurir', label: 'jadi kurir paket', icon: '📦', minLevel: 1, cdMs: 5 * MIN, min: 350, max: 800, xp: 18, failChance: 0.1,
    ok: ['Semua paket sampai tepat waktu', 'Anda menyelesaikan 30 paket hari ini', 'Pelanggan memberi rating bintang 5'],
    fail: ['Paket tertukar alamat', 'Paket rusak di perjalanan'],
  },
  {
    cmd: ['dagang', 'berdagang', 'jualanbakso'], field: 'lastDagang', label: 'berdagang di pasar', icon: '🏪', minLevel: 3, cdMs: 6 * MIN, min: 500, max: 1100, xp: 25, failChance: 0.15,
    ok: ['Dagangan Anda laris manis', 'Pelanggan borong dagangan Anda', 'Anda untung besar di hari pasar'],
    fail: ['Dagangan sepi pembeli seharian', 'Sebagian dagangan basi'],
  },
  {
    cmd: ['ternak', 'beternak'], field: 'lastTernak', label: 'beternak', icon: '🐄', minLevel: 5, cdMs: 8 * MIN, min: 800, max: 1600, xp: 35, failChance: 0.1,
    ok: ['Susu sapi Anda terjual semua', 'Panen telur melimpah', 'Ternak Anda gemuk dan sehat'],
    fail: ['Ternak Anda sakit, biaya dokter hewan', 'Pakan ternak habis lebih cepat'],
  },
  {
    cmd: ['ngoding', 'freelance', 'coding'], field: 'lastNgoding', label: 'ngoding freelance', icon: '💻', minLevel: 10, cdMs: 10 * MIN, min: 1500, max: 3000, xp: 50, failChance: 0.2,
    ok: ['Klien puas dengan website buatan Anda', 'Bug kritis berhasil diperbaiki', 'Proyek aplikasi selesai tepat waktu'],
    fail: ['Klien minta revisi tanpa akhir', 'Server Anda down saat demo'],
  },
  {
    cmd: ['pilot', 'terbang'], field: 'lastPilot', label: 'menerbangkan pesawat', icon: '✈️', minLevel: 20, cdMs: 15 * MIN, min: 3000, max: 6000, xp: 90, failChance: 0.15,
    ok: ['Penerbangan mendarat mulus', 'Anda membawa 180 penumpang dengan selamat'],
    fail: ['Penerbangan tertunda karena cuaca buruk', 'Anda kena denda maskapai'],
  },
]

function runJob(c, job) {
  const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
  if (u.level < job.minLevel) {
    return c.reply(`🔒 Pekerjaan *${job.label}* butuh level *${job.minLevel}* (level Anda: ${u.level}).\nTambah XP dengan bekerja, daily, atau menang taruhan.`)
  }
  const wait = cooldownLeft(u, job.field, job.cdMs)
  if (wait) return c.reply(`Tunggu *${wait}* lagi sebelum ${job.label}.`)
  u[job.field] = Date.now()

  if (job.fail && Math.random() < job.failChance) {
    const fine = Math.min(u.wallet, rand(Math.round(job.min * 0.2), Math.round(job.min * 0.5)))
    u.wallet -= fine
    const gain = Math.max(1, Math.round(job.xp / 3))
    const up = addXp(u, gain)
    saveEconomy()
    return c.reply(
      `${job.icon} *${boldFont('GAGAL')}* — ${pick(job.fail)}.\nBiaya/denda: *-${fmtCoin(fine)}* | XP: *+${gain}*\nDompet: *${fmtCoin(u.wallet)}*${levelUpText(u, up)}`,
    )
  }

  const reward = Math.round(rand(job.min, job.max) * levelBonus(u.level))
  u.wallet += reward
  const up = addXp(u, job.xp)
  saveEconomy()
  return c.reply(
    `${job.icon} *${boldFont(job.label.toUpperCase())}*\n${pick(job.ok)}.\n\nPenghasilan: *+${fmtCoin(reward)}*\nXP: *+${job.xp}* | Level: *${u.level}*\nDompet: *${fmtCoin(u.wallet)}*${levelUpText(u, up)}`,
  )
}

const jobPlugins = JOBS.map((job) => ({
  ...E,
  cmd: job.cmd,
  desc: `${job.icon} ${job.label} (level ${job.minLevel}+, cooldown ${job.cdMs / MIN} menit)`,
  run: (c) => runJob(c, job),
}))

// --------------------------------------------------------------------- Owner
// Ekonomi bersifat global (satu data untuk semua), jadi hanya bot utama.
const OWN = { category: 'Owner', owner: true, mainOnly: true }

// Target: mention / balas pesan / nomor yang diketik; argumen terakhir = jumlah.
async function resolveJid(c, raw) {
  if (!raw) return null
  const r = await resolveToPn(c.rawSock || c.sock, raw, { meta: c.meta })
  return r.pn || r.lid || raw
}

async function parseOwnerTarget(c) {
  const amtArg = c.args[c.args.length - 1]
  const rest = c.args.slice(0, -1)
  const typed = rest.map((a) => normalizePhone(a)).find(Boolean)
  let jid = typed ? `${typed}@s.whatsapp.net` : await resolveJid(c, c.users?.()[0])
  if (!typed && jid && keyOf(jid) === String(amtArg || '').replace(/\D/g, '')) jid = null // itu jumlah, bukan nomor
  return { amtArg, jid: jid || c.sender.pn || c.sender.id }
}

const owner = [
  {
    ...OWN,
    cmd: ['addmoney', 'tambahuang', 'addkoin'],
    desc: `Owner: tambah ${CURRENCY_NAME} ke dompet pemain (tanpa target = diri sendiri)`,
    usage: '[@user|nomor] <jumlah>',
    async run(c) {
      const { amtArg, jid } = await parseOwnerTarget(c)
      const amt = parseBet(amtArg, 0, 1)
      if (!amt || amt < 1) return c.reply(`Contoh:\n${c.prefix}addmoney 100000\n${c.prefix}addmoney @user 50k\n${c.prefix}addmoney 6281234567890 2m`)
      const u = getAccount(jid)
      u.wallet += amt
      saveEconomy()
      return c.reply(`✅ Ditambahkan *${fmtCoin(amt)}* ke *@${num(jid)}*.\nDompet sekarang: *${fmtCoin(u.wallet)}*`, [jid])
    },
  },
  {
    ...OWN,
    cmd: ['delmoney', 'kurangiuang', 'delkoin'],
    desc: `Owner: kurangi ${CURRENCY_NAME} di dompet pemain`,
    usage: '[@user|nomor] <jumlah>',
    async run(c) {
      const { amtArg, jid } = await parseOwnerTarget(c)
      const amt = parseBet(amtArg, 0, 1)
      if (!amt) return c.reply(`Contoh: ${c.prefix}delmoney @user 5000`)
      const u = getAccount(jid)
      const taken = Math.min(u.wallet, amt)
      u.wallet -= taken
      saveEconomy()
      return c.reply(`✅ Dikurangi *${fmtCoin(taken)}* dari *@${num(jid)}*.\nDompet sekarang: *${fmtCoin(u.wallet)}*`, [jid])
    },
  },
  {
    ...OWN,
    cmd: ['setmoney', 'aturuang'],
    desc: 'Owner: set saldo dompet pemain ke jumlah tertentu',
    usage: '[@user|nomor] <jumlah>',
    async run(c) {
      const { amtArg, jid } = await parseOwnerTarget(c)
      const amt = amtArg === '0' ? 0 : parseBet(amtArg, 0, 1)
      if (amt === null || amt === undefined) return c.reply(`Contoh: ${c.prefix}setmoney @user 100000`)
      const u = getAccount(jid)
      u.wallet = amt
      saveEconomy()
      return c.reply(`✅ Dompet *@${num(jid)}* diatur ke *${fmtCoin(u.wallet)}*.`, [jid])
    },
  },
  {
    ...OWN,
    cmd: ['addxp', 'tambahxp'],
    desc: 'Owner: tambah XP pemain (otomatis naik level)',
    usage: '[@user|nomor] <jumlah>',
    async run(c) {
      const { amtArg, jid } = await parseOwnerTarget(c)
      const amt = parseBet(amtArg, 0, 1)
      if (!amt) return c.reply(`Contoh: ${c.prefix}addxp @user 500`)
      const u = getAccount(jid)
      const up = addXp(u, amt)
      saveEconomy()
      return c.reply(`✅ *+${amt} XP* untuk *@${num(jid)}*.\nLevel: *${u.level}* | ${xpBar(u)}${levelUpText(u, up)}`, [jid])
    },
  },
  {
    ...OWN,
    cmd: ['setlevel', 'aturlevel'],
    desc: 'Owner: set level pemain (1-100)',
    usage: '[@user|nomor] <level>',
    async run(c) {
      const { amtArg, jid } = await parseOwnerTarget(c)
      const lv = parseInt(amtArg, 10)
      if (!(lv >= 1 && lv <= 100)) return c.reply(`Contoh: ${c.prefix}setlevel @user 25 (1-100)`)
      const u = getAccount(jid)
      u.level = lv
      u.xp = 0
      saveEconomy()
      return c.reply(`✅ Level *@${num(jid)}* diatur ke *${lv}*.`, [jid])
    },
  },
  {
    ...OWN,
    cmd: ['resetekonomi', 'resetakun'],
    desc: 'Owner: reset akun ekonomi pemain ke awal',
    usage: '<@user|nomor>',
    async run(c) {
      const typed = c.args.map((a) => normalizePhone(a)).find(Boolean)
      const jid = typed ? `${typed}@s.whatsapp.net` : await resolveJid(c, c.users?.()[0])
      if (!jid) return c.reply(`Contoh: ${c.prefix}resetekonomi @user`)
      const u = findAccount(jid)
      if (!u) return c.reply('Pemain belum punya akun ekonomi.')
      Object.assign(u, { wallet: 0, bank: 0, bankLimit: 50000, shieldUntil: 0, level: 1, xp: 0, wins: 0, losses: 0, items: {} })
      saveEconomy()
      return c.reply(`♻️ Akun ekonomi *@${num(jid)}* direset.`, [jid])
    },
  },
]

// --------------------------------------------------------------- Profil & info
export default [
  ...jobPlugins,
  ...owner,
  {
    ...E,
    cmd: ['profil', 'level', 'rank', 'profilkoin'],
    desc: 'Lihat level, XP, saldo, dan statistik',
    usage: '[@user]',
    async run(c) {
      const tJid = (await resolveJid(c, c.users?.()[0])) || c.sender.pn || c.sender.id
      const self = keyOf(tJid) === keyOf(c.sender.pn || c.sender.id)
      const u = getAccount(tJid, self ? c.pushName : '')
      const need = xpNeeded(u.level)
      return replyBanner(
        c,
        'economy',
        `👤 *${boldFont('PROFIL')}* — *${u.name}*\n\n` +
          `⭐ Level: *${u.level}*\n` +
          `📈 XP: ${xpBar(u)}\n` +
          `   _${need - u.xp} XP lagi menuju level ${u.level + 1}_\n` +
          `💼 Bonus kerja: *+${Math.round((levelBonus(u.level) - 1) * 100)}%*\n\n` +
          `👛 Dompet: *${fmtCoin(u.wallet)}*\n` +
          `🏦 Bank: *${fmtCoin(u.bank)}*\n` +
          `🏆 Menang/Kalah: *${u.wins} / ${u.losses}*`,
      )
    },
  },
  {
    ...E,
    cmd: ['pekerjaan', 'listkerja', 'jobs'],
    desc: 'Daftar pekerjaan, syarat level, dan cooldown',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const rows = JOBS.map((j) => {
        const lock = u.level < j.minLevel ? '🔒' : '✅'
        return `${lock} ${j.icon} \`${c.prefix}${j.cmd[0]}\` — Lv ${j.minLevel}+, ${fmtCoin(j.min)}–${fmtCoin(j.max)}, ${j.cdMs / MIN} mnt`
      })
      return c.reply(
        `💼 *${boldFont('DAFTAR PEKERJAAN')}*\nLevel Anda: *${u.level}*\n\n` +
          `✅ ${c.prefix}kerja, ${c.prefix}nambang, ${c.prefix}mancing, ${c.prefix}berburu, ${c.prefix}mulung\n` +
          `${rows.join('\n')}\n\n_Level naik = bonus penghasilan +2% per level (maks +50%) dan hadiah ${CURRENCY_SYMBOL}._`,
      )
    },
  },
  {
    ...E,
    cmd: ['toplevel', 'toplvl'],
    desc: 'Peringkat pemain dengan level tertinggi',
    run(c) {
      const list = topLevel(10)
      if (!list.length) return c.reply('Belum ada akun ekonomi terdaftar.')
      return c.reply(`🏆 *${boldFont('PERINGKAT LEVEL')}*\n\n${list.map((x, i) => `${i + 1}. *${x.name}* — Level ${x.level} (${x.xp} XP)`).join('\n')}`)
    },
  },
]
