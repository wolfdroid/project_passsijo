# Keputusan Database untuk Backend

Tanggal: 2 Desember 2026 · Berlaku untuk backend Node.js/Express (developer guide v2.0) · Status: disetujui

Dokumen ini mencatat keputusan yang menutup pertanyaan terbuka antara developer guide v2.0 dan skema di repo ini. Perubahan skemanya ada di `docs/starter-changes.md` (bagian "Perubahan untuk backend").

## Ringkasan

| No | Topik | Keputusan |
| --- | --- | --- |
| 1 | Skema database | Backend memakai `PASSSIJO_DEV @ FREEPDB1` di container `oracle-alp`. `ALP_DEV` hanya salinan lab. |
| 2 | Sumber kebenaran skema | Generator Python (`tools/changes_v11.py`, `tools/seed_v11.py` → `tools/schema_v11.json` → `db/*.sql`). Tidak memakai Flyway atau migrasi tulis-tangan. File `db/*.sql` tidak diedit manual. |
| 3 | Login | Login lokal dengan bcrypt (`BNS_APP_USERS.password_hash`), sesi di `BNS_AUTH_SESSION`, refresh token berotasi di `BNS_REFRESH_TOKEN`. Password demo diisi skrip seed backend, bukan skrip database. |
| 4 | Retry aman dan worker | Hasil request keuangan disimpan di `BNS_API_IDEMPOTENCY`. `BNS_OUTBOX_EVENT` punya status, klaim, lease dan fencing untuk worker. |
| 5 | Kalender | Kalender bursa simulasi sampai 2027-12-31, 6 fase untuk setiap hari bursa. |
| 6 | Waktu settlement | Lihat bagian "Settlement". |
| 7 | Aturan simulator | Lihat bagian "Simulator". |
| 8 | `06-transaksi.sql` | Komentar sesudah `;` dipindah ke baris sendiri supaya jalan di SQL\*Plus. |
| 9 | Vector store / RAG | Ditunda. Tim akan membangun RAG sendiri nanti. `BNS_DOCUMENT_CHUNK` sudah menyimpan potongan teks, `embedding_model` dan `embedding_ref`; Oracle 26ai punya tipe `VECTOR` bila nanti dipilih. |

## Settlement

- Hari jatuh tempo = hari bursa ke-N sesudah tanggal transaksi, menghitung hanya hari dengan `is_settlement_day = 1` (N = `instrument_rule.settlement_days`, saat ini 2). Tidak pernah menambah hari kalender.
- Jam settlement diambil dari aturan simulator run: `simulation_policy.settlement_local_minute`. Aturan aktif `SIM-RULES-1.2`: **08:00 WIB** (01:00 UTC), sebelum pra-pembukaan, sehingga kas yang settle bisa dipakai sejak pembukaan hari itu. Saham bisa dijual sejak order belinya terisi, tanpa menunggu settlement (keputusan 0014).
- Saat eksekusi, backend mengisi `trade_settlement.due_session_id` dan `due_at` (UTC). Worker settlement memilih baris `PENDING` dengan `due_at <= now`, termasuk yang terlambat setelah downtime, dan memposting satu jurnal per settlement secara idempoten.
- Database menolak settlement sebelum `due_at` (`ck_bns_trade_settlement_due`), dan `bns_cek_validasi` memeriksa bahwa `due_at` jatuh di tanggal hari jatuh tempo.
- Data contoh lama (run 1–4, aturan 1.0/1.1) settle pukul 17:00 WIB dan tetap begitu; aturan baru hanya berlaku untuk run baru.

## Simulator

Aturan disimpan berversi di `BNS_SIMULATION_POLICY`; setiap `paper_run` menunjuk satu versi dan tidak berganti selama run berjalan. Versi aktif `SIM-RULES-1.2`:

| Aturan | Nilai |
| --- | --- |
| Kas awal run baru | Rp100.000.000 (jurnal SEED) |
| Batas top-up | Rp100.000.000 per hari bursa |
| Batas penarikan | Kas yang bisa ditarik (settled cash − reservasi beli − utang beli − penarikan diproses) |
| Batas nilai satu order | Rp1.000.000.000 (daya beli tetap berlaku) |
| Harga | Random walk dari seed run: setiap 5 detik selama SESSION_1 dan SESSION_2, peluang bergerak 30%, maksimal 2 fraksi harga per gerakan, dibulatkan ke fraksi harga yang sah dan dibatasi auto-reject dari `instrument_rule`. Bid = harga terakhir − 1 fraksi, ask = harga terakhir. Semua pengguna melihat pasar yang sama; harga disimpan di `market_quote` dengan `source_sequence`. |
| Pencocokan | Pengguna tidak saling bertransaksi; order dicocokkan dengan kuotasi sintetis. BELI tereksekusi di harga ask bila ask ≤ limit; JUAL di harga bid bila bid ≥ limit. |
| Likuiditas | Setiap kuotasi menyediakan 10–200 lot (acak dari seed), sehingga order besar tereksekusi sebagian-sebagian. |
| Syarat eksekusi | Fase dengan `allows_matching = 1`, kuotasi paling tua 15 detik, saham tidak disuspensi. Order yang sudah diterima tetap dicocokkan walaupun kontrol `ORDER_SUBMISSION` atau `MARKET_DATA` sedang dimatikan (panduan 20.2): `ORDER_SUBMISSION` hanya menahan order baru, dan tanpa `MARKET_DATA` tidak ada kuotasi baru, jadi order menunggu kuotasi segar. Tidak ada lelang pembukaan. |
| Biaya | `BNS_FEE_SCHEDULE` SIM-FEE, versi terbaru yang sudah berlaku saat order dibuat; order memakai versi itu untuk semua eksekusinya. v1 (sampai 31 Desember 2026): beli 0,15% (broker 0,12% + bursa 0,03%), jual 0,25% (+ pajak 0,1%). v2 (mulai 1 Januari 2027): beli 0,13% (broker 0,10% + bursa 0,03%), jual 0,23%. Dibulatkan half-up ke 2 desimal, tanpa minimum. |

Angka acak diambil dari seed run dan urutan kuotasi, bukan `Math.random()`, supaya satu run bisa diputar ulang. Perubahan aturan dibuat sebagai versi baru di `tools/seed_v11.py`, bukan dengan mengubah versi yang sudah dipakai.
