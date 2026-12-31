// Sambutan / perpisahan anggota grup, untuk bot utama dan jadibot (pengaturan masing-masing).
import config from '../config.js'
import { clearGroupCache, groupMeta } from './handler.js'
import { settingsFor } from './store.js'
import { formatMention, normJid, pnDigitsOnly, rememberLidMapping, resolveToPn } from './phone.js'
import { sleep } from './utils.js'

export async function onParticipants(sock, { id, participants, action }) {
  clearGroupCache(id)
  const g = settingsFor(sock).groupData(id)
  if (!g.welcome || !['add', 'remove'].includes(action)) return
  const meta = await groupMeta(sock, id).catch(() => null)
  const me = [sock.user?.id, sock.user?.lid].filter(Boolean).map(normJid)
  const mePn = pnDigitsOnly(sock.user?.id)
  for (const p of participants) {
    const rawId = typeof p === 'string' ? p : p?.phoneNumber || p?.id || p?.lid
    if (!rawId) continue
    if (typeof p === 'object' && p?.lid && p?.phoneNumber) rememberLidMapping(p.lid, p.phoneNumber)
    const resolved = await resolveToPn(sock, rawId, { meta })
    if (!resolved.jid || me.includes(normJid(resolved.jid)) || (mePn && resolved.number === mePn)) continue
    const m = formatMention(resolved)
    const tpl = action === 'add' ? g.welcomeText || config.messages.welcome : config.messages.bye
    const text = tpl.replaceAll('@user', m.tag).replaceAll('@group', meta?.subject || 'grup')
    await sock.sendMessage(id, { text, mentions: m.mentionJid ? [m.mentionJid] : [] }).catch(() => {})
    await sleep(500)
  }
}
