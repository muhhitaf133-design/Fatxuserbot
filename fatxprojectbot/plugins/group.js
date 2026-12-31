import { clearGroupCache } from '../lib/handler.js'
import { extractPhones, getCachedPn, isLidJid, normJid, normalizePhone } from '../lib/phone.js'
import { num, parseOnOff } from '../lib/utils.js'

const G = { category: 'Grup', group: true }
const A = { ...G, admin: true }
const AB = { ...A, botAdmin: true }

const members = (c) => c.meta.participants.map((p) => p.id)
const displayJid = (c, j) => {
  const n = normJid(j)
  const p = c.meta?.participants?.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(normJid).includes(n))
  if (p?.phoneNumber) return p.phoneNumber
  return (isLidJid(j) ? getCachedPn(j) : j) || j
}
const matchParticipantId = (c, j) => {
  const n = normJid(j)
  const p = c.meta?.participants?.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(normJid).includes(n))
  return p?.id || j
}
const buildTags = (c, ids) => {
  const mentions = ids.map((j) => displayJid(c, j))
  return { text: mentions.map((j) => `• @${num(j)}`).join('\n'), mentions }
}

async function participantsUpdate(c, action, doneText) {
  const rawTargets = c.users()
  if (!rawTargets.length) return c.reply(`Tag, balas pesan, atau tulis nomor anggota.\nContoh: ${c.prefix}${c.command} @user`)
  const actionTargets = rawTargets.map((j) => matchParticipantId(c, j))
  const res = await c.sock.groupParticipantsUpdate(c.jid, actionTargets, action)
  clearGroupCache(c.jid)
  const ok = res.filter((r) => String(r.status) === '200').length
  const tg = buildTags(c, rawTargets)
  return c.reply(`${ok ? '✅' : '⚠️'} ${doneText}: ${ok}/${rawTargets.length}\n${tg.text}`, tg.mentions)
}

function toggle(c, key, label, extra) {
  const g = c.settings.groupData(c.jid)
  const v = parseOnOff(c.args[0])
  if (v === undefined) return c.reply(`${label}: *${g[key] ? 'ON' : 'OFF'}*\nGunakan: ${c.prefix}${c.command} on / off${extra || ''}`)
  c.settings.groupSet(c.jid, key, v)
  return c.reply(`✅ ${label}: *${v ? 'ON' : 'OFF'}*`)
}

export default [
  {
    ...A, cmd: ['tagall', 'everyone'], desc: 'Mention semua anggota', usage: '[pesan]',
    run(c) { const tg = buildTags(c, members(c)); return c.send({ text: `📢 *TAG ALL*\n${c.text ? c.text + '\n' : ''}\n${tg.text}`, mentions: tg.mentions }) },
  },
  {
    ...A, cmd: ['hidetag', 'ht', 'pengumuman'], desc: 'Mention semua anggota tanpa menampilkan daftar (teks/media)', usage: '<pesan>',
    async run(c) {
      const mentions = members(c)
      const media = c.quoted?.media ? await c.getMedia() : null
      const text = c.text || c.quoted?.text
      if (media) {
        const cap = c.text || media.caption || ''
        if (media.type === 'image') return c.send({ image: media.buffer, caption: cap, mentions })
        if (media.type === 'video') return c.send({ video: media.buffer, caption: cap, mentions })
        if (media.type === 'sticker') return c.send({ sticker: media.buffer, mentions })
        if (media.type === 'audio') return c.send({ audio: media.buffer, mimetype: media.mime || 'audio/ogg; codecs=opus', ptt: media.ptt, mentions })
        return c.send({ document: media.buffer, mimetype: media.mime || 'application/octet-stream', fileName: media.fileName || 'file', caption: cap, mentions })
      }
      if (!text) return c.reply(`Contoh: ${c.prefix}hidetag Rapat jam 8 malam (atau balas foto/video/teks)`)
      return c.send({ text, mentions })
    },
  },
  { ...AB, cmd: ['kick', 'keluarkan'], desc: 'Keluarkan anggota', usage: '<@user>', run: (c) => participantsUpdate(c, 'remove', 'Dikeluarkan') },
  {
    ...AB, cmd: ['add', 'tambah'], desc: 'Tambah anggota lewat nomor', usage: '<nomor>',
    async run(c) {
      const nums = extractPhones(c.text)
      if (!nums.length) return c.reply(`Contoh: ${c.prefix}add 6281234567890`)
      const res = await c.sock.groupParticipantsUpdate(c.jid, nums.map((n) => `${n}@s.whatsapp.net`), 'add')
      clearGroupCache(c.jid)
      const rows = res.map((r) => `${String(r.status) === '200' ? '✅' : r.status === '403' ? '📨 butuh undangan' : r.status === '408' ? '⏳ baru keluar' : '❌'} +${normalizePhone(r.jid) || num(r.jid)}`)
      return c.reply(`➕ *Hasil tambah anggota*\n${rows.join('\n')}`)
    },
  },
  { ...AB, cmd: ['promote', 'jadiadmin'], desc: 'Jadikan admin', usage: '<@user>', run: (c) => participantsUpdate(c, 'promote', 'Dijadikan admin') },
  { ...AB, cmd: ['demote', 'copotadmin'], desc: 'Copot admin', usage: '<@user>', run: (c) => participantsUpdate(c, 'demote', 'Dicopot dari admin') },
  {
    ...AB, cmd: ['group', 'gc'], desc: 'Buka / tutup grup', usage: '<open|close>',
    async run(c) {
      const v = (c.args[0] || '').toLowerCase()
      if (!['open', 'close', 'buka', 'tutup'].includes(v)) return c.reply(`Gunakan: ${c.prefix}${c.command} open  atau  close`)
      const open = ['open', 'buka'].includes(v)
      await c.sock.groupSettingUpdate(c.jid, open ? 'not_announcement' : 'announcement')
      clearGroupCache(c.jid)
      return c.reply(open ? '🔓 Grup dibuka, semua anggota boleh chat.' : '🔒 Grup ditutup, hanya admin yang boleh chat.')
    },
  },
  {
    ...AB, cmd: ['linkgc', 'linkgrup'], desc: 'Ambil link undangan grup',
    async run(c) {
      return c.reply(`🔗 https://chat.whatsapp.com/${await c.sock.groupInviteCode(c.jid)}`)
    },
  },
  {
    ...AB, cmd: ['revoke', 'resetlink'], desc: 'Reset link undangan grup',
    async run(c) {
      await c.sock.groupRevokeInvite(c.jid)
      return c.reply('✅ Link undangan lama dicabut. Ambil yang baru dengan ' + c.prefix + 'linkgc')
    },
  },
  {
    ...AB, cmd: ['setname', 'namagrup'], desc: 'Ganti nama grup', usage: '<nama>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}setname Keluarga Besar`)
      await c.sock.groupUpdateSubject(c.jid, c.text)
      clearGroupCache(c.jid)
      return c.reply('✅ Nama grup diperbarui.')
    },
  },
  {
    ...AB, cmd: ['setdesc', 'deskgrup'], desc: 'Ganti deskripsi grup', usage: '<teks>',
    async run(c) {
      await c.sock.groupUpdateDescription(c.jid, c.text)
      clearGroupCache(c.jid)
      return c.reply('✅ Deskripsi grup diperbarui.')
    },
  },
  {
    ...AB, cmd: ['setppgc', 'fotogrup'], desc: 'Ganti foto grup (kirim/balas foto)',
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply('Kirim atau balas sebuah foto.')
      await c.sock.updateProfilePicture(c.jid, media.buffer)
      return c.reply('✅ Foto grup diperbarui.')
    },
  },
  {
    ...G, cmd: ['ginfo', 'infogrup'], desc: 'Informasi grup',
    run(c) {
      const m = c.meta
      const admins = m.participants.filter((p) => p.admin)
      return c.reply(
        `👥 *${m.subject}*\n\n🆔 ${m.id}\n👤 Anggota: ${m.participants.length}\n🛡️ Admin: ${admins.length}\n` +
          `📅 Dibuat: ${m.creation ? new Date(m.creation * 1000).toLocaleDateString('id-ID') : '-'}\n` +
          `🔒 Chat: ${m.announce ? 'Hanya admin' : 'Semua anggota'}\n\n📝 ${m.desc || 'Tidak ada deskripsi'}`,
      )
    },
  },
  {
    ...G, cmd: ['listadmin', 'admins'], desc: 'Daftar admin grup',
    run(c) {
      const ids = c.meta.participants.filter((p) => p.admin).map((p) => p.id)
      const tg = buildTags(c, ids)
      return c.reply(`🛡️ *Admin grup*\n\n${tg.text}`, tg.mentions)
    },
  },
  {
    ...AB, cmd: ['del', 'delete', 'hapus'], desc: 'Hapus pesan (balas pesannya)',
    async run(c) {
      if (!c.quoted) return c.reply(`Balas pesan yang ingin dihapus dengan ${c.prefix}del`)
      await c.sock.sendMessage(c.jid, { delete: c.quoted.key })
    },
  },
  {
    ...A, cmd: ['welcome', 'sambutan'], desc: 'Pesan sambutan anggota baru/keluar', usage: '<on|off>',
    run: (c) => toggle(c, 'welcome', 'Welcome', `\nUbah teks: ${c.prefix}setwelcome Halo @user di @group`),
  },
  {
    ...A, cmd: ['setwelcome'], desc: 'Atur teks sambutan (@user, @group)', usage: '<teks>',
    run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}setwelcome Halo @user, selamat datang di @group!`)
      c.settings.groupSet(c.jid, 'welcomeText', c.text)
      return c.reply('✅ Teks sambutan disimpan.')
    },
  },
  {
    ...A, cmd: ['antilink'], desc: 'Hapus link grup lain (on / kick / off)', usage: '<on|kick|off>',
    run(c) {
      const a = (c.args[0] || '').toLowerCase()
      if (!['on', 'off', 'kick'].includes(a)) return c.reply(`Status: *${c.settings.groupData(c.jid).antilink || 'off'}*\nGunakan: ${c.prefix}antilink on | kick | off\n(bot harus admin)`)
      c.settings.groupSet(c.jid, 'antilink', a === 'off' ? false : a)
      return c.reply(`✅ Antilink: *${a.toUpperCase()}*`)
    },
  },
  {
    ...A, cmd: ['anticrashgc', 'anticrashgrup'], desc: 'Hapus pesan crash/virtex di grup ini', usage: '<on|off>',
    run: (c) => toggle(c, 'antiCrash', 'Anti Crash Grup', '\n(bot harus admin untuk menghapus pesan)'),
  },
  {
    ...A, cmd: ['antitagsw', 'antistatus'], desc: 'Hapus pesan tag/mention status WA di grup', usage: '<on|off>',
    run: (c) => toggle(c, 'antiTagSw', 'Anti Tag Status WA', '\n(bot harus admin untuk menghapus pesan)'),
  },
]
