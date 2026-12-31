import { buildDailyReportText } from '../lib/dailyReport.js'
import { parseOnOff } from '../lib/utils.js'

const O = { category: 'Owner', owner: true, mainOnly: true }
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export default [
  {
    ...O,
    cmd: ['lapor', 'laporanharian', 'dailyreport'],
    desc: 'Lihat ringkasan laporan harian RAM, aktivitas, GitHub & jadibot sekarang',
    run: (c) => c.reply(buildDailyReportText()),
  },
  {
    ...O,
    cmd: ['autolapor'],
    desc: 'Aktifkan/matikan pengiriman laporan harian otomatis ke chat pribadi owner',
    usage: '<on|off|HH:MM>',
    run(c) {
      const a0 = String(c.args[0] || '').trim()
      const a1 = String(c.args[1] || '').trim()

      if (!a0) {
        const on = Boolean(c.settings.get('autoReport'))
        const tm = c.settings.get('autoReportTime') || '21:00'
        return c.reply(
          `📊 Auto-lapor harian: *${on ? 'ON' : 'OFF'}* (jam *${tm}*)\n\n` +
            `Contoh:\n` +
            `• ${c.prefix}autolapor on 21:00\n` +
            `• ${c.prefix}autolapor 22:30\n` +
            `• ${c.prefix}autolapor off`,
        )
      }

      if (TIME_RE.test(a0)) {
        c.settings.set('autoReport', true)
        c.settings.set('autoReportTime', a0)
        return c.reply(`✅ Auto-lapor harian aktif setiap jam *${a0}* ke chat pribadi owner.`)
      }

      const v = parseOnOff(a0)
      if (v === undefined) {
        return c.reply(`Format salah. Gunakan: ${c.prefix}autolapor on [HH:MM] atau ${c.prefix}autolapor off`)
      }
      c.settings.set('autoReport', v)
      if (TIME_RE.test(a1)) c.settings.set('autoReportTime', a1)
      const tm = c.settings.get('autoReportTime') || '21:00'
      return c.reply(
        v
          ? `✅ Auto-lapor harian: *ON* (dikirim tiap jam *${tm}* ke chat pribadi owner).`
          : '✅ Auto-lapor harian: *OFF*.',
      )
    },
  },
]
