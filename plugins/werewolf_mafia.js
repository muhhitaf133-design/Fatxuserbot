import { replyBanner } from '../lib/banners.js'
import {
  createLobby,
  GAME_THEMES,
  getGameStatus,
  joinLobby,
  leaveLobby,
  startGame,
  stopGame,
  submitDayVote,
  submitNightAction,
} from '../lib/socialGames.js'

const G = { category: 'Game' }

function helpText(theme, prefix) {
  return (
    `${theme.emoji} *PERMAINAN ${theme.title}*\n\n` +
    `• *${prefix}${theme.cmd} create* : buat lobi di grup\n` +
    `• *${prefix}${theme.cmd} join* (atau \`${prefix}${theme.cmd === 'ww' ? 'wwjoin' : 'mjoin'}\`) : gabung lobi\n` +
    `• *${prefix}${theme.cmd} leave* : keluar lobi\n` +
    `• *${prefix}${theme.cmd} start* (atau \`${prefix}${theme.cmd === 'ww' ? 'wwstart' : 'mstart'}\`) : mulai (min. 4 pemain)\n` +
    `• *${prefix}${theme.actionCmd} <nomor>* : kirim aksi malam lewat *DM bot*\n` +
    `• *${prefix}${theme.voteCmd} <nomor|skip>* : voting saat siang di grup\n` +
    `• *${prefix}${theme.cmd} status* : lihat pemain & fase\n` +
    `• *${prefix}${theme.cmd} stop* : hentikan sesi`
  )
}

function senderObj(c) {
  return { id: c.sender.id, pn: c.sender.pn || c.sender.id, name: c.pushName || 'Pemain' }
}

async function handleLobbyAction(c, mode, sub) {
  const theme = GAME_THEMES[mode]
  if (!sub || sub === 'help') return replyBanner(c, mode, helpText(theme, c.prefix))

  const bot = c.subbotNumber || 'main'
  if (['create', 'buat', 'new'].includes(sub)) {
    const res = createLobby({
      bot,
      prefix: c.prefix,
      mode,
      groupJid: c.jid,
      host: senderObj(c),
      send: (jid, content) => c.sock.sendMessage(jid, content),
    })
    if (!res.ok) return c.reply(`❌ ${res.reason}`)
    return replyBanner(
      c,
      mode,
      `${theme.emoji} *Lobi ${theme.title} Dibuka!*\n\n` +
        `Host: *${res.game.players[0].name}*\n` +
        `Ketik *${c.prefix}${theme.cmd} join* untuk bergabung (minimal 4 pemain).\n` +
        `Jika sudah cukup, ketik *${c.prefix}${theme.cmd} start*.`,
    )
  }

  if (['join', 'gabung'].includes(sub)) {
    const res = joinLobby({ bot, prefix: c.prefix, mode, groupJid: c.jid, player: senderObj(c) })
    if (!res.ok) return c.reply(`❌ ${res.reason}`)
    return c.reply(`✅ *${c.pushName}* bergabung ke *${theme.title}* (${res.game.players.length} pemain).`)
  }

  if (['leave', 'keluar'].includes(sub)) {
    const res = leaveLobby({ bot, mode, groupJid: c.jid, player: senderObj(c) })
    if (!res.ok) return c.reply(`❌ ${res.reason}`)
    return c.reply(res.closed ? `Lobi ${theme.title} ditutup karena kosong.` : `👋 *${c.pushName}* keluar dari lobi (${res.game.players.length} tersisa).`)
  }

  if (['start', 'mulai'].includes(sub)) {
    const res = await startGame({ bot, prefix: c.prefix, mode, groupJid: c.jid, starter: senderObj(c) })
    if (!res.ok) return c.reply(`❌ ${res.reason}`)
    return null
  }

  if (['status', 'cek', 'list'].includes(sub)) {
    const st = getGameStatus(mode, c.jid, bot)
    if (!st) return c.reply(`Belum ada sesi ${theme.title} aktif. Ketik *${c.prefix}${theme.cmd} create*.`)
    return c.reply(
      `${theme.emoji} *Status ${theme.title}*\n` +
        `Fase: *${st.phase.toUpperCase()}* (Ronde ${st.round})\n` +
        `Pemain (${st.players.length}):\n${st.listText}`,
    )
  }

  if (['stop', 'end', 'bubar'].includes(sub)) {
    const res = stopGame({ bot, mode, groupJid: c.jid })
    return c.reply(res.ok ? `🛑 Permainan *${theme.title}* dihentikan.` : `❌ ${res.reason}`)
  }

  return c.reply(helpText(theme, c.prefix))
}

function buildModeCommands(mode, mainAliases, shortPrefix) {
  const theme = GAME_THEMES[mode]
  return [
    {
      ...G,
      group: true,
      cmd: mainAliases,
      desc: `Main game ${theme.title} bersama di grup (create/join/start/status/stop)`,
      usage: '<create|join|leave|start|status|stop>',
      run: (c) => handleLobbyAction(c, mode, (c.args[0] || '').toLowerCase()),
    },
    {
      ...G,
      group: true,
      cmd: [`${shortPrefix}join`],
      desc: `Gabung lobi ${theme.title}`,
      run: (c) => handleLobbyAction(c, mode, 'join'),
    },
    {
      ...G,
      group: true,
      cmd: [`${shortPrefix}start`],
      desc: `Mulai permainan ${theme.title}`,
      run: (c) => handleLobbyAction(c, mode, 'start'),
    },
    {
      ...G,
      group: true,
      cmd: [`${shortPrefix}stop`],
      desc: `Hentikan permainan ${theme.title}`,
      run: (c) => handleLobbyAction(c, mode, 'stop'),
    },
    {
      ...G,
      cmd: [theme.actionCmd],
      desc: `Kirim aksi malam ${theme.title} lewat DM bot`,
      usage: '<nomor_target>',
      async run(c) {
        if (c.isGroup) {
          try { await c.sock.sendMessage(c.jid, { delete: c.m.key }) } catch {}
          return c.reply(`🔒 Kirim *${c.prefix}${theme.actionCmd} <nomor>* lewat *chat pribadi (DM)* ke bot agar peranmu tetap rahasia!`)
        }
        const token = c.args[0] || c.text
        if (!token) return c.reply(`Contoh: *${c.prefix}${theme.actionCmd} 2*`)
        const res = await submitNightAction({ bot: c.subbotNumber || 'main', mode, sender: senderObj(c), targetToken: token })
        return c.reply(res.ok ? res.reply : `❌ ${res.reason}`)
      },
    },
    {
      ...G,
      group: true,
      cmd: [theme.voteCmd],
      desc: `Vote pemain atau skip saat siang (${theme.title})`,
      usage: '<nomor|@user|skip>',
      async run(c) {
        const token = c.users()[0] || c.args[0] || c.text
        if (!token) return c.reply(`Contoh: *${c.prefix}${theme.voteCmd} 2* atau *${c.prefix}${theme.voteCmd} skip*`)
        const res = await submitDayVote({ bot: c.subbotNumber || 'main', mode, groupJid: c.jid, sender: senderObj(c), targetToken: token })
        if (!res.ok) return c.reply(`❌ ${res.reason}`)
        if (res.autoAdvanced) return null
        return c.reply(`🗳️ *${res.voter.name}* memilih *${res.votedLabel}* (${res.totalVotes}/${res.aliveCount} suara).`)
      },
    },
  ]
}

export default [
  ...buildModeCommands('werewolf', ['ww', 'werewolf'], 'ww'),
  ...buildModeCommands('mafia', ['mafia', 'mafiawar'], 'm'),
]
