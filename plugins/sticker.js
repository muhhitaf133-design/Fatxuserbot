import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import config from '../config.js'
import { ff, fetchMedia, rmDir } from '../lib/media.js'
import { downloadMediaBuffer, unwrapMessage } from '../lib/message.js'
import { getStoredMessage } from '../lib/handler.js'
import { recordHeal } from '../lib/healing.js'
import { generateBratImage, generateBratVideo } from '../lib/brat.js'
import { resolveToPn } from '../lib/phone.js'
import { findUrl, getBuffer, log, num, rmFiles, tmpFile } from '../lib/utils.js'

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'sticker-worker.js')

/** Converts a static or animated WebP sticker (plus optional audio buffer) into an H.264/AAC MP4 video buffer. */
export async function stickerToVideoBuffer(webpBuffer, audioBuffer = null) {
  const sharp = (await import('sharp')).default
  const meta = await sharp(webpBuffer, { animated: true }).metadata()
  const pages = Math.min(180, Math.max(1, Number(meta.pages || 1)))
  const rawW = Number(meta.width || 512)
  const rawH = Number(meta.pageHeight || meta.height || 512)
  const width = Math.max(2, Math.floor(rawW / 2) * 2)
  const height = Math.max(2, Math.floor(rawH / 2) * 2)

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fatx-tovid-'))
  try {
    const hasAudio = Boolean(audioBuffer && Buffer.isBuffer(audioBuffer) && audioBuffer.length > 0)
    const audioPath = hasAudio ? path.join(dir, 'audio.ogg') : null
    if (hasAudio) fs.writeFileSync(audioPath, audioBuffer)

    const outMp4 = path.join(dir, 'out.mp4')
    if (pages > 1) {
      const delays = Array.isArray(meta.delay) ? meta.delay : []
      const avgMs = delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : 80
      const fps = Math.min(30, Math.max(4, Math.round(1000 / Math.max(30, avgMs))))
      for (let i = 0; i < pages; i++) {
        await sharp(webpBuffer, { page: i })
          .ensureAlpha()
          .flatten({ background: '#000000' })
          .resize(width, height, { fit: 'contain', background: '#000000' })
          .png()
          .toFile(path.join(dir, `f_${String(i).padStart(4, '0')}.png`))
      }
      const pattern = path.join(dir, 'f_%04d.png')
      const args = hasAudio
        ? ['-stream_loop', '-1', '-framerate', String(fps), '-i', pattern, '-i', audioPath, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', outMp4]
        : ['-framerate', String(fps), '-i', pattern, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outMp4]
      await ff(args)
    } else {
      const frame0 = path.join(dir, 'f_0000.png')
      await sharp(webpBuffer)
        .ensureAlpha()
        .flatten({ background: '#000000' })
        .resize(width, height, { fit: 'contain', background: '#000000' })
        .png()
        .toFile(frame0)
      const args = hasAudio
        ? ['-loop', '1', '-framerate', '10', '-i', frame0, '-i', audioPath, '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', outMp4]
        : ['-loop', '1', '-framerate', '10', '-i', frame0, '-t', '3', '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outMp4]
      await ff(args)
    }
    return fs.readFileSync(outMp4)
  } finally {
    rmDir(dir)
  }
}

function runWorker(mode, buffer, meta = {}) {
  const execOnce = () =>
    new Promise((resolve, reject) => {
      const src = tmpFile('bin')
      const out = tmpFile(mode === 'toimg' ? 'png' : 'webp')
      fs.writeFileSync(src, buffer || Buffer.alloc(0))
      execFile(
        process.execPath,
        [WORKER, mode, src, out, JSON.stringify(meta)],
        {
          timeout: 30000,
          maxBuffer: 16 * 1024 * 1024,
          env: { ...process.env, MALLOC_ARENA_MAX: '2' },
        },
        (err, _stdout, stderr) => {
          try {
            if (err) {
              const detail = String(stderr || err.message || 'worker gagal').trim().slice(-200)
              return reject(new Error(detail))
            }
            resolve(fs.readFileSync(out))
          } catch (readErr) {
            reject(readErr)
          } finally {
            rmFiles(src, out)
          }
        },
      )
    })

  return execOnce().catch((e) => {
    recordHeal('sticker-worker-retry', `Worker sticker gagal (${e.message}), mencoba ulang...`)
    return execOnce()
  })
}

async function make(c, type) {
  const media = await c.getMedia(['image', 'video', 'sticker'])
  if (!media) return c.reply(`Kirim atau balas gambar/video/gif dengan ${c.prefix}${c.command}\nUbah nama paket: ${c.prefix}${c.command} Pack|Author`)
  if (media.type === 'video' && media.seconds > 10) return c.reply('Video maksimal 10 detik.')
  const [pack, author] = c.text.split('|').map((s) => s.trim())
  const out = await runWorker('sticker', media.buffer, {
    pack: pack || config.sticker.pack,
    author: author || config.sticker.author,
    type,
    quality: config.sticker.quality,
  })
  await c.send({ sticker: out })
}

export default [
  {
    cmd: ['sticker', 's', 'stiker'],
    category: 'Sticker',
    desc: 'Ubah gambar/video/gif jadi sticker',
    usage: '[Pack|Author]',
    run: (c) => make(c, 'FULL'),
  },
  {
    cmd: ['stickercrop', 'sc', 'scrop'],
    category: 'Sticker',
    desc: 'Sticker dengan potongan persegi',
    usage: '[Pack|Author]',
    run: (c) => make(c, 'CROPPED'),
  },
  {
    cmd: ['stickercircle', 'sbulat'],
    category: 'Sticker',
    desc: 'Sticker berbentuk bulat',
    usage: '[Pack|Author]',
    run: (c) => make(c, 'CIRCLE'),
  },
  {
    cmd: ['take', 'wm'],
    category: 'Sticker',
    desc: 'Ganti nama paket sticker (balas sticker)',
    usage: 'Pack|Author',
    async run(c) {
      const media = await c.getMedia(['sticker'])
      if (!media) return c.reply(`Balas sticker dengan ${c.prefix}take Pack|Author`)
      const [pack, author] = c.text.split('|').map((s) => s.trim())
      const out = await runWorker('sticker', media.buffer, {
        pack: pack || config.sticker.pack,
        author: author || c.pushName,
        type: 'FULL',
        quality: config.sticker.quality,
      })
      await c.send({ sticker: out })
    },
  },
  {
    cmd: ['toimg', 'toimage'],
    category: 'Sticker',
    desc: 'Ubah sticker jadi gambar',
    async run(c) {
      const media = await c.getMedia(['sticker'])
      if (!media) return c.reply(`Balas sticker dengan ${c.prefix}toimg`)
      const out = await runWorker('toimg', media.buffer)
      await c.send({ image: out, caption: '✅ Selesai' })
    },
  },
  {
    cmd: ['tovideo', 'tovid', 'tomp4'],
    category: 'Sticker',
    desc: 'Ubah sticker atau sticker audio menjadi video MP4',
    async run(c) {
      const media = await c.getMedia(['sticker'])
      if (!media) return c.reply(`Balas sticker (atau sticker audio) dengan ${c.prefix}tovideo`)
      await c.react('⏳')

      // WhatsApp strips stickerMessage.audioMessage inside quotedMessage; recover the full original from message store.
      const storedMsg = c.quoted?.key ? getStoredMessage(c.quoted.key, c.subbotNumber || 'main') : null
      const storedContent = storedMsg ? unwrapMessage(storedMsg).content : null
      const embeddedAudio =
        media.node?.audioMessage ||
        storedContent?.stickerMessage?.audioMessage ||
        storedContent?.audioMessage ||
        c.quoted?.content?.audioMessage ||
        c.quoted?.message?.audioStickerMessage?.message?.stickerMessage?.audioMessage ||
        c.quoted?.message?.audioStickerMessage?.audioMessage ||
        null

      let audioBuffer = null
      if (embeddedAudio && embeddedAudio.mediaKey && (embeddedAudio.url || embeddedAudio.directPath)) {
        try {
          const dl = await downloadMediaBuffer(c.rawSock || c.sock, {
            key: c.quoted?.key || c.m.key,
            message: { audioMessage: embeddedAudio },
          })
          if (dl?.buffer?.length) audioBuffer = dl.buffer
        } catch (e) {
          log('tovideo audio download gagal:', e?.message || e)
        }
      }
      const mp4 = await stickerToVideoBuffer(media.buffer, audioBuffer)
      await c.send({
        video: mp4,
        mimetype: 'video/mp4',
        caption: audioBuffer
          ? '🎬 Sticker audio berhasil diubah menjadi video.'
          : '🎬 Sticker berhasil diubah menjadi video (tanpa trek audio).',
      })
      await c.react('✅')
    },
  },
  {
    cmd: ['brat', 'bratimg', 'bratgambar', 'stikerteks'],
    category: 'Sticker',
    desc: 'Buat sticker teks bergaya brat (putih klasik)',
    usage: '<teks>',
    async run(c) {
      const text = (c.text || c.quoted?.text || '').trim()
      if (!text) return c.reply(`Contoh: ${c.prefix}brat lagi santai`)
      await c.react('⏳')
      const { buffer } = await generateBratImage(text, { bg: '#ffffff' })
      await c.send({ sticker: buffer })
      await c.react('✅')
    },
  },
  {
    cmd: ['bratgreen', 'brathijau'],
    category: 'Sticker',
    desc: 'Buat sticker teks bergaya brat hijau neon',
    usage: '<teks>',
    async run(c) {
      const text = (c.text || c.quoted?.text || '').trim()
      if (!text) return c.reply(`Contoh: ${c.prefix}bratgreen lagi santai`)
      await c.react('⏳')
      const { buffer } = await generateBratImage(text, { bg: '#8ace00', useApi: false })
      await c.send({ sticker: buffer })
      await c.react('✅')
    },
  },
  {
    cmd: ['bratvid', 'bratvideo', 'bratgif'],
    category: 'Sticker',
    desc: 'Buat sticker brat animasi kata per kata',
    usage: '<teks>',
    async run(c) {
      const text = (c.text || c.quoted?.text || '').trim()
      if (!text) return c.reply(`Contoh: ${c.prefix}bratvid halo semuanya apa kabar`)
      await c.react('⏳')
      const { buffer } = await generateBratVideo(text, { bg: '#ffffff', format: 'webp' })
      await c.send({ sticker: buffer })
      await c.react('✅')
    },
  },
  {
    cmd: ['saudio', 'svid', 'svideo', 'stikervideo', 'soundsticker', 'stikersuara'],
    category: 'Sticker',
    desc: 'Buat sticker video bersuara (balas video langsung, atau gambar/stiker + link audio/balas audio)',
    usage: '[url_audio]',
    async run(c) {
      const audioUrl = findUrl(c.text)
      const quotedAudio = c.quoted?.media?.type === 'audio' ? await c.getMedia(['audio']).catch(() => null) : null
      const ownMedia = c.media && ['video', 'image', 'sticker'].includes(c.media.type)
        ? await c.getMedia(['video', 'image', 'sticker'])
        : null
      const stickerMedia = (quotedAudio && ownMedia) ? ownMedia : await c.getMedia(['video', 'image', 'sticker'])

      if (!stickerMedia) {
        return c.reply(
          `Kirim atau balas *video* (langsung jadi stiker video bersuara!), atau balas gambar/stiker dengan URL audio:\n` +
            `• ${c.prefix}svid (balas video)\n` +
            `• ${c.prefix}saudio <url_audio>`,
        )
      }
      if (!audioUrl && !quotedAudio && stickerMedia.type !== 'video') {
        return c.reply(`Untuk gambar/stiker, sertakan URL audio atau balas VN/audio sambil kirim gambar.\nContoh: ${c.prefix}saudio https://example.com/sound.mp3\nAtau balas *video* langsung dengan ${c.prefix}svid`)
      }
      if (stickerMedia.type === 'video' && stickerMedia.seconds > 12) {
        return c.reply('Video untuk stiker maksimal 12 detik.')
      }

      await c.react('⏳')
      let stickerWebpBuffer
      if (stickerMedia.type === 'video') {
        const vSrc = tmpFile('mp4')
        const vOut = tmpFile('webp')
        try {
          fs.writeFileSync(vSrc, stickerMedia.buffer)
          await ff([
            '-i', vSrc,
            '-vf', 'fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
            '-vcodec', 'libwebp', '-lossless', '0', '-compression_level', '4', '-q:v', '42', '-loop', '0', '-an', '-t', '8',
            vOut,
          ])
          stickerWebpBuffer = fs.readFileSync(vOut)
        } finally {
          rmFiles(vSrc, vOut)
        }
      } else {
        stickerWebpBuffer = await runWorker('sticker', stickerMedia.buffer, {
          pack: config.sticker.pack || 'FATX Sound Sticker',
          author: config.sticker.author || 'ᯓ𝑭𝒂𝒕𝒛𝒓𝒆𝒂𝒍 (⩇⩇:⩇⩇)',
          type: 'FULL',
          quality: config.sticker.quality,
        })
      }
      if (!stickerWebpBuffer || !Buffer.isBuffer(stickerWebpBuffer) || !stickerWebpBuffer.length) {
        return c.reply('❌ Gagal memproses format WebP stiker!')
      }

      let rawAudioBuffer = quotedAudio?.buffer || null
      let dlDir = null
      if (!rawAudioBuffer && audioUrl) {
        try {
          rawAudioBuffer = await getBuffer(audioUrl)
        } catch {}
      } else if (!rawAudioBuffer) {
        rawAudioBuffer = stickerMedia.buffer
      }

      const toOpus = async (buf, ext = 'aud') => {
        const src = tmpFile(ext)
        const out = tmpFile('ogg')
        try {
          fs.writeFileSync(src, buf)
          await ff(['-i', src, '-vn', '-t', '28', '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1', '-f', 'ogg', out])
          return fs.readFileSync(out)
        } finally {
          rmFiles(src, out)
        }
      }

      let opusAudioBuffer = null
      if (rawAudioBuffer?.length) {
        try {
          opusAudioBuffer = await toOpus(rawAudioBuffer, audioUrl ? 'aud' : 'mp4')
        } catch (e) {
          if (!audioUrl && !quotedAudio) {
            await c.send({ sticker: stickerWebpBuffer })
            return c.reply('⚠️ Video tidak memiliki trek audio, dikirim sebagai stiker bergerak.')
          }
        }
      }

      if (!opusAudioBuffer && audioUrl) {
        try {
          const res = await fetchMedia(audioUrl, { audio: true })
          dlDir = res.dir
          if (res.files[0]) opusAudioBuffer = await toOpus(fs.readFileSync(res.files[0]), 'mp3')
        } finally {
          if (dlDir) rmDir(dlDir)
        }
      }

      if (!opusAudioBuffer || !opusAudioBuffer.length) {
        return c.reply('❌ Gagal mengambil atau mengonversi audio!')
      }

      await c.send({ sticker: stickerWebpBuffer, sound: opusAudioBuffer })
      await c.react('✅')
    },
  },
  {
    cmd: ['qc', 'fakechat', 'quotly'],
    category: 'Sticker',
    desc: 'Buat sticker gelembung chat WhatsApp asli (dengan PP & nama pengirim)',
    usage: '<teks>',
    async run(c) {
      const text = c.text || c.quoted?.text
      if (!text) return c.reply(`Contoh: ${c.prefix}qc halo guys! (atau balas pesan)`)
      const rawTarget = c.quoted?.sender || c.sender.pn || c.sender.id
      const sock = c.rawSock || c.sock
      const resolved = await resolveToPn(sock, rawTarget, { meta: c.meta })
      const targetJid = resolved.pn || resolved.lid || rawTarget
      let name = c.pushName
      if (c.quoted) {
        const part = c.meta?.participants?.find((p) => p.id === c.quoted.sender || p.lid === c.quoted.sender || p.phoneNumber === targetJid)
        name = part?.notify || part?.name || (resolved.number ? `+${resolved.number}` : `LID:${resolved.lidId || num(targetJid)}`)
      }
      let ppBuf = null
      if (targetJid) {
        const ppUrl = await sock.profilePictureUrl?.(targetJid, 'image').catch(() => null)
        if (ppUrl) ppBuf = await getBuffer(ppUrl).catch(() => null)
      }
      const time = new Date().toLocaleTimeString('id-ID', { timeZone: config.bot.timezone, hour: '2-digit', minute: '2-digit' }).replace('.', ':')
      const out = await runWorker('qc', ppBuf, { text, name, time, pack: config.sticker.pack, author: config.sticker.author })
      await c.send({ sticker: out })
    },
  },
  {
    cmd: ['smeme', 'meme'],
    category: 'Sticker',
    desc: 'Tambah teks meme atas|bawah pada gambar/sticker',
    usage: 'atas|bawah',
    async run(c) {
      const media = await c.getMedia(['image', 'sticker'])
      if (!media || !c.text) return c.reply(`Balas gambar/stiker dengan ${c.prefix}smeme teks atas|teks bawah`)
      const [top, bottom] = c.text.split('|').map((s) => s.trim())
      const out = await runWorker('smeme', media.buffer, { top: top || '', bottom: bottom || '', pack: config.sticker.pack, author: config.sticker.author })
      await c.send({ sticker: out })
    },
  },
]
