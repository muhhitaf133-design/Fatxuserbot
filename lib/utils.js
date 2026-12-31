import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import config from '../config.js'

const TMP = path.join(os.tmpdir(), 'fatx')
fs.mkdirSync(TMP, { recursive: true })

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
export const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min
export const num = (jid) => String(jid || '').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00ad]/g, '').trim().split('@')[0].split(':')[0]
export const findUrl = (s) => String(s || '').match(/https?:\/\/[^\s]+/i)?.[0]
export const log = (...a) => console.log(`[${new Date().toLocaleTimeString('id-ID', { timeZone: config.bot.timezone })}]`, ...a)

export const tmpFile = (ext = 'tmp') => path.join(TMP, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`)
export const rmFiles = (...files) =>
  files.flat().forEach((f) => {
    try {
      fs.rmSync(f, { force: true, recursive: true })
    } catch {}
  })

export function fmtBytes(n) {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`
}

export function fmtDur(sec) {
  sec = Math.round(sec || 0)
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(s).padStart(2, '0')}`
}

export function runtime(sec) {
  sec = Math.floor(sec)
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return [d && `${d}h`, h && `${h}j`, m && `${m}m`, `${s}d`].filter(Boolean).join(' ')
}

export function clock() {
  return new Date().toLocaleString('id-ID', { timeZone: config.bot.timezone, dateStyle: 'medium', timeStyle: 'short' })
}

export function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: config.bot.timezone }).format(new Date())) % 24
  if (h < 4) return 'Selamat dini hari'
  if (h < 11) return 'Selamat pagi'
  if (h < 15) return 'Selamat siang'
  if (h < 18) return 'Selamat sore'
  return 'Selamat malam'
}

export function parseOnOff(v) {
  v = String(v || '').toLowerCase()
  if (['on', '1', 'aktif', 'true', 'ya'].includes(v)) return true
  if (['off', '0', 'mati', 'false', 'tidak'].includes(v)) return false
  return undefined
}

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'

export async function getJson(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'user-agent': UA, ...opts.headers }, signal: AbortSignal.timeout(25000) })
  if (!r.ok) throw new Error(`Permintaan gagal (HTTP ${r.status})`)
  return r.json()
}

export async function getText(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'user-agent': UA, ...opts.headers }, signal: AbortSignal.timeout(25000) })
  if (!r.ok) throw new Error(`Permintaan gagal (HTTP ${r.status})`)
  return r.text()
}

export async function getBuffer(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'user-agent': UA, ...opts.headers }, signal: AbortSignal.timeout(40000) })
  if (!r.ok) throw new Error(`Permintaan gagal (HTTP ${r.status})`)
  return Buffer.from(await r.arrayBuffer())
}

const mapRanges = (text, upperStart, lowerStart, digitStart) =>
  String(text || '').replace(/[A-Za-z0-9]/g, (ch) => {
    const c = ch.charCodeAt(0)
    if (c >= 65 && c <= 90 && upperStart) return String.fromCodePoint(upperStart + c - 65)
    if (c >= 97 && c <= 122 && lowerStart) return String.fromCodePoint(lowerStart + c - 97)
    if (c >= 48 && c <= 57 && digitStart) return String.fromCodePoint(digitStart + c - 48)
    return ch
  })

/** Converts ASCII letters/digits to thick Mathematical Sans-Serif Bold. */
export const boldFont = (text) => mapRanges(text, 0x1d5d4, 0x1d5ee, 0x1d7ec)

/** Converts ASCII letters/digits to Mathematical Serif Bold. */
export const serifBold = (text) => mapRanges(text, 0x1d400, 0x1d41a, 0x1d7ce)

/** Converts ASCII letters/digits to Monospace. */
export const monoFont = (text) => mapRanges(text, 0x1d670, 0x1d68a, 0x1d7f6)

const SMALL_CAPS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ',
  k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 's', t: 'ᴛ',
  u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
}
export const smallCaps = (text) => String(text || '').replace(/[a-z]/gi, (c) => SMALL_CAPS[c.toLowerCase()] || c)

/** Translates text via Google Translate with automatic MyMemory fallback on rate limit. */
export async function translateText(text, targetLang = 'id') {
  try {
    const j = await getJson(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&dt=rm&q=${encodeURIComponent(text)}`,
    )
    const translated = (j[0] || []).map((x) => x[0]).filter(Boolean).join('')
    const romaji = (j[0] || []).map((x) => x[2]).filter(Boolean).join(' ')
    if (translated) return { text: translated, romaji, from: j[2] || 'auto' }
  } catch {}
  const src = targetLang === 'id' ? 'en' : 'id'
  const mm = await getJson(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 500))}&langpair=${encodeURIComponent(src)}|${encodeURIComponent(targetLang)}`,
  )
  const translated = mm?.responseData?.translatedText
  if (!translated) throw new Error('Layanan terjemahan sedang sibuk, coba lagi nanti.')
  return { text: translated, romaji: '', from: src }
}
