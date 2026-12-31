import { getUserRole, isRegistered, normalize62 } from '../lib/access.js'
import { replyBanner } from '../lib/banners.js'
import { deleteJadibot, listJadibots, startJadibot, stopJadibot } from '../lib/jadibot.js'
import { boldFont, num } from '../lib/utils.js'

const targetNum = (c) => normalize62(c.args[0] || c.sender.pn || c.sender.id)

export default [
  {
    cmd: ['jadibot', 'numpangbot'],
    category: 'Jadibot',
    mainOnly: true,
    desc: 'Hubungkan nomor Anda sebagai sub-bot (wajib terdaftar & awalan 62)',
    usage: '[62xxx]',
    async run(c) {
      const target = targetNum(c)
      if (!target) return replyBanner(c, 'jadibot', `Nomor wajib diawali 62.\nContoh: ${c.prefix}jadibot 6281234567890`)
      const senderNum = normalize62(c.sender.pn || c.sender.id)
      const role = getUserRole(senderNum)
      if (target !== senderNum && role !== 'developer') {
        return c.reply('Anda hanya bisa menjalankan jadibot untuk nomor Anda sendiri.')
      }
      if (!isRegistered(target)) {
        return replyBanner(c, 'jadibot', `Nomor +${target} belum terdaftar di database berbayar. Daftar dulu melalui bot Telegram atau Developer.`)
      }

      await replyBanner(c, 'jadibot', `Memulai sesi jadibot untuk +${target}...`)
      const res = await startJadibot(target, {
        onPairingCode: async (code) => {
          await replyBanner(
            c,
            'jadibot',
            `📱 *${boldFont('KODE PAIRING JADIBOT')}*\n\n` +
              `Nomor: *+${target}*\n` +
              `Kode: *${code}*\n\n` +
              `Buka WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon, lalu masukkan kode di atas.`,
          )
        },
        onConnected: async () => {
          await replyBanner(c, 'jadibot', `✅ Jadibot *+${target}* berhasil terhubung.`)
        },
      })
      if (!res?.ok) return c.reply(`❌ ${res?.reason || 'Gagal menjalankan jadibot.'}`)
      if (!res.pairingCode) return replyBanner(c, 'jadibot', `✅ Sesi jadibot *+${res.number}* dijalankan ulang.`)
    },
  },
  {
    cmd: ['stopjadibot', 'matikanjadibot'],
    category: 'Jadibot',
    mainOnly: true,
    desc: 'Hentikan sesi jadibot yang sedang berjalan',
    usage: '[62xxx]',
    async run(c) {
      const target = targetNum(c)
      if (!target) return c.reply(`Contoh: ${c.prefix}stopjadibot 6281234567890`)
      const senderNum = normalize62(c.sender.pn || c.sender.id)
      if (target !== senderNum && getUserRole(senderNum) !== 'developer') {
        return c.reply('Hanya pemilik nomor atau Developer yang dapat menghentikan sesi ini.')
      }
      const res = await stopJadibot(target)
      return c.reply(res.ok ? `⏹️ Jadibot +${res.number} dihentikan.` : `❌ ${res.reason}`)
    },
  },
  {
    cmd: ['deljadibot', 'hapusjadibot'],
    category: 'Jadibot',
    mainOnly: true,
    desc: 'Hentikan dan hapus folder session jadibot',
    usage: '[62xxx]',
    async run(c) {
      const target = targetNum(c)
      if (!target) return c.reply(`Contoh: ${c.prefix}deljadibot 6281234567890`)
      const senderNum = normalize62(c.sender.pn || c.sender.id)
      if (target !== senderNum && getUserRole(senderNum) !== 'developer') {
        return c.reply('Hanya pemilik nomor atau Developer yang dapat menghapus sesi ini.')
      }
      const res = await deleteJadibot(target)
      return c.reply(res.ok ? `🗑️ Sesi jadibot +${res.number} dihapus.` : `❌ ${res.reason}`)
    },
  },
  {
    cmd: ['listjadibot', 'cekjadibot'],
    category: 'Jadibot',
    owner: true,
    mainOnly: true,
    desc: 'Lihat daftar sesi jadibot yang aktif',
    run(c) {
      const list = listJadibots()
      if (!list.length) return replyBanner(c, 'jadibot', 'Belum ada sesi jadibot yang sedang berjalan.')
      const rows = list.map((j, i) => `${i + 1}. +${num(j.number)} (${j.status})`)
      return replyBanner(c, 'jadibot', `🤖 *${boldFont('JADIBOT AKTIF')}*\n\n${rows.join('\n')}`)
    },
  },
]
