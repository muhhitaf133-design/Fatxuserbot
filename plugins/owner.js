import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import config from '../config.js'
import { loadPlugins } from '../lib/loader.js'
import { jidNormalizedUser } from '../lib/wa.js'
import { clearExpiredCaches } from '../lib/handler.js'
import { quickReply, sendFlow, singleSelect } from '../lib/flow.js'
import {
  backupDatabaseToGitHub,
  getGithubBackupStatus,
  restoreDatabaseFromGitHub,
  setGithubConfig,
} from '../lib/githubBackup.js'
import { getHealthReport, runManualHeal } from '../lib/healing.js'
import { clearMainSession } from '../lib/jadibot.js'
import { resolveToPn } from '../lib/phone.js'
import { DEFAULT_SUBBOT_PREFIX } from '../lib/prefix.js'
import { saveQrisPayment } from '../lib/qris.js'
import { fmtBytes, num, parseOnOff, rmFiles, sleep } from '../lib/utils.js'

const runExec = promisify(execFile)

const O = { category: 'Owner', owner: true }


const modeMap = { global: 'global', public: 'global', publik: 'global', pribadi: 'pribadi', self: 'pribadi' }
const setMode = (c, mode) => {
  c.settings.set('mode', mode)
  const open = !c.settings.get('paidMode')
  return c.reply(
    mode === 'global'
      ? `✅ Mode bot sekarang: *PUBLIC*\n${open ? '⚠️ Mode berbayar OFF: semua orang bisa memakai bot.' : `Bisa dipakai owner, pengguna yang diberi ${c.prefix}addprem, dan semua anggota grup yang diberi ${c.prefix}addpremgrup.`}`
      : '✅ Mode bot sekarang: *SELF*\nHanya akun bot ini (userbot) dan owner yang bisa memakai command. Pengguna/grup addprem diabaikan sampai mode PUBLIC.',
  )
}

// Simpan foto kiriman owner ke folder assets
async function saveAsset(c, name) {
  const media = await c.getMedia(['image'])
  if (!media) return false
  const sharp = (await import('sharp')).default
  fs.mkdirSync(config.assetsDir, { recursive: true })
  for (const e of ['jpg', 'jpeg', 'png', 'webp']) rmFiles(path.join(config.assetsDir, `${name}.${e}`))
  await sharp(media.buffer).rotate().jpeg({ quality: 92 }).toFile(path.join(config.assetsDir, `${name}.jpg`))
  return true
}

const toggles = {
  autoread: ['autoRead', 'Baca otomatis pesan masuk'],
  autotyping: ['autoTyping', 'Indikator "mengetik" saat memproses'],
  anticall: ['antiCall', 'Tolak panggilan masuk otomatis'],
  anticrash: ['antiCrash', 'Tolak & hapus pesan crash (virtex/bug WA)'],
  antiviewonce: ['antiViewOnce', 'Salin foto/video/audio sekali-lihat yang Anda terima'],
  online: ['alwaysOnline', 'Selalu online (berlaku setelah restart)'],
}

// Perintah yang mengatur server/proses bot utama: tidak tersedia di jadibot (kecuali Developer).
const MAIN_ONLY = new Set(['device', 'setmenu', 'resetmenu', 'setmenuaudio', 'setqris', 'heal', 'setgithub', 'backupdb', 'restoredb', 'dbstatus', 'reload', 'update', 'restart', 'shutdown'])

const plugins = [
  {
    ...O,
    cmd: ['mode'],
    desc: 'Atur mode bot: public (pengguna/grup addprem) atau self (userbot & owner saja)',
    usage: '<global|pribadi>',
    run(c) {
      const m = modeMap[(c.args[0] || '').toLowerCase()]
      if (!m) return c.reply(`Mode saat ini: *${c.settings.get('mode') === 'pribadi' ? 'SELF (userbot & owner)' : 'PUBLIC (owner + addprem)'}*\nGunakan: ${c.prefix}self  atau  ${c.prefix}public`)
      return setMode(c, m)
    },
  },
  { ...O, cmd: ['self', 'pribadi'], desc: 'Mode SELF: hanya akun bot (userbot) dan owner yang bisa pakai command', run: (c) => setMode(c, 'pribadi') },
  { ...O, cmd: ['public', 'global'], desc: 'Mode PUBLIC: owner + pengguna/grup yang diberi akses (addprem/addpremgrup)', run: (c) => setMode(c, 'global') },

  {
    ...O,
    cmd: ['setprefix'],
    desc: 'Ganti prefix (boleh banyak, boleh huruf). Di jadibot hanya berlaku untuk nomor jadibot itu sendiri',
    usage: '<prefix1> [prefix2] ...',
    run(c) {
      const sub = c.subbotNumber
      const list = [...new Set(c.args.map((a) => a.trim()).filter((a) => a && a.length <= 5))]
      if (!list.length) return c.reply(`Prefix saat ini: ${c.prefixes.map((p) => `*${p}*`).join('  ')}\nContoh: ${c.prefix}setprefix . X !`)
      c.settings.set('prefix', list)
      return c.reply(`✅ Prefix${sub ? ' jadibot Anda' : ''} diubah: ${list.map((p) => `*${p}*`).join('  ')}\nCoba ketik: ${list[0]}menu`)
    },
  },
  {
    ...O,
    cmd: ['resetprefix'],
    desc: 'Kembalikan prefix ke awal (jadibot: titik)',
    run(c) {
      const sub = c.subbotNumber
      if (sub) {
        c.settings.set('prefix', [...DEFAULT_SUBBOT_PREFIX])
        return c.reply(`✅ Prefix jadibot dikembalikan ke: ${DEFAULT_SUBBOT_PREFIX.join('  ')}`)
      }
      c.settings.set('prefix', [...config.prefix])
      return c.reply(`✅ Prefix dikembalikan ke: ${config.prefix.join('  ')}`)
    },
  },

  ...Object.entries(toggles).map(([cmd, [key, desc]]) => ({
    ...O,
    cmd: [cmd],
    desc,
    usage: '<on|off>',
    run(c) {
      const v = parseOnOff(c.args[0])
      if (v === undefined) return c.reply(`${desc}\nStatus: *${c.settings.get(key) ? 'ON' : 'OFF'}*\nGunakan: ${c.prefix}${cmd} on / off`)
      c.settings.set(key, v)
      return c.reply(`✅ ${desc}: *${v ? 'ON' : 'OFF'}*`)
    },
  })),

  {
    ...O,
    cmd: ['votarget', 'targetvo', 'viewoncetarget'],
    desc: 'Atur tujuan salinan pesan sekali-lihat (self / chat / owner)',
    usage: '<self|chat|owner>',
    run(c) {
      const v = (c.args[0] || '').toLowerCase()
      if (!['self', 'chat', 'owner'].includes(v)) {
        return c.reply(
          `Tujuan salinan sekali-lihat saat ini: *${c.settings.get('viewOnceTarget')}*\n` +
            `Pilihan:\n• *self* — kirim ke chat akun bot sendiri\n• *chat* — balas di chat/grup asal\n• *owner* — kirim ke chat pribadi owner\n\n` +
            `Contoh: ${c.prefix}votarget owner`,
        )
      }
      c.settings.set('viewOnceTarget', v)
      return c.reply(`✅ Tujuan salinan sekali-lihat diubah ke: *${v}*`)
    },
  },
  {
    ...O,
    mainOnly: true,
    cmd: ['device', 'perangkat', 'platform'],
    desc: 'Atur profil perangkat tertaut (tablet / android / ipad / chrome)',
    usage: '<tablet|android|ipad|chrome> [repair]',
    async run(c) {
      const valid = ['tablet', 'android', 'ipad', 'chrome']
      const p = (c.args[0] || '').toLowerCase()
      const repair = c.args.some((a) => ['repair', 'reset', 'ulang'].includes(a.toLowerCase()))
      if (p === 'default') {
        c.settings.set('deviceProfileSet', false)
        c.settings.flush?.()
        return c.reply('✅ Kembali ke identitas perangkat bawaan. Berlaku setelah restart.')
      }
      if (!valid.includes(p)) {
        return c.reply(
          `📱 Profil perangkat saat ini: *${c.settings.get('deviceProfile') || 'tablet'}*\n\n` +
            `Pilihan:\n• *tablet* — Android Tablet (ANDROID_TABLET)\n• *android* — Android Companion\n• *ipad* — iPadOS (IPAD)\n• *chrome* — Ubuntu Chrome (Web)\n\n` +
            `Kembali ke bawaan: ${c.prefix}device default\n\nContoh:\n${c.prefix}device tablet\n${c.prefix}device tablet repair _(hapus sesi lama & minta kode pairing baru)_`,
        )
      }
      c.settings.set('deviceProfile', p)
      c.settings.set('deviceProfileSet', true)
      c.settings.flush?.()
      if (repair) {
        await c.reply(`📱 Profil diubah ke *${p}*. Menghapus sesi lama & meminta kode pairing baru...`)
        setTimeout(() => {
          clearMainSession()
          process.exit(2)
        }, 1000)
        return
      }
      return c.reply(`✅ Profil perangkat disimpan: *${p}*.\nAgar terbaca sebagai *${p}* di WhatsApp, lakukan pairing ulang dengan *${c.prefix}device ${p} repair*`)
    },
  },

  {
    ...O,
    cmd: ['settings', 'pengaturan'],
    desc: 'Lihat & ubah pengaturan bot dengan tombol ketuk',
    async run(c) {
      const s = c.settings.get
      const f = (v) => (v ? '✅' : '❌')
      const text =
        `⚙️ *Pengaturan ${config.bot.name}*\n\n` +
        `🔑 Prefix: ${c.prefixes.join('  ')}\n🌐 Mode: ${s('mode')}\n📱 Perangkat: ${s('deviceProfile') || 'tablet'}\n` +
        `${f(s('autoRead'))} Auto baca\n${f(s('autoTyping'))} Auto mengetik\n${f(s('alwaysOnline'))} Selalu online\n` +
        `${f(s('antiCall'))} Anti telepon\n${f(s('antiCrash'))} Anti pesan crash\n${f(s('antiViewOnce'))} Salin sekali-lihat (tujuan: ${s('viewOnceTarget')})\n` +
        `🚫 Diblokir bot: ${s('banned').length} nomor`

      const toggleRows = Object.entries(toggles).map(([cmd, [key, desc]]) => {
        const cur = Boolean(s(key))
        return {
          title: `${cur ? '✅' : '❌'} ${desc.slice(0, 30)}`,
          description: `Saat ini ${cur ? 'ON' : 'OFF'} • ketuk untuk ${cur ? 'matikan' : 'aktifkan'}`,
          id: `${c.prefix}${cmd} ${cur ? 'off' : 'on'}`,
        }
      })
      const modeRows = [
        { title: '🌐 Mode PUBLIC', description: 'Owner + user/grup terdaftar bisa memakai bot', id: `${c.prefix}public` },
        { title: '🔒 Mode SELF', description: 'Hanya akun bot & owner yang bisa memakai bot', id: `${c.prefix}self` },
      ]

      const sent = await sendFlow(c, {
        text,
        footer: 'Ketuk tombol di bawah untuk mengubah pengaturan',
        buttons: [
          singleSelect('⚙️ Ubah Pengaturan', [
            { title: 'Toggle Fitur', rows: toggleRows },
            { title: 'Mode Bot', rows: modeRows },
          ]),
          quickReply('🔄 Refresh', `${c.prefix}settings`),
        ],
      })
      if (!sent) return c.reply(text)
    },
  },

  {
    ...O,
    cmd: ['setmenu', 'setfoto'],
    desc: 'Ganti foto dashboard menu (kirim/balas foto)',
    async run(c) {
      if (!(await saveAsset(c, 'menu'))) return c.reply(`Kirim foto dengan caption ${c.prefix}setmenu, atau balas sebuah foto dengan perintah ini.`)
      return c.reply(`✅ Foto menu disimpan di ${config.assetsDir}/menu.jpg\nKetik ${c.prefix}menu untuk melihat hasilnya.`)
    },
  },
  {
    ...O,
    cmd: ['resetmenu'],
    desc: 'Hapus foto menu, kembali ke latar bawaan',
    run(c) {
      for (const e of ['jpg', 'jpeg', 'png', 'webp']) rmFiles(path.join(config.assetsDir, `menu.${e}`))
      return c.reply('✅ Foto menu dihapus. Dashboard memakai latar bawaan.')
    },
  },
  {
    ...O,
    cmd: ['setmenuaudio', 'setaudiomenu'],
    desc: 'Ganti audio sambutan perintah .menu (balas audio/video)',
    async run(c) {
      const media = await c.getMedia(['audio', 'video'])
      if (!media) return c.reply(`Balas audio/voice note/video dengan ${c.prefix}setmenuaudio`)
      const { ff } = await import('../lib/media.js')
      const { tmpFile } = await import('../lib/utils.js')
      fs.mkdirSync(config.assetsDir, { recursive: true })
      const src = tmpFile('bin')
      const out = path.join(config.assetsDir, 'menu.ogg')
      try {
        fs.writeFileSync(src, media.buffer)
        for (const e of ['mp3', 'm4a', 'opus', 'ogg']) rmFiles(path.join(config.assetsDir, `menu.${e}`))
        await ff(['-i', src, '-vn', '-t', '30', '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1', '-f', 'ogg', out])
        return c.reply(`✅ Audio menu disimpan di ${out}\nKetik ${c.prefix}menu untuk mencobanya.`)
      } finally {
        rmFiles(src)
      }
    },
  },
  {
    ...O,
    cmd: ['setqris'],
    desc: 'Simpan gambar QRIS toko (kirim/balas foto)',
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply(`Kirim foto QRIS dengan caption ${c.prefix}setqris, atau balas fotonya.`)
      const res = await saveQrisPayment({ imageBuffer: media.buffer })
      return c.reply(res.hasEmv
        ? `✅ QRIS disimpan & payload EMVCo terbaca. Pembeli bisa memakai ${c.prefix}qris atau ${c.prefix}pay <nominal>.`
        : `✅ Gambar QRIS disimpan. Pembeli bisa melihatnya dengan ${c.prefix}qris atau ${c.prefix}pay <nominal>.`)
    },
  },
  {
    ...O,
    cmd: ['setppbot'],
    desc: 'Ganti foto profil akun bot',
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply('Kirim atau balas sebuah foto.')
      await c.sock.updateProfilePicture(jidNormalizedUser(c.sock.user.id), media.buffer)
      return c.reply('✅ Foto profil diperbarui.')
    },
  },
  {
    ...O,
    cmd: ['setbio'],
    desc: 'Ganti info/bio akun bot',
    usage: '<teks>',
    async run(c) {
      if (!c.text) return c.reply(`Contoh: ${c.prefix}setbio Sedang online`)
      await c.sock.updateProfileStatus(c.text)
      return c.reply('✅ Bio diperbarui.')
    },
  },

  {
    ...O,
    cmd: ['ban'],
    desc: 'Blokir pengguna dari bot',
    usage: '<@user|nomor>',
    async run(c) {
      const raw = c.users()[0]
      if (!raw) return c.reply('Tag, balas, atau tulis nomor pengguna.')
      const r = await resolveToPn(c.rawSock || c.sock, raw, { meta: c.meta })
      const id = r.number || r.lidId || num(raw)
      const list = c.settings.get('banned')
      if (!list.includes(id)) c.settings.set('banned', [...list, id])
      return c.reply(`✅ ${r.number ? '+' + r.number : 'LID:' + id} diblokir dari bot.`)
    },
  },
  {
    ...O,
    cmd: ['unban'],
    desc: 'Buka blokir pengguna dari bot',
    usage: '<@user|nomor>',
    async run(c) {
      const raw = c.users()[0]
      if (!raw) return c.reply('Tag, balas, atau tulis nomor pengguna.')
      const r = await resolveToPn(c.rawSock || c.sock, raw, { meta: c.meta })
      const ids = new Set([r.number, r.lidId, num(raw)].filter(Boolean))
      c.settings.set('banned', c.settings.get('banned').filter((n) => !ids.has(String(n))))
      return c.reply(`✅ ${r.number ? '+' + r.number : num(raw)} dibuka blokirnya.`)
    },
  },
  {
    ...O,
    cmd: ['block'],
    desc: 'Blokir kontak di WhatsApp',
    usage: '<@user|nomor>',
    async run(c) {
      const raw = c.users()[0]
      if (!raw) return c.reply('Tag, balas, atau tulis nomor.')
      const r = await resolveToPn(c.rawSock || c.sock, raw, { meta: c.meta })
      await c.sock.updateBlockStatus(r.pn || r.lid || raw, 'block')
      return c.reply('✅ Kontak diblokir.')
    },
  },
  {
    ...O,
    cmd: ['unblock'],
    desc: 'Buka blokir kontak di WhatsApp',
    usage: '<@user|nomor>',
    async run(c) {
      const raw = c.users()[0]
      if (!raw) return c.reply('Tag, balas, atau tulis nomor.')
      const r = await resolveToPn(c.rawSock || c.sock, raw, { meta: c.meta })
      await c.sock.updateBlockStatus(r.pn || r.lid || raw, 'unblock')
      return c.reply('✅ Blokir kontak dibuka.')
    },
  },

  {
    ...O,
    cmd: ['join'],
    desc: 'Masuk grup lewat link undangan',
    usage: '<link>',
    async run(c) {
      const code = c.text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/)?.[1]
      if (!code) return c.reply('Kirim link undangan grup yang valid.')
      await c.sock.groupAcceptInvite(code)
      return c.reply('✅ Berhasil bergabung ke grup.')
    },
  },
  {
    ...O,
    group: true,
    cmd: ['leave', 'keluar'],
    desc: 'Bot keluar dari grup ini',
    async run(c) {
      await c.reply('👋 Sampai jumpa!')
      await c.sock.groupLeave(c.jid)
    },
  },
  {
    ...O,
    nolabel: true,
    cmd: ['bcgc', 'broadcastgrup'],
    desc: 'Kirim pesan ke semua grup (pakai jeda)',
    usage: '<teks>',
    async run(c) {
      const text = c.text || c.quoted?.text
      if (!text) return c.reply(`Contoh: ${c.prefix}bcgc Halo semuanya`)
      const groups = Object.keys(await c.sock.groupFetchAllParticipating()).slice(0, config.sales.maxBroadcast)
      await c.reply(`📢 Mengirim ke ${groups.length} grup (jeda ${config.sales.broadcastDelayMs / 1000} detik tiap grup)...`)
      let ok = 0
      for (const g of groups) {
        await c.sock.sendMessage(g, { text: `📢 *PENGUMUMAN*\n\n${text}` }).then(() => ok++).catch(() => {})
        await sleep(config.sales.broadcastDelayMs)
      }
      return c.reply(`✅ Selesai. Terkirim ke ${ok}/${groups.length} grup.`)
    },
  },

  {
    ...O,
    cmd: ['heal', 'health', 'kesehatan'],
    desc: 'Status kesehatan bot & jalankan pembersihan/auto-heal manual',
    usage: '[fix]',
    run(c) {
      if ((c.args[0] || '').toLowerCase() === 'fix') {
        const res = runManualHeal({ clearCaches: clearExpiredCaches })
        return c.reply(
          `🩹 *Auto-Heal Dijalankan*\n\n` +
            `• Berkas tmp dihapus: ${res.removed} (${fmtBytes(res.freedBytes)})\n` +
            `• Cache kedaluwarsa dibersihkan: ${res.cleared} entri`,
        )
      }
      const r = getHealthReport()
      const dataLines = r.dataIntegrity.map((d) => `${d.ok ? '✅' : '❌'} ${d.name} (${d.status})`).join('\n')
      const evLines = r.recentEvents.length
        ? r.recentEvents.map((e) => `• [${e.kind}] ${e.detail}`).join('\n')
        : '• Belum ada kejadian pemulihan'
      return c.reply(
        `🩺 *Kesehatan & Auto-Healing ${config.bot.name}*\n\n` +
          `⏱️ Aktif: ${r.uptime}\n` +
          `🔌 Koneksi: ${r.connState} (reconnect: ${r.socketReconnects})\n` +
          `♻️ Restart supervisor: ${r.restarts} • Pemulihan: ${r.totalHeals}\n` +
          `🧠 Memori RSS: ${r.rss} (heap ${r.heapUsed})\n` +
          `⚡ Lag event loop: ${r.lastLagMs} ms\n` +
          `🧹 Tmp dibersihkan: ${r.cleanedFiles} (${r.freedBytes})\n\n` +
          `💾 *Integritas Data*\n${dataLines}\n\n` +
          `🩹 *Riwayat Auto-Heal*\n${evLines}\n\n` +
          `Jalankan *${c.prefix}heal fix* untuk pembersihan segera.`,
      )
    },
  },
  {
    ...O,
    cmd: ['setgithub', 'setghdb'],
    desc: 'Atur repo dan token GitHub untuk backup database tiap 1 jam',
    usage: '<owner/repo> <token> [branch]',
    async run(c) {
      if (c.isGroup) {
        try { await c.sock.sendMessage(c.jid, { delete: c.m.key }) } catch {}
        return c.reply('🔒 Demi keamanan token GitHub, kirim perintah *.setgithub* lewat chat pribadi ke bot.')
      }
      const [repo, token, branch = 'main', basePath = 'database'] = c.args
      if (!repo || !token) {
        return c.reply(
          `Format: *${c.prefix}setgithub <owner/repo> <github_token> [branch]*\n` +
            `Contoh: \`${c.prefix}setgithub muhhitaf/fatx-db ghp_xxxx main\`\n\n` +
            `Catatan: Gunakan token dengan izin *Contents: Read and write* pada repo target.`,
        )
      }
      const saved = setGithubConfig({ repo, token, branch, basePath, enabled: true })
      if (!saved.ok) return c.reply(`❌ ${saved.reason}`)
      await c.reply(`⏳ Repo *${saved.config.repo}* (${saved.config.branch}) disimpan. Menguji backup awal ke GitHub...`)
      const res = await backupDatabaseToGitHub({ force: true })
      if (!res.ok) return c.reply(`⚠️ Config tersimpan, namun tes upload gagal: ${res.reason}`)
      return c.reply(
        `✅ *GitHub Database Backup Aktif (tiap 1 jam)*\n\n` +
          `• Repo: *${res.repo}* (${res.branch}/${res.basePath})\n` +
          `• Token: \`${saved.config.maskedToken}\`\n` +
          `• Diunggah: ${res.uploaded.length} file (${res.uploaded.join(', ')})`,
      )
    },
  },
  {
    ...O,
    cmd: ['backupdb', 'githubbackup', 'exportdb'],
    desc: 'Backup seluruh file database (data/*.json) ke GitHub sekarang',
    usage: '[force]',
    async run(c) {
      const force = (c.args[0] || '').toLowerCase() === 'force'
      await c.reply('☁️ Mengunggah cadangan database ke GitHub...')
      const res = await backupDatabaseToGitHub({ force })
      if (!res.ok) {
        if (res.reason === 'not_configured') {
          return c.reply(`⚠️ Repo/token GitHub belum diatur. Gunakan *${c.prefix}setgithub <owner/repo> <token>* di chat pribadi atau isi di *config.js*.`)
        }
        return c.reply(`❌ Gagal backup database ke GitHub: ${res.reason}`)
      }
      return c.reply(
        `✅ *Backup Database GitHub Selesai*\n\n` +
          `• Repo: *${res.repo}* (${res.branch}/${res.basePath})\n` +
          `• Diperbarui: ${res.uploaded.length} file${res.uploaded.length ? ` (${res.uploaded.join(', ')})` : ''}\n` +
          `• Tidak berubah: ${res.unchanged} file`,
      )
    },
  },
  {
    ...O,
    cmd: ['restoredb', 'importdb', 'pulihkandb'],
    desc: 'Pulihkan file database dari GitHub ke folder data bot',
    async run(c) {
      await c.reply('☁️ Mengunduh dan memulihkan database dari GitHub...')
      const res = await restoreDatabaseFromGitHub({ onlyMissing: false })
      if (!res.ok) {
        if (res.reason === 'not_configured') {
          return c.reply(`⚠️ Repo/token GitHub belum diatur. Gunakan *${c.prefix}setgithub <owner/repo> <token>* di chat pribadi.`)
        }
        return c.reply(`❌ Gagal restore dari GitHub: ${res.reason}`)
      }
      if (res.empty) return c.reply('⚠️ Belum ada file backup database di folder GitHub.')
      return c.reply(
        `✅ *Database Dipulihkan dari GitHub*\n\n` +
          `• Repo: *${res.repo}* (${res.branch})\n` +
          `• Dipulihkan (${res.restored.length}): ${res.restored.join(', ')}`,
      )
    },
  },
  {
    ...O,
    cmd: ['dbstatus', 'githubdb', 'statusdb'],
    desc: 'Lihat status jadwal backup database GitHub per 1 jam',
    run(c) {
      const s = getGithubBackupStatus()
      const fmtTs = (t) => (t ? new Date(t).toLocaleString('id-ID', { timeZone: config.bot.timezone || 'Asia/Makassar' }) : '-')
      return c.reply(
        `☁️ *Status Backup Database GitHub*\n\n` +
          `• Status: *${s.configured ? (s.enabled ? 'AKTIF' : 'NONAKTIF') : 'BELUM DIATUR'}*\n` +
          `• Repo: ${s.repo || '-'} (${s.branch}/${s.basePath})\n` +
          `• Token: \`${s.maskedToken}\`\n` +
          `• Interval: tiap ${Math.round(s.intervalMs / 60_000)} menit\n` +
          `• Terakhir jalan: ${fmtTs(s.lastRunAt)} (${s.lastStatus})\n` +
          `• Sukses terakhir: ${fmtTs(s.lastSuccessAt)}\n` +
          `• Jadwal berikut: ${fmtTs(s.nextRunAt)}\n` +
          (s.lastError ? `• Error terakhir: ${s.lastError}\n` : '') +
          `\nPerintah: \`${c.prefix}setgithub\`, \`${c.prefix}backupdb\`, \`${c.prefix}restoredb\``,
      )
    },
  },
  {
    ...O,
    cmd: ['reload', 'muatulang'],
    desc: 'Muat ulang semua fitur tanpa restart',
    async run(c) {
      const n = await loadPlugins()
      return c.reply(`✅ ${n} fitur dimuat ulang.`)
    },
  },
  {
    ...O,
    cmd: ['update', 'gitpull', 'pullupdate'],
    desc: 'Owner: tarik update terbaru dari GitHub lalu restart otomatis',
    async run(c) {
      await c.react('⏳')
      try {
        const beforePkg = fs.existsSync('package.json') ? fs.readFileSync('package.json', 'utf8') : ''
        let summary = ''

        if (fs.existsSync('.git')) {
          const { stdout, stderr } = await runExec('git', ['pull', '--ff-only'], { timeout: 60000 })
          summary = String(stdout || stderr || '').trim()
          if (/already up to date/i.test(summary)) {
            await c.react('✅')
            return c.reply('✅ Bot sudah versi terbaru (*Already up to date*).')
          }
        } else {
          const { unzip } = await import('../lib/deploy.js')
          const res = await fetch('https://codeload.github.com/muhhitaf133-design/Fatxuserbot/zip/refs/heads/main', {
            signal: AbortSignal.timeout(60000),
          })
          if (!res.ok) throw new Error(`HTTP ${res.status} saat mengunduh ZIP GitHub`)
          const buf = Buffer.from(await res.arrayBuffer())
          let files = unzip(buf)
          while (files.length && files.every((f) => f.path.includes('/') && f.path.split('/')[0] === files[0].path.split('/')[0])) {
            files = files.map((f) => ({ ...f, path: f.path.slice(f.path.indexOf('/') + 1) }))
          }
          let written = 0
          for (const f of files) {
            if (!f.path || f.path.startsWith('session/') || f.path.startsWith('data/') || f.path === 'config.js') continue
            const target = path.resolve(f.path)
            if (!target.startsWith(process.cwd())) continue
            fs.mkdirSync(path.dirname(target), { recursive: true })
            fs.writeFileSync(target, f.data)
            written++
          }
          summary = `Diperbarui dari GitHub ZIP (${written} file, config.js/session/data aman).`
        }

        const afterPkg = fs.existsSync('package.json') ? fs.readFileSync('package.json', 'utf8') : ''
        let npmNote = ''
        if (beforePkg !== afterPkg) {
          await c.reply('📦 `package.json` berubah, memasang dependensi baru...')
          await runExec('npm', ['install', '--omit=dev'], { timeout: 120000 })
          npmNote = '\n📦 Dependensi diperbarui.'
        }
        await c.react('✅')
        await c.reply(`✅ *Update berhasil ditarik!*\n\`\`\`\n${summary.slice(0, 700)}\n\`\`\`${npmNote}\n\n♻️ Memulai ulang bot...`)
        setTimeout(() => process.exit(2), 1200)
      } catch (e) {
        await c.react('❌')
        return c.reply(`❌ Gagal update dari GitHub:\n${String(e.stderr || e.message || e).slice(0, 400)}`)
      }
    },
  },
  {
    ...O,
    cmd: ['restart'],
    desc: 'Mulai ulang bot',
    async run(c) {
      await c.reply('♻️ Memulai ulang...')
      setTimeout(() => process.exit(2), 1000)
    },
  },
  {
    ...O,
    cmd: ['shutdown', 'matikan'],
    desc: 'Matikan bot',
    async run(c) {
      await c.reply('🔌 Bot dimatikan.')
      setTimeout(() => process.exit(0), 1000)
    },
  },
]

export default plugins.map((p) => (MAIN_ONLY.has(p.cmd[0]) ? { ...p, mainOnly: true } : p))
