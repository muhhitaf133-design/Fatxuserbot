import { replyBanner } from '../lib/banners.js'
import {
  CURRENCY_NAME,
  CURRENCY_SYMBOL,
  SHOP_ITEMS,
  addXp,
  levelBonus,
  levelUpText,
  cooldownLeft,
  fmtCoin,
  getAccount,
  keyOf,
  parseBet,
  saveEconomy,
  topRich,
} from '../lib/economy.js'
import { normalizePhone, resolveToPn } from '../lib/phone.js'
import { boldFont, num, pick, rand } from '../lib/utils.js'

const E = { category: 'Mata Uang' }
const pendingDuels = new Map()
const MIN_10 = 10 * 60 * 1000
const MIN_5 = 5 * 60 * 1000
const HOUR_24 = 24 * 60 * 60 * 1000

const targetJidOf = (c) => c.quoted?.sender || c.mentions?.[0] || c.users?.()?.[0]

async function resolveTargetJid(c) {
  const raw = targetJidOf(c)
  if (!raw) return null
  const r = await resolveToPn(c.rawSock || c.sock, raw, { meta: c.meta })
  return r.pn || r.lid || raw
}

function runEarnJob(c, { field, cdMs, label, min, max, itemBonus, xp = 10 }) {
  const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
  const wait = cooldownLeft(u, field, cdMs)
  if (wait) return c.reply(`Tunggu *${wait}* lagi sebelum ${label}.`)
  let reward = rand(min, max)
  const hasBonus = itemBonus && Number(u.items?.[itemBonus] || 0) > 0
  if (hasBonus) reward = Math.round(reward * 1.4)
  reward = Math.round(reward * levelBonus(u.level))
  u[field] = Date.now()
  u.wallet += reward
  const up = addXp(u, xp)
  saveEconomy()
  return c.reply(
    `🪙 Anda selesai ${label} dan mendapat *+${fmtCoin(reward)}* & *+${xp} XP*${hasBonus ? ` (bonus ${itemBonus} +40%)` : ''}.\n` +
      `Dompet: *${fmtCoin(u.wallet)}* | Level: *${u.level}*${levelUpText(u, up)}`,
  )
}

export default [
  {
    ...E,
    cmd: ['matauang', 'menumatauang', 'ekonomi', 'economy'],
    desc: 'Menu khusus mata uang, bank, rob, casino, dan duel',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const shieldActive = u.shieldUntil > Date.now()
      return replyBanner(
        c,
        'economy',
        `🪙 *${boldFont('MENU MATA UANG & EKONOMI')}*\n\n` +
          `Pemain: *${u.name}* | Level *${u.level}*\n` +
          `Dompet: *${fmtCoin(u.wallet)}* | Bank: *${fmtCoin(u.bank)}* / ${fmtCoin(u.bankLimit)}\n` +
          `Tameng Rob: *${shieldActive ? 'Aktif' : 'Tidak aktif'}* | Rekor Duel/Casino: *${u.wins}M / ${u.losses}K*\n\n` +
          `*${boldFont('BANK & SALDO')}*\n` +
          `• \`${c.prefix}dompet\` [@user] : cek saldo dompet & bank\n` +
          `• \`${c.prefix}bank\` : info rekening & limit bank\n` +
          `• \`${c.prefix}deposit <jumlah|all>\` : setor ke bank (aman dari rob)\n` +
          `• \`${c.prefix}withdraw <jumlah|all>\` : tarik dari bank ke dompet\n` +
          `• \`${c.prefix}upgradebank\` : naikkan limit penyimpanan bank\n` +
          `• \`${c.prefix}transfer <@user> <jumlah>\` : kirim ${CURRENCY_NAME}\n` +
          `• \`${c.prefix}topkaya\` : peringkat saldo terbanyak\n\n` +
          `*${boldFont('PENDAPATAN & TOKO')}*\n` +
          `• \`${c.prefix}daily\` : klaim hadiah harian + bonus streak\n` +
          `• \`${c.prefix}kerja\`, \`${c.prefix}nambang\`, \`${c.prefix}mancing\`, \`${c.prefix}berburu\`, \`${c.prefix}mulung\`\n` +
          `• \`${c.prefix}tokokoin\` : lihat daftar alat & pelindung\n` +
          `• \`${c.prefix}belikoin <item>\` | \`${c.prefix}tas\` : beli & cek inventori\n\n` +
          `*${boldFont('LEVEL & PEKERJAAN')}*\n` +
          `• \`${c.prefix}profil\` : lihat level, XP, dan statistik\n` +
          `• \`${c.prefix}pekerjaan\` : daftar pekerjaan (ngojek, kurir, dagang, dll)\n` +
          `• \`${c.prefix}toplevel\` : peringkat level tertinggi\n\n` +
          `*${boldFont('ROB, DUEL & CASINO')}*\n` +
          `• \`${c.prefix}rob <@user>\` : rampok uang di dompet lawan\n` +
          `• \`${c.prefix}duel <@user> <taruhan>\` : tantang duel PvP (\`.terima\` / \`.tolak\`)\n` +
          `• \`${c.prefix}casino <taruhan>\` : adu skor lawan bandar\n` +
          `• \`${c.prefix}slot <taruhan>\` : mesin slot 3 gulungan (hingga 5x)\n` +
          `• \`${c.prefix}roulette <merah|hitam|hijau> <taruhan>\`\n` +
          `• \`${c.prefix}coinbet <kepala|ekor> <taruhan>\`\n` +
          `• \`${c.prefix}dicebet <1-6> <taruhan>\`\n` +
          `• \`${c.prefix}blackjack <taruhan>\``,
      )
    },
  },
  {
    ...E,
    cmd: ['dompet', 'saldo', 'bal', 'wallet'],
    desc: `Cek saldo ${CURRENCY_NAME} di dompet dan bank`,
    usage: '[@user]',
    async run(c) {
      const tJid = (await resolveTargetJid(c)) || c.sender.pn || c.sender.id
      const u = getAccount(tJid, tJid === (c.sender.pn || c.sender.id) ? c.pushName : '')
      const total = u.wallet + u.bank
      return c.reply(
        `👛 *${boldFont('DOMPET ' + CURRENCY_SYMBOL)}*\n\n` +
          `Pemilik: *${u.name}*\n` +
          `Dompet: *${fmtCoin(u.wallet)}*\n` +
          `Bank: *${fmtCoin(u.bank)}* (maks ${fmtCoin(u.bankLimit)})\n` +
          `Total Kekayaan: *${fmtCoin(total)}*`,
      )
    },
  },
  {
    ...E,
    cmd: ['bank', 'rekening'],
    desc: 'Lihat info rekening bank dan kapasitas simpanan',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const upgradeCost = Math.round(u.bankLimit * 0.4)
      return replyBanner(
        c,
        'economy',
        `🏦 *${boldFont('BANK FATX')}*\n\n` +
          `Nasabah: *${u.name}*\n` +
          `Saldo Bank: *${fmtCoin(u.bank)}*\n` +
          `Kapasitas: *${fmtCoin(u.bankLimit)}*\n` +
          `Dompet Tunai: *${fmtCoin(u.wallet)}*\n\n` +
          `Setor: \`${c.prefix}deposit <jumlah|all>\`\n` +
          `Tarik: \`${c.prefix}withdraw <jumlah|all>\`\n` +
          `Upgrade limit (+25.000 ${CURRENCY_SYMBOL}): \`${c.prefix}upgradebank\` (biaya ${fmtCoin(upgradeCost)})`,
      )
    },
  },
  {
    ...E,
    cmd: ['deposit', 'nabung', 'dep'],
    desc: 'Simpan uang ke bank agar aman dari rob',
    usage: '<jumlah|all>',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const amt = parseBet(c.args[0], u.wallet, 1)
      if (amt === -1) return c.reply('Saldo dompet Anda kosong.')
      if (!amt) return c.reply(`Contoh: ${c.prefix}deposit 500 atau ${c.prefix}deposit all`)
      if (amt > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)
      const space = Math.max(0, u.bankLimit - u.bank)
      if (!space) return c.reply(`Kapasitas bank penuh (${fmtCoin(u.bankLimit)}). Gunakan \`${c.prefix}upgradebank\`.`)
      const stored = Math.min(amt, space)
      u.wallet -= stored
      u.bank += stored
      saveEconomy()
      return c.reply(`🏦 Berhasil setor *${fmtCoin(stored)}* ke bank.\nDompet: *${fmtCoin(u.wallet)}* | Bank: *${fmtCoin(u.bank)}*`)
    },
  },
  {
    ...E,
    cmd: ['withdraw', 'tarik', 'wd'],
    desc: 'Tarik uang dari bank ke dompet',
    usage: '<jumlah|all>',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const amt = parseBet(c.args[0], u.bank, 1)
      if (amt === -1) return c.reply('Saldo bank Anda kosong.')
      if (!amt) return c.reply(`Contoh: ${c.prefix}withdraw 500 atau ${c.prefix}withdraw all`)
      if (amt > u.bank) return c.reply(`Saldo bank tidak cukup (Bank: ${fmtCoin(u.bank)}).`)
      u.bank -= amt
      u.wallet += amt
      saveEconomy()
      return c.reply(`💸 Berhasil tarik *${fmtCoin(amt)}* ke dompet.\nDompet: *${fmtCoin(u.wallet)}* | Bank: *${fmtCoin(u.bank)}*`)
    },
  },
  {
    ...E,
    cmd: ['upgradebank'],
    desc: 'Tambah kapasitas penyimpanan bank sebesar 25.000 FC',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const cost = Math.round(u.bankLimit * 0.4)
      if (u.wallet < cost) return c.reply(`Saldo dompet kurang. Biaya upgrade: *${fmtCoin(cost)}* (Dompet: ${fmtCoin(u.wallet)}).`)
      u.wallet -= cost
      u.bankLimit += 25000
      saveEconomy()
      return c.reply(`🏦 Kapasitas bank naik menjadi *${fmtCoin(u.bankLimit)}* (biaya ${fmtCoin(cost)}).`)
    },
  },
  {
    ...E,
    cmd: ['transfer', 'tf', 'kirimkoin'],
    desc: `Transfer ${CURRENCY_NAME} ke pengguna lain`,
    usage: '<@user> <jumlah>',
    async run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const tJid = await resolveTargetJid(c)
      if (!tJid) return c.reply(`Balas pesan atau tag target.\nContoh: ${c.prefix}transfer @user 500`)
      const targetDigits = keyOf(tJid)
      if (targetDigits === keyOf(c.sender.pn || c.sender.id)) return c.reply('Tidak bisa transfer ke akun sendiri.')
      const numArg = [...c.args].reverse().find((a) => !a.startsWith('@') && normalizePhone(a) !== targetDigits && a.replace(/\D/g, '') !== targetDigits)
      const amt = parseBet(numArg, u.wallet, 10)
      if (!amt || amt < 10) return c.reply(`Masukkan jumlah transfer minimal 10 ${CURRENCY_SYMBOL}.`)
      if (amt > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)
      const target = getAccount(tJid)
      u.wallet -= amt
      target.wallet += amt
      saveEconomy()
      return c.reply(`✅ Transfer *${fmtCoin(amt)}* ke *@${num(tJid)}* berhasil.\nSisa dompet: *${fmtCoin(u.wallet)}*`, [tJid])
    },
  },
  {
    ...E,
    cmd: ['topkaya', 'rich', 'topkoin'],
    desc: `Papan peringkat pengguna dengan ${CURRENCY_NAME} terbanyak`,
    run(c) {
      const list = topRich(10)
      if (!list.length) return c.reply('Belum ada akun ekonomi terdaftar.')
      const rows = list.map((x, i) => `${i + 1}. *${x.name}* : ${fmtCoin(x.total)}`)
      return c.reply(`🏆 *${boldFont('PERINGKAT KEKAYAAN')}*\n\n${rows.join('\n')}`)
    },
  },
  {
    ...E,
    cmd: ['daily', 'klaim', 'harian'],
    desc: `Klaim bonus harian ${CURRENCY_NAME}`,
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const wait = cooldownLeft(u, 'lastDaily', HOUR_24)
      if (wait) return c.reply(`Bonus harian sudah diklaim. Kembali lagi dalam *${wait}*.`)
      const withinTwoDays = Date.now() - Number(u.lastDaily || 0) <= HOUR_24 * 2
      u.streakDaily = withinTwoDays ? u.streakDaily + 1 : 1
      const reward = 1000 + Math.min(u.streakDaily - 1, 14) * 200
      u.lastDaily = Date.now()
      u.wallet += reward
      const up = addXp(u, 20)
      saveEconomy()
      return c.reply(
        `🎁 *${boldFont('KLAIM HARIAN')}*\n\nHadiah: *+${fmtCoin(reward)}* & *+20 XP*\nStreak harian: *${u.streakDaily} hari*\nDompet: *${fmtCoin(u.wallet)}*${levelUpText(u, up)}`,
      )
    },
  },
  {
    ...E,
    cmd: ['kerja', 'work'],
    desc: `Bekerja untuk mendapat ${CURRENCY_NAME}`,
    run: (c) => runEarnJob(c, { field: 'lastWork', cdMs: MIN_10, label: 'bekerja', min: 350, max: 750, xp: 12 }),
  },
  {
    ...E,
    cmd: ['nambang', 'mining'],
    desc: 'Menambang mineral untuk dijual',
    run: (c) => runEarnJob(c, { field: 'lastMine', cdMs: MIN_5, label: 'menambang', min: 220, max: 550, itemBonus: 'beliung', xp: 10 }),
  },
  {
    ...E,
    cmd: ['mancing', 'fish'],
    desc: 'Memancing ikan untuk mendapat koin',
    run: (c) => runEarnJob(c, { field: 'lastFish', cdMs: MIN_5, label: 'memancing', min: 200, max: 520, itemBonus: 'pancing', xp: 10 }),
  },
  {
    ...E,
    cmd: ['berburu', 'hunt'],
    desc: 'Berburu buruan untuk hadiah koin',
    run: (c) => runEarnJob(c, { field: 'lastHunt', cdMs: MIN_5, label: 'berburu', min: 250, max: 600, itemBonus: 'pedang', xp: 12 }),
  },
  {
    ...E,
    cmd: ['mulung', 'ngamen'],
    desc: 'Cari koin cepat tanpa modal',
    run: (c) => runEarnJob(c, { field: 'lastMulung', cdMs: 3 * 60 * 1000, label: 'mencari koin', min: 100, max: 300, xp: 5 }),
  },
  {
    ...E,
    cmd: ['tokokoin', 'kios', 'marketkoin'],
    desc: 'Lihat peralatan & item pelindung yang bisa dibeli',
    run(c) {
      const rows = Object.entries(SHOP_ITEMS).map(([k, v]) => `• *${k}* (${fmtCoin(v.price)}) : ${v.desc}`)
      return c.reply(`🛒 *${boldFont('TOKO PERALATAN')}*\n\n${rows.join('\n')}\n\nBeli: \`${c.prefix}belikoin <nama_item>\``)
    },
  },
  {
    ...E,
    cmd: ['belikoin', 'beliequip'],
    desc: 'Beli item dari toko peralatan',
    usage: '<nama_item>',
    run(c) {
      const name = String(c.args[0] || '').toLowerCase()
      const item = SHOP_ITEMS[name]
      if (!item) return c.reply(`Item tidak ada. Lihat daftar dengan \`${c.prefix}tokokoin\`.`)
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      if (u.wallet < item.price) return c.reply(`Saldo dompet kurang (Butuh ${fmtCoin(item.price)}, Dompet: ${fmtCoin(u.wallet)}).`)
      u.wallet -= item.price
      if (name === 'tameng') {
        u.shieldUntil = Date.now() + HOUR_24
      } else {
        u.items[name] = (u.items[name] || 0) + 1
      }
      saveEconomy()
      return c.reply(`✅ Berhasil membeli *${name}* seharga *${fmtCoin(item.price)}*. Sisa dompet: *${fmtCoin(u.wallet)}*.`)
    },
  },
  {
    ...E,
    cmd: ['tas', 'inv', 'inventori'],
    desc: 'Lihat daftar peralatan di tas Anda',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const list = Object.entries(u.items || {}).filter(([, count]) => count > 0)
      const lines = list.map(([k, count]) => `• ${k}: *${count}x*`)
      if (u.shieldUntil > Date.now()) lines.push('• tameng rob: *Aktif*')
      return c.reply(lines.length ? `🎒 *${boldFont('ISI TAS')}*\n\n${lines.join('\n')}` : `🎒 Tas masih kosong. Kunjungi \`${c.prefix}tokokoin\`.`)
    },
  },
  {
    ...E,
    cmd: ['rob', 'rampok', 'maling'],
    desc: 'Rampok uang di dompet pemain lain (uang di bank aman)',
    usage: '<@user>',
    async run(c) {
      const tJid = await resolveTargetJid(c)
      if (!tJid) return c.reply(`Balas pesan atau tag target.\nContoh: ${c.prefix}rob @user`)
      const myKey = keyOf(c.sender.pn || c.sender.id)
      const targetKey = keyOf(tJid)
      if (myKey === targetKey) return c.reply('Tidak bisa merampok diri sendiri.')

      const thief = getAccount(myKey, c.pushName)
      const wait = cooldownLeft(thief, 'lastRob', MIN_10)
      if (wait) return c.reply(`Tunggu *${wait}* lagi sebelum merampok.`)

      const victim = getAccount(targetKey)
      if (victim.shieldUntil > Date.now()) {
        const fine = Math.min(thief.wallet, rand(150, 350))
        thief.wallet -= fine
        victim.wallet += fine
        thief.lastRob = Date.now()
        saveEconomy()
        return c.reply(`🛡️ Target memakai tameng! Anda tertangkap dan membayar denda *${fmtCoin(fine)}* ke *@${num(tJid)}*.`, [tJid])
      }
      if (victim.wallet < 100) return c.reply(`Dompet *@${num(tJid)}* hampir kosong (< 100 ${CURRENCY_SYMBOL}).`, [tJid])

      thief.lastRob = Date.now()
      const success = Math.random() < 0.55
      if (success) {
        const loot = Math.max(50, Math.min(victim.wallet, Math.round(victim.wallet * (rand(20, 45) / 100))))
        victim.wallet -= loot
        thief.wallet += loot
        const up = addXp(thief, 15)
        saveEconomy()
        return c.reply(`🥷 Berhasil merampok *${fmtCoin(loot)}* (+15 XP) dari dompet *@${num(tJid)}*!${levelUpText(thief, up)}`, [tJid])
      }
      const fine = Math.min(thief.wallet, rand(200, 450))
      thief.wallet -= fine
      victim.wallet += fine
      saveEconomy()
      return c.reply(`🚨 Aksi gagal! Anda kena denda *${fmtCoin(fine)}* dan diberikan ke *@${num(tJid)}*.`, [tJid])
    },
  },
  {
    ...E,
    cmd: ['duel', 'pvpkoin'],
    desc: 'Tantang pengguna lain berduel taruhan koin',
    usage: '<@user> <taruhan>',
    async run(c) {
      const tJid = await resolveTargetJid(c)
      const challengerJid = c.sender.pn || c.sender.id
      if (!tJid) return c.reply(`Tag atau balas pesan lawan.\nContoh: ${c.prefix}duel @user 500`)
      const p1 = keyOf(challengerJid)
      const p2 = keyOf(tJid)
      if (p1 === p2) return c.reply('Tidak bisa menantang diri sendiri.')

      const u1 = getAccount(p1, c.pushName)
      const betArg = [...c.args].reverse().find((a) => !a.startsWith('@') && normalizePhone(a) !== p2 && a.replace(/\D/g, '') !== p2)
      const bet = parseBet(betArg, u1.wallet, 50)
      if (!bet || bet < 50) return c.reply(`Masukkan taruhan minimal 50 ${CURRENCY_SYMBOL}.`)
      if (u1.wallet < bet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u1.wallet)}).`)

      const u2 = getAccount(p2)
      if (u2.wallet < bet) return c.reply(`Saldo dompet lawan tidak cukup untuk taruhan ${fmtCoin(bet)}.`)

      pendingDuels.set(`${c.jid}:${p2}`, {
        from: p1,
        fromJid: challengerJid,
        to: p2,
        toJid: tJid,
        bet,
        expiresAt: Date.now() + 2 * 60 * 1000,
      })
      return c.reply(
        `⚔️ *${boldFont('TANTANGAN DUEL')}*\n\n` +
          `Penantang: *@${num(challengerJid)}*\n` +
          `Lawan: *@${num(tJid)}*\n` +
          `Taruhan: *${fmtCoin(bet)}*\n\n` +
          `*@${num(tJid)}* ketik \`${c.prefix}terima\` untuk bertarung atau \`${c.prefix}tolak\` (berlaku 2 menit).`,
        [challengerJid, tJid],
      )
    },
  },
  {
    ...E,
    cmd: ['terima', 'acceptduel'],
    desc: 'Terima tantangan duel yang ditujukan kepada Anda',
    run(c) {
      const myKey = keyOf(c.sender.pn || c.sender.id)
      const key = `${c.jid}:${myKey}`
      const d = pendingDuels.get(key)
      if (!d || d.expiresAt < Date.now()) {
        pendingDuels.delete(key)
        return c.reply('Tidak ada tantangan duel aktif untuk Anda di chat ini.')
      }
      pendingDuels.delete(key)

      const u1 = getAccount(d.from)
      const u2 = getAccount(d.to, c.pushName)
      if (u1.wallet < d.bet || u2.wallet < d.bet) return c.reply('Saldo salah satu pemain sudah tidak mencukupi.')

      const s1 = rand(1, 100) + (Number(u1.items?.pedang || 0) > 0 ? 10 : 0)
      const s2 = rand(1, 100) + (Number(u2.items?.pedang || 0) > 0 ? 10 : 0)
      if (s1 === s2) {
        return c.reply(`⚔️ Duel seri (*${s1}* vs *${s2}*). Taruhan dikembalikan.`)
      }
      const u1Wins = s1 > s2
      const winner = u1Wins ? u1 : u2
      const loser = u1Wins ? u2 : u1
      const winJid = u1Wins ? d.fromJid : d.toJid
      loser.wallet -= d.bet
      winner.wallet += d.bet
      winner.wins += 1
      addXp(winner, 15)
      loser.losses += 1
      saveEconomy()
      return c.reply(
        `⚔️ *${boldFont('HASIL DUEL')}*\n\n` +
          `${u1.name}: *${s1}* vs ${u2.name}: *${s2}*\n` +
          `Pemenang: *@${num(winJid)}* (+*${fmtCoin(d.bet)}*)`,
        [winJid],
      )
    },
  },
  {
    ...E,
    cmd: ['tolak', 'declineduel'],
    desc: 'Tolak tantangan duel',
    run(c) {
      const key = `${c.jid}:${keyOf(c.sender.pn || c.sender.id)}`
      if (!pendingDuels.delete(key)) return c.reply('Tidak ada tantangan duel aktif untuk ditolak.')
      return c.reply('Tantangan duel ditolak.')
    },
  },
  {
    ...E,
    cmd: ['casino', 'judi'],
    desc: 'Main dadu casino lawan bandar (menang bayar 2x)',
    usage: '<taruhan|all>',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const bet = parseBet(c.args[0], u.wallet, 10)
      if (!bet || bet < 10) return c.reply(`Contoh: ${c.prefix}casino 200 (min 10 ${CURRENCY_SYMBOL})`)
      if (bet > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)

      const me = rand(1, 12)
      const house = rand(1, 12)
      if (me === house) {
        return c.reply(`🎰 *CASINO SERI*\nSkor Anda: *${me}* | Bandar: *${house}*\nTaruhan *${fmtCoin(bet)}* dikembalikan.`)
      }
      if (me > house) {
        u.wallet += bet
        u.wins += 1
        addXp(u, 5)
        saveEconomy()
        return c.reply(`🎰 *CASINO MENANG!*\nSkor Anda: *${me}* | Bandar: *${house}*\nHadiah: *+${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)})`)
      }
      u.wallet -= bet
      u.losses += 1
      saveEconomy()
      return c.reply(`🎰 *CASINO KALAH*\nSkor Anda: *${me}* | Bandar: *${house}*\nKehilangan: *-${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)})`)
    },
  },
  {
    ...E,
    cmd: ['slot', 'mesinslot'],
    desc: 'Putar mesin slot 3 gulungan (3 sama = 5x, 2 sama = 1.5x)',
    usage: '<taruhan|all>',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const bet = parseBet(c.args[0], u.wallet, 10)
      if (!bet || bet < 10) return c.reply(`Contoh: ${c.prefix}slot 100`)
      if (bet > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)

      const icons = ['🍒', '🍋', '🍇', '💎', '7️⃣']
      const a = pick(icons), b = pick(icons), d = pick(icons)
      const board = `| ${a} | ${b} | ${d} |`
      if (a === b && b === d) {
        const profit = bet * 4
        u.wallet += profit
        u.wins += 1
        addXp(u, 5)
        saveEconomy()
        return c.reply(`🎰 *JACKPOT!*\n${board}\nMenang 5x: *+${fmtCoin(profit)}* (Dompet: ${fmtCoin(u.wallet)})`)
      }
      if (a === b || b === d || a === d) {
        const profit = Math.floor(bet * 0.5)
        u.wallet += profit
        u.wins += 1
        addXp(u, 5)
        saveEconomy()
        return c.reply(`🎰 *MENANG TIPIS!*\n${board}\nHadiah: *+${fmtCoin(profit)}* (Dompet: ${fmtCoin(u.wallet)})`)
      }
      u.wallet -= bet
      u.losses += 1
      saveEconomy()
      return c.reply(`🎰 *KALAH*\n${board}\nKehilangan: *-${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)})`)
    },
  },
  {
    ...E,
    cmd: ['roulette', 'rolet'],
    desc: 'Taruhan roulette merah, hitam, atau hijau',
    usage: '<merah|hitam|hijau> <taruhan>',
    run(c) {
      const color = String(c.args[0] || '').toLowerCase()
      if (!['merah', 'hitam', 'hijau'].includes(color)) return c.reply(`Contoh: ${c.prefix}roulette merah 200`)
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const bet = parseBet(c.args[1], u.wallet, 10)
      if (!bet || bet < 10) return c.reply(`Contoh: ${c.prefix}roulette merah 200`)
      if (bet > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)

      const n = rand(0, 36)
      const land = n === 0 ? 'hijau' : n % 2 === 0 ? 'hitam' : 'merah'
      if (land === color) {
        const mult = color === 'hijau' ? 10 : 1
        const profit = bet * mult
        u.wallet += profit
        u.wins += 1
        addXp(u, 5)
        saveEconomy()
        return c.reply(`🎡 Bola berhenti di *${n} (${land})*! Anda menang *+${fmtCoin(profit)}* (Dompet: ${fmtCoin(u.wallet)}).`)
      }
      u.wallet -= bet
      u.losses += 1
      saveEconomy()
      return c.reply(`🎡 Bola berhenti di *${n} (${land})*. Anda kalah *-${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)}).`)
    },
  },
  {
    ...E,
    cmd: ['coinbet', 'betkoin'],
    desc: 'Tebak kepala atau ekor dengan taruhan koin (bayar 2x)',
    usage: '<kepala|ekor> <taruhan>',
    run(c) {
      const pickSide = String(c.args[0] || '').toLowerCase()
      if (!['kepala', 'ekor'].includes(pickSide)) return c.reply(`Contoh: ${c.prefix}coinbet kepala 100`)
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const bet = parseBet(c.args[1], u.wallet, 10)
      if (!bet || bet < 10) return c.reply(`Contoh: ${c.prefix}coinbet kepala 100`)
      if (bet > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)

      const res = pick(['kepala', 'ekor'])
      if (res === pickSide) {
        u.wallet += bet
        u.wins += 1
        addXp(u, 5)
        saveEconomy()
        return c.reply(`🪙 Koin jatuh ke *${res}*! Anda menang *+${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)}).`)
      }
      u.wallet -= bet
      u.losses += 1
      saveEconomy()
      return c.reply(`🪙 Koin jatuh ke *${res}*. Anda kalah *-${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)}).`)
    },
  },
  {
    ...E,
    cmd: ['dicebet', 'dadubet'],
    desc: 'Tebak angka dadu 1-6 dengan taruhan (bayar 5x)',
    usage: '<1-6> <taruhan>',
    run(c) {
      const guess = parseInt(c.args[0], 10)
      if (!(guess >= 1 && guess <= 6)) return c.reply(`Contoh: ${c.prefix}dicebet 4 100`)
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const bet = parseBet(c.args[1], u.wallet, 10)
      if (!bet || bet < 10) return c.reply(`Contoh: ${c.prefix}dicebet 4 100`)
      if (bet > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)

      const roll = rand(1, 6)
      if (roll === guess) {
        const profit = bet * 4
        u.wallet += profit
        u.wins += 1
        addXp(u, 5)
        saveEconomy()
        return c.reply(`🎲 Dadu keluar angka *${roll}*! Menang 5x: *+${fmtCoin(profit)}* (Dompet: ${fmtCoin(u.wallet)}).`)
      }
      u.wallet -= bet
      u.losses += 1
      saveEconomy()
      return c.reply(`🎲 Dadu keluar angka *${roll}*. Kalah *-${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)}).`)
    },
  },
  {
    ...E,
    cmd: ['blackjack', 'bj'],
    desc: 'Main kartu Blackjack cepat melawan bandar',
    usage: '<taruhan|all>',
    run(c) {
      const u = getAccount(c.sender.pn || c.sender.id, c.pushName)
      const bet = parseBet(c.args[0], u.wallet, 10)
      if (!bet || bet < 10) return c.reply(`Contoh: ${c.prefix}blackjack 200`)
      if (bet > u.wallet) return c.reply(`Saldo dompet tidak cukup (Dompet: ${fmtCoin(u.wallet)}).`)

      const draw = () => rand(12, 21)
      const me = Math.max(draw(), rand(14, 21))
      const dealer = draw()
      if (me === dealer) return c.reply(`🃏 Seri (*${me}* vs *${dealer}*). Taruhan dikembalikan.`)
      if (me > dealer) {
        const profit = me === 21 ? Math.round(bet * 1.5) : bet
        u.wallet += profit
        u.wins += 1
        addXp(u, 5)
        saveEconomy()
        return c.reply(`🃏 Anda menang (*${me}* vs *${dealer}*)! Hadiah *+${fmtCoin(profit)}* (Dompet: ${fmtCoin(u.wallet)}).`)
      }
      u.wallet -= bet
      u.losses += 1
      saveEconomy()
      return c.reply(`🃏 Anda kalah (*${me}* vs *${dealer}*). Kehilangan *-${fmtCoin(bet)}* (Dompet: ${fmtCoin(u.wallet)}).`)
    },
  },
]
