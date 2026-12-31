import { listHistorySummary, localTimeStr, parseDateInput, queryHistory } from '../lib/history.js'
import { boldFont, num } from '../lib/utils.js'

const H = { category: 'Tools', owner: true }
const DENIED = '⛔ Riwayat pesan di jadibot hanya dapat diakses oleh pemilik nomor jadibot ini.'
const notJadibotOwner = (c) =>
  Boolean(c.subbotNumber) && !c.sender?.me && num(c.sender?.pn || c.sender?.id) !== String(c.subbotNumber)

function formatLine(e) {
  const time = localTimeStr(e.t)
  const whoNum = /^\d+$/.test(String(e.sender || ''))
    ? (e.isLid ? `LID:${e.sender}` : `+${e.sender}`)
    : e.sender || 'unknown'
  const whoName = e.senderName ? ` (${e.senderName})` : ''
  const chatTag = !e.chatName ? '' : ` [${e.chatName}]`
  return `[${time}] ${whoNum}${whoName}${chatTag}: ${e.text}`
}

export default [
  {
    ...H,
    cmd: ['history', 'riwayat', 'riwayatpesan', 'chathistory'],
    desc: 'Baca riwayat pesan yang dikirim beserta nomor berdasarkan nama grup/kontak & tanggal',
    usage: '<namagrup/kontak> <dd-mm-yyyy>  |  list',
    async run(c) {
      if (notJadibotOwner(c)) return c.reply(DENIED)
      const bot = c.subbotNumber || ''
      const raw = c.text.trim()

      if (!raw) {
        return c.reply(
          `📜 *${boldFont('RIWAYAT PESAN')}*\n\n` +
            `Format:\n` +
            `• \`${c.prefix}history <namagrup/kontak> <dd-mm-yyyy>\`\n` +
            `• \`${c.prefix}history <dd-mm-yyyy>\` _(chat ini)_\n` +
            `• \`${c.prefix}history list\` _(lihat daftar tanggal & chat)_\n\n` +
            `Contoh:\n` +
            `\`${c.prefix}history Grup Kelas 30-12-2026\`\n` +
            `\`${c.prefix}history 6281234567890 30-12-2026\``,
        )
      }

      if (['list', 'daftar'].includes(raw.toLowerCase())) {
        const { dates, chats } = listHistorySummary(bot)
        if (!dates.length) return c.reply('Belum ada riwayat pesan yang terekam di penyimpanan bot ini.')
        const dateList = dates.slice(0, 15).map((d) => `• ${d}`).join('\n')
        const chatList = chats.length
          ? chats.map((x) => `• ${x.isGroup ? '👥' : '👤'} ${x.label}${x.phone && x.label !== `+${x.phone}` ? ` (+${x.phone})` : ''}`).join('\n')
          : '-'
        return c.reply(
          `📜 *${boldFont('DAFTAR RIWAYAT TERSIMPAN')}*\n\n` +
            `📅 *Tanggal (${dates.length}):*\n${dateList}\n\n` +
            `💬 *Grup / Kontak Terbaru:*\n${chatList}\n\n` +
            `Baca: \`${c.prefix}history <nama/nomor> <dd-mm-yyyy>\``,
        )
      }

      const tokens = raw.split(/\s+/)
      const parsedDate = parseDateInput(tokens[tokens.length - 1])
      if (!parsedDate) {
        return c.reply(
          `❌ Format tanggal harus angka *DD-MM-YYYY* (contoh: *12-12-2002* atau *30-12-2026*).\n` +
            `Contoh: \`${c.prefix}history Grup Kelas 30-12-2026\``,
        )
      }

      const target = tokens.slice(0, -1).join(' ').trim()
      const res = queryHistory({
        bot,
        target,
        targetJid: target ? '' : c.jid,
        dateIso: parsedDate.iso,
      })

      if (!res.ok) {
        const hint = res.available?.length
          ? `\n\nChat yang tercatat di tanggal *${parsedDate.display}*:\n${res.available.map((x) => `• ${x}`).join('\n')}`
          : ''
        return c.reply(`❌ ${res.reason}${hint}`)
      }

      if (res.ambiguous) {
        const opts = res.matches
          .map((m, i) => `${i + 1}. ${m.isGroup ? '👥' : '👤'} *${m.label}*${m.phone ? ` (+${m.phone})` : ''} — ${m.count} pesan`)
          .join('\n')
        return c.reply(
          `🔎 Ditemukan lebih dari satu chat cocok pada *${parsedDate.display}*:\n\n${opts}\n\n` +
            `Tulis nama lebih spesifik atau pakai nomor kontaknya.`,
        )
      }

      const includeChatTag = !res.chatJid
      const lines = res.entries.map((e) => formatLine(includeChatTag ? e : { ...e, chatName: '' }))
      const header =
        `📜 *${boldFont('RIWAYAT PESAN')}*\n` +
        `💬 Target: *${res.label}*\n` +
        `📅 Tanggal: *${parsedDate.display}*\n` +
        `📨 Total: *${lines.length} pesan*\n\n`

      const fullText = header + lines.join('\n')
      if (fullText.length <= 3500) {
        return c.reply(fullText)
      }

      const safeName = String(res.label || 'chat').replace(/[^\w.-]+/g, '_').slice(0, 32)
      const fileName = `history_${safeName}_${parsedDate.display}.txt`
      const preview = lines.slice(-15).join('\n')
      const txtBody =
        `RIWAYAT PESAN FATX\n` +
        `Target  : ${res.label}\n` +
        `Tanggal : ${parsedDate.display}\n` +
        `Total   : ${lines.length} pesan\n` +
        `${'='.repeat(48)}\n\n` +
        lines.join('\n')

      return c.send({
        document: Buffer.from(txtBody, 'utf8'),
        mimetype: 'text/plain',
        fileName,
        caption: `${header}_Menampilkan 15 pesan terakhir (lengkap di file .txt):_\n\n${preview}`.slice(0, 1000),
      })
    },
  },
]
