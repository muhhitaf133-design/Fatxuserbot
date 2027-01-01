import {
  areJidsSameUser,
  downloadContentFromMessage,
  downloadMediaMessage,
  getContentType,
  normalizeMessageContent,
} from './wa.js'

const MEDIA = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage', 'ptvMessage']

const VIEW_ONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension']

const MESSAGE_WRAPPERS = [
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
  'audioStickerMessage',
  'pollCreationOptionImageMessage',
]

/** Unwraps nested WhatsApp container messages and detects view-once wrappers. */
export function unwrapMessage(message, maxDepth = 8) {
  let cur = message
  let wrappedViewOnce = false
  for (let i = 0; i < maxDepth && cur && typeof cur === 'object'; i++) {
    let next = null
    for (const key of MESSAGE_WRAPPERS) {
      if (cur[key]?.message) {
        if (VIEW_ONCE_WRAPPERS.includes(key)) wrappedViewOnce = true
        next = cur[key].message
        break
      }
    }
    if (!next) break
    cur = next
  }
  return { content: cur, wrappedViewOnce }
}

export function flowResponseId(c) {
  const raw = c?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson
  if (!raw) return ''
  try {
    const parsed = JSON.parse(raw)
    return String(parsed?.id || parsed?.selectedRowId || '')
  } catch {
    return ''
  }
}

export function bodyOf(c) {
  if (!c) return ''
  return (
    c.conversation ||
    c.extendedTextMessage?.text ||
    c.imageMessage?.caption ||
    c.videoMessage?.caption ||
    c.documentMessage?.caption ||
    c.buttonsMessage?.contentText ||
    c.templateMessage?.hydratedTemplate?.hydratedContentText ||
    c.buttonsResponseMessage?.selectedButtonId ||
    c.listResponseMessage?.singleSelectReply?.selectedRowId ||
    c.templateButtonReplyMessage?.selectedId ||
    flowResponseId(c) ||
    ''
  )
}

export function ctxInfo(c) {
  const t = c && getContentType(c)
  return (t ? c[t]?.contextInfo : undefined) || c?.contextInfo
}

export function mediaOf(c) {
  if (!c) return null
  const { content: unwrapped } = unwrapMessage(c)
  const nc = normalizeMessageContent(unwrapped) || unwrapped
  const t = nc && getContentType(nc)
  if (!t || !MEDIA.includes(t)) return null
  const node = nc[t]
  if (!node || typeof node !== 'object') return null
  const base = t === 'ptvMessage' ? 'video' : t.replace('Message', '')
  const dlType = t === 'ptvMessage' ? 'ptv' : base
  return {
    rawType: t,
    type: base,
    dlType,
    isPtv: t === 'ptvMessage',
    mime: node.mimetype,
    viewOnce: !!node.viewOnce,
    seconds: node.seconds,
    animated: !!node.isAnimated,
    ptt: !!node.ptt,
    fileName: node.fileName,
    caption: node.caption || '',
    hasMediaData: Boolean(node.mediaKey && (node.url || node.directPath)),
    node,
  }
}

// Apakah pesan mentah dibungkus atau ditandai sebagai "sekali lihat"
export function isViewOnce(message) {
  if (!message || typeof message !== 'object') return false
  const { content, wrappedViewOnce } = unwrapMessage(message)
  if (wrappedViewOnce) return true
  const info = mediaOf(content)
  return !!info?.viewOnce
}

export function getQuoted(m, content, botIds = []) {
  const ci = ctxInfo(content)
  if (!ci?.quotedMessage) return null
  const { content: unwrapped } = unwrapMessage(ci.quotedMessage)
  const qc = normalizeMessageContent(unwrapped) || unwrapped
  const participant = ci.participant
  const fromMe =
    !!participant &&
    botIds.some(
      (b) =>
        b &&
        (areJidsSameUser(participant, b) ||
          participant.split(':')[0].split('@')[0] === b.split(':')[0].split('@')[0]),
    )
  return {
    key: { remoteJid: m.key.remoteJid, id: ci.stanzaId, participant, fromMe },
    message: ci.quotedMessage,
    content: qc,
    type: getContentType(qc),
    text: bodyOf(qc),
    sender: participant,
    fromMe,
    isViewOnce: isViewOnce(ci.quotedMessage),
    media: mediaOf(qc),
  }
}

function normalizeMediaKey(mediaKey) {
  if (!mediaKey) return mediaKey
  if (Buffer.isBuffer(mediaKey) || mediaKey instanceof Uint8Array) return mediaKey
  if (typeof mediaKey === 'string') return Buffer.from(mediaKey, 'base64')
  if (Array.isArray(mediaKey)) return Buffer.from(mediaKey)
  if (typeof mediaKey === 'object') return Buffer.from(Object.values(mediaKey))
  return mediaKey
}

/** Downloads media buffer reliably across wrapped view-once, PTV, and directPath-only payloads. */
export async function downloadMediaBuffer(sock, msg, { logger, maxBytes } = {}) {
  if (!msg?.message) return null
  const info = mediaOf(msg.message)
  if (!info) return null
  const node = info.node
  if (!node.mediaKey || (!node.url && !node.directPath)) {
    const err = new Error('Kunci atau tautan media tidak tersedia di pesan ini (stub / sudah kedaluwarsa).')
    err.code = 'NO_MEDIA_KEYS'
    throw err
  }

  const nodeCopy = { ...node, mediaKey: normalizeMediaKey(node.mediaKey) }
  if (nodeCopy.directPath && !nodeCopy.url) {
    const dp = nodeCopy.directPath.startsWith('/') ? nodeCopy.directPath : `/${nodeCopy.directPath}`
    nodeCopy.url = `https://mmg.whatsapp.net${dp}`
  }

  const normalizedMsg = {
    key: msg.key,
    message: { [info.rawType]: nodeCopy },
  }

  try {
    const dl = sock?.downloadContentFromMessage || downloadContentFromMessage
    const stream = await dl(nodeCopy, info.dlType)
    const chunks = []
    let total = 0
    for await (const chunk of stream) {
      total += chunk.length
      if (Number.isFinite(maxBytes) && total > maxBytes) {
        const err = new Error(`Ukuran file melewati batas ${Math.round(maxBytes / 1024 / 1024)} MB.`)
        err.code = 'MEDIA_TOO_LARGE'
        throw err
      }
      chunks.push(chunk)
    }
    const buffer = Buffer.concat(chunks, total)
    if (buffer.length) return { buffer, ...info }
  } catch (error) {
    if (error?.code === 'MEDIA_TOO_LARGE') throw error
    if (Number.isFinite(maxBytes)) throw new Error('Unduhan media gagal atau tidak dapat dibatasi dengan aman. Coba kirim ulang file.')
  }

  const rawReupload = !info.isPtv && msg.key?.id && sock?.updateMediaMessage ? sock.updateMediaMessage : undefined
  const reupload = rawReupload
    ? (m) =>
        Promise.race([
          rawReupload(m),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Media reupload timeout')), 10000)),
        ])
    : undefined
  if (Number.isFinite(maxBytes)) {
    const err = new Error('Metode unduhan cadangan tidak mendukung pembatasan ukuran yang aman.')
    err.code = 'SAFE_DOWNLOAD_UNAVAILABLE'
    throw err
  }
  const buffer = await downloadMediaMessage(normalizedMsg, 'buffer', {}, { logger, reuploadRequest: reupload })
  return { buffer, ...info }
}
