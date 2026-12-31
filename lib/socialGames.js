import { withBannerPayload } from './banners.js'
import { fmtCoin, getAccount, saveEconomy } from './economy.js'
import { num } from './utils.js'

const MIN_PLAYERS = 4
const DEFAULT_NIGHT_MS = 60_000
const DEFAULT_DAY_MS = 75_000
const WIN_REWARD_FC = 400

// Unified configuration per game mode so Werewolf and Mafia share one deduction loop.
export const GAME_THEMES = {
  werewolf: {
    mode: 'werewolf',
    title: 'WEREWOLF',
    emoji: '🐺',
    cmd: 'ww',
    actionCmd: 'wwaksi',
    voteCmd: 'wwvote',
    evilFaction: 'werewolf',
    goodFaction: 'village',
    evilLabel: 'Werewolf',
    goodLabel: 'Desa',
    roles: {
      evil: { id: 'werewolf', name: 'Werewolf', emoji: '🐺', nightVerb: 'menerkam', hint: 'Pilih 1 korban tiap malam.' },
      seer: { id: 'seer', name: 'Seer (Penerawang)', emoji: '🔮', nightVerb: 'menerawang', hint: 'Cek identitas asli 1 pemain tiap malam.' },
      guard: { id: 'guardian', name: 'Guardian (Pelindung)', emoji: '🛡️', nightVerb: 'melindungi', hint: 'Lindungi 1 pemain dari serangan malam.' },
      villager: { id: 'villager', name: 'Warga Desa', emoji: '🧑‍🌾', nightVerb: '', hint: 'Diskusikan dan vote Werewolf saat siang.' },
    },
    nightOpenText: (round, list, cmd, pfx = '.') =>
      `🌙 *MALAM KE-${round} TIBA (WEREWOLF)*\n\nSemua warga tertidur...\nPeran aktif silakan kirim aksi lewat *chat pribadi* ke bot:\n` +
      `Ketik \`${pfx}${cmd} <nomor>\` (waktu 60 detik).\n\n${list}`,
    dayOpenText: (round, events, list, voteCmd, pfx = '.') =>
      `☀️ *PAGI KE-${round} (WEREWOLF)*\n\n${events}\n\n🗳️ *Waktunya Diskusi & Voting (75 detik)*\n` +
      `Ketik \`${pfx}${voteCmd} <nomor>\` atau \`${pfx}${voteCmd} skip\`.\n\n${list}`,
    savedText: '🛡️ Penjaga berhasil menggagalkan serangan Werewolf malam ini! Tidak ada korban jiwa.',
    killedText: (p, r) => `💀 *${p.name}* ditemukan tewas diterkam Werewolf! (Peran: ${r.emoji} *${r.name}*)`,
  },
  mafia: {
    mode: 'mafia',
    title: 'MAFIA',
    emoji: '🕶️',
    cmd: 'mafia',
    actionCmd: 'maksi',
    voteCmd: 'mvote',
    evilFaction: 'mafia',
    goodFaction: 'town',
    evilLabel: 'Mafia',
    goodLabel: 'Warga Kota',
    roles: {
      evil: { id: 'mafia', name: 'Mafia', emoji: '🔫', nightVerb: 'mengeksekusi', hint: 'Pilih 1 target eliminasi tiap malam.' },
      seer: { id: 'detective', name: 'Detektif', emoji: '🕵️', nightVerb: 'menyelidiki', hint: 'Selidiki apakah 1 pemain termasuk Mafia.' },
      guard: { id: 'doctor', name: 'Dokter', emoji: '💉', nightVerb: 'menyelamatkan', hint: 'Obati 1 pemain untuk mencegah serangan Mafia.' },
      villager: { id: 'citizen', name: 'Warga Kota', emoji: '🏙️', nightVerb: '', hint: 'Temukan anggota Mafia saat rapat kota.' },
    },
    nightOpenText: (round, list, cmd, pfx = '.') =>
      `🌃 *MALAM KE-${round} DI KOTA (MAFIA)*\n\nKota gelap gulita...\nMafia, Detektif, dan Dokter silakan kirim aksi lewat *chat pribadi* ke bot:\n` +
      `Ketik \`${pfx}${cmd} <nomor>\` (waktu 60 detik).\n\n${list}`,
    dayOpenText: (round, events, list, voteCmd, pfx = '.') =>
      `🏙️ *RAPAT KOTA KE-${round} (MAFIA)*\n\n${events}\n\n🗳️ *Voting Eksekusi Tersangka (75 detik)*\n` +
      `Ketik \`${pfx}${voteCmd} <nomor>\` atau \`${pfx}${voteCmd} skip\`.\n\n${list}`,
    savedText: '💉 Dokter tiba tepat waktu dan menyelamatkan target serangan Mafia malam ini!',
    killedText: (p, r) => `🚔 *${p.name}* menjadi korban penembakan Mafia tadi malam! (Peran: ${r.emoji} *${r.name}*)`,
  },
}

const sessions = new Map() // key: `${mode}:${groupJid}`

const sessionKey = (bot, mode, groupJid) => `${bot || 'main'}:${mode}:${groupJid}`

function shuffle(arr, rng = Math.random) {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function sameIdentity(player, sender) {
  const keys = [num(sender?.id), num(sender?.pn), num(sender)].filter(Boolean)
  const pKeys = [num(player.jid), num(player.pn)].filter(Boolean)
  return keys.some((k) => pKeys.includes(k)) || player.jid === sender?.id
}

function clearTimer(game) {
  if (!game?.timer) return
  clearTimeout(game.timer)
  game.timer = null
}

export function buildRoleDeck(count, mode, rng = Math.random) {
  const theme = GAME_THEMES[mode]
  const evilCount = Math.max(1, Math.floor(count / 4))
  const deck = []
  for (let i = 0; i < evilCount; i++) deck.push({ ...theme.roles.evil, faction: theme.evilFaction })
  deck.push({ ...theme.roles.seer, faction: theme.goodFaction })
  if (count >= 5) deck.push({ ...theme.roles.guard, faction: theme.goodFaction })
  while (deck.length < count) deck.push({ ...theme.roles.villager, faction: theme.goodFaction })
  return shuffle(deck, rng)
}

function formatPlayerList(game, revealAll = false) {
  return game.players
    .map((p, i) => {
      const status = p.alive ? '🟢' : '💀'
      const roleTag = revealAll && p.role ? ` — ${p.role.emoji} ${p.role.name}` : ''
      return `${i + 1}. ${status} ${p.name}${roleTag}`
    })
    .join('\n')
}

function resolveTarget(game, token) {
  const clean = String(token || '').trim()
  if (!clean) return null
  if (/^\d{1,2}$/.test(clean)) {
    const idx = Number(clean) - 1
    return game.players[idx] || null
  }
  const digits = num(clean)
  if (digits) return game.players.find((p) => num(p.jid) === digits || num(p.pn) === digits) || null
  const low = clean.toLowerCase()
  return game.players.find((p) => p.name.toLowerCase().includes(low)) || null
}

function checkWinner(game) {
  const theme = GAME_THEMES[game.mode]
  const alive = game.players.filter((p) => p.alive)
  const evilAlive = alive.filter((p) => p.role.faction === theme.evilFaction)
  const goodAlive = alive.filter((p) => p.role.faction === theme.goodFaction)
  if (evilAlive.length === 0) return { faction: theme.goodFaction, label: theme.goodLabel }
  if (evilAlive.length >= goodAlive.length) return { faction: theme.evilFaction, label: theme.evilLabel }
  return null
}

async function awardWinners(game, winner) {
  const winners = game.players.filter((p) => p.role.faction === winner.faction)
  for (const w of winners) {
    const acc = getAccount(w.pn || w.jid, w.name)
    if (acc) acc.wallet += WIN_REWARD_FC
  }
  saveEconomy()
}

async function sendGroup(game, text, withBanner = false) {
  const payload = withBanner ? withBannerPayload(game.mode, text) : { text }
  return game.send(game.groupJid, payload).catch(() => {})
}

async function sendDm(game, player, text, withBanner = false) {
  const payload = withBanner ? withBannerPayload(game.mode, text) : { text }
  return game.send(player.pn || player.jid, payload).catch(() => {})
}

function schedulePhase(game, ms, fn) {
  clearTimer(game)
  if (!ms || ms <= 0) return
  game.deadline = Date.now() + ms
  game.timer = setTimeout(() => {
    game.timer = null
    fn().catch(() => {})
  }, ms)
  game.timer.unref?.()
}

function requiredNightActors(game) {
  const theme = GAME_THEMES[game.mode]
  const activeIds = new Set([theme.roles.evil.id, theme.roles.seer.id, theme.roles.guard.id])
  return game.players.filter((p) => p.alive && activeIds.has(p.role.id))
}

async function finishGame(game, winner, reasonText) {
  clearTimer(game)
  game.phase = 'finished'
  await awardWinners(game, winner)
  const list = formatPlayerList(game, true)
  sessions.delete(sessionKey(game.bot, game.mode, game.groupJid))
  const text =
    `🏆 *PERMAINAN ${GAME_THEMES[game.mode].title} SELESAI!*\n\n` +
    `${reasonText}\n` +
    `🎉 Pemenang: *${winner.label}* (+${fmtCoin(WIN_REWARD_FC)} untuk tim pemenang)\n\n` +
    `📋 *Daftar Peran Asli:*\n${list}`
  await sendGroup(game, text, true)
  return { ended: true, winner, text }
}

async function enterNight(game) {
  const theme = GAME_THEMES[game.mode]
  game.phase = 'night'
  game.round += 1
  game.nightActions = new Map() // playerJid -> targetIndex
  game.votes = new Map()
  const list = formatPlayerList(game, false)
  await sendGroup(game, theme.nightOpenText(game.round, list, theme.actionCmd, game.prefix), true)
  schedulePhase(game, game.nightMs, () => resolveNight(game))
}

export async function resolveNight(game) {
  if (game.phase !== 'night') return null
  clearTimer(game)
  const theme = GAME_THEMES[game.mode]

  // Tally evil team targets (last/majority choice wins)
  const evilTargets = new Map()
  let guardedTarget = null
  for (const [actorJid, targetIdx] of game.nightActions.entries()) {
    const actor = game.players.find((p) => p.jid === actorJid && p.alive)
    const target = game.players[targetIdx]
    if (!actor || !target || !target.alive) continue

    if (actor.role.id === theme.roles.evil.id) {
      evilTargets.set(target.jid, (evilTargets.get(target.jid) || 0) + 1)
    } else if (actor.role.id === theme.roles.guard.id) {
      guardedTarget = target.jid
    } else if (actor.role.id === theme.roles.seer.id) {
      const isEvil = target.role.faction === theme.evilFaction
      await sendDm(
        game,
        actor,
        `${actor.role.emoji} *Hasil ${actor.role.name} (Malam ${game.round}):*\n` +
          `*${target.name}* adalah *${isEvil ? `${theme.evilLabel} (${target.role.name})` : `Bukan ${theme.evilLabel} (${target.role.name})`}*.`,
      )
    }
  }

  let victim = null
  if (evilTargets.size > 0) {
    const [topJid] = [...evilTargets.entries()].sort((a, b) => b[1] - a[1])[0]
    victim = game.players.find((p) => p.jid === topJid && p.alive) || null
  }

  let eventText = '🌙 Malam berlalu dengan tenang. Tidak ada korban jiwa.'
  if (victim) {
    if (victim.jid === guardedTarget) {
      eventText = theme.savedText
    } else {
      victim.alive = false
      eventText = theme.killedText(victim, victim.role)
    }
  }

  const winner = checkWinner(game)
  if (winner) return finishGame(game, winner, eventText)

  game.phase = 'day'
  game.votes = new Map()
  const list = formatPlayerList(game, false)
  await sendGroup(game, theme.dayOpenText(game.round, eventText, list, theme.voteCmd, game.prefix), true)
  schedulePhase(game, game.dayMs, () => resolveDay(game))
  return { phase: 'day', eventText }
}

export async function resolveDay(game) {
  if (game.phase !== 'day') return null
  clearTimer(game)
  const theme = GAME_THEMES[game.mode]

  const counts = new Map()
  for (const choice of game.votes.values()) {
    counts.set(choice, (counts.get(choice) || 0) + 1)
  }

  let report = '⚖️ Voting berakhir seri atau mayoritas memilih skip. Tidak ada yang dieksekusi.'
  if (counts.size > 0) {
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1])
    const [topChoice, topVotes] = sorted[0]
    const tied = sorted[1] && sorted[1][1] === topVotes
    if (!tied && topChoice !== 'skip') {
      const target = game.players.find((p) => p.jid === topChoice && p.alive)
      if (target) {
        target.alive = false
        report = `🔨 Mayoritas (${topVotes} suara) mengeksekusi *${target.name}*!\nPeran aslinya: ${target.role.emoji} *${target.role.name}*.`
      }
    }
  }

  const winner = checkWinner(game)
  if (winner) return finishGame(game, winner, report)

  await sendGroup(game, report)
  await enterNight(game)
  return { phase: game.phase, report }
}

export function createLobby({ bot = 'main', prefix = '.', mode, groupJid, host, send, nightMs = DEFAULT_NIGHT_MS, dayMs = DEFAULT_DAY_MS }) {
  const theme = GAME_THEMES[mode]
  if (!theme) return { ok: false, reason: 'Mode permainan tidak valid.' }
  const key = sessionKey(bot, mode, groupJid)
  if (sessions.has(key)) {
    return { ok: false, reason: `Sudah ada sesi *${theme.title}* aktif di grup ini. Ketik \`${prefix}${theme.cmd} join\` atau \`${prefix}${theme.cmd} stop\`.` }
  }
  const game = {
    bot: bot || 'main',
    prefix: prefix || '.',
    mode,
    groupJid,
    hostJid: host.id,
    phase: 'lobby',
    round: 0,
    players: [{ jid: host.id, pn: host.pn || host.id, name: host.name || num(host.pn || host.id), alive: true, role: null }],
    nightActions: new Map(),
    votes: new Map(),
    nightMs,
    dayMs,
    deadline: 0,
    timer: null,
    send,
  }
  sessions.set(key, game)
  return { ok: true, game }
}

export function joinLobby({ bot = 'main', prefix = '.', mode, groupJid, player }) {
  const game = sessions.get(sessionKey(bot, mode, groupJid))
  if (!game) return { ok: false, reason: `Belum ada lobi aktif. Buat dengan \`${prefix}${GAME_THEMES[mode].cmd} create\`.` }
  if (game.phase !== 'lobby') return { ok: false, reason: 'Permainan sudah berjalan, tunggu ronde berikutnya.' }
  if (game.players.some((p) => sameIdentity(p, player))) return { ok: false, reason: 'Kamu sudah bergabung di lobi ini.' }
  if (game.players.length >= 20) return { ok: false, reason: 'Lobi penuh (maksimal 20 pemain).' }
  game.players.push({
    jid: player.id,
    pn: player.pn || player.id,
    name: player.name || num(player.pn || player.id),
    alive: true,
    role: null,
  })
  return { ok: true, game }
}

export function leaveLobby({ bot = 'main', mode, groupJid, player }) {
  const game = sessions.get(sessionKey(bot, mode, groupJid))
  if (!game) return { ok: false, reason: 'Tidak ada sesi aktif.' }
  if (game.phase !== 'lobby') return { ok: false, reason: 'Tidak bisa keluar setelah permainan dimulai.' }
  const idx = game.players.findIndex((p) => sameIdentity(p, player))
  if (idx < 0) return { ok: false, reason: 'Kamu tidak berada di lobi ini.' }
  game.players.splice(idx, 1)
  if (game.players.length === 0) {
    clearTimer(game)
    sessions.delete(sessionKey(bot, mode, groupJid))
    return { ok: true, closed: true }
  }
  return { ok: true, game }
}

export async function startGame({ bot = 'main', prefix = '.', mode, groupJid, starter, rng = Math.random }) {
  const game = sessions.get(sessionKey(bot, mode, groupJid))
  const theme = GAME_THEMES[mode]
  if (!game) return { ok: false, reason: `Belum ada lobi. Ketik \`${prefix}${theme.cmd} create\` dulu.` }
  if (game.phase !== 'lobby') return { ok: false, reason: 'Permainan sudah dimulai.' }
  if (game.players.length < MIN_PLAYERS) {
    return { ok: false, reason: `Minimal ${MIN_PLAYERS} pemain untuk memulai ${theme.title} (saat ini ${game.players.length}).` }
  }

  const deck = buildRoleDeck(game.players.length, mode, rng)
  game.players.forEach((p, idx) => {
    p.alive = true
    p.role = deck[idx]
  })

  const evilPeers = game.players.filter((p) => p.role.faction === theme.evilFaction).map((p) => p.name)
  for (const p of game.players) {
    const teamInfo =
      p.role.faction === theme.evilFaction && evilPeers.length > 1 ? `\nRekan tim: ${evilPeers.join(', ')}` : ''
    const nightHint = p.role.nightVerb ? `\nKirim aksi malam lewat DM: \`${game.prefix}${theme.actionCmd} <nomor>\`` : ''
    await sendDm(
      game,
      p,
      `${theme.emoji} *PERAN ${theme.title} ANDA:*\n` +
        `${p.role.emoji} *${p.role.name}*\n` +
        `${p.role.hint}${teamInfo}${nightHint}`,
      true,
    )
  }

  await enterNight(game)
  return { ok: true, game, starter }
}

export async function submitNightAction({ bot = 'main', mode, sender, targetToken }) {
  const theme = GAME_THEMES[mode]
  const activeGames = [...sessions.values()].filter((g) => g.bot === (bot || 'main') && g.mode === mode && g.phase === 'night')
  let game = null
  let actor = null
  for (const g of activeGames) {
    const found = g.players.find((p) => p.alive && sameIdentity(p, sender))
    if (found) {
      game = g
      actor = found
      break
    }
  }
  if (!game || !actor) return { ok: false, reason: `Kamu tidak sedang bermain dalam fase malam ${theme.title}.` }
  if (!actor.role?.nightVerb) return { ok: false, reason: `Peran ${actor.role?.name || 'Warga'} tidak punya aksi malam.` }

  const target = resolveTarget(game, targetToken)
  if (!target || !target.alive) return { ok: false, reason: 'Target tidak valid atau sudah gugur. Pilih nomor pemain yang masih hidup (🟢).' }

  const targetIdx = game.players.indexOf(target)
  game.nightActions.set(actor.jid, targetIdx)

  const required = requiredNightActors(game)
  const doneAll = required.every((r) => game.nightActions.has(r.jid))
  if (doneAll) await resolveNight(game)

  return {
    ok: true,
    actor,
    target,
    autoAdvanced: doneAll,
    reply: `✅ Aksi tercatat: ${actor.role.emoji} ${actor.role.nightVerb} *${target.name}*.`,
  }
}

export async function submitDayVote({ bot = 'main', mode, groupJid, sender, targetToken }) {
  const theme = GAME_THEMES[mode]
  const game = sessions.get(sessionKey(bot, mode, groupJid))
  if (!game || game.phase !== 'day') return { ok: false, reason: `Tidak ada sesi voting ${theme.title} yang sedang berlangsung.` }

  const voter = game.players.find((p) => p.alive && sameIdentity(p, sender))
  if (!voter) return { ok: false, reason: 'Hanya pemain yang masih hidup yang dapat melakukan voting.' }

  const low = String(targetToken || '').trim().toLowerCase()
  let label = 'Skip'
  if (low === 'skip' || low === 'lewat') {
    game.votes.set(voter.jid, 'skip')
  } else {
    const target = resolveTarget(game, targetToken)
    if (!target || !target.alive) return { ok: false, reason: 'Target vote tidak ditemukan atau sudah mati. Gunakan nomor urut pemain atau `skip`.' }
    game.votes.set(voter.jid, target.jid)
    label = target.name
  }

  const aliveCount = game.players.filter((p) => p.alive).length
  const allVoted = game.votes.size >= aliveCount
  if (allVoted) await resolveDay(game)

  return {
    ok: true,
    voter,
    votedLabel: label,
    totalVotes: game.votes.size,
    aliveCount,
    autoAdvanced: allVoted,
  }
}

export function stopGame({ bot = 'main', mode, groupJid }) {
  const key = sessionKey(bot, mode, groupJid)
  const game = sessions.get(key)
  if (!game) return { ok: false, reason: 'Tidak ada permainan aktif untuk dihentikan.' }
  clearTimer(game)
  sessions.delete(key)
  return { ok: true, game }
}

export function getGameStatus(mode, groupJid, bot = 'main') {
  const game = sessions.get(sessionKey(bot, mode, groupJid))
  if (!game) return null
  return {
    mode: game.mode,
    phase: game.phase,
    round: game.round,
    players: game.players,
    votes: game.votes.size,
    listText: formatPlayerList(game, false),
  }
}

export function resetAllSocialGames() {
  for (const g of sessions.values()) clearTimer(g)
  sessions.clear()
}
