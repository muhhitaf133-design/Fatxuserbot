import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getActiveSock } from '../lib/handler.js'
import { getBuffer, getJson, getText, log, translateText } from '../lib/utils.js'

const T = { category: 'Tools' }

export default [
  {
    ...T, cmd: ['calc', 'hitung', 'kalkulator'], desc: 'Kalkulator', usage: '<2+2*3>',
    run(c) {
      const expr = c.text.replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/\^/g, '**').replace(/,/g, '.')
      if (!expr || !/^[0-9+\-*/%().\s]+$/.test(expr)) return c.reply(`Contoh: ${c.prefix}calc (12+8)*3/2`)
      let r
      try {
        r = Function(`"use strict";return (${expr})`)()
      } catch {
        return c.reply('Ekspresi tidak valid.')
      }
      if (typeof r !== 'number' || !Number.isFinite(r)) return c.reply('Hasil tidak valid.')
      return c.reply(`🧮 ${c.text} = *${+r.toFixed(10)}*`)
    },
  },
  {
    ...T, cmd: ['qr', 'qrcode'], desc: 'Buat QR code dari teks/link', usage: '<teks>',
    async run(c) {
      const text = c.text || c.quoted?.text
      if (!text) return c.reply(`Contoh: ${c.prefix}qr https://example.com`)
      const QR = (await import('qrcode')).default
      await c.send({ image: await QR.toBuffer(text, { width: 600, margin: 2 }), caption: '✅ QR code siap' })
    },
  },
  {
    ...T, cmd: ['cuaca', 'weather'], desc: 'Cuaca suatu kota', usage: '<kota>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}cuaca Makassar`)
      const j = await getJson(`https://wttr.in/${encodeURIComponent(c.text)}?format=j1&lang=id`)
      const now = j.current_condition?.[0]
      if (!now) return c.reply('Kota tidak ditemukan.')
      const area = j.nearest_area?.[0]
      const desc = now.lang_id?.[0]?.value || now.weatherDesc?.[0]?.value
      const days = (j.weather || []).slice(0, 3).map((d) => `• ${d.date}: ${d.mintempC}°–${d.maxtempC}°C`).join('\n')
      return c.reply(
        `🌤️ *Cuaca ${area?.areaName?.[0]?.value || c.text}, ${area?.country?.[0]?.value || ''}*\n\n${desc}\n🌡️ ${now.temp_C}°C (terasa ${now.FeelsLikeC}°C)\n💧 Kelembapan ${now.humidity}%\n💨 Angin ${now.windspeedKmph} km/j\n\n📅 *Perkiraan*\n${days}`,
      )
    },
  },
  {
    ...T, cmd: ['translate', 'tr', 'terjemah'], desc: 'Terjemahkan teks', usage: '<kode bahasa> <teks>',
    async run(c) {
      const first = c.args[0]
      const lang = /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(first || '') ? first : 'id'
      const text = (lang === first ? c.args.slice(1).join(' ') : c.text) || c.quoted?.text
      if (!text) return c.reply(`Contoh: ${c.prefix}tr en selamat pagi\nBalas pesan: ${c.prefix}tr id`)
      const res = await translateText(text, lang)
      return c.reply(`🌐 *Terjemahan (${res.from} → ${lang})*\n\n${res.text}`)
    },
  },
  {
    ...T, cmd: ['tts', 'suara'], desc: 'Ubah teks jadi suara', usage: '[kode bahasa] <teks>',
    async run(c) {
      const first = c.args[0]
      const lang = /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(first || '') ? first : 'id'
      const text = ((lang === first ? c.args.slice(1).join(' ') : c.text) || c.quoted?.text || '').slice(0, 200)
      if (!text) return c.reply(`Contoh: ${c.prefix}tts id halo apa kabar`)
      const audio = await getBuffer(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(text)}`)
      await c.send({ audio, mimetype: 'audio/mpeg' })
    },
  },
  {
    ...T, cmd: ['wiki', 'wikipedia'], desc: 'Ringkasan dari Wikipedia', usage: '<topik>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}wiki Candi Borobudur`)
      const s = await getJson(`https://id.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(c.text)}&limit=1&format=json`)
      const title = s[1]?.[0]
      if (!title) return c.reply('Artikel tidak ditemukan.')
      const j = await getJson(`https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
      return c.reply(`📖 *${j.title}*\n\n${j.extract}\n\n🔗 ${j.content_urls?.mobile?.page || ''}`)
    },
  },
  {
    ...T, cmd: ['shortlink', 'short', 'tinyurl'], desc: 'Persingkat link', usage: '<link>',
    async run(c) {
      const url = c.text.match(/https?:\/\/\S+/)?.[0]
      if (!url) return c.reply(`Contoh: ${c.prefix}shortlink https://example.com/halaman-panjang`)
      return c.reply(`🔗 ${(await getText(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`)).trim()}`)
    },
  },
  {
    ...T, cmd: ['ssweb', 'screenshot'], desc: 'Screenshot halaman web', usage: '<link>',
    async run(c) {
      const url = c.text.match(/https?:\/\/\S+/)?.[0]
      if (!url) return c.reply(`Contoh: ${c.prefix}ssweb https://example.com`)
      await c.send({ image: { url: `https://image.thum.io/get/width/1280/crop/720/${url}` }, caption: `🖥️ ${url}` })
    },
  },
  {
    ...T, cmd: ['ocr', 'bacatulisan'], desc: 'Baca teks dari gambar', usage: '(kirim/balas gambar)',
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply(`Kirim atau balas gambar dengan ${c.prefix}ocr`)
      await c.react('⏳')
      const cachePath = path.join(os.tmpdir(), 'fatx-tess')
      fs.mkdirSync(cachePath, { recursive: true })
      const { createWorker } = await import('tesseract.js')
      const worker = await createWorker('ind+eng', 1, { cachePath })
      try {
        const { data } = await Promise.race([
          worker.recognize(media.buffer),
          new Promise((_, rej) => setTimeout(() => rej(new Error('OCR terlalu lama (timeout).')), 45000)),
        ])
        return c.reply(data.text.trim() ? `📝 *Hasil OCR*\n\n${data.text.trim()}` : 'Tidak ada teks yang terbaca.')
      } finally {
        await worker.terminate().catch(() => {})
      }
    },
  },
  {
    ...T, cmd: ['readmore', 'selengkapnya'], desc: 'Buat teks "Baca selengkapnya"', usage: '<teks awal>|<teks tersembunyi>',
    run(c) {
      const [a, b] = c.text.split('|')
      if (!a || !b) return c.reply(`Contoh: ${c.prefix}readmore Judul|Isi yang tersembunyi`)
      return c.reply(a.trim() + '‎'.repeat(4001) + '\n' + b.trim())
    },
  },
  {
    ...T, cmd: ['base64'], desc: 'Encode / decode Base64', usage: '<enc|dec> <teks>',
    run(c) {
      const mode = (c.args[0] || '').toLowerCase()
      const text = c.args.slice(1).join(' ') || c.quoted?.text
      if (!['enc', 'dec'].includes(mode) || !text) return c.reply(`Contoh: ${c.prefix}base64 enc halo\n${c.prefix}base64 dec aGFsbw==`)
      return c.reply(mode === 'enc' ? Buffer.from(text).toString('base64') : Buffer.from(text, 'base64').toString('utf8'))
    },
  },
  {
    ...T, cmd: ['hash'], desc: 'Buat hash MD5, SHA-1, dan SHA-256 dari teks', usage: '<teks>',
    run(c) {
      const text = c.text || c.quoted?.text
      if (!text) return c.reply(`Contoh: ${c.prefix}hash halo dunia`)
      const h = (alg) => crypto.createHash(alg).update(text).digest('hex')
      return c.reply(`🔐 *Hash*\n\n• MD5: \`${h('md5')}\`\n• SHA1: \`${h('sha1')}\`\n• SHA256: \`${h('sha256')}\``)
    },
  },
  {
    ...T, cmd: ['remind', 'ingatkan', 'pengingat'], desc: 'Buat pengingat sederhana (menit)', usage: '<menit> <pesan>',
    async run(c) {
      const mins = parseFloat(c.args[0])
      const msg = c.args.slice(1).join(' ').trim() || c.quoted?.text
      if (!Number.isFinite(mins) || mins <= 0 || mins > 1440 || !msg) {
        return c.reply(`Contoh: ${c.prefix}remind 10 Matikan kompor (maks 1440 menit / 24 jam)`)
      }
      const target = c.sender.pn || c.sender.id
      const botKey = c.subbotNumber || 'main'
      const chatJid = c.jid
      const fallbackSock = c.rawSock || c.sock
      setTimeout(() => {
        const liveSock = getActiveSock(botKey) || fallbackSock
        liveSock.sendMessage(chatJid, { text: `⏰ *Pengingat untuk @${target.split('@')[0]}*\n\n${msg}`, mentions: [target] }).catch((e) => log('remind gagal:', e.message))
      }, Math.round(mins * 60000)).unref()
      return c.reply(`⏰ Siap! Pengingat disetel untuk *${mins} menit* lagi.`)
    },
  },
  {
    ...T, cmd: ['password', 'sandi', 'pass'], desc: 'Buat kata sandi acak', usage: '[panjang]',
    run(c) {
      const n = Math.min(64, Math.max(6, parseInt(c.args[0]) || 16))
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?'
      const pw = Array.from(crypto.randomBytes(n), (b) => chars[b % chars.length]).join('')
      return c.reply(`🔐 ${pw}\n\n_Simpan di tempat aman. Pesan ini tidak disimpan bot._`)
    },
  },
  {
    ...T, cmd: ['diskon', 'discount'], desc: 'Hitung harga setelah diskon', usage: '<harga> <persen>',
    run(c) {
      const price = parseFloat(String(c.args[0] || '').replace(/[.,](?=\d{3})/g, ''))
      const pct = parseFloat(c.args[1])
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(pct) || pct < 0 || pct > 100) {
        return c.reply(`Contoh: ${c.prefix}diskon 150000 20 (diskon 0–100%)`)
      }
      const cut = (price * pct) / 100
      const f = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID')
      return c.reply(`🏷️ Harga normal: ${f(price)}\n✂️ Diskon ${pct}%: -${f(cut)}\n💰 *Bayar: ${f(price - cut)}*`)
    },
  },
]
