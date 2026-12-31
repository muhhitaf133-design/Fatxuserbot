import { boldFont, getJson, monoFont, pick, rand, serifBold, smallCaps } from '../lib/utils.js'

const F = { category: 'Fun' }
const guessGame = new Map()
const GUESS_TTL_MS = 30 * 60 * 1000
const GUESS_MAX = 200
const KHODAM = ['Macan Putih', 'Naga Biru', 'Kucing Oren', 'Garuda Emas', 'Kura-Kura Ninja', 'Elang Jawa', 'Serigala Perak', 'Raja Kodok', 'Banteng Merah', 'Rubah Ekor Sembilan', 'Pinguin Santai', 'Kulkas 2 Pintu']

const truth = [
  'Hal paling memalukan yang pernah kamu alami?', 'Siapa orang terakhir yang kamu stalk di media sosial?',
  'Apa kebohongan terbesar yang pernah kamu ucapkan?', 'Kebiasaan buruk apa yang sulit kamu hilangkan?',
  'Apa rahasia kecil yang belum pernah kamu ceritakan ke siapa pun?', 'Siapa teman yang paling sering bikin kamu kesal, dan kenapa?',
  'Pernah pura-pura sakit supaya tidak masuk sekolah atau kerja? Ceritakan!', 'Apa hal terbodoh yang pernah kamu beli?',
]
const dare = [
  'Kirim voice note menyanyikan satu bait lagu favoritmu.', 'Ganti foto profil dengan foto lucu selama 1 jam.',
  'Kirim pesan "aku kangen" ke kontak ke-5 di daftar chatmu.', 'Tirukan suara hewan lewat voice note.',
  'Ceritakan kejadian paling lucu minggu ini dalam 3 kalimat.', 'Tulis pantun tentang grup ini sekarang juga.',
  'Kirim selfie dengan ekspresi paling konyol.', 'Jawab semua pesan berikutnya dengan huruf kapital selama 10 menit.',
]
const quotes = [
  'Mulai saja dulu, sempurna belakangan.', 'Konsisten kecil mengalahkan semangat besar yang sebentar.',
  'Gagal itu data, bukan vonis.', 'Orang sibuk tidak punya waktu mengeluh. Jadilah sibuk.',
  'Rezeki tidak pernah tertukar, tapi harus dijemput.', 'Hari ini yang kamu tunda adalah besok yang kamu sesali.',
]
const facts = [
  'Madu tidak pernah basi. Madu berusia ribuan tahun masih layak dimakan.', 'Gurita punya tiga jantung dan darahnya berwarna biru.',
  'Indonesia punya lebih dari 17.000 pulau.', 'Pisang secara botani termasuk buah beri, sedangkan stroberi bukan.',
  'Jantung udang berada di kepalanya.', 'Sidik lidah setiap orang unik, sama seperti sidik jari.',
]
const jokes = [
  'Kenapa komputer tidak pernah lapar? Karena selalu ada cookies.', 'Ikan apa yang bisa dimakan sekaligus dinyanyikan? Ikan sebelah, ikan-ikan kecil...',
  'Kenapa programmer suka gelap? Karena light attracts bugs.', 'Apa bedanya kamu sama jam dinding? Jam dinding selalu ada tiap aku lihat ke atas.',
]

const target = (c) => (c.users()[0] ? `@${c.users()[0].split('@')[0]}` : c.text || 'kamu')

export default [
  { ...F, cmd: ['truth', 'jujur'], desc: 'Pertanyaan truth acak', run: (c) => c.reply(`🙊 *TRUTH*\n${pick(truth)}`) },
  { ...F, cmd: ['dare', 'tantangan'], desc: 'Tantangan dare acak', run: (c) => c.reply(`😈 *DARE*\n${pick(dare)}`) },
  { ...F, cmd: ['quote', 'motivasi', 'katabijak'], desc: 'Kata motivasi acak', run: (c) => c.reply(`💬 _${pick(quotes)}_`) },
  { ...F, cmd: ['fakta', 'faktaunik'], desc: 'Fakta unik acak', run: (c) => c.reply(`🧠 *Tahukah kamu?*\n${pick(facts)}`) },
  { ...F, cmd: ['jokes', 'lawak', 'receh'], desc: 'Jokes receh', run: (c) => c.reply(`😂 ${pick(jokes)}`) },
  { ...F, cmd: ['dadu', 'dice'], desc: 'Lempar dadu', run: (c) => c.reply(`🎲 Dadu menunjukkan *${rand(1, 6)}*`) },
  { ...F, cmd: ['koin', 'coin'], desc: 'Lempar koin', run: (c) => c.reply(`🪙 Hasilnya: *${pick(['Angka', 'Gambar'])}*`) },
  {
    ...F, cmd: ['pilih', 'pilihan'], desc: 'Pilihkan salah satu opsi', usage: '<a|b|c>',
    run(c) {
      const opts = c.text.split(/[|,]/).map((s) => s.trim()).filter(Boolean)
      if (opts.length < 2) return c.reply(`Contoh: ${c.prefix}pilih nasi goreng|mie ayam|bakso`)
      return c.reply(`🎯 Aku pilih: *${pick(opts)}*`)
    },
  },
  {
    ...F, cmd: ['apakah', 'bolehkah'], desc: 'Jawab pertanyaan ya/tidak', usage: '<pertanyaan>',
    run: (c) => c.reply(`❓ ${c.text || 'Pertanyaan?'}\n🔮 *${pick(['Ya', 'Tidak', 'Mungkin', 'Sepertinya iya', 'Sepertinya tidak', 'Tanyakan lagi nanti'])}*`),
  },
  { ...F, cmd: ['kapan', 'kapankah'], desc: 'Prediksi waktu', usage: '<pertanyaan>', run: (c) => c.reply(`⏳ ${c.text || 'Kapan?'}\n🔮 *${rand(1, 30)} ${pick(['hari', 'minggu', 'bulan', 'tahun'])} lagi*`) },
  { ...F, cmd: ['rate', 'nilai'], desc: 'Beri nilai 0-100', usage: '<sesuatu>', run: (c) => c.reply(`⭐ Nilai untuk ${target(c)}: *${rand(0, 100)}/100*`) },
  {
    ...F, cmd: ['ship', 'jodoh'], desc: 'Kecocokan dua nama', usage: '<nama1> <nama2>',
    run(c) {
      if (c.args.length < 2) return c.reply(`Contoh: ${c.prefix}ship Andi Sinta`)
      const p = rand(1, 100)
      return c.reply(`💞 *${c.args[0]}* + *${c.args[1]}*\n${'█'.repeat(Math.round(p / 10))}${'░'.repeat(10 - Math.round(p / 10))} *${p}%*`)
    },
  },
  {
    ...F, cmd: ['suit', 'gbk'], desc: 'Main suit lawan bot', usage: '<batu|gunting|kertas>',
    run(c) {
      const o = ['batu', 'gunting', 'kertas']
      const me = (c.args[0] || '').toLowerCase()
      if (!o.includes(me)) return c.reply(`Contoh: ${c.prefix}suit batu`)
      const bot = pick(o)
      const win = me === bot ? 'Seri 🤝' : (me === 'batu' && bot === 'gunting') || (me === 'gunting' && bot === 'kertas') || (me === 'kertas' && bot === 'batu') ? 'Kamu menang 🎉' : 'Bot menang 🤖'
      return c.reply(`Kamu: *${me}*\nBot: *${bot}*\n\n${win}`)
    },
  },
  {
    ...F, cmd: ['neko', 'waifu', 'anime'], desc: 'Kirim gambar anime acak (SFW)',
    async run(c) {
      const cat = c.command === 'waifu' ? 'waifu' : 'neko'
      let url = null
      let artist = ''
      try {
        const j = await getJson(`https://nekos.best/api/v2/${cat}`, { headers: { 'user-agent': 'fatxprojectbot/2.0.0' } })
        url = j.results?.[0]?.url || null
        artist = j.results?.[0]?.artist_name || ''
      } catch {}
      if (!url) {
        const j = await getJson(`https://nekos.life/api/v2/img/${cat}`).catch(() => getJson('https://nekos.life/api/v2/img/neko'))
        url = j?.url || null
      }
      if (!url) return c.reply('Gambar belum tersedia, coba lagi.')
      await c.send({ image: { url }, caption: `🌸 *${cat.toUpperCase()}*${artist ? ` • 🎨 ${artist}` : ''}` })
    },
  },
  {
    ...F, cmd: ['cekkhodam', 'khodam'], desc: 'Cek khodam acak untuk hiburan', usage: '[nama]',
    run(c) {
      const name = c.text || c.pushName
      let h = 0
      for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
      const k = KHODAM[h % KHODAM.length]
      return c.reply(`🔮 *Cek Khodam*\n👤 Nama: *${name}*\n✨ Khodam: *${k}*`)
    },
  },
  {
    ...F, cmd: ['tebakangka', 'guess'], desc: 'Game tebak angka 1–100 di chat', usage: '[angka]',
    run(c) {
      const now = Date.now()
      for (const [k, v] of guessGame.entries()) if (now - v.at > GUESS_TTL_MS) guessGame.delete(k)
      const gKey = `${c.subbotNumber || 'main'}:${c.jid}`
      let g = guessGame.get(gKey)
      if (!g) {
        g = { ans: rand(1, 100), tries: 0, at: now }
        if (guessGame.size >= GUESS_MAX) guessGame.delete(guessGame.keys().next().value)
        guessGame.set(gKey, g)
        if (!c.args[0]) return c.reply(`🎯 Angka rahasia (1–100) sudah dibuat!\nTebak dengan: *${c.prefix}tebakangka 50*`)
      }
      const n = parseInt(c.args[0], 10)
      if (!n || n < 1 || n > 100) return c.reply(`Masukkan angka 1–100. Contoh: ${c.prefix}tebakangka 42`)
      g.at = now
      g.tries++
      if (n === g.ans) {
        guessGame.delete(gKey)
        return c.reply(`🎉 Benar! Angkanya adalah *${n}* (ditebak dalam ${g.tries} percobaan).`)
      }
      return c.reply(n < g.ans ? `⬆️ Terlalu kecil! (percobaan #${g.tries})` : `⬇️ Terlalu besar! (percobaan #${g.tries})`)
    },
  },
  {
    ...F, cmd: ['font', 'aesthetic', 'gantifont'], desc: 'Ubah teks ke berbagai gaya font premium tebal', usage: '<teks>',
    run(c) {
      const t = c.text || c.quoted?.text
      if (!t) return c.reply(`Contoh: ${c.prefix}font FATX USERBOT`)
      return c.reply(
        `✨ *${boldFont('GAYA FONT PREMIUM')}*\n\n` +
          `1. *Sans Bold:*\n${boldFont(t)}\n\n` +
          `2. *Serif Bold:*\n${serifBold(t)}\n\n` +
          `3. *Monospace:*\n${monoFont(t)}\n\n` +
          `4. *Small Caps:*\n${smallCaps(t)}`,
      )
    },
  },
  {
    ...F, cmd: ['fliptext', 'balik'], desc: 'Balik teks menjadi terbalik (upside down)', usage: '<teks>',
    run(c) {
      const t = c.text || c.quoted?.text
      if (!t) return c.reply(`Contoh: ${c.prefix}fliptext fatx userbot`)
      const map = { a: 'ɐ', b: 'q', c: 'ɔ', d: 'p', e: 'ǝ', f: 'ɟ', g: 'ƃ', h: 'ɥ', i: 'ᴉ', j: 'ɾ', k: 'ʞ', l: 'l', m: 'ɯ', n: 'u', o: 'o', p: 'd', q: 'b', r: 'ɹ', s: 's', t: 'ʇ', u: 'n', v: 'ʌ', w: 'ʍ', x: 'x', y: 'ʎ', z: 'z' }
      const flipped = [...t].reverse().map((ch) => map[ch.toLowerCase()] || ch).join('')
      return c.reply(`🙃 *Flip Text*\n\n${flipped}`)
    },
  },
]
