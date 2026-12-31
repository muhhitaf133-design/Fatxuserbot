import config from '../config.js'
import { replyBanner } from '../lib/banners.js'
import { fetchMedia, hostOf, limited, rmDir, sendFile } from '../lib/media.js'
import { findUrl } from '../lib/utils.js'

async function download(c, { label, hosts, audio = false }) {
  const url = findUrl(c.text) || findUrl(c.quoted?.text)
  if (!url) return replyBanner(c, 'downloader', `📥 *DOWNLOADER ${label.toUpperCase()}*\n\nKirim link ${label}.\nContoh: ${c.prefix}${c.command} https://...`)
  if (hosts && !hosts.test(hostOf(url))) return c.reply(`Link itu bukan dari ${label}.`)
  await c.react('⏳')
  const res = await limited(() => fetchMedia(url, { audio }))
  try {
    if (!res.files.length) throw new Error('Tidak ada media yang berhasil diunduh (mungkin melebihi batas ukuran).')
    for (const f of res.files) await sendFile(c, f, audio ? '' : `✅ ${label}\n${config.bot.footer}`)
    await c.react('✅')
  } finally {
    rmDir(res.dir)
  }
}

const D = (cmd, label, desc, opts) => ({
  cmd,
  category: 'Downloader',
  desc,
  usage: '<link>',
  run: (c) => download(c, { label, ...opts }),
})

export default [
  D(['tiktok', 'tt', 'ttdl'], 'TikTok', 'Unduh video TikTok tanpa watermark', { hosts: /tiktok\.com/i }),
  D(['tiktokmp3', 'ttmp3'], 'TikTok', 'Ambil audio dari video TikTok', { hosts: /tiktok\.com/i, audio: true }),
  D(['instagram', 'ig', 'igdl'], 'Instagram', 'Unduh foto/video/reel Instagram', { hosts: /instagram\.com/i }),
  D(['igmp3', 'instagrammp3'], 'Instagram', 'Ambil MP3 dari video/reel Instagram', { hosts: /instagram\.com/i, audio: true }),
  D(['facebook', 'fb', 'fbdl'], 'Facebook', 'Unduh video Facebook', { hosts: /(facebook\.com|fb\.watch|fb\.com)/i }),
  D(['fbmp3', 'facebookmp3'], 'Facebook', 'Ambil MP3 dari video Facebook', { hosts: /(facebook\.com|fb\.watch|fb\.com)/i, audio: true }),
  D(['twitter', 'tw', 'twdl', 'xdl'], 'Twitter/X', 'Unduh video/gambar dari Twitter/X', { hosts: /(twitter\.com|x\.com)/i }),
  D(['twmp3', 'xmp3', 'twittermp3'], 'Twitter/X', 'Ambil MP3 dari video Twitter/X', { hosts: /(twitter\.com|x\.com)/i, audio: true }),
  D(['ytmp4', 'ytv', 'ytvideo'], 'YouTube', 'Unduh video YouTube (maks 720p)', { hosts: /(youtube\.com|youtu\.be)/i }),
  D(['ytmp3', 'yta', 'ytaudio'], 'YouTube', 'Unduh audio YouTube (MP3)', { hosts: /(youtube\.com|youtu\.be)/i, audio: true }),
  D(['dl', 'download', 'unduh'], 'Link', 'Unduh dari ratusan situs (SoundCloud, Reddit, Vimeo, dll)', {}),
  D(['mp3', 'sosmedmp3', 'audiodl', 'dlmp3'], 'Media Sosial', 'Ambil MP3 dari link media sosial apa pun (TT, IG, FB, X, YT, SC)', { audio: true }),
]
