// Catatan cepat / template teks tersimpan di data/notes.json (otomatis ikut backup GitHub).
import { collection } from '../lib/db.js'

const T = { category: 'Tools' }
const col = collection('notes', {})
const NAME_RE = /^[a-z0-9_-]{1,32}$/
const MAX_NOTES_PER_BOT = 200

const botKeyOf = (c) => c.subbotNumber || 'main'
const cleanKey = (s) => {
  const k = String(s || '').trim().toLowerCase()
  return NAME_RE.test(k) && k !== '__proto__' && k !== 'constructor' ? k : null
}
const shelfOf = (botKey) => {
  if (!col.data[botKey] || typeof col.data[botKey] !== 'object') col.data[botKey] = {}
  return col.data[botKey]
}

export default [
  {
    ...T,
    owner: true,
    cmd: ['addnote', 'setnote', 'simpannote'],
    desc: 'Simpan catatan/template cepat (atau balas pesan teks)',
    usage: '<nama> <isi catatan>',
    run(c) {
      const key = cleanKey(c.args[0])
      const body = c.args.slice(1).join(' ').trim() || c.quoted?.text?.trim() || ''
      if (!key || !body) {
        return c.reply(
          `📝 *CATATAN CEPAT*\n\nContoh:\n• ${c.prefix}addnote pricelist Daftar harga layanan...\n• Balas pesan teks lalu ketik: ${c.prefix}addnote format\n\nNama catatan hanya boleh huruf, angka, _ atau - (maks 32 karakter).`,
        )
      }
      const shelf = shelfOf(botKeyOf(c))
      if (!Object.hasOwn(shelf, key) && Object.keys(shelf).length >= MAX_NOTES_PER_BOT) {
        return c.reply(`❌ Batas maksimal ${MAX_NOTES_PER_BOT} catatan tercapai. Hapus sebagian dulu dengan ${c.prefix}delnote.`)
      }
      const existed = Object.hasOwn(shelf, key)
      shelf[key] = { text: body.slice(0, 4000), updatedAt: Date.now() }
      col.save()
      return c.reply(`✅ Catatan *${key}* ${existed ? 'diperbarui' : 'disimpan'}.\nPanggil kapan saja dengan: ${c.prefix}note ${key}`)
    },
  },
  {
    ...T,
    cmd: ['note', 'getnote', 'catatan'],
    desc: 'Panggil catatan cepat yang tersimpan',
    usage: '<nama>',
    run(c) {
      const key = cleanKey(c.args[0])
      const shelf = shelfOf(botKeyOf(c))
      if (!key || !Object.hasOwn(shelf, key)) {
        const keys = Object.keys(shelf).sort()
        return c.reply(
          keys.length
            ? `❌ Catatan tidak ditemukan.\nDaftar tersedia: ${keys.slice(0, 25).map((k) => `*${k}*`).join(', ')}`
            : `Belum ada catatan tersimpan. Owner bisa menambah dengan ${c.prefix}addnote <nama> <isi>.`,
        )
      }
      return c.reply(shelf[key].text)
    },
  },
  {
    ...T,
    cmd: ['listnote', 'notes', 'daftarcatatan'],
    desc: 'Lihat semua daftar catatan cepat tersimpan',
    run(c) {
      const shelf = shelfOf(botKeyOf(c))
      const entries = Object.entries(shelf).sort((a, b) => a[0].localeCompare(b[0]))
      if (!entries.length) {
        return c.reply(`Belum ada catatan tersimpan.\nTambah catatan: ${c.prefix}addnote <nama> <isi>`)
      }
      const rows = entries.map(([k, v], i) => {
        const preview = String(v.text || '').replace(/\s+/g, ' ').slice(0, 45)
        return `${i + 1}. *${k}* — ${preview}${v.text.length > 45 ? '…' : ''}`
      })
      return c.reply(`📝 *DAFTAR CATATAN (${entries.length})*\n\n${rows.join('\n')}\n\nPanggil: ${c.prefix}note <nama>`)
    },
  },
  {
    ...T,
    owner: true,
    cmd: ['delnote', 'hapusnote'],
    desc: 'Hapus catatan cepat',
    usage: '<nama>',
    run(c) {
      const key = cleanKey(c.args[0])
      const shelf = shelfOf(botKeyOf(c))
      if (!key || !Object.hasOwn(shelf, key)) return c.reply(`❌ Catatan *${c.args[0] || ''}* tidak ditemukan.`)
      delete shelf[key]
      col.save()
      return c.reply(`🗑️ Catatan *${key}* dihapus.`)
    },
  },
]
