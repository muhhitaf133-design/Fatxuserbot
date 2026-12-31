// Deploy ke Vercel / Netlify (khusus owner bot utama).
import { MAX_UPLOAD, deployNetlify, deployVercel, getToken, setToken, siteFiles, slug } from '../lib/deploy.js'
import { log } from '../lib/utils.js'

const O = { category: 'Owner', owner: true, mainOnly: true }
let busy = false

const setter = (platform) => ({
  ...O,
  private: true,
  cmd: [`set${platform}`],
  desc: `Simpan token ${platform}`,
  usage: '<token>',
  async run(c) {
    const token = c.args[0]
    if (!token || token.length < 20) return c.reply(`Contoh: ${c.prefix}set${platform} TOKEN_ANDA`)
    setToken(platform, token)
    return c.reply(`✅ Token ${platform} disimpan. Hapus pesan yang berisi token tadi.`)
  },
})

const deployer = (platform, deploy) => ({
  ...O,
  cmd: [platform, `deploy${platform}`],
  desc: `Deploy file .zip / .html ke ${platform}`,
  usage: '<nama-situs> (balas file)',
  async run(c) {
    const name = slug(c.text)
    if (!name) return c.reply(`Balas file .zip / .html dengan:\n${c.prefix}${platform} nama-situs`)
    const token = getToken(platform)
    if (!token) return c.reply(`Token belum diisi. Kirim di chat pribadi:\n${c.prefix}set${platform} TOKEN_ANDA`)
    if (busy) return c.reply('⏳ Masih ada deploy lain yang berjalan.')
    busy = true
    try {
      const doc = await c.getMedia(['document'], { maxBytes: MAX_UPLOAD })
      if (!doc || !/\.(zip|html?)$/i.test(doc.fileName || '')) return c.reply('Balas dokumen .zip atau .html.')
      const files = siteFiles(doc.buffer, doc.fileName)
      await c.react('⏳')
      const url = await deploy(name, files, token)
      log(`deploy ${platform}: ${name} selesai (${files.length} file)`)
      await c.react('✅')
      return c.reply(`🚀 *Deploy ${platform} berhasil*\n${files.length} file\n${url}`)
    } catch (e) {
      log(`deploy ${platform} gagal:`, e.message)
      await c.react('❌')
      return c.reply(`❌ Deploy ${platform} gagal: ${e.message}`)
    } finally {
      busy = false
    }
  },
})

export default [setter('vercel'), setter('netlify'), deployer('vercel', deployVercel), deployer('netlify', deployNetlify)]
