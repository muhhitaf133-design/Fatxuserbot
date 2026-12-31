// Deteksi pesan crash / virtex / bug WhatsApp sebelum diproses lebih lanjut oleh bot.
const COMBINING_RE = /[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0e31\u0e34-\u0e3a\u20d0-\u20ff\ufe20-\ufe2f]/g
const INVISIBLE_RE = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g
const SKIP_KEYS = new Set([
  'jpegThumbnail',
  'pngThumbnail',
  'mediaKey',
  'fileSha256',
  'fileEncSha256',
  'waveform',
  'scansSidecar',
  'midQualityFileSha256',
  'historySyncNotification',
  'appStateSyncKeyShare',
])
const WRAPPERS = new Set([
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'deviceSentMessage',
  'editedMessage',
  'associatedChildMessage',
  'groupMentionedMessage',
  'groupStatusMessage',
  'groupStatusMessageV2',
  'botInvokeMessage',
])

function checkString(str) {
  if (str.length > 25000) return 'teks terlalu panjang (virtex)'
  if (str.length >= 100) {
    const inv = str.match(INVISIBLE_RE)?.length || 0
    if (inv > 100) return 'bom karakter tak terlihat / RTL override'
    const comb = str.match(COMBINING_RE)?.length || 0
    if (comb > 350 || (str.length >= 250 && comb / str.length > 0.45)) return 'bom karakter Unicode / zalgo'
  }
  return null
}

/** Inspects a raw WAMessage for WhatsApp crash/virtex payloads without throwing. */
export function detectCrashMessage(m) {
  try {
    const root = m?.message
    if (!root || typeof root !== 'object') return { crash: false }

    // Cek kedalaman wrapper
    let cur = root
    for (let depth = 0; depth <= 10; depth++) {
      if (depth > 8) return { crash: true, reason: 'wrapper pesan terlalu dalam' }
      let next = null
      for (const w of WRAPPERS) {
        if (cur[w]?.message) {
          next = cur[w].message
          break
        }
      }
      if (!next) break
      cur = next
    }

    // Cek pola khusus tipe pesan rawan crash
    if (cur.documentMessage?.pageCount > 100000) return { crash: true, reason: 'bom jumlah halaman dokumen' }
    if (cur.contactsArrayMessage?.contacts?.length > 50) return { crash: true, reason: 'bom kontak massal' }
    if (cur.contactMessage?.vcard?.length > 15000) return { crash: true, reason: 'bom vCard terlalu besar' }
    if (cur.listMessage?.sections?.length > 30) return { crash: true, reason: 'bom listMessage' }
    if (cur.buttonsMessage?.buttons?.length > 20) return { crash: true, reason: 'bom buttonsMessage' }
    if (cur.interactiveMessage?.carouselMessage?.cards?.length > 15) return { crash: true, reason: 'bom carouselMessage' }
    if (cur.interactiveMessage?.nativeFlowMessage?.buttons?.length > 25) return { crash: true, reason: 'bom nativeFlowMessage' }
    if (cur.orderMessage?.itemCount > 100000) return { crash: true, reason: 'bom orderMessage' }

    // Traversal terbatas untuk teks, mentions, dan kompleksitas payload
    let totalText = 0
    let nodes = 0
    const stack = [root]
    const seen = new Set()

    while (stack.length) {
      const node = stack.pop()
      if (!node || typeof node !== 'object') continue
      if (node instanceof Uint8Array || Buffer.isBuffer(node)) continue
      if (seen.has(node)) continue
      seen.add(node)

      if (++nodes > 2500) return { crash: true, reason: 'struktur pesan terlalu kompleks' }

      if (Array.isArray(node)) {
        if (node.length > 250) return { crash: true, reason: 'array/mention berlebihan' }
        for (const item of node) {
          if (typeof item === 'string') {
            totalText += item.length
            if (totalText > 45000) return { crash: true, reason: 'ukuran teks berlebihan' }
            const bad = checkString(item)
            if (bad) return { crash: true, reason: bad }
          } else if (item && typeof item === 'object') {
            stack.push(item)
          }
        }
        continue
      }

      if (Array.isArray(node.mentionedJid)) {
        if (node.mentionedJid.length > 200) return { crash: true, reason: 'bom mention' }
        if (node.mentionedJid.some((j) => typeof j !== 'string' || j.length > 100)) {
          return { crash: true, reason: 'mention tidak valid' }
        }
      }

      for (const [k, v] of Object.entries(node)) {
        if (SKIP_KEYS.has(k) || v == null) continue
        if (typeof v === 'string') {
          totalText += v.length
          if (totalText > 45000) return { crash: true, reason: 'ukuran teks berlebihan' }
          const bad = checkString(v)
          if (bad) return { crash: true, reason: bad }
        } else if (typeof v === 'object') {
          stack.push(v)
        }
      }
    }

    return { crash: false }
  } catch {
    return { crash: false }
  }
}
