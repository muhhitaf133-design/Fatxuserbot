// Generator kartu testimoni transaksi (sharp SVG) + kirim langsung ke WhatsApp Channel.
import config from '../config.js'
import { resolveChannel } from '../lib/channelReact.js'
import { isNewsletterJid } from '../lib/newsletter.js'
import { currentSettings } from '../lib/store.js'
import { parsePrice } from './sales.js'

const O = { category: 'Jualan', owner: true }
const CH_LINK_RE = /^https?:\/\/(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]{15,40})(?:\/\d+)?\/?(?:\?\S*)?$/i

const esc = (s) =>
  String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

function wrapLines(text, maxChars, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) {
      lines.push(line)
      line = w
    } else {
      line = (line + ' ' + w).trim()
    }
  }
  if (line) lines.push(line)
  return lines.slice(0, maxLines)
}

function formatPriceText(raw) {
  const s = String(raw || '').trim()
  if (!s) return '-'
  const parsed = parsePrice(s)
  if (Number.isFinite(parsed) && parsed > 0) {
    const cur = (currentSettings().get('shop') || {}).currency ?? config.sales?.currency ?? 'Rp'
    return `${cur} ${Math.round(parsed).toLocaleString('id-ID')}`
  }
  return s.slice(0, 28)
}

async function renderTestiCard({ storeName, buyer, item, priceText, note, dateText, proofBuffer }) {
  const sharp = (await import('sharp')).default
  const hasProof = Boolean(proofBuffer && Buffer.isBuffer(proofBuffer) && proofBuffer.length > 0)
  const W = 1080
  const H = 640
  const leftW = hasProof ? 640 : 980
  const noteLines = wrapLines(note || 'Transaksi cepat, amanah, dan terpercaya!', hasProof ? 34 : 56, 4)
  const itemLines = wrapLines(item || '-', hasProof ? 28 : 48, 2)

  const itemSvg = itemLines
    .map(
      (l, i) =>
        `<text x="72" y="${258 + i * 38}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="30" fill="#f8fafc">${esc(l)}</text>`,
    )
    .join('')

  const noteStartY = 432
  const noteSvg = noteLines
    .map(
      (l, i) =>
        `<text x="72" y="${noteStartY + i * 30}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="500" font-size="22" fill="#cbd5e1">${esc(l)}</text>`,
    )
    .join('')

  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${W}" height="${H}" fill="#0b1120"/>
  <rect x="28" y="28" width="${W - 56}" height="${H - 56}" rx="28" fill="#111827" stroke="#1e293b" stroke-width="2"/>
  <rect x="28" y="28" width="${W - 56}" height="10" rx="5" fill="#10b981"/>

  <rect x="72" y="72" width="236" height="36" rx="18" fill="#064e3b" stroke="#10b981" stroke-width="1.5"/>
  <text x="190" y="96" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="14" fill="#34d399" letter-spacing="1.6">TESTIMONI TERVERIFIKASI</text>

  <text x="72" y="156" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="34" fill="#ffffff">${esc(storeName.slice(0, 28))}</text>
  <text x="72" y="190" font-family="DejaVu Sans, Arial, sans-serif" font-weight="500" font-size="18" fill="#94a3b8">${esc(dateText)}</text>

  <rect x="72" y="210" width="${leftW - 44}" height="1" fill="#1f2937"/>
  ${itemSvg}

  <text x="72" y="346" font-family="DejaVu Sans, Arial, sans-serif" font-weight="600" font-size="18" fill="#94a3b8">Pembeli: <tspan fill="#e2e8f0" font-weight="700">${esc(buyer.slice(0, 26))}</tspan></text>
  <text x="72" y="382" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="26" fill="#22c55e">${esc(priceText)}</text>

  <rect x="72" y="400" width="${leftW - 44}" height="1" fill="#1f2937"/>
  ${noteSvg}

  <text x="72" y="576" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="20" fill="#fbbf24">★★★★★  <tspan fill="#64748b" font-size="16" font-weight="500">${esc(config.bot?.name || 'FATX')} • ${esc(config.bot?.developerLink || '')}</tspan></text>
  ${hasProof ? '<rect x="694" y="76" width="320" height="488" rx="20" fill="#0f172a" stroke="#334155" stroke-width="2"/>' : ''}
</svg>`

  const composites = []
  if (hasProof) {
    try {
      const mask = Buffer.from('<svg width="304" height="472"><rect width="304" height="472" rx="16" ry="16"/></svg>')
      const proof = await sharp(proofBuffer)
        .rotate()
        .resize(304, 472, { fit: 'cover' })
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer()
      composites.push({ input: proof, left: 702, top: 84 })
    } catch {}
  }

  let img = sharp(Buffer.from(svg))
  if (composites.length) img = img.composite(composites)
  return img.jpeg({ quality: 92 }).toBuffer()
}

async function resolveChannelInput(c, raw) {
  const s = String(raw || '').trim()
  if (isNewsletterJid(s)) return { jid: s, name: `Channel ${s.split('@')[0]}`, url: '' }
  const m = CH_LINK_RE.exec(s)
  if (!m) return null
  const info = await resolveChannel(c.rawSock?.channelApi, m[1], c.rawSock?.ws)
  return info ? { ...info, url: `https://whatsapp.com/channel/${m[1]}` } : null
}

async function handleTestiCard(c, forceSendChannel = false) {
  const rawParts = c.text.split('|').map((s) => s.trim())
  let sendToChannel = forceSendChannel
  if (!sendToChannel && rawParts.length > 1 && ['ch', 'channel', 'saluran'].includes(rawParts[rawParts.length - 1].toLowerCase())) {
    sendToChannel = true
    rawParts.pop()
  }

  const [buyer, item, rawPrice, ...noteRest] = rawParts
  if (!buyer || !item) {
    return c.reply(
      `🧾 *GENERATOR KARTU TESTIMONI*\n\n` +
        `Format:\n` +
        `• Buat kartu: ${c.prefix}testicard Pembeli | Produk | Harga | Testimoni\n` +
        `• Langsung kirim ke Channel: ${c.prefix}testich Pembeli | Produk | Harga | Testimoni\n` +
        `_(Bisa sambil kirim/balas foto bukti transfer)_\n\n` +
        `Atur Channel tujuan dulu:\n${c.prefix}settestich <link_channel atau 120363xxx@newsletter>`,
    )
  }

  const chCfg = c.settings.get('testiChannel')
  if (sendToChannel && !chCfg?.jid) {
    return c.reply(`❌ Channel testimoni belum diatur.\nAtur dulu dengan: ${c.prefix}settestich <link_channel atau jid@newsletter>`)
  }
  if (sendToChannel && typeof c.rawSock?.channelApi?.send !== 'function') {
    return c.reply('❌ Socket saat ini tidak mendukung pengiriman langsung ke Channel WhatsApp.')
  }

  await c.react('⏳')
  const shop = c.settings.get('shop') || {}
  const storeName = shop.storeName || config.sales?.storeName || config.bot?.name || 'Toko FATX'
  const priceText = formatPriceText(rawPrice)
  const note = noteRest.join(' | ').trim() || 'Terima kasih sudah order! Transaksi amanah & proses cepat.'
  const dateText = new Date().toLocaleString('id-ID', {
    timeZone: config.bot?.timezone || 'Asia/Makassar',
    dateStyle: 'medium',
    timeStyle: 'short',
  })

  const media = await c.getMedia(['image']).catch(() => null)
  const cardBuf = await renderTestiCard({
    storeName,
    buyer,
    item,
    priceText,
    note,
    dateText,
    proofBuffer: media?.buffer || null,
  })

  const contactDigits = String(shop.contact || config.sales?.contact || config.owner?.[0]?.number || '').replace(/\D/g, '')
  const fallbackUrl = contactDigits ? `https://wa.me/${contactDigits}` : `https://${config.bot?.developerLink || 't.me/fatzreal'}`
  const sourceUrl = chCfg?.url || shop.website || fallbackUrl

  const caption =
    `┏━━━『 ✅ *TESTIMONI TERVERIFIKASI* 』━━━\n` +
    `┃ 🏪 *${storeName.toUpperCase()}*\n` +
    `┃ 🗓️ \`${dateText}\`\n` +
    `┣━━━━━━━━━━━━━━━━━━━━━━━\n` +
    `┃ 👤 Pembeli : *${buyer}*\n` +
    `┃ 🛒 Produk  : *${item}*\n` +
    `┃ 💰 Nominal : *${priceText}*\n` +
    `┃ ⭐ Rating  : ★★★★★ (5/5)\n` +
    `┗━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `> _"${note}"_\n\n` +
    `✨ _Terima kasih sudah mempercayakan transaksi Anda kepada kami!_`

  const richContext = {
    externalAdReply: {
      title: `✅ Testimoni • ${storeName}`,
      body: `${buyer} — ${item} (${priceText})`,
      thumbnail: cardBuf,
      mediaType: 1,
      renderLargerThumbnail: false,
      sourceUrl,
      showAdAttribution: false,
    },
    ...(chCfg?.jid
      ? {
          forwardedNewsletterMessageInfo: {
            newsletterJid: chCfg.jid,
            newsletterName: chCfg.name || storeName,
            serverMessageId: -1,
          },
        }
      : {}),
  }

  if (sendToChannel) {
    try {
      try {
        await c.rawSock.channelApi.send(chCfg.jid, {
          image: cardBuf,
          caption,
          contextInfo: { externalAdReply: richContext.externalAdReply },
        })
      } catch {
        await c.rawSock.channelApi.send(chCfg.jid, { image: cardBuf, caption })
      }
      await c.react('✅')
      return c.send({
        image: cardBuf,
        caption: `✅ *Rich testimoni berhasil dipost ke Channel:* ${chCfg.name || chCfg.jid}\n\n${caption}`,
        contextInfo: richContext,
      })
    } catch (e) {
      await c.react('❌')
      await c.send({ image: cardBuf, caption, contextInfo: richContext })
      return c.reply(`⚠️ Kartu berhasil dibuat, tetapi gagal kirim ke Channel (${chCfg.jid}): ${e?.message || e}\nPastikan akun bot ini adalah *Admin* di Channel tersebut.`)
    }
  }

  await c.react('✅')
  return c.send({ image: cardBuf, caption, contextInfo: richContext })
}

export default [
  {
    ...O,
    cmd: ['settestich', 'setch', 'setchanneltesti'],
    desc: 'Atur Channel WhatsApp tujuan untuk pengiriman kartu testimoni otomatis',
    usage: '<link_channel|jid@newsletter|off>',
    async run(c) {
      const arg = c.text.trim()
      if (!arg) {
        const cur = c.settings.get('testiChannel')
        return c.reply(
          cur?.jid
            ? `📢 Channel testimoni saat ini:\n• Nama: *${cur.name || '-'}*\n• JID: \`${cur.jid}\`\n\nHapus: ${c.prefix}settestich off`
            : `Belum ada Channel testimoni.\nContoh:\n${c.prefix}settestich https://whatsapp.com/channel/0029VaXXXXXXXXXX\natau\n${c.prefix}settestich 120363XXXXXXXXXX@newsletter`,
        )
      }
      if (['off', 'hapus', 'reset', 'none'].includes(arg.toLowerCase())) {
        c.settings.set('testiChannel', null)
        return c.reply('🗑️ Channel testimoni dihapus.')
      }
      await c.react('⏳')
      let ch
      try {
        ch = await resolveChannelInput(c, arg)
      } catch (e) {
        return c.reply(`❌ Gagal membaca Channel: ${e.message}\nKamu juga bisa langsung masukkan JID format \`120363xxx@newsletter\`.`)
      }
      if (!ch?.jid) {
        return c.reply(`❌ Format tidak valid. Kirim link Channel WhatsApp atau JID \`120363xxx@newsletter\`.`)
      }
      c.settings.set('testiChannel', ch)
      await c.react('✅')
      return c.reply(
        `✅ Channel testimoni disimpan!\n• Nama: *${ch.name}*\n• JID: \`${ch.jid}\`\n\n` +
          `Pastikan akun bot ini adalah *Admin* di Channel tersebut agar bisa mengirim postingan.\n` +
          `Coba kirim: ${c.prefix}testich Budi | Panel 4GB | 15rb | Proses super cepat!`,
      )
    },
  },
  {
    ...O,
    cmd: ['testicard', 'kartutesti'],
    desc: 'Buat gambar kartu testimoni estetik (tambah "| ch" di akhir untuk kirim ke Channel)',
    usage: 'Pembeli | Produk | Harga | Testimoni [| ch]',
    run: (c) => handleTestiCard(c, false),
  },
  {
    ...O,
    cmd: ['testich', 'posttesti', 'kirimtesti'],
    desc: 'Buat kartu testimoni dan langsung kirim ke Channel WhatsApp',
    usage: 'Pembeli | Produk | Harga | Testimoni',
    run: (c) => handleTestiCard(c, true),
  },
]
