import { clearAfk, getAfk, setAfk } from '../lib/afk.js'
import { replyBanner } from '../lib/banners.js'
import { runtime } from '../lib/utils.js'

export default [
  {
    cmd: ['afk'],
    public: true, // AFK berlaku untuk semua orang, tanpa perlu akses premium
    category: 'Tools',
    desc: 'Aktifkan atau matikan status AFK beserta alasan',
    usage: '[off|on] [alasan]',
    run(c) {
      const target = c.sender.pn || c.sender.id
      const first = String(c.args[0] || '').toLowerCase()

      if (first === 'off' || first === 'mati' || first === '0') {
        const cleared = clearAfk(target)
        if (!cleared) return replyBanner(c, 'afk', 'Status AFK Anda memang sedang tidak aktif.')
        return replyBanner(c, 'afk', `Status AFK dimatikan (durasi: *${runtime(cleared.durationMs / 1000)}*).`)
      }

      const reason = first === 'on' || first === 'aktif' ? c.args.slice(1).join(' ') : c.text
      const cur = getAfk(target)
      if (!reason && cur && !first) {
        const cleared = clearAfk(target)
        return replyBanner(c, 'afk', `Status AFK dimatikan (durasi: *${runtime(cleared.durationMs / 1000)}*).`)
      }

      setAfk(target, { reason, name: c.pushName })
      return replyBanner(c, 'afk', `💤 *AFK diaktifkan* oleh *${c.pushName}*${reason ? `\nAlasan: ${reason}` : ''}`)
    },
  },
]
