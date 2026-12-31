// ============================================================================
//  FATX - Pengaturan bawaan (internal)
//  Ubah nilai di bawah sesuai kebutuhan, lalu jalankan ulang bot.
//
//  Sebagian pengaturan (prefix, mode, toggle fitur) juga bisa diubah lewat chat
//  dan disimpan otomatis di data/settings.json. Nilai di file itu menang atas
//  nilai di sini. Hapus data/settings.json untuk kembali ke nilai awal.
// ============================================================================

export default {
  // ---------------------------------------------------------------- Identitas
  bot: {
    name: 'FATX',
    version: '1.0.5',
    developer: 'ᯓ𝑭𝒂𝒕𝒛𝒓𝒆𝒂𝒍 (⩇⩇:⩇⩇)',
    developerLink: 't.me/fatzreal',
    footer: 'FATX • Founder & Developer: ᯓ𝑭𝒂𝒕𝒛𝒓𝒆𝒂𝒍 (⩇⩇:⩇⩇) <> t.me/fatzreal',
    timezone: 'Asia/Makassar',
  },

  sessionDir: 'session',
  dataDir: 'data',
  // Folder aset gambar. Taruh foto menu di assets/menu.jpg (atau kirim foto lalu
  // ketik .setmenu). Foto QRIS taruh di assets/qris.jpg (atau .setqris).
  assetsDir: 'assets',

  // ------------------------------------------------------------------ Prefix
  // Prefix awal. Bisa lebih dari satu dan boleh huruf, contoh: ['.', 'X', '!'].
  // Pengguna bisa mengubahnya lewat chat dengan perintah: .setprefix X ! #
  prefix: ['.'],

  // ------------------------------------------------------------------- Mode
  // 'global' = semua orang bisa memakai bot
  // 'pribadi' = hanya owner / akun sendiri yang bisa memakai bot
  // Ubah lewat chat: .mode global  atau  .mode pribadi
  mode: 'global',

  // ---------------------------------------------------------------- Perilaku
  // Semua nilai ini bisa diubah lewat perintah owner (lihat .settings)
  behavior: {
    deviceProfile: 'android', // 'android' (Browsers.android('14')), 'ipad', 'tablet', 'chrome'
    autoRead: false, // tandai pesan masuk sebagai dibaca
    autoTyping: true, // tampilkan "sedang mengetik" saat memproses perintah
    alwaysOnline: false, // status online terus (berlaku setelah restart)
    antiCall: false, // tolak panggilan masuk otomatis
    antiCrash: false, // blokir / hapus pesan crash (virtex/bug WA)
    antiViewOnce: false, // salin foto/video/audio sekali-lihat yang Anda terima
    viewOnceTarget: 'self', // 'self' = chat bot sendiri, 'chat' = chat asal, 'owner' = chat pribadi owner
    paidMode: true, // wajib terdaftar di database berbayar (awalan 62) untuk memakai bot
  },

  // ------------------------------------------------------------------ Batas
  limits: {
    cooldownMs: 3000, // jeda antar perintah per pengguna (owner bebas)
    maxFileMB: 80, // batas ukuran file download yang dikirim
    maxItems: 5, // maksimal item untuk postingan carousel / multi media
    maxDurationMin: 15, // batas durasi lagu untuk .play (menit)
    concurrent: 2, // jumlah download yang diproses bersamaan
    downloadTimeoutMs: 240000,
  },

  // ---------------------------------------------------------- Alat eksternal
  tools: {
    ytdlp: 'yt-dlp', // path ke yt-dlp
    ffmpeg: 'ffmpeg', // path ke ffmpeg
    cookies: '', // path cookies.txt (opsional, membantu IG/YouTube yang butuh login)
    proxy: '', // contoh: http://127.0.0.1:8080 (opsional)
  },

  // ----------------------------------------------------------------- Sticker
  sticker: { pack: 'FATX', author: 'Bot', quality: 60 },

  // ------------------------------------------------------------------- Pesan
  messages: {
    ownerOnly: '👑 Perintah ini khusus owner.',
    groupOnly: '👥 Perintah ini hanya bisa dipakai di grup.',
    privateOnly: '💬 Perintah ini hanya bisa dipakai di chat pribadi.',
    adminOnly: '🛡️ Perintah ini khusus admin grup.',
    botAdminOnly: '🤖 Jadikan bot sebagai admin grup dulu.',
    error: '❌ Terjadi kesalahan saat menjalankan perintah.',
    antiCall: '📵 Maaf, panggilan tidak diterima. Silakan kirim pesan teks.',
    welcome: '👋 Selamat datang @user di *@group*!',
    bye: '👋 @user telah meninggalkan *@group*.',
  },

  // ------------------------------------------------------------------ Jualan
  sales: {
    storeName: 'Toko FATX',
    tagline: 'Murah, cepat, terpercaya',
    contact: '', // diisi otomatis dari nomor owner
    hours: '08.00 - 22.00 WITA',
    address: '',
    website: '',
    currency: 'Rp',
    payment: [], // atur lewat chat: .setbayar DANA|0812xxx|a.n. Nama
    note: 'Setelah transfer, kirim bukti pembayaran ke admin untuk konfirmasi.',
    broadcastDelayMs: 6000, // jeda antar grup saat .bcpromo (jangan terlalu cepat)
    maxBroadcast: 30, // maksimal grup per sekali kirim
  },

  // -------------------------------------------------------------------- Menu
  menu: {
    dashboard: true, // kirim gambar dashboard saat .menu (memakai foto owner)
    visualFile: true, // kirim file kartu visual 1 TB saat .menu
    audio: true, // kirim audio sambutan saat .menu
    showAliases: true, // tampilkan alias perintah di daftar menu
  },

  // ------------------------------------------------------------- Backup GitHub
  github: {
    enabled: true, // aktifkan backup database otomatis ke GitHub setiap 1 jam
    token: '', // isi token GitHub (Contents: Read & Write) lewat config.js / .setgithub
    repo: '', // format: owner/nama_repo (contoh: muhhitaf/fatx-database)
    branch: 'main',
    basePath: 'database',
    intervalMs: 60 * 60 * 1000, // 1 jam
    autoRestoreOnBoot: true, // pulihkan file database yang hilang saat startup
  },

  // --------------------------------------------------------------- Urutan menu
  menuOrder: ['Info', 'Mata Uang', 'Jadibot', 'Downloader', 'Musik', 'Sticker', 'Media', 'AI', 'Jualan', 'Grup', 'Kontak', 'Tools', 'Flutter Builder', 'Reverse Engineering', 'Game', 'Fun', 'Owner'],

  // ------------------------------------------------------------------- TQ TO
  // Tampil di perintah .tqto. Silakan tambah / ubah sesuai kebutuhan.
  credits: [
    { name: 'Allah SWT', role: 'Segala kemudahan' },
    { name: 'Orang tua', role: 'Doa dan dukungan' },
    { name: 'ᯓ𝑭𝒂𝒕𝒛𝒓𝒆𝒂𝒍 (⩇⩇:⩇⩇) <> t.me/fatzreal', role: 'Founder & Developer FATX' },
    { name: 'Owner FATX', role: 'Pemilik bot' },
    { name: 'WhiskeySockets / Baileys', role: 'Library WhatsApp Web API' },
    { name: 'yt-dlp', role: 'Mesin downloader' },
    { name: 'FFmpeg', role: 'Pengolah audio & video' },
    { name: 'wa-sticker-formatter', role: 'Pembuat sticker' },
    { name: 'Tesseract.js', role: 'OCR' },
    { name: 'Semua pengguna FATX', role: 'Terima kasih sudah memakai' },
  ],
}
