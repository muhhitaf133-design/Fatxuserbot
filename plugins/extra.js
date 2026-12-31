import net from 'node:net'
import config from '../config.js'
import { getBuffer, getJson, pick, translateText } from '../lib/utils.js'

const T = { category: 'Tools' }
const M = { category: 'Media' }
const OWN = { category: 'Owner', owner: true, mainOnly: true }
const nf = (n, d = 2) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: d })

const COINS = { btc: 'bitcoin', eth: 'ethereum', bnb: 'binancecoin', sol: 'solana', doge: 'dogecoin', xrp: 'ripple', ton: 'the-open-network', usdt: 'tether', ada: 'cardano', trx: 'tron' }
const ZODIAK = [['Capricorn', 1, 19], ['Aquarius', 2, 18], ['Pisces', 3, 20], ['Aries', 4, 19], ['Taurus', 5, 20], ['Gemini', 6, 20], ['Cancer', 7, 22], ['Leo', 8, 22], ['Virgo', 9, 22], ['Libra', 10, 22], ['Scorpio', 11, 21], ['Sagittarius', 12, 21], ['Capricorn', 12, 31]]
const PANTUN = [
  'Pergi ke pasar membeli ikan,\nJangan lupa beli semangka.\nBelajar sabar itu pelajaran,\nSupaya hidup tenang dan bahagia.',
  'Buah mangga buah kedondong,\nDimakan enak di waktu siang.\nJangan malas jangan bohong,\nNanti rezeki datang menjelang.',
  'Anak ayam turun sepuluh,\nMati satu tinggal sembilan.\nKalau hati sudah berlabuh,\nJagalah baik jangan dilepaskan.',
]

const filter = (cmd, desc, fn) => ({
  ...M,
  cmd,
  desc,
  usage: '(kirim/balas gambar)',
  async run(c) {
    const media = await c.getMedia(['image'])
    if (!media) return c.reply(`Kirim atau balas gambar dengan ${c.prefix}${c.command}`)
    const sharp = (await import('sharp')).default
    const base = sharp(media.buffer).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
    const img = await fn(base, sharp)
    await c.send({ image: await img.jpeg({ quality: 90 }).toBuffer(), caption: '✅ Selesai' })
  },
})

export default [
  {
    ...T, cmd: ['kurs', 'convert', 'konversi'], desc: 'Konversi mata uang', usage: '<jumlah> <dari> <ke>',
    async run(c) {
      const [a, f, t] = c.args
      const amount = parseFloat(String(a || '').replace(',', '.'))
      if (!Number.isFinite(amount) || amount <= 0 || !f || !t) return c.reply(`Contoh: ${c.prefix}kurs 10 usd idr`)
      const j = await getJson(`https://open.er-api.com/v6/latest/${encodeURIComponent(f.toUpperCase())}`)
      const r = j.rates?.[t.toUpperCase()]
      if (!r) return c.reply('Kode mata uang tidak dikenal.')
      return c.reply(`💱 ${nf(amount)} ${f.toUpperCase()} = *${nf(amount * r)} ${t.toUpperCase()}*`)
    },
  },
  {
    ...T, cmd: ['crypto', 'kripto'], desc: 'Harga kripto', usage: '<btc|eth|sol|...>',
    async run(c) {
      const k = (c.args[0] || 'btc').toLowerCase()
      const id = COINS[k] || k
      const j = (await getJson(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=idr,usd&include_24hr_change=true`))[id]
      if (!j) return c.reply('Koin tidak ditemukan. Contoh: btc, eth, sol, doge')
      return c.reply(`🪙 *${id.toUpperCase()}*\n💵 $${nf(j.usd)}\n🇮🇩 Rp${nf(j.idr, 0)}\n📈 24 jam: ${nf(j.usd_24h_change)}%`)
    },
  },
  {
    ...T, cmd: ['sholat', 'jadwalsholat'], desc: 'Jadwal sholat hari ini', usage: '<kota>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}sholat Makassar`)
      const j = await getJson(`https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(c.text)}&country=Indonesia&method=20`)
      const t = j.data?.timings
      if (!t) return c.reply('Kota tidak ditemukan.')
      return c.reply(`🕌 *Jadwal Sholat ${c.text}*\n${j.data.date.readable}\n\nSubuh   ${t.Fajr}\nTerbit  ${t.Sunrise}\nDzuhur  ${t.Dhuhr}\nAshar   ${t.Asr}\nMaghrib ${t.Maghrib}\nIsya    ${t.Isha}`)
    },
  },
  {
    ...T, cmd: ['quran', 'alquran', 'ayat'], desc: 'Baca ayat Al-Quran & terjemahan Indonesia', usage: '<surah:ayat>',
    async run(c) {
      const m = c.text.trim().match(/^(\d{1,3})[:.](\d{1,3})$/)
      if (!m) return c.reply(`Contoh: ${c.prefix}quran 1:1  atau  ${c.prefix}quran 2:255`)
      const j = await getJson(`https://api.alquran.cloud/v1/ayah/${m[1]}:${m[2]}/editions/quran-uthmani,id.indonesian`)
      const [ar, id] = j.data || []
      if (!ar || !id) return c.reply('Surah atau ayat tidak ditemukan.')
      return c.reply(`📖 *QS. ${ar.surah?.englishName || m[1]} (${ar.surah?.name || ''}) : ${ar.numberInSurah}*\n\n${ar.text}\n\n_${id.text}_`)
    },
  },
  {
    ...T, cmd: ['jepang', 'jp', 'nihongo'], desc: 'Terjemahkan ke bahasa Jepang + suara', usage: '<teks>',
    async run(c) {
      const text = c.text || c.quoted?.text
      if (!text) return c.reply(`Contoh: ${c.prefix}jepang selamat pagi semuanya`)
      const { text: jpText, romaji } = await translateText(text, 'ja')
      await c.reply(`🇯🇵 *Bahasa Jepang*\n\n${jpText}${romaji ? `\n_${romaji}_` : ''}`)
      const audio = await getBuffer(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ja&q=${encodeURIComponent(jpText.slice(0, 180))}`).catch(() => null)
      if (audio) await c.send({ audio, mimetype: 'audio/mpeg' })
    },
  },
  {
    ...T, cmd: ['ip', 'cekip'], desc: 'Informasi alamat IP', usage: '<ip>',
    async run(c) {
      const ip = String(c.args[0] || '').trim()
      if (!ip || !net.isIP(ip)) return c.reply(`Masukkan alamat IP yang valid.\nContoh: ${c.prefix}ip 8.8.8.8`)
      const j = await getJson(`https://ipwho.is/${encodeURIComponent(ip)}`)
      if (!j.success) return c.reply('IP tidak valid atau tidak ditemukan.')
      return c.reply(`🌐 *${j.ip}*\n📍 ${j.city}, ${j.region}, ${j.country}\n🏢 ${j.connection?.isp || '-'}\n🕒 ${j.timezone?.id || '-'}`)
    },
  },
  {
    ...T, cmd: ['bmi'], desc: 'Hitung indeks massa tubuh', usage: '<berat kg> <tinggi cm>',
    run(c) {
      const w = parseFloat(c.args[0])
      const h = parseFloat(c.args[1]) / 100
      if (!w || !h) return c.reply(`Contoh: ${c.prefix}bmi 65 170`)
      const b = w / (h * h)
      return c.reply(`⚖️ BMI: *${b.toFixed(1)}*\nKategori: *${b < 18.5 ? 'Kurus' : b < 25 ? 'Normal' : b < 30 ? 'Gemuk' : 'Obesitas'}*`)
    },
  },
  {
    ...T, cmd: ['umur', 'usia'], desc: 'Hitung umur dari tanggal lahir', usage: '<dd-mm-yyyy>',
    run(c) {
      const m = c.text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)
      if (!m) return c.reply(`Contoh: ${c.prefix}umur 17-08-1995`)
      const [dd, mm, yy] = [+m[1], +m[2], +m[3]]
      const b = new Date(yy, mm - 1, dd)
      if (b.getFullYear() !== yy || b.getMonth() !== mm - 1 || b.getDate() !== dd) return c.reply('Tanggal tidak valid.')
      const n = new Date()
      let y = n.getFullYear() - b.getFullYear()
      let mo = n.getMonth() - b.getMonth()
      let d = n.getDate() - b.getDate()
      if (d < 0) { mo--; d += new Date(n.getFullYear(), n.getMonth(), 0).getDate() }
      if (mo < 0) { y--; mo += 12 }
      if (y < 0 || Number.isNaN(y)) return c.reply('Tanggal tidak valid.')
      return c.reply(`🎂 Umur: *${y} tahun ${mo} bulan ${d} hari*`)
    },
  },
  {
    ...T, cmd: ['zodiak', 'zodiac'], desc: 'Cek zodiak', usage: '<dd-mm>',
    run(c) {
      const m = c.text.match(/^(\d{1,2})[-/.](\d{1,2})/)
      if (!m) return c.reply(`Contoh: ${c.prefix}zodiak 17-08`)
      const [d, mo] = [+m[1], +m[2]]
      const chk = new Date(2024, mo - 1, d)
      const valid = mo >= 1 && mo <= 12 && d >= 1 && chk.getMonth() === mo - 1 && chk.getDate() === d
      const z = valid ? ZODIAK.find(([, zm, zd]) => mo < zm || (mo === zm && d <= zd)) : null
      if (!z) return c.reply('Tanggal tidak valid.')
      return c.reply(`♈ Zodiak: *${z[0]}*`)
    },
  },
  {
    ...T, cmd: ['tourl', 'upload'], desc: 'Unggah gambar/video/file jadi link (catbox.moe)',
    async run(c) {
      const maxMB = Math.min(config.limits?.maxFileMB || 80, 100)
      let media
      try {
        media = await c.getMedia(undefined, { maxBytes: maxMB * 1024 * 1024 })
      } catch (e) {
        if (e?.code === 'MEDIA_TOO_LARGE') return c.reply(`❌ File melewati batas maksimal ${maxMB} MB untuk upload.`)
        throw e
      }
      if (!media) return c.reply(`Kirim atau balas media dengan ${c.prefix}tourl`)
      const ext = (media.mime || '').split('/')[1]?.split(';')[0] || 'bin'
      const f = new FormData()
      f.append('reqtype', 'fileupload')
      f.append('fileToUpload', new Blob([media.buffer]), `fatx.${ext}`)
      const r = await fetch('https://catbox.moe/user/api.php', { method: 'POST', body: f, signal: AbortSignal.timeout(90000) })
      if (!r.ok) throw new Error(`Upload gagal (HTTP ${r.status}).`)
      const url = (await r.text()).trim()
      if (!url.startsWith('http')) throw new Error('Upload gagal, coba lagi nanti.')
      return c.reply(`🔗 ${url}\n\n_File publik. Jangan unggah data pribadi._`)
    },
  },
  {
    ...T, cmd: ['say', 'ulang'], desc: 'Bot mengulang teks', usage: '<teks>',
    run: (c) => (c.text ? c.reply(c.text) : c.reply(`Contoh: ${c.prefix}say halo`)),
  },
  { category: 'Fun', cmd: ['pantun'], desc: 'Pantun acak', run: (c) => c.reply(`📜 ${pick(PANTUN)}`) },

  filter(['blur', 'buram'], 'Buramkan gambar', (s) => s.blur(12)),
  filter(['bw', 'hitamputih', 'grayscale'], 'Gambar hitam putih', (s) => s.greyscale()),
  filter(['flip', 'cermin'], 'Balik gambar seperti cermin', (s) => s.flop()),
  filter(['invert', 'negatif'], 'Warna negatif', (s) => s.negate()),
  filter(['rotate', 'putar'], 'Putar gambar 90 derajat', (s) => s.rotate(90)),
  filter(['sepia'], 'Efek sepia', (s) => s.tint('#a0784a').modulate({ saturation: 0.9 })),
  filter(['pixel', 'pixelate'], 'Efek pixel', async (s, sharp) => {
    const { data, info } = await s.resize(64).toBuffer({ resolveWithObject: true })
    return sharp(data).resize(info.width * 10, null, { kernel: 'nearest' })
  }),

  {
    category: 'Grup', group: true, admin: true, cmd: ['poll', 'polling'], desc: 'Buat polling', usage: 'Judul | opsi1 | opsi2 | ...',
    async run(c) {
      const [name, ...values] = c.text.split('|').map((x) => x.trim()).filter(Boolean)
      if (!name || values.length < 2) return c.reply(`Contoh: ${c.prefix}poll Makan apa? | Nasi goreng | Mie ayam | Bakso`)
      await c.sock.sendMessage(c.jid, { poll: { name, values: values.slice(0, 12), selectableCount: 1 } })
    },
  },
  {
    category: 'Grup', group: true, cmd: ['rules', 'aturan'], desc: 'Lihat aturan grup',
    run: (c) => c.reply(c.settings.groupData(c.jid).rules ? `📜 *Aturan Grup*\n\n${c.settings.groupData(c.jid).rules}` : `Belum ada aturan. Admin: ${c.prefix}setrules <teks>`),
  },
  {
    category: 'Grup', group: true, admin: true, cmd: ['setrules', 'setaturan'], desc: 'Atur aturan grup', usage: '<teks>',
    run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}setrules 1. Sopan\n2. Dilarang spam`)
      c.settings.groupSet(c.jid, 'rules', c.text)
      return c.reply('✅ Aturan grup disimpan.')
    },
  },
  {
    ...OWN, cmd: ['updateytdlp', 'updatedl'], desc: 'Perbarui yt-dlp bila downloader error',
    async run(c) {
      const { updateYtdlp } = await import('../lib/bootstrap.js')
      try {
        await c.reply(`✅ ${await updateYtdlp()}`)
      } catch (e) {
        await c.reply(`❌ ${String(e.message).slice(-300)}`)
      }
    },
  },
]
