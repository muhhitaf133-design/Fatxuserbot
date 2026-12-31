// Fitur jualan: pembuat promosi, katalog produk, order, invoice, pembayaran.
import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { replyBanner } from '../lib/banners.js'
import { collection, productDir } from '../lib/db.js'
import { once } from '../lib/ai.js'
import { renderDynamicPayImage, saveQrisPayment } from '../lib/qris.js'
import { currentSettings } from '../lib/store.js'
import { num, sleep } from '../lib/utils.js'

// Pengaturan toko: nilai dari chat (.settoko/.setbayar) menang atas bawaan
const S = new Proxy({}, { get: (_, k) => (currentSettings().get('shop') || {})[k] ?? config.sales[k] })
const setShop = (k, v) => currentSettings().set('shop', { ...(currentSettings().get('shop') || {}), [k]: v })
const J = { category: 'Jualan' }
const OWN = { ...J, owner: true, mainOnly: true } // katalog/pesanan toko milik bot utama

const products = collection('products', { nextId: 1, items: [] })
const orders = collection('orders', { nextId: 1, items: [] })
const testi = collection('testi', { items: [] })

const rp = (n) => `${S.currency}${Math.round(n).toLocaleString('id-ID')}`
const waLink = () => `https://wa.me/${S.contact.replace(/\D/g, '')}`
const imgPath = (id) => path.join(productDir, `${id}.jpg`)

// "150rb", "1,5jt", "1.5jt", "150.000", "75k", "2m" -> angka
export function parsePrice(s) {
  s = String(s || '').toLowerCase().replace(/rp\.?|\s/g, '')
  const m = s.match(/^([\d.,]+)(rb|ribu|k|jt|juta|m)?$/)
  if (!m) return NaN
  const n = parseFloat(m[1].replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'))
  if (!Number.isFinite(n)) return NaN
  if (['rb', 'ribu', 'k'].includes(m[2])) return n * 1000
  if (['jt', 'juta', 'm'].includes(m[2])) return n * 1_000_000
  return n
}

// ------------------------------------------------------------- Template promo
const STYLES = {
  standar: (p) =>
    `🔥 *${p.name.toUpperCase()}* 🔥\n\n${p.desc ? p.desc + '\n\n' : ''}${priceLine(p)}\n✅ Ready & siap kirim\n✅ Respon cepat, amanah\n\n📲 *Pesan sekarang:*\n${p.contact}\n\n_${S.storeName} • ${S.tagline}_`,
  flash: (p) =>
    `⚡⚡ *FLASH SALE* ⚡⚡\n\n🛍️ *${p.name}*\n${p.desc ? p.desc + '\n' : ''}\n${priceLine(p)}\n⏰ Hanya hari ini / selama stok ada!\n🏃 Yang cepat yang dapat!\n\n📲 Order: ${p.contact}\n\n_${S.storeName}_`,
  elegan: (p) =>
    `✨ *${S.storeName}* ✨\n━━━━━━━━━━━━━━\n\n*${p.name}*\n${p.desc ? '_' + p.desc + '_\n' : ''}\n${priceLine(p)}\n\n━━━━━━━━━━━━━━\nPemesanan & informasi:\n${p.contact}\n🕒 ${S.hours}`,
  minimal: (p) => `*${p.name}*\n${p.desc ? p.desc + '\n' : ''}${priceLine(p)}\nOrder: ${p.contact}`,
  gajian: (p) =>
    `💸 *PROMO GAJIAN* 💸\nSaatnya self reward!\n\n🎁 *${p.name}*\n${p.desc ? p.desc + '\n' : ''}\n${priceLine(p)}\n🎉 Bonus untuk pembeli pertama hari ini\n\n📲 ${p.contact}\n\n_${S.storeName}_`,
}

function priceLine(p) {
  if (!p.price) return ''
  if (p.discount > 0) {
    const now = p.price * (1 - p.discount / 100)
    return `💰 ~${rp(p.price)}~ ➜ *${rp(now)}*\n🏷️ Diskon *${p.discount}%* (hemat ${rp(p.price - now)})\n`
  }
  return `💰 Harga: *${rp(p.price)}*\n`
}

export function buildPromo(style, p) {
  return (STYLES[style] || STYLES.standar)({ contact: waLink(), ...p })
}

async function sendPromo(c, style, p, imageBuffer) {
  const caption = buildPromo(style, p)
  if (imageBuffer) return c.send({ image: imageBuffer, caption })
  return c.send({ text: caption })
}

// ------------------------------------------------------------------- Helper
const findProduct = (id) => products.data.items.find((x) => x.id === Number(id))
const findOrder = (id) => orders.data.items.find((x) => x.id === Number(id))
const productCaption = (p, prefix = currentSettings().get('prefix')[0]) =>
  `🛍️ *${p.name}*  _(ID ${p.id})_\n💰 ${rp(p.price)}${p.discount ? ` • diskon ${p.discount}%` : ''}\n📦 Stok: ${p.stock ?? '∞'}\n\n${p.desc || ''}\n\nPesan: *${prefix}order ${p.id} 1*`
const owners = () => config.owner.map((o) => `${String(o.number).replace(/\D/g, '')}@s.whatsapp.net`)

function invoiceText(o) {
  return (
    `🧾 *INVOICE #${o.id}*\n${S.storeName}\n━━━━━━━━━━━━━━\n` +
    `📅 ${new Date(o.createdAt).toLocaleString('id-ID', { timeZone: config.bot.timezone })}\n` +
    `👤 Pembeli: ${o.buyerName || '+' + o.buyer}\n🛒 Produk: ${o.name}\n🔢 Jumlah: ${o.qty} x ${rp(o.price)}\n` +
    (o.note ? `📝 Catatan: ${o.note}\n` : '') +
    `💰 *Total: ${rp(o.total)}*\n📌 Status: *${(o.status || 'pending').toUpperCase()}*\n━━━━━━━━━━━━━━\n${paymentText()}`
  )
}

function paymentText() {
  const rows = S.payment.map((p) => `• *${p.method}*: ${p.number}${p.name ? ` (${p.name})` : ''}`)
  if (!rows.length) rows.push('Belum diatur. Hubungi admin.')
  return `💳 *Metode Pembayaran*\n${rows.join('\n')}\n${fs.existsSync(path.join(config.assetsDir, 'qris.jpg')) ? '• *QRIS*: ketik .qris\n' : ''}\n${S.note}`
}

export default [
  // -------------------------------------------------------- Pembuat promosi
  {
    ...J,
    nolabel: true,
    cmd: ['promo', 'buatpromo', 'promosi'],
    desc: 'Buat pesan promosi siap kirim (bisa dengan foto)',
    usage: '[gaya] Nama | Harga | Deskripsi | Diskon% | Kontak',
    async run(c) {
      let text = c.text
      let style = 'standar'
      const first = text.split(/\s+/)[0]?.toLowerCase()
      if (STYLES[first]) {
        style = first
        text = text.slice(first.length).trim()
      }
      const [name, price, desc, disc, contact] = text.split('|').map((s) => s.trim())
      if (!name) {
        return c.reply(
          `🛒 *Pembuat Promosi*\n\nFormat:\n${c.prefix}promo [gaya] Nama | Harga | Deskripsi | Diskon% | Kontak\n\n` +
            `Contoh:\n${c.prefix}promo flash Kopi Gayo 250gr | 85rb | Aroma kuat, roasting segar | 20\n\n` +
            `Gaya: ${Object.keys(STYLES).join(', ')}\nKirim foto produk dengan caption yang sama agar promo memakai foto.\n` +
            `Dari katalog: ${c.prefix}promokan <id produk> [gaya]\nPromo otomatis AI: ${c.prefix}promoai <deskripsi>`,
        )
      }
      const media = await c.getMedia(['image'])
      const p = { name, price: parsePrice(price) || 0, desc: desc || '', discount: parseFloat(disc) || 0 }
      if (contact) p.contact = /^\+?\d[\d\s-]{6,}$/.test(contact) ? `https://wa.me/${contact.replace(/\D/g, '')}` : contact
      await sendPromo(c, style, p, media?.buffer)
    },
  },
  {
    ...J,
    nolabel: true,
    cmd: ['promoai', 'copywriting', 'captionjual'],
    desc: 'Buat teks promosi dengan AI',
    usage: '<produk dan keunggulannya>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}promoai sepatu sneakers pria harga 250rb, bahan kuat, ready ukuran 39-44`)
      await c.react('✍️')
      const out = await once(
        `Kamu adalah copywriter penjualan untuk toko "${S.storeName}" di WhatsApp. Tulis satu pesan promosi berbahasa Indonesia yang menarik, jujur, ringkas (maks 900 karakter), memakai emoji secukupnya dan format WhatsApp (*tebal*). Jangan mengarang fakta, harga, atau diskon yang tidak diberikan. Tutup dengan ajakan memesan lewat ${waLink()}.`,
        c.text,
      )
      const media = await c.getMedia(['image'])
      if (media) await c.send({ image: media.buffer, caption: out })
      else await c.reply(out)
    },
  },

  // ---------------------------------------------------------------- Katalog
  {
    ...J,
    mainOnly: true,
    cmd: ['katalog', 'produk', 'etalase', 'shop'],
    desc: 'Lihat katalog produk atau detail satu produk',
    usage: '[id]',
    async run(c) {
      const id = parseInt(c.args[0])
      if (id) {
        const p = findProduct(id)
        if (!p) return c.reply('Produk tidak ditemukan.')
        return fs.existsSync(imgPath(p.id)) ? c.send({ image: { url: imgPath(p.id) }, caption: productCaption(p, c.prefix) }) : c.reply(productCaption(p, c.prefix))
      }
      const items = products.data.items
      if (!items.length) return c.reply(`Katalog masih kosong.\nOwner dapat menambah produk dengan ${c.prefix}addproduk`)
      const rows = items.map((p) => `*${p.id}.* ${p.name}\n   💰 ${rp(p.discount ? p.price * (1 - p.discount / 100) : p.price)}${p.discount ? ` _(diskon ${p.discount}%)_` : ''} • 📦 ${p.stock ?? '∞'}`)
      return c.reply(`🛍️ *KATALOG ${S.storeName.toUpperCase()}*\n${S.tagline}\n\n${rows.join('\n\n')}\n\nDetail: ${c.prefix}katalog <id>\nPesan: ${c.prefix}order <id> <jumlah>`)
    },
  },
  {
    ...OWN,
    cmd: ['addproduk', 'tambahproduk'],
    desc: 'Tambah produk ke katalog (boleh sertakan foto)',
    usage: 'Nama | Harga | Deskripsi | Stok | Diskon%',
    async run(c) {
      const [name, price, desc, stock, disc] = c.text.split('|').map((s) => s.trim())
      const pr = parsePrice(price)
      if (!name || !pr) return c.reply(`Contoh: ${c.prefix}addproduk Kopi Gayo 250gr | 85rb | Roasting segar | 20 | 10\nKirim foto dengan caption yang sama untuk menyertakan gambar.\nStok & diskon opsional.`)
      const p = { id: products.data.nextId++, name, price: pr, desc: desc || '', stock: stock ? parseInt(stock) : null, discount: parseFloat(disc) || 0 }
      products.data.items.push(p)
      products.save()
      const media = await c.getMedia(['image'])
      if (media) {
        const sharp = (await import('sharp')).default
        await sharp(media.buffer).rotate().resize(1080, 1080, { fit: 'inside' }).jpeg({ quality: 85 }).toFile(imgPath(p.id))
      }
      return c.reply(`✅ Produk ditambahkan\n\n${productCaption(p, c.prefix)}`)
    },
  },
  {
    ...OWN,
    cmd: ['delproduk', 'hapusproduk'],
    desc: 'Hapus produk dari katalog',
    usage: '<id>',
    run(c) {
      const p = findProduct(c.args[0])
      if (!p) return c.reply('Produk tidak ditemukan.')
      products.data.items = products.data.items.filter((x) => x.id !== p.id)
      products.save()
      try {
        fs.rmSync(imgPath(p.id), { force: true })
      } catch {}
      return c.reply(`🗑️ Produk *${p.name}* dihapus.`)
    },
  },
  {
    ...OWN,
    cmd: ['setstok', 'stok'],
    desc: 'Ubah stok produk (kosongkan angka = tak terbatas)',
    usage: '<id> <jumlah>',
    run(c) {
      const p = findProduct(c.args[0])
      if (!p) return c.reply(`Contoh: ${c.prefix}setstok 1 25`)
      p.stock = c.args[1] === undefined ? null : parseInt(c.args[1])
      products.save()
      return c.reply(`✅ Stok *${p.name}*: ${p.stock ?? 'tak terbatas'}`)
    },
  },
  {
    ...OWN,
    nolabel: true,
    cmd: ['promokan', 'promoproduk'],
    desc: 'Buat promosi dari produk katalog (dengan fotonya)',
    usage: '<id> [gaya]',
    async run(c) {
      const p = findProduct(c.args[0])
      if (!p) return c.reply(`Contoh: ${c.prefix}promokan 1 flash\nGaya: ${Object.keys(STYLES).join(', ')}`)
      const img = fs.existsSync(imgPath(p.id)) ? fs.readFileSync(imgPath(p.id)) : null
      await sendPromo(c, c.args[1]?.toLowerCase(), p, img)
    },
  },
  {
    ...OWN,
    nolabel: true,
    cmd: ['bcpromo', 'broadcastpromo'],
    desc: 'Kirim promosi produk ke semua grup (dengan jeda)',
    usage: '<id> [gaya]',
    async run(c) {
      const p = findProduct(c.args[0])
      if (!p) return c.reply(`Contoh: ${c.prefix}bcpromo 1 standar`)
      const caption = buildPromo(c.args[1]?.toLowerCase(), p)
      const img = fs.existsSync(imgPath(p.id)) ? fs.readFileSync(imgPath(p.id)) : null
      const groups = Object.keys(await c.sock.groupFetchAllParticipating()).slice(0, S.maxBroadcast)
      await c.reply(
        `📢 Mengirim promo *${p.name}* ke ${groups.length} grup, jeda ${S.broadcastDelayMs / 1000} detik per grup.\n` +
          `⚠️ Kirim berlebihan bisa membuat nomor dibatasi WhatsApp. Pakai seperlunya.`,
      )
      let ok = 0
      for (const g of groups) {
        await c.sock.sendMessage(g, img ? { image: img, caption } : { text: caption }).then(() => ok++).catch(() => {})
        await sleep(S.broadcastDelayMs)
      }
      return c.reply(`✅ Promo terkirim ke ${ok}/${groups.length} grup.`)
    },
  },

  // ------------------------------------------------------------ Order & nota
  {
    ...J,
    mainOnly: true,
    cmd: ['order', 'beli', 'pesan'],
    desc: 'Pesan produk dari katalog',
    usage: '<id produk> [jumlah] [catatan]',
    async run(c) {
      const p = findProduct(c.args[0])
      if (!p) return c.reply(`Contoh: ${c.prefix}order 1 2 warna hitam\nLihat produk: ${c.prefix}katalog`)
      let qty = parseInt(c.args[1])
      let noteStart = 2
      if (!qty || qty < 1) {
        qty = 1
        noteStart = 1
      }
      if (p.stock !== null && p.stock !== undefined && p.stock < qty) return c.reply(`Stok *${p.name}* tinggal ${p.stock}.`)
      const unit = p.discount ? Math.round(p.price * (1 - p.discount / 100)) : p.price
      const o = {
        id: orders.data.nextId++, productId: p.id, name: p.name, qty, price: unit, total: unit * qty,
        buyer: num(c.sender.pn || c.sender.id), buyerJid: c.sender.pn || c.sender.id, buyerName: c.pushName,
        note: c.args.slice(noteStart).join(' '), status: 'pending', createdAt: Date.now(),
      }
      if (p.stock !== null && p.stock !== undefined) p.stock -= qty
      orders.data.items.push(o)
      orders.save()
      products.save()
      await c.reply(`✅ Pesanan diterima!\n\n${invoiceText(o)}\n\nSetelah membayar, kirim bukti transfer ke admin: ${waLink()}`)
      for (const jid of owners()) {
        await c.sock.sendMessage(jid, { text: `🔔 *Pesanan baru #${o.id}*\n${o.buyerName} (+${o.buyer})\n${o.name} x${o.qty} = ${rp(o.total)}${o.note ? `\n📝 ${o.note}` : ''}\n\nSelesai: ${c.prefix}done ${o.id}` }).catch(() => {})
      }
    },
  },
  {
    ...J,
    mainOnly: true,
    cmd: ['cekorder', 'statusorder'],
    desc: 'Cek status pesanan',
    usage: '<id order>',
    run(c) {
      const o = findOrder(c.args[0])
      if (!o || (!c.isOwner && o.buyer !== num(c.sender.pn || c.sender.id))) return c.reply(`Pesanan tidak ditemukan.\nContoh: ${c.prefix}cekorder 1`)
      return c.reply(invoiceText(o))
    },
  },
  {
    ...OWN,
    cmd: ['orders', 'daftarorder'],
    desc: 'Daftar pesanan (pending, atau "all")',
    usage: '[all]',
    run(c) {
      const all = c.args[0] === 'all'
      const list = orders.data.items.filter((o) => all || o.status === 'pending').slice(-20)
      if (!list.length) return c.reply('Tidak ada pesanan.')
      return c.reply(`📋 *Pesanan${all ? '' : ' pending'}*\n\n${list.map((o) => `#${o.id} • ${o.buyerName} (+${o.buyer})\n   ${o.name} x${o.qty} = ${rp(o.total)} • ${o.status}`).join('\n\n')}`)
    },
  },
  {
    ...OWN,
    cmd: ['done', 'selesaiorder'],
    desc: 'Tandai pesanan selesai dan kabari pembeli',
    usage: '<id order>',
    async run(c) {
      const o = findOrder(c.args[0])
      if (!o) return c.reply(`Contoh: ${c.prefix}done 1`)
      o.status = 'selesai'
      orders.save()
      await c.sock.sendMessage(o.buyerJid, { text: `🎉 Pesanan *#${o.id}* (${o.name} x${o.qty}) sudah *SELESAI*.\nTerima kasih sudah berbelanja di ${S.storeName}! 🙏\nJangan lupa kirim testimoni ya.` }).catch(() => {})
      return c.reply(`✅ Pesanan #${o.id} ditandai selesai dan pembeli sudah dikabari.`)
    },
  },
  {
    ...OWN,
    cmd: ['batalorder', 'cancelorder'],
    desc: 'Batalkan pesanan dan kembalikan stok',
    usage: '<id order>',
    async run(c) {
      const o = findOrder(c.args[0])
      if (!o || o.status === 'batal') return c.reply('Pesanan tidak ditemukan atau sudah dibatalkan.')
      o.status = 'batal'
      const p = findProduct(o.productId)
      if (p && p.stock !== null && p.stock !== undefined) p.stock += o.qty
      orders.save()
      products.save()
      await c.sock.sendMessage(o.buyerJid, { text: `Pesanan *#${o.id}* dibatalkan. Hubungi admin bila ada pertanyaan: ${waLink()}` }).catch(() => {})
      return c.reply(`✅ Pesanan #${o.id} dibatalkan.`)
    },
  },
  {
    ...J,
    mainOnly: true,
    cmd: ['invoice', 'nota', 'struk'],
    desc: 'Buat nota. Dari order: id; manual (owner): Pembeli | Produk | Harga | Jumlah',
    usage: '<id order> atau Pembeli | Produk | Harga | Jumlah',
    run(c) {
      if (/^\d+$/.test(c.args[0] || '')) {
        const o = findOrder(c.args[0])
        if (!o || (!c.isOwner && o.buyer !== num(c.sender.pn || c.sender.id))) return c.reply('Pesanan tidak ditemukan.')
        return c.reply(invoiceText(o))
      }
      if (!c.isOwner) return c.reply(`Contoh: ${c.prefix}invoice 1  (nomor pesanan Anda)`)
      const [buyer, name, price, qty] = c.text.split('|').map((s) => s.trim())
      const pr = parsePrice(price)
      if (!buyer || !name || !pr) return c.reply(`Contoh: ${c.prefix}invoice Budi | Kopi Gayo | 85rb | 2`)
      const q = parseInt(qty) || 1
      return c.reply(invoiceText({ id: 'MANUAL', buyerName: buyer, buyer: '', name, price: pr, qty: q, total: pr * q, status: 'menunggu pembayaran', createdAt: Date.now() }))
    },
  },

  // ----------------------------------------------- Pembayaran, toko, testimoni
  { ...J, mainOnly: true, cmd: ['bayar', 'payment', 'pembayaran'], desc: 'Info metode pembayaran', run: (c) => c.reply(paymentText()) },
  {
    ...J,
    mainOnly: true,
    cmd: ['qris'],
    desc: 'Tampilkan QRIS toko',
    async run(c) {
      const f = path.join(config.assetsDir, 'qris.jpg')
      if (!fs.existsSync(f)) return c.reply(`QRIS belum diatur. Owner: kirim foto QRIS dengan caption ${c.prefix}setpayment`)
      return c.send({ image: { url: f }, caption: `📲 *QRIS ${S.storeName}*\nKetik ${c.prefix}pay <nominal> untuk QRIS nominal otomatis, atau scan langsung.` })
    },
  },
  {
    ...OWN,
    cmd: ['setpayment', 'setpay'],
    desc: 'Atur QRIS pembayaran toko (kirim/balas foto QRIS atau teks payload QRIS)',
    usage: '[nama_merchant]',
    async run(c) {
      const media = await c.getMedia(['image'])
      const rawPayload = !media && /^000201/.test(c.text.trim()) ? c.text.trim() : ''
      if (!media && !rawPayload) {
        return replyBanner(c, 'payment', `Kirim atau balas foto QRIS dengan caption ${c.prefix}setpayment [nama merchant]`)
      }
      const res = await saveQrisPayment({
        imageBuffer: media?.buffer,
        rawPayload,
        merchant: !rawPayload ? c.text.trim() : '',
      })
      return replyBanner(
        c,
        'payment',
        res.hasEmv
          ? `✅ Payment QRIS tersimpan & payload EMVCo terbaca.\nPembeli sekarang bisa memakai \`${c.prefix}pay <nominal>\`.`
          : `✅ Gambar QRIS tersimpan. Pembeli dapat memakai \`${c.prefix}pay <nominal>\` dengan banner nominal otomatis.`,
      )
    },
  },
  {
    ...J,
    mainOnly: true,
    cmd: ['pay', 'bayarnominal'],
    desc: 'Buat QRIS pembayaran otomatis sesuai nominal',
    usage: '<nominal>',
    async run(c) {
      const amt = Math.floor(parsePrice(c.args[0]))
      if (!Number.isFinite(amt) || amt <= 0) {
        return c.reply(`Contoh: ${c.prefix}pay 25000, ${c.prefix}pay 50.000, atau ${c.prefix}pay 50k`)
      }
      const out = await renderDynamicPayImage(amt)
      return c.send({
        image: out.buffer,
        caption: `💳 *QRIS PEMBAYARAN*\nNominal: *${out.formatted}*\nAdmin: ${waLink()}`,
      })
    },
  },
  {
    ...J,
    mainOnly: true,
    cmd: ['toko', 'infotoko', 'store'],
    desc: 'Profil dan jam buka toko',
    run: (c) =>
      c.reply(
        `🏪 *${S.storeName}*\n_${S.tagline}_\n\n🕒 Jam buka: ${S.hours}\n${S.address ? `📍 ${S.address}\n` : ''}${S.website ? `🌐 ${S.website}\n` : ''}📲 Admin: ${waLink()}\n\n` +
          `Katalog: ${c.prefix}katalog\nCara bayar: ${c.prefix}bayar\nTestimoni: ${c.prefix}testi`,
      ),
  },
  {
    ...J,
    mainOnly: true,
    cmd: ['testi', 'testimoni'],
    desc: 'Lihat testimoni pembeli',
    run(c) {
      const list = testi.data.items.slice(-8)
      if (!list.length) return c.reply('Belum ada testimoni.')
      return c.reply(`⭐ *TESTIMONI PEMBELI*\n\n${list.map((t) => `“${t.text}”\n— ${t.name}`).join('\n\n')}`)
    },
  },
  {
    ...OWN,
    cmd: ['addtesti', 'tambahtesti'],
    desc: 'Tambah testimoni',
    usage: 'Nama | Isi testimoni',
    run(c) {
      const [name, ...rest] = c.text.split('|')
      const text = rest.join('|').trim()
      if (!name?.trim() || !text) return c.reply(`Contoh: ${c.prefix}addtesti Budi | Barang sampai cepat, mantap!`)
      testi.data.items.push({ name: name.trim(), text, at: Date.now() })
      testi.save()
      return c.reply('✅ Testimoni ditambahkan.')
    },
  },

  {
    ...OWN,
    cmd: ['settoko'],
    desc: 'Atur profil toko',
    usage: 'nama|slogan|jam buka|alamat|website',
    run(c) {
      const [name, tag, hours, addr, web] = c.text.split('|').map((x) => x.trim())
      if (!name) return c.reply(`Contoh: ${c.prefix}settoko Toko Maju|Murah & cepat|08.00-21.00|Makassar|https://toko.id\nBagian setelah nama boleh dikosongkan.`)
      setShop('storeName', name)
      if (tag) setShop('tagline', tag)
      if (hours) setShop('hours', hours)
      if (addr) setShop('address', addr)
      if (web) setShop('website', web)
      return c.reply(`✅ Profil toko disimpan.\nLihat: ${c.prefix}toko`)
    },
  },
  {
    ...OWN,
    cmd: ['setbayar', 'addbayar'],
    desc: 'Tambah metode pembayaran',
    usage: 'Metode|Nomor|Nama',
    run(c) {
      const [method, number, name] = c.text.split('|').map((x) => x.trim())
      if (!method || !number) return c.reply(`Contoh: ${c.prefix}setbayar DANA|081234567890|a.n. Budi`)
      setShop('payment', [...S.payment.filter((p) => p.method.toLowerCase() !== method.toLowerCase()), { method, number, name: name || '' }])
      return c.reply(`✅ Metode ${method} disimpan.\nLihat: ${c.prefix}bayar`)
    },
  },
  {
    ...OWN,
    cmd: ['delbayar', 'hapusbayar'],
    desc: 'Hapus metode pembayaran',
    usage: '<metode>',
    run(c) {
      const before = S.payment.length
      setShop('payment', S.payment.filter((p) => p.method.toLowerCase() !== c.text.toLowerCase()))
      return c.reply(S.payment.length < before ? '✅ Metode pembayaran dihapus.' : 'Metode tidak ditemukan.')
    },
  },
]
