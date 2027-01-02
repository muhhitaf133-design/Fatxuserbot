// Game FATX: permainan dirender sebagai gambar langsung di chat WhatsApp.
// WhatsApp tidak bisa menjalankan HTML/JavaScript di dalam bubble chat, jadi game dimainkan lewat
// pesan: setiap perintah diproses engine game milik sesi pengguna, lalu bot mengirim gambar
// papan/layar terbaru. Logika game ada di lib/games/*, renderer (Puppeteer/Chromium) di
// lib/games/renderer.js. File games/*.html tetap ada dan masih bisa dikirim lewat .gamehtml.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES, GAME_IDS, byName } from '../lib/games/index.js'
import * as sessions from '../lib/games/session.js'
import * as scores from '../lib/games/scores.js'
import { render, rendererStatus, closeBrowser } from '../lib/games/renderer.js'
import { getCachedPn, isLidJid, resolveToPn } from '../lib/phone.js'
import { num } from '../lib/utils.js'
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '../lib/wa.js'
import { getPortalInfo, getPortalUrl, setPortalUrl } from '../lib/webPortal.js'

const htmlDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'games')
const G = { category: 'Game' }

const HINT = {
  chess: '*.mv e2e4* (atau pilih dulu *.mv e2*)',
  flappy: '*.flap* atau rangkaian *.flap f..f.*',
  snake: '*.atas* *.bawah* *.kiri* *.kanan* (atau *.g wasd*)',
  2048: '*.atas* *.bawah* *.kiri* *.kanan* (atau *.g wasd*)',
  tictactoe: '*.mv 1-9*',
  memory: '*.buka 3 7*',
  breakout: '*.kiri* *.kanan* *.pos 0-100* *.luncur*',
}

// ------------------------------------------------------------------ util
const uid = (c) => num(c.sender?.pn || c.sender?.id)
const room = (c) => sessions.roomOf(c.subbotNumber, c.jid)
const elsewhere = (c, user) => sessions.playingElsewhere(c.subbotNumber, c.jid, user)
// Awalan bot bisa diganti pemilik (.setprefix), jadi teks bantuan bertitik di-lokalisasi.
const loc = (str, prefix) => (prefix && prefix !== '.' ? String(str).replace(/(^|[\s*(])\.(?=[a-z]{1,12}\b)/g, (_, a) => a + prefix) : String(str))

const mentionJidOf = (n, meta) => {
  const s = String(n || '')
  if (s.includes('@')) return s
  const p = meta?.participants?.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).some((j) => num(j) === s))
  if (p?.phoneNumber) return p.phoneNumber
  if (p?.id) return isLidJid(p.id) ? getCachedPn(p.id) || p.id : p.id
  return `${s}@s.whatsapp.net`
}

async function toPn(c, jid) {
  if (!jid) return jid
  const r = await resolveToPn(c.rawSock || c.sock, jid, { meta: c.meta })
  return r.pn || r.lid || jid
}

function sidesLine(s) {
  if (!s.multiplayer()) return ''
  const g = s.game
  const label = (i) => `${g.sideName(i)}: ${s.players[i] ? '@' + s.players[i].jid : i === 1 ? 'menunggu lawan (*.gabung*) / dimainkan bergantian' : '-'}`
  return `👥 ${label(0)} • ${label(1)}`
}

function buildCaption(s, lead) {
  const g = s.game
  const L = [`🎮 *${s.def.title}*${g.modeLabel ? ' • ' + g.modeLabel() : ''}`]
  if (lead) L.push(lead)
  L.push(`📊 ${g.status()}`)
  const side = sidesLine(s)
  if (side) L.push(side)
  if (s.multiplayer() && !g.isOver()) {
    const cur = s.currentPlayer()
    L.push(`👉 Giliran: @${cur.jid} (${g.sideName(g.turn())})`)
  }
  const note = g.notice?.()
  if (note && !lead) L.push(`ℹ️ ${note}`)
  L.push(g.isOver() ? '🔁 Main lagi: *.greset* • Selesai: *.gstop*' : `⌨️ ${HINT[s.def.id]}`)
  return L.join('\n')
}

const quickReply = (display_text, id) => ({
  name: 'quick_reply',
  buttonParamsJson: JSON.stringify({ display_text, id }),
})

const singleSelect = (title, sections) => ({
  name: 'single_select',
  buttonParamsJson: JSON.stringify({ title, sections }),
})

const ctaUrl = (display_text, url) => ({
  name: 'cta_url',
  buttonParamsJson: JSON.stringify({ display_text, url, merchant_url: url }),
})

const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3))
const CHESS_PIECE = { P: 'Pion', N: 'Kuda', B: 'Gajah', R: 'Benteng', Q: 'Menteri', K: 'Raja' }

function chessMoveSections(s, prefix) {
  const legal = s.game._debug?.legal?.()
  const board = s.game._debug?.S?.b
  if (!Array.isArray(legal) || !board) return []
  const sorted = [...legal].sort((a, b) => {
    const score = (m) => (board[m.to] ? 4 : 0) + (m.castle ? 3 : 0) + (m.promo ? 2 : 0)
    return score(b) - score(a)
  })
  const byPiece = new Map()
  let count = 0
  for (const m of sorted) {
    if (count >= 30) break
    const p = String(board[m.from] || 'P').toUpperCase()
    const label = CHESS_PIECE[p] || 'Bidak'
    if (!byPiece.has(label)) byPiece.set(label, [])
    const target = board[m.to] ? ` • Makan ${CHESS_PIECE[board[m.to].toUpperCase()] || 'bidak'}` : m.castle ? ' • Rokade' : ''
    const promo = m.promo ? `=${m.promo}` : ''
    byPiece.get(label).push({
      title: `${sqName(m.from)} → ${sqName(m.to)}${promo}`,
      description: `${label}${target}`,
      id: `${prefix}mv ${sqName(m.from)}${sqName(m.to)}${m.promo ? m.promo.toLowerCase() : ''}`,
    })
    count++
  }
  return [...byPiece.entries()].map(([title, rows]) => ({ title, rows }))
}

function gameFlowButtons(s, prefix) {
  const id = s.def.id
  const webLink = getPortalUrl(id)
  const webBtn = webLink ? [ctaUrl('🌐 Main Langsung (Tap Layar)', webLink)] : []
  if (s.game.isOver()) {
    return [...webBtn, quickReply('🔁 Main Lagi', `${prefix}greset`), quickReply('🛑 Selesai', `${prefix}gstop`)]
  }
  if (id === 'snake') {
    return [
      ...webBtn,
      quickReply('⬆️ Atas', `${prefix}atas`),
      quickReply('⬇️ Bawah', `${prefix}bawah`),
      quickReply('⬅️ Kiri', `${prefix}kiri`),
      quickReply('➡️ Kanan', `${prefix}kanan`),
      quickReply('🛑 Stop', `${prefix}gstop`),
    ]
  }
  if (id === '2048') {
    return [
      ...webBtn,
      quickReply('⬆️ Atas', `${prefix}atas`),
      quickReply('⬇️ Bawah', `${prefix}bawah`),
      quickReply('⬅️ Kiri', `${prefix}kiri`),
      quickReply('➡️ Kanan', `${prefix}kanan`),
      quickReply('↩️ Undo', `${prefix}undo`),
    ]
  }
  if (id === 'flappy') {
    return [
      ...webBtn,
      quickReply('🐦 Flap', `${prefix}flap f`),
      quickReply('🐦 Flap 2x', `${prefix}flap ff`),
      quickReply('⬇️ Jatuh', `${prefix}flap .`),
      quickReply('🔁 Reset', `${prefix}greset`),
      quickReply('🛑 Stop', `${prefix}gstop`),
    ]
  }
  if (id === 'breakout') {
    return [
      ...webBtn,
      quickReply('🚀 Luncur', `${prefix}luncur`),
      quickReply('⬅️ Kiri', `${prefix}kiri`),
      quickReply('➡️ Kanan', `${prefix}kanan`),
      quickReply('🔁 Reset', `${prefix}greset`),
      quickReply('🛑 Stop', `${prefix}gstop`),
    ]
  }
  if (id === 'tictactoe') {
    const cells = s.game.emptyCells?.() || Array.from({ length: 9 }, (_, i) => i + 1)
    const rows = cells.map((n) => ({
      title: `Kotak ${n}`,
      description: `Isi posisi ${n}`,
      id: `${prefix}mv ${n}`,
    }))
    return [
      ...webBtn,
      ...(rows.length ? [singleSelect('🎯 ✦ PILIH KOTAK', [{ title: 'Kotak Kosong', rows }])] : []),
      quickReply('🔁 Reset', `${prefix}greset`),
      quickReply('🛑 Stop', `${prefix}gstop`),
    ]
  }
  if (id === 'memory') {
    const cards = s.game.closedCards?.() || Array.from({ length: s.game._debug?.cards?.().length || 16 }, (_, i) => i + 1)
    const rows = cards.map((n) => ({
      title: `Kartu #${n}`,
      description: `Buka kartu nomor ${n}`,
      id: `${prefix}buka ${n}`,
    }))
    return [
      ...webBtn,
      ...(rows.length ? [singleSelect('🃏 ✦ BUKA KARTU', [{ title: 'Kartu Tertutup', rows }])] : []),
      quickReply('🔁 Reset', `${prefix}greset`),
      quickReply('🛑 Stop', `${prefix}gstop`),
    ]
  }
  if (id === 'chess') {
    const sections = chessMoveSections(s, prefix)
    return [
      ...webBtn,
      ...(sections.length ? [singleSelect('♟️ ✦ PILIH LANGKAH', sections)] : []),
      quickReply('↩️ Undo', `${prefix}undo`),
      quickReply('🔄 Putar', `${prefix}g putar`),
      quickReply('🔁 Reset', `${prefix}greset`),
      quickReply('🛑 Stop', `${prefix}gstop`),
    ]
  }
  return [
    ...webBtn,
    quickReply('↩️ Undo', `${prefix}undo`),
    quickReply('🔁 Reset', `${prefix}greset`),
    quickReply('🛑 Stop', `${prefix}gstop`),
  ]
}

async function sendFlow(c, { image, text, footer = 'FATX Game • Ketuk tombol untuk bermain', buttons, mentions = [] }) {
  const sock = c.sock
  if (!sock?.relayMessage || !generateWAMessageFromContent || !proto?.Message?.InteractiveMessage) return false
  try {
    let header = { hasMediaAttachment: false }
    if (image) {
      const media = await prepareWAMessageMedia({ image }, { upload: sock.waUploadToServer })
      header = { hasMediaAttachment: true, imageMessage: media.imageMessage }
    }
    const msg = generateWAMessageFromContent(
      c.jid,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            interactiveMessage: proto.Message.InteractiveMessage.create({
              body: proto.Message.InteractiveMessage.Body.create({ text }),
              footer: proto.Message.InteractiveMessage.Footer.create({ text: footer }),
              header: proto.Message.InteractiveMessage.Header.create(header),
              nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({ buttons }),
              contextInfo: {
                mentionedJid: mentions,
                ...(c.m ? { stanzaId: c.m.key.id, participant: c.m.key.participant || c.m.key.remoteJid, quotedMessage: c.m.message } : {}),
              },
            }),
          },
        },
      },
      { userJid: sock.user?.id },
    )
    await sock.relayMessage(c.jid, msg.message, {
      messageId: msg.key.id,
      additionalNodes: [
        {
          tag: 'biz',
          attrs: {},
          content: [
            {
              tag: 'interactive',
              attrs: { type: 'native_flow', v: '1' },
              content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
            },
          ],
        },
      ],
    })
    return true
  } catch {
    return false
  }
}

// Render gambar terbaru dan kirim lewat nativeFlowMessage (dengan fallback gambar/teks biasa).
async function present(c, s, lead, { help = false } = {}) {
  const prefix = c.prefix
  const view = s.game.view()
  const out = await render({ ...view, svg: loc(view.svg, prefix) })
  const caption = loc(buildCaption(s, lead), prefix)
  const mentions = s.mentions().map((n) => mentionJidOf(n, c.meta))
  if (out.buffer) {
    const sent = await sendFlow(c, {
      image: out.buffer,
      text: caption,
      buttons: gameFlowButtons(s, prefix),
      mentions,
    })
    if (!sent) await c.send({ image: out.buffer, caption, mentions })
  } else {
    await c.send({ text: `${caption}\n\n${s.game.text()}\n\n_Mode teks: gambar tidak bisa dibuat (${out.note || 'renderer tidak tersedia'}). Owner bisa cek dengan ${prefix}gcek._`, mentions })
  }
  if (help) await c.reply(loc(s.game.meta.help, prefix))
}

function persistBest(s) {
  const d = s.def
  if (!d.scoreGame) return false
  const b = s.game.best?.()
  if (b == null) return false
  return scores.submitBest(d.mod.meta.id, s.owner, s.players[0].name, b, !!d.lowerIsBetter)
}

const tooBusy = (c) => c.reply('⏳ Perintah sebelumnya masih diproses. Tunggu gambar terbarunya dulu, lalu coba lagi.')

// ------------------------------------------------------------------ mulai game
async function startGame(c, id) {
  const def = GAMES[id]
  const user = uid(c)
  const args = c.args.map((a) => a.toLowerCase()).filter((a) => !a.startsWith('@') && !/^\+?\d{8,}$/.test(a))
  const opts = def.parse(args)

  const old = sessions.find(room(c), user)
  let notice = ''
  if (old) {
    const r = sessions.leave(old, user)
    notice = `Sesi *${old.def.title}* sebelumnya dihentikan${r === 'removed' && old.players[1] ? ' (lawan ikut dikeluarkan)' : ''}.`
  }

  const best = def.scoreGame ? scores.getBest(id, user) : null
  const game = def.mod.create(opts, { best })
  let s
  try {
    s = sessions.create({ chat: room(c), user, name: c.pushName, def, game })
  } catch {
    return c.reply('⚠️ Server game sedang penuh. Coba lagi beberapa menit lagi.')
  }
  if (game.multiplayer?.()) {
    const opp = (await Promise.all(c.users().map((j) => toPn(c, j)))).map(num).find((n) => n && n !== user)
    if (opp) {
      if (sessions.find(room(c), opp)) notice += `\n@${opp} masih punya sesi lain di chat ini, jadi tidak ditambahkan sebagai lawan.`
      else sessions.seat(s, opp, 'Lawan')
    }
  }
  try {
    await s.run(() => present(c, s, [notice, 'Game dimulai!'].filter(Boolean).join('\n'), { help: true }))
  } catch (e) {
    sessions.remove(s)
    throw e
  }
}

// ------------------------------------------------------------------ kendali
async function control(c, input, { silent = false } = {}) {
  const user = uid(c)
  const s = sessions.find(room(c), user)
  if (!s) {
    if (silent || elsewhere(c, user)) return
    return c.reply(loc(`Kamu belum punya game aktif di chat ini.\nMulai dengan *.game* (daftar), mis. *.catur*, *.snake*, *.2048*.`, c.prefix))
  }
  try {
    await s.run(async () => {
      if (s.multiplayer() && input.kind === 'pick' && !s.canMove(user)) {
        const cur = s.currentPlayer()
        if (s.has(user)) return c.reply(`⏳ Bukan giliranmu. Sekarang giliran @${cur.jid} (${s.game.sideName(s.game.turn())}).`, [mentionJidOf(cur.jid, c.meta)])
        return c.reply(loc('Kamu bukan pemain di sesi ini. Ketik *.gabung* bila masih ada slot lawan, atau mulai game sendiri.', c.prefix))
      }
      const r = s.game.handle({ ...input, user })
      s.touch()
      if (r.error) return c.reply(`⚠️ ${loc(r.error, c.prefix)}`)
      const record = persistBest(s) && s.game.isOver()
      await present(c, s, [r.msg ? loc(r.msg, c.prefix) : '', record ? '🏆 Rekor baru!' : ''].filter(Boolean).join('\n'))
    })
  } catch (e) {
    if (e.message === 'BUSY') return tooBusy(c)
    throw e
  }
}

const intArg = (c) => {
  const n = parseInt(c.args[0], 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

// Perintah .g <aksi>: untuk game berbasis pilihan (catur/xo/memory) teksnya jadi langkah, selain itu rangkaian aksi.
function genericInput(c) {
  const s = sessions.find(room(c), uid(c))
  const text = c.text.trim()
  const first = text.split(/\s+/)[0]?.toLowerCase() || ''
  if (/^(reset|ulang|baru)$/.test(first)) return { kind: 'reset' }
  if (first === 'undo') return { kind: 'undo' }
  if (/^(putar|flip|balik)$/.test(first)) return { kind: 'seq', text }
  if (s?.def.pick) return { kind: 'pick', args: c.args }
  return { kind: 'seq', text: text.replace(/\s+/g, '') }
}

// ------------------------------------------------------------------ plugin
const startCmds = GAME_IDS.map((id) => ({
  cmd: GAMES[id].cmds,
  ...G,
  desc: `${GAMES[id].title} — ${GAMES[id].desc} (tampil langsung di chat)`,
  usage: GAMES[id].usage || '',
  run: (c) => startGame(c, id),
}))

const dirCmd = (dir, names, shown) => ({
  cmd: names, ...G, hidden: !shown, noCooldown: true,
  desc: 'Kendali arah game: atas, bawah, kiri, kanan (opsional jumlah langkah)',
  usage: '[jumlah]',
  run: (c) => control(c, { kind: 'dir', dir, n: intArg(c) }, { silent: c.command.length === 1 }),
})

export default [
  {
    cmd: ['game', 'games', 'main'],
    ...G,
    desc: 'Daftar game atau mulai game tertentu (tampil sebagai gambar di chat)',
    usage: '[nama game]',
    async run(c) {
      const name = c.text.toLowerCase().trim().split(/\s+/)[0]
      if (name) {
        const id = byName(name)
        if (id) { c.args = c.args.slice(1); return startGame(c, id) }
        return c.reply(`Game tidak ditemukan. Ketik ${c.prefix}game untuk melihat daftar.`)
      }
      const rows = GAME_IDS.map((id) => `• *${c.prefix}${GAMES[id].cmds[0]}* — ${GAMES[id].title} (${GAMES[id].desc})`)
      const body =
        `🎮 *GAME FATX*\n\n${rows.join('\n')}\n\n` +
        `Game tampil sebagai *gambar* dengan tombol ketuk langsung di chat.\n` +
        `Sesi: *${c.prefix}greset* ulang • *${c.prefix}gskor* skor • *${c.prefix}gstop* selesai • *${c.prefix}gabung* gabung 2 pemain • *${c.prefix}gtop* rekor\n` +
        `Versi lama (file HTML): *${c.prefix}gamehtml <nama>*`
      const menuRows = GAME_IDS.map((id) => ({
        title: GAMES[id].title,
        description: `${GAMES[id].desc} (${c.prefix}${GAMES[id].cmds[0]})`,
        id: `${c.prefix}${GAMES[id].cmds[0]}`,
      }))
      const portalUrl = getPortalUrl()
      const buttons = [
        ...(portalUrl ? [ctaUrl('🌐 Main di Browser (Tap Layar)', portalUrl)] : []),
        singleSelect('🎮 Pilih Game', [{ title: 'Daftar Game FATX', rows: menuRows }]),
      ]
      const sent = await sendFlow(c, {
        text: body + (portalUrl ? `\n\n🌐 *Main Real-Time (Tap Layar):* ${portalUrl}` : ''),
        footer: 'Ketuk tombol di bawah untuk memilih game',
        buttons,
      })
      if (!sent) return c.reply(body + (portalUrl ? `\n\n🌐 Main di Browser: ${portalUrl}` : ''))
    },
  },
  ...startCmds,
  { cmd: ['mv', 'move', 'langkah', 'gerak', 'buka', 'isi', 'tandai'], ...G, noCooldown: true, desc: 'Langkah/pilihan: catur (e2e4), Tic Tac Toe (1-9), Memory (nomor kartu)', usage: '<langkah>', run: (c) => control(c, { kind: 'pick', args: c.args }) },
  { cmd: ['g', 'aksi'], ...G, noCooldown: true, hidden: true, desc: 'Aksi umum game / rangkaian aksi', usage: '<aksi>', run: (c) => control(c, genericInput(c), { silent: false }) },
  dirCmd('l', ['kiri', 'left', 'a'], true),
  dirCmd('r', ['kanan', 'right', 'd']),
  dirCmd('u', ['atas', 'up', 'w']),
  dirCmd('d', ['bawah', 'down']),
  { cmd: ['flap', 'lompat'], ...G, noCooldown: true, desc: 'Flappy Bird: lompat (rangkaian: f=lompat, titik=jatuh)', usage: '[f..f.]', run: (c) => control(c, { kind: 'flap', text: c.text }) },
  { cmd: ['luncur', 'launch'], ...G, noCooldown: true, desc: 'Breakout: luncurkan bola / main lagi', run: (c) => control(c, { kind: 'launch' }) },
  { cmd: ['pos', 'paddle'], ...G, noCooldown: true, hidden: true, desc: 'Breakout: taruh dayung di posisi 0-100%', usage: '<0-100>', run: (c) => control(c, { kind: 'pos', n: parseFloat(c.args[0]) }) },
  { cmd: ['tunggu', 'maju'], ...G, noCooldown: true, hidden: true, desc: 'Biarkan waktu game berjalan tanpa aksi', usage: '[jumlah]', run: (c) => control(c, { kind: 'wait', n: intArg(c) }) },
  { cmd: ['undo'], ...G, noCooldown: true, hidden: true, desc: 'Batalkan langkah terakhir (catur, 2048)', run: (c) => control(c, { kind: 'undo' }) },
  { cmd: ['greset', 'gulang', 'resetgame'], ...G, noCooldown: true, desc: 'Reset/mulai ulang game yang sedang dimainkan', run: (c) => control(c, { kind: 'reset' }) },
  {
    cmd: ['gskor', 'gstatus', 'skorgame'], ...G, desc: 'Tampilkan skor dan status game aktif',
    async run(c) {
      const s = sessions.find(room(c), uid(c))
      if (!s) return elsewhere(c, uid(c)) ? undefined : c.reply('Kamu belum punya game aktif di chat ini.')
      try {
        await s.run(async () => { s.touch(); await present(c, s, `📋 ${s.game.scoreLines().join(' • ')}`) })
      } catch (e) {
        if (e.message === 'BUSY') return tooBusy(c)
        throw e
      }
    },
  },
  {
    cmd: ['gabung', 'joingame'], ...G, desc: 'Gabung sebagai pemain kedua di game 2 pemain (catur/tictactoe) di chat ini', usage: '[@pembuat]',
    async run(c) {
      const user = uid(c)
      const mine = sessions.find(room(c), user)
      if (mine) return c.reply(loc('Kamu masih punya sesi aktif. Selesaikan dulu dengan *.gstop*.', c.prefix))
      const hint = (await Promise.all(c.users().map((j) => toPn(c, j)))).map(num)[0]
      const s = sessions.findOpen(room(c), user, hint)
      // Game yang menunggu lawan milik bot lain: biarkan bot itu yang menjawab.
      if (!s && sessions.all().some((x) => x.chat !== room(c) && x.chat.endsWith(`|${c.jid}`) && x.multiplayer() && !x.players[1])) return
      if (!s) return c.reply(loc('Tidak ada game 2 pemain yang menunggu lawan di chat ini. Pembuat bisa memulai dengan *.catur 2p* atau *.xo 2p*.', c.prefix))
      sessions.seat(s, user, c.pushName)
      try {
        await s.run(async () => { s.touch(); await present(c, s, `🤝 @${user} bergabung sebagai ${s.game.sideName(1)}.`) })
      } catch (e) {
        if (e.message === 'BUSY') return tooBusy(c)
        throw e
      }
    },
  },
  {
    cmd: ['gstop', 'stopgame', 'menyerah', 'akhirigame'], ...G, desc: 'Hentikan sesi game yang sedang berjalan', 
    async run(c) {
      const user = uid(c)
      const s = sessions.find(room(c), user)
      if (!s) return elsewhere(c, user) ? undefined : c.reply('Kamu tidak punya game aktif di chat ini.')
      persistBest(s)
      const sum = s.game.scoreLines().join(' • ')
      const other = s.players.find((p) => p && p.jid !== user)
      const r = sessions.leave(s, user)
      if (r === 'left') return c.reply(`🛑 Kamu keluar dari sesi *${s.def.title}*. Pemilik sesi melanjutkan sendiri.`)
      return c.reply(`🛑 Sesi *${s.def.title}* dihentikan.\n📋 ${sum}${other ? `\n(@${other.jid} ikut keluar dari sesi)` : ''}`, other ? [mentionJidOf(other.jid, c.meta)] : undefined)
    },
  },
  {
    cmd: ['gtop', 'topgame', 'rekorgame'], ...G, desc: 'Rekor tertinggi pemain per game', usage: '[nama game]',
    async run(c) {
      const only = byName(c.text.trim().split(/\s+/)[0])
      const ids = (only ? [only] : GAME_IDS).filter((id) => GAMES[id].scoreGame)
      const blocks = []
      for (const id of ids) {
        const d = GAMES[id]
        const rows = scores.top(id, 5, !!d.lowerIsBetter)
        if (!rows.length) continue
        blocks.push(`*${d.title}*${d.lowerIsBetter ? ' (langkah tersedikit)' : ''}\n` + rows.map((r, i) => `${i + 1}. ${r.name || r.user} — ${r.best}`).join('\n'))
      }
      return c.reply(blocks.length ? `🏆 *REKOR GAME*\n\n${blocks.join('\n\n')}` : 'Belum ada rekor. Main dulu, mis. ' + c.prefix + 'snake')
    },
  },
  {
    cmd: ['gcek', 'cekgame'], ...G, owner: true, mainOnly: true, desc: 'Owner: cek renderer game (Chromium/sharp), sesi aktif, dan RAM', usage: '[tutup]',
    async run(c) {
      if (/^tutup/i.test(c.text)) { await closeBrowser(); return c.reply('✅ Chromium ditutup (akan diluncurkan ulang saat dibutuhkan).') }
      const t0 = Date.now()
      const test = await render({ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#38bdf8"/><text x="60" y="36" text-anchor="middle" font-size="18" fill="#fff">FATX OK</text></svg>', w: 120, h: 60 })
      const st = rendererStatus()
      const mem = process.memoryUsage()
      const lines = [
        '🧪 *Cek renderer game*',
        `Hasil tes: ${test.buffer ? `✅ via ${test.via} (${Date.now() - t0} ms)` : '❌ gagal'}`,
        `Chromium: ${st.exec ? `${st.exec} (${st.execSource})` : 'belum diluncurkan / tidak ditemukan'}`,
        st.lastError ? `Error terakhir: ${st.lastError}` : '',
        st.sparticuzError ? `@sparticuz/chromium: ${st.sparticuzError}` : '',
        `Render: ${st.renders} (Chromium ${st.chromiumOk}, sharp ${st.sharpOk}) • skala ${st.scale}x`,
        `Browser terbuka: ${st.browserOpen ? 'ya' : 'tidak'} • antrean: ${st.pending}`,
        `Sesi game aktif: ${sessions.count()}`,
        `RAM bot: ${(mem.rss / 1048576).toFixed(0)} MB (heap ${(mem.heapUsed / 1048576).toFixed(0)} MB)`,
        test.buffer ? '' : `Catatan: ${test.note || '-'}`,
      ].filter(Boolean)
      if (test.buffer) return c.send({ image: test.buffer, caption: lines.join('\n') })
      return c.reply(lines.join('\n'))
    },
  },
  {
    cmd: ['gamehtml', 'unduhgame'], ...G, desc: 'Versi lama: kirim file HTML game untuk dibuka di browser', usage: '<nama game>',
    async run(c) {
      const id = byName(c.text.trim().split(/\s+/)[0])
      if (!id) return c.reply(`Sebutkan nama game: ${GAME_IDS.map((k) => GAMES[k].cmds[0]).join(', ')}`)
      const file = GAMES[id].html
      const p = path.join(htmlDir, file)
      if (!fs.existsSync(p)) return c.reply('File game tidak ditemukan di folder games/.')
      await c.send({
        document: { url: p },
        mimetype: 'text/html',
        fileName: `FATX-${file}`,
        caption: `🎮 *${GAMES[id].title}* (versi file HTML)\n\n1. Unduh file ini\n2. Buka dengan Chrome / browser HP atau laptop\n3. Main! Tidak butuh internet.\n\n_Untuk main langsung di chat, pakai ${c.prefix}${GAMES[id].cmds[0]}._`,
      })
    },
  },
  {
    cmd: ['html', 'kirimhtml', 'sendhtml'],
    ...G,
    desc: 'Kirim kode HTML sebagai file .html (tulis kode atau balas pesan kode)',
    usage: '<kode html>',
    async run(c) {
      let code = c.text || c.quoted?.text
      if (!code) return c.reply(`Tulis kodenya atau balas pesan berisi kode HTML.\nContoh: ${c.prefix}html <h1>Halo</h1>`)
      code = code.replace(/^```(?:html)?\s*\n?|```$/gi, '').trim()
      if (!/<html|<!doctype/i.test(code)) code = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FATX</title></head><body>${code}</body></html>`
      await c.send({ document: Buffer.from(code, 'utf8'), mimetype: 'text/html', fileName: 'FATX-page.html', caption: '🌐 File HTML siap. Buka dengan browser.' })
    },
  },
  {
    cmd: ['portal', 'webgame', 'webapp'],
    ...G,
    desc: 'Buka Web Portal (Dashboard + semua game tap-layar real-time)',
    usage: '[nama game]',
    async run(c) {
      const id = byName(c.text.trim().split(/\s+/)[0])
      const info = getPortalInfo()
      const url = getPortalUrl(id || '')
      if (!url) {
        return c.reply(
          `🌐 *WEB PORTAL FATX*\n\n` +
            `Server Web Portal ${info.listening ? `sudah aktif di *port ${info.port}*` : 'siap dijalankan'}.\n` +
            `Agar bisa dibuka langsung dari WhatsApp, owner perlu mengatur alamat publiknya sekali dengan:\n` +
            `*${c.prefix}setweburl http://IP_PANEL:${info.port || 2229}*\n` +
            `_(atau domain HTTPS/Vercel Anda)_`,
        )
      }
      const title = id ? `🎮 Main ${GAMES[id].title} (Tap Layar)` : '🌐 Buka Web Portal & Games'
      const text = id
        ? `🎮 *${GAMES[id].title} — Mode Tap Layar (60fps)*\nKetuk tombol di bawah untuk langsung bermain di browser WhatsApp:\n${url}`
        : `🌐 *FATX WEB PORTAL (Dashboard & 7 Games)*\nKetuk tombol di bawah untuk membuka Dashboard & bermain Flappy Bird, Catur, Snake, 2048 langsung dengan sentuh layar:\n${url}`
      const sent = await sendFlow(c, {
        text,
        footer: 'FATX In-App Web Portal',
        buttons: [ctaUrl(title, url)],
      })
      if (!sent) return c.reply(text)
    },
  },
  {
    cmd: ['setweburl', 'setportal'],
    category: 'Owner',
    owner: true,
    mainOnly: true,
    desc: 'Owner: atur URL publik Web Portal untuk tombol browser di WhatsApp',
    usage: '<url | off>',
    async run(c) {
      const arg = c.text.trim()
      if (!arg) {
        const info = getPortalInfo()
        return c.reply(
          `URL Portal saat ini: ${info.url || '(belum diatur)'}\n` +
            `Port lokal aktif: ${info.port || '-'}\n\n` +
            `Contoh: *${c.prefix}setweburl http://IP_PANEL:${info.port || 2229}* atau *${c.prefix}setweburl off*`,
        )
      }
      if (/^(off|hapus|reset|none)$/i.test(arg)) {
        setPortalUrl('')
        return c.reply('✅ URL Web Portal dihapus.')
      }
      const saved = setPortalUrl(arg)
      return c.reply(`✅ URL Web Portal disimpan:\n${saved}\n\nTombol *🌐 Main Langsung* sekarang aktif di *${c.prefix}menu* dan semua *${c.prefix}game*!`)
    },
  },
]
