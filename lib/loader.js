import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins')
const commands = new Map()
let list = []

// Setiap file di folder plugins/ mengekspor satu objek atau array objek:
// { cmd: ['nama', 'alias'], category, desc, usage, owner, group, private, admin, botAdmin, meta, run(ctx) }
export async function loadPlugins() {
  commands.clear()
  list = []
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
    try {
      const mod = await import(pathToFileURL(path.join(dir, f)).href + `?v=${Date.now()}`)
      for (const p of [].concat(mod.default)) {
        if (!p?.cmd || typeof p.run !== 'function') continue
        p.cmd = [].concat(p.cmd).map((c) => c.toLowerCase())
        p.file = f
        list.push(p)
        for (const c of p.cmd) commands.set(c, p)
      }
    } catch (e) {
      console.error(`Gagal memuat plugin ${f}:`, e.message)
    }
  }
  return list.length
}

export const getCommand = (name) => commands.get(name)
export const allPlugins = () => list
