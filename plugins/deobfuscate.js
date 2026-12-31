import { deobfuscateSource } from '../lib/deobf-core.js'

const T = { category: 'Tools' }
const MAX_SIZE = 25 * 1024 * 1024
const JS_EXT = /\.(?:js|mjs|cjs)$/i

async function getSource(c) {
  // Mode 1: teks ditulis/di-paste langsung setelah command.
  if (c.text && c.text.trim().length > 0) {
    const code = c.text.replace(/^```[a-z]*\n?|```$/gi, '').trim()
    if (code.length > MAX_SIZE) {
      await c.reply('❌ Teks melewati batas maksimal 25 MB. Kirim sebagai file saja.')
      return null
    }
    return { name: 'source.obf.js', source: code }
  }

  // Mode 2: balas dokumen .js/.mjs/.cjs.
  let media
  try {
    media = await c.getMedia(['document'], { maxBytes: MAX_SIZE })
  } catch (e) {
    if (e?.code === 'MEDIA_TOO_LARGE') {
      await c.reply('❌ File melewati batas maksimal 25 MB.')
      return null
    }
    await c.reply(`❌ Gagal mengunduh file: ${String(e.message || e).slice(0, 180)}`)
    return null
  }
  if (!media) {
    await c.reply(
      `Balas dokumen JavaScript (.js, .mjs, atau .cjs) dengan perintah ini, atau tempel kode langsung setelah perintah.\n` +
        `Maksimal 25 MB.\nContoh: balas file lalu ketik ${c.prefix}deobfuscate\natau: ${c.prefix}deobfuscate <tempel kode di sini>`,
    )
    return null
  }
  const name = media.fileName || 'source.obf.js'
  if (!JS_EXT.test(name) && !/javascript/i.test(media.mime || '')) {
    await c.reply('❌ Format belum didukung. Kirim file JavaScript .js, .mjs, atau .cjs, atau tempel kode sebagai teks.')
    return null
  }
  if (media.buffer.length > MAX_SIZE) {
    await c.reply('❌ File melewati batas maksimal 25 MB.')
    return null
  }
  return { name, source: media.buffer.toString('utf8') }
}

async function runDeobfuscation(c) {
  const input = await getSource(c)
  if (!input) return

  await c.react('⏳')
  try {
    const { code, steps, warnings } = await deobfuscateSource(input.source)

    const outName = input.name.replace(JS_EXT, (ext) => `.deobf${ext}`) || 'source.deobf.js'
    const caption =
      `✅ Deobfuscate selesai.\n` +
      `File hasil: ${outName}\n` +
      `Tahap berhasil: ${steps.join(' → ')}\n` +
      (warnings.length ? `\n⚠️ Catatan:\n${warnings.map((w) => `• ${w}`).join('\n')}\n` : '') +
      `\nHasil rekonstruksi tidak selalu identik dengan source asli (nama asli, komentar, dan sebagian struktur bisa saja tidak terpulihkan). Periksa dulu sebelum dijalankan.`

    return c.send({
      document: Buffer.from(code, 'utf8'),
      mimetype: 'application/javascript',
      fileName: outName,
      caption,
    })
  } catch (e) {
    await c.react('❌')
    return c.reply(`❌ Gagal melakukan deobfuscate.\n${String(e.message || e).slice(0, 300)}`)
  }
}

export default [
  {
    ...T,
    cmd: ['deobfuscate', 'deobfus', 'jsdeobf'],
    desc: 'Deobfuscate JavaScript (file atau teks) dan kirim hasil rekonstruksi',
    usage: '(balas file .js/.mjs/.cjs, atau tempel kode langsung; maks. 25 MB)',
    async run(c) {
      return runDeobfuscation(c)
    },
  },
]
