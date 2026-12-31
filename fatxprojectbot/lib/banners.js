import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'

const cache = new Map()

/** Loads and caches a feature banner JPEG buffer from assets/banners/<key>.jpg. */
export function getBanner(key) {
  if (!key) return null
  if (cache.has(key)) return cache.get(key)
  const file = path.join(config.assetsDir || 'assets', 'banners', `${key}.jpg`)
  try {
    if (fs.existsSync(file)) {
      const buf = fs.readFileSync(file)
      cache.set(key, buf)
      return buf
    }
  } catch {}
  cache.set(key, null)
  return null
}

/** Builds a WhatsApp message payload with the feature banner image when available. */
const MAX_BANNER_CAPTION = 900

export function withBannerPayload(key, text, mentions) {
  const image = getBanner(key)
  if (!image || String(text || '').length > MAX_BANNER_CAPTION) return mentions ? { text, mentions } : { text }
  return mentions ? { image, caption: text, mentions } : { image, caption: text }
}

/** Replies in command context using the feature banner image when available. */
export function replyBanner(c, key, text, mentions) {
  const image = getBanner(key)
  if (!image || String(text || '').length > MAX_BANNER_CAPTION) return c.reply(text, mentions)
  return c.send(mentions ? { image, caption: text, mentions } : { image, caption: text })
}
