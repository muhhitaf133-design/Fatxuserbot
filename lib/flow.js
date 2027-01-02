// Pembantu pengiriman pesan interaktif WhatsApp (nativeFlowMessage) dengan fallback aman.
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from './wa.js'

export const quickReply = (display_text, id) => ({
  name: 'quick_reply',
  buttonParamsJson: JSON.stringify({ display_text, id }),
})

export const singleSelect = (title, sections) => ({
  name: 'single_select',
  buttonParamsJson: JSON.stringify({ title, sections }),
})

export const ctaUrl = (display_text, url) => ({
  name: 'cta_url',
  buttonParamsJson: JSON.stringify({ display_text, url, merchant_url: url }),
})

export const ctaCopy = (display_text, copy_code) => ({
  name: 'cta_copy',
  buttonParamsJson: JSON.stringify({ display_text, copy_code }),
})

export async function sendFlow(
  c,
  {
    image,
    document,
    mimetype,
    fileName,
    fileLength,
    pageCount,
    jpegThumbnail,
    title,
    subtitle,
    text = '',
    footer = '',
    buttons = [],
    mentions = [],
  },
) {
  const sock = c.sock
  if (!sock?.relayMessage || !generateWAMessageFromContent || !proto?.Message?.InteractiveMessage) return false
  try {
    let header = {
      hasMediaAttachment: false,
      ...(title ? { title } : {}),
      ...(subtitle ? { subtitle } : {}),
    }

    if (image) {
      if (!prepareWAMessageMedia) return false
      const media = await prepareWAMessageMedia({ image }, { upload: sock.waUploadToServer })
      if (media?.imageMessage) {
        header = { ...header, hasMediaAttachment: true, imageMessage: media.imageMessage }
      }
    } else if (document) {
      if (!prepareWAMessageMedia) return false
      const media = await prepareWAMessageMedia(
        {
          document,
          mimetype: mimetype || 'application/pdf',
          fileName: fileName || 'document.pdf',
          ...(jpegThumbnail ? { jpegThumbnail } : {}),
        },
        { upload: sock.waUploadToServer },
      )
      if (media?.documentMessage) {
        if (fileLength) media.documentMessage.fileLength = fileLength
        if (pageCount) media.documentMessage.pageCount = pageCount
        if (jpegThumbnail) media.documentMessage.jpegThumbnail = jpegThumbnail
        header = { ...header, hasMediaAttachment: true, documentMessage: media.documentMessage }
      }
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
                ...(c.m
                  ? {
                      stanzaId: c.m.key.id,
                      participant: c.m.key.participant || c.m.key.remoteJid,
                      quotedMessage: c.m.message,
                    }
                  : {}),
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
