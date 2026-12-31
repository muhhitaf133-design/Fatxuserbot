import {
  approveSaleRequest,
  canSellRole,
  createSaleRequest,
  getUserRole,
  grantTelegramAccess,
  listPendingRequests,
  listRegisteredUsers,
  rejectSaleRequest,
  revokeTelegramAccess,
  revokeUser,
  ROLES,
} from '../lib/access.js'
import { notifyDeveloperTelegram } from '../lib/telegram.js'
import { boldFont, num, parseOnOff } from '../lib/utils.js'

const A = { category: 'Owner' }

// Database berbayar (akun/role) hanya diakses dari bot utama; di jadibot hanya dipakai untuk menjalankan .jadibot.
const MAIN_ONLY = new Set(['myrole', 'adduser', 'approve', 'reject', 'pending', 'listuser', 'deluser', 'tgallow', 'tgrevoke'])

const plugins = [
  {
    cmd: ['myrole', 'cekrole', 'role'],
    category: 'Info',
    desc: 'Lihat role akun Anda dan hak penjualan akun',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      if (!role) return c.reply('Nomor Anda belum terdaftar di database berbayar FATX.')
      const sellable = ROLES.filter((r) => canSellRole(role, r))
      return c.reply(
        `🪪 *${boldFont('INFO ROLE')}*\n\n` +
          `Role Anda: *${role.toUpperCase()}*\n` +
          `Dapat menjual role: ${sellable.length ? sellable.map((r) => `*${r}*`).join(', ') : 'Tidak ada'}`,
      )
    },
  },
  {
    ...A,
    owner: false,
    cmd: ['adduser', 'jualakun', 'jualrole', 'daftaruser'],
    desc: 'Ajukan atau daftarkan nomor berbayar awalan 62 (sesuai hirarki role)',
    usage: '<62xxx> <role>',
    async run(c) {
      const sellerRole = getUserRole(c.sender.pn || c.sender.id)
      if (!sellerRole) return c.reply('Akun Anda belum terdaftar.')
      const [targetNumber, targetRole = 'basic'] = c.args
      if (!targetNumber) {
        return c.reply(`Contoh: ${c.prefix}adduser 6281234567890 member\nRole: ${ROLES.filter((r) => r !== 'developer').join(', ')}`)
      }
      const res = createSaleRequest({
        sellerId: c.sender.pn || c.sender.id,
        sellerName: c.pushName,
        sellerRole,
        targetNumber,
        targetRole,
        source: 'whatsapp',
      })
      if (!res.ok) return c.reply(`❌ ${res.reason}`)
      if (res.instant) return c.reply(`✅ Nomor *+${res.number}* aktif dengan role *${res.role}*.`)
      await notifyDeveloperTelegram(
        `Pengajuan akun baru [${res.request.id}] dari ${res.request.sellerName} (+${num(res.request.sellerId)}) [${sellerRole}]: +${res.request.targetNumber} -> ${res.request.targetRole}\nSetujui: /approve ${res.request.id}`,
      )
      return c.reply(
        `⏳ Pengajuan *${res.request.id}* dibuat untuk *+${res.request.targetNumber}* (role *${res.request.targetRole}*).\n` +
          `Menunggu persetujuan Developer / atasan (\`${c.prefix}approve ${res.request.id}\`).`,
      )
    },
  },
  {
    ...A,
    owner: false,
    cmd: ['approve', 'setuju', 'acc'],
    desc: 'Setujui pengajuan pembuatan/penjualan akun role',
    usage: '<id_pengajuan>',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      if (!role) return c.reply('Akun Anda belum terdaftar.')
      const res = approveSaleRequest(c.args[0], c.sender.pn || c.sender.id, role)
      return c.reply(
        res.ok
          ? `✅ Pengajuan *${res.request.id}* disetujui. Nomor *+${res.request.targetNumber}* sekarang role *${res.request.targetRole}*.`
          : `❌ ${res.reason}`,
      )
    },
  },
  {
    ...A,
    owner: false,
    cmd: ['reject', 'tolakakun'],
    desc: 'Tolak pengajuan pembuatan akun',
    usage: '<id_pengajuan>',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      if (!role) return c.reply('Akun Anda belum terdaftar.')
      const res = rejectSaleRequest(c.args[0], c.sender.pn || c.sender.id, role)
      return c.reply(res.ok ? `❌ Pengajuan *${res.request.id}* ditolak.` : `❌ ${res.reason}`)
    },
  },
  {
    ...A,
    owner: false,
    cmd: ['pending', 'listpending'],
    desc: 'Lihat daftar pengajuan penjualan akun yang menunggu persetujuan',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      if (!role || !['developer', 'high_owner', 'owner'].includes(role)) return c.reply('Khusus Developer / High Owner / Owner.')
      const list = listPendingRequests()
      if (!list.length) return c.reply('Tidak ada pengajuan menunggu persetujuan.')
      const rows = list.map((r) => `• *${r.id}*: +${r.targetNumber} (${r.targetRole}) oleh ${r.sellerName} [${r.sellerRole}]`)
      return c.reply(`📋 *${boldFont('PENGAJUAN AKUN')}*\n\n${rows.join('\n')}\n\nSetujui: \`${c.prefix}approve <id>\``)
    },
  },
  {
    ...A,
    owner: false,
    cmd: ['listuser', 'listakses', 'daftarakses'],
    desc: 'Lihat semua nomor 62 yang terdaftar di database berbayar',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      if (!role || !['developer', 'high_owner', 'owner'].includes(role)) return c.reply('Khusus Developer / High Owner / Owner.')
      const list = listRegisteredUsers()
      if (!list.length) return c.reply('Belum ada nomor tambahan terdaftar.')
      const rows = list.map((u, i) => `${i + 1}. +${u.number} : *${u.role}*`)
      return c.reply(`👥 *${boldFont('DATABASE AKSES')}*\n\n${rows.join('\n')}`)
    },
  },
  {
    ...A,
    owner: false,
    cmd: ['deluser', 'hapususer', 'hapusakses'],
    desc: 'Hapus akses nomor dari database',
    usage: '<62xxx>',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      if (!role) return c.reply('Akun Anda belum terdaftar.')
      const res = revokeUser(c.args[0], role)
      return c.reply(res.ok ? `✅ Akses +${res.number} (${res.role}) dihapus.` : `❌ ${res.reason}`)
    },
  },
  {
    ...A,
    cmd: ['tgallow', 'beritg'],
    desc: 'Beri akses bot Telegram ke ID tertentu (khusus Developer)',
    usage: '<tg_id> [role]',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      const res = grantTelegramAccess(c.args[0], c.args[1] || 'owner', role)
      return c.reply(res.ok ? `✅ ID Telegram *${res.tgId}* diberi akses (${res.role}).` : `❌ ${res.reason}`)
    },
  },
  {
    ...A,
    cmd: ['tgrevoke', 'cabuttg'],
    desc: 'Cabut akses bot Telegram dari ID tertentu (khusus Developer)',
    usage: '<tg_id>',
    run(c) {
      const role = getUserRole(c.sender.pn || c.sender.id)
      const res = revokeTelegramAccess(c.args[0], role)
      return c.reply(res.ok ? `✅ Akses Telegram *${res.tgId}* dicabut.` : `❌ ${res.reason}`)
    },
  },
  {
    ...A,
    owner: true, // sebelumnya tanpa pengecekan: siapa pun bisa mematikan mode berbayar
    cmd: ['paidmode', 'berbayar'],
    desc: 'Aktifkan/matikan kewajiban terdaftar database berbayar untuk memakai bot',
    usage: '<on|off>',
    run(c) {
      const v = parseOnOff(c.args[0])
      if (v === undefined) return c.reply(`Status mode berbayar: *${c.settings.get('paidMode') ? 'ON' : 'OFF'}*\nUbah: ${c.prefix}paidmode on / off`)
      c.settings.set('paidMode', v)
      return c.reply(`✅ Mode berbayar (wajib terdaftar database): *${v ? 'ON' : 'OFF'}*`)
    },
  },
]

export default plugins.map((p) => (MAIN_ONLY.has(p.cmd[0]) ? { ...p, mainOnly: true } : p))
