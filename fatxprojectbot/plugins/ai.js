import { chat, resetChat } from '../lib/ai.js'

export default [
  {
    cmd: ['ai', 'ask', 'gpt', 'tanya', 'chatai'],
    category: 'AI',
    desc: 'Tanya AI (ingat percakapan di chat ini)',
    usage: '<pertanyaan>',
    async run(c) {
      const q = [c.quoted?.text, c.text].filter(Boolean).join('\n\n')
      if (!c.text && !c.quoted?.text) return c.reply(`Contoh: ${c.prefix}ai jelaskan apa itu blockchain`)
      await c.react('🤖')
      await c.reply(await chat(`${c.subbotNumber || 'main'}:${c.jid}`, q))
    },
  },
  {
    cmd: ['aireset', 'resetai'],
    category: 'AI',
    desc: 'Hapus riwayat percakapan AI di chat ini',
    run(c) {
      resetChat(`${c.subbotNumber || 'main'}:${c.jid}`)
      return c.reply('✅ Riwayat percakapan AI dihapus.')
    },
  },
]
