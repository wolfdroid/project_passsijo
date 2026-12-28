# Uji Alur Penuh BIONS Mobile (Tahap 22)

Daftar ini dipakai saat menguji app di HP lewat Expo Go sebelum demo. Centang setiap butir. Bila ada yang gagal, catat layar, langkah, dan pesan yang muncul. **Jangan** mencatat kata sandi atau kode.

> Mode dev memakai Firebase (`docs/FIREBASE.md`). Untuk menguji ke backend BIONS seperti di bawah, tulis dulu `EXPO_PUBLIC_BACKEND=api` di `.env.development.local`.

## 1. Persiapan

### Backend (`backend`, branch `main`)

1. Nyalakan Docker Desktop. Pastikan database dan Mailpit jalan (`docker ps`). Mailpit dibuka di http://localhost:8025.
2. Bila database baru dibangun ulang, jalankan `npm run seed:dev`. Perintah ini juga membuka kunci user demo yang salah kata sandi 5 kali.
3. Buka dua terminal di `backend`:
   - `npm run dev` (API)
   - `npm run worker:dev` (harga, pencocokan order, settlement, dokumen)
4. Cek di browser laptop: `http://localhost:3000/docs` terbuka, dan worker sehat di http://localhost:3101/health/ready.

> Kata sandi user demo = `DEV_DEMO_PASSWORD` di `backend/.env`. Bila login demo selalu 401, isi nilai itu tidak cocok dengan yang dipakai saat `seed:dev`; jalankan `seed:dev` lagi.

### App (`mobile/bions-mobile`)

1. Cek IP laptop dengan `ipconfig` (Wi-Fi, IPv4). Isi `.env`: `EXPO_PUBLIC_API_BASE_URL=http://<IP-laptop>:3000`, tanpa `/api/v1` (app menambahkannya sendiri). `backend/.env` perlu `HOST=0.0.0.0` selama uji lewat Wi-Fi.
2. Jalankan `npx expo start -c`. Opsi `-c` wajib setelah `.env` atau dependensi berubah. Bila HP tidak bisa memuat app, set `REACT_NATIVE_PACKAGER_HOSTNAME=<IP-laptop>` dulu.
3. Dari browser HP, buka `http://<IP-laptop>:3000/health/live` (tulis `http://`). Harus muncul `{"status":"ok"}`. Bila tidak terbuka, jaringan atau firewall memblokir antarperangkat; pakai hotspot HP. Jangan mengetes dengan `/docs`: header keamanan server meminta browser memuat isinya lewat `https`, jadi halaman itu hanya tampil benar di `localhost`.
4. HP dan laptop di jaringan yang sama. Expo Go memakai versi SDK 58.

## 2. Alur utama (akun demo)

| No | Langkah | Yang diharapkan | ✓ |
| --- | --- | --- | --- |
| 1 | Login user demo | Perangkat baru meminta kode; kode ada di Mailpit | |
| 1a | Di layar Masuk, tekan ikon mata di kolom password | Password terlihat; tekan lagi untuk menutupnya | |
| 2 | Masukkan kode | Masuk ke Beranda; label Simulasi terlihat | |
| 3 | Beranda: pita Pantauan, total ekuitas, posisi saham, order terbaru, riset, komunitas | Saldo mengikuti pilihan terakhir di akun (HP atau web); tertutup sesaat sampai pilihan itu terbaca | |
| 3a | Buka saldo, pindah layar, pindah ke app lain, lalu kembali | Saldo tetap terbuka. Panduan v1.3 §4.3 dan §9.1 meminta saldo tertutup lagi; pemilik memilih perilaku web (28 Des 2026) | |
| 3a1 | Tutup saldo, keluar, lalu masuk lagi di HP dan di web | Saldo tertutup di keduanya sampai tombol mata ditekan | |
| 3a2 | Android: buka saldo, tekan tombol pengalih aplikasi. Ulangi di Dana, isian order, tinjau order, hasil order, dan detail order | Gambar app di pengalih kosong; tangkapan layar ditolak. Dengan saldo tertutup, Beranda, Portofolio, dan daftar order terlihat seperti biasa; halaman dana dan order tetap kosong | |
| 3a3 | Tutup saldo, lalu buka Dana, isian order, tinjau order, dan detail order | Kas, daya beli, riwayat dana, biaya, dan dana yang ditahan tertutup; jumlah yang diketik dan syarat order tetap terbaca | |
| 3b | Ketuk kartu saldo satu kali, lalu dua kali cepat | Satu ketukan tidak membuka angka; dua ketukan membuka, dua lagi menutup | |
| 3c | Tekan pintasan Pasar, Order, Dana, dan Dokumen di Beranda | Masing-masing membuka halamannya | |
| 4 | Investasi → Pasar → pilih saham | Detail saham, grafik, aturan | |
| 4a | Grafik: ganti Lilin/Garis, sentuh satu hari, lalu ganti periode | Volume ikut tampil; hari yang dipilih tetap terpilih saat jenis grafik berganti | |
| 4b | Di web, buat daftar pantauan kedua dan isi satu saham. Di HP: Pasar → Pantauan saya | Chip kedua daftar muncul; bintang hanya mengubah daftar yang dibuka | |
| 4c | Simpan saham yang sama di dua daftar, lalu tekan bintangnya di Detail saham | Muncul pesan "Ada di beberapa daftar" dengan tombol Buka Pantauan | |
| 5 | Beli → isi harga → Berikutnya → isi lot → Tinjau | Berikutnya memindahkan kursor ke lot; estimasi dari `GET /orders/estimate`; "Sisa daya beli" = daya beli dikurangi dana ditahan | |
| 5a | Di Tinjau, geser sebelum mencentang persetujuan | Geser dan "Konfirmasi tanpa menggeser" tidak bisa dipakai; alasannya tertulis | |
| 5b | (Jam bursa) Buka Tinjau, matikan API sekitar 1 menit, lalu nyalakan lagi | "Harga terakhir sudah lama" dan order tidak bisa dikirim; setelah harga diperbarui, persetujuan harus dicentang lagi | |
| 6 | Centang persetujuan di akhir rincian, lalu geser tombol sampai ujung | Hasil "Order diterima" (atau QUEUED di luar jam bursa) | |
| 6a | Ulangi, tetapi lepas geseran di tengah; lalu tekan "Konfirmasi tanpa menggeser" | Geseran yang dilepas kembali ke awal dan tidak mengirim; tautan mengirim satu order | |
| 6b | Setelah order diterima, tekan tombol kembali Android; ulangi lewat "Lihat detail order" lalu kembali | Halaman saham terbuka; formulir yang sudah dikirim tidak muncul lagi | |
| 7 | Buka Detail order → Batal sisa | Status berubah hanya setelah server mengonfirmasi | |
| 8 | Investasi → Order | Order tadi muncul dengan status nyata; jumlah di Terbuka/Selesai untuk seluruh run | |
| 8a | Biarkan daftar atau Detail order terbuka saat ada order terbuka | Status berubah sendiri dalam beberapa detik, tanpa tarik ke bawah | |
| 8b | Gulir daftar order ke bawah, lalu tekan tab Order atau Investasi lagi | Daftar kembali ke atas; begitu juga di Pasar dan Portofolio | |
| 9 | Investasi → Portofolio → Jual | Batas jumlah = saham yang bisa dijual | |
| 10 | Profil → Dana virtual → Tambah dana → Tinjau → centang persetujuan → Kirim, lalu kembali | Berhasil; kas di Beranda bertambah; isian jumlah di Dana virtual kosong | |
| 11 | Riset → buka satu riset → buka PDF | Lembar bagikan/buka HP muncul | |
| 11a | Riset → pilih jenis "Edukasi", lalu jenis yang kosong | Daftar mengikuti jenis; yang kosong bertuliskan "Belum ada riset jenis ini" | |
| 12 | Komunitas: tekan pensil atau kotak "Bagikan ide" | Pertama kali: diminta membuat profil komunitas (handle) | |
| 13 | Tulis postingan (isi + pengungkapan kepentingan) → Posting | Kembali ke feed dengan toast; bila ditinjau moderator, label "Menunggu tinjauan" | |
| 13a | (Backend asli) Tulis postingan → Tambah gambar → pilih foto → tunggu "Gambar siap dikirim" → Posting | Tombol Posting belum mengirim selama gambar diperiksa; gambar tampil di postingan | |
| 13b | (Mode Firebase) Tulis postingan | Tidak ada tombol gambar; ada keterangan mengapa | |
| 13c | Isi sebagian Tulis postingan, Kirim pertanyaan, atau Edit profil, lalu tekan kembali | Ditanya "Buang draf?"; "Lanjut menulis" mempertahankan isinya | |
| 13d | (Mode Firebase, jam bursa) Pengaturan → nyalakan "Notifikasi order di HP" → izinkan → beli dengan harga batas atas → tutup app | Izin baru ditanyakan saat saklar dinyalakan; notifikasi "Order … terisi" muncul. Di APK: mengetuknya membuka Detail order (Expo Go belum bisa) | |
| 13e | Tolak izinnya | Saklar tetap mati, ada penjelasan dan "Buka pengaturan HP" | |
| 14 | Buka postingan orang lain → Suka → Ikuti → Tulis balasan | Jumlah suka dari server; tombol jadi "Mengikuti"; balasan muncul | |
| 14a | Buka postingan dari web yang punya judul, gambar, dan sponsor | Semua tampil, dengan label "Disponsori oleh …" juga di Beranda | |
| 14b | Buka postingan dengan lebih dari 10 balasan → Berikutnya → Suka dan Laporkan satu balasan | Halaman berganti; jumlah suka bertambah; toast laporan terlihat | |
| 14c | Di Komunitas, ketuk nama penulis → Ikuti → Berhenti mengikuti | Halaman profilnya terbuka; jumlah pengikut ikut berubah | |
| 14c2 | Di halaman itu: ketuk angka Pengikut, lalu Mengikuti | Daftar orang terbuka, terbaru dulu; Ikuti bisa ditekan dari daftar | |
| 14d | Di halaman itu: Blokir → konfirmasi → tarik ke bawah untuk memuat ulang → Buka blokir | Postingannya disembunyikan (juga di feed); setelah Buka blokir tampil lagi, tetapi tidak saling mengikuti | |
| 14e | Tab Profil → Lihat profil → Edit profil, ganti nama pengguna komunitas | Postingan saya tampil; setelah disimpan halaman memakai nama pengguna yang baru | |
| 14f | Tombol asisten di pojok kanan bawah tab mana pun → pilih pertanyaan contoh | Jawaban tampil dengan sumber yang bisa dibuka; di mode Firebase tertulis bahwa jawabannya sudah ditulis | |
| 15 | Laporkan di kartu postingan → pilih alasan | Toast "Laporan terkirim. Terima kasih, …" | |
| 16 | Tab Diikuti | Hanya postingan dari yang diikuti | |
| 17 | Profil → Dokumen | Daftar dokumen; filter jalan; dokumen Siap bisa dibuka | |
| 18 | Dokumen → Minta laporan bulan lalu | Status Menunggu lalu Siap (atau pesan periode belum selesai) | |
| 19 | Profil → Bantuan → Kirim pertanyaan → kirim pesan | Pertanyaan baru terbuka; pesan muncul | |
| 20 | Profil → Pengaturan → Sembunyikan saldo | Sama dengan tombol mata: berlaku di semua layar dan di web, dan tetap setelah login ulang | |
| 20a | Profil → Tampilan → Gelap, lalu English | Semua layar, bilah status, dan lembar langsung berganti; tetap sama setelah login ulang | |
| 20b | Pengaturan → Ukuran teks → Terbesar | Teks membesar dan tidak terpotong | |
| 20c | Matikan jaringan, lalu ganti tema | Kembali ke tema semula dengan pesan "Tampilan belum tersimpan, jadi dikembalikan" | |
| 20d | Keluar, ganti bahasa di layar Masuk, lalu masuk lagi | Bahasa pilihan itu tetap dipakai dan tersimpan di akun | |
| 20e | Pengaturan → Baris ringkas | Baris di Pasar, Order, dan Portofolio lebih pendek; tetap sama setelah app dibuka ulang | |
| 20f | Buka saham dari Pasar, lalu asisten dari tombolnya; tekan kembali | Layar membesar dari tempat yang disentuh; saat kembali halaman lama langsung terlihat, tanpa kedip putih (juga di tema gelap) | |
| 20g | Dengan jaringan lambat, buka saham dan Portofolio | Kerangka abu-abu memudar menjadi isinya; "Belum tersedia" tidak muncul selama masih memuat | |
| 20h | Matikan animasi di pengaturan aksesibilitas HP, ulangi 20f | Semua langsung berpindah tanpa gerakan | |
| 20i | Pantau lima saham atau lebih, buka Beranda; hentikan pitanya, geser, lalu tekan sebuah saham | Pita berjalan sendiri, berhenti dengan tombolnya, melanjutkan setelah digeser, dan membuka saham yang ditekan | |
| 20j | Ganti tema di layar Masuk dan di Pengaturan | Tema baru terbuka dalam lingkaran dari titik yang ditekan | |
| 21 | Pengaturan → saklar notifikasi | Saklar terkunci tidak bisa diubah; perubahan tersimpan | |
| 22 | Pengaturan → Perangkat → cabut perangkat lain | Konfirmasi, lalu perangkat hilang dari daftar | |
| 22a | (Backend asli) Masuk juga di web. Di HP: Pengaturan → Ganti sandi, sekali dengan sandi saat ini yang salah, lalu yang benar | Yang salah ditolak di kolomnya dan Anda tetap masuk; setelah berhasil, web keluar dan HP tetap masuk | |
| 23 | Profil → Persetujuan → ubah persetujuan opsional | Tersimpan; syarat layanan tidak bisa dicabut dari app | |
| 24 | Notifikasi → tap setiap jenis | Membuka layar yang sesuai (order, dokumen, postingan, pertanyaan, perangkat) | |
| 25 | Profil → Keluar | Konfirmasi, lalu langsung kembali ke Login | |
| 25a | Matikan Wi-Fi HP, lalu Profil → Keluar | Langsung ke Login, dengan pesan bahwa server belum memastikan sesi lama berakhir | |

## 3. Pengguna baru (onboarding)

| No | Langkah | Yang diharapkan | ✓ |
| --- | --- | --- | --- |
| 1 | Login → "Belum punya akun? Daftar" | Form daftar; tombol Daftar menyala setelah persetujuan dicentang; ketentuan dan kebijakan bisa dibaca | |
| 1b | Ketik nama pengguna "Budi " (huruf besar dan spasi) | Menjadi "budi" saat diketik, sama dengan di web | |
| 2 | Isi username, email, kata sandi sampai keempat syaratnya tercentang → Daftar | Kode dikirim ke Mailpit → layar kode | |
| 3 | Beranda → "Buka akun simulasi" | Langkah 1 dari 3: persetujuan | |
| 4 | Centang syarat layanan → Lanjut | Langkah 2: profil risiko, satu pertanyaan per layar | |
| 5 | Tombol kembali di tengah kuesioner | Mundur satu pertanyaan, bukan keluar | |
| 6 | Jawab semua → Kirim | Langkah 3: modal virtual dan profil risiko dari server | |
| 7 | "Mulai di Beranda" | Beranda menampilkan saldo awal | |
| 8 | Daftar lagi dengan username yang sama | Pesan "Nama pengguna ini sudah dipakai." | |

## 4. Hasil tidak pasti (S8a–c)

| No | Langkah | Yang diharapkan | ✓ |
| --- | --- | --- | --- |
| 1 | Di Tinjau order, matikan Wi-Fi dan data HP, lalu geser untuk kirim | Bilah offline tampil dan pesan "Order belum terkirim"; tidak ada order baru di daftar | |
| 1a | Nyalakan Wi-Fi lagi, matikan API, lalu geser untuk kirim | Pesan "hasil belum pasti"; tidak ada kirim ulang otomatis | |
| 2 | Nyalakan API, tekan "Periksa status sekarang" | Bila order sempat diterima, order yang sama ditemukan; **tidak pernah dua order** di daftar | |
| 3 | Ulangi di Dana virtual | Satu transfer, bukan dua | |
| 4 | Ulangi di Tulis postingan dan Bantuan | Draf tidak hilang; pesan meminta cek dulu sebelum kirim lagi | |
| 5 | Matikan API saat layar terbuka | Pemberitahuan offline/basi; tidak ada Rp0 palsu | |
| 6 | Matikan Wi-Fi dan data HP di daftar Order, tunggu, lalu nyalakan lagi | Bilah offline muncul lalu hilang; daftar dimuat ulang sendiri | |

## 5. Di luar jam bursa

Jam bursa: Senin–Kamis 09:00–12:00 dan 13:30–15:50 WIB; Jumat 09:00–11:30 dan 14:00–15:50 WIB.

- [ ] Order baru berstatus `QUEUED` dan ditampilkan apa adanya, tanpa disebut "terisi".
- [ ] Batal order QUEUED langsung melepas dana yang ditahan.

## 6. Pemeriksaan umum

- [ ] Tidak ada layar merah (red box) atau peringatan kuning di Expo Go.
- [ ] Log Metro tidak berisi `console.error`, token, kata sandi, atau kode.
- [ ] Label Simulasi ada di setiap layar.
- [ ] Ukuran teks HP diperbesar (Pengaturan HP → Ukuran font maks.): teks tidak terpotong.
- [ ] Beranda → Diskusi komunitas: avatar, nama, dan tanggal rapi di atas isi postingan; tidak ada teks bertumpuk.
- [ ] Ukuran teks app Terbesar: Beranda, Portofolio, Beli, dan Dana virtual tidak punya kata terbelah atau angka terpotong.
- [ ] Tombol mudah ditekan (minimal 48 dp).
- [ ] Tema Perangkat mengikuti mode gelap HP, juga saat diganti ketika app terbuka.
- [ ] Tidak ada teks Indonesia yang tertinggal di mode English, selain isi dari server.
- [ ] Diuji di Android dan iOS (bila ada).

## 7. Bila gagal

Lihat `docs/RENCANA-KERJA.md` §11 "Pemecahan masalah". Keterbatasan yang memang belum dibuat ada di §10, jadi tidak perlu dilaporkan sebagai bug.
