import config from '../config.js'
import {
  approveSaleRequest,
  createSaleRequest,
  getTelegramRole,
  grantTelegramAccess,
  listPendingRequests,
  listRegisteredUsers,
  normalize62,
  rejectSaleRequest,
  revokeTelegramAccess,
  revokeUser,
} from './access.js'
import { BRAND, DEVELOPER_TG, INLINE_LABEL } from './brand.js'
import {
  backupDatabaseToGitHub,
  getGithubBackupStatus,
  restoreDatabaseFromGitHub,
  setGithubConfig,
} from './githubBackup.js'
import { listJadibots, startJadibot, stopJadibot } from './jadibot.js'
import { generateBratImage, generateBratVideo } from './brat.js'
import { log } from './utils.js'

let activeToken = ''

async function callTgApi(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35000),
  })
  return res.json()
}

async function sendTgSticker(token, chatId, buffer, filename = 'sticker.webp') {
  const form = new FormData()
  form.append('chat_id', String(chatId))
  form.append('sticker', new Blob([buffer]), filename)
  const res = await fetch(`https://api.telegram.org/bot${token}/sendSticker`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(35000),
  })
  return res.json()
}

export async function notifyDeveloperTelegram(text) {
  const token = activeToken || config.telegram?.token
  if (!token) return false
  return callTgApi(token, 'sendMessage', {
    chat_id: DEVELOPER_TG,
    text: `${text}\n\n${INLINE_LABEL.replace(/_/g, '')}`,
  }).catch(() => false)
}

export async function handleTelegramUpdate(update, deps = {}) {
  const msg = update?.message || update?.edited_message
  if (!msg?.from?.id || !msg?.text) return { handled: false, reason: 'no_message' }

  const fromId = String(msg.from.id)
  const chatId = msg.chat?.id || fromId
  const role = getTelegramRole(fromId)

  // Strictly ignore unauthorized Telegram users; only Developer (8196418998) and approved IDs receive replies.
  if (!role) return { handled: false, reason: 'unauthorized' }

  const send = deps.sendMessage || ((text) => callTgApi(activeToken || config.telegram?.token, 'sendMessage', { chat_id: chatId, text }))
  const sendSticker = deps.sendSticker || ((buf, filename) => sendTgSticker(activeToken || config.telegram?.token, chatId, buf, filename))
  const reply = (text) => send(`${text}\n\n${INLINE_LABEL.replace(/_/g, '')}`)

  const parts = msg.text.trim().split(/\s+/)
  const cmd = parts[0].split('@')[0].toLowerCase()
  const args = parts.slice(1)

  if (cmd === '/start' || cmd === '/menu') {
    const users = listRegisteredUsers().length
    const pending = listPendingRequests().length
    const jadibots = listJadibots().length
    await reply(
      `FATX Telegram Control\n` +
        `ID Anda: ${fromId} | Role: ${role.toUpperCase()}\n` +
        `Terdaftar: ${users} nomor | Pending: ${pending} | Jadibot aktif: ${jadibots}\n\n` +
        `Perintah:\n` +
        `/add <62xxx> <role> : ajukan / tambah nomor\n` +
        `/del <62xxx> : hapus akses nomor\n` +
        `/list : lihat daftar nomor terdaftar\n` +
        `/pending : lihat pengajuan akun\n` +
        `/approve <id> | /reject <id> : proses pengajuan\n` +
        `/jadibot <62xxx> | /stopjadibot <62xxx> | /listjadibot\n` +
        `/brat <teks> | /bratgreen <teks> | /bratvid <teks>\n` +
        `/backupdb | /restoredb | /dbstatus | /setgithub <repo> <token>\n` +
        `/tgallow <tgId> <role> | /tgrevoke <tgId> (Developer)`,
    )
    return { handled: true, cmd }
  }

  if (cmd === '/add') {
    const [targetNumber, targetRole = 'basic'] = args
    const res = createSaleRequest({
      sellerId: `tg:${fromId}`,
      sellerName: msg.from.username || msg.from.first_name || fromId,
      sellerRole: role,
      targetNumber,
      targetRole,
      source: 'telegram',
    })
    if (!res.ok) {
      await reply(`Gagal: ${res.reason}`)
      return { handled: true, cmd, ok: false }
    }
    if (res.instant) {
      await reply(`Nomor +${res.number} langsung aktif dengan role ${res.role}.`)
    } else {
      await reply(`Pengajuan ${res.request.id} dibuat untuk +${res.request.targetNumber} (${res.request.targetRole}). Menunggu persetujuan Developer (/approve ${res.request.id}).`)
      if (fromId !== DEVELOPER_TG && deps.notifyDev) {
        await deps.notifyDev(`Permintaan akun baru [${res.request.id}] oleh TG ${fromId} (${role}): +${res.request.targetNumber} -> ${res.request.targetRole}`)
      }
    }
    return { handled: true, cmd, ok: true }
  }

  if (cmd === '/del') {
    const res = revokeUser(args[0], role)
    await reply(res.ok ? `Akses +${res.number} (${res.role}) dihapus.` : `Gagal: ${res.reason}`)
    return { handled: true, cmd, ok: res.ok }
  }

  if (cmd === '/list') {
    const list = listRegisteredUsers()
    const body = list.length
      ? list.map((u, i) => `${i + 1}. +${u.number} : ${u.role} (oleh ${u.addedBy})`).join('\n')
      : 'Belum ada nomor tambahan terdaftar selain Developer.'
    await reply(`Daftar Nomor Terdaftar:\n${body}`)
    return { handled: true, cmd }
  }

  if (cmd === '/pending') {
    const list = listPendingRequests()
    const body = list.length
      ? list.map((r) => `ID ${r.id}: +${r.targetNumber} -> ${r.targetRole} (penjual: ${r.sellerName})`).join('\n')
      : 'Tidak ada pengajuan menunggu persetujuan.'
    await reply(`Pengajuan Menunggu Persetujuan:\n${body}`)
    return { handled: true, cmd }
  }

  if (cmd === '/approve') {
    const res = approveSaleRequest(args[0], `tg:${fromId}`, role)
    await reply(res.ok ? `Disetujui [${res.request.id}]: +${res.request.targetNumber} sekarang role ${res.request.targetRole}.` : `Gagal: ${res.reason}`)
    return { handled: true, cmd, ok: res.ok }
  }

  if (cmd === '/reject') {
    const res = rejectSaleRequest(args[0], `tg:${fromId}`, role)
    await reply(res.ok ? `Pengajuan [${res.request.id}] ditolak.` : `Gagal: ${res.reason}`)
    return { handled: true, cmd, ok: res.ok }
  }

  if (cmd === '/tgallow') {
    const res = grantTelegramAccess(args[0], args[1] || 'owner', role)
    await reply(res.ok ? `Akses Telegram ${res.tgId} diberikan dengan role ${res.role}.` : `Gagal: ${res.reason}`)
    return { handled: true, cmd, ok: res.ok }
  }

  if (cmd === '/tgrevoke') {
    const res = revokeTelegramAccess(args[0], role)
    await reply(res.ok ? `Akses Telegram ${res.tgId} dicabut.` : `Gagal: ${res.reason}`)
    return { handled: true, cmd, ok: res.ok }
  }

  if (cmd === '/jadibot') {
    const clean = normalize62(args[0])
    if (!clean) {
      await reply('Format: /jadibot 6281234567890')
      return { handled: true, cmd, ok: false }
    }
    const starter = deps.startJadibot || startJadibot
    const res = await starter(clean, {
      onPairingCode: async (code) => {
        await reply(`Kode Pairing Jadibot +${clean}: ${code}`)
      },
      onConnected: async () => {
        await reply(`Jadibot +${clean} berhasil terhubung.`)
      },
    })
    if (!res?.ok) await reply(`Gagal: ${res?.reason || 'tidak bisa memulai jadibot'}`)
    else if (!res.pairingCode) await reply(`Jadibot +${res.number} berjalan (session tersimpan).`)
    return { handled: true, cmd }
  }

  if (cmd === '/stopjadibot') {
    const res = await (deps.stopJadibot || stopJadibot)(args[0])
    await reply(res.ok ? `Jadibot +${res.number} dihentikan.` : `Gagal: ${res.reason}`)
    return { handled: true, cmd }
  }

  if (cmd === '/listjadibot') {
    const list = listJadibots()
    await reply(list.length ? list.map((j, i) => `${i + 1}. +${j.number} (${j.status})`).join('\n') : 'Belum ada sesi jadibot aktif.')
    return { handled: true, cmd }
  }

  if (cmd === '/setgithub') {
    if (role !== 'developer') {
      await reply('Khusus Developer untuk mengatur repo & token GitHub.')
      return { handled: true, cmd, ok: false }
    }
    const [repo, token, branch = 'main', basePath = 'database'] = args
    if (!repo || !token) {
      await reply('Format: /setgithub <owner/repo> <github_token> [branch]')
      return { handled: true, cmd, ok: false }
    }
    const saved = setGithubConfig({ repo, token, branch, basePath, enabled: true })
    if (!saved.ok) {
      await reply(`Gagal: ${saved.reason}`)
      return { handled: true, cmd, ok: false }
    }
    const testRes = await backupDatabaseToGitHub({ force: true })
    await reply(
      testRes.ok
        ? `GitHub backup aktif (tiap 1 jam) -> ${testRes.repo} (${testRes.branch}/${testRes.basePath}). Diunggah: ${testRes.uploaded.length} file.`
        : `Config tersimpan (${saved.config.repo}), namun tes upload gagal: ${testRes.reason}`,
    )
    return { handled: true, cmd, ok: testRes.ok }
  }

  if (cmd === '/backupdb') {
    if (!['developer', 'high_owner', 'owner'].includes(role)) {
      await reply('Khusus Developer / High Owner / Owner.')
      return { handled: true, cmd, ok: false }
    }
    const force = (args[0] || '').toLowerCase() === 'force'
    const res = await backupDatabaseToGitHub({ force })
    if (!res.ok) {
      await reply(res.reason === 'not_configured' ? 'Repo/token GitHub belum diatur. Gunakan /setgithub <owner/repo> <token>.' : `Gagal backup DB: ${res.reason}`)
      return { handled: true, cmd, ok: false }
    }
    await reply(`Backup GitHub selesai -> ${res.repo} (${res.branch}/${res.basePath}). Diunggah: ${res.uploaded.length} file, tetap: ${res.unchanged} file.`)
    return { handled: true, cmd, ok: true }
  }

  if (cmd === '/restoredb') {
    if (role !== 'developer') {
      await reply('Khusus Developer untuk restore database dari GitHub.')
      return { handled: true, cmd, ok: false }
    }
    const res = await restoreDatabaseFromGitHub({ onlyMissing: false })
    if (!res.ok) {
      await reply(res.reason === 'not_configured' ? 'Repo/token GitHub belum diatur.' : `Gagal restore DB: ${res.reason}`)
      return { handled: true, cmd, ok: false }
    }
    await reply(res.empty ? 'Folder backup di GitHub masih kosong.' : `Database dipulihkan dari ${res.repo} (${res.restored.length} file: ${res.restored.join(', ')}).`)
    return { handled: true, cmd, ok: true }
  }

  if (cmd === '/dbstatus') {
    const s = getGithubBackupStatus()
    const fmt = (t) => (t ? new Date(t).toLocaleString('id-ID', { timeZone: config.bot.timezone || 'Asia/Makassar' }) : '-')
    await reply(
      `Status GitHub DB Backup:\n` +
        `Status: ${s.configured ? (s.enabled ? 'AKTIF' : 'NONAKTIF') : 'BELUM DIATUR'}\n` +
        `Repo: ${s.repo || '-'} (${s.branch}/${s.basePath})\n` +
        `Token: ${s.maskedToken}\n` +
        `Interval: ${Math.round(s.intervalMs / 60_000)} menit\n` +
        `Terakhir: ${fmt(s.lastRunAt)} (${s.lastStatus})` +
        (s.lastError ? `\nError: ${s.lastError}` : ''),
    )
    return { handled: true, cmd }
  }

  if (cmd === '/brat' || cmd === '/bratgreen') {
    const text = args.join(' ').trim()
    if (!text) {
      await reply(`Contoh:\n${cmd} lagi santai`)
      return { handled: true, cmd, ok: false }
    }
    try {
      const isGreen = cmd === '/bratgreen'
      const { buffer } = await generateBratImage(text, {
        bg: isGreen ? '#8ace00' : '#ffffff',
        useApi: !isGreen,
      })
      await sendSticker(buffer, `brat_${Date.now()}.webp`)
      return { handled: true, cmd, ok: true }
    } catch (e) {
      log('TG brat error:', e.message)
      await reply('❌ Gagal generate sticker brat.')
      return { handled: true, cmd, ok: false }
    }
  }

  if (cmd === '/bratvid' || cmd === '/bratvideo') {
    const text = args.join(' ').trim()
    if (!text) {
      await reply('⚠️ Contoh:\n/bratvid halo semuanya')
      return { handled: true, cmd, ok: false }
    }
    await send('🎬 Lagi bikin sticker videonya bre...')
    try {
      const { buffer, ext } = await generateBratVideo(text, { bg: '#ffffff', format: 'webm' })
      await sendSticker(buffer, `bratvid_${Date.now()}.${ext}`)
      return { handled: true, cmd, ok: true }
    } catch (e) {
      log('TG bratvid error:', e.message)
      await reply('❌ Gagal generate sticker video.')
      return { handled: true, cmd, ok: false }
    }
  }

  await reply(`Perintah ${cmd} tidak dikenal. Ketik /menu untuk daftar perintah.`)
  return { handled: true, cmd }
}

export function startTelegramBot() {
  const token = String(config.telegram?.token || process.env.TELEGRAM_TOKEN || '').trim()
  if (!token) return null
  activeToken = token
  let offset = 0
  let stopped = false

  const poll = async () => {
    while (!stopped) {
      try {
        const res = await callTgApi(token, 'getUpdates', { offset, timeout: 25 })
        for (const u of res?.result || []) {
          offset = Math.max(offset, u.update_id + 1)
          await handleTelegramUpdate(u, { notifyDev: notifyDeveloperTelegram }).catch((e) => log('TG handler error:', e.message))
        }
      } catch (e) {
        log('TG poll:', e.message)
        await new Promise((r) => setTimeout(r, 5000))
      }
    }
  }
  poll()
  log('🤖 Telegram bot aktif')
  return () => { stopped = true }
}
