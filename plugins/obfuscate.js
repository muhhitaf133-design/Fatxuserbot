import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'

const T = { category: 'Tools' }
const MAX_SIZE = 10 * 1024 * 1024 // 10 MiB (aman agar RAM & event loop tidak macet)
const OBF_TIMEOUT_MS = 45_000
const requireFromHere = createRequire(import.meta.url)
const JS_EXT = /\.(?:js|mjs|cjs)$/i

function resolveObfuscatorPath() {
  try {
    return requireFromHere.resolve('javascript-obfuscator')
  } catch {
    return null
  }
}

async function getSource(c) {
  let media
  try {
    media = await c.getMedia(['document'], { maxBytes: MAX_SIZE })
  } catch (e) {
    if (e?.code === 'MEDIA_TOO_LARGE') {
      await c.reply('❌ File melewati batas maksimal 10 MB.')
      return null
    }
    await c.reply(`❌ Gagal mengunduh file: ${String(e.message || e).slice(0, 180)}`)
    return null
  }
  if (!media) {
    await c.reply(`Balas dokumen JavaScript (.js, .mjs, atau .cjs) dengan perintah ini. Maksimal 10 MB.\nContoh: balas file lalu ketik ${c.prefix}encrypt`)
    return null
  }
  const name = media.fileName || 'source.js'
  if (!JS_EXT.test(name) && !/javascript/i.test(media.mime || '')) {
    await c.reply('❌ Format belum didukung. Saat ini hanya JavaScript: .js, .mjs, dan .cjs.')
    return null
  }
  if (media.buffer.length > MAX_SIZE) {
    await c.reply('❌ File melewati batas maksimal 10 MB.')
    return null
  }
  // A BOM is valid UTF-8 input; preserve it through the decoded source.
  return { name, source: media.buffer.toString('utf8') }
}

function obfuscateInWorker(source, modPath, aggressive = false, timeoutMs = OBF_TIMEOUT_MS) {
  const workerCode = `
    const { parentPort, workerData } = require('node:worker_threads')
    try {
      const mod = require(workerData.modPath)
      const Obf = mod.default || mod
      const out = Obf.obfuscate(workerData.source, {
        compact: true,
        simplify: true,
        identifierNamesGenerator: 'hexadecimal',
        renameGlobals: false,
        stringArray: true,
        stringArrayEncoding: ['base64'],
        stringArrayThreshold: 0.75,
        rotateStringArray: true,
        shuffleStringArray: true,
        splitStrings: workerData.aggressive,
        splitStringsChunkLength: 8,
        transformObjectKeys: false,
        controlFlowFlattening: false,
        deadCodeInjection: false,
        selfDefending: false,
        debugProtection: false,
        disableConsoleOutput: false,
        unicodeEscapeSequence: false,
      }).getObfuscatedCode()
      parentPort.postMessage({ ok: true, code: out })
    } catch (e) {
      parentPort.postMessage({ ok: false, error: e && e.message ? e.message : String(e) })
    }
  `
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerCode, { eval: true, workerData: { source, modPath, aggressive } })
    let done = false
    const finish = (fn, val) => {
      if (done) return
      done = true
      clearTimeout(timer)
      worker.terminate().catch(() => {})
      fn(val)
    }
    const timer = setTimeout(() => finish(reject, new Error('Proses obfuscate melebihi batas waktu 45 detik.')), timeoutMs)
    worker.once('message', (msg) => {
      if (msg?.ok) finish(resolve, msg.code)
      else finish(reject, new Error(msg?.error || 'Obfuscator gagal memproses kode.'))
    })
    worker.once('error', (err) => finish(reject, err))
    worker.once('exit', (code) => {
      if (!done && code !== 0) finish(reject, new Error(`Worker berhenti (code=${code}).`))
    })
  })
}

async function runObfuscation(c, { keepName = false, aggressive = false } = {}) {
  const input = await getSource(c)
  if (!input) return
  const modPath = resolveObfuscatorPath()
  if (!modPath) {
    return c.reply('⚠️ Modul `javascript-obfuscator` belum terpasang. Jalankan `npm install` di folder FATX, lalu coba lagi.')
  }

  await c.react('⏳')
  let result
  try {
    result = await obfuscateInWorker(input.source, modPath, aggressive)
  } catch (e) {
    return c.reply(`❌ Gagal memproses JavaScript. Pastikan sintaks valid dan file tidak terlalu besar untuk RAM server.\n${String(e.message || '').slice(0, 220)}`)
  }

  const outName = keepName
    ? input.name
    : input.name.replace(JS_EXT, (ext) => `.obf${ext}`)
  return c.send({
    document: Buffer.from(result, 'utf8'),
    mimetype: 'application/javascript',
    fileName: outName,
    caption: keepName
      ? `🔐 *Proteksi kode selesai!*\nNama dan ekstensi tetap: ${outName}\nUkuran input: ${(Buffer.byteLength(input.source) / 1024 / 1024).toFixed(2)} MB\n\nKode telah di-obfuscate dan tetap berupa JavaScript yang dapat dijalankan. Ini bukan enkripsi kriptografis; orang yang tekun masih dapat menganalisis atau merekonstruksinya. Simpan salinan source asli sebelum mengganti file.`
      : `✅ Kode berhasil di-obfuscate.\nFile asli tidak diubah.\n\nCatatan: obfuscation mempersulit pembacaan, bukan menjamin source tidak dapat direkonstruksi.`,
  })
}

export default [
  {
    ...T,
    cmd: ['encrypt', 'protectjs', 'jsprotect'],
    desc: 'Obfuscate JavaScript tanpa password, nama dan ekstensi tetap sama',
    usage: '(balas file .js/.mjs/.cjs; maks. 10 MB)',
    async run(c) { return runObfuscation(c, { keepName: true, aggressive: false }) },
  },
  {
    ...T,
    cmd: ['obfuscate', 'obfus', 'jsobf'],
    desc: 'Obfuscate JavaScript dan beri nama file .obf',
    usage: '(balas file .js/.mjs/.cjs; maks. 10 MB)',
    async run(c) { return runObfuscation(c, { keepName: false, aggressive: false }) },
  },
]
