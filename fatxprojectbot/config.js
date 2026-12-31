// ============================================================
//  FATX - Konfigurasi
//  Hanya dua hal yang perlu diisi. Tanpa token, tanpa .env.
//  Semua pengaturan lain diatur lewat chat (.menu > Owner / Jualan).
// ============================================================

// Nomor owner: format internasional, tanpa tanda +  (contoh: 6281234567890)
export const OWNER_NUMBER = '6282343867054'

// Nomor akun WhatsApp yang akan dihubungkan lewat kode pairing.
// Kosongkan jika sama dengan nomor owner.
export const PAIRING_NUMBER = '6282343867054'

// Kode pairing kustom: tepat 8 huruf/angka (A-Z, 0-9). Kosongkan untuk kode acak dari WhatsApp.
export const PAIRING_CODE = 'FATXAMAI'

// Token bot Telegram dari @BotFather (bisa juga lewat env TELEGRAM_TOKEN).
export const TELEGRAM_TOKEN = '9261783679:AAEzHlAkuOlxryuU-_4CiTgGCCKxWLUC_VU'

// Cadangan database ke GitHub tiap 1 jam (opsional, bisa juga lewat .setgithub / /setgithub).
export const GITHUB_TOKEN = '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'
export const GITHUB_REPO = 'muhhitaf133-design/fatxuserbot_database' // contoh: 'muhhitaf/fatx-database'
export const GITHUB_BRANCH = 'main'

import defaults from './lib/defaults.js'
import { DEVELOPER_TG } from './lib/brand.js'

export default {
  ...defaults,
  owner: [{ number: OWNER_NUMBER, name: 'Owner' }],
  pairingNumber: PAIRING_NUMBER || OWNER_NUMBER,
  pairingCode: PAIRING_CODE,
  telegram: {
    token: process.env.TELEGRAM_TOKEN || TELEGRAM_TOKEN,
    developerId: DEVELOPER_TG,
  },
  github: {
    ...defaults.github,
    token: process.env.GITHUB_TOKEN || GITHUB_TOKEN,
    repo: process.env.GITHUB_REPO || GITHUB_REPO,
    branch: process.env.GITHUB_BRANCH || GITHUB_BRANCH,
  },
  sales: { ...defaults.sales, contact: OWNER_NUMBER },
}
