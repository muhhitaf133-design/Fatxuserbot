import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { findConsolePhoto, printConsoleBanner, renderDotAscii } from '../lib/consoleBanner.js'
import { rmFiles } from '../lib/utils.js'

const O = { category: 'Owner', owner: true, mainOnly: true }

export default [
  {
    ...O,
    cmd: ['setconsole', 'setascii'],
    desc: 'Simpan foto untuk banner ASCII titik-titik di console Pterodactyl',
    usage: '(kirim/balas foto)',
    async run(c) {
      const media = await c.getMedia(['image'])
      if (!media) return c.reply(`Kirim atau balas foto dengan caption ${c.prefix}setconsole`)
      const sharp = (await import('sharp')).default
      fs.mkdirSync(config.assetsDir, { recursive: true })
      for (const e of ['jpg', 'jpeg', 'png', 'webp']) rmFiles(path.join(config.assetsDir, `console.${e}`))
      const outPath = path.join(config.assetsDir, 'console.jpg')
      await sharp(media.buffer).rotate().jpeg({ quality: 92 }).toFile(outPath)
      await printConsoleBanner({ photoPath: outPath })
      return c.reply(`✅ Foto console disimpan di ${outPath} & banner titik-titik sudah dicetak ke console Pterodactyl.`)
    },
  },
  {
    ...O,
    cmd: ['consoleart', 'printascii'],
    desc: 'Cetak ulang banner ASCII titik-titik ke console (opsi: mono / color / wa)',
    usage: '[color|mono|wa] [lebar]',
    async run(c) {
      const photo = findConsolePhoto()
      if (!photo) return c.reply(`Belum ada foto console. Kirim foto dengan caption ${c.prefix}setconsole`)
      const mode = String(c.args[0] || 'color').toLowerCase()
      const cols = parseInt(c.args[1], 10) || (mode === 'wa' ? 28 : 38)
      if (mode === 'wa') {
        const mono = await renderDotAscii(photo, { cols, color: false })
        return c.reply(`\`\`\`\n${mono}\n\`\`\``)
      }
      await printConsoleBanner({ photoPath: photo, cols, color: mode !== 'mono' })
      return c.reply(`✅ Banner ASCII (${mode === 'mono' ? 'monokrom' : 'warna'}, lebar ${cols}) dicetak ke console.`)
    },
  },
]
