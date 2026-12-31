// Helper React CH: validasi link, parsing emoji, pengiriman, dan riwayat (per bot).
// Batas protokol: SATU akun hanya punya SATU reaction per postingan (reaction baru menimpa
// yang lama). Karena itu hanya emoji pertama yang dikirim; sisanya dilaporkan "tidak dikirim".
import { collection } from './db.js'

export const MAX_PICK = 15
export const PALETTE = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '😍', '🥰', '😎', '🤩', '💯', '✅', '🚀', '👀', '🤔', '😡', '💔']
const MAX_LOG = 50

const LINK = /^https?:\/\/(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]{15,40})\/(\d{1,12})\/?(?:\?\S*)?$/i

export function parseChannelLink(text) {
  const m = LINK.exec(String(text || '').trim())
  return m ? { invite: m[1], serverId: m[2] } : null
}

const isEmoji = (g) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(g)

// Menerima emoji langsung dan/atau nomor dari daftar PALETTE.
export function parseEmojis(tokens) {
  const out = []
  const invalid = []
  const seg = new Intl.Segmenter()
  for (const token of tokens.join(' ').split(/[\s,]+/).filter(Boolean)) {
    if (/^\d+$/.test(token)) {
      const e = PALETTE[Number(token) - 1]
      if (e) out.push(e)
      else invalid.push(token)
      continue
    }
    for (const { segment } of seg.segment(token)) {
      if (isEmoji(segment)) out.push(segment)
      else invalid.push(segment)
    }
  }
  return { emojis: [...new Set(out)], invalid }
}

// Identitas Android membuat WhatsApp membalas query Channel dalam format biner (bukan JSON),
// sehingga parser Baileys gagal. ID Channel tetap tertulis di balasan mentahnya, jadi balasan itu
// disalin selama query berjalan lalu ID-nya diambil langsung. Identitas login tidak diubah.
const JID_IN_REPLY = /120363\d{9,15}@newsletter/g

export function jidFromReplies(replies, invite) {
  const texts = replies.map((b) => Buffer.from(b).toString('latin1'))
  const matching = texts.filter((t) => t.includes(invite))
  const ids = new Set((matching.length ? matching : texts).flatMap((t) => t.match(JID_IN_REPLY) || []))
  return ids.size === 1 ? [...ids][0] : null // ragu = jangan menebak
}

export async function resolveChannel(api, invite, ws) {
  if (!api?.metadata) throw new Error('Versi Baileys/sesi ini tidak menyediakan pencarian info Channel.')
  const replies = []
  const grab = (frame) => {
    if (frame?.tag !== 'iq' || frame.attrs?.type !== 'result' || !Array.isArray(frame.content)) return
    const body = frame.content.find((x) => x?.tag === 'result')?.content
    if (body instanceof Uint8Array) replies.push(body)
  }
  ws?.on?.('frame', grab)
  let meta = null
  let error = null
  try {
    meta = await api.metadata('invite', invite)
  } catch (e) {
    error = e
  } finally {
    ws?.off?.('frame', grab)
  }
  if (String(meta?.id || '').endsWith('@newsletter')) return { jid: meta.id, name: meta.name || meta.thread_metadata?.name?.text || 'Channel' }
  const jid = jidFromReplies(replies, invite)
  if (jid) return { jid, name: `Channel ${jid.split('@')[0]}` }
  if (error && !(error instanceof SyntaxError)) throw error
  throw new Error(error ? 'Balasan WhatsApp tidak bisa dibaca dan ID Channel tidak ditemukan di dalamnya.' : 'Channel tidak ditemukan. Cek linknya.')
}

export async function sendReaction(api, post, emojis) {
  if (!api?.react) throw new Error('Versi Baileys ini tidak menyediakan newsletterReactMessage.')
  const [first, ...rest] = emojis
  const result = { emoji: first, ok: 0, failed: 0, skipped: rest, error: '' }
  try {
    await api.react(post.jid, post.serverId, first)
    result.ok = 1
  } catch (e) {
    result.failed = 1
    result.error = e?.message || String(e)
  }
  return result
}

const logs = () => collection('reactch', {})
export const getLog = (bot) => logs().data[bot] || []
export function addLog(bot, entry) {
  const col = logs()
  col.data[bot] = [entry, ...getLog(bot)].slice(0, MAX_LOG)
  col.save()
}
export function clearLog(bot) {
  const col = logs()
  const n = getLog(bot).length
  delete col.data[bot]
  col.save()
  return n
}
