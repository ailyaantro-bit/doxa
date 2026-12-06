# NobarStudio

Nonton bareng dengan satu timeline. Host mengendalikan film, penonton masuk dengan kode.

## Struktur
```
public/            file yang diterima browser
  index.html
  css/             base, auth, catalog, studio
  js/              main, api, auth, catalog, studio, player, timeline, members, chat, utils,
                   profile, dashboard, intro, subtitle
  assets/stickers/ gambar stiker
gas/kode.gs        backend Google Apps Script
lib/proxy.js       penerus request ke Apps Script (membaca .env)
lib/subtitle.js    pengambil berkas subtitle (.srt/.vtt) dengan perlindungan SSRF
api/gas.js, api/sub.js   serverless function untuk Vercel
server.js          server lokal / VPS tanpa dependency
.env               RAHASIA (jangan di-commit)
```

## 1. Pasang Apps Script
1. Cadangkan spreadsheet (File > Buat salinan) bila sudah berisi data.
2. Buka spreadsheet > Extensions > Apps Script, ganti seluruh isi dengan `gas/kode.gs`.
3. Jalankan `setupSheets` sekali. Sheet dan kolom baru ditambahkan (termasuk sheet `Intros` dan kolom
   subtitle); data lama tidak dihapus. Lalu jalankan `authorizeDrive` sekali dan setujui izin Google Drive
   (dipakai untuk menyimpan stiker hasil unggahan di folder "NobarStudio Stickers").
4. Hanya untuk spreadsheet lama: jalankan `repairOldSampleCatalog` untuk mengganti link contoh
   `gtv-videos-bucket` yang sudah mati. Baris film buatan Anda tidak diubah.
5. Project Settings > Script Properties:
   - `PROXY_SECRET`: salin persis dari file `.env`
   - `HOST_INVITE_CODE`: buat kode rahasia Anda sendiri
6. Deploy > Manage deployments > Edit > Version: **New version** > Deploy (URL tetap sama).
   Untuk pemasangan baru: Deploy > New deployment > Web app, Execute as **Me**, access **Anyone**.

Room yang dibuat di versi lama tidak muncul lagi; buat room baru.

## 2. Jalankan website
Butuh Node.js 18 atau lebih baru. Tidak perlu `npm install`.
```
cp .env.example .env     # lewati bila .env sudah ada
node server.js           # buka http://localhost:3000
```

### Online dengan Vercel
Push ke GitHub (`.env` otomatis diabaikan), import di Vercel dengan preset "Other", lalu isi
Environment Variables `GAS_WEBAPP_URL` dan `PROXY_SECRET`, kemudian deploy.

Hosting statis murni (GitHub Pages, atau membuka index.html langsung) **tidak bisa dipakai**,
karena `.env` hanya bisa dirahasiakan kalau ada server.

## Akun Host
- Saat daftar, buka "Saya punya kode undangan Host" dan isi `HOST_INVITE_CODE`, atau
- ubah kolom `role` di sheet `Users` menjadi `host`, lalu login ulang.

## Fitur baru

### Dashboard host (menu **🛠 Dashboard**, hanya akun host)
- **Room**: semua room milik Anda. Aktifkan/nonaktifkan room, atur tampil di daftar, buka room, salin
  undangan. Kelola peserta: **Keluarkan**, **Izinkan lagi**, **Hapus** (peserta bisa masuk lagi dengan kode).
- **Film**: tambah, ubah, hapus, aktif/nonaktif film katalog (termasuk link subtitle). Sheet `Katalog`
  tetap bisa diedit manual.
- **Stiker**: tambah, ubah, hapus, aktif/nonaktif. Unggah **PNG, JPG, GIF** (maks 300 KB; isi file
  diperiksa, bukan hanya namanya) atau isi link gambar https. Unggahan disimpan di Google Drive Anda.
- **Intro**: isi link dan durasi untuk 3 intro (lihat di bawah).

### Intro sebelum film
Urutan tetap: **Menunggu Penonton** (default 1 menit) → **Rating Film** → **Dolby Atmos** → film.
Link (MP4 atau YouTube) dan durasi diatur di Dashboard > Intro. Saat membuat room atau mengganti
tayangan, host mencentang intro yang diinginkan; sebelum film dimulai bisa diubah lewat **Terapkan intro**.
Semua penonton melihat intro pada detik yang sama dengan film (satu timeline). Tombol **⏭ Lewati intro**
tersedia untuk host. Durasi yang diisi adalah panjang tayang: bila berkas lebih panjang akan dipotong,
bila lebih pendek layar menahan frame terakhir. Slider film hanya mengatur posisi di dalam film.

### Subtitle
Isi link `.srt` atau `.vtt` pada film (Dashboard > Film) atau pada link manual. Tombol **CC** menyalakan
dan mematikan, ukuran bisa diubah, dan **📄** memasang berkas subtitle dari perangkat sendiri (hanya untuk
Anda). Berlaku untuk MP4 maupun YouTube. Link diambil lewat server (`/api/sub`) agar tidak terhalang CORS;
alamat jaringan privat ditolak dan ukuran maksimal 1 MB.

### Profil
Menu profil (klik nama di pojok kanan atas) untuk semua user: ganti nama tampilan, **emoticon**, dan password.
Perubahan ikut ke room yang sedang diikuti.

### Parameter URL
| Parameter | Fungsi |
|---|---|
| `?join=NB-XXXXXX` (atau `?room=`) | buka dialog gabung dengan kode terisi |
| `?movie=MOV-01` | buka detail film |
| `?q=kata` | isi pencarian katalog |
| `?page=profile` / `?page=dashboard` | halaman profil / dashboard host |
| `?page=dashboard&tab=rooms\|movies\|stickers\|intros` | tab dashboard |
| `?create=MOV-01` (host) | buka dialog buat room dengan film terpilih (`?create=1` tanpa film) |

Parameter bisa digabung, mis. `?movie=MOV-01&q=sintel`, dan tetap berlaku setelah login. Tombol
kembali/maju browser mengikuti halaman.

## Katalog (sheet `Katalog`)
| Kolom | Isi |
|---|---|
| id | unik, mis. MOV-05 |
| title, category, description | judul, genre, deskripsi |
| imdb_score, year | angka, mis. 7.4 (pakai format angka sesuai lokal spreadsheet) dan 2010 |
| duration | mis. 12:14 |
| poster, backdrop | URL https atau path `assets/...` (backdrop opsional) |
| video_url, video_type | link video; `mp4` atau `youtube` |
| active, featured | TRUE / FALSE (featured = tampil di banner) |
| subtitle_url, subtitle_label | link .srt/.vtt dan nama bahasanya (opsional) |

Skor IMDb diisi manual (data contoh diambil November 2026), tidak diperbarui otomatis.
Perubahan di sheet terlihat setelah sekitar 1 menit.

## Menambah stiker
Cara termudah: Dashboard > Stiker. Cara manual (tanpa dashboard):
1. Taruh gambar (PNG/WEBP/GIF/SVG, disarankan persegi dan di bawah 300 KB) di `public/assets/stickers/`.
2. Tambah baris di sheet `Stickers`:

| sticker_id | name | file | active |
|---|---|---|---|
| STK-009 | Tepuk Tangan | tepuk.png | TRUE |

3. Deploy ulang website bila online.

Chat hanya menyimpan `sticker_id`. Jangan memakai ulang ID lama untuk gambar lain.

## Cara kerja sinkronisasi
- Server menyimpan posisi, status putar, dan waktu perubahan terakhir. Tiap perangkat menghitung
  posisi seharusnya dari jam server.
- Polling tiap 2,5 detik. Selisih kecil dikejar dengan mengubah kecepatan putar (video file),
  selisih lebih dari 1,5 detik membuat pemutar melompat.
- Perintah host sampai ke penonton setelah jeda polling ditambah waktu respons Apps Script.
  Gunakan "Mulai 5 dtk" supaya semua mulai bersamaan.

## Batasan
- Apps Script membatasi eksekusi bersamaan (sekitar 30 per akun), jadi cocok untuk kelompok kecil.
  Uji dulu dengan jumlah penonton sebenarnya. Untuk ratusan penonton, ganti ke server WebSocket.
- Penonton tidak punya tombol kontrol dan server menolak perintah dari mereka. Namun orang yang
  paham DevTools tetap bisa mengubah pemutar di perangkatnya sendiri (tidak memengaruhi orang lain),
  dan penonton yang sudah masuk room bisa melihat link videonya.
- YouTube: iklan bisa membuat penonton tertinggal sementara, dan sebagian video melarang diputar
  di situs lain.
- Format MOV/MKV tidak didukung semua browser. Paling aman MP4 (H.264 + AAC).
- Putar hanya konten yang Anda punya hak untuk menayangkannya.

## Shortcut
F layar penuh, M bisukan. Khusus host: Spasi/K putar-jeda, panah kiri/kanan ±10 detik.
