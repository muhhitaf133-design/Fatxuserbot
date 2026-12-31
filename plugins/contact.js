import { buildVcard, extractPhones, normalizePhone, resolveToPn } from '../lib/phone.js'
import { num } from '../lib/utils.js'

// Kode negara yang umum dipakai (awalan terpanjang yang cocok dipilih)
const CC = {
  1: 'AS/Kanada', 7: 'Rusia/Kazakhstan', 20: 'Mesir', 27: 'Afrika Selatan', 31: 'Belanda', 33: 'Prancis', 34: 'Spanyol',
  39: 'Italia', 44: 'Inggris', 49: 'Jerman', 52: 'Meksiko', 55: 'Brasil', 60: 'Malaysia', 61: 'Australia', 62: 'Indonesia',
  63: 'Filipina', 64: 'Selandia Baru', 65: 'Singapura', 66: 'Thailand', 81: 'Jepang', 82: 'Korea Selatan', 84: 'Vietnam',
  86: 'Tiongkok', 90: 'Turki', 91: 'India', 92: 'Pakistan', 94: 'Sri Lanka', 95: 'Myanmar', 98: 'Iran', 212: 'Maroko',
  234: 'Nigeria', 254: 'Kenya', 351: 'Portugal', 380: 'Ukraina', 880: 'Bangladesh', 960: 'Maladewa', 966: 'Arab Saudi',
  971: 'Uni Emirat Arab', 973: 'Bahrain', 974: 'Qatar', 975: 'Bhutan', 977: 'Nepal', 673: 'Brunei', 855: 'Kamboja', 856: 'Laos', 670: 'Timor Leste',
}
const country = (n) => {
  if (!n) return 'Tidak diketahui'
  for (let l = 3; l >= 1; l--) if (CC[n.slice(0, l)]) return CC[n.slice(0, l)]
  return 'Tidak diketahui'
}

export default [
  {
    cmd: ['infokontak', 'cekkontak', 'whois'],
    category: 'Kontak',
    desc: 'Info lengkap kontak: nomor, negara, bio, foto, bisnis',
    usage: '[@user|nomor|balas]',
    async run(c) {
      const info = await resolveToPn(c.rawSock || c.sock, c.users()[0] || c.sender.pn || c.sender.id, { meta: c.meta })
      const jid = info.pn || info.lid || info.jid
      const number = info.number
      const isMe = jid === c.sender.pn || jid === c.sender.id
      const lines = [`📇 *INFO KONTAK*`, ``, info.isLid ? `🔒 ID (LID): ${info.lidId} _(nomor disembunyikan WA)_` : `📱 Nomor: +${number}`, `🌍 Negara: ${info.isLid ? '-' : country(number)}`]
      if (isMe && c.pushName) lines.push(`👤 Nama: ${c.pushName}`)

      if (number) try {
        const [wa] = (await c.sock.onWhatsApp(number)) || []
        lines.push(`✅ WhatsApp: ${wa?.exists ? 'Terdaftar' : 'Tidak terdaftar'}`)
      } catch {}

      try {
        const r = await c.sock.fetchStatus(jid)
        const item = Array.isArray(r) ? r[0] : r
        const st = item?.status
        const about = typeof st === 'string' ? st : st?.status
        if (about) lines.push(`💬 Bio: ${about}`)
        if (st?.setAt) lines.push(`🕒 Bio diubah: ${new Date(st.setAt).toLocaleDateString('id-ID')}`)
      } catch {
        lines.push('💬 Bio: disembunyikan / tidak tersedia')
      }

      try {
        const b = await c.sock.getBusinessProfile(jid)
        if (b) {
          lines.push('', '🏢 *Akun Bisnis*')
          if (b.description) lines.push(`📝 ${b.description}`)
          if (b.category) lines.push(`🏷️ Kategori: ${b.category}`)
          if (b.email) lines.push(`📧 ${b.email}`)
          if (b.website?.length) lines.push(`🌐 ${[].concat(b.website).join(', ')}`)
          if (b.address) lines.push(`📍 ${b.address}`)
        }
      } catch {}

      if (number) lines.push('', `🔗 wa.me/${number}`)
      const text = lines.join('\n')
      let pp
      try {
        pp = await c.sock.profilePictureUrl(jid, 'image')
      } catch {}
      if (pp) await c.send({ image: { url: pp }, caption: text, mentions: [jid] })
      else await c.send({ text, mentions: [jid] })
    },
  },
  {
    cmd: ['vcard', 'savekontak', 'kirimkontak'],
    category: 'Kontak',
    desc: 'Kirim kartu kontak',
    usage: '<nomor> <nama>',
    async run(c) {
      const number = extractPhones(c.args[0] || '')[0] || normalizePhone(c.args[0] || '')
      if (!number) return c.reply(`Contoh: ${c.prefix}vcard 081234567890 Budi`)
      const name = c.args.slice(1).join(' ') || `+${number}`
      await c.send({ contacts: { displayName: name, contacts: [{ vcard: buildVcard(name, number) }] } })
    },
  },
  {
    cmd: ['getpp', 'pp', 'fotoprofil'],
    category: 'Kontak',
    desc: 'Ambil foto profil (pengguna atau grup)',
    usage: '[@user|nomor|grup]',
    async run(c) {
      const wantGroup = c.args[0]?.toLowerCase() === 'grup' || c.args[0]?.toLowerCase() === 'group'
      const info = wantGroup && c.isGroup ? null : await resolveToPn(c.rawSock || c.sock, c.users()[0] || c.sender.pn || c.sender.id, { meta: c.meta })
      const jid = wantGroup && c.isGroup ? c.jid : (info.pn || info.lid || info.jid)
      try {
        const url = await c.sock.profilePictureUrl(jid, 'image')
        await c.send({ image: { url }, caption: `🖼️ Foto profil ${wantGroup ? 'grup' : (info.number ? '+' + info.number : 'LID:' + (info.lidId || num(jid)))}` })
      } catch {
        await c.reply('Foto profil tidak tersedia atau disembunyikan.')
      }
    },
  },
  {
    cmd: ['cekwa', 'ceknomor', 'onwa'],
    category: 'Kontak',
    desc: 'Cek apakah nomor terdaftar di WhatsApp',
    usage: '<nomor1> [nomor2] ...',
    async run(c) {
      const numbers = extractPhones(c.text).slice(0, 20)
      if (!numbers.length) return c.reply(`Contoh: ${c.prefix}cekwa 0812-3456-7890 6281111111111`)
      const res = (await c.sock.onWhatsApp(...numbers)) || []
      const rows = numbers.map((n) => {
        const r = res.find((x) => normalizePhone(x.jid) === n || num(x.jid) === n)
        return `${r?.exists ? '✅' : '❌'} +${n}`
      })
      await c.reply(`🔍 *Cek WhatsApp*\n\n${rows.join('\n')}`)
    },
  },
  {
    cmd: ['jid', 'idchat'],
    category: 'Kontak',
    desc: 'Lihat ID chat dan ID pengirim',
    run: (c) => c.reply(`🆔 Chat: ${c.jid}\n👤 Anda: ${c.sender.pn || c.sender.id}${c.sender.pn && c.sender.id !== c.sender.pn ? `\n🔒 LID: ${c.sender.id}` : ''}`),
  },
]
