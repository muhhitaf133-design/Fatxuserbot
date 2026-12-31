// Registri game: perintah pemicu, parser opsi, dan pembuat engine untuk tiap game.
import * as chess from './chess.js'
import * as flappy from './flappy.js'
import * as snake from './snake.js'
import * as g2048 from './g2048.js'
import * as tictactoe from './tictactoe.js'
import * as memory from './memory.js'
import * as breakout from './breakout.js'

const has = (args, ...words) => args.some((a) => words.includes(a))

export const GAMES = {
  chess: {
    mod: chess, title: 'Catur', desc: 'vs Bot atau 2 pemain', cmds: ['catur', 'chess'], html: 'chess.html', pick: true, scoreGame: false,
    usage: '[bot|2p] [mudah|sedang|sulit] [putih|hitam|acak] [@lawan]',
    parse(args) {
      const o = { mode: has(args, '2p', '2', 'pvp', 'berdua', 'dua') ? '2p' : 'ai', level: 2, side: 'w' }
      if (has(args, 'mudah', 'easy', '1')) o.level = 1
      if (has(args, 'sedang', 'normal', 'medium')) o.level = 2
      if (has(args, 'sulit', 'hard', '3')) o.level = 3
      if (has(args, 'hitam', 'black', 'b')) o.side = 'b'
      if (has(args, 'acak', 'random')) o.side = 'random'
      return o
    },
  },
  flappy: { mod: flappy, title: 'Flappy Bird', desc: 'terbang lewati pipa', cmds: ['flappy', 'flappybird'], html: 'flappy.html', scoreGame: true, parse: () => ({}) },
  snake: { mod: snake, title: 'Snake', desc: 'kendalikan ular', cmds: ['snake', 'ular'], html: 'snake.html', scoreGame: true, parse: () => ({}) },
  2048: { mod: g2048, title: '2048', desc: 'gabungkan angka', cmds: ['2048'], html: '2048.html', scoreGame: true, parse: () => ({}) },
  tictactoe: {
    mod: tictactoe, title: 'Tic Tac Toe', desc: 'vs Bot atau 2 pemain', cmds: ['tictactoe', 'xo'], html: 'tictactoe.html', pick: true, scoreGame: false,
    usage: '[bot|2p] [santai|sulit] [@lawan]',
    parse(args) {
      return { mode: has(args, '2p', '2', 'pvp', 'berdua', 'dua') ? '2p' : 'ai', level: has(args, 'santai', 'easy', 'mudah') ? 'easy' : 'hard' }
    },
  },
  memory: {
    mod: memory, title: 'Memory Cards', desc: 'cocokkan pasangan kartu', cmds: ['memory', 'kartu'], html: 'memory.html', pick: true, scoreGame: true, lowerIsBetter: true,
    usage: '[8|10]',
    parse: (args) => ({ pairs: has(args, '10', '20', '4x5') ? 10 : 8 }),
  },
  breakout: { mod: breakout, title: 'Breakout', desc: 'pecahkan semua bata', cmds: ['breakout', 'pecahbata'], html: 'breakout.html', scoreGame: true, parse: () => ({}) },
}

export const GAME_IDS = Object.keys(GAMES)
export const byName = (name) => {
  const n = String(name || '').toLowerCase().trim()
  return GAME_IDS.find((k) => k === n || GAMES[k].cmds.includes(n)) || null
}

for (const k of Object.keys(GAMES)) GAMES[k].id = k
