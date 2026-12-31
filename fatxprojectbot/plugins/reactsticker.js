// React Sticker: koleksi sticker.
//  .reactstiker  -> sticker MENEMPEL pada pesan yang dibalas (sticker annotation)
//  .rs <nama>    -> kirim sticker sebagai balasan biasa
import * as shelf from '../lib/stickerCollection.js'
import { MAX_BURST, sendStickerAnnotations } from '../lib/stickerAnnotation.js'

const S = { category: 'Sticker' }
const ownerOf = (c) => `${c.subbotNumber || 'main'}|${String(c.sender?.pn || c.sender?.id).split('@')[0].split(':')[0]}`

const busy = new Set()

async function save(c, rawName) {
  const owner = ownerOf(c)
  let name = rawName ? shelf.cleanName(rawName) : null
  if (rawName && !name) return c.reply('Nama: huruf/angka/_/-, maks 24.')
  // Hanya sticker biasa; media sekali-lihat dan jenis lain ditolak.
  if (c.quoted?.type !== 'stickerMessage' || c.quoted.isViewOnce) return c.reply('Balas pesan *sticker* yang ingin disimpan.')
  let media
  try {
    media = await c.getMedia(['sticker'])
  } catch (e) {
    return c.reply(`❌ Gagal mengunduh sticker: ${e.message}`)
  }
  if (!media?.buffer?.length) return c.reply('❌ Gagal mengunduh sticker. Minta kirim ulang lalu coba lagi.')
  for (let i = 1; !name; i++) if (!shelf.get(owner, `s${i}`)) name = `s${i}`
  try {
    shelf.add(owner, name, media.buffer, { animated: c.quoted.content?.stickerMessage?.isAnimated })
  } catch (e) {
    return c.reply(`❌ ${e.message}`)
  }
  return c.reply(`✅ Ditambahkan (*${name}*). Koleksi: ${shelf.list(owner).length}. Balas pesan dengan ${c.prefix}reactstiker 6 untuk memakainya.`)
}

async function burst(c, countArg, nameArg) {
  const owner = ownerOf(c)
  const count = Number(countArg)
  if (!Number.isInteger(count) || count < 1 || count > MAX_BURST) return c.reply(`Jumlah harus 1-${MAX_BURST}. Contoh: ${c.prefix}reactstiker 6`)
  if (!c.quoted?.key?.id) return c.reply('Balas pesan yang ingin ditempeli sticker.')
  let names = shelf.list(owner).sort(() => Math.random() - 0.5)
  if (nameArg) {
    const wanted = shelf.cleanName(nameArg)
    names = names.filter((x) => x.name === wanted)
    if (!names.length) return c.reply(`Sticker tidak ada di koleksi. Lihat ${c.prefix}reactstiker list.`)
  }
  const stickers = names.map((x) => ({ buffer: shelf.read(owner, x.name), animated: x.animated })).filter((x) => x.buffer)
  if (!stickers.length) return c.reply(`Koleksi masih kosong. Balas sticker lalu ketik ${c.prefix}reactstiker simpan.`)
  if (busy.has(owner)) return c.reply('Tunggu kiriman sebelumnya selesai.')
  busy.add(owner)
  try {
    await c.react('⏳')
    const r = await sendStickerAnnotations(c.rawSock, c.jid, c.quoted.key, stickers, count)
    await c.react(r.sent ? '✅' : '❌')
    if (r.error) return c.reply(`❌ Terkirim ${r.sent}/${r.total}. ${r.error}`)
  } finally {
    busy.delete(owner)
  }
}

const listText = (c) => {
  const items = shelf.list(ownerOf(c))
  if (!items.length) return `Koleksi masih kosong. Balas sticker lalu ketik ${c.prefix}reactstiker simpan.`
  const rows = items.map((x) => `• *${x.name}* — ${x.animated ? 'animasi' : 'statis'}`)
  return `*KOLEKSI STICKER* (${items.length}/${shelf.MAX_ITEMS})\n\n${rows.join('\n')}`
}

export default [
  {
    ...S,
    cmd: ['reactstiker', 'reactsticker'],
    desc: 'Tempelkan sticker koleksi ke pesan yang dibalas',
    usage: 'simpan | <jumlah> [nama] | list | hapus <nama>',
    run(c) {
      const [a, b] = c.args
      const action = String(a || '').toLowerCase()
      if (action === 'simpan') return save(c, b)
      if (action === 'list') return c.reply(listText(c))
      if (action === 'hapus') {
        const name = shelf.cleanName(b)
        return c.reply(name && shelf.remove(ownerOf(c), name) ? `🗑️ ${name} dihapus.` : '❌ Nama tidak ada di koleksi.')
      }
      return burst(c, a, b)
    },
  },
  {
    ...S,
    cmd: ['rsimpan'],
    desc: 'Simpan sticker yang dibalas ke koleksi React Sticker',
    usage: '<nama>  (balas sticker)',
    async run(c) {
      const name = shelf.cleanName(c.args[0])
      if (!name) return c.reply(`Balas sebuah sticker lalu ketik ${c.prefix}rsimpan <nama>. Nama: huruf/angka/_/-, maks 24.`)
      // Hanya sticker biasa; media sekali-lihat dan jenis lain ditolak.
      if (c.quoted?.type !== 'stickerMessage' || c.quoted.isViewOnce) return c.reply('Balas pesan *sticker* yang ingin disimpan.')
      let media
      try {
        media = await c.getMedia(['sticker'])
      } catch (e) {
        return c.reply(`❌ Gagal mengunduh sticker: ${e.message}`)
      }
      if (!media?.buffer?.length) return c.reply('❌ Gagal mengunduh sticker. Minta kirim ulang lalu coba lagi.')
      try {
        const m = shelf.add(ownerOf(c), name, media.buffer, { animated: c.quoted.content?.stickerMessage?.isAnimated })
        return c.reply(`✅ Tersimpan: *${name}* (${m.animated ? 'animasi' : 'statis'}, ${Math.ceil(m.size / 1024)} KB).`)
      } catch (e) {
        return c.reply(`❌ ${e.message}`)
      }
    },
  },
  {
    ...S,
    cmd: ['rs'],
    desc: 'Balas pesan dengan sticker dari koleksi',
    usage: '<nama>',
    async run(c) {
      const name = shelf.cleanName(c.args[0])
      const buffer = name && shelf.read(ownerOf(c), name)
      if (!buffer) return c.reply(`Sticker tidak ada di koleksi Anda. Lihat ${c.prefix}rslist.`)
      // Balas pesan yang dituju bila ada, kalau tidak balas perintahnya.
      const target = c.quoted ? { key: c.quoted.key, message: c.quoted.message } : c.m
      try {
        await c.sock.sendMessage(c.jid, { sticker: buffer }, { quoted: target })
      } catch (e) {
        return c.reply(`❌ Gagal mengirim sticker: ${e.message}`)
      }
    },
  },
  {
    ...S,
    cmd: ['rslist'],
    desc: 'Daftar koleksi React Sticker Anda',
    run(c) {
      const items = shelf.list(ownerOf(c))
      if (!items.length) return c.reply(`Koleksi masih kosong. Balas sticker lalu ketik ${c.prefix}rsimpan <nama>.`)
      const rows = items.map((x) => `• *${x.name}* — ${x.animated ? 'animasi' : 'statis'}, ${Math.ceil(x.size / 1024)} KB, ${new Date(x.at).toLocaleDateString('id-ID')}`)
      return c.reply(`*KOLEKSI STICKER* (${items.length}/${shelf.MAX_ITEMS})\n\n${rows.join('\n')}\n\nKirim: ${c.prefix}rs <nama>`)
    },
  },
  {
    ...S,
    cmd: ['rsnama'],
    desc: 'Ganti nama sticker di koleksi',
    usage: '<lama> <baru>',
    run(c) {
      const [a, b] = [shelf.cleanName(c.args[0]), shelf.cleanName(c.args[1])]
      if (!a || !b) return c.reply(`Contoh: ${c.prefix}rsnama ketawa ngakak`)
      return c.reply(shelf.rename(ownerOf(c), a, b) ? `✅ ${a} → ${b}` : '❌ Nama lama tidak ada atau nama baru sudah dipakai.')
    },
  },
  {
    ...S,
    cmd: ['rshapus'],
    desc: 'Hapus sticker dari koleksi',
    usage: '<nama>',
    run(c) {
      const name = shelf.cleanName(c.args[0])
      return c.reply(name && shelf.remove(ownerOf(c), name) ? `🗑️ ${name} dihapus.` : '❌ Nama tidak ada di koleksi.')
    },
  },
]
