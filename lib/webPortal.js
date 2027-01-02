// Server HTTP ringan bawaan bot untuk menyajikan Web Portal (Dashboard + Games HTML5).
// Tidak butuh dependency tambahan; otomatis memakai SERVER_PORT / PORT / WEB_PORT bila tersedia.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import config from '../config.js'
import { BRAND } from './brand.js'
import * as sessions from './games/session.js'
import { allPlugins } from './loader.js'
import { settings } from './store.js'
import { fmtBytes, log, runtime } from './utils.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WEB_DIR = path.join(ROOT, 'web')
const GAMES_DIR = path.join(ROOT, 'games')
const ASSETS_DIR = path.resolve(ROOT, config.assetsDir || 'assets')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

let server = null
let boundPort = null
let connState = () => false

export function setPortalConnectionChecker(fn) {
  if (typeof fn === 'function') connState = fn
}

export function normalizeWebUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '')
  if (!s) return ''
  return /^https?:\/\//i.test(s) ? s : `http://${s}`
}

export function getPortalUrl(gameId = '', { tab = '' } = {}) {
  const envHost = process.env.SERVER_IP && process.env.SERVER_IP !== '0.0.0.0' ? process.env.SERVER_IP : ''
  const envPort = process.env.WEB_PORT || process.env.SERVER_PORT || process.env.PORT || boundPort
  const autoEnvUrl = envHost && envPort ? `http://${envHost}:${envPort}` : ''
  const base = normalizeWebUrl(
    settings.get('webUrl') || process.env.WEB_URL || process.env.APP_URL || process.env.PUBLIC_URL || autoEnvUrl || '',
  )
  if (!base) return ''
  const qs = new URLSearchParams()
  if (gameId) qs.set('game', gameId)
  if (tab) qs.set('tab', tab)
  const q = qs.toString()
  return q ? `${base}${base.includes('?') ? '&' : '?'}${q}` : base
}

export function setPortalUrl(raw) {
  const norm = normalizeWebUrl(raw)
  settings.set('webUrl', norm)
  return norm
}

export function getPortalInfo() {
  return {
    listening: Boolean(server && boundPort),
    port: boundPort,
    url: getPortalUrl(),
  }
}

function serveFile(res, baseDir, relPath) {
  const safe = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '')
  const target = path.resolve(baseDir, safe)
  if (!target.startsWith(baseDir) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Not Found')
    return
  }
  const ext = path.extname(target).toLowerCase()
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': 'no-cache',
  })
  fs.createReadStream(target).pipe(res)
}

function statusJson() {
  const mem = process.memoryUsage()
  const totalRam = os.totalmem()
  const usedRam = totalRam - os.freemem()
  return {
    ok: true,
    botName: `${BRAND.bot} BOT`,
    version: config.bot.version,
    connected: Boolean(connState()),
    mode: (settings.get('mode') ?? config.mode) === 'pribadi' ? 'Pribadi' : 'Global',
    totalPlugins: allPlugins().filter((p) => !p.hidden).length,
    uptime: runtime(process.uptime()),
    ramBot: fmtBytes(mem.rss),
    ramServer: `${fmtBytes(usedRam)} / ${fmtBytes(totalRam)}`,
    node: process.version,
    gameSessions: sessions.count(),
    footer: `${BRAND.bot} • ${BRAND.dev}`,
  }
}

export function startWebPortal() {
  if (server) return getPortalInfo()
  const rawPort = process.env.WEB_PORT || process.env.SERVER_PORT || process.env.PORT
  const port = Number(rawPort || 3000)
  if (!Number.isFinite(port) || port <= 0) return getPortalInfo()

  server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const pathname = decodeURIComponent(url.pathname)

      if (pathname === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end('{"ok":true}')
        return
      }
      if (pathname === '/api/status') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify(statusJson()))
        return
      }
      if (pathname === '/' || pathname === '/index.html' || pathname === '/web' || pathname === '/web/') {
        return serveFile(res, WEB_DIR, 'index.html')
      }
      if (pathname.startsWith('/games/')) {
        return serveFile(res, GAMES_DIR, pathname.slice('/games/'.length))
      }
      if (pathname.startsWith('/assets/')) {
        return serveFile(res, ASSETS_DIR, pathname.slice('/assets/'.length))
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Not Found')
    } catch {
      res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('Error')
    }
  })

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && !rawPort) {
      log('🌐 Web Portal: port 3000 terpakai, mencoba port acak...')
      server.listen(0, '0.0.0.0')
      return
    }
    log('🌐 Web Portal gagal dijalankan:', err.message)
  })

  server.on('listening', () => {
    const addr = server.address()
    boundPort = typeof addr === 'object' && addr ? addr.port : port
    log(`🌐 Web Portal (Dashboard & Games) aktif di port ${boundPort}`)
  })

  server.listen(port, '0.0.0.0')
  return getPortalInfo()
}
