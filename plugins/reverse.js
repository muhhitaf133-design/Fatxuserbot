import crypto from 'node:crypto'

const T = { category: 'Reverse Engineering' }
const MAX_FILE_SIZE = 300 * 1024 * 1024
const MAX_REPORT_SIZE = 2 * 1024 * 1024

function u16(b, o, le = true) { return le ? b.readUInt16LE(o) : b.readUInt16BE(o) }
function u32(b, o, le = true) { return le ? b.readUInt32LE(o) : b.readUInt32BE(o) }
function u64(b, o, le = true) {
  const n = le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o)
  return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString()
}
function elfInfo(b) {
  if (b.length < 52) return { format: 'ELF', error: 'Header ELF terpotong.' }
  const cls = b[4], le = b[5] === 1
  const machines = { 3: 'x86', 40: 'ARM', 62: 'x86-64', 183: 'AArch64', 243: 'RISC-V', 8: 'MIPS' }
  const type = u16(b, 16, le), machine = u16(b, 18, le)
  const is64 = cls === 2
  const info = {
    format: 'ELF', class: is64 ? '64-bit' : cls === 1 ? '32-bit' : `unknown (${cls})`,
    endian: le ? 'Little-endian' : 'Big-endian',
    architecture: machines[machine] || `machine ${machine}`,
    type: ({ 1: 'REL (object)', 2: 'EXEC (executable)', 3: 'DYN (shared object/PIE)', 4: 'CORE' })[type] || `type ${type}`,
  }
  try {
    if (is64 && b.length >= 64) {
      info.entryPoint = `0x${(le ? b.readBigUInt64LE(24) : b.readBigUInt64BE(24)).toString(16)}`
      info.sectionHeaderOffset = u64(b, 40, le)
      info.sectionHeaderEntrySize = u16(b, 58, le)
      info.sectionCount = u16(b, 60, le)
    } else if (!is64) {
      info.entryPoint = `0x${u32(b, 24, le).toString(16)}`
      info.sectionHeaderOffset = u32(b, 32, le)
      info.sectionHeaderEntrySize = u16(b, 46, le)
      info.sectionCount = u16(b, 48, le)
    }
  } catch { info.headerNote = 'Sebagian field header tidak dapat dibaca.' }
  return info
}
function detect(b) {
  if (b.length >= 4 && b.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return elfInfo(b)
  if (b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a) {
    let arch = 'tidak diketahui'
    try { const pe = b.readUInt32LE(0x3c); const m = b.readUInt16LE(pe + 4); arch = ({ 0x14c: 'x86', 0x8664: 'x86-64', 0xaa64: 'ARM64', 0x1c0: 'ARM' })[m] || `machine 0x${m.toString(16)}` } catch {}
    return { format: 'PE/Windows executable', architecture: arch }
  }
  if (b.length >= 4 && b.subarray(0, 4).equals(Buffer.from('dex\n'))) return { format: 'Dalvik DEX', version: b.length >= 7 ? b.subarray(4, 7).toString() : 'truncated' }
  if (b.length >= 4 && b.readUInt32BE(0) === 0xcafebabe) return { format: 'Java CLASS (atau format CAFEBABE)' }
  if (b.length >= 4 && b.subarray(0, 4).equals(Buffer.from([0, 0x61, 0x73, 0x6d]))) return { format: 'WebAssembly', ...(b.length >= 8 ? { version: b.readUInt32LE(4) } : { error: 'Header WebAssembly terpotong.' }) }
  if (b.length >= 4 && b.subarray(0, 4).toString() === 'PK\x03\x04') return { format: 'ZIP archive', note: 'Periksa isi arsip secara terpisah.' }
  return { format: 'Unknown/raw binary', note: 'Magic bytes tidak cocok dengan format yang dikenali.' }
}
function extractStrings(b, min = 5, limit = 2500) {
  const out = []
  let start = -1
  for (let i = 0; i <= b.length; i++) {
    const c = i < b.length ? b[i] : 0
    if (c >= 0x20 && c <= 0x7e) { if (start < 0) start = i }
    else if (start >= 0) {
      if (i - start >= min) out.push({ offset: start, value: b.toString('utf8', start, i) })
      start = -1
      if (out.length >= limit) break
    }
  }
  return out
}
function makeReport(name, b, isLibApp = false) {
  const info = detect(b)
  const strings = extractStrings(b)
  const sha256 = crypto.createHash('sha256').update(b).digest('hex')
  const lines = [
    'FATX REVERSE ENGINEERING REPORT',
    `File: ${name}`,
    `Size: ${b.length.toLocaleString('en-US')} bytes (${(b.length / 1024 / 1024).toFixed(2)} MiB)`,
    `SHA-256: ${sha256}`,
    '', '=== FORMAT / HEADER ===',
    ...Object.entries(info).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`),
    '', '=== STATIC STRING EXTRACTION ===',
    `Printable ASCII strings found (shown): ${strings.length}`,
    ...strings.map(x => `0x${x.offset.toString(16).padStart(8, '0')}  ${x.value}`),
    '', '=== RECONSTRUCTION NOTES ===',
  ]
  if (isLibApp || (info.format === 'ELF' && /libapp\.so/i.test(name))) {
    lines.push(
      'Detected/requested Flutter libapp.so analysis.',
      'This report extracts metadata and printable strings only; it does not rebuild original Dart source.',
      'Flutter AOT code may be analyzed further with a native reverse-engineering tool to obtain disassembly and approximate pseudocode.',
      'Original names, comments, types, and source structure may be absent from the compiled binary.',
    )
  } else {
    lines.push('Static metadata and printable strings were extracted. Original source reconstruction is not guaranteed and may be impossible for stripped/optimized binaries.')
  }
  lines.push('', 'Safety: file was treated as data; FATX did not execute the uploaded binary.')
  return Buffer.from(lines.join('\n').slice(0, MAX_REPORT_SIZE), 'utf8')
}

async function analyze(c, isLibApp = false) {
  const media = await c.getMedia(['document'], { maxBytes: MAX_FILE_SIZE })
  if (!media) return c.reply(`Balas file binary dengan perintah ini. Batas maksimal 300 MB.\nContoh: balas libapp.so lalu ketik ${c.prefix}${isLibApp ? 'libapp' : 'binary'}`)
  if (media.buffer.length > MAX_FILE_SIZE) return c.reply('❌ File melebihi batas 300 MB.')
  const name = media.fileName || 'uploaded.bin'
  const buf = media.buffer
  const info = detect(buf)
  if (isLibApp && info.format !== 'ELF') return c.reply(`File ini tidak terdeteksi sebagai ELF, jadi bukan format libapp.so yang umum. Format terdeteksi: ${info.format}`)
  await c.react('🔬')
  const report = makeReport(name, buf, isLibApp)
  return c.send({ document: report, mimetype: 'text/plain', fileName: `${name.replace(/[^\w.-]/g, '_')}.fatx-analysis.txt`, caption: `✅ Analisis selesai.\nFormat: ${info.format}\nUkuran: ${(buf.length / 1024 / 1024).toFixed(2)} MB\nBatas: 300 MB\n\nCatatan: ini laporan analisis statis, bukan source code hasil dekompilasi.` })
}

export default [
  {
    ...T, cmd: ['binary', 'binanalyze', 'analyzebin'], desc: 'Analisis binary (ELF, PE, DEX, CLASS, WASM)', usage: '(balas file binary; maks. 300 MB)',
    async run(c) { try { return await analyze(c, false) } catch (e) { return c.reply(`❌ Analisis gagal: ${String(e.message || e).slice(0, 250)}`) } },
  },
  {
    ...T, cmd: ['libapp', 'flutterso'], desc: 'Analisis khusus Flutter libapp.so', usage: '(balas libapp.so; maks. 300 MB)',
    async run(c) { try { return await analyze(c, true) } catch (e) { return c.reply(`❌ Analisis gagal: ${String(e.message || e).slice(0, 250)}`) } },
  },
]
