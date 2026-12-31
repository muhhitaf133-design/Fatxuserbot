// Sticker yang MENEMPEL pada pesan (bukan balasan): stickerMessage biasa yang diberi
// messageAssociation tipe 11 (STICKER_ANNOTATION) ke pesan target, lalu di-relay dengan node <meta>.
export const MAX_BURST = 25
const DELAY_MS = 350
const STICKER_ANNOTATION = 11

// Unggah satu kali per sticker, hasilnya dipakai ulang untuk tiap kiriman.
async function buildSticker(sock, buffer) {
  const { generateWAMessageContent } = await import('@whiskeysockets/baileys')
  return generateWAMessageContent({ sticker: buffer }, { upload: sock.waUploadToServer })
}

const META = {
  tag: 'meta',
  attrs: { message_association_type: 'sticker_annotation', 'decrypt-fail': 'hide' },
}

// stickers: [{ buffer, animated }] ; dikirim bergiliran sampai `count`.
export async function sendStickerAnnotations(sock, jid, target, stickers, count, { build = buildSticker, delay = DELAY_MS } = {}) {
  const total = Math.min(MAX_BURST, Math.max(1, Math.floor(count)))
  const parentMessageKey = { remoteJid: jid, id: target.id, fromMe: !!target.fromMe }
  if (jid.endsWith('@g.us') && target.participant) parentMessageKey.participant = target.participant

  const cache = new Map()
  let sent = 0
  let error = ''
  for (let i = 0; i < total; i++) {
    const item = stickers[i % stickers.length]
    try {
      if (!cache.has(item)) cache.set(item, await build(sock, item.buffer))
      const base = cache.get(item)
      const message = {
        ...base,
        stickerMessage: { ...base.stickerMessage, isAnimated: !!item.animated },
        messageContextInfo: { messageAssociation: { associationType: STICKER_ANNOTATION, parentMessageKey } },
      }
      await sock.relayMessage(jid, message, { additionalNodes: [META] })
      sent++
    } catch (e) {
      error = e?.message || String(e)
      break // jangan terus mencoba bila sudah ditolak
    }
    if (i < total - 1 && delay) await new Promise((r) => setTimeout(r, delay))
  }
  return { sent, total, error }
}
