import fs from 'node:fs'
import { ff } from '../lib/media.js'
import { rmFiles, tmpFile } from '../lib/utils.js'

const AUDIO_FX = [
  ['bass', 'Tambahkan efek bass boost pada audio', 'bass=g=12,dynaudnorm'],
  ['nightcore', 'Efek nightcore (cepat + pitch tinggi)', 'aresample=48000,asetrate=48000*1.25,aresample=48000,atempo=1.0'],
  ['slow', 'Perlambat tempo audio (slowed)', 'atempo=0.8'],
  ['fast', 'Percepat tempo audio', 'atempo=1.35'],
  ['chipmunk', 'Suara chipmunk (pitch tinggi)', 'aresample=48000,asetrate=48000*1.5,aresample=48000,atempo=0.72'],
  ['deep', 'Suara berat / deep voice', 'aresample=48000,asetrate=48000*0.75,aresample=48000,atempo=1.25'],
  ['robot', 'Efek suara robot', 'afftfilt=real=\'hypot(re,im)*sin(0)\':imag=\'hypot(re,im)*cos(0)\':win_size=512:overlap=0.75'],
  ['echo', 'Tambahkan efek gema / echo', 'aecho=0.8:0.88:60:0.4'],
  ['reverseaud', 'Putar balik audio (reverse)', 'areverse'],
  ['earrape', 'Efek volume ekstrem pada audio', 'acrusher=.1:1:64:0:log,volume=3'],
  ['smooth', 'Haluskan audio (compressor + EQ)', 'acompressor,equalizer=f=1000:width_type=h:width=200:g=3'],
  ['tremolo', 'Efek getar / tremolo pada audio', 'tremolo=f=8:d=0.7'],
]

const IMG_FX = [
  ['mirror', 'Balik gambar secara horizontal (cermin)', (s) => s.flop()],
  ['flipimg', 'Balik gambar secara vertikal', (s) => s.flip()],
  ['rotate90', 'Putar gambar 90 derajat', (s) => s.rotate(90)],
  ['rotate180', 'Putar gambar 180 derajat', (s) => s.rotate(180)],
  ['rotate270', 'Putar gambar 270 derajat', (s) => s.rotate(270)],
  ['sharpen', 'Tajamkan detail gambar', (s) => s.sharpen({ sigma: 2.5 })],
  ['bright', 'Cerahkan gambar', (s) => s.modulate({ brightness: 1.35 })],
  ['dark', 'Gelapkan gambar', (s) => s.modulate({ brightness: 0.65 })],
  ['saturate', 'Tingkatkan saturasi warna gambar', (s) => s.modulate({ saturation: 1.8 })],
]

export default [
  ...AUDIO_FX.map(([name, desc, filter]) => ({
    cmd: [name],
    category: 'Media',
    desc,
    async run(c) {
      const media = await c.getMedia(['audio', 'video'])
      if (!media) return c.reply(`Balas audio/video dengan ${c.prefix}${name}`)
      const src = tmpFile('bin')
      const out = tmpFile('mp3')
      try {
        fs.writeFileSync(src, media.buffer)
        await ff(['-i', src, '-vn', '-af', filter, '-c:a', 'libmp3lame', '-q:a', '4', out])
        await c.send({ audio: { url: out }, mimetype: 'audio/mpeg' })
      } finally {
        rmFiles(src, out)
      }
    },
  })),
  ...IMG_FX.map(([name, desc, fn]) => ({
    cmd: [name],
    category: 'Media',
    desc,
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply(`Kirim atau balas gambar dengan ${c.prefix}${name}`)
      const sharp = (await import('sharp')).default
      const out = await fn(sharp(media.buffer)).jpeg({ quality: 90 }).toBuffer()
      await c.send({ image: out, caption: `✅ Efek *${name}* selesai` })
    },
  })),
]
