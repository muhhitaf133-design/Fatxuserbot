import config from '../config.js'
import { explainError, fetchMedia, limited, rmDir, search, searchSoundCloud, sendFile } from '../lib/media.js'
import { fmtDur, getJson, log } from '../lib/utils.js'

async function pick(c) {
  if (!c.text) {
    await c.reply(`Tulis judul lagunya.\nContoh: ${c.prefix}${c.command} dewa 19 kangen`)
    return null
  }
  await c.react('🔎')
  const r = (await search(c.text, 1))[0]
  if (!r) {
    await c.reply('Lagu tidak ditemukan. Coba judul yang lebih spesifik.')
    return null
  }
  if (r.duration && r.duration > config.limits.maxDurationMin * 60) {
    await c.reply(`Durasi ${fmtDur(r.duration)} melebihi batas ${config.limits.maxDurationMin} menit.`)
    return null
  }
  return r
}

const info = (r) =>
  `🎵 *${r.title}*\n👤 ${r.channel}\n⏱️ ${fmtDur(r.duration)}${r.views ? `\n👁️ ${r.views.toLocaleString('id-ID')} tayangan` : ''}\n🔗 ${r.url}`

export default [
  {
    cmd: ['play', 'lagu', 'song'],
    category: 'Musik',
    desc: 'Cari dan putar lagu dari YouTube',
    usage: '<judul lagu>',
    async run(c) {
      const r = await pick(c)
      if (!r) return
      await c.send({ image: { url: `https://i.ytimg.com/vi/${r.id}/hqdefault.jpg` }, caption: `${info(r)}\n\n⏳ Mengunduh audio...` })
      let res
      try {
        res = await limited(() => fetchMedia(r.url, { audio: true, maxItems: 1 }))
      } catch (e) {
        // YouTube menolak server (anti-bot)? Cari lagu yang sama di SoundCloud sebagai cadangan.
        log('play: YouTube gagal, mencoba SoundCloud:', e.message)
        const cleanTitle = `${r.title}`.replace(/\(.*?\)|\[.*?\]|\|.*$/g, '').trim()
        const sc =
          (cleanTitle && (await searchSoundCloud(cleanTitle, r.duration).catch(() => null))) ||
          (await searchSoundCloud(c.text, r.duration).catch(() => null))
        if (!sc) throw e
        await c.reply(`⚠️ YouTube menolak IP server bot, memakai sumber cadangan SoundCloud:\n🎵 ${sc.title} — ${sc.channel}`)
        res = await limited(() => fetchMedia(sc.url, { audio: true, maxItems: 1 })).catch((e2) => {
          e2.message = `${e.message}\n(Cadangan SoundCloud juga gagal: ${explainError(e2)})`
          throw e2
        })
      }
      try {
        if (!res.files[0]) throw new Error('Audio gagal diunduh.')
        await sendFile(c, res.files[0], '', `${r.title}.mp3`)
        await c.react('🎧')
      } finally {
        rmDir(res.dir)
      }
    },
  },
  {
    cmd: ['playvid', 'video', 'vidio'],
    category: 'Musik',
    desc: 'Cari dan kirim video dari YouTube',
    usage: '<judul video>',
    async run(c) {
      const r = await pick(c)
      if (!r) return
      await c.reply(`${info(r)}\n\n⏳ Mengunduh video...`)
      const res = await limited(() => fetchMedia(r.url, { maxItems: 1 }))
      try {
        if (!res.files[0]) throw new Error('Video gagal diunduh (mungkin terlalu besar).')
        await sendFile(c, res.files[0], `🎬 ${r.title}`)
        await c.react('🎬')
      } finally {
        rmDir(res.dir)
      }
    },
  },
  {
    cmd: ['yts', 'ytsearch', 'carilagu'],
    category: 'Musik',
    desc: 'Cari video/lagu di YouTube (5 hasil)',
    usage: '<kata kunci>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}yts lofi hip hop`)
      const list = await search(c.text, 5)
      if (!list.length) return c.reply('Tidak ada hasil.')
      const rows = list.map((r, i) => `*${i + 1}.* ${r.title}\n   👤 ${r.channel} • ⏱️ ${fmtDur(r.duration)}\n   🔗 ${r.url}`)
      await c.reply(`🔎 *Hasil YouTube:* ${c.text}\n\n${rows.join('\n\n')}\n\nUnduh dengan ${c.prefix}ytmp3 <link> atau ${c.prefix}ytmp4 <link>`)
    },
  },
  {
    cmd: ['lirik', 'lyrics'],
    category: 'Musik',
    desc: 'Cari lirik lagu',
    usage: '<judul lagu>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}lirik dewa 19 kangen`)
      const list = await getJson(`https://lrclib.net/api/search?q=${encodeURIComponent(c.text)}`)
      const hit = Array.isArray(list) ? list.find((x) => x.plainLyrics) : null
      if (!hit) return c.reply('Lirik lagu tidak ditemukan.')
      const lyrics = hit.plainLyrics.trim().slice(0, 3200)
      return c.reply(`🎤 *${hit.trackName}* — ${hit.artistName}\n\n${lyrics}`)
    },
  },
]
