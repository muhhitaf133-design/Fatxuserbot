import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import config from '../config.js'
import { allPlugins } from '../lib/loader.js'
import { buildDashboard } from '../lib/dashboard.js'
import { getUserRole, listRegisteredUsers } from '../lib/access.js'
import { BRAND } from '../lib/brand.js'
import { fmtCoin, getAccount } from '../lib/economy.js'
import { ctaUrl, quickReply, sendFlow, singleSelect } from '../lib/flow.js'
import * as gameSessions from '../lib/games/session.js'
import { buildStatusCard } from '../lib/statusCard.js'
import { boldFont, clock, fmtBytes, greeting, log, runtime, smallCaps } from '../lib/utils.js'
import { getPortalInfo, getPortalUrl } from '../lib/webPortal.js'

const ICON = {
  Info: 'ℹ️', 'Mata Uang': '🪙', Jadibot: '🤖', Downloader: '📥', Musik: '🎵', Sticker: '🎨', Media: '🎞️', AI: '🤖', Jualan: '🛒',
  Grup: '👥', Kontak: '📇', Tools: '🧰', 'Flutter Builder': '🏗️', 'Reverse Engineering': '🔬', Game: '🎮', Fun: '🎲', Owner: '👑',
}

const ONE_PB_BYTES = 1125899906842624 // 1 PB = 1024 TB (visual pada kartu dokumen WhatsApp)

function buildMenuPdf(summaryLines) {
  const escPdf = (s) => String(s).replace(/[^\x20-\x7e]/g, ' ').replace(/[()\\]/g, '\\$&')
  const stream = `BT /F1 12 Tf 40 760 Td (${escPdf('FATXUSERBOT MENU')}) Tj 0 -20 Td (${escPdf(`Developer: ${config.bot.developer} <> ${config.bot.developerLink}`)}) Tj 0 -20 Td (${escPdf(summaryLines)}) Tj ET`
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ]
  let out = '%PDF-1.4\n'
  const offsets = [0]
  for (const o of objs) {
    offsets.push(Buffer.byteLength(out))
    out += o + '\n'
  }
  const xref = Buffer.byteLength(out)
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objs.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  out += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'utf8')
}

function grouped() {
  const map = new Map()
  for (const p of allPlugins()) {
    if (p.hidden) continue
    const cat = p.category || 'Lainnya'
    if (!map.has(cat)) map.set(cat, [])
    map.get(cat).push(p)
  }
  const order = config.menuOrder
  const rank = (k) => (order.indexOf(k) < 0 ? 99 : order.indexOf(k))
  return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]))
}

function block([cat, list], prefix) {
  const rows = list.map((p) => {
    const al = config.menu.showAliases && p.cmd.length > 1 ? ` _(${p.cmd.slice(1, 4).join(', ')})_` : ''
    return `╠◈ *${boldFont(prefix + p.cmd[0])}*${p.usage ? ' ' + smallCaps(p.usage) : ''} : ${p.desc || ''}${al}`
  })
  return `╔═❖『 ${ICON[cat] || '📌'} *${boldFont(cat.toUpperCase())}* (${list.length}) 』\n${rows.join('\n')}\n╚══════════════════❖`
}

const SHORT = new Set(['downloader', 'musik', 'media', 'jualan', 'grup', 'kontak', 'tools', 'fun'])
const slug = (cat) => cat.toLowerCase().replace(/[^a-z0-9]/g, '')
const entry = (cat) => (cat === 'Mata Uang' ? 'matauang' : SHORT.has(slug(cat)) ? slug(cat) : `menu${slug(cat)}`)

function overview(c, cats) {
  const rows = cats.map(([cat, list]) => `╠◈ ${ICON[cat] || '📌'} *${boldFont(c.prefix + entry(cat))}* : *${boldFont(cat)}* (${list.length})`)
  return (
    `╔═❖『 📚 *${boldFont('DAFTAR MENU')}* 』\n` +
    `${rows.join('\n')}\n` +
    `╚══════════════════❖\n` +
    `✨ Contoh: *${boldFont(c.prefix + 'matauang')}*  •  Semua fitur: *${boldFont(c.prefix + 'allmenu')}*`
  )
}

const categoryMenus = () =>
  config.menuOrder
    .filter((cat) => cat !== 'Mata Uang')
    .map((cat) => ({
      cmd: [`menu${slug(cat)}`, ...(SHORT.has(slug(cat)) ? [slug(cat)] : [])],
    category: 'Info',
    hidden: true,
    desc: `Menu ${cat}`,
    run(c) {
      const f = grouped().find(([k]) => k === cat)
      if (!f) return c.reply('Kategori ini belum punya fitur.')
      return c.reply(`${block(f, c.prefix)}\n\n↩️ Kembali: *${c.prefix}menu*`)
    },
  }))

const numberedMenus = () =>
  Array.from({ length: 20 }, (_, i) => ({
    cmd: [`menu${i + 1}`],
    category: 'Info',
    hidden: true,
    desc: `Menu kategori #${i + 1}`,
    run(c) {
      const f = grouped()[i]
      if (!f) return c.reply(`Kategori #${i + 1} tidak ditemukan. Ketik *${c.prefix}menu* untuk melihat daftar.`)
      return c.reply(`${block(f, c.prefix)}\n\n↩️ Kembali: *${c.prefix}menu*`)
    },
  }))

const modeLabel = (c) => ((c?.settings?.get?.('mode') ?? config.mode) === 'pribadi' ? 'Pribadi' : 'Global')

const sendMenuFlow = (c, { title, sections, extraButtons = [], ...rest }) =>
  sendFlow(c, {
    ...rest,
    buttons: [singleSelect(title, sections), ...extraButtons],
  })

function findMenuAudio() {
  for (const [f, mime, ptt] of [
    ['menu.ogg', 'audio/ogg; codecs=opus', true],
    ['menu.opus', 'audio/ogg; codecs=opus', true],
    ['menu.mp3', 'audio/mpeg', false],
    ['menu.m4a', 'audio/mp4', false],
  ]) {
    const p = path.join(config.assetsDir, f)
    if (fs.existsSync(p)) return { path: p, mime, ptt }
  }
  return null
}

export default [
  ...categoryMenus(),
  ...numberedMenus(),
  {
    cmd: ['menu', 'help'],
    category: 'Info',
    desc: 'Dashboard, file visual 1 PB (1024 TB), audio, dan daftar menu',
    usage: '[kategori]',
    async run(c) {
      const cats = grouped()
      const arg = c.text.toLowerCase().trim()
      if (arg) {
        const f = cats.find(([k]) => k.toLowerCase() === arg)
        if (!f) return c.reply(`Kategori tidak ditemukan.\nPilihan: ${cats.map(([k]) => k).join(', ')}`)
        return c.reply(`${block(f, c.prefix)}\n\n↩️ Kembali: *${c.prefix}menu*`)
      }

      const total = cats.reduce((n, [, l]) => n + l.length, 0)
      const userRole = String(c.role || getUserRole(c.sender?.pn || c.sender?.id) || 'guest').toUpperCase()
      const prefixes = c.prefixes || c.settings?.get?.('prefix') || config.prefix
      const head =
        `🌸 *${boldFont('ようこそ, ' + c.pushName + '!')}* _(${greeting()})_\n` +
        `🤖 *${boldFont(BRAND.bot + ' USERBOT')}* *v${boldFont(config.bot.version)}*\n\n` +
        `🪪 *${boldFont('Role')}:* *${boldFont(userRole)}*\n` +
        `🔑 *${boldFont('Prefix')}:* *${prefixes.join('  ')}*  •  🌐 *${boldFont('Mode')}:* *${boldFont(modeLabel(c))}*\n` +
        `📦 *${boldFont(`${total} Fitur`)}* • *${boldFont(`${cats.length} Kategori`)}*\n` +
        `👨‍💻 *${boldFont('開発者')}:* *${boldFont(BRAND.dev)}* <> ${BRAND.tgLink}\n\n`
      const body = overview(c, cats)
      const fullText = head + body

      let img = null
      if (config.menu.dashboard) {
        try {
          img = await buildDashboard({
            name: 'FATXUSERBOT',
            developer: `${BRAND.dev} <> ${BRAND.tgLink}`,
            version: config.bot.version,
            role: userRole,
            greeting: greeting(),
            user: c.pushName,
            time: new Date().toLocaleTimeString('id-ID', { timeZone: config.bot.timezone, hour: '2-digit', minute: '2-digit' }) + ' WITA',
            uptime: runtime(process.uptime()),
            prefix: prefixes.join(' '),
            mode: modeLabel(c),
            total: `${total} perintah`,
            categories: `${cats.length} kategori`,
          })
        } catch (e) {
          log('Dashboard gagal dibuat:', e.message)
        }
      }

      const menuRows = cats.map(([cat, list], i) => ({
        title: `${ICON[cat] || '📌'} ${cat}`,
        description: `${list.length} fitur • ketik ${c.prefix}menu${i + 1}`,
        id: `${c.prefix}menu${i + 1}`,
      }))

      const dashUrl = getPortalUrl('', { tab: 'dash' })
      const extraButtons = dashUrl ? [ctaUrl('🌐 BUKA WEB PORTAL', dashUrl)] : []

      // Gabungkan file visual 1 PB (1024 TB) dengan flow tombol interaktif dalam satu pesan
      if (config.menu.visualFile !== false) {
        const pdf = buildMenuPdf(`Total ${total} commands | ${cats.length} categories`)
        const thumb = img
          ? await import('sharp').then(({ default: sharp }) => sharp(img).resize(480, 270, { fit: 'cover' }).jpeg({ quality: 84 }).toBuffer()).catch(() => undefined)
          : undefined
        const flowSent = await sendMenuFlow(c, {
          document: pdf,
          mimetype: 'application/pdf',
          fileName: 'FATXUSERBOT.pdf',
          fileLength: ONE_PB_BYTES,
          pageCount: 2026,
          jpegThumbnail: thumb,
          text: fullText,
          footer: config.bot.footer,
          title: '✦ BUKA MENU',
          sections: [{ title: `Kategori Menu (${cats.length})`, rows: menuRows }],
          extraButtons,
        })
        if (!flowSent) {
          await c.send({
            document: pdf,
            mimetype: 'application/pdf',
            fileName: 'FATXUSERBOT.pdf',
            fileLength: ONE_PB_BYTES,
            pageCount: 2026,
            ...(thumb ? { jpegThumbnail: thumb } : {}),
            caption: fullText,
          })
        }
      } else {
        const flowSent = await sendMenuFlow(c, {
          text: fullText,
          footer: config.bot.footer,
          title: '✦ BUKA MENU',
          sections: [{ title: `Kategori Menu (${cats.length})`, rows: menuRows }],
          extraButtons,
        })
        if (!flowSent) {
          if (img) await c.send({ image: img, caption: fullText })
          else await c.reply(fullText)
        }
      }

      if (config.menu.audio !== false) {
        const audio = findMenuAudio()
        if (audio) {
          await (c.rawSock || c.sock)
            .sendMessage(
              c.jid,
              { audio: fs.readFileSync(audio.path), mimetype: audio.mime, ptt: audio.ptt },
              { quoted: c.m },
            )
            .catch((e) => log('Audio menu gagal dikirim:', e.message))
        }
      }
    },
  },
  {
    cmd: ['allmenu', 'semuamenu', 'fitur', 'listmenu'],
    category: 'Info',
    desc: 'Tampilkan semua fitur dalam satu pesan',
    async run(c) {
      const cats = grouped()
      const total = cats.reduce((n, [, l]) => n + l.length, 0)
      const header =
        `╔═❖『 ✨ *${boldFont(config.bot.name + ' • SEMUA FITUR')}* 』\n` +
        `║ 📦 *${boldFont(`${total} Fitur • ${cats.length} Kategori`)}*\n` +
        `║ 👨‍💻 *${boldFont('開発者')}:* *${boldFont(config.bot.developer)}* <> ${config.bot.developerLink}\n` +
        `╚══════════════════❖\n\n`
      const blocks = cats.map((x) => block(x, c.prefix))
      let chunk = header
      for (const b of blocks) {
        if (chunk.length + b.length > 14000) {
          await c.reply(chunk)
          chunk = ''
        }
        chunk += b + '\n\n'
      }
      await c.reply(`${chunk}↩️ Ringkasan: *${boldFont(c.prefix + 'menu')}*`)
    },
  },
  {
    cmd: ['tqto', 'thanksto', 'credits'],
    category: 'Info',
    desc: 'Ucapan terima kasih',
    async run(c) {
      const rows = config.credits.map((x) => `╠◈ ✦ *${boldFont(x.name)}*${x.role ? `\n║    ${x.role}` : ''}`)
      await c.reply(
        `╔═❖『 💖 *${boldFont('TQ TO')}* 』\n${rows.join('\n')}\n╚══════════════════❖\n\n` +
          `*${boldFont(config.bot.name)}* v${config.bot.version}\n👨‍💻 開発者: *${boldFont(config.bot.developer)}* <> ${config.bot.developerLink}`,
      )
    },
  },

  {
    cmd: ['owner', 'creator'],
    category: 'Info',
    desc: 'Kontak owner bot',
    async run(c) {
      const list = c.subbotNumber ? [{ name: 'Owner Jadibot', number: c.subbotNumber }] : config.owner
      const contacts = list.map((o) => ({
        vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:${o.name}\nORG:${config.bot.name};\nTEL;type=CELL;type=VOICE;waid=${o.number}:+${o.number}\nEND:VCARD`,
      }))
      await c.send({ contacts: { displayName: list[0]?.name || 'Owner', contacts } })
    },
  },

  {
    cmd: ['botinfo', 'info', 'status'],
    category: 'Info',
    desc: 'Kartu status visual bot, server, dan detail eksekusi',
    async run(c) {
      const t0 = Date.now()
      const mem = process.memoryUsage()
      const totalRam = os.totalmem()
      const usedRam = totalRam - os.freemem()
      const cpus = os.cpus() || []
      const cpuLabel = cpus[0]?.model ? `${cpus[0].model.trim()} (${cpus.length} core)` : `${cpus.length || 1} core`
      const load = os.loadavg().map((n) => n.toFixed(2)).join(' / ')
      const portal = getPortalInfo()
      const regCount = listRegisteredUsers().length
      const pluginCount = allPlugins().filter((p) => !p.hidden).length
      const modeText = modeLabel(c)
      const tz = config.bot.timezone || 'Asia/Makassar'
      const nowTime = new Date().toLocaleTimeString('id-ID', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).replace('.', ':')
      const execMs = `${Math.max(1, Date.now() - t0)} ms`

      const caption =
        `📊 *Fatxuserbot Status* • v${config.bot.version}\n` +
        `⏱️ Uptime: *${runtime(process.uptime())}* • 🌐 Mode: *${modeText}*\n` +
        `📦 Fitur: *${pluginCount}* • 👥 User: *${regCount}* • 🎮 Game: *${gameSessions.count()}*\n` +
        `🧠 RAM Bot: *${fmtBytes(mem.rss)}* • Server: *${fmtBytes(usedRam)} / ${fmtBytes(totalRam)}*`

      let cardBuf = null
      try {
        cardBuf = await buildStatusCard({
          brand: 'FATXUSERBOT',
          title: 'Fatxuserbot Status',
          prefix: c.prefixes.join(' '),
          features: `${pluginCount} plugin`,
          users: String(regCount),
          gameSessions: `${gameSessions.count()} aktif`,
          uptime: runtime(process.uptime()),
          mode: modeText,
          node: process.version,
          os: `${os.type()} ${os.release()} (${os.arch()})`,
          cpu: cpuLabel,
          load,
          ramServer: `${fmtBytes(usedRam)} / ${fmtBytes(totalRam)}`,
          ramBot: fmtBytes(mem.rss),
          portal: portal.url ? 'Aktif (siap tap)' : portal.listening ? `Port ${portal.port}` : 'Standby',
          command: `${c.prefix}${c.command}`,
          category: 'Info',
          requester: c.pushName || 'User',
          chatType: c.isGroup ? 'Grup' : 'Pribadi',
          execMs,
          clock: nowTime,
          footer: `${BRAND.bot} • ${BRAND.dev}`,
        })
      } catch (e) {
        log('Status card gagal dibuat:', e.message)
      }

      const dashUrl = getPortalUrl('', { tab: 'dash' })
      const buttons = [
        ...(dashUrl ? [ctaUrl('🌐 Buka Dashboard', dashUrl)] : []),
        quickReply('🔄 Refresh', `${c.prefix}botinfo`),
        quickReply('🏓 Ping', `${c.prefix}ping`),
        quickReply('📋 Menu', `${c.prefix}menu`),
      ]

      if (cardBuf) {
        const sent = await sendFlow(c, {
          image: cardBuf,
          text: caption,
          footer: config.bot.footer,
          buttons,
        })
        if (!sent) await c.send({ image: cardBuf, caption })
        return
      }

      await c.reply(
        `🤖 *${config.bot.name}* v${config.bot.version}\n👨‍💻 開発者: ${config.bot.developer} <> ${config.bot.developerLink}\n\n` +
          `⏱️ Aktif: ${runtime(process.uptime())}\n` +
          `🕒 Waktu: ${clock()}\n` +
          `🔑 Prefix: ${c.prefixes.join(' ')}\n` +
          `🌐 Mode: ${modeText}\n` +
          `📦 Fitur: ${pluginCount}\n` +
          `🧠 Memori bot: ${fmtBytes(mem.rss)}\n` +
          `🖥️ Server: ${os.type()} ${os.arch()} | RAM ${fmtBytes(usedRam)} / ${fmtBytes(totalRam)}\n` +
          `⚙️ Node: ${process.version}`,
      )
    },
  },

  {
    cmd: ['ping', 'speed'],
    category: 'Info',
    desc: 'Cek kecepatan respon',
    async run(c) {
      const t = Date.now()
      const sent = await c.reply('🏓 Mengukur kecepatan...')
      const ms = Date.now() - t
      const rss = fmtBytes(process.memoryUsage().rss)
      await c.sock.sendMessage(
        c.jid,
        { text: `🏓 *Pong!* *${ms} ms*\n⏱️ Uptime: *${runtime(process.uptime())}* • 🧠 RAM: *${rss}*`, edit: sent.key },
      )
    },
  },

  {
    cmd: ['runtime', 'uptime'],
    category: 'Info',
    desc: 'Lama bot aktif',
    run: (c) => c.reply(`⏱️ Bot aktif selama *${runtime(process.uptime())}*`),
  },

  {
    cmd: ['me', 'myinfo', 'statku'],
    category: 'Info',
    desc: 'Tampilkan kartu profil dan status akun Anda',
    async run(c) {
      const cats = grouped()
      const total = cats.reduce((n, [, l]) => n + l.length, 0)
      const userRole = String(c.role || getUserRole(c.sender?.pn || c.sender?.id) || 'guest').toUpperCase()
      const prefixes = c.prefixes || c.settings?.get?.('prefix') || config.prefix
      const acc = getAccount(c.sender?.pn || c.sender?.id, c.pushName)
      const mePhoto = path.join(config.assetsDir, 'me.jpg')
      const img = await buildDashboard({
        name: BRAND.bot,
        developer: `${BRAND.dev} <> ${BRAND.tgLink}`,
        version: config.bot.version,
        role: userRole,
        greeting: greeting(),
        user: c.pushName,
        time: new Date().toLocaleTimeString('id-ID', { timeZone: config.bot.timezone, hour: '2-digit', minute: '2-digit' }) + ' WITA',
        uptime: runtime(process.uptime()),
        prefix: prefixes.join(' '),
        mode: modeLabel(c),
        total: `${total} perintah`,
        categories: `${cats.length} kategori`,
        photoPath: mePhoto,
      }).catch(() => (fs.existsSync(mePhoto) ? fs.readFileSync(mePhoto) : null))

      const caption =
        `👤 *${boldFont('PROFIL PENGGUNA')}*\n\n` +
        `• Nama: *${c.pushName}*\n` +
        `• Role: *${userRole}*\n` +
        `• Level: *${acc?.level || 1}* (${acc?.xp || 0} XP)\n` +
        `• Dompet: *${fmtCoin(acc?.wallet || 0)}* | Bank: *${fmtCoin(acc?.bank || 0)}*\n` +
        `• Mode: *${modeLabel(c)}* | Prefix: *${prefixes.join(' ')}*`

      if (img) return c.send({ image: img, caption })
      return c.reply(caption)
    },
  },

  {
    cmd: ['prefix', 'cekprefix'],
    category: 'Info',
    desc: 'Lihat prefix yang aktif',
    run: (c) =>
      c.reply(
        `🔑 Prefix aktif: ${c.prefixes.map((p) => `*${p}*`).join('  ')}\n` +
          `Contoh: ${c.prefixes[0]}menu\n\n${c.subbotNumber ? 'Pemilik jadibot' : 'Owner'} dapat mengubahnya dengan ${c.prefix}setprefix`,
      ),
  },
]
