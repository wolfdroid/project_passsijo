# Rencana Kerja BIONS Mobile (MVP)

Versi 1.4 · 18 Des 2026 · Status: **Tahap 0–21 selesai di kode dan masuk lewat PR #31; Tahap 22 (uji di HP) menunggu pemilik**

## 1. Tujuan

Dokumen ini adalah urutan kerja lengkap untuk menyelesaikan aplikasi BIONS Mobile (Expo + React Native) sampai siap demo. Setiap tahap mengacu ke dua sumber:

- **Aturan:** `project_passsijo_v2-mobile/docs/mobile/FRONTEND-GUIDE.md` (selanjutnya "guide").
- **Tampilan:** `BIONS-Mobile-v1-retouched-v2.figcraft` (selanjutnya "desain"). Kode frame (H1, I5, S8c, …) hanya dipakai di dokumen ini, **tidak** di nama file atau komponen (guide §17.3).

**Aturan konflik:** bila desain dan guide berbeda, **guide yang diikuti** ("ikut guide semua"). Konflik yang sudah diketahui ada di §4.

## 2. Ruang lingkup

| Masuk MVP (guide §1.1) | Ditunda |
| --- | --- |
| Login + kode perangkat baru, Beranda, Detail saham, Order beli, Tinjau, Kirim, Status/Detail order + batal, Daftar order, Pasar + Pantauan, Portofolio, Logout | Jual (I12a–c), Dana virtual (I17–I17c), Riset (06), Komunitas (07), onboarding (A3–A5), Dokumen (A7), Bantuan (A8), Pengaturan (A9), push, usulan X1 |

Tab aktif hanya **Beranda** dan **Investasi** (guide §6.1). Riset, Komunitas, dan Profil disembunyikan.

## 3. Prasyarat sebelum setiap sesi kerja

1. Jalankan backend dari `main`. Tinjau order memakai `GET /orders/estimate`, sama dengan web.
   ```
   cd backend
   npm run dev
   npm run worker   # di terminal lain; tanpa worker tidak ada fill/settle
   ```
2. Cek IP laptop dengan `ipconfig`. Bila berubah (pindah Wi-Fi), ubah `EXPO_PUBLIC_API_BASE_URL` di `mobile/bions-mobile/.env`.
3. Jalankan Metro dengan cache bersih:
   ```
   cd mobile/bions-mobile
   $env:REACT_NATIVE_PACKAGER_HOSTNAME="<IP laptop>"; npx expo start --clear
   ```
4. Uji koneksi dari HP: buka `http://<IP laptop>:3000/api/v1/market/sessions/today` di browser HP. Harus muncul JSON `AUTH_REQUIRED`.
5. Akun demo: `sim.budi` (punya order berbagai status), `sim.rina` (tanpa order, untuk state kosong).

## 4. Konflik desain vs guide (sudah diputuskan: ikut guide)

> **Pembaruan 17 Des 2026:** pemilik meminta semua bagian desain muncul di mobile. Baris Riset, Dana/Dokumen,
> Jual, "Mulai run baru", dan tab Profil di tabel ini **dibuka kembali** dan dijadwalkan di Fase 2 (Tahap 13–20).
> Persen harian di daftar dan kartu indeks tetap mengikuti guide sampai pemilik memutuskan lain (lihat §9).
> **Pembaruan 22 Des 2026:** pemilik menyetujui persen harian di daftar Pasar. Kartu indeks tetap tidak ditampilkan.

| Desain | Guide | Yang dibangun |
| --- | --- | --- |
| Persen harian di Beranda, Pasar, Pantauan (I1, I2, H1) | Hanya di Detail saham (§13.5) | Pasar (Semua saham dan Pantauan saya): persen harian tampil sejak 22 Des 2026 (disetujui pemilik), dari hari bursa terakhir, jadi tetap ada saat libur atau sebelum harga pertama. Disembunyikan bila harga basi saat order sedang dicocokkan. Beranda tetap tanpa persen. |
| Kartu indeks di Pasar (I1) | Indeks boleh tampil dengan tanda basi (§2.1) | **Tidak ditampilkan** (keputusan sebelumnya). |
| Kartu Riset dan pintasan Dana/Dokumen di Beranda (H1b) | Riset dan Dana ditunda | Tidak ada kartu Riset. Pintasan Dana/Dokumen memberi pesan "segera hadir". |
| Tombol Jual di Detail saham dan Portofolio (I3, I11) | Jual ditunda | Hanya tombol Beli. Di Portofolio pakai "Lihat saham". |
| Beli/Jual nonaktif saat saham dihentikan (S5) | MB-D13 masih terbuka | Beli tidak diblokir; hanya pemberitahuan. Server yang menolak. |
| "Mulai run baru" di Portofolio (I11) | Tidak ada di scope MVP | Tidak dibangun. |
| Profil sebagai tab (A6) | Tab Profil disembunyikan | Logout lewat menu avatar di Beranda (sudah ada). |

## 5. Status saat ini

| Tahap | Isi | Frame | Status |
| --- | --- | --- | --- |
| 0 | Setup, tema, `apiClient`, auth, Login, kode perangkat, Logout | A1, A2 | Selesai. Logout belum dites di HP. |
| 1 | Beranda | H1, H1b | Selesai; kartu saldo dan Pantauan **perlu dirapikan** (Tahap 11). |
| 2 | Detail saham + lembar aturan + simpan ke Pantauan | I3, I3b, I3c, I4a–c | Selesai; lembar "pilih daftar" (I4b) perlu dicek (Tahap 8). |
| 3 | Form order beli | I5, I5b, S6 | Selesai, belum dites di HP. |
| 4 | Tinjau | I7, I7b | Selesai, belum dites di HP. |
| 5 | Kirim + hasil + pemulihan | I8, I9, S7, S8a, S8b | Selesai, belum dites di HP. |
| 6 | Detail order + batal sisa | I13, I13b, I13c | Selesai (17 Des), belum dites di HP dan belum dites ke backend asli. |
| 7 | Tab Investasi: Daftar order | I14, S9 | Selesai (17 Des), belum dites di HP. |
| 8 | Tab Investasi: Pasar + Pantauan | I1, I2, S3, S10 | Selesai (17 Des), belum dites di HP. Lembar "pilih daftar" (I4b) belum: bintang menyimpan ke pantauan pertama. |
| 9 | Tab Investasi: Portofolio | I11 | Selesai (17 Des), belum dites di HP. |
| 10 | Notifikasi | H2 | Selesai (17 Des), belum dites di HP dan belum dites ke backend asli. Tautan yang dibuka: /orders/{id}, /orders, /portfolio, /home; lainnya hanya ditandai dibaca. |
| 11 | Merapikan Beranda | H1, S1, S2, S11, R1, R3 | Selesai (17 Des), belum dites di HP. Lembar S11 menggantikan Alert; angka uang mengecil bila tidak muat; Beranda menampilkan maks. 5 saham pantauan. |
| 12 | State, aksesibilitas, responsif | S1–S11, R1–R3, 09b | Selesai (17 Des), belum dites di HP. Pemberitahuan basi/offline seragam (S4); tinggi tetap diganti minHeight agar teks 115–150% tidak terpotong; segmen periode diberi area tekan 48. |
| 13 | Lima tab + Profil | A6, bilah tab | Selesai (17 Des), belum dites di HP. Riset dan Komunitas berisi "segera hadir" sampai Tahap 16–17; Dana virtual, Dokumen, Pengaturan, Persetujuan, Bantuan di Profil masih "segera hadir". Keluar pindah ke Profil dengan konfirmasi. |
| 14 | Order jual | I5 (segmen Jual), I12a–c | Selesai (17 Des), belum dites di HP dan belum dites ke backend asli. Form beli/jual digabung (route `OrderForm`); jual dibatasi saham yang sudah settle (`sellableQuantity`). Tombol Jual muncul di Detail saham hanya bila punya posisi, dan di setiap baris Portofolio. |
| 15 | Dana virtual | I17, I17b, I17c | Selesai (17 Des), belum dites di HP dan belum dites ke backend asli. Tambah/tarik dana dengan satu Idempotency-Key per niat (cek `GET /requests/{key}` bila hasil belum pasti); riwayat 5 transfer terakhir di bawah form. Dibuka dari pintasan Beranda dan menu Profil. "Mulai run baru" belum dibuat (keputusan pemilik). |
| 16 | Riset | L1, L2, H1 (Riset terbaru) | Selesai (17 Des), belum dites di HP dan belum dites ke backend asli. Isi riset hanya ada di PDF (lihat §10); PDF diunduh dengan token, dicek SHA-256, lalu dibuka lewat lembar bagikan/buka HP. Trading idea disembunyikan (keputusan pemilik). |
| 17 | Komunitas | C1, C2, C2b/c, C3/C3b, C4 | Selesai (18 Des), belum dites di HP dan belum dites ke backend asli. Feed Terbaru/Diikuti, detail + balasan, tulis postingan/balasan (1.000 karakter, pengungkapan kepentingan wajib), suka, laporkan, Ikuti (endpoint ternyata ada), profil komunitas (handle) dibuat saat pertama menulis/menyukai/mengikuti. |
| 18 | Dokumen | A7 | Selesai (18 Des), belum dites di HP dan belum dites ke backend asli. Filter jenis, status Menunggu/Siap, unduh PDF dicek SHA-256, tombol "Minta laporan <bulan lalu>", dokumen Menunggu dicek ulang tiap 5 detik (maks. 12 kali). |
| 19 | Bantuan, Pengaturan, Perangkat, Persetujuan | A8, A9 | Selesai (18 Des), belum dites di HP dan belum dites ke backend asli. Kasus bantuan + pesan; sembunyikan saldo disimpan di server (`/me/preferences`), saklar notifikasi per kategori, cabut perangkat, persetujuan opsional. |
| 20 | Onboarding | A3, A4, A5 + Daftar | Selesai (18 Des), belum dites di HP dan belum dites ke backend asli. Daftar akun dari Login; persetujuan → profil risiko satu pertanyaan per layar → akun simulasi siap (Idempotency-Key). Dibuka dari Beranda/Profil bila belum punya akun. |
| 21 | Tes dan catatan | — | Selesai (18 Des) kecuali commit. 102 tes `node:test` di `tests/` (`npm test`), tanpa `jest-expo`; `expo` diperbarui ke 58.1.4; `expo-doctor` 20/20. Commit masuk lewat PR #31. |
| 22 | Uji alur penuh | — | Belum. Daftar uji ada di `docs/UJI-ALUR.md`; butuh HP + backend + worker jalan. |
| 23 | Tampilan selaras dengan web, dua bahasa, tema terang/gelap | Halaman nasabah di web | Selesai (23 Des), belum dites di HP dan belum dites ke backend asli. Sudah dibandingkan dengan web di browser memakai server tiruan. |
| 24 | Lima kekurangan dibanding web: isi postingan, balasan, pembaruan order, daftar pantauan, tombol mata password | Halaman nasabah di web | Selesai (23 Des), belum dites di HP dan belum dites ke backend asli. Sudah dicek di browser memakai server tiruan. |
| 25 | Halaman profil komunitas | Halaman profil di web | Selesai (23 Des), belum dites di HP dan belum dites ke backend asli. Sudah dicek di browser memakai server tiruan. |
| 26 | Merapikan susunan tampilan | Semua layar | Selesai (23 Des), belum dites di HP. Sudah dicek di browser. |
| 27 | Firebase sebagai backend sementara di mode dev | — | Selesai (23 Des). Data contoh, aturan, dan pembacaan sudah dicek ke proyek Firebase asli. |
| 28 | Fungsi dari materi guide yang belum ada di app | Guide §12.8 | Selesai (23 Des) kecuali peta, belum dites di HP dan unggah gambar belum dites ke backend asli. Sudah dicek di browser memakai server tiruan. |
| 29 | Tes layar dan konfigurasi build | Guide S7.02–S7.05 | Selesai (23 Des). APK `preview` pertama dibuat 28 Des di akun Expo pemilik; terpasang dan terbuka di emulator, belum dicoba di HP (`docs/BUILD.md`). |

## 6. Tahapan berikutnya

Kerjakan berurutan. **Satu tahap selesai penuh sebelum lanjut** (guide §17.1). Setiap tahap ditutup dengan Definition of Done (§7).

### Tahap 6 — Detail order dan batal

**Frame:** I13 Detail order, I13b Konfirmasi batal sisa, I13c Pembatalan diproses, S8c Hasil dipastikan.
**Endpoint:** `GET /orders/{orderId}`, `POST /orders/{orderId}/cancel` + `Idempotency-Key`, `GET /requests/{key}?operation=CANCEL_ORDER`.

1. Buat layar Detail order (stack, header dengan tombol kembali, bilah tab tersembunyi).
2. Tampilkan: badge status (ikon + teks), sisi dan kode saham, nomor order dan waktu kirim, progres "X dari Y lot terisi", keterangan sisa lot, baris rincian (harga limit, nilai, dana ditahan, biaya per fill bila ada), dan riwayat peristiwa.
3. Tampilkan catatan settle: "Saham terisi baru bisa dijual setelah settle (T+2)."
4. Tampilkan tombol "Batalkan sisa" **hanya** untuk status terbuka (QUEUED, PENDING_ACK, WORKING, PARTIALLY_FILLED). UNKNOWN tidak bisa dibatalkan (§13.2).
5. Saat ditekan, buka lembar konfirmasi (I13b) dengan teks lot yang tidak ikut batal.
6. Kirim batal dengan `expectedVersion` dan key baru per niat batal; simpan key sebelum kirim (§12.1).
7. Setelah dikirim, tampilkan pemberitahuan "diproses" (I13c). **Jangan** menulis "dibatalkan" dan **jangan** melepas dana di layar sebelum server mengonfirmasi. Muat ulang order dari server.
8. Tangani `ORDER_NOT_CANCELABLE` dan `VERSION_CONFLICT`: tampilkan pesan, lalu muat ulang order.
9. Sambungkan tombol "Lihat detail order" di layar Hasil, dan baris "Order terbuka" di Beranda, ke layar ini.

**Hasil:** dari Hasil order dan Beranda, pengguna bisa membuka detail order dan membatalkan sisa.

### Tahap 7 — Tab Investasi: Daftar order

**Frame:** I14 Daftar order, S9 Order kosong.
**Endpoint:** `GET /orders?accountId=…&paperRunId=…` (berpaginasi).

1. Ganti isi sementara `InvestScreen` dengan tab atas **Pasar · Portofolio · Order**.
   > Gunakan kontrol segmen buatan sendiri. `@react-navigation/material-top-tabs` adalah dependensi baru dan **harus ditanyakan dulu**.
2. Buat daftar order dengan `FlatList` + `keyExtractor` stabil. Satu baris: sisi + kode, "N lot, limit X", keterangan isian/settle, waktu, badge status (ikon + teks).
3. Bedakan "Terisi" dan "Sudah settle <tanggal>" (I14).
4. Tambah filter status (chip "Semua") sebagai parameter route (guide §7.1).
5. Tampilkan state kosong S9 dengan arahan ke aksi.
6. Ketuk baris → Detail order (Tahap 6).
7. Pintasan "Order saya" di Beranda membuka tab Investasi → Order.

**Uji:** `sim.budi` (7 order beragam status) dan `sim.rina` (kosong).

### Tahap 8 — Tab Investasi: Pasar dan Pantauan

**Frame:** I1 Pasar, I2 Pantauan, I4a–c (simpan ke Pantauan), S3 Pasar gagal, S10 Pantauan kosong.
**Endpoint:** `GET /instruments`, `GET /instruments/{id}/quote` per baris, `GET/POST/DELETE /watchlists…`.

1. Buat sub-tab "Semua saham" dan "Pantauan saya".
2. Daftar saham: kode, nama, harga terakhir, dan persen harian (disetujui pemilik 22 Des 2026, §4).
3. Kotak cari kode atau nama saham: "Semua saham" dicari di server (`GET /instruments?q=`), Pantauan disaring di app.
4. Tambah navigasi "Sebelumnya / Berikutnya" bila `/instruments` berpaginasi.
5. Pantauan saya: daftar dari `/watchlists`, bintang terisi.
6. Cek alur simpan di Detail saham: desain memakai lembar "pilih daftar" (I4b), lalu konfirmasi "Ditambahkan ke Pantauan utama" setelah server menjawab (I4c). Sesuaikan bila implementasi sekarang langsung menyimpan.
7. State gagal (S3): pesan + kode rujukan + Coba lagi, **bukan** daftar kosong. State kosong (S10): arahan "Ketuk bintang di halaman saham".
8. Pintasan "Jelajahi pasar" di Beranda membuka tab Investasi → Pasar.

### Tahap 9 — Tab Investasi: Portofolio

**Frame:** I11 Portofolio.
**Endpoint:** `GET /accounts/{id}/positions`, `/performance`, `/cash`.

1. Kartu Total ekuitas + laba/rugi nominal run ini. Imbal hasil (%) dari `returnPercent` server; bila null → **"Belum tersedia"**, bukan 0% (§13.6).
2. Keterangan rumus ekuitas: "Kas + nilai saham + piutang jual − utang beli belum settle".
3. Daftar posisi: kode, "N lot, bisa dijual M lot", rata-rata harga, nilai, harga terakhir, tombol "Lihat saham". Tanpa tombol Jual.
4. Catatan settle T+2, 08.00 WIB.
5. Kas dan daya beli ditampilkan terpisah.
6. Ketuk ringkasan saldo di Beranda → Portofolio.
7. State kosong: belum punya saham.

### Tahap 10 — Notifikasi (opsional, perlu keputusan)

**Frame:** H2 Notifikasi. **Endpoint:** `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all`.

Tidak tercantum di MVP guide, tapi endpoint ada dan lonceng di Beranda sudah menampilkan jumlah belum dibaca. Bila disetujui:

1. Daftar notifikasi; yang belum dibaca diberi latar + teks tebal.
2. Membuka notifikasi menandai dibaca dan memuat ulang targetnya dari server (mis. Detail order).
3. Catatan bawah: notifikasi order di HP diatur di Pengaturan (mode Firebase), atau "belum tersedia" (backend BIONS).

Bila tidak disetujui: lonceng tetap memberi pesan "segera hadir".

### Tahap 11 — Merapikan Beranda

**Frame:** H1, H1b, S1, S2, S11, R1, R3.

1. Kartu saldo: Total ekuitas, laba bersih run (imbal hasil % ada di Portofolio), Daya beli dan Nilai saham terpisah, "Per <tanggal>, <jam> WIB" (12, tealSoft). Padding 16, gap 8.
2. Pantauan: baris tinggi 68, tanpa persen, catatan "Harga sintetis per <jam>. Bukan harga bursa."
3. Bagian Order terbuka (baris → Detail order).
4. S1 Memuat: kerangka + "Memuat saldo"; label Simulasi tetap tampil.
5. S2 Saldo gagal: **jangan pernah tampil Rp0**; kode rujukan + Coba lagi.
6. S11: ikon info di label Simulasi membuka lembar "Apa itu mode simulasi?" dari layar mana pun.

### Tahap 12 — State, aksesibilitas, dan responsif lintas layar

**Frame:** S1–S11, R1–R3, 09b (teks 115%). **Guide:** §5.3, §10.2.

Untuk **setiap** layar data, periksa dan perbaiki:

1. Empat state berurutan: Memuat (kerangka) → Gagal (pesan + Coba lagi) → Kosong → Sukses, ditambah **basi** ("per <jam>", data lama tetap tampil).
2. S4 Offline/basi: data lama tetap tampil dengan label waktu.
3. S5 Grafik tidak tersedia: pesan, bukan kurva karangan.
4. Target sentuh ≥ 48 dp; `accessibilityLabel`/`Role` pada tombol ikon dan badge; banner galat `alert`.
5. Untung/rugi dan status tidak hanya dibedakan warna (tanda +/−, ikon, teks).
6. Lebar 360 dp (R1, R2): label pintasan boleh dua baris, saldo tetap satu baris, isian order lebar penuh.
7. Lebar 430 dp (R3): tidak ada elemen yang direntangkan berlebihan.
8. Skala font 115–150%: saldo panjang turun ke 24 sebelum membungkus.

## Fase 2 — Semua bagian desain muncul di mobile

Aturan guide tetap berlaku di setiap tahap: uang sebagai string/BigInt, satu Idempotency-Key per niat dan
tanpa kirim ulang otomatis untuk POST, empat state + basi, target sentuh 48, label Simulasi di setiap layar,
FlatList untuk daftar, tidak ada hex di luar `theme/`. Endpoint di bawah sudah ada di backend (dicek 17 Des).

### Tahap 13 — Navigasi lima tab dan Profil

**Frame:** A6 Profil, bilah tab H1. **Endpoint:** `GET /me`, `GET /me/profile`, `GET /accounts`.

1. Bilah tab: Beranda · Investasi · Riset · Komunitas · Profil (Riset dan Komunitas berisi kerangka sampai Tahap 16–17 selesai).
2. Layar Profil (A6): kartu pengguna (inisial, nama, email tersamar), kartu akun simulasi (run, tanggal mulai),
   daftar menu: Dana virtual, Dokumen, Notifikasi, Pengaturan, Persetujuan dan privasi, Bantuan, Keluar.
3. Avatar di Beranda membuka tab Profil; menu Alert logout lama dihapus, Keluar pindah ke Profil.
4. Menu yang tahapnya belum selesai tetap tampil, dengan pesan "segera hadir".

### Tahap 14 — Order jual

**Frame:** I12a Order jual, I12b Tinjau jual, I12c Jual diterima, I3 dan I11 (tombol Jual).
**Endpoint:** `GET /orders/estimate` dan `POST /orders` dengan `side: "SELL"`, `GET /accounts/{id}/positions`.

1. Form order memakai segmen Beli | Jual (I12a). Batas jumlah = `sellableQuantity` (bukan total saham);
   saham yang belum settle tidak bisa dijual, pesannya dari server.
2. Tinjau jual (I12b): "Saham ditahan saat order diterima", estimasi biaya dari `/orders/estimate`, dropdown biaya seperti Beli.
3. Hasil (I12c) dan pemulihan respons hilang memakai `orderSubmission` yang sama (satu kunci per niat).
4. Tombol Jual di Detail saham (bila punya posisi) dan di baris Portofolio, menggantikan "Lihat saham".

### Tahap 15 — Dana virtual

**Frame:** I17 Dana virtual, I17b Tinjau, I17c Berhasil. **Endpoint:** `POST /accounts/{id}/transfers`
(Idempotency-Key, body `{ paperRunId, direction: TOP_UP|WITHDRAW, amount }`), `GET /accounts/{id}/transfers`.

1. Segmen Tambah dana | Tarik dana, isian nominal (string, tanpa `Number`), "Kas sekarang" dan "Setelah …" dari server.
2. Tinjau (I17b) menegaskan uang virtual, tidak bisa dicairkan. Kirim dengan satu kunci; respons hilang → cek
   `GET /requests/{key}`, bukan kirim ulang.
3. Berhasil (I17c) lalu muat ulang kas. Pintasan "Tambah dana" di Beranda dan menu Profil membuka layar ini.
4. Riwayat transfer singkat di bawah form (opsional).
5. "Mulai run baru" (`POST /accounts/{id}/runs`) **perlu keputusan pemilik**: tidak ada frame khusus, hanya artikel bantuan.

### Tahap 16 — Riset

**Frame:** L1 Riset, L2 Detail riset, kartu Riset terbaru di H1. **Endpoint:** `GET /research`,
`GET /research/{id}`, `GET /research/{id}/versions/{n}/download`.

1. L1: daftar riset (FlatList, berpaginasi), judul, ringkasan, penulis, tanggal, versi, jumlah lampiran.
2. L2: isi riset per bagian, info versi ("Versi 2, diperbarui …"), kartu saham yang disebut (tap → Detail saham,
   bukan tombol beli langsung), lampiran PDF.
3. Bagian "Riset terbaru" di Beranda (1 item) + tautan notifikasi `/research/{id}`.
4. Unduh/buka PDF: `expo-file-system` + `expo-sharing` **disetujui pemilik 17 Des 2026**. `expo-web-browser`
   tidak bisa dipakai karena unduhan butuh header login (Bearer).
5. X1 "Tanya tentang riset" (asisten AI) tidak dibangun: tidak ada di prototipe (GAP-B04).

### Tahap 17 — Komunitas

**Frame:** C1 Komunitas, C2 Detail postingan, C2b/C2c Balasan, C3/C3b Laporkan, C4 Tulis postingan.
**Endpoint:** `GET /feed`, `GET /community/topics`, `POST /posts`, `GET /posts/{id}`, `GET|POST /posts/{id}/replies`,
`PUT|DELETE /posts/{id}/reaction`, `POST /posts/{id}/reports`, `GET /profiles/{handle}`.

1. C1: feed (FlatList), filter Semua | Anda, kotak "Bagikan ide atau pertanyaan", label "Memastikan" untuk
   postingan yang masih ditinjau moderator ("Hanya Anda yang bisa melihat …").
2. Kartu postingan: penulis, waktu relatif, "diedit", isi, chip saham (tap → Detail saham), Suka (n), Balas (n), Laporkan.
3. C2: detail + balasan; balasan yang disembunyikan moderator tampil sebagai teks keterangan, bukan isinya.
4. C2b/C4: tulis balasan/postingan, batas 3.000 karakter (sama dengan web, 28 Des 2026) dengan penghitung, catatan privasi, tautkan saham.
   POST memakai Idempotency-Key bila backend memintanya; tidak ada kirim ulang otomatis.
5. C3: lembar alasan laporan (Spam atau iklan, Menjanjikan untung pasti, Menyerang pribadi …) → C3b toast.
6. Tombol "Ikuti": endpoint `PUT|DELETE /profiles/{handle}/follow` **ternyata ada** (dicek ulang 18 Des); dipasang di Detail postingan.
7. Tautan notifikasi `/posts/{id}` dibuka ke C2.

### Tahap 18 — Dokumen

**Frame:** A7 Dokumen. **Endpoint:** `GET /accounts/{id}/documents`, `GET /documents/{id}`,
`GET /documents/{id}/download`, `POST /accounts/{id}/statements`.

1. Daftar dokumen (konfirmasi order, laporan bulanan) dengan status Menunggu/Siap, filter Semua.
2. Catatan "Dokumen dibuat server dan bertanda SIMULASI…". Unduh mengikuti keputusan dependensi PDF di Tahap 16.
3. Pintasan "Dokumen" di Beranda, menu Profil, dan tautan notifikasi `/documents/{id}`.

### Tahap 19 — Bantuan dan Pengaturan

**Frame:** A8 Bantuan, A9 Pengaturan. **Endpoint:** `GET|POST /support/cases`, `GET /support/cases/{id}`,
`POST /support/cases/{id}/messages`, `GET|PUT /me/notification-preferences`, `GET /me/devices`,
`POST /me/devices/{id}/revoke`, `GET|POST /me/consents`.

1. A8: daftar kasus (Menunggu, Dibalas, Ditutup), detail kasus + kirim pesan, buat kasus baru.
2. A9: "Sembunyikan saldo" (disimpan di server lewat `GET|PUT /me/preferences`, berlaku di semua perangkat; saldo
   Beranda dan Portofolio selalu mulai tertutup dan tertutup lagi saat app tidak aktif, dibuka dengan tombol mata),
   saklar notifikasi per kategori, "Notifikasi order di HP" (sejak 27 Des, mode Firebase), Perangkat tepercaya + cabut perangkat.
3. Persetujuan dan privasi: daftar persetujuan + versi, opsi email ringkasan riset.
4. Tautan notifikasi `/support/cases/{id}` dan `/settings/devices`.

### Tahap 20 — Onboarding pengguna baru (opsional)

**Frame:** A3 Persetujuan, A4 Profil risiko, A5 Akun simulasi siap. **Endpoint:** `POST /auth/register`,
`GET|POST /me/consents`, `GET /risk-questionnaire`, `POST /risk-assessments`, `GET|POST /applications`.

1. Langkah 1 dari 3: syarat layanan dan kebijakan privasi (wajib), email ringkasan riset (opsional).
2. Langkah 2: profil risiko, satu pertanyaan per layar, "bukan saran investasi".
3. Langkah 3: akun simulasi siap, modal virtual dari server.
4. Opsional karena akun demo sudah ada; kerjakan terakhir.

### Tahap 21 — Tes, catatan, dan commit

> Setiap butir di tahap ini **butuh izin pemilik** sebelum dijalankan.

1. ~~Pasang `jest-expo`~~ Diganti `node:test` bawaan Node (tanpa dependensi baru); pindahkan tes dari scratchpad ke repo: `money`, langkah harga dan batas, `errors`, `maskAccount`, validasi order, pengiriman order (guide §16.2).
2. Tulis `log-*.md` per tahap mengikuti pola `log-b1.md`.
3. Putuskan pembaruan `expo` ke 58.1.4 (saran `expo-doctor`).
4. Commit kecil ke branch `feat/mobile-rn`. **Jangan commit `.env`.**

### Tahap 22 — Uji alur penuh dan persiapan demo

**Guide:** §1.2, §18.2.

1. Jalankan alur di HP: Login → Beranda → Pasar → Detail saham → Beli → Tinjau → Kirim → Hasil → Detail order → Batal sisa → Daftar order → Portofolio → Jual → Tambah dana → Riset → Komunitas (posting, balas, laporkan) → Dokumen → Bantuan → Pengaturan → Logout.
2. Uji skenario hasil tidak pasti (S8a–c): matikan jaringan setelah tekan Kirim, nyalakan lagi, pastikan satu order, bukan dua.
3. Uji di luar jam bursa: order harus `QUEUED`, ditampilkan apa adanya.
4. Pastikan tidak ada layar merah (red box) atau `console.error`.
5. Pastikan backend **dan** worker jalan sebelum demo.

### Tahap 23 — Tampilan selaras dengan web

**Acuan:** halaman nasabah di `frontend/`, `frontend/docs/decisions/0006-theme-and-language.md`, guide v1.3 §5.2, §5.3, §9.1.

1. **Warna dan tema.** `src/theme/colors.js` berisi palet terang dan gelap dengan nilai yang sama dengan token web. Komponen mengambil warna dan style lewat `useTheme(makeStyles)`; jangan menulis hex di komponen. Pilihan: Terang, Gelap, Perangkat (bawaan: Perangkat).
2. **Bahasa.** Teks ada di `src/i18n/id/` dan `src/i18n/en/` dengan kunci yang sama; dibaca lewat `texts` di dalam komponen atau fungsi, tidak disalin ke konstanta tingkat modul. Bawaan: Indonesia. Harga dan uang tetap ditulis gaya Indonesia (`5.500,50`) di kedua bahasa, seperti di web. Isi dari server (judul riset, notifikasi, postingan) tidak diterjemahkan.
3. **Menyimpan pilihan.** Tema, bahasa, dan ukuran teks disimpan di akun (`PUT /me/preferences`), jadi ikut ke HP lain. Web belum membacanya; di sana pilihan masih disimpan per browser (ADR 0006). Salinannya ada di HP untuk layar sebelum masuk. Bila server menolak, tampilan kembali ke pilihan semula dan pengguna diberi tahu. Pilihan di layar Masuk disimpan ke akun yang masuk berikutnya.
4. **Susunan layar.** Panel judul berwarna per halaman, satu kartu per bagian, tombol kapsul, Beranda dengan bagian yang sama seperti web, dan grafik harga lilin/garis dengan volume.
5. **Tes.** `tests/theme.test.mjs` (nilai sama dengan web, kontras kedua tema), `tests/i18n.test.mjs` (kunci sama, semua teks yang dipakai ada), `tests/preferences.test.mjs`, `tests/chart.test.mjs`.

### Tahap 24 — Lima kekurangan dibanding web

1. **Isi postingan.** Kartu postingan menampilkan label "Disponsori oleh …" dan "Analis disetujui", judul, tesis, bukti, risiko, jangka waktu, kepentingan penulis, riset yang dirujuk, topik, dan gambar. Gambar diunduh dengan token ke cache app (`services/postPicture.js`). Beranda ikut menampilkan label bersponsor dan judul.
2. **Balasan.** Sepuluh per halaman, dengan Suka dan Laporkan. Setelah menulis balasan, halaman terakhir yang dibuka.
3. **Pembaruan order.** Daftar dan Detail order dimuat ulang tiap 5 detik selama ada order yang belum selesai (`hooks/useAutoRefresh.js`). Berhenti saat layar lain di depan atau app di latar belakang; setelah gagal, jedanya makin panjang sampai 40 detik.
4. **Daftar pantauan.** Semua daftar bisa dibuka di Pasar → Pantauan saya; pita di Beranda berisi saham dari semua daftar. Aturan bintang sama dengan web (`utils/watchlists.js`). Membuat atau mengganti nama daftar masih hanya di web.
5. **Password.** Tombol mata di Masuk dan Daftar.

### Tahap 25 — Halaman profil komunitas

**Endpoint:** `GET /profiles/{handle}`, `GET /profiles/{handle}/posts`, `PUT|DELETE /profiles/{handle}/follow`, `PUT|DELETE /profiles/{handle}/block`.

1. **Isi.** Sampul, inisial, nama, handle, label, tanggal bergabung, bio, jumlah pengikut/mengikuti/postingan, lalu postingan terbit sepuluh per halaman (`screens/PublicProfileScreen.js`).
2. **Cara membuka.** Ketuk baris penulis di feed atau Detail postingan, ketuk avatar di balasan, atau tab Profil → Lihat profil.
3. **Blokir.** Meminta konfirmasi. Postingan orang itu langsung disembunyikan; membuka blokir memuatnya lagi, tetapi tidak mengembalikan saling mengikuti.
4. **Sampul.** Dipilih dari handle dengan hitungan yang sama seperti web (`utils/profile.js`), atau dari `coverCode` bila server mengirimnya.

### Tahap 26 — Merapikan susunan tampilan

1. **Jarak yang sama di semua layar.** Kartu 12 dari tepi layar, isi kartu berjarak 20, teks di luar kartu mulai 20 dari tepi, garis pemisah berjarak 20 di kiri dan kanan.
2. **Diskusi komunitas di Beranda.** Avatar, nama, dan tanggal sebaris; di bawahnya judul, isi, dan jumlah balasan selebar kartu.
3. **Baris "label — nilai".** Lencana status, harga, dan jumlah uang tidak lagi mendesak teks di sebelahnya. Dengan teks besar atau di HP kecil, nilainya turun ke baris berikutnya (`largeTextRow` dan `layoutScale` di `src/theme`; `layoutScale` ikut ukuran font HP dan layar sempit).
4. **Teks satu kata di ruang sempit** (tab, tombol, judul halaman) mengecil dengan `fit`, tidak terbelah. Label tab dibatasi dengan `maxScale`.
5. **Cara memeriksa.** Pratinjau browser membuat teks menyusut sendiri di dalam baris, sedangkan HP tidak; jadi susunan baris perlu dilihat di HP, terutama dengan ukuran teks Terbesar.

### Tahap 27 — Firebase sebagai backend sementara di mode dev

Mode dev memakai proyek Firebase (`src/firebase/`), build produksi tetap memakai backend BIONS. Penyiapan, data contoh, dan batasnya ada di `docs/FIREBASE.md`.

### Tahap 28 — Fungsi dari materi guide yang belum ada di app

1. **TanStack Query** (`src/query/`). Semua pembacaan data lewat satu tempat penyimpanan, dan dimuat ulang saat HP tersambung lagi. Kirim order dan transfer tetap memakai Idempotency-Key dan tidak pernah diulang otomatis.
2. **Offline (NetInfo).** Bilah "Anda sedang offline" muncul di semua layar. Selama offline, order dan transfer tidak dikirim, dan pesannya mengatakan begitu.
3. **Geser untuk mengirim** (`SlideToConfirm`) di Tinjau order. Tautan "Konfirmasi tanpa menggeser" tetap ada untuk pembaca layar dan yang sulit menggeser. Keduanya, dan tombol di Tinjau dana, memakai penjaga yang sama, jadi menekan berkali-kali tetap satu kiriman.
4. **Ketuk dua kali** pada kartu saldo untuk membuka atau menutup angka. Tombol mata tetap ada.
5. **Unggah gambar** di postingan baru: PNG, JPG, atau WebP, paling besar 5 MB. File dikirim apa adanya ke `POST /uploads`, lalu status pemeriksaannya dibaca berkala; gambar baru ikut dikirim setelah lolos.
6. **Kenyamanan.** Pintasan di Beranda, sampul riset, baris ringkas di Pengaturan, tombol Berikutnya dari harga ke lot, dan menekan tab yang sedang terbuka menggulir daftar ke atas.
7. **Tidak dibuat:** peta (§9 no. 12).

### Tahap 29 — Tes layar dan konfigurasi build

1. **Tes layar** (`tests/screens/`, `npm run test:jest`), memakai layar yang asli dengan server tiruan:
   - `BalanceCard.test.jsx`: menyembunyikan saldo menghapus angkanya dari layar dan dari teks pembaca layar.
   - `TransferScreen.test.jsx`: jumlah di atas kas ditolak tanpa permintaan ke server; server sibuk menampilkan pesan dan tidak meninggalkan catatan; sambungan putus membuat app memeriksa hasil, bukan mengirim lagi; kirim ulang memakai Idempotency-Key yang sama, dan catatannya bisa dilepas setelah server ditanya lagi.
2. **Konfigurasi build.** Package, `versionCode`, ikon adaptif, gambar pembuka, dan tiga profil di `eas.json`. Ikon Android dan gambar pembuka sebelumnya masih bawaan contoh Expo.
3. **Pilihan backend** sekarang ada di `src/firebase/config.js`: mode dev memakai Firebase, app yang dibangun memakai backend BIONS. File `.env.development` dihapus karena pemeriksaan rahasia di CI menolak file `.env` apa pun.

### Tahap 30 — Menyusul perubahan web (26 Des)

- Logo saham dan bilah lot; Detail saham lebih ringkas: keadaan sesi, empat fakta periode grafik, aturan yang dilipat di
  tempatnya, dan dua petak ke Riset dan Komunitas.
- Daftar pengikut dan mengikuti; daftar syarat kata sandi saat mendaftar; kalimat bantuan lebih pendek.
- Asisten belajar AI (`POST /ai/education/questions`), dibuka dari tombol melayang di kelima tab. Percakapan hanya di memori.
- Mode Firebase: kode saham BNSA, BMDK, TLNK, PNGN seperti demo web (data lama DEMO-A sampai DEMO-D dibaca dengan kode
  baru), dan asisten hanya menjawab pertanyaan contoh, tanpa AI.
- Tidak dibuat: pita Pantauan yang berjalan sendiri dan gambar di halaman masuk (web menyembunyikannya di lebar HP).

### Tahap 31 — Fitur pilihan dari PR 38 (26 Des)

PR 38 dibuat sebelum dua bahasa, tema gelap, dan mode Firebase, jadi tidak digabung langsung. Pemilik memilih fiturnya,
lalu fitur itu dibuat ulang di atas kode sekarang:

- Tinjau order: "Sisa daya beli" (Beli) atau "Sisa bisa dijual" (Jual) bila order diterima (`remainingAfterOrder`).
- Riset: saringan jenis riset lewat `?documentType=`, seperti di web.
- Detail saham: sisa waktu sesi di label "Sesi buka", dan nilai pasar di "Posisi Anda".
- Backend: `npm run seed:market` (khusus DEV) mengisi riwayat harga sintetis untuk grafik.
- Tidak diambil: susunan form order, Detail order, kata-kata order, tampilan postingan dan Detail riset, dan
  `.vscode/settings.json`. Tombol "Ubah" di Tinjau tetap ada, seperti di web.

## 7. Definition of Done per tahap (guide §17.2)

- [ ] Sesuai desain (token, jarak) kecuali konflik di §4.
- [ ] Empat state + basi; pesan galat tanpa istilah teknis.
- [ ] Hanya endpoint yang ada di OpenAPI.
- [ ] Uang selalu string/BigInt; tanpa `parseFloat`/`Number` untuk uang; `??` bukan `||`.
- [ ] Effect punya cleanup (abort/timer); tanpa `useState` untuk nilai turunan.
- [ ] Label Simulasi di setiap layar; teks Indonesia; checklist aksesibilitas §5.3.
- [ ] Dites di HP lewat Expo Go.
- [ ] `npm test`, `npm run test:jest`, `npx expo-doctor`, dan `npx expo export --platform android` lolos.
- [ ] Catatan `log-*.md` (setelah izin, Tahap 21).

## 8. Hal yang perlu diperhatikan

**Lakukan**
- Simpan Idempotency-Key **sebelum** mengirim order atau batal; pakai key yang sama untuk niat yang sama.
- Tampilkan status nyata dari server: diterima ≠ terisi ≠ settle.
- Muat ulang data saat layar mendapat fokus; tanpa optimistic update untuk saldo atau status order.

**Hindari**
- Kirim ulang POST otomatis.
- Menulis "dibatalkan" atau melepas dana sebelum server mengonfirmasi.
- Menampilkan Rp0 saat saldo gagal dimuat.
- Hardcode tarif biaya, jam bursa, atau ambang basi.
- Menambah dependensi di luar materi tanpa bertanya (sudah disetujui: `expo-crypto`, `react-native-svg`, `@react-navigation/bottom-tabs`, `expo-file-system`, `expo-sharing`, `@react-native-community/netinfo`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`, `@tanstack/react-query`, `immer`, `expo-splash-screen`; hanya untuk tes: `jest-expo`, `jest`, `@testing-library/react-native`, `test-renderer`).
- Mencatat token, kata sandi, kode, atau Idempotency-Key ke log.

## 9. Keputusan yang masih terbuka

| No | Hal | Usulan |
| --- | --- | --- |
| 1 | Notifikasi (H2) masuk MVP? | Opsional; kerjakan setelah Tahap 9 bila waktu cukup. |
| 2 | Tab atas Investasi: kontrol segmen sendiri atau `material-top-tabs`? | Kontrol segmen sendiri (tanpa dependensi baru). |
| 3 | Beli diblokir saat HALTED/SUSPENDED (MB-D13)? | Tetap pemberitahuan saja sampai backend memutuskan. |
| 4 | Izin jest-expo, commit, dan update expo 58.1.4 | **Sebagian, 18 Des 2026:** tes pakai `node:test` (tanpa jest-expo); expo diperbarui ke 58.1.4 atas arahan "ikuti rekomendasi". Commit masuk lewat PR #31. |
| 5 | Perlu endpoint `/orders/preview` dari branch terpisah? | **Tidak lagi:** app memakai `GET /orders/estimate` yang sudah ada di `main`. |
| 6 | Dependensi untuk unduh/buka PDF (Riset, Dokumen)? | **Diputuskan 17 Des 2026:** `expo-file-system` + `expo-sharing`. |
| 9 | Trading idea di Detail riset? | **Diputuskan 17 Des 2026:** disembunyikan; hanya "Saham di tulisan ini" dengan tombol buka halaman saham. |
| 7 | Persen harian di daftar dan kartu indeks di Pasar (desain) vs guide? | **Diputuskan 22 Des 2026:** persen harian tampil di daftar Pasar; kartu indeks tetap tidak ditampilkan. |
| 8 | "Mulai run baru" dan tombol "Ikuti"? | "Ikuti" **selesai** (endpoint ada). "Mulai run baru" masih menunggu pemilik. |
| 10 | Nilai warna gelap: guide v1.3 §5.2 atau web? | Keduanya berbeda. App memakai nilai web supaya kedua produk terlihat sama; guide belum diperbarui. |
| 11 | Web memakai tema dan bahasa dari akun? | Belum. Web menyimpannya per browser dengan bawaan terang, sedangkan app dan backend `SYSTEM`. Perlu perubahan di `frontend/`. |
| 12 | Peta dan lokasi (guide S5.01–S5.05)? | **Diputuskan 23 Des 2026:** tidak dibuat. Capstone meminta peta **atau** Firestore, jadi Firestore yang harus ditunjukkan saat demo. |
| 13 | Package Android? | **Diputuskan 23 Des 2026:** `com.passsijo.bions`, bukan pola guide `id.co.bni.odp.<squad>`, karena nama BNI butuh persetujuan. |

## 10. Catatan keterbatasan (belum atau tidak bisa dibuat)

Daftar ini mencatat bagian desain atau guide yang tidak muncul di mobile, beserta alasannya. Perbarui setiap tahap.

**A. Data tidak tersedia di backend (perlu perubahan backend, bukan di app)**

| No | Bagian | Keterbatasan | Yang dilakukan app |
| --- | --- | --- | --- |
| A1 | Riset L1, L2 | API tidak mengirim ringkasan maupun isi riset per bagian (frame L2 "Harga limit adalah batas…", kotak "Aturan di BIONS"). Isi hanya ada di lampiran PDF. | Baris daftar menampilkan jenis riset dan saham yang dibahas sebagai pengganti ringkasan; Detail menampilkan penulis, versi, jenis, periode, lisensi, lampiran, dan catatan "Isi lengkap riset ada di lampiran PDF". |
| A2 | Riset, saham yang disebut | Riset hanya mengirim kode saham, bukan `instrumentId`. | Kode dicocokkan dengan satu halaman `GET /instruments` (maks. 100); pencarian `q` di endpoint itu belum dipakai untuk ini. Saham di luar 100 pertama tampil "tidak ditemukan di daftar pasar simulasi". |
| A3 | Dana virtual | Batas tambah dana per hari (Rp100.000.000 di SIM-RULES-1.2) tidak dikirim API, dan tidak ada endpoint preview transfer. | Batas hanya terlihat dari penolakan `TOP_UP_LIMIT_REACHED`; angka "Setelah tambah/tarik dana" dihitung di app (BigInt) dari kas server. |
| A4 | Komunitas, tombol "Ikuti" di feed | Feed tidak mengirim apakah penulis sudah diikuti. | Endpoint follow ada; tombol "Ikuti" ada di Detail postingan dan halaman profil (status dari `GET /profiles/{handle}`), tidak di kartu feed. |
| A8 | Komunitas, postingan yang ditinjau | Feed hanya berisi postingan PUBLISHED. `GET /profiles/{handle}/posts` (halaman profil) juga hanya berisi yang terbit. | Postingan sendiri yang HELD_FOR_REVIEW diingat di memori selama sesi dan disisipkan di halaman 1 "Terbaru"; hilang setelah app ditutup. |
| A9 | Bantuan, label "Perlu dibaca" | API tidak punya penanda sudah dibaca. | Kasus dengan balasan terakhir dari tim diberi label "Dibalas". |
| A10 | Persetujuan, kebijakan privasi | Kebijakan privasi berjenis NOTICE dan teksnya dari server. | Hanya persetujuan yang relevan ditampilkan (syarat layanan, email ringkasan, analitik); wondr/AI disembunyikan. |
| A11 | Persetujuan (A3), tautan "Baca dokumen" | `textUri` kebijakan berupa alamat simulasi (`sim://policy/...`) yang tidak bisa dibuka HP. | Hanya versi kebijakan yang ditampilkan; tautan tidak dibuat. |
| A12 | Form order, pilihan cepat "Maks" (beli) | Tarif biaya tidak boleh di-hardcode (guide §13.4), jadi "Maks" dihitung dari daya beli ÷ (harga × lembar per lot) tanpa biaya. | Teks bantuan menyebut "belum termasuk biaya"; bila dana kurang setelah biaya, Tinjau (estimasi server) yang menolak. |
| A5 | Notifikasi push | Pengirim push (FCM) belum ada di backend. | Mode Firebase: notifikasi order dijadwalkan di HP (`docs/FIREBASE.md` §4). Backend BIONS: layar Notifikasi memuat ulang saat dibuka; catatan "belum tersedia". |
| A6 | Performa portofolio | `returnPercent` adalah imbal hasil sederhana (laba bersih ÷ dana yang disetor), tanpa bobot waktu; null bila sebagian saham belum punya harga. | Ditampilkan di Portofolio dengan keterangan cara hitungnya; null → "Belum tersedia". |
| A7 | Login | Tidak ada endpoint pemulihan akun / lupa kata sandi di OpenAPI. | Tidak ada tautan "Lupa kata sandi". |

**B. Sengaja tidak dibuat (keputusan pemilik atau guide)**

| No | Bagian | Alasan |
| --- | --- | --- |
| B1 | Trading idea di Detail riset (arah, harga masuk, target, stop) | Keputusan pemilik 17 Des 2026: riset untuk belajar, bukan ajakan membeli/menjual. |
| B2 | X1 "Tanya tentang riset" (asisten AI) | Tidak ada di prototipe (GAP-B04). |
| B3 | Persen harian di daftar saham dan kartu indeks di Pasar | Persen harian di Pasar sudah tampil (22 Des 2026). Kartu indeks tetap tidak ditampilkan (§9 no. 7). |
| B4 | Jenis order selain LIMIT + DAY | Guide §12.2: MVP hanya LIMIT + DAY. |
| B5 | Blokir beli saat HALTED/SUSPENDED | Hanya pemberitahuan sampai backend memutuskan (MB-D13). |
| B6 | Tombol beli langsung dari Riset | Desain L2: order dibuat dari halaman saham. |
| B7 | Bagian web yang tidak ada di HP: tabel data di bawah grafik dan gambar di panel judul | Web sendiri menyembunyikan gambar panel di lebar HP. Harga per hari dibaca dengan menyentuh grafik. |
| B8 | Peta cabang dan lokasi pengguna | Keputusan pemilik 23 Des 2026 (§9 no. 12). |

**C. Belum dibuat (menunggu tahap atau keputusan)**

| No | Bagian | Status |
| --- | --- | --- |
| C1 | "Mulai run baru" (`POST /accounts/{id}/runs`) | Tidak ada frame; menunggu keputusan pemilik (§9 no. 8). |
| C2 | Lembar "pilih daftar" Pantauan (I4b, I4c) | Belum dibuat; bintang menyimpan ke "Pantauan Utama" atau daftar tertua. Semua daftar sudah bisa dibuka di Pasar (Tahap 24). |
| C3 | Komunitas, Dokumen, Bantuan, Pengaturan, Persetujuan | **Selesai 18 Des** (Tahap 17–19). |
| C4 | Onboarding pengguna baru | **Selesai 18 Des** (Tahap 20). |
| C5 | Tautan notifikasi `/posts`, `/documents`, `/support`, `/settings` | **Selesai 18 Des**; `/research/{id}` sudah sejak Tahap 16. |
| C6 | Penampil PDF di dalam app | Tidak ada dependensi penampil; PDF dibuka lewat lembar bagikan/buka bawaan HP. |
| C7 | Tes otomatis di repo | 234 tes logika (`npm test`) dan 7 tes layar (`npm run test:jest`) per 26 Des. Sejak 27 Des keduanya dijalankan oleh CI. |
| C8 | Uji di HP | Tahap 3–20 belum dites di HP; mesin ini tidak punya Android SDK/emulator dan iOS butuh macOS. Backend (Docker) mati saat Tahap 17–21, jadi belum dites ke backend asli. Login lokal sempat gagal karena `DEV_DEMO_PASSWORD` tidak cocok. |
| C9 | Reaksi "Berguna" (USEFUL) | Backend mendukung; app hanya memakai Suka (desain hanya Suka). |
| C10 | Menulis topik, judul, dan tesis di postingan | Tidak ada di desain C4; tidak dibuat. Yang ditulis di web sudah ditampilkan (Tahap 24). Melampirkan satu gambar **selesai 23 Des** (Tahap 28), hanya di postingan baru, bukan di balasan. |
| C11 | Sunting postingan | Belum dibuat. Lapor dan suka balasan **selesai 23 Des** (Tahap 24); blokir profil **selesai 23 Des** (Tahap 25). |
| C12 | Notifikasi push dan email per kategori | Hanya notifikasi order, dan hanya di mode Firebase; dengan backend BIONS nonaktif ("belum tersedia"). Email tampil hanya bila server menyatakan `deliveryAvailable`. |
| C13 | Commit | Selesai: kode masuk lewat PR #31 (branch `feat/mobile-expo-app`). |
| C14 | Foto profil dan pilihan sampul | Backend tidak menyimpan foto, jadi yang tampil inisial, sama seperti web. Sampul bisa disimpan di server (`coverCode`), tetapi web dan app belum punya pilihannya. Melaporkan profil juga tidak ada di backend; yang bisa dilaporkan postingan dan balasannya. |
| C15 | Gambar di mode Firebase | Paket gratis dipakai tanpa penyimpanan file, jadi di mode dev tombol gambar diganti keterangan. |
| C16 | APK (guide S7.06) | Konfigurasinya selesai 23 Des (Tahap 29). APK belum dibuat: butuh akun Expo, dan backend BIONS yang bisa dibuka lewat `https://` atau Firebase. |

## 11. Pemecahan masalah

| Gejala | Penyebab umum | Solusi |
| --- | --- | --- |
| Expo Go tidak bisa memuat app | Metro tidak jalan atau IP salah | Jalankan ulang Metro dengan `REACT_NATIVE_PACKAGER_HOSTNAME`. |
| Login "Tidak bisa menghubungi server" | IP di `.env` lama, atau jaringan memblokir antarperangkat | Perbarui `.env`, `npx expo start --clear`; uji URL backend di browser HP; bila diblokir, pakai hotspot HP. |
| Tinjau gagal memuat | Backend versi lama tanpa `GET /orders/estimate` | Tarik `main` terbaru, lalu jalankan ulang backend. |
| Order tetap QUEUED/WORKING | Di luar jam bursa atau worker mati | Normal di luar jam bursa; cek worker. |

## 12. Riwayat revisi

| Versi | Tanggal | Perubahan |
| --- | --- | --- |
| 1.0 | 17 Des 2026 | Rencana awal: tahap 0–5 selesai, tahap 6–14 disusun dari desain retouched-v2 dan guide. |
| 1.1 | 17 Des 2026 | Tahap 6–12 selesai. Fase 2 (Tahap 13–20) ditambahkan atas permintaan pemilik agar semua bagian desain muncul; tes/commit dan uji alur penuh menjadi Tahap 21–22. |
| 1.2 | 17 Des 2026 | Tahap 13–16 selesai. Dependensi PDF diputuskan. Bagian §10 "Catatan keterbatasan" ditambahkan atas permintaan pemilik. |
| 1.3 | 18 Des 2026 | Tahap 17–21 selesai (kecuali commit). Endpoint follow ternyata ada (A4 diperbarui). Tes pindah ke repo dengan `node:test`; expo 58.1.4. Daftar uji Tahap 22 di `docs/UJI-ALUR.md`. |
| 1.4 | 18 Des 2026 | Audit desain vs figcraft: lembar I7b "Setelah order dikirim" (3 langkah + ikon kalender dari file desain) dan kepala Pantauan I2 (nama daftar + jumlah saham). Perbaikan red box FlatList di Riset/Komunitas. |
| 1.5 | 22 Des 2026 | Rapikan tampilan Beranda, Portofolio, Order, dan Pasar. Pasar: papan sesi bursa dan persen harian di daftar (disetujui pemilik); kartu indeks tetap tidak ditampilkan. |
| 1.6 | 22 Des 2026 | Menyamakan app dengan backend: istirahat siang di papan sesi, harga dan batas harga dari hari bursa terakhir/berikutnya, pencarian saham di server, imbal hasil run, Jual nonaktif bila 0 lot bisa dijual, dan nama pengguna tidak lagi terisi otomatis. |
| 1.7 | 23 Des 2026 | Tahap 23: tampilan diselaraskan dengan halaman nasabah di web, dua bahasa (Indonesia dan Inggris), tema terang/gelap/perangkat, pilihan ukuran teks, dan grafik lilin/garis dengan volume. |
| 1.8 | 23 Des 2026 | Tahap 24: isi lengkap postingan, halaman dan aksi balasan, pembaruan order otomatis, semua daftar pantauan, dan tombol mata password. |
| 1.9 | 23 Des 2026 | Tahap 25: halaman profil komunitas dengan jumlah pengikut, postingan, Ikuti, dan Blokir. |
| 2.0 | 23 Des 2026 | Tahap 26: susunan tampilan semua halaman dirapikan, termasuk Diskusi komunitas, layar kecil, dan ukuran teks Terbesar. |
| 2.1 | 23 Des 2026 | Tahap 27: mode dev memakai Firebase sebagai backend sementara, dengan perintah pengisi data contoh. |
| 2.2 | 23 Des 2026 | Tahap 28: fungsi dari materi guide yang belum ada di app (TanStack Query, offline, geser, ketuk dua kali, unggah gambar, dan kenyamanan). Peta diputuskan tidak dibuat. |
| 2.3 | 23 Des 2026 | Tahap 29: empat tes layar, konfigurasi build Android, ikon dan gambar pembuka BIONS. |
| 2.4 | 26 Des 2026 | Tahap 30: menyusul perubahan halaman nasabah di web, termasuk Asisten belajar AI dan daftar pengikut. |
| 2.5 | 26 Des 2026 | Tahap 31: fitur pilihan dari PR 38 (sisa dana di Tinjau, saringan jenis riset, sisa waktu sesi, nilai pasar posisi). |
