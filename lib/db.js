// Koleksi JSON kecil untuk data toko (produk, pesanan, testimoni).
import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { atomicWriteJson, readJsonSafe } from './healing.js'

fs.mkdirSync(config.dataDir, { recursive: true })
const cache = new Map()
const fallbacks = new Map()

function applyReload(col, fresh) {
  if (Array.isArray(col.data) && Array.isArray(fresh)) {
    col.data.splice(0, col.data.length, ...fresh)
    return
  }
  if (col.data && typeof col.data === 'object' && fresh && typeof fresh === 'object') {
    for (const k of Object.keys(col.data)) {
      if (!(k in fresh)) delete col.data[k]
    }
    Object.assign(col.data, fresh)
  }
}

export function collection(name, fallback = []) {
  if (cache.has(name)) return cache.get(name)
  fallbacks.set(name, fallback)
  const file = path.join(config.dataDir, `${name}.json`)
  const data = readJsonSafe(file, fallback)
  let timer
  const flush = () => {
    try {
      atomicWriteJson(file, col.data)
    } catch {}
  }
  const col = {
    data,
    save() {
      clearTimeout(timer)
      timer = setTimeout(flush, 300)
    },
    flush,
    reload() {
      applyReload(col, readJsonSafe(file, fallbacks.get(name)))
      return col.data
    },
  }
  cache.set(name, col)
  return col
}

export function flushAllCollections() {
  for (const col of cache.values()) col.flush()
}
process.on('exit', flushAllCollections)

export function reloadAllCollections() {
  for (const col of cache.values()) col.reload()
}

export const productDir = path.join(config.dataDir, 'products')
fs.mkdirSync(productDir, { recursive: true })
