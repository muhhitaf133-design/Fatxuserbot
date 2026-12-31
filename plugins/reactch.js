// React CH: beri reaction ke postingan WhatsApp Channel memakai akun bot ini sendiri.
import { MAX_PICK, PALETTE, addLog, clearLog, getLog, parseChannelLink, parseEmojis, resolveChannel, sendReaction } from '../lib/channelReact.js'
import { log } from '../lib/utils.js'

const O = { category: 'Owner', owner: true }
const TTL = 10 * 60 * 1000
const pending = new Map()

const botOf = (c) => c.subbotNumber || 'main'
const keyOf = (c) => `${botOf(c)}|${c.jid}|${c.sender?.pn || c.sender?.id}`

async function deliver(c, post, tokens) {
  const { emojis, invalid } = parseEmojis(tokens)
  if (invalid.length) return c.reply(`❌ Pilihan tidak dikenal: ${invalid.join(' ')}`)
  if (!emojis.length) return c.reply('❌ Pilih minimal satu emoji (ketik emojinya atau nomornya).')
  if (emojis.length > MAX_PICK) return c.reply(`❌ Maksimal ${MAX_PICK} emoji per pengajuan (Anda memilih ${emojis.length}).`)

  await c.react('⏳')
  let r
  try {
    r = await sendReaction(c.rawSock.channelApi, post, emojis)
  } catch (e) {
    return c.reply(`❌ ${e.message}`)
  }
  pending.delete(keyOf(c))
  addLog(botOf(c), { at: Date.now(), channel: post.name, serverId: post.serverId, emoji: r.emoji, ok: r.ok, failed: r.failed, skipped: r.skipped.length })
  await c.react(r.ok ? '✅' : '❌')
  return c.reply(
    `*HASIL REACT CH*\n${post.name} • postingan ${post.serverId}\n\n` +
      `Berhasil: ${r.ok}${r.ok ? ` (${r.emoji}, diterima tanpa error)` : ''}\n` +
      `Gagal: ${r.failed}${r.failed ? ` (${r.error})` : ''}` +
      (r.skipped.length ? `\nTidak dikirim: ${r.skipped.length} (${r.skipped.join(' ')})\n_Satu akun hanya bisa satu reaction per postingan._` : ''),
  )
}

// ----- .reactchannel: hanya memanggil API pihak ketiga (akun bot tidak ikut react)
const API_URL = 'https://react.zfile.web.id/api/send-reaction'
const API_MAX = 5

async function sendViaApi(url, emojis) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url, emojis: emojis.join(',') }),
    signal: AbortSignal.timeout(30000),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || data?.success !== true) throw new Error(data?.message || `HTTP ${res.status}`)
}

async function reactChannel(c) {
  const [link, ...rest] = c.args
  const parsed = parseChannelLink(link)
  const { emojis, invalid } = parseEmojis(rest)
  if (!parsed || (!emojis.length && !invalid.length)) {
    return c.reply(`Contoh: ${c.prefix}reactchannel https://whatsapp.com/channel/0029VaXXXXXXXXXXXXXXXXXX/123 🔥,❤️`)
  }
  if (invalid.length) return c.reply(`❌ Pilihan tidak dikenal: ${invalid.join(' ')}`)
  if (emojis.length > API_MAX) return c.reply(`❌ Maksimal ${API_MAX} emoji berbeda (Anda memilih ${emojis.length}).`)

  await c.react('⏳')
  try {
    await sendViaApi(link, emojis)
    log(`reactchannel: API terkirim (${emojis.join(' ')}) postingan ${parsed.serverId}`)
    await c.react('✅')
    return c.reply(`✅ Permintaan reaction ${emojis.join(' ')} diterima API.`)
  } catch (e) {
    log('reactchannel: API gagal:', e.message)
    await c.react('❌')
    return c.reply(`❌ Gagal mengirim reaction lewat API: ${e.message}`)
  }
}

export default [
  {
    ...O,
    cmd: ['reactch', 'rch'],
    desc: 'Pilih postingan Channel, lalu kirim reaction dari akun bot ini',
    usage: '<link postingan> [emoji]',
    async run(c) {
      const [link, ...rest] = c.args
      const parsed = parseChannelLink(link)
      if (!parsed) return c.reply(`Kirim link *postingan* Channel.\nContoh: ${c.prefix}reactch https://whatsapp.com/channel/0029VaXXXXXXXXXXXXXXXXXX/123`)
      let channel
      try {
        channel = await resolveChannel(c.rawSock.channelApi, parsed.invite, c.rawSock.ws)
      } catch (e) {
        return c.reply(`❌ Gagal mengambil info Channel: ${e.message}`)
      }
      const post = { ...channel, serverId: parsed.serverId }
      if (rest.length) return deliver(c, post, rest)
      pending.set(keyOf(c), { post, at: Date.now() })
      return c.reply(
        `*REACT CH*\nChannel: ${post.name}\nPostingan: ${post.serverId}\n\n` +
          `${PALETTE.map((e, i) => `${i + 1}. ${e}`).join('   ')}\n\n` +
          `Pilih (maks ${MAX_PICK}): *${c.prefix}reactkirim 1 7 8*`,
      )
    },
  },
  {
    ...O,
    cmd: ['reactkirim'],
    desc: 'Kirim reaction untuk postingan yang dipilih lewat reactch',
    usage: '<nomor/emoji ...>',
    run(c) {
      const p = pending.get(keyOf(c))
      if (!p || Date.now() - p.at > TTL) return c.reply(`Belum ada postingan yang dipilih (berlaku 10 menit). Mulai dengan ${c.prefix}reactch <link>.`)
      return deliver(c, p.post, c.args)
    },
  },
  {
    ...O,
    cmd: ['reactlog', 'riwayatreact'],
    desc: 'Riwayat React CH bot ini',
    run(c) {
      const list = getLog(botOf(c))
      if (!list.length) return c.reply('Riwayat React CH masih kosong.')
      const rows = list.slice(0, 10).map((x, i) => `${i + 1}. ${x.ok ? '✅' : '❌'} ${x.emoji} ${x.channel} #${x.serverId} — ${new Date(x.at).toLocaleString('id-ID')}`)
      return c.reply(`*RIWAYAT REACT CH* (${list.length})\n\n${rows.join('\n')}\n\nHapus: ${c.prefix}reactlogdel`)
    },
  },
  {
    ...O,
    cmd: ['reactlogdel', 'hapusreactlog'],
    desc: 'Hapus riwayat React CH bot ini',
    run: (c) => c.reply(`🗑️ ${clearLog(botOf(c))} riwayat dihapus.`),
  },
  {
    ...O,
    cmd: ['reactchannel'],
    desc: 'Kirim reaction ke postingan Channel lewat API (maks 5 emoji)',
    usage: '<link postingan> <emoji,emoji>',
    run: reactChannel,
  },
]
