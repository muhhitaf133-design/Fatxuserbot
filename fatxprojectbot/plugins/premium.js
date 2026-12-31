// Akses pemakai per bot: .addprem (orang) dan .addpremgrup (grup).
// Daftar disimpan di pengaturan bot itu sendiri (bot utama / tiap jadibot terpisah),
// jadi hanya terbaca oleh bot yang bersangkutan.
import { extractPhones } from '../lib/phone.js'
import { boldFont } from '../lib/utils.js'

const P = { category: 'Owner', owner: true }

const targetsOf = async (c) => {
  const out = new Set(extractPhones(c.text))
  for (const r of await c.resolveUsers()) if (r.number) out.add(r.number)
  return [...out].filter(Boolean)
}

async function addUsers(c) {
  const list = await targetsOf(c)
  if (!list.length) return c.reply(`Tag, balas pesan, atau ketik nomornya.\nContoh: ${c.prefix}addprem @user\n${c.prefix}addprem 6281234567890\nUntuk grup ini: ${c.prefix}addpremgrup`)
  const cur = c.settings.get('premUsers') || []
  const added = list.filter((n) => !cur.includes(n))
  c.settings.set('premUsers', [...cur, ...added])
  return c.reply(
    `✅ Akses ditambahkan untuk ${added.length ? added.map((n) => `*+${n}*`).join(', ') : '(sudah terdaftar semua)'}.\nMereka kini bisa memakai bot ini.`,
  )
}

function addGroup(c) {
  if (!c.isGroup) return c.reply(`Gunakan di dalam grup yang ingin diberi akses.\nContoh: ${c.prefix}addpremgrup`)
  const cur = c.settings.get('premGroups') || []
  if (cur.includes(c.jid)) return c.reply('Grup ini sudah punya akses premium.')
  c.settings.set('premGroups', [...cur, c.jid])
  return c.reply('✅ Grup ini ditambahkan. Semua anggota grup sekarang bisa memakai bot ini.')
}

async function delUsers(c) {
  const list = await targetsOf(c)
  if (!list.length) return c.reply(`Contoh: ${c.prefix}delprem @user`)
  const cur = c.settings.get('premUsers') || []
  c.settings.set('premUsers', cur.filter((n) => !list.includes(n)))
  return c.reply(`🗑️ Akses dicabut: ${list.map((n) => `*+${n}*`).join(', ')}.`)
}

function delGroup(c) {
  if (!c.isGroup) return c.reply(`Gunakan di dalam grup yang ingin dicabut aksesnya: ${c.prefix}delpremgrup`)
  const cur = c.settings.get('premGroups') || []
  if (!cur.includes(c.jid)) return c.reply('Grup ini tidak ada di daftar premium.')
  c.settings.set('premGroups', cur.filter((g) => g !== c.jid))
  return c.reply('🗑️ Akses grup ini dicabut.')
}

export default [
  {
    ...P,
    cmd: ['addprem', 'addpremuser', 'tambahprem'],
    desc: 'Beri akses bot ini ke seorang pengguna (tag/balas/nomor). "addprem grup" = grup ini',
    usage: '<@user|nomor>  atau  grup',
    run(c) {
      if (['grup', 'group', 'gc', 'grub'].includes((c.args[0] || '').toLowerCase())) return addGroup(c)
      return addUsers(c)
    },
  },
  { ...P, cmd: ['addpremgrup', 'addpremgc', 'addpremgroup'], desc: 'Beri akses bot ini ke SEMUA anggota grup ini', run: addGroup },
  {
    ...P,
    cmd: ['delprem', 'delpremuser', 'hapusprem'],
    desc: 'Cabut akses pengguna (atau "delprem grup" untuk grup ini)',
    usage: '<@user|nomor>  atau  grup',
    run(c) {
      if (['grup', 'group', 'gc', 'grub'].includes((c.args[0] || '').toLowerCase())) return delGroup(c)
      return delUsers(c)
    },
  },
  { ...P, cmd: ['delpremgrup', 'delpremgc', 'delpremgroup'], desc: 'Cabut akses grup ini', run: delGroup },
  {
    ...P,
    cmd: ['listprem', 'daftarprem'],
    desc: 'Lihat daftar pengguna & grup yang punya akses ke bot ini',
    async run(c) {
      const users = c.settings.get('premUsers') || []
      const groups = c.settings.get('premGroups') || []
      const names = []
      for (const g of groups) {
        const meta = await c.sock.groupMetadata(g).catch(() => null)
        names.push(meta?.subject || g)
      }
      return c.reply(
        `💎 *${boldFont('AKSES BOT INI')}*\nMode berbayar: *${c.settings.get('paidMode') ? 'ON' : 'OFF'}*\n\n` +
          `👤 Pengguna (${users.length}):\n${users.length ? users.map((n) => `• +${n}`).join('\n') : '-'}\n\n` +
          `👥 Grup (${groups.length}):\n${names.length ? names.map((n) => `• ${n}`).join('\n') : '-'}`,
      )
    },
  },
]
