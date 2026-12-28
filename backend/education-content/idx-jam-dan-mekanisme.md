---
source_code: INVESTING_BASICS
title: "Mekanisme dan Jam Perdagangan"
publisher: "Bursa Efek Indonesia (IDX), diringkas tim BIONS"
license_reference: "Ringkasan dengan kata-kata sendiri dari halaman resmi IDX, diakses 28 Desember 2026"
version: "1.0"
canonical_url: "https://www.idx.co.id/id/produk/mekanisme-dan-jam-perdagangan"
---

## Jam perdagangan di Bursa Efek Indonesia

Ini jam di bursa sungguhan (WIB). Jam simulator BIONS ada di pelajaran tersendiri.

- Prapembukaan: pukul 08.45 sampai sebelum 09.00.
- Sesi 1: Senin-Kamis 09.00-12.00, Jumat 09.00-11.30.
- Sesi 2: Senin-Kamis 13.30-15.50, Jumat 14.00-15.50.
- Prapenutupan: 15.50 sampai sekitar 16.02.
- Pascapenutupan: 16.02-16.15, transaksi hanya di harga penutupan.

Bursa libur pada akhir pekan dan hari libur bursa.

## Prapembukaan dan prapenutupan di bursa

Pada dua waktu ini pesanan dikumpulkan dulu, lalu dipertemukan sekaligus di satu harga. Harga itu menjadi harga pembukaan atau harga penutupan, dan dipilih dari harga yang bisa mempertemukan volume paling banyak.

Menjelang akhir pengumpulan ada masa tanpa pembatalan (non-cancellation period), mulai pukul 08.56 dan 15.56. Pesanan baru masih boleh masuk, tetapi yang sudah masuk tidak bisa diubah atau ditarik. Tujuannya mencegah pesanan pura-pura yang ditarik di detik terakhir.

## Pasar reguler, tunai, dan negosiasi

- Reguler: tempat transaksi sehari-hari dalam satuan lot. Uang dan saham diselesaikan dua hari bursa kemudian (T+2).
- Tunai: diselesaikan pada hari yang sama (T+0), hanya buka di sesi 1.
- Negosiasi: pembeli dan penjual menyepakati harga sendiri. Tidak harus kelipatan lot, dan waktu penyelesaiannya sesuai kesepakatan.

Kalau membeli saham lewat aplikasi sekuritas, umumnya kamu memakai pasar reguler.

## Pesanan mana yang didahulukan di bursa

Bursa memakai dua urutan. Pertama harga: pesanan beli dengan harga lebih tinggi dan pesanan jual dengan harga lebih rendah didahulukan. Kedua waktu: kalau harganya sama, yang masuk lebih dulu dilayani lebih dulu.

Contoh: ada dua pesanan beli di Rp1.000 dan satu di Rp1.005. Yang Rp1.005 dilayani dulu, lalu pesanan Rp1.000 yang lebih awal masuk.

## Fraksi harga di Bursa Efek Indonesia

Fraksi harga (tick) adalah jarak terkecil antarharga saham:

- Di bawah Rp200: Rp1.
- Rp200 sampai di bawah Rp500: Rp2.
- Rp500 sampai di bawah Rp2.000: Rp5.
- Rp2.000 sampai di bawah Rp5.000: Rp10.
- Rp5.000 ke atas: Rp25.

Contoh: saham di harga Rp1.000 bisa dipesan di Rp1.005, tetapi tidak di Rp1.003.

## Batas ARA dan ARB di Bursa Efek Indonesia

Ini batas di bursa sungguhan untuk Papan Utama, Pengembangan, dan Ekonomi Baru, dihitung dari harga acuan. Batas di simulator BIONS berbeda.

- Harga Rp15 sampai Rp200: naik paling banyak 35%, turun paling banyak 7%.
- Di atas Rp200 sampai Rp5.000: naik 25%, turun 7%.
- Di atas Rp5.000: naik 20%, turun 7%.

Untuk Papan Akselerasi dan Pemantauan Khusus, saham di atas Rp10 bisa naik atau turun 10%. Pesanan di luar batas ditolak otomatis.

## Bagaimana transaksi bursa diselesaikan (kliring dan T+2)

Setelah transaksi terjadi, KPEI menghitung kewajiban tiap sekuritas dan menjamin penyelesaiannya di pasar reguler dan tunai. Lalu saham dan uang dipindahkan lewat rekening di KSEI. Di pasar reguler ini selesai pada hari bursa kedua setelah transaksi (T+2).

Contoh: transaksi hari Kamis selesai hari Senin, kalau tidak ada hari libur di antaranya.

## Apa itu market order di bursa

Market order adalah pesanan tanpa menentukan harga: langsung dipertemukan dengan harga terbaik yang ada. Limit order kebalikannya: kamu menentukan harga dan menunggu antrean. Jenis market order di bursa:

- FAK (fill and kill): yang bisa terisi diisi, sisanya batal.
- FOK (fill or kill): harus terisi semua, kalau tidak batal semua.
- MTL (market to limit): sisanya menjadi limit order.

Risikonya, harga yang didapat bisa lebih buruk dari perkiraan saat antreannya tipis. Simulator BIONS hanya menyediakan limit order.

## Syarat dan risiko transaksi margin

Transaksi margin berarti membeli saham dengan sebagian dana pinjaman sekuritas. Di bursa, hanya saham dalam daftar margin yang boleh, dan kamu perlu rekening khusus serta jaminan awal.

Risikonya lebih besar dari membeli biasa: ada bunga, dan kerugian dihitung dari seluruh nilai saham. Contoh: modal Rp10 juta ditambah pinjaman Rp10 juta. Kalau saham turun 20%, ruginya Rp4 juta atau 40% dari modalmu, belum termasuk bunga.
