import { getUserStreak, topStreaks } from '../lib/streak.js'
import { resolveToPn } from '../lib/phone.js'
import { boldFont, num } from '../lib/utils.js'

export default [
  {
    cmd: ['streak', 'chatstreak', 'mystreak', 'totalpesan'],
    category: 'Fun',
    desc: 'Lihat streak chat harian & jumlah pesan WhatsApp yang terkirim',
    usage: '[@user]',
    async run(c) {
      const rawTarget = c.quoted?.sender || c.users?.()?.[0] || c.sender.pn || c.sender.id
      const r = await resolveToPn(c.rawSock || c.sock, rawTarget, { meta: c.meta })
      const target = r.pn || r.lid || rawTarget
      const s = getUserStreak(target)
      const chatCount = s.chats?.[c.jid] || 0
      const fire = s.streakDays >= 7 ? '🔥🔥🔥' : s.streakDays >= 3 ? '🔥🔥' : s.streakDays >= 1 ? '🔥' : '❄️'
      return c.reply(
        `${fire} *${boldFont('STREAK CHAT WHATSAPP')}*\n\n` +
          `👤 Pengguna: *${s.name || num(target)}*\n` +
          `🔥 Streak aktif: *${s.streakDays} hari* berturut-turut\n` +
          `🏆 Rekor terpanjang: *${s.longestStreak} hari*\n` +
          `💬 Pesan hari ini: *${s.todayMessages.toLocaleString('id-ID')} pesan*\n` +
          `📨 Total semua pesan: *${s.totalMessages.toLocaleString('id-ID')} pesan*\n` +
          `💭 Pesan di chat ini: *${chatCount.toLocaleString('id-ID')} pesan*`,
      )
    },
  },
  {
    cmd: ['topstreak', 'topchat', 'leaderboard'],
    category: 'Fun',
    desc: 'Papan peringkat streak chat & pesan terkirim terbanyak',
    run(c) {
      const top = topStreaks(10)
      if (!top.length) return c.reply('Belum ada data streak chat tercatat.')
      const rows = top.map(
        (u, i) => `${i + 1}. *${u.name}* — 🔥 ${u.streakDays}h • 💬 ${u.totalMessages.toLocaleString('id-ID')} pesan`,
      )
      return c.reply(`🏆 *${boldFont('TOP STREAK & CHAT')}*\n\n${rows.join('\n')}`)
    },
  },
  {
    cmd: ['streakchat', 'cekpesan'],
    category: 'Fun',
    desc: 'Hitung jumlah pesan Anda yang terkirim di chat saat ini',
    run(c) {
      const s = getUserStreak(c.sender.pn || c.sender.id)
      const count = s.chats?.[c.jid] || 0
      return c.reply(`💬 Anda telah mengirim *${count.toLocaleString('id-ID')} pesan* di chat ini (Total global: *${s.totalMessages.toLocaleString('id-ID')}*).`)
    },
  },
]
