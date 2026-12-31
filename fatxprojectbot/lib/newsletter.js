const NEWSLETTER_SUFFIX = '@newsletter'

export function isNewsletterJid(jid) {
  return typeof jid === 'string' && jid.toLowerCase().endsWith(NEWSLETTER_SUFFIX)
}

export function isNewsletterMessage(msg) {
  const jid = msg?.key?.remoteJid
  const participant = msg?.key?.participant
  const ctx = msg?.message?.extendedTextMessage?.contextInfo
  return (
    isNewsletterJid(jid) ||
    isNewsletterJid(participant) ||
    isNewsletterJid(ctx?.forwardedNewsletterMessageInfo?.newsletterJid) ||
    Boolean(msg?.message?.newsletterAdminInviteMessage) ||
    Boolean(msg?.message?.newsletterReactionMessage)
  )
}

export function disableNewsletter(sock) {
  if (!sock) return sock

  const blockedMethods = [
    'newsletterCreate',
    'newsletterUpdateName',
    'newsletterUpdateDescription',
    'newsletterUpdatePicture',
    'newsletterRemovePicture',
    'newsletterFollow',
    'newsletterUnfollow',
    'newsletterMute',
    'newsletterUnmute',
    'newsletterReactionMessage',
    'newsletterMetadata',
    'newsletterFetchAllSubscribe',
    'newsletterSubscribers',
    'newsletterChangeOwner',
    'newsletterDemote',
    'newsletterDelete',
    'subscribeNewsletter',
    'newsletterSubscribe',
    'newsletterFetchMessages',
    'newsletterFetchAll',
  ]

  // Simpan method asli khusus fitur Channel owner (React CH & kirim testimoni CH) sebelum diblokir.
  const originalSend = typeof sock.sendMessage === 'function' ? sock.sendMessage.bind(sock) : null
  sock.channelApi = {
    metadata: sock.newsletterMetadata?.bind(sock),
    react: sock.newsletterReactMessage?.bind(sock),
    send: originalSend,
  }

  for (const method of blockedMethods) {
    if (typeof sock[method] === 'function') {
      sock[method] = async () => null
    }
  }

  if (originalSend) {
    sock.sendMessage = async (jid, content, options) => {
      if (isNewsletterJid(jid)) return null
      return originalSend(jid, content, options)
    }
  }

  if (sock.ev?.on) {
    const originalOn = sock.ev.on.bind(sock.ev)
    sock.ev.on = (event, listener) => {
      if (event === 'messages.upsert') {
        return originalOn(event, (payload) => {
          const filtered = (payload?.messages || []).filter((m) => !isNewsletterJid(m?.key?.remoteJid))
          if (!filtered.length) return
          listener({ ...payload, messages: filtered })
        })
      }
      if (event === 'chats.upsert' || event === 'chats.update') {
        return originalOn(event, (chats) => {
          const filtered = (Array.isArray(chats) ? chats : []).filter((c) => !isNewsletterJid(c?.id))
          if (filtered.length) listener(filtered)
        })
      }
      if (event === 'newsletter') return () => {}
      return originalOn(event, listener)
    }
  }

  return sock
}
