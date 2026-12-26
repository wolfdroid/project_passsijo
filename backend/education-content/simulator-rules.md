---
source_code: SIMULATOR_RULES
title: "Aturan Simulator BIONS"
publisher: "Tim BIONS (simulasi)"
license_reference: "Internal: aturan simulator BIONS, versi 2.0 (diambil dari BIONS Developer Guide dan README backend)"
version: "2.0"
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

## Harga di simulator

Harga simulasi bergerak acak dalam batas harian. Semua pengguna melihat harga yang sama. Harga ini tidak mengikuti kondisi pasar nyata, sehingga tidak bisa dipakai sebagai acuan keputusan investasi. Pembelian terisi di harga jual pasar simulasi (ask). Penjualan terisi di harga beli pasar simulasi (bid).
