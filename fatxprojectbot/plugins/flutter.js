import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const T = { category: 'Flutter Builder' }
const OWNER_ONLY = { owner: true, mainOnly: true }
const MAX_UPLOAD = 300 * 1024 * 1024
const MAX_APK = 300 * 1024 * 1024
const MAX_CLEAN_ZIP = 300 * 1024 * 1024
const BUILD_TIMEOUT_MS = 30 * 60 * 1000
const activeBuilds = new Set()

function commandPath(name) {
  if (name === 'flutter') return process.env.FLUTTER_BIN || 'flutter'
  if (name === 'python3') return process.env.PYTHON_BIN || 'python3'
  return name
}

function stopProcessTree(child, signal) {
  if (!child?.pid) return
  if (process.platform !== 'win32') {
    try { process.kill(-child.pid, signal); return } catch {}
  }
  try { child.kill(signal) } catch {}
}

function run(command, args, options = {}) {
  const { cwd, timeout = 120000, maxOutput = 16000, onLine, env } = options
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(commandPath(command), args, {
        cwd,
        env: env || process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      })
    } catch (error) {
      reject(Object.assign(new Error(`${command} tidak dapat dijalankan: ${error.message}`), { output: '' }))
      return
    }

    let output = ''
    let settled = false
    let timedOut = false
    let timeoutTimer
    let forceKillTimer
    let settleTimer
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutTimer)
      clearTimeout(forceKillTimer)
      clearTimeout(settleTimer)
      fn(value)
    }
    const append = (chunk) => {
      const part = chunk.toString()
      output = (output + part).slice(-maxOutput)
      if (onLine) {
        for (const line of part.split(/\r?\n/)) {
          if (!line.trim()) continue
          try { onLine(line.slice(0, 220)) } catch {}
        }
      }
    }

    child.stdout?.on('data', append)
    child.stderr?.on('data', append)

    timeoutTimer = setTimeout(() => {
      timedOut = true
      stopProcessTree(child, 'SIGTERM')
      forceKillTimer = setTimeout(() => {
        stopProcessTree(child, 'SIGKILL')
        settleTimer = setTimeout(() => {
          finish(reject, Object.assign(new Error(`Perintah melewati batas waktu ${Math.ceil(timeout / 60000)} menit dan proses tidak menutup dengan normal.`), { output, timedOut: true }))
        }, 2000)
        settleTimer.unref?.()
      }, 5000)
      forceKillTimer.unref?.()
    }, timeout)
    timeoutTimer.unref?.()

    child.once('error', (error) => {
      finish(reject, Object.assign(new Error(`${command} tidak tersedia atau gagal dijalankan: ${error.message}`), { output }))
    })
    child.once('close', (code, signal) => {
      if (timedOut) {
        finish(reject, Object.assign(new Error(`Perintah melewati batas waktu ${Math.ceil(timeout / 60000)} menit.`), { output, code, signal, timedOut: true }))
      } else if (code === 0) {
        finish(resolve, { output, code })
      } else {
        finish(reject, Object.assign(new Error(`${command} berhenti dengan kode ${code ?? signal}.`), { output, code, signal }))
      }
    })
  })
}

// Extract only safe regular files; reject traversal, symlinks, huge archives and ZIP bombs.
async function extractProject(zipPath, destination) {
  const py = String.raw`
import os, sys, zipfile, stat
src, dest = sys.argv[1], sys.argv[2]
max_total, max_files, max_one = 1610612736, 20000, 536870912
skip = {'node_modules', '.git', '.dart_tool', 'build', '.gradle'}
root = os.path.realpath(dest)
with zipfile.ZipFile(src) as z:
    infos = z.infolist()
    if len(infos) > max_files: raise SystemExit('Arsip memiliki terlalu banyak entri.')
    total = 0
    safe = []
    for i in infos:
        n = i.filename.replace(chr(92), '/')
        parts = n.split('/')
        mode = (i.external_attr >> 16) & 0xffff
        kind = stat.S_IFMT(mode)
        if not n or n.startswith('/') or any(p in ('..', '') for p in parts[:-1]) or (parts and ':' in parts[0]):
            raise SystemExit('Arsip mengandung path tidak aman.')
        if kind == stat.S_IFLNK: raise SystemExit('Arsip mengandung symbolic link; ditolak.')
        if kind not in (0, stat.S_IFREG, stat.S_IFDIR): raise SystemExit('Arsip mengandung special file; ditolak.')
        if any(p in skip for p in parts): continue
        if i.file_size > max_one: raise SystemExit('Satu file di dalam ZIP terlalu besar.')
        total += i.file_size
        if total > max_total: raise SystemExit('Ukuran hasil ekstraksi melebihi 1.5 GiB.')
        if i.file_size > 1024*1024 and i.compress_size == 0: raise SystemExit('Arsip mencurigakan: rasio kompresi tidak valid.')
        if i.compress_size and i.file_size / i.compress_size > 250: raise SystemExit('Arsip berpotensi ZIP bomb; ditolak.')
        safe.append(i)
    os.makedirs(root, exist_ok=True)
    for i in safe:
        normalized = i.filename.replace(chr(92), '/')
        file_mode = (i.external_attr >> 16) & 0xffff
        target = os.path.realpath(os.path.join(root, normalized))
        if os.path.commonpath([root, target]) != root:
            raise SystemExit('Path ekstraksi keluar dari direktori kerja.')
        if i.is_dir():
            os.makedirs(target, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with z.open(i) as r, open(target, 'wb') as w:
            while True:
                chunk = r.read(1024*1024)
                if not chunk: break
                w.write(chunk)
        os.chmod(target, 0o755 if (file_mode & 0o111) else 0o644)
print('EXTRACT_OK')
`
  await run('python3', ['-c', py, zipPath, destination], { timeout: 120000, maxOutput: 3000 })
}

async function findFlutterRoot(dir, depth = 0) {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  if (entries.some(e => e.isFile() && e.name === 'pubspec.yaml')) return dir
  if (depth >= 3) return null
  for (const e of entries) {
    if (!e.isDirectory() || ['.git', 'build', '.dart_tool', 'node_modules'].includes(e.name)) continue
    const found = await findFlutterRoot(path.join(dir, e.name), depth + 1)
    if (found) return found
  }
  return null
}

function tail(text, max = 2800) { return String(text || '').slice(-max).trim() || '(tidak ada output)' }

async function getZip(c) {
  let media
  try { media = await c.getMedia(['document'], { maxBytes: MAX_UPLOAD }) }
  catch (e) {
    if (e?.code === 'MEDIA_TOO_LARGE') { await c.reply('❌ ZIP project melebihi batas 300 MiB.'); return null }
    await c.reply(`❌ Gagal menerima ZIP: ${String(e.message || e).slice(0, 180)}`); return null
  }
  if (!media) { await c.reply(`Balas file ZIP project Flutter dengan perintah ini. Maksimal 300 MiB.\nContoh: balas project.zip lalu ketik ${c.prefix}flutterbuild release`); return null }
  if (!Buffer.isBuffer(media.buffer) || media.buffer.length > MAX_UPLOAD) { await c.reply('❌ File melebihi 300 MiB atau format media tidak valid.'); return null }
  const signature = media.buffer.subarray(0, 4)
  if (!signature.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) &&
      !signature.equals(Buffer.from([0x50, 0x4b, 0x05, 0x06])) &&
      !signature.equals(Buffer.from([0x50, 0x4b, 0x07, 0x08]))) {
    await c.reply('❌ File bukan ZIP yang valid. Kirim project Flutter dalam format .zip.'); return null
  }
  return media.buffer
}

async function checkToolchain(c, full = false) {
  try {
    const version = await run('flutter', ['--version', '--machine'], { timeout: 30000, maxOutput: 4000 })
    let doctor = ''
    if (full) {
      try { doctor = (await run('flutter', ['doctor', '-v'], { timeout: 90000, maxOutput: 9000 })).output }
      catch (e) { doctor = e.output || e.message }
    }
    return { ok: true, version: version.output, doctor }
  } catch (e) {
    await c.reply(`❌ Flutter SDK belum tersedia di container Pterodactyl ini.\n\n${String(e.message).slice(0, 250)}\n\nPasang Flutter SDK + Android SDK di image/container yang sama, lalu atur PATH, ANDROID_HOME, dan lisensi Android. FATX tidak mengunduh SDK raksasa secara otomatis.`)
    return { ok: false }
  }
}

async function build(c, mode = 'release') {
  if (!['debug', 'release'].includes(mode)) return c.reply(`Mode tidak dikenal. Gunakan: ${c.prefix}flutterbuild debug atau ${c.prefix}flutterbuild release`)

  const id = randomUUID()
  let work = null
  activeBuilds.add(id)
  try {
    const zip = await getZip(c)
    if (!zip) return
    const toolchain = await checkToolchain(c)
    if (!toolchain.ok) return

    work = path.join(os.tmpdir(), `fatx-flutter-${id}`)
    const zipPath = path.join(work, 'project.zip')
    const projectDir = path.join(work, 'project')
    await c.react('🏗️')
    await c.reply(`🏗️ Flutter build ${mode.toUpperCase()} dimulai di container Pterodactyl yang sama.\nBatas upload 300 MiB; waktu gabungan pub get + build maksimal 30 menit. Jangan restart server selama proses.`)
    await fs.mkdir(work, { recursive: true, mode: 0o700 })
    await fs.writeFile(zipPath, zip, { mode: 0o600 })
    await extractProject(zipPath, projectDir)
    const root = await findFlutterRoot(projectDir)
    if (!root) throw new Error('pubspec.yaml tidak ditemukan. Pastikan ZIP berisi project Flutter, bukan hanya folder build atau APK.')

    const env = { ...process.env, CI: 'true', PUB_ENVIRONMENT: 'fatx:flutter_builder' }
    const steps = [
      ['flutter', ['pub', 'get']],
      ['flutter', ['build', 'apk', `--${mode}`]],
    ]
    const startedAt = Date.now()
    let log = ''
    for (const [cmd, args] of steps) {
      const remaining = BUILD_TIMEOUT_MS - (Date.now() - startedAt)
      if (remaining <= 0) {
        throw Object.assign(new Error('Batas waktu gabungan pub get + build telah habis (30 menit).'), { output: log, timedOut: true })
      }
      const result = await run(cmd, args, { cwd: root, env, timeout: remaining, maxOutput: 10000 })
      log += `\n$ ${cmd} ${args.join(' ')}\n${result.output}\n`
    }

    const apkDir = path.join(root, 'build', 'app', 'outputs', 'flutter-apk')
    const apkName = mode === 'release' ? 'app-release.apk' : 'app-debug.apk'
    const apkPath = path.join(apkDir, apkName)
    const apkStat = await fs.stat(apkPath).catch(() => null)
    if (!apkStat?.isFile() || apkStat.size === 0) throw new Error(`Build selesai tetapi ${apkName} tidak ditemukan.`)
    if (apkStat.size > MAX_APK) throw new Error(`APK berukuran ${(apkStat.size / 1024 / 1024).toFixed(2)} MiB, melebihi batas kirim 300 MiB.`)

    const apk = await fs.readFile(apkPath)
    await c.send({ document: apk, mimetype: 'application/vnd.android.package-archive', fileName: `fatx-${mode}.apk`, caption: `✅ Flutter APK berhasil dibuat!\nMode: ${mode}\nUkuran: ${(apk.length / 1024 / 1024).toFixed(2)} MiB\nBuild dijalankan pada container Pterodactyl yang sama.` })
  } catch (e) {
    const detail = tail(e.output || e.message)
    await c.reply(`❌ Flutter build gagal.\n\n${detail}\n\nPeriksa .flutterdoctor dan pastikan RAM/disk container cukup. Build membutuhkan Flutter SDK, Android SDK, Java/JDK, Android licenses, dan akses internet untuk dependency.`)
  } finally {
    activeBuilds.delete(id)
    if (work) await fs.rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

export default [
  {
    ...T, ...OWNER_ONLY, cmd: ['flutterdoctor', 'fdoctor'], desc: 'Periksa Flutter, Dart, Java, dan Android toolchain',
    async run(c) {
      const result = await checkToolchain(c, true)
      if (!result.ok) return
      return c.reply(`🩺 Flutter toolchain ditemukan.\n\n${tail(result.version, 1800)}\n\n${tail(result.doctor, 5000)}`)
    },
  },
  {
    ...T, ...OWNER_ONLY, cmd: ['flutterversion', 'fversion'], desc: 'Lihat versi Flutter yang terpasang',
    async run(c) {
      try { const r = await run('flutter', ['--version'], { timeout: 30000, maxOutput: 2500 }); return c.reply(r.output) }
      catch (e) { return c.reply(`❌ ${e.message}\nPasang Flutter SDK di container Pterodactyl yang sama.`) }
    },
  },
  {
    ...T, ...OWNER_ONLY, cmd: ['flutterbuild', 'buildapk'], desc: 'Build APK Flutter dari ZIP project (debug/release)', usage: '(balas ZIP project; [debug|release])',
    async run(c) {
      if (activeBuilds.size) return c.reply('⏳ Sedang ada Flutter build aktif. Tunggu sampai selesai agar RAM dan CPU container tidak kewalahan.')
      activeBuilds.add('request-lock')
      try { return await build(c, (c.args?.[0] || 'release').toLowerCase()) }
      finally { activeBuilds.delete('request-lock') }
    },
  },
  {
    ...T, ...OWNER_ONLY, cmd: ['flutterupdate', 'fupgrade'], desc: 'Perbarui Flutter ke channel stable terbaru',
    async run(c) {
      if (activeBuilds.size) return c.reply('⏳ Operasi Flutter lain sedang berjalan. Tunggu sampai selesai sebelum memperbarui SDK.')
      const operationId = `update-${randomUUID()}`
      activeBuilds.add(operationId)
      try {
        await c.reply('⏳ Memperbarui Flutter ke stable terbaru. Proses ini membutuhkan internet dan ruang disk tambahan sementara.')
        await run('flutter', ['channel', 'stable'], { timeout: 120000, maxOutput: 3000 })
        const r = await run('flutter', ['upgrade'], { timeout: 15 * 60 * 1000, maxOutput: 5000 })
        return c.reply(`✅ Flutter stable berhasil diperbarui.\n\n${tail(r.output, 2500)}`)
      } catch (e) {
        return c.reply(`❌ Update Flutter gagal: ${tail(e.output || e.message, 2200)}`)
      } finally {
        activeBuilds.delete(operationId)
      }
    },
  },
  {
    ...T, ...OWNER_ONLY, cmd: ['flutterclean', 'fclean'], desc: 'Hapus cache build Flutter dari ZIP project', usage: '(balas ZIP project)',
    async run(c) {
      if (activeBuilds.size) return c.reply('⏳ Operasi Flutter lain sedang berjalan. Tunggu sampai selesai sebelum menjalankan clean.')
      const id = randomUUID()
      const operationId = `clean-${id}`
      const work = path.join(os.tmpdir(), `fatx-flutter-clean-${id}`)
      activeBuilds.add(operationId)
      try {
        const zip = await getZip(c); if (!zip) return
        await fs.mkdir(work, { recursive: true, mode: 0o700 })
        const zp = path.join(work, 'project.zip'), out = path.join(work, 'project')
        await fs.writeFile(zp, zip, { mode: 0o600 }); await extractProject(zp, out)
        const root = await findFlutterRoot(out)
        if (!root) return c.reply('❌ pubspec.yaml tidak ditemukan di ZIP.')
        await run('flutter', ['clean'], { cwd: root, timeout: 120000, maxOutput: 3000 })
        const cleanedPath = path.join(work, 'cleaned-project.zip')
        await run('zip', ['-qr', cleanedPath, '.'], { cwd: root, timeout: 120000, maxOutput: 2000 })
        const cleanedStat = await fs.stat(cleanedPath).catch(() => null)
        if (!cleanedStat?.isFile() || cleanedStat.size === 0) throw new Error('ZIP hasil clean tidak berhasil dibuat.')
        if (cleanedStat.size > MAX_CLEAN_ZIP) throw new Error('ZIP hasil clean melebihi batas kirim 300 MiB.')
        const cleaned = await fs.readFile(cleanedPath)
        return c.send({ document: cleaned, mimetype: 'application/zip', fileName: 'flutter-project-cleaned.zip', caption: '✅ Cache Flutter dibersihkan. Project ZIP siap diunduh.' })
      } catch (e) {
        return c.reply(`❌ Flutter clean gagal: ${tail(e.output || e.message, 1800)}`)
      } finally {
        activeBuilds.delete(operationId)
        await fs.rm(work, { recursive: true, force: true }).catch(() => {})
      }
    },
  },
]
