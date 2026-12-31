# FATX — WhatsApp Userbot (Baileys)

Hanya dua hal yang diisi di `config.js`: **nomor owner** dan **nomor pairing**. Tanpa token, tanpa `.env`, kodenya tidak diacak.

## Jalankan (Pterodactyl / VPS)
1. Upload semua file, ekstrak. Butuh Node.js 20+.
2. Isi `OWNER_NUMBER` (dan `PAIRING_NUMBER` bila beda) di `config.js`.
3. Install: `npm install` — lalu start dengan `node start.js` (di panel: Startup / Main file = `start.js`).
4. Lihat **console**: muncul `KODE PAIRING`. Di WhatsApp: Perangkat tertaut > Tautkan dengan nomor telepon > masukkan kode.
   Kode berlaku ±2 menit; bila lewat, bot otomatis memintakan kode baru.
5. yt-dlp dan ffmpeg diunduh/disiapkan otomatis saat start (butuh internet).

## Pemakaian
- Prefix awal `.` — ganti lewat chat: `.setprefix X !` (bisa huruf, bisa banyak). Contoh: `Xmenu`.
  Lupa prefix? Hapus `data/settings.json` lalu restart.
- `.menu` → dashboard + daftar menu. Tiap kategori punya perintah sendiri: `.fun`, `.kontak`, `.downloader`, `.musik`, `.media`, `.jualan`, `.grup`, `.tools` (atau `.menu<kategori>` seperti `.menuai`, `.menusticker`, `.menuowner`). `.allmenu` = semua fitur dalam satu pesan.
- Foto dashboard: kirim foto dengan caption `.setmenu` (disimpan di `assets/menu.jpg`). `.resetmenu` untuk kembali ke bawaan.
- Mode: `.public` (owner + pengguna/grup yang diberi akses lewat `.addprem` / `.addpremgrup`; semua orang hanya bila `.paidmode off`) / `.self` (hanya akun bot dan owner). Pengaturan ini terpisah untuk tiap bot/jadibot.
- Toko: `.settoko`, `.setbayar`, `.setqris` (kirim foto), `.addproduk`, `.promo`, `.promokan`, `.order`, `.invoice`, `.done`.
- Game (tampil sebagai gambar di chat): lihat bagian *Game di chat* di bawah. `.html <kode>` dan `.gamehtml <nama>` (file HTML lama) tetap ada.
- `.tqto` menampilkan daftar terima kasih (ubah di `lib/defaults.js` bagian `credits`).

## Catatan
- Bot hanya menjalankan pesan berprefix. **Media sekali-lihat yang masuk otomatis disimpan** di folder `rvo/` selama 3 minggu. Lihat daftar: `.rvolist`, buka: `.rvo <ID>` (khusus owner). `.antiviewonce` (kirim salinan ke chat) default mati.
  **Batasan WhatsApp:** bot berjalan sebagai *perangkat tertaut*, dan untuk sebagian pesan sekali-lihat dari WhatsApp resmi terbaru, WhatsApp hanya mengirim stub kosong ke perangkat tertaut (isinya hanya ke HP utama) dan mencatatnya di console (`👁️ Pesan sekali-lihat ... tidak dikirim WhatsApp ke perangkat tertaut`). Untuk pesan sekali-lihat yang dikirim ke perangkat tertaut (termasuk pesan video note/PTV, voice note, atau saat offline/retry), bot otomatis menyimpannya sementara di memori (6 jam) agar `.rvo` tetap bisa membukanya.
- AI (`.ai`) memakai layanan gratis tanpa token (Pollinations); bisa lambat/sibuk sewaktu-waktu.
- Broadcast (`.bcgc`, `.bcpromo`) memakai jeda; jangan berlebihan agar nomor tidak dibatasi WhatsApp.
- Downloader error? Jalankan `.updateytdlp`. yt-dlp disimpan di `bin/` dan diperbarui otomatis tiap 12 jam.
- **Cookies YouTube** (bila muncul "YouTube menolak server bot ini / Sign in to confirm you're not a bot"): IP VPS/panel sering diblokir YouTube. Bot sudah mencoba beberapa client YouTube dan, untuk `.play`, beralih ke SoundCloud. Agar stabil, taruh `cookies.txt` (format Netscape) di folder bot (atau `data/cookies.txt`); otomatis terdeteksi tanpa konfigurasi. Cara ekspor: buka jendela *incognito*, login YouTube dengan akun cadangan (jangan akun utama), buka `youtube.com/robots.txt`, ekspor cookies dengan ekstensi "Get cookies.txt LOCALLY", lalu tutup incognito. Alternatif: isi `tools.proxy` di `lib/defaults.js`.
- TikTok: link pendek (`vt.tiktok.com`) di-resolve sendiri; bila yt-dlp ditolak TikTok, dipakai layanan cadangan tikwm.
- Instagram/YouTube tertentu butuh login: letakkan `cookies.txt` lalu isi `tools.cookies` di `lib/defaults.js`.
- Pengaturan lanjutan (batas ukuran, jeda, dll) ada di `lib/defaults.js`.

## Game di chat (gambar langsung)
WhatsApp tidak bisa menjalankan HTML/JavaScript di dalam chat. Game dimainkan lewat pesan: tiap perintah diproses engine milik sesi pengguna, lalu bot mengirim **gambar terbaru** (dirender Chromium/Puppeteer).

Mulai: `.catur [bot|2p] [mudah|sedang|sulit] [putih|hitam|acak]`, `.flappy`, `.snake`, `.2048`, `.xo [bot|2p] [santai|sulit]`, `.memory [10]`, `.breakout`.
Kendali: `.mv e2e4` / `.mv 5` / `.buka 3 7`, `.atas .bawah .kiri .kanan [n]`, `.g wasd`, `.flap [f..f.]`, `.luncur`, `.pos 0-100`, `.tunggu`, `.undo`.
Sesi: `.greset`, `.gskor`, `.gstop`, `.gabung` (pemain kedua), `.gtop` (rekor), `.gcek` (owner: diagnosa renderer).
Satu sesi per pengguna per chat; sesi idle 20 menit dibuang otomatis. Game real-time (Snake/Flappy/Breakout) berjalan per langkah.

### Renderer (ringan secara bawaan)
- Bawaan: **sharp** (SVG -> PNG), butuh disk/RAM minimal, tanpa Chromium. Total proyek sekitar 600-800 MB termasuk node_modules.
- Opsional Chromium/Puppeteer: `npm i puppeteer-core`, pasang chromium sistem (`apt install chromium`) atau set `FATX_CHROMIUM_PATH`, lalu `FATX_GAME_RENDERER=auto`. Bila Chromium gagal, otomatis kembali ke sharp, lalu teks.
- Env: `FATX_GAME_RENDERER=sharp|auto|chromium|text`, `FATX_GAME_SCALE=1.5` (1 = lebih kecil), `FATX_GAME_IDLE_MS=30000`, `FATX_GAME_MAX_SESSIONS=80`.
- `.gcek` (owner) menampilkan renderer yang aktif dan RAM.

## Proteksi source JavaScript

Balas dokumen `.js`, `.mjs`, atau `.cjs`, lalu gunakan:

- `.encrypt` — obfuscate kode tanpa password; nama dan ekstensi file keluaran tetap sama.
- `.obfuscate` — obfuscate kode dan menambahkan penanda `.obf` pada nama file keluaran.

Batas unduhan fitur ini adalah 300 MiB. File yang dihasilkan tetap berupa JavaScript dan tidak memerlukan dekripsi/password untuk dijalankan. Fitur ini adalah **obfuscation, bukan enkripsi kriptografis**: ia mempersulit pembacaan, tetapi tidak menjamin source tidak dapat direkonstruksi. Simpan source asli dan uji hasilnya sebelum dipakai di produksi. Hanya JavaScript yang didukung saat ini; file binary/native tidak diproses oleh perintah ini.

## Flutter APK Builder (Pterodactyl)

FATX dapat menjalankan build Flutter **di container Pterodactyl yang sama**. Ini tidak memakai GitHub Actions. Container harus memiliki Flutter SDK stable, Android SDK command-line tools, platform-tools, Android platform/build-tools, JDK yang didukung Flutter, serta lisensi Android yang sudah diterima.

Perintah:
- `.flutterdoctor` — diagnosa Flutter, Dart, Java, dan Android toolchain.
- `.flutterversion` — versi Flutter terpasang.
- `.flutterupdate` — pindah ke channel stable dan memperbarui Flutter SDK.
- `.flutterbuild debug` — balas ZIP project Flutter untuk menghasilkan APK debug.
- `.flutterbuild release` — balas ZIP project Flutter untuk menghasilkan APK release.
- `.flutterclean` — balas ZIP project untuk membersihkan cache dan mengirim ZIP project hasil clean.

Batas ZIP masuk 300 MiB; batas hasil ekstraksi 1.5 GiB, maksimal 20.000 entri, dan build maksimal 30 menit. FATX menolak path traversal, symbolic link, dan arsip dengan indikasi ZIP bomb. Build berjalan satu per satu untuk mengurangi risiko kehabisan RAM/CPU. Folder `.git`, `node_modules`, `.dart_tool`, `build`, dan `.gradle` tidak diekstrak dari ZIP.

### Setup Pterodactyl
1. Gunakan egg/container Linux yang menyediakan `bash`, `curl`, `git`, `unzip` (opsional), `python3`, `zip`, dan JDK yang kompatibel.
2. Pasang Flutter SDK stable ke direktori yang persisten dan tambahkan `flutter/bin` ke `PATH`.
3. Pasang Android SDK command-line tools. Atur `ANDROID_HOME` (atau `ANDROID_SDK_ROOT`) dan tambahkan `$ANDROID_HOME/platform-tools` serta `$ANDROID_HOME/cmdline-tools/latest/bin` ke `PATH`.
4. Pasang Android platform dan build-tools yang dibutuhkan project. Jalankan `sdkmanager --licenses` dan terima lisensi.
5. Restart container, lalu jalankan `.flutterdoctor` dari WhatsApp. Pastikan bagian Flutter dan Android toolchain terdeteksi sebelum build.

Contoh environment variables Pterodactyl:
- `FLUTTER_BIN=/home/container/flutter/bin/flutter` (opsional; default `flutter` dari PATH)
- `ANDROID_HOME=/home/container/android-sdk`
- `ANDROID_SDK_ROOT=/home/container/android-sdk`
- `JAVA_HOME=/path/ke/jdk`

Kebutuhan resource bergantung project dan plugin. Untuk pengalaman lebih lancar, sediakan setidaknya 4 GB RAM dan ruang disk kosong 15–20 GB; project besar dapat membutuhkan lebih. Build pertama lebih lama karena Gradle dan dependency perlu diunduh. Jangan restart server saat build berjalan.

**Keamanan:** hanya build ZIP dari sumber yang dipercaya. Proses Gradle/plugin project dapat menjalankan kode build milik project di container bot yang sama. FATX tidak menjalankan APK hasil build; ia hanya mengirim file APK yang dihasilkan. Keberhasilan build tetap bergantung pada kompatibilitas project dengan versi Flutter/Android Gradle Plugin/Kotlin yang digunakan.
