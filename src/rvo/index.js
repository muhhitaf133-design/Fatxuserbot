import { Browsers } from '../../lib/wa.js'
import { handleRvo } from './handler.js'

export { handleRvo } from './handler.js'
export { cleanupAllExpiredRvo, cleanupExpiredRvo, findRvoMedia, formatRvoList, listRvoMedia, RVO_RETENTION_MS, saveRvoMedia } from './storage.js'

export function getBrowserIdentity(registered) {
  if (!registered) return Browsers.macOS('Safari')
  return typeof Browsers.androidPhone === 'function'
    ? Browsers.androidPhone('Chrome')
    : Browsers.android('14')
}

export function registerRvo(sock) {
  if (!sock?.ev?.on) return
  sock.ev.on('messages.upsert', ({ messages }) => {
    for (const msg of messages || []) {
      handleRvo(msg, sock).catch(() => {})
    }
  })
  // Isi media kadang menyusul belakangan (kirim ulang dari WhatsApp)
  sock.ev.on('messages.update', (updates) => {
    for (const u of updates || []) {
      if (u?.update?.message) handleRvo({ key: u.key, message: u.update.message }, sock).catch(() => {})
    }
  })
}
