// Deploy situs ke Vercel / Netlify dari file .zip atau .html. Tanpa dependency tambahan.
import crypto from 'node:crypto'
import path from 'node:path'
import zlib from 'node:zlib'
import config from '../config.js'
import { atomicWriteJson, readJsonSafe } from './healing.js'
import { sleep } from './utils.js'

export const MAX_UPLOAD = 25 * 1024 * 1024
const MAX_TOTAL = 60 * 1024 * 1024
const MAX_FILES = 500

// Nama diawali titik: tidak ikut backup GitHub dan diabaikan git
const SECRET = path.join(config.dataDir, '.deploy-secret.json')
export const getToken = (p) => readJsonSafe(SECRET, {})[p] || process.env[`${p.toUpperCase()}_TOKEN`] || ''
export const setToken = (p, token) => atomicWriteJson(SECRET, { ...readJsonSafe(SECRET, {}), [p]: token })

export const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '')

const SKIP = /(^|\/)(__MACOSX|\.git|node_modules|\.env[^/]*|\.DS_Store)(\/|$)/

export function unzip(buf) {
  let end = buf.length - 22
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('File bukan ZIP yang valid.')
  const count = buf.readUInt16LE(end + 10)
  let p = buf.readUInt32LE(end + 16)
  const files = []
  let total = 0
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP rusak atau format ZIP64 (tidak didukung).')
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/')
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
    if (name.endsWith('/') || SKIP.test(name)) continue
    if (name.startsWith('/') || name.split('/').includes('..') || /[#?]/.test(name)) throw new Error(`Nama file tidak diizinkan: ${name}`)
    if (flags & 1) throw new Error('ZIP berpassword tidak didukung.')
    if (method !== 0 && method !== 8) throw new Error(`Metode kompresi ZIP tidak didukung: ${name}`)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const raw = buf.subarray(start, start + size)
    const data = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_TOTAL - total + 1 }) : raw
    total += data.length
    if (total > MAX_TOTAL) throw new Error('Isi ZIP melebihi 60 MB.')
    files.push({ path: name, data })
    if (files.length > MAX_FILES) throw new Error(`Maksimal ${MAX_FILES} file.`)
  }
  return files
}

// Siapkan daftar file: buang folder pembungkus tunggal, wajib ada index.html / package.json
export function siteFiles(buffer, fileName = '') {
  if (/\.html?$/i.test(fileName)) return [{ path: 'index.html', data: buffer }]
  let files = unzip(buffer)
  while (files.length && files.every((f) => f.path.includes('/') && f.path.split('/')[0] === files[0].path.split('/')[0])) {
    files = files.map((f) => ({ ...f, path: f.path.slice(f.path.indexOf('/') + 1) }))
  }
  if (!files.some((f) => f.path === 'index.html' || f.path === 'package.json')) throw new Error('Tidak ada index.html / package.json di folder utama ZIP.')
  return files
}

const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex')

async function api(url, token, { method = 'GET', json, body, headers = {} } = {}) {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(json ? { 'content-type': 'application/json' } : {}), ...headers },
    body: json ? JSON.stringify(json) : body,
    signal: AbortSignal.timeout(120000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data?.error?.message || data?.message || `HTTP ${res.status}`)
    err.status = res.status
    throw err
  }
  return data
}

// Tunggu maksimal ±5 menit sampai deploy selesai
async function waitFor(check) {
  for (let i = 0; i < 100; i++) {
    const r = await check()
    if (r) return r
    await sleep(3000)
  }
  throw new Error('Deploy belum selesai setelah 5 menit, cek dashboard.')
}

export async function deployVercel(name, files, token) {
  const base = 'https://api.vercel.com'
  const list = []
  for (const f of files) {
    const sha = sha1(f.data)
    await api(`${base}/v2/files`, token, { method: 'POST', body: f.data, headers: { 'content-type': 'application/octet-stream', 'x-vercel-digest': sha } })
    list.push({ file: f.path, sha, size: f.data.length })
  }
  const dep = await api(`${base}/v13/deployments?skipAutoDetectionConfirmation=1`, token, { method: 'POST', json: { name, files: list, target: 'production' } })
  const done = await waitFor(async () => {
    const d = await api(`${base}/v13/deployments/${dep.id}`, token)
    if (['ERROR', 'CANCELED'].includes(d.readyState)) throw new Error(d.errorMessage || `Build Vercel ${d.readyState}`)
    return d.readyState === 'READY' ? d : null
  })
  return `https://${done.alias?.[0] || done.url}`
}

export async function deployNetlify(name, files, token) {
  const base = 'https://api.netlify.com/api/v1'
  if (!files.some((f) => f.path === 'index.html')) throw new Error('Netlify di sini hanya untuk situs statis (perlu index.html). Unggah folder hasil build.')
  let site
  try {
    site = await api(`${base}/sites`, token, { method: 'POST', json: { name } })
  } catch (e) {
    if (e.status !== 422) throw e
    const mine = await api(`${base}/sites?name=${encodeURIComponent(name)}&filter=owner`, token)
    site = mine.find((s) => s.name === name)
    if (!site) throw new Error(`Nama "${name}" sudah dipakai orang lain, pilih nama lain.`)
  }
  const digests = Object.fromEntries(files.map((f) => [`/${f.path}`, sha1(f.data)]))
  const dep = await api(`${base}/sites/${site.id}/deploys`, token, { method: 'POST', json: { files: digests } })
  const required = new Set(dep.required || [])
  for (const f of files) {
    if (!required.delete(digests[`/${f.path}`])) continue
    const target = f.path.split('/').map(encodeURIComponent).join('/')
    await api(`${base}/deploys/${dep.id}/files/${target}`, token, { method: 'PUT', body: f.data, headers: { 'content-type': 'application/octet-stream' } })
  }
  await waitFor(async () => {
    const d = await api(`${base}/deploys/${dep.id}`, token)
    if (d.state === 'error') throw new Error(d.error_message || 'Deploy Netlify gagal.')
    return d.state === 'ready'
  })
  return site.ssl_url || site.url
}
