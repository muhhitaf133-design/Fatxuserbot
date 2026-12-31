// Tampilan console (ANSI) untuk panel Pterodactyl. Lebar 38 kolom agar tidak patah di layar HP.
const W = 38
const COLOR = !process.env.NO_COLOR

// Gradasi cyan -> ungu -> pink
const STOPS = [[0, 240, 255], [150, 100, 255], [255, 70, 190]]
function rgb(t) {
  const x = Math.min(0.999, Math.max(0, t)) * (STOPS.length - 1)
  const i = Math.floor(x)
  return STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * (x - i)))
}
const paint = (s, code) => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : s)
const grad = (s) =>
  COLOR ? [...s].map((ch, i) => (ch === ' ' ? ch : `\x1b[1;38;2;${rgb(i / W).join(';')}m${ch}`)).join('') + '\x1b[0m' : s
const center = (s) => ' '.repeat(Math.max(0, Math.floor((W - [...s].length) / 2))) + s
const line = (l, r) => grad(l + '━'.repeat(W - 2) + r)

// Font 5x5, tiap baris 5 bit
const FONT = {
  A: [14, 17, 31, 17, 17], B: [30, 17, 30, 17, 30], C: [15, 16, 16, 16, 15], D: [30, 17, 17, 17, 30],
  E: [31, 16, 30, 16, 31], F: [31, 16, 30, 16, 16], G: [15, 16, 19, 17, 15], H: [17, 17, 31, 17, 17],
  I: [31, 4, 4, 4, 31], J: [7, 2, 2, 18, 12], K: [17, 18, 28, 18, 17], L: [16, 16, 16, 16, 31],
  M: [17, 27, 21, 17, 17], N: [17, 25, 21, 19, 17], O: [14, 17, 17, 17, 14], P: [30, 17, 30, 16, 16],
  Q: [14, 17, 21, 18, 13], R: [30, 17, 30, 18, 17], S: [15, 16, 14, 1, 30], T: [31, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 14], V: [17, 17, 17, 10, 4], W: [17, 17, 21, 27, 17], X: [17, 10, 4, 10, 17],
  Y: [17, 10, 4, 4, 4], Z: [31, 2, 4, 8, 31],
  0: [14, 19, 21, 25, 14], 1: [4, 12, 4, 4, 14], 2: [30, 1, 14, 16, 31], 3: [30, 1, 14, 1, 30],
  4: [18, 18, 31, 2, 2], 5: [31, 16, 30, 1, 30], 6: [14, 16, 30, 17, 14], 7: [31, 1, 2, 4, 4],
  8: [14, 17, 14, 17, 14], 9: [14, 17, 15, 1, 14],
}
const WIDE = [0, 0, 1, 2, 2, 3, 4, 4] // lebarkan 5 kolom menjadi 8

// Teks besar, maksimal 4 huruf per baris
export function bigText(word) {
  const glyphs = [...word.toUpperCase()].map((ch) => FONT[ch]).filter(Boolean)
  return [0, 1, 2, 3, 4].map((y) => glyphs.map((g) => WIDE.map((x) => (g[y] & (16 >> x) ? '█' : ' ')).join('')).join('  '))
}

const header = () => [line('┏', '┓'), '', grad(center('✦  f a t x u s e r b o t  ✦')), '']

export function startupBanner(info = []) {
  const rows = info.map(([k, v]) => `  ${paint('▸', '96')} ${paint(k.padEnd(9), '90')} ${paint(String(v).slice(0, 22), '1;97')}`)
  console.log(['', ...header(), line('┣', '┫'), ...rows, line('┗', '┛'), ''].join('\n'))
}

export function pairingBanner(code, number) {
  const parts = String(code).replace(/[^A-Za-z0-9]/g, '').toUpperCase().match(/.{1,4}/g) || []
  const big = parts.flatMap((p, i) => [...(i ? [grad(center('▬▬▬▬▬▬'))] : []), ...bigText(p).map((r) => grad(center(r)))])
  console.log(
    [
      '',
      ...header(),
      paint(center('KODE PAIRING'), '1;93'),
      '',
      ...big,
      '',
      paint(center(parts.join('-')), '1;97'),
      paint(center(`untuk +${number}`), '90'),
      line('┣', '┫'),
      '  WhatsApp > Perangkat tertaut',
      '  > Tautkan perangkat',
      '  > Tautkan dengan nomor telepon',
      paint('  Berlaku ±2 menit', '93'),
      line('┗', '┛'),
      '',
    ].join('\n'),
  )
}

export function connectedBanner(info = []) {
  const rows = info.map(([k, v]) => `  ${paint('▸', '92')} ${paint(k.padEnd(9), '90')} ${paint(String(v).slice(0, 22), '1;97')}`)
  console.log(['', line('┏', '┓'), paint(center('● ONLINE'), '1;92'), ...rows, line('┗', '┛'), ''].join('\n'))
}
