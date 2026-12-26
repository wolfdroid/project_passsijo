---
source_code: SIMULATOR_RULES
title: "Aturan Simulator BIONS"
publisher: "Tim BIONS (simulasi)"
license_reference: "Internal: aturan simulator BIONS, versi 2.0 (diambil dari BIONS Developer Guide dan README backend)"
version: "2.1"
canonical_url: null
---

## Apa itu simulator BIONS

BIONS adalah simulator perdagangan saham. Uang, saham, dan harga di dalamnya bersifat simulasi. Harga dibentuk dari data sintetis, bukan dari bursa sungguhan. Tidak ada uang sungguhan yang berpindah dan tidak ada transaksi nyata.

## Satu lot itu berapa lembar

Satu lot berisi 100 lembar saham. Jumlah lembar pada pesanan harus kelipatan 100. Contoh: 100, 200, dan 300 lembar diterima. 150 lembar ditolak.

## Jenis pesanan yang tersedia

BIONS saat ini hanya menerima pesanan LIMIT DAY.

- LIMIT berarti kamu menentukan harga batas. Pesanan beli hanya terisi di harga itu atau lebih rendah. Pesanan jual hanya terisi di harga itu atau lebih tinggi.
- DAY berarti pesanan berlaku hanya sampai sesi perdagangan hari itu selesai.

## Harga saham dan batas harga

Harga hanya bisa berada di fraksi harga (tick) yang berlaku. Contohnya, di atas Rp5.000 harga bergerak per Rp25. Harga juga tidak boleh keluar dari batas harga harian di sekitar harga acuan. Pesanan dengan harga yang melanggar salah satu aturan ini ditolak.

## ARA dan ARB di simulator

ARA (auto reject atas) dan ARB (auto reject bawah) adalah batas harga tertinggi dan terendah untuk pesanan dalam satu hari. Pesanan dengan harga di luar batas itu ditolak. Di BIONS, batasnya dihitung dari harga acuan hari itu:

- Harga acuan di bawah Rp200: naik atau turun paling banyak 35%.
- Harga acuan Rp200 sampai di bawah Rp5.000: paling banyak 25%.
- Harga acuan Rp5.000 atau lebih: paling banyak 20%.

Hasilnya dibulatkan ke fraksi harga yang berlaku. Persentase ini adalah aturan simulator dan bisa berbeda dari aturan bursa.

## Jam perdagangan di simulator

Semua jam memakai WIB. Pesanan hanya bisa terisi selama sesi 1 dan sesi 2.

- Senin sampai Kamis: sesi 1 pukul 09.00-12.00 dan sesi 2 pukul 13.30-15.50.
- Jumat: sesi 1 pukul 09.00-11.30 dan sesi 2 pukul 14.00-15.50.

Pesanan yang dibuat saat istirahat menunggu sesi 2. Perdagangan hari itu berakhir pukul 16.00. Pesanan yang dibuat setelahnya antre untuk hari bursa berikutnya. Simulator tutup pada hari Sabtu, Minggu, dan hari libur di kalender simulasi.

## Kenapa pesanan masih antre

Pesanan yang dibuat di luar jam sesi perdagangan berstatus QUEUED dan dikirim ke sesi berikutnya. Pesanan yang dibuat saat sesi berjalan langsung diproses, tetapi tetap menunggu harga pasar yang sesuai dengan harga limit. Pesanan yang belum terisi akan terus menunggu sampai terisi, dibatalkan, atau berakhir saat sesi tutup.

## Arti status pesanan

- QUEUED: menunggu sesi perdagangan berikutnya.
- PENDING_ACK: pesanan sudah diterima dan menunggu konfirmasi sistem.
- WORKING: pesanan aktif di pasar simulasi dan belum terisi.
- PARTIALLY_FILLED: sebagian lembar sudah terisi dan sisanya masih aktif.
- FILLED: seluruh lembar sudah terisi.
- CANCELED: pesanan dibatalkan. Bagian yang sudah terisi tetap tercatat.
- EXPIRED: pesanan DAY yang belum terisi penuh berakhir setelah sesi tutup. Dana atau saham yang ditahan untuk pesanan itu dilepas.
- REJECTED: pesanan ditolak, misalnya karena saham sedang disuspensi atau harga di luar batas harga hari itu. Dana atau saham yang ditahan dilepas.
- UNKNOWN: status belum pasti. Sistem memeriksanya lagi dari catatan pengisian.

## Dana dan saham yang ditahan

Saat pesanan beli dibuat, nilai pesanan ditambah perkiraan biaya ditahan dari dana yang bisa dipakai. Saat pesanan jual dibuat, lembar saham yang akan dijual ditahan sehingga tidak bisa dijual dua kali. Penahanan dilepas ketika pesanan terisi, dibatalkan, ditolak, atau berakhir.

## Settlement T+2

Settlement adalah penyelesaian transaksi. Di BIONS, settlement terjadi pukul 08.00 WIB pada hari bursa kedua setelah transaksi. Contoh: pembelian hari Senin diselesaikan hari Rabu.

- Setelah pembelian terisi, saham sudah ada di portofolio, tetapi baru bisa dijual setelah settlement.
- Setelah penjualan terisi, uang hasil penjualan baru bisa dipakai atau ditarik setelah settlement.

## Biaya transaksi

Biaya dihitung dari jadwal biaya yang berlaku. Perkiraan biaya dihitung saat pesanan dibuat, lalu dihitung ulang untuk setiap bagian yang terisi. Setiap transaksi terisi mencatat biayanya sendiri, dan biaya itu muncul di rincian order serta konfirmasi transaksi.

- Pesanan yang dibuat sampai 31 Desember 2026: beli 0,15% dan jual 0,25% dari nilai transaksi.
- Pesanan yang dibuat mulai 1 Januari 2027: beli 0,13% dan jual 0,23% dari nilai transaksi.

Biaya jual lebih tinggi karena sudah termasuk pajak 0,1%. Tidak ada biaya minimum.

## Harga di simulator

Harga simulasi bergerak acak dalam batas harian. Semua pengguna melihat harga yang sama. Harga ini tidak mengikuti kondisi pasar nyata, sehingga tidak bisa dipakai sebagai acuan keputusan investasi. Pembelian terisi di harga jual pasar simulasi (ask). Penjualan terisi di harga beli pasar simulasi (bid).

## Run simulasi dan memulai run baru

Run adalah satu putaran latihan di simulator, dengan kas, saham, dan riwayatnya sendiri. Setiap run dimulai dengan dana simulasi Rp100.000.000. Memulai run baru menutup run yang sedang berjalan dan tidak bisa diurungkan. Riwayat run lama tetap tersimpan.

Run baru hanya bisa dimulai setelah tidak ada lagi pesanan yang masih terbuka, transfer yang masih diproses, atau transaksi yang menunggu settlement.

## Profil risiko di BIONS

Profil risiko adalah hasil dari 5 pertanyaan tentang tujuan, jangka waktu, dan pengalamanmu. Hasilnya Konservatif, Moderat, atau Agresif, dan berlaku 12 bulan. Profil risiko yang masih berlaku diperlukan untuk membuka akun simulasi.

Profil ini hanya untuk latihan. Hasilnya tidak membatasi saham yang bisa kamu beli dan bukan penilaian kesesuaian investasi yang resmi.
