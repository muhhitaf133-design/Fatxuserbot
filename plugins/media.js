import fs from 'node:fs'
import { replyBanner } from '../lib/banners.js'
import { generateWAMessageFromContent, jidNormalizedUser } from '../lib/wa.js'
import logger from '../lib/logger.js'
import { isViewOnceUnavailable, sendOpenedViewOnce, takeLastViewOnce, takeViewOnce } from '../lib/handler.js'
import { resolveToPn } from '../lib/phone.js'
import { log, num, rmFiles, tmpFile } from '../lib/utils.js'
import { downloadMediaBuffer } from '../lib/message.js'
import { ff } from '../lib/media.js'
import { findRvoMedia, formatRvoList, saveRvoMedia } from '../src/rvo/storage.js'

const EFFECTS = {
  zoom: (f) => `z='min(1.25,1+0.0035*on)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`,
  out: (f) => `z='max(1,1.25-0.0035*on)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`,
  pan: (f) => `z=1.2:x='(iw-iw/zoom)*on/${f}':y='(ih-ih/zoom)/2'`,
}

// Di jadibot, RVO hanya untuk pemilik nomor jadibot itu sendiri.
const RVO_DENIED = '⛔ RVO di jadibot hanya untuk pemilik nomor jadibot ini.'
const notJadibotOwner = (c) => !!c.subbotNumber && !c.sender?.me && num(c.sender?.pn || c.sender?.id) !== String(c.subbotNumber)

export default [
  {
    cmd: ['livephoto', 'livefoto', 'fotolive'],
    category: 'Media',
    desc: 'Ubah foto jadi "live photo" (video pendek bergerak)',
    usage: '[zoom|out|pan]',
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply(`Kirim foto dengan caption ${c.prefix}livephoto, atau balas fotonya.\nEfek: zoom (awal), out, pan`)
      const effect = EFFECTS[c.args[0]?.toLowerCase()] ? c.args[0].toLowerCase() : 'zoom'
      await c.react('⏳')
      const sharp = (await import('sharp')).default
      const meta = await sharp(media.buffer).metadata()
      const swap = (meta.orientation || 1) >= 5 // foto miring 90 derajat
      const w0 = swap ? meta.height : meta.width
      const h0 = swap ? meta.width : meta.height
      const k = Math.min(1, 720 / Math.max(w0, h0))
      const w = Math.max(2, Math.round((w0 * k) / 2) * 2)
      const h = Math.max(2, Math.round((h0 * k) / 2) * 2)
      const frames = 72
      const src = tmpFile('jpg')
      const out = tmpFile('mp4')
      try {
        await sharp(media.buffer).rotate().resize(w * 2, h * 2, { fit: 'cover' }).jpeg({ quality: 90 }).toFile(src)
        await ff([
          '-i', src,
          '-vf', `zoompan=${EFFECTS[effect](frames)}:d=${frames}:s=${w}x${h}:fps=24,format=yuv420p`,
          '-frames:v', String(frames),
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-movflags', '+faststart', '-an',
          out,
        ])
        await c.send({ video: { url: out }, gifPlayback: true, mimetype: 'video/mp4', caption: '📸 Live photo' })
        await c.react('✅')
      } finally {
        rmFiles(src, out)
      }
    },
  },

  {
    cmd: ['livelokasi', 'livelocation', 'liveloc'],
    category: 'Media',
    desc: 'Kirim live location pada koordinat tertentu',
    usage: '<lat> <long> [keterangan]',
    async run(c) {
      const [la, lo, ...rest] = c.args
      const lat = parseFloat(la)
      const lon = parseFloat(lo)
      if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || Number.isNaN(lat) || Number.isNaN(lon))
        return c.reply(`Contoh: ${c.prefix}livelokasi -5.1477 119.4327 Makassar`)
      try {
        const msg = generateWAMessageFromContent(
          c.jid,
          { liveLocationMessage: { degreesLatitude: lat, degreesLongitude: lon, caption: rest.join(' '), sequenceNumber: Date.now(), timeOffset: 0 } },
          { userJid: c.sock.user.id, quoted: c.m },
        )
        await c.sock.relayMessage(c.jid, msg.message, { messageId: msg.key.id })
      } catch {
        await c.send({ location: { degreesLatitude: lat, degreesLongitude: lon, name: rest.join(' ') || 'Lokasi' } })
      }
    },
  },
  {
    cmd: ['lokasi', 'location', 'kirimlokasi'],
    category: 'Media',
    desc: 'Kirim titik lokasi',
    usage: '<lat> <long> [nama tempat]',
    async run(c) {
      const [la, lo, ...rest] = c.args
      const lat = parseFloat(la)
      const lon = parseFloat(lo)
      if (Number.isNaN(lat) || Number.isNaN(lon)) return c.reply(`Contoh: ${c.prefix}lokasi -5.1477 119.4327 Pantai Losari`)
      await c.send({ location: { degreesLatitude: lat, degreesLongitude: lon, name: rest.join(' ') || 'Lokasi', address: '' } })
    },
  },

  {
    cmd: ['tomp3', 'toaudio'],
    category: 'Media',
    desc: 'Ubah video/voice note jadi MP3',
    async run(c) {
      const media = await c.getMedia(['video', 'audio'])
      if (!media) return c.reply(`Kirim atau balas video/audio dengan ${c.prefix}tomp3`)
      const src = tmpFile('bin')
      const out = tmpFile('mp3')
      try {
        fs.writeFileSync(src, media.buffer)
        await ff(['-i', src, '-vn', '-c:a', 'libmp3lame', '-q:a', '4', out])
        await c.send({ audio: { url: out }, mimetype: 'audio/mpeg' })
      } finally {
        rmFiles(src, out)
      }
    },
  },
  {
    cmd: ['tovn', 'tovoice'],
    category: 'Media',
    desc: 'Ubah audio/video jadi voice note',
    async run(c) {
      const media = await c.getMedia(['video', 'audio'])
      if (!media) return c.reply(`Kirim atau balas video/audio dengan ${c.prefix}tovn`)
      const src = tmpFile('bin')
      const out = tmpFile('ogg')
      try {
        fs.writeFileSync(src, media.buffer)
        await ff(['-i', src, '-vn', '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1', '-f', 'ogg', out])
        await c.send({ audio: { url: out }, mimetype: 'audio/ogg; codecs=opus', ptt: true })
      } finally {
        rmFiles(src, out)
      }
    },
  },
  {
    cmd: ['togif', 'gif'],
    category: 'Media',
    desc: 'Kirim video sebagai GIF',
    async run(c) {
      const media = await c.getMedia(['video'])
      if (!media) return c.reply(`Kirim atau balas video dengan ${c.prefix}togif`)
      await c.send({ video: media.buffer, gifPlayback: true, caption: '✅ GIF' })
    },
  },

  {
    cmd: ['rvo', 'readviewonce', 'bukasekali'],
    category: 'Media',
    owner: true,
    nolabel: true,
    desc: 'Cari dan buka foto/video/audio sekali lihat dari storage panel (retensi 3 minggu)',
    usage: '[last|list|cari|pm|self|owner]',
    async run(c) {
      if (notJadibotOwner(c)) return c.reply(RVO_DENIED)
      const bot = c.subbotNumber || ''
      const botKey = bot || 'main'
      const args = c.args.map((a) => a.toLowerCase())
      if (args.includes('list')) {
        // Di grup hanya tampilkan milik grup itu, kecuali diminta 'all'
        const scope = c.isGroup && !args.includes('all') ? c.jid : ''
        return replyBanner(c, 'rvo', formatRvoList(scope, bot, c.prefix))
      }

      const wantLast = args.includes('last') || args.includes('terakhir')
      const targetArg = args.find((a) => ['pm', 'dm', 'pribadi', 'self', 'owner'].includes(a))
      const searchQuery = c.args.find((a) => !['last', 'terakhir', 'pm', 'dm', 'pribadi', 'self', 'owner'].includes(a.toLowerCase()))

      const qid = c.quoted?.key?.id || ''
      let media = null
      let why = ''
      let noMediaKeys = false

      // Search panel storage first so RVO survives restarts and CDN expiration.
      if (qid || wantLast || searchQuery) {
        const useScope = (wantLast || /^\d{1,3}$/.test(searchQuery || '')) && c.isGroup && !args.includes('all')
        media = findRvoMedia({ id: qid || undefined, chatJid: useScope ? c.jid : undefined, query: searchQuery, bot })
      }

      const cachedLast = !media && !c.quoted && wantLast ? takeLastViewOnce(c.jid, botKey) : null
      if (!media && !c.quoted && !cachedLast && !searchQuery) {
        return replyBanner(
          c,
          'rvo',
          wantLast
            ? 'Belum ada pesan sekali lihat yang tersimpan di chat ini atau storage panel.'
            : `Balas pesan sekali lihat atau cari dari storage panel dengan ${c.prefix}rvo\n` +
              `Opsi:\n` +
              `• ${c.prefix}rvo last : buka RVO terakhir di chat ini\n` +
              `• ${c.prefix}rvo list : lihat daftar file RVO di storage panel\n` +
              `• ${c.prefix}rvo <id/nomor> : cari file RVO di storage panel\n` +
              `• ${c.prefix}rvo pm : kirim hasil ke chat pribadi Anda`,
        )
      }

      if (!media && searchQuery && !c.quoted) {
        return c.reply(`File RVO "${searchQuery}" tidak ditemukan di storage panel (mungkin sudah terhapus setelah 3 minggu).`)
      }

      const cached = !media && (c.quoted ? takeViewOnce(qid, botKey) : cachedLast)
      if (!media) {
        const candidates = [cached, c.quoted ? { key: c.quoted.key, message: c.quoted.message } : null].filter(Boolean)
        await c.react('⏳')

        for (const src of candidates) {
          try {
            const downloaded = await downloadMediaBuffer(c.rawSock || c.sock, src, { logger })
            if (downloaded) {
              media = downloaded
              if (downloaded.buffer?.length) {
                const rawSender = c.quoted?.sender || src?.key?.participant || src?.key?.remoteJid
                const resolved = await resolveToPn(c.rawSock || c.sock, rawSender, { meta: c.meta }).catch(() => null)
                const senderNum = resolved?.number || resolved?.lidId || num(rawSender) || 'unknown'
                await saveRvoMedia(downloaded.buffer, {
                  bot,
                  id: qid || src?.key?.id,
                  chatJid: c.jid,
                  sender: senderNum,
                  isLid: Boolean(resolved?.isLid),
                  senderJid: resolved?.pn || resolved?.lid || rawSender || '',
                  type: downloaded.type,
                  mimetype: downloaded.mime,
                  ptt: downloaded.ptt,
                  seconds: downloaded.seconds,
                  gifPlayback: Boolean(downloaded.node?.gifPlayback),
                  caption: downloaded.caption,
                  timestamp: Date.now(),
                }).catch(() => {})
              }
              break
            }
          } catch (e) {
            if (e?.code === 'NO_MEDIA_KEYS') noMediaKeys = true
            else {
              why = String(e?.message || e)
              log(`rvo gagal (${src === cached ? 'dari cache' : 'dari kutipan'}):`, why)
            }
          }
        }
      } else {
        await c.react('⏳')
      }

      if (!media) {
        await c.react('❌')
        if (isViewOnceUnavailable(qid, botKey)) {
          return c.reply(
            'Pesan sekali lihat ini tidak dikirim server WhatsApp ke perangkat tertaut (hanya tersedia di HP utama), jadi media belum ada di storage panel.',
          )
        }
        if (!cached && c.quoted && !c.quoted.media && !c.quoted.isViewOnce) {
          return c.reply(`Pesan yang dibalas bukan media atau bukan pesan sekali lihat. Balas foto/video/VN sekali lihat dengan ${c.prefix}rvo`)
        }
        if (noMediaKeys && !why) {
          return c.reply('Pesan sekali lihat ini tidak memiliki kunci media atau file sudah lewat batas simpan 3 minggu.')
        }
        if (!cached && !why) {
          return c.reply('Media belum tersimpan di storage panel. Kemungkinan masuk saat bot mati atau tidak dikirim server ke perangkat tertaut.')
        }
        return c.reply(`Media gagal diunduh dari server WhatsApp (${why.slice(0, 180)}).`)
      }

      const rawSenderJid = c.quoted?.sender || cached?.key?.participant || cached?.key?.remoteJid || media?.key?.participant
      const senderRes = rawSenderJid ? await resolveToPn(c.rawSock || c.sock, rawSenderJid, { meta: c.meta }).catch(() => null) : null
      const senderJid = senderRes?.pn || senderRes?.lid || rawSenderJid
      let to = c.jid
      if (targetArg === 'self') to = jidNormalizedUser(c.sock.user.id)
      else if (targetArg === 'owner') {
        const ownerNum = String(bot || c.config.owner[0]?.number || '').replace(/\D/g, '')
        to = ownerNum ? `${ownerNum}@s.whatsapp.net` : jidNormalizedUser(c.sock.user.id)
      } else if (['pm', 'dm', 'pribadi'].includes(targetArg)) {
        to = c.sender.pn || c.sender.id || jidNormalizedUser(c.sock.user.id)
      }

      const toOtherChat = to !== c.jid
      const header = toOtherChat && senderJid ? `Pesan sekali lihat dari @${num(senderJid)}` : ''
      const mentions = toOtherChat && senderJid ? [senderJid] : []
      await sendOpenedViewOnce(c.rawSock || c.sock, to, media, {
        header,
        mentions,
        quoted: toOtherChat ? undefined : c.m,
      })
      await c.react('✅')
    },
  },
  {
    cmd: ['rvolist', 'listrvo'],
    category: 'Media',
    owner: true,
    desc: 'Lihat daftar file RVO tersimpan di storage panel (maks 3 minggu)',
    run: (c) => {
      if (notJadibotOwner(c)) return c.reply(RVO_DENIED)
      const scope = c.isGroup && !c.args.includes('all') ? c.jid : ''
      return replyBanner(c, 'rvo', formatRvoList(scope, c.subbotNumber || '', c.prefix))
    },
  },
  {
    cmd: ['toonce', 'toviewonce'],
    category: 'Media',
    desc: 'Ubah foto/video/audio menjadi pesan sekali-lihat (view once)',
    async run(c) {
      const media = await c.getMedia(['image', 'video', 'audio'])
      if (!media) return c.reply(`Kirim atau balas foto/video/audio dengan ${c.prefix}toonce`)
      const cap = c.text || media.caption || ''
      if (media.type === 'image') return c.send({ image: media.buffer, mimetype: media.mime || 'image/jpeg', caption: cap, viewOnce: true })
      if (media.type === 'video') return c.send({ video: media.buffer, mimetype: media.mime || 'video/mp4', caption: cap, viewOnce: true })
      return c.send({ audio: media.buffer, mimetype: media.mime || 'audio/ogg; codecs=opus', ptt: !!media.ptt, viewOnce: true })
    },
  },
  {
    cmd: ['removebg', 'nobg', 'hapusbg'],
    category: 'Media',
    desc: 'Hapus latar belakang foto jadi transparan (PNG)',
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply(`Kirim atau balas foto dengan ${c.prefix}removebg`)
      await c.react('⏳')
      const form = new FormData()
      form.append('image', new Blob([media.buffer], { type: media.mime || 'image/jpeg' }), 'image.jpg')
      form.append('format', 'png')
      form.append('model', 'v1')
      const res = await fetch('https://api2.pixelcut.app/image/matte/v1', {
        method: 'POST',
        headers: {
          'user-agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36',
          'x-locale': 'en',
          'x-client-version': 'web:pixa.com:4a5b0af2',
          origin: 'https://www.pixa.com',
          referer: 'https://www.pixa.com/',
        },
        body: form,
        signal: AbortSignal.timeout(45000),
      })
      if (!res.ok) throw new Error(`Gagal menghapus background (HTTP ${res.status})`)
      const out = Buffer.from(await res.arrayBuffer())
      if (!out.length) throw new Error('Hasil removebg kosong.')
      await c.send({ document: out, mimetype: 'image/png', fileName: 'nobg.png', caption: '✅ Background berhasil dihapus (PNG transparan)' })
      await c.react('✅')
    },
  },
]
