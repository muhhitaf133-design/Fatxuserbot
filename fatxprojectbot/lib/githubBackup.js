import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { flushAllCollections, reloadAllCollections } from './db.js'
import { atomicWriteJson, readJsonSafe, recordHeal } from './healing.js'
import { settings } from './store.js'
import { flushHistory, reloadHistory } from './history.js'
import { flushLidMap, reloadLidMap } from './phone.js'
import { flushStreaks, reloadStreaks } from './streak.js'
import { log } from './utils.js'

const SECRET_FILE = path.join(config.dataDir, '.github-secret.json')
const EXCLUDED_FILES = new Set(['healing.json', 'vo-cache.json', '_manifest.json', '.github-secret.json'])
const HOUR_MS = 60 * 60 * 1000

const state = {
  inFlight: false,
  lastRunAt: null,
  lastSuccessAt: null,
  lastStatus: 'idle',
  lastError: '',
  uploadedCount: 0,
  unchangedCount: 0,
  restoredCount: 0,
  nextRunAt: null,
}

let intervalTimer = null
let startupTimer = null

export function gitBlobSha(buffer) {
  return crypto
    .createHash('sha1')
    .update(`blob ${buffer.length}\0`)
    .update(buffer)
    .digest('hex')
}

export function normalizeRepoSlug(input) {
  const cleaned = String(input || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleaned) ? cleaned : ''
}

export function maskToken(token) {
  const s = String(token || '').trim()
  if (!s) return '(kosong)'
  if (s.length <= 10) return `${s.slice(0, 2)}***`
  return `${s.slice(0, 4)}***${s.slice(-4)}`
}

export function resolveGithubConfig() {
  const local = readJsonSafe(SECRET_FILE, {})
  const repo = normalizeRepoSlug(local.repo || process.env.GITHUB_REPO || config.github?.repo || '')
  const token = String(local.token || process.env.GITHUB_TOKEN || config.github?.token || '').trim()
  const branch = String(local.branch || process.env.GITHUB_BRANCH || config.github?.branch || 'main').trim() || 'main'
  const basePath = String(local.basePath || config.github?.basePath || 'database')
    .trim()
    .replace(/^\/+|\/+$/g, '') || 'database'
  const enabled = local.enabled ?? config.github?.enabled ?? true
  const intervalMs = Math.max(60_000, Number(config.github?.intervalMs || HOUR_MS))
  const autoRestoreOnBoot = config.github?.autoRestoreOnBoot !== false
  return {
    enabled: Boolean(enabled),
    configured: Boolean(repo && token),
    repo,
    token,
    maskedToken: maskToken(token),
    branch,
    basePath,
    intervalMs,
    autoRestoreOnBoot,
  }
}

export function setGithubConfig({ repo, token, branch = 'main', basePath = 'database', enabled = true } = {}) {
  const cur = readJsonSafe(SECRET_FILE, {})
  const slug = repo !== undefined ? normalizeRepoSlug(repo) : normalizeRepoSlug(cur.repo || config.github?.repo || '')
  if (!slug) {
    return { ok: false, reason: 'Format repo harus owner/nama_repo (contoh: muhhitaf/fatx-db).' }
  }
  const cleanToken = token !== undefined ? String(token || '').trim() : String(cur.token || config.github?.token || '').trim()
  if (!cleanToken) {
    return { ok: false, reason: 'Token GitHub (Personal Access Token) wajib diisi.' }
  }
  const next = {
    repo: slug,
    token: cleanToken,
    branch: String(branch || cur.branch || 'main').trim() || 'main',
    basePath: String(basePath || cur.basePath || 'database').trim().replace(/^\/+|\/+$/g, '') || 'database',
    enabled: Boolean(enabled),
    updatedAt: new Date().toISOString(),
  }
  atomicWriteJson(SECRET_FILE, next)
  try {
    fs.chmodSync(SECRET_FILE, 0o600)
  } catch {}
  return { ok: true, config: resolveGithubConfig() }
}

const isAllowedHistoryFile = (rel) => /^history\/(?:main|jadibot\/\d+)\/(?:chats\.json|\d{4}-\d{2}-\d{2}\.ndjson)$/.test(rel)
const isAllowedDbRelPath = (rel) => {
  if (!rel || rel.includes('..') || rel.startsWith('/')) return false
  if (!rel.includes('/')) return !rel.startsWith('.') && rel.endsWith('.json') && !EXCLUDED_FILES.has(rel)
  return isAllowedHistoryFile(rel)
}

function walkHistoryDir(dir, relPrefix, out) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    const rel = `${relPrefix}/${entry.name}`
    if (entry.isDirectory()) { walkHistoryDir(full, rel, out); continue }
    if (!entry.isFile() || !isAllowedHistoryFile(rel)) continue
    try {
      const st = fs.statSync(full)
      if (!st.size || st.size > 45 * 1024 * 1024) continue
      const raw = fs.readFileSync(full, 'utf8')
      if (!raw.trim()) continue
      if (rel.endsWith('.json')) JSON.parse(raw)
      const buffer = Buffer.from(raw, 'utf8')
      out.push({ name: rel, full, buffer, sha1: gitBlobSha(buffer) })
    } catch {}
  }
}

export function collectDatabaseFiles() {
  try { settings.flush() } catch {}
  try { flushAllCollections() } catch {}
  try { flushStreaks() } catch {}
  try { flushLidMap() } catch {}
  try { flushHistory() } catch {}

  if (!fs.existsSync(config.dataDir)) return []
  const files = []
  for (const name of fs.readdirSync(config.dataDir).sort()) {
    if (name.startsWith('.') || !name.endsWith('.json') || EXCLUDED_FILES.has(name)) continue
    const full = path.join(config.dataDir, name)
    try {
      const st = fs.statSync(full)
      if (!st.isFile() || st.size > 45 * 1024 * 1024) continue
      const raw = fs.readFileSync(full, 'utf8')
      if (!raw.trim()) continue
      JSON.parse(raw)
      const buffer = Buffer.from(raw, 'utf8')
      files.push({ name, full, buffer, sha1: gitBlobSha(buffer) })
    } catch {}
  }
  walkHistoryDir(path.join(config.dataDir, 'history'), 'history', files)
  return files
}

async function ghApi(fetchImpl, token, apiPath, options = {}) {
  const url = `https://api.github.com${apiPath}`
  const res = await fetchImpl(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'FATX-Userbot-DBSync',
      ...(options.headers || {}),
    },
    signal: options.signal || AbortSignal.timeout(30_000),
  })
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}
  return { status: res.status, ok: res.ok, json, text }
}

async function listRemoteDir(fetchImpl, cfg, subPath = '') {
  const fullPath = subPath ? `${cfg.basePath}/${subPath}` : cfg.basePath
  const dirPath = fullPath.split('/').map(encodeURIComponent).join('/')
  const res = await ghApi(fetchImpl, cfg.token, `/repos/${cfg.repo}/contents/${dirPath}?ref=${encodeURIComponent(cfg.branch)}`)
  if (res.status === 404) return { ok: true, items: [] }
  if (!res.ok) {
    const msg = res.json?.message || `HTTP ${res.status}`
    if (res.status === 401 || res.status === 403) {
      return { ok: false, reason: `Akses GitHub ditolak (${msg}). Pastikan token punya izin Contents: Read & Write.` }
    }
    return { ok: false, reason: `Gagal membaca repo GitHub (${msg}).` }
  }
  const rawItems = Array.isArray(res.json) ? res.json : []
  const items = []
  for (const item of rawItems) {
    if (!item?.name) continue
    const relPath = subPath ? `${subPath}/${item.name}` : item.name
    if (item.type === 'file') items.push({ ...item, name: relPath })
    else if (item.type === 'dir' && (relPath === 'history' || relPath.startsWith('history/'))) {
      const nested = await listRemoteDir(fetchImpl, cfg, relPath)
      if (!nested.ok) return nested
      items.push(...nested.items)
    }
  }
  return { ok: true, items }
}

async function putRemoteFile(fetchImpl, cfg, fileName, buffer, existingSha, message) {
  const relPath = `${cfg.basePath}/${fileName}`
  const encodedPath = relPath.split('/').map(encodeURIComponent).join('/')
  const buildBody = (sha) =>
    JSON.stringify({
      message,
      content: buffer.toString('base64'),
      branch: cfg.branch,
      ...(sha ? { sha } : {}),
    })

  let res = await ghApi(fetchImpl, cfg.token, `/repos/${cfg.repo}/contents/${encodedPath}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: buildBody(existingSha),
  })

  if (res.status === 409) {
    const head = await ghApi(fetchImpl, cfg.token, `/repos/${cfg.repo}/contents/${encodedPath}?ref=${encodeURIComponent(cfg.branch)}`)
    const freshSha = head.ok ? head.json?.sha : undefined
    res = await ghApi(fetchImpl, cfg.token, `/repos/${cfg.repo}/contents/${encodedPath}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: buildBody(freshSha),
    })
  }

  if (!res.ok) {
    throw new Error(res.json?.message || `HTTP ${res.status} saat unggah ${fileName}`)
  }
  return res.json
}

export async function backupDatabaseToGitHub({ force = false, fetchImpl = globalThis.fetch } = {}) {
  const cfg = resolveGithubConfig()
  if (!cfg.enabled || !cfg.configured) {
    return { ok: false, skipped: true, reason: 'not_configured' }
  }
  if (state.inFlight) {
    return { ok: false, skipped: true, reason: 'in_flight' }
  }

  state.inFlight = true
  state.lastRunAt = Date.now()
  try {
    const files = collectDatabaseFiles()
    if (!files.length) {
      state.lastStatus = 'empty'
      state.lastError = ''
      return { ok: true, uploaded: [], unchanged: 0, total: 0 }
    }

    const remote = await listRemoteDir(fetchImpl, cfg)
    if (!remote.ok) {
      state.lastStatus = 'error'
      state.lastError = remote.reason
      return { ok: false, reason: remote.reason }
    }

    const remoteShaMap = new Map(remote.items.map((item) => [item.name, item.sha]))
    const uploaded = []
    let unchanged = 0
    const stamp = new Date().toISOString()

    for (const f of files) {
      const remoteSha = remoteShaMap.get(f.name)
      if (!force && remoteSha && remoteSha === f.sha1) {
        unchanged++
        continue
      }
      await putRemoteFile(fetchImpl, cfg, f.name, f.buffer, remoteSha, `chore(db): backup ${f.name} (${stamp})`)
      uploaded.push(f.name)
    }

    if (uploaded.length > 0 || force) {
      const manifestBuf = Buffer.from(
        JSON.stringify(
          {
            updatedAt: stamp,
            bot: config.bot?.name || 'FATX',
            version: config.bot?.version || '1.00',
            repo: cfg.repo,
            branch: cfg.branch,
            files: files.map((f) => ({ name: f.name, bytes: f.buffer.length, sha1: f.sha1 })),
          },
          null,
          2,
        ),
        'utf8',
      )
      await putRemoteFile(fetchImpl, cfg, '_manifest.json', manifestBuf, remoteShaMap.get('_manifest.json'), `chore(db): update manifest (${stamp})`)
    }

    state.lastSuccessAt = Date.now()
    state.lastStatus = uploaded.length ? 'uploaded' : 'unchanged'
    state.lastError = ''
    state.uploadedCount = uploaded.length
    state.unchangedCount = unchanged

    if (uploaded.length > 0) {
      recordHeal('github-backup', `Cadangkan ${uploaded.length} file database ke ${cfg.repo}:${cfg.branch}/${cfg.basePath}`)
    }
    return {
      ok: true,
      repo: cfg.repo,
      branch: cfg.branch,
      basePath: cfg.basePath,
      uploaded,
      unchanged,
      total: files.length,
    }
  } catch (err) {
    state.lastStatus = 'error'
    state.lastError = err?.message || String(err)
    log('⚠️ GitHub DB backup gagal:', state.lastError)
    return { ok: false, reason: state.lastError }
  } finally {
    state.inFlight = false
  }
}

export async function restoreDatabaseFromGitHub({ onlyMissing = false, fetchImpl = globalThis.fetch } = {}) {
  const cfg = resolveGithubConfig()
  if (!cfg.configured) {
    return { ok: false, skipped: true, reason: 'not_configured', restored: [], skippedFiles: [] }
  }

  const remote = await listRemoteDir(fetchImpl, cfg)
  if (!remote.ok) {
    return { ok: false, reason: remote.reason, restored: [], skippedFiles: [] }
  }

  const dbItems = remote.items.filter((item) => item?.type === 'file' && isAllowedDbRelPath(item.name))
  if (!dbItems.length) {
    return { ok: true, restored: [], skippedFiles: [], empty: true }
  }

  const dataRoot = path.resolve(config.dataDir)
  fs.mkdirSync(dataRoot, { recursive: true })
  const restored = []
  const skippedFiles = []
  let restoredHistory = false

  for (const item of dbItems) {
    const localPath = path.resolve(dataRoot, ...item.name.split('/'))
    if (!localPath.startsWith(dataRoot + path.sep)) continue
    if (onlyMissing && fs.existsSync(localPath)) {
      try {
        const raw = fs.readFileSync(localPath, 'utf8')
        if (raw.trim()) {
          if (item.name.endsWith('.json')) JSON.parse(raw)
          skippedFiles.push(item.name)
          continue
        }
      } catch {}
    }

    const encodedPath = `${cfg.basePath}/${item.name}`.split('/').map(encodeURIComponent).join('/')
    const res = await ghApi(fetchImpl, cfg.token, `/repos/${cfg.repo}/contents/${encodedPath}?ref=${encodeURIComponent(cfg.branch)}`)
    let rawText = ''
    if (res.ok && typeof res.json?.content === 'string' && res.json.content.trim()) {
      rawText = Buffer.from(res.json.content.replace(/\n/g, ''), 'base64').toString('utf8')
    } else if (item.sha) {
      const blob = await ghApi(fetchImpl, cfg.token, `/repos/${cfg.repo}/git/blobs/${encodeURIComponent(item.sha)}`)
      if (blob.ok && typeof blob.json?.content === 'string' && blob.json.content.trim()) {
        rawText = Buffer.from(blob.json.content.replace(/\n/g, ''), 'base64').toString('utf8')
      }
    } else if (res.ok && res.text && !res.json) {
      rawText = res.text
    }
    if (!rawText.trim()) continue

    if (item.name.endsWith('.json')) {
      let parsed
      try { parsed = JSON.parse(rawText) } catch { continue }
      atomicWriteJson(localPath, parsed)
    } else {
      fs.mkdirSync(path.dirname(localPath), { recursive: true })
      const tmp = `${localPath}.tmp`
      fs.writeFileSync(tmp, rawText, 'utf8')
      fs.renameSync(tmp, localPath)
    }
    restored.push(item.name)
    if (item.name.startsWith('history/')) restoredHistory = true
  }

  if (restored.length > 0) {
    try { settings.reload() } catch {}
    try { reloadAllCollections() } catch {}
    try { reloadStreaks() } catch {}
    try { reloadLidMap() } catch {}
    if (restoredHistory) { try { reloadHistory() } catch {} }
    state.restoredCount += restored.length
    recordHeal('github-restore', `Pulihkan ${restored.length} file database dari GitHub (${cfg.repo})`)
  }

  return { ok: true, repo: cfg.repo, branch: cfg.branch, restored, skippedFiles }
}

export async function autoRestoreMissingFromGitHub({ fetchImpl = globalThis.fetch } = {}) {
  const cfg = resolveGithubConfig()
  if (!cfg.configured || !cfg.autoRestoreOnBoot) return { ok: false, skipped: true }
  try {
    const res = await restoreDatabaseFromGitHub({ onlyMissing: true, fetchImpl })
    if (res.ok && res.restored?.length) {
      log(`☁️ Auto-restore GitHub DB: memulihkan ${res.restored.length} file (${res.restored.join(', ')})`)
    }
    return res
  } catch (err) {
    log('⚠️ Auto-restore GitHub DB gagal:', err?.message || err)
    return { ok: false, reason: err?.message || String(err) }
  }
}

export function startGithubBackupScheduler({ intervalMs, initialDelayMs = 60_000, fetchImpl = globalThis.fetch } = {}) {
  stopGithubBackupScheduler()
  const cfg = resolveGithubConfig()
  const period = Math.max(60_000, Number(intervalMs || cfg.intervalMs || HOUR_MS))
  state.nextRunAt = Date.now() + period

  const runTick = async () => {
    state.nextRunAt = Date.now() + period
    const res = await backupDatabaseToGitHub({ fetchImpl })
    if (res.ok && res.uploaded?.length) {
      log(`☁️ Backup DB GitHub selesai (${res.uploaded.length} diubah, ${res.unchanged} tetap) -> ${res.repo}`)
    }
  }

  if (initialDelayMs > 0) {
    startupTimer = setTimeout(() => {
      startupTimer = null
      backupDatabaseToGitHub({ fetchImpl }).then((res) => {
        if (res.ok && res.uploaded?.length) {
          log(`☁️ Backup awal DB GitHub selesai (${res.uploaded.length} file) -> ${res.repo}`)
        }
      }).catch(() => {})
    }, initialDelayMs)
    startupTimer.unref?.()
  }

  intervalTimer = setInterval(runTick, period)
  intervalTimer.unref?.()
  if (cfg.configured) {
    log(`☁️ Jadwal backup database GitHub aktif (setiap ${Math.round(period / 60_000)} menit -> ${cfg.repo})`)
  }
  return stopGithubBackupScheduler
}

export function stopGithubBackupScheduler() {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (intervalTimer) {
    clearInterval(intervalTimer)
    intervalTimer = null
  }
  state.nextRunAt = null
}

export function getGithubBackupStatus() {
  const cfg = resolveGithubConfig()
  return {
    ...cfg,
    token: undefined,
    inFlight: state.inFlight,
    lastRunAt: state.lastRunAt,
    lastSuccessAt: state.lastSuccessAt,
    lastStatus: state.lastStatus,
    lastError: state.lastError,
    uploadedCount: state.uploadedCount,
    unchangedCount: state.unchangedCount,
    restoredCount: state.restoredCount,
    nextRunAt: state.nextRunAt,
  }
}
