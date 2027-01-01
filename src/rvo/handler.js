import { downloadMediaBuffer, isViewOnce, mediaOf } from '../../lib/message.js'
import { downloadMediaMessage, jidNormalizedUser } from '../../lib/wa.js'
import { log, num } from '../../lib/utils.js'
import { resolveSender } from '../../lib/handler.js'
import { saveRvoMedia } from './storage.js'

const processedIds = new Set()

function buildSelfCaption(meta) {
  const lines = [`RVO tersimpan (${meta.type})`, `Pengirim: +${meta.sender}`, `File: ${meta.path}`]
  if (meta.caption) lines.push(`Caption: ${meta.caption}`)
  return lines.join('\n')
}

export async function handleRvo(msg, sock) {
  try {
    if (!msg?.message || !msg?.key) return { saved: false, reason: 'empty_message' }
    if (msg.key.fromMe) return { saved: false, reason: 'from_me' }

    const msgId = msg.key.id
    const bot = sock?.subbotNumber || ''
    const seenKey = `${bot}:${msgId}`
    if (msgId && processedIds.has(seenKey)) return { saved: false, reason: 'already_processed' }

    const mediaInfo = mediaOf(msg.message)
    const vo = !!(mediaInfo && (mediaInfo.viewOnce || isViewOnce(msg.message)))
    if (!vo) return { saved: false, reason: 'not_view_once' }

    if (mediaInfo.node?.mediaKey === undefined) {
      return { saved: false, reason: 'no_media_key' }
    }

    let extracted = null
    try {
      extracted = await downloadMediaBuffer(sock, msg)
    } catch {
      const buf = await downloadMediaMessage(msg, 'buffer', {}).catch(() => null)
      if (Buffer.isBuffer(buf) && buf.length) {
        extracted = { buffer: buf, ...mediaInfo }
      }
    }

    if (!extracted?.buffer?.length) {
      log(`rvo: media sekali lihat ${msgId} gagal diunduh`)
      return { saved: false, reason: 'download_failed' }
    }

    if (msgId) {
      processedIds.add(seenKey)
      if (processedIds.size > 500) processedIds.delete(processedIds.values().next().value)
    }

    // Utamakan nomor telepon asli; WhatsApp sering hanya memberi ID @lid
    const who = await resolveSender(sock, msg)
    const senderDigits = num(who.pn || who.id) || 'unknown'
    const isLid = !who.pn && String(who.id || '').endsWith('@lid')
    const senderJid = who.pn || who.id || ''
    const sender = isLid ? `${senderDigits} (LID)` : senderDigits
    const savedPath = await saveRvoMedia(extracted.buffer, {
      bot,
      id: msgId,
      chatJid: msg.key.remoteJid || '',
      sender: senderDigits,
      isLid,
      senderJid,
      type: extracted.type,
      mimetype: extracted.mime,
      ptt: extracted.ptt,
      seconds: extracted.seconds,
      gifPlayback: Boolean(extracted.node?.gifPlayback),
      caption: extracted.caption,
      timestamp: Date.now(),
    })

    log(`rvo${bot ? ` [${bot}]` : ''}: tersimpan ${extracted.type} dari ${sender}`)

    // Only notify self-chat when explicitly opted in; never send automatically to contacts.
    const notifySelf = process.env.RVO_SELF_NOTIFY === 'true'
    const selfJid = sock?.user?.id ? jidNormalizedUser(sock.user.id) : null
    if (notifySelf && selfJid && typeof sock?.sendMessage === 'function') {
      const caption = buildSelfCaption({
        type: extracted.type,
        sender,
        path: savedPath,
        caption: extracted.caption,
      })
      if (extracted.type === 'image') {
        await sock.sendMessage(selfJid, { image: extracted.buffer, mimetype: extracted.mime || 'image/jpeg', caption }).catch(() => {})
      } else if (extracted.type === 'video') {
        await sock.sendMessage(selfJid, { video: extracted.buffer, mimetype: extracted.mime || 'video/mp4', caption }).catch(() => {})
      } else if (extracted.type === 'audio') {
        await sock.sendMessage(selfJid, { text: caption }).catch(() => {})
        await sock.sendMessage(selfJid, { audio: extracted.buffer, mimetype: extracted.mime || 'audio/ogg; codecs=opus', ptt: !!extracted.ptt }).catch(() => {})
      } else {
        await sock.sendMessage(selfJid, { text: caption }).catch(() => {})
      }
    }

    return { saved: true, path: savedPath, type: extracted.type }
  } catch (err) {
    log('rvo: gagal menyimpan:', err?.message || err)
    return { saved: false, reason: err?.message || 'rvo_error' }
  }
}
