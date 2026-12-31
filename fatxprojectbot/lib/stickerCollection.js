// Koleksi sticker permanen, terpisah per bot dan per pengguna.
// Metadata: data/reactsticker.json  •  File: data/reactsticker/<sha256>.webp
// Buffer disimpan apa adanya (tidak di-encode ulang), jadi animasi dan kualitas tetap.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { collection } from './db.js'

export const MAX_ITEMS = 100
export const MAX_BYTES = 2 * 1024 * 1024
const dir = path.join(config.dataDir, 'reactsticker')
const col = () => collection('reactsticker', {})
const NAME = /^[a-z0-9_-]{1,24}$/

export const cleanName = (s) => {
  const n = String(s || '').toLowerCase()
  return NAME.test(n) && n !== '__proto__' ? n : null
}
const shelf = (owner) => col().data[owner] || {}
export const list = (owner) => Object.entries(shelf(owner)).map(([name, m]) => ({ name, ...m }))
export const get = (owner, name) => (Object.hasOwn(shelf(owner), name) ? shelf(owner)[name] : null)

const inUse = (file) => Object.values(col().data).some((s) => Object.values(s).some((m) => m.file === file))
const dropFile = (file) => {
  if (!inUse(file)) fs.rmSync(path.join(dir, file), { force: true })
}

export function add(owner, name, buffer, meta = {}) {
  if (!buffer?.length || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') throw new Error('Media bukan sticker WebP yang didukung.')
  if (buffer.length > MAX_BYTES) throw new Error('Sticker terlalu besar (maks 2 MB).')
  if (get(owner, name)) throw new Error(`Nama "${name}" sudah dipakai.`)
  if (list(owner).length >= MAX_ITEMS) throw new Error(`Koleksi penuh (maks ${MAX_ITEMS}).`)
  const file = `${crypto.createHash('sha256').update(buffer).digest('hex')}.webp`
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, file), buffer)
  const c = col()
  c.data[owner] = { ...shelf(owner), [name]: { file, size: buffer.length, animated: !!meta.animated, at: Date.now() } }
  c.save()
  return c.data[owner][name]
}

export function read(owner, name) {
  const m = get(owner, name)
  if (!m) return null
  const p = path.join(dir, path.basename(m.file))
  return fs.existsSync(p) ? fs.readFileSync(p) : null
}

export function rename(owner, from, to) {
  if (!get(owner, from) || get(owner, to)) return false
  const s = shelf(owner)
  s[to] = s[from]
  delete s[from]
  col().save()
  return true
}

export function remove(owner, name) {
  const m = get(owner, name)
  if (!m) return false
  delete shelf(owner)[name]
  dropFile(m.file)
  col().save()
  return true
}
