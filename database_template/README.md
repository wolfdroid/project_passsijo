# BIONS — Invest, Learn, Connect · ALP Database Group BIONS

Ide: `BIONS — Invest, Learn, Connect` · Tema: `Perbankan` · Awalan tabel: `BNS_` · Anggota: `TODO: isi nama panggilan dan peran setiap anggota`

Repo ini berisi database ALP group dari sesi 21–23. Database dipresentasikan di akhir sesi 24, lalu diserahkan ke pengajar backend (Node.js/Express).

Titik awalnya adalah ERD starter lab dan **BIONS ERD v1.0**. Versi di repo ini adalah **ERD v1.1**: 118 tabel dan 216 foreign key (tabel ke-117, `BNS_STORED_FILE`, ditambahkan di slice D2 untuk unggahan; tabel ke-118, `BNS_PUSH_REGISTRATION`, di slice E1 untuk token push). Empat tabel terakhir (`BNS_AUTH_SESSION`, `BNS_REFRESH_TOKEN`, `BNS_API_IDEMPOTENCY`, `BNS_SIMULATION_POLICY`) serta kolom login, outbox dan jatuh tempo settlement ditambahkan 2 Desember 2026 untuk kebutuhan backend; lihat bagian "Perubahan untuk backend" di `docs/starter-changes.md`. Keputusan di baliknya ada di `docs/keputusan-backend.md`.

Semua data simulasi: kode bertanda `SIM` atau `UJI`, email `example.com`, tanpa data nasabah atau data internal bank.

Semua file di `db/` dan `docs/` dibuat dari **satu definisi skema** (`tools/schema_v11.json`). Karena itu ERD, data dictionary, DDL dan PDF selalu sama. Cara membuat ulang dijelaskan di bagian [Membuat ulang dari definisi skema](#membuat-ulang-dari-definisi-skema).

## Alur project

Hasil tiap sesi masuk ke repo ini, lalu repo diserahkan ke sesi backend:

```mermaid
---
config:
  look: classic
  flowchart:
    wrappingWidth: 260
---
flowchart LR
  s21["Sesi 21<br/>Tahap 1<br/>ERD + data dictionary"]
  s22["Sesi 22<br/>Tahap 2<br/>tabel + data contoh"]
  s23["Sesi 23<br/>Tahap 3<br/>laporan + index"]
  s24["Sesi 24<br/>16.00<br/>presentasi group"]
  be["Sesi backend<br/>Node.js/Express"]
  s21 -->|data dictionary| s22
  s22 -->|tabel + data| s23
  s23 -->|README + bukti cek| s24
  s24 -->|repo group| be
  style s21 fill:#1C4587,color:#fff,stroke:#1C4587
  style s22 fill:#F06634,color:#fff,stroke:#F06634
  style s23 fill:#1C4587,color:#fff,stroke:#1C4587
  style s24 fill:#F06634,color:#fff,stroke:#F06634
  style be fill:#1C4587,color:#fff,stroke:#1C4587
```

## Masalah dan pengguna

**Ide:** BIONS baru menggabungkan tiga hal dalam satu aplikasi:

- **Simulasi trading saham** dengan uang virtual dan aturan bursa yang realistis.
- **Riset dan edukasi** dengan asisten AI yang selalu menunjukkan sumbernya.
- **Komunitas investor** yang dimoderasi.

Investor pemula bisa belajar tanpa risiko uang sungguhan, dan nasabah wondr bisa masuk dengan identitas wondr.

| Posisi ide | Isi |
| --- | --- |
| Jenis ide | `Integrasi produk BNI yang sudah ada` |
| Produk BNI yang dikaitkan | BIONS by BNI Sekuritas dan wondr by BNI |
| Titik integrasi di database | `BNS_CONSENT_POLICY.purpose_code` (`WONDR_IDENTITY_SHARE`, `WONDR_PORTFOLIO_DISPLAY`); `BNS_PAPER_TRANSFER.simulated_bank_label` (dompet demo wondr untuk isi saldo/tarik dana virtual); `BNS_EXTERNAL_ACCOUNT_LINK` dan tabel Integration lain (tahap FUTURE, semua provider `DISABLED`) |

Integrasi disimulasikan di database group dengan data `SIM`, tanpa API atau data nasabah sungguhan.

| Pengguna | Kebutuhan |
| --- | --- |
| Nasabah BNI pemula (role `CUSTOMER`) | Belajar dan mencoba beli/jual saham tanpa risiko; memahami biaya, T+2 dan kenapa order ditolak |
| Investor BIONS (role `CUSTOMER`) | Menguji strategi, membaca riset, berdiskusi, dan bertanya ke AI tentang portofolio sendiri |
| Analis riset (`STAFF` + `RESEARCH_PUBLISHER`) | Menerbitkan, mengoreksi dan mengarsipkan riset dengan pengungkapan konflik |
| Moderator (`STAFF` + `MODERATOR`) | Meninjau laporan dan flag otomatis, mengambil keputusan, menangani banding |
| Support (`STAFF` + `SUPPORT`) | Menangani kasus nasabah sesuai SLA |
| Operasional, AI dan admin (`STAFF` + `TRADING_OPS`, `AI_OPS`, `SECURITY_OPS`, `ADMIN`) | Rekonsiliasi order, mematikan kemampuan AI atau layanan saat insiden, dan memberi akses sementara |

## Fitur MVP

1. Login dengan role `CUSTOMER`, `STAFF`, `SYSTEM`. Tugas staf diberikan lewat `BNS_USER_ROLE` dengan masa berlaku.
2. Pembukaan akun simulasi: pengajuan, profil risiko, verifikasi perangkat baru.
3. Persetujuan data (consent) dan syarat layanan.
4. Data pasar: saham, sektor, papan, notasi khusus, statistik harian, indeks, orderbook, suspensi, watchlist.
5. Isi saldo dan tarik dana virtual dengan buku besar double-entry. Hasil jual belum bisa dipakai sebelum settlement.
6. Order LIMIT dengan reservasi dana/saham: antre, eksekusi sebagian, batal, kedaluwarsa, rekonsiliasi status, settlement T+2.
7. Portofolio, konfirmasi transaksi dan laporan bulanan dengan rincian biaya.
8. Riset berversi, ide trading dan alur terbit.
9. Komunitas: topik, postingan, laporan, moderasi, banding, pembatasan.
10. Asisten AI dengan sitasi, saklar kemampuan dan evaluasi.
11. Support, notifikasi, insiden, audit dan analitik agregat.

## Cara menjalankan

1. Pastikan container `oracle-alp` jalan (`docker ps` menunjukkan `(healthy)`). Perlu Oracle Database **23ai**: skrip memakai `DROP ... IF EXISTS` dan nama constraint lebih dari 30 karakter.
2. Buka `db/00-run-all.sql` di VS Code, pasang koneksi `PASSSIJO_DEV @ FREEPDB1` (skema yang dipakai backend), tekan **F5**.
   - Belum punya container atau user `PASSSIJO_DEV`, atau ingin lewat command line tanpa VS Code? Ikuti langkah 2–4 di [`README.md`](../README.md) di folder utama (sudah diuji dari nol).
   - Lewat SQL\*Plus, selalu pakai `NLS_LANG=AMERICAN_AMERICA.AL32UTF8`. Tanpa itu skrip tetap jalan tanpa error, tetapi teks seperti `—` tersimpan rusak (`���`).
3. Hasil akhir: 118 tabel BNS_ dengan total **57.858 baris**. Angka ini sudah dicocokkan di Oracle (4 Desember 2026, lihat [Bukti cek](#bukti-cek)). Ringkasan:
   - `BNS_TRADE_ORDER`: 50.009 baris (9 SIM + 50.000 UJI).
   - `BNS_APP_USERS`: 510; `BNS_INVESTMENT_ACCOUNT`: 503; `BNS_PAPER_RUN`: 504.
   - `BNS_TRADING_SESSION`: 1.095 (kalender 2025–2027).
   - `BNS_SESSION_PHASE`: 4.656 (6 fase untuk setiap 776 hari bursa).
   - Setiap tabel lain: 3–28 baris.
4. Test aturan data: `db/03-test-invalid.sql`, **F5**. Semua 15 perintah harus ditolak (13 oleh constraint, 2 oleh trigger jurnal `ORA-20101` dan `ORA-20103`).
5. Test transaksi: `db/06-transaksi.sql`, **F5**. Skenario A di-COMMIT, skenario B ditolak `ORA-02290` lalu di-ROLLBACK. Skenario A menambah 3 baris (order, event, reservasi), jadi total menjadi 57.861 baris. Skrip ini juga bisa dijalankan dengan SQL\*Plus.

### Data referensi dan data demo (panduan developer D17)

Data contoh sekarang dibagi menjadi dua file:

| File | Isi | Dimuat oleh |
| --- | --- | --- |
| `02a-reference.sql` | Data yang dibutuhkan aplikasi untuk berjalan: peran, kalender bursa + fase sesi, saham dan aturannya, data pasar simulasi (harga awal), kebijakan simulasi, jadwal biaya, kebijakan persetujuan, katalog | `00-run-all.sql` dan `00-run-reference.sql` |
| `02b-demo.sql` | Cerita demo: pengguna `sim.*`, akun, order, jurnal, postingan, percakapan AI, kasus support, dan seterusnya | Hanya `00-run-all.sql` (DEV dan TEST) |

- Daftar tabel referensi ada di `tools/seed_v11.py` (`REFERENCE_TABLES`). Tabel lain otomatis masuk data demo.
- Generator menolak membuat file bila ada baris referensi yang menunjuk tabel demo, jadi `02a-reference.sql` selalu bisa dimuat sendiri.
- `00-run-all.sql` memuat kedua file, jadi hasilnya sama seperti dulu: 118 tabel, **57.858 baris** (57.848 sebelum tipe notifikasi `DOCUMENT_READY` di slice C2, 57.849 sebelum dua tipe notifikasi komunitas di slice D1, 57.851 sebelum data demo unggahan di slice D2, 57.856 sebelum token push dan tipe notifikasi `NEW_DEVICE_SIGN_IN` di slice E1), pernyataan INSERT yang sama persis.
- `00-run-reference.sql` hanya memuat data referensi (tanpa `02b` dan tanpa data uji `04`): **5.896 baris**, tanpa pengguna, akun atau order. Pengguna staf pertama dibuat dari backend dengan `npm run staff:create` (bukan dari file SQL). Dari backend: `npm run db:build -- --yes --reference`.

### Upgrade tanpa menghapus data

Perubahan yang hanya menyentuh view (`05-laporan.sql`) atau trigger (`08-trigger.sql`) tidak perlu build ulang. Hentikan API dan worker, lalu dari folder `backend` jalankan `npm run db:upgrade`. Perintah ini:

1. menolak perintah apa pun selain `CREATE OR REPLACE VIEW/TRIGGER`, sebelum menjalankan apa pun;
2. menghitung baris setiap tabel `BNS_` sebelum dan sesudah; jumlahnya harus sama;
3. memastikan setiap view dan trigger VALID dan trigger ENABLED;
4. memastikan kolom yang dibutuhkan kode ada (kalau tidak, skema terlalu lama dan perlu build ulang);
5. menjalankan cek data (sama dengan `npm run check:data`).

Tabel atau kolom baru tetap perlu build ulang penuh (`00-run-all.sql`), yang menghapus semua data.

<details><summary>Jumlah baris per tabel (hasil yang diharapkan)</summary>

| Tabel | Jumlah |
| --- | --- |
| `BNS_APP_USERS` | 510 |
| `BNS_AUTH_IDENTITY` | 3 |
| `BNS_ROLE` | 9 |
| `BNS_USER_ROLE` | 7 |
| `BNS_DEVICE` | 4 |
| `BNS_DEVICE_VERIFICATION` | 4 |
| `BNS_PUSH_REGISTRATION` | 1 |
| `BNS_USER_PREFERENCE` | 3 |
| `BNS_AUTH_SESSION` | 4 |
| `BNS_REFRESH_TOKEN` | 6 |
| `BNS_CONSENT_POLICY` | 7 |
| `BNS_CONSENT_EVENT` | 10 |
| `BNS_ACCOUNT_APPLICATION` | 4 |
| `BNS_APPLICATION_EVENT` | 10 |
| `BNS_RISK_ASSESSMENT` | 4 |
| `BNS_VENUE` | 3 |
| `BNS_TRADING_SESSION` | 1.095 |
| `BNS_SESSION_PHASE` | 4.656 |
| `BNS_INSTRUMENT` | 6 |
| `BNS_INSTRUMENT_RULE` | 6 |
| `BNS_INSTRUMENT_SUSPENSION` | 3 |
| `BNS_SECTOR` | 5 |
| `BNS_INSTRUMENT_SECTOR_ASSIGNMENT` | 6 |
| `BNS_LISTING_BOARD` | 3 |
| `BNS_INSTRUMENT_BOARD_ASSIGNMENT` | 7 |
| `BNS_SPECIAL_NOTATION` | 3 |
| `BNS_INSTRUMENT_NOTATION_ASSIGNMENT` | 3 |
| `BNS_MARKET_DATASET` | 3 |
| `BNS_MARKET_QUOTE` | 8 |
| `BNS_MARKET_DAILY_BAR` | 4 |
| `BNS_MARKET_INDEX` | 3 |
| `BNS_INDEX_DAILY_BAR` | 3 |
| `BNS_ORDER_BOOK_SNAPSHOT` | 3 |
| `BNS_ORDER_BOOK_LEVEL` | 12 |
| `BNS_WATCHLIST` | 3 |
| `BNS_WATCHLIST_ITEM` | 5 |
| `BNS_COMPANY_FINANCIAL_SNAPSHOT` | 3 |
| `BNS_FINANCIAL_METRIC_DEFINITION` | 12 |
| `BNS_FINANCIAL_METRIC_VALUE` | 15 |
| `BNS_DIVIDEND_EVENT` | 3 |
| `BNS_INVESTMENT_ACCOUNT` | 503 |
| `BNS_SIMULATION_POLICY` | 3 |
| `BNS_PAPER_RUN` | 504 |
| `BNS_PAPER_CASH_ACCOUNT` | 4 |
| `BNS_LEDGER_ACCOUNT` | 18 |
| `BNS_LEDGER_JOURNAL` | 12 |
| `BNS_LEDGER_ENTRY` | 23 |
| `BNS_PAPER_TRANSFER` | 6 |
| `BNS_POSITION` | 3 |
| `BNS_PORTFOLIO_SNAPSHOT` | 3 |
| `BNS_SNAPSHOT_HOLDING` | 5 |
| `BNS_FEE_SCHEDULE` | 3 |
| `BNS_TRADE_ORDER` | 50.009 |
| `BNS_ORDER_EVENT` | 28 |
| `BNS_EXECUTION_FILL` | 4 |
| `BNS_FILL_CHARGE` | 9 |
| `BNS_ORDER_RESERVATION` | 8 |
| `BNS_TRADE_SETTLEMENT` | 4 |
| `BNS_GENERATED_DOCUMENT` | 4 |
| `BNS_DOCUMENT_GENERATION_EVENT` | 4 |
| `BNS_STORED_FILE` | 3 |
| `BNS_PUBLIC_PROFILE` | 4 |
| `BNS_COMMUNITY_POST` | 5 |
| `BNS_POST_REVISION` | 5 |
| `BNS_POST_INSTRUMENT` | 3 |
| `BNS_POST_ATTACHMENT` | 3 |
| `BNS_POST_REACTION` | 3 |
| `BNS_POST_BOOKMARK` | 3 |
| `BNS_PROFILE_RELATION` | 4 |
| `BNS_COMMUNITY_TOPIC` | 4 |
| `BNS_TOPIC_FOLLOW` | 3 |
| `BNS_POST_TOPIC` | 4 |
| `BNS_POST_RESEARCH_LINK` | 3 |
| `BNS_CONTENT_REPORT` | 3 |
| `BNS_AUTOMATED_CONTENT_FLAG` | 3 |
| `BNS_MODERATION_ACTION` | 4 |
| `BNS_USER_RESTRICTION_EVENT` | 3 |
| `BNS_RESEARCH_DOCUMENT` | 5 |
| `BNS_DOCUMENT_VERSION` | 6 |
| `BNS_DOCUMENT_CHUNK` | 5 |
| `BNS_DOCUMENT_INSTRUMENT` | 4 |
| `BNS_RESEARCH_ACCESS_GRANT` | 3 |
| `BNS_RESEARCH_AUTHOR` | 3 |
| `BNS_DOCUMENT_AUTHOR` | 5 |
| `BNS_RESEARCH_WORKFLOW_EVENT` | 9 |
| `BNS_TRADING_IDEA` | 3 |
| `BNS_AI_CONVERSATION` | 4 |
| `BNS_AI_MESSAGE` | 9 |
| `BNS_AI_MODEL_RELEASE` | 3 |
| `BNS_AI_RUN` | 5 |
| `BNS_AI_TOOL_CALL` | 4 |
| `BNS_AI_ANSWER_PART` | 8 |
| `BNS_AI_CITATION` | 6 |
| `BNS_AI_FEEDBACK` | 3 |
| `BNS_AI_FEEDBACK_REVIEW` | 3 |
| `BNS_AI_CAPABILITY` | 5 |
| `BNS_AI_CAPABILITY_EVENT` | 3 |
| `BNS_AI_EVALUATION_RUN` | 3 |
| `BNS_AI_EVALUATION_RESULT` | 4 |
| `BNS_NOTIFICATION_TYPE` | 12 |
| `BNS_NOTIFICATION_PREFERENCE` | 4 |
| `BNS_NOTIFICATION` | 5 |
| `BNS_NOTIFICATION_DELIVERY` | 4 |
| `BNS_SUPPORT_CASE` | 4 |
| `BNS_SUPPORT_MESSAGE` | 5 |
| `BNS_AUDIT_EVENT` | 4 |
| `BNS_OUTBOX_EVENT` | 4 |
| `BNS_API_IDEMPOTENCY` | 4 |
| `BNS_SERVICE_CONTROL_EVENT` | 3 |
| `BNS_INCIDENT` | 3 |
| `BNS_INCIDENT_EVENT` | 6 |
| `BNS_ANALYTICS_BUCKET` | 3 |
| `BNS_INTEGRATION_PROVIDER` | 3 |
| `BNS_EXTERNAL_ACCOUNT_LINK` | 3 |
| `BNS_EXTERNAL_ORDER_MAP` | 3 |
| `BNS_EXTERNAL_BALANCE_SNAPSHOT` | 3 |
| `BNS_INTEGRATION_INBOX` | 3 |
| `BNS_RECONCILIATION_ISSUE` | 3 |

</details>

Isi folder `db/` dan urutan yang dipanggil `00-run-all.sql`:

```mermaid
---
config:
  look: classic
  flowchart:
    wrappingWidth: 260
---
flowchart TB
  run["00-run-all.sql · F5"]
  run -->|1| f01["01-ddl.sql<br/>118 tabel + constraint · sesi 22"]
  run -->|2| f02["02a-reference.sql<br/>data referensi: peran, kalender, saham · sesi 22"]
  run -->|3| f02b["02b-demo.sql<br/>data contoh SIM (pengguna, order) · sesi 22"]
  run -->|4| f04["04-test-data.sql<br/>50.000 order UJI · sesi 23"]
  run -->|5| f05["05-laporan.sql<br/>4 view · sesi 23"]
  run -->|6| f07["07-index.sql<br/>index + plan · sesi 23"]
  run -->|7| f08["08-trigger.sql<br/>kunci jurnal POSTED"]
  subgraph sendiri["Dijalankan sendiri, tidak lewat 00-run-all.sql"]
    f03["03-test-invalid.sql<br/>15 perintah harus ditolak · sesi 22"]
    f06["06-transaksi.sql<br/>COMMIT dan ROLLBACK · sesi 23"]
  end
  f04 ~~~ sendiri
  style sendiri fill:#EEF3FA,stroke:#1C4587,color:#1B3868
  style run fill:#1C4587,color:#fff,stroke:#1C4587
  style f01 fill:#1C4587,color:#fff,stroke:#1C4587
  style f02 fill:#1C4587,color:#fff,stroke:#1C4587
  style f02b fill:#1C4587,color:#fff,stroke:#1C4587
  style f04 fill:#F06634,color:#fff,stroke:#F06634
  style f05 fill:#F06634,color:#fff,stroke:#F06634
  style f07 fill:#F06634,color:#fff,stroke:#F06634
  style f08 fill:#1C4587,color:#fff,stroke:#1C4587
  style f03 fill:#1C4587,color:#fff,stroke:#1C4587
  style f06 fill:#F06634,color:#fff,stroke:#F06634
```

## ERD

Gambar di bawah adalah `docs/erd.drawio.png`: 112 tabel dengan semua kolom, dikelompokkan per domain. Gambar ini dan diagram SVG belum memuat enam tabel yang ditambahkan sesudahnya: empat tabel backend (2 Desember 2026), `BNS_STORED_FILE` (slice D2) dan `BNS_PUSH_REGISTRATION` (slice E1). Perlu Graphviz untuk membuatnya ulang; data dictionary, DBML dan `relationships.csv` sudah memuatnya. File PNG ini membawa diagram draw.io di dalamnya, jadi bisa dibuka dan diedit di VS Code (Draw.io Integration). Versi XML-nya ada di `docs/erd.drawio`.

Dokumen lengkap ada di `docs/erd-v1.1/BIONS_ERD_and_Data_Dictionary_v1.1.pdf` (versi ringkas: `_Core`, `_MVP`, `_Lengkap` di folder yang sama): 17 diagram domain, kamus data, registri relasi dan bukti validasi. Daftar perubahan dari starter ada di `docs/starter-changes.md`.

![ERD](docs/erd.drawio.png)

Relasi utama (seluruh 216 relasi ada di `docs/erd-v1.1/relationships.csv` dan di bagian "Relasi dari tabel ini" pada `docs/data-dictionary.md`):

| Relasi | Arti |
| --- | --- |
| `BNS_APP_USERS 1:N BNS_INVESTMENT_ACCOUNT` | Satu pengguna punya akun simulasi |
| `BNS_APP_USERS 1:N BNS_USER_ROLE`, `BNS_ROLE 1:N BNS_USER_ROLE` | Tugas staf diberikan per role dengan masa berlaku |
| `BNS_CONSENT_POLICY 1:N BNS_CONSENT_EVENT` | Setiap keputusan persetujuan merujuk teks kebijakan versi tertentu |
| `BNS_INVESTMENT_ACCOUNT 1:N BNS_PAPER_RUN` | Satu akun bisa punya beberapa simulasi; hanya satu yang ACTIVE |
| `BNS_PAPER_RUN 1:N BNS_LEDGER_JOURNAL`, `BNS_LEDGER_JOURNAL 1:N BNS_LEDGER_ENTRY` | Buku besar double-entry per simulasi |
| `BNS_PAPER_CASH_ACCOUNT 1:N BNS_PAPER_TRANSFER` | Isi saldo dan tarik dana virtual |
| `BNS_INVESTMENT_ACCOUNT 1:N BNS_TRADE_ORDER` | Akun membuat order (tabel transaksi utama) |
| `BNS_TRADING_SESSION 1:N BNS_TRADE_ORDER` | Order milik satu sesi (penting untuk order antre dan kedaluwarsa) |
| `BNS_TRADE_ORDER 1:N BNS_ORDER_EVENT` | Riwayat status order append-only |
| `BNS_TRADE_ORDER 1:N BNS_EXECUTION_FILL`, `BNS_EXECUTION_FILL 1:N BNS_FILL_CHARGE` | Eksekusi dan rincian biayanya |
| `BNS_TRADE_ORDER 1:0..1 BNS_ORDER_RESERVATION` | Dana atau saham yang dicadangkan untuk order |
| `BNS_EXECUTION_FILL 1:0..1 BNS_TRADE_SETTLEMENT` | Kewajiban settlement T+2 per eksekusi |
| `BNS_PAPER_RUN 1:N BNS_POSITION` | Posisi saham per simulasi |
| `BNS_INSTRUMENT 1:N BNS_INSTRUMENT_SECTOR_ASSIGNMENT` | Sektor saham bertanggal (untuk eksposur sektor) |
| `BNS_COMPANY_FINANCIAL_SNAPSHOT 1:N BNS_FINANCIAL_METRIC_VALUE` | Angka fundamental per laporan |
| `BNS_PUBLIC_PROFILE 1:N BNS_COMMUNITY_POST`, `BNS_COMMUNITY_POST 1:N BNS_POST_REVISION` | Postingan dan riwayat suntingannya |
| `BNS_POST_REVISION 1:N BNS_CONTENT_REPORT`, `BNS_POST_REVISION 1:N BNS_MODERATION_ACTION` | Laporan dan keputusan menunjuk versi konten yang tepat |
| `BNS_SUPPORT_CASE 1:N BNS_MODERATION_ACTION` (`appeal_case_id`) | Keputusan hasil banding terhubung ke kasus banding |
| `BNS_RESEARCH_DOCUMENT 1:N BNS_DOCUMENT_VERSION` | Riset berversi; koreksi = versi baru |
| `BNS_AI_CONVERSATION 1:N BNS_AI_MESSAGE`, `BNS_AI_RUN 1:N BNS_AI_CITATION` | Percakapan AI dan bukti setiap jawaban |
| `BNS_AI_CAPABILITY 1:N BNS_AI_RUN` | Setiap jawaban AI tercatat memakai kemampuan apa |
| `BNS_NOTIFICATION_TYPE 1:N BNS_NOTIFICATION` | Kategori dan aturan pengiriman notifikasi |

## Aturan data penting

| Aturan | Constraint | Alasan bisnis |
| --- | --- | --- |
| Deployment ini hanya untuk akun simulasi | `ck_bns_investment_account_account_mode` (`account_mode IN ('PAPER')`) | Akun simulasi tidak boleh diubah menjadi akun uang sungguhan |
| Username login unik | `uq_bns_app_users_username` | Satu identitas login per pengguna |
| Reservasi menunjuk tepat satu sasaran | `ck_bns_order_reservation_target` | Order BELI mencadangkan kas, order JUAL mencadangkan saham; tidak boleh keduanya |
| Saham settle ≤ total saham | `ck_bns_position_qty` | Saham yang sudah settle tidak mungkin lebih banyak dari saham yang dimiliki |
| Status order hanya dari daftar resmi | `ck_bns_trade_order_status` | Mencegah status liar seperti `DONE`; mengikuti 9 status v1.1 |
| Kebijakan kas simulasi | `ck_bns_paper_run_cash_availability_policy` (`SETTLED_ONLY`) | Hasil jual tidak bisa dipakai membeli atau ditarik sebelum settlement |
| Transfer gagal tidak punya jurnal | `ck_bns_paper_transfer_outcome` | Transfer gagal tidak boleh menggerakkan kas |
| Postingan bersponsor wajib menyebut sponsor | `ck_bns_post_revision_sponsor` | Transparansi konten bersponsor |
| Keputusan moderasi otomatis wajib punya kebijakan dan bukti | `ck_bns_moderation_action_actor` | Tidak ada "moderator fiktif" untuk keputusan sistem |
| Satu bukti per sitasi AI | `ck_bns_ai_citation_one_source` | Setiap klaim AI bisa ditelusuri ke tepat satu sumber |
| Password hanya disimpan sebagai hash bcrypt | `ck_bns_app_users_password_hash` | Teks password biasa tidak pernah masuk database |
| Satu refresh token aktif per sesi | `ux_bns_refresh_token_active` | Token yang sudah dipakai tidak bisa dipakai lagi; pemakaian ulang mencabut sesi |
| Satu hasil per Idempotency-Key | `uq_bns_api_idempotency_user_id_operation_code_idempotency_key` | Request keuangan yang diulang tidak membuat order atau transfer kedua |
| Settlement tidak boleh sebelum jatuh tempo | `ck_bns_trade_settlement_due` | Kas dan saham hanya settle pada atau sesudah `due_at` (08:00 WIB di hari bursa ke-2 menurut aturan aktif) |
| Hanya satu versi aturan simulator yang aktif | `ux_bns_simulation_policy_active` | Run baru selalu memakai satu aturan yang jelas; run lama tetap di aturannya sendiri |
| Jurnal POSTED tidak boleh diubah atau dihapus | trigger `bns_trg_ledger_journal_lock` (`ORA-20101`) | Riwayat uang tidak bisa ditulis ulang; kesalahan dikoreksi dengan jurnal pembalik (`REVERSAL`, `reversal_of_id`) |
| Jurnal hanya boleh di-POST jika seimbang dan minimal 2 baris | trigger `bns_trg_ledger_journal_lock` (`ORA-20102`) | Debit selalu sama dengan kredit; backend menulis jurnal sebagai `DRAFT`, menambah barisnya, lalu baru mem-POST |
| Baris jurnal POSTED tidak boleh ditambah, diubah, atau dihapus | trigger `bns_trg_ledger_entry_lock` (`ORA-20103`) | Sama seperti di atas, untuk baris jurnal |

Trigger ada di `08-trigger.sql` dan dijalankan **sesudah** seed, karena seed memasukkan jurnal yang langsung POSTED. Salinan PostgreSQL belum punya trigger ini.

Lima aturan lintas tabel baru di `bns_cek_validasi` (total sekarang 22 aturan):

| Aturan | Arti pelanggaran |
| --- | --- |
| `EKSEKUSI_TANPA_JURNAL` | Ada eksekusi (fill) yang tidak punya jurnal TRADE |
| `JURNAL_TANPA_SUMBER` | Jurnal POSTED bertipe TRADE, SETTLEMENT, atau TRANSFER yang tidak dipakai oleh eksekusi, settlement, atau transfer mana pun |
| `POSISI_BEDA_EKSEKUSI` | Jumlah saham di posisi tidak sama dengan beli − jual dari eksekusi |
| `RESERVASI_JUAL_MELEBIHI_SAHAM` | Saham yang ditahan order JUAL aktif lebih besar dari saham yang dimiliki |
| `DAYA_BELI_NEGATIF` | Kas settle dikurangi hold, utang beli, dan penarikan yang menunggu menjadi negatif |

## Peta fitur → tabel → query

| Fitur MVP | Tabel | Query / pola | Endpoint usulan |
| --- | --- | --- | --- |
| Login + role | `BNS_APP_USERS`, `BNS_USER_ROLE`, `BNS_ROLE`, `BNS_AUTH_SESSION`, `BNS_REFRESH_TOKEN` | `SELECT ... WHERE username = :u`, cocokkan bcrypt; buat sesi + refresh token; grant aktif: `revoked_at IS NULL AND valid_from <= :now AND (expires_at IS NULL OR expires_at > :now)` | `POST /auth/login`, `/auth/refresh`, `/auth/logout` |
| Pembukaan akun simulasi | `BNS_ACCOUNT_APPLICATION`, `BNS_APPLICATION_EVENT`, `BNS_RISK_ASSESSMENT` | INSERT pengajuan + event dalam satu transaksi | `POST /applications`, `GET /applications/:id` |
| Persetujuan data | `BNS_CONSENT_POLICY`, `BNS_CONSENT_EVENT` | Event terakhir per pengguna dan tujuan (`ORDER BY sequence_no DESC FETCH FIRST 1 ROW ONLY`) | `GET /consents`, `POST /consents` |
| Daftar saham dan detail | `BNS_INSTRUMENT`, `BNS_MARKET_QUOTE`, `BNS_MARKET_DAILY_BAR`, `BNS_ORDER_BOOK_LEVEL` | Kuotasi terakhir per saham; orderbook snapshot terbaru | `GET /instruments`, `GET /instruments/:symbol` |
| Kas dan daya beli | `BNS_LEDGER_ENTRY`, `BNS_LEDGER_ACCOUNT`, `BNS_ORDER_RESERVATION` | Kas settle − reservasi aktif − kewajiban beli (hasil jual tidak dihitung) | `GET /accounts/:id/cash` |
| Isi saldo / tarik dana | `BNS_PAPER_TRANSFER`, `BNS_LEDGER_JOURNAL`, `BNS_LEDGER_ENTRY` | Cek kelayakan + jurnal dalam satu transaksi | `POST /transfers` |
| Pasang order | `BNS_TRADE_ORDER`, `BNS_ORDER_RESERVATION`, `BNS_ORDER_EVENT` | Pola `db/06-transaksi.sql` | `POST /orders` |
| Riwayat order (query utama) | `BNS_TRADE_ORDER`, `BNS_INSTRUMENT` | View `BNS_QUERY_UTAMA` (akun + rentang waktu, index `bns_idx_order_akun_waktu`) | `GET /accounts/:id/orders?from=&to=` |
| Portofolio | `BNS_POSITION`, `BNS_MARKET_QUOTE`, `BNS_INSTRUMENT_SECTOR_ASSIGNMENT` | Posisi × harga terakhir; porsi per sektor | `GET /accounts/:id/portfolio` |
| Laporan bulanan | `BNS_GENERATED_DOCUMENT`, `BNS_EXECUTION_FILL`, `BNS_FILL_CHARGE` | Biaya per komponen dari `fill_charge` menurut tanggal eksekusi | `GET /accounts/:id/statements/:period` |
| Riset | `BNS_RESEARCH_DOCUMENT`, `BNS_DOCUMENT_VERSION`, `BNS_TRADING_IDEA` | Versi `PUBLISHED` terbaru dan hak akses | `GET /research`, `GET /research/:id` |
| Komunitas | `BNS_COMMUNITY_POST`, `BNS_POST_REVISION`, `BNS_POST_TOPIC` | Feed postingan `PUBLISHED` dengan revisi aktif | `GET /posts`, `POST /posts` |
| Lapor dan moderasi | `BNS_CONTENT_REPORT`, `BNS_AUTOMATED_CONTENT_FLAG`, `BNS_MODERATION_ACTION` | Antrean laporan `OPEN`; keputusan append-only | `POST /posts/:id/reports`, `POST /moderation/actions` |
| Asisten AI | `BNS_AI_CONVERSATION`, `BNS_AI_RUN`, `BNS_AI_ANSWER_PART`, `BNS_AI_CITATION` | Cek kemampuan aktif dan consent, lalu simpan jawaban dan sitasinya | `POST /ai/conversations/:id/messages` |
| Support | `BNS_SUPPORT_CASE`, `BNS_SUPPORT_MESSAGE` | Kasus milik pengguna; pesan `INTERNAL` hanya untuk staf | `POST /cases`, `GET /cases/:id` |
| Dashboard | View `BNS_LAP_RINGKASAN`, `BNS_CEK_VALIDASI` | `SELECT * FROM bns_lap_ringkasan` | `GET /reports/summary` |

## Laporan untuk dashboard

`SELECT * FROM bns_lap_ringkasan ORDER BY saham;` (data SIM saja):

| saham | jumlah_order | order_tereksekusi | lembar_tereksekusi | nilai_transaksi | total_biaya |
| --- | --- | --- | --- | --- | --- |
| BMDK | 2 | 1 | 500 | 3075000.00 | 4612.50 |
| BNSA | 4 | 2 | 1400 | 7460000.00 | 13350.00 |
| PNGN | 1 | 0 | 0 | 0 | 0 |
| SURY | 1 | 1 | 400 | 552000.00 | 828.00 |
| TLNK | 1 | 0 | 0 | 0 | 0 |

| View | Hasil |
| --- | --- |
| `BNS_LAP_TANPA_PASANGAN` | 1 baris: akun 3 `Akun Simulasi Rina` (`sim.rina`), sudah isi saldo tetapi belum pernah order |
| `BNS_CEK_VALIDASI` | 0 baris (22 aturan lintas tabel; uji negatif membuktikan pelanggaran memang muncul) |
| `BNS_QUERY_UTAMA` | 7 baris: order akun UJI-0042 (id 100042) pada Maret 2026 |

<details><summary>Isi BNS_QUERY_UTAMA</summary>

| order_id | client_order_key | symbol | side | quantity | limit_price | status | submitted_at |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 20041 | UJI-019041 | BMDK | SELL | 200 | 6150.00 | EXPIRED | 2026-03-05 03:27:00 |
| 14541 | UJI-013541 | BMDK | BUY | 200 | 6150.00 | REJECTED | 2026-03-11 08:27:00 |
| 9041 | UJI-008041 | BMDK | BUY | 200 | 6150.00 | CANCELED | 2026-03-17 06:47:00 |
| 46541 | UJI-045541 | BMDK | BUY | 200 | 6150.00 | CANCELED | 2026-03-19 08:27:00 |
| 3541 | UJI-002541 | BMDK | SELL | 200 | 6150.00 | EXPIRED | 2026-03-23 05:07:00 |
| 41041 | UJI-040041 | BMDK | SELL | 200 | 6150.00 | EXPIRED | 2026-03-25 06:47:00 |
| 35541 | UJI-034541 | BMDK | BUY | 200 | 6150.00 | REJECTED | 2026-03-31 05:07:00 |

</details>

## Pertanyaan bisnis

| Pertanyaan | Dijawab oleh |
| --- | --- |
| Saham mana yang paling banyak ditransaksikan dan berapa total biaya yang dibayar nasabah? | `BNS_LAP_RINGKASAN` |
| Nasabah mana yang sudah punya akun tetapi belum pernah bertransaksi (target edukasi atau onboarding)? | `BNS_LAP_TANPA_PASANGAN` |
| Apakah ada data yang melanggar aturan bisnis, misalnya jurnal tidak seimbang, eksekusi melebihi order, atau reservasi aktif pada order yang sudah selesai? | `BNS_CEK_VALIDASI` |
| Berapa kas yang benar-benar bisa dipakai nasabah dibanding hasil jual yang belum settle? | Query kas di `db/06-transaksi.sql` (ledger `SETTLED_CASH` dan `RECEIVABLE` dikurangi reservasi aktif) |

## Bukti cek

Hal yang sudah diverifikasi saat file dibuat (versi 112 tabel, sebelum perubahan backend 2 Desember 2026; salinan PostgreSQL belum dijalankan ulang untuk versi 116 tabel):

- **Skema:** semua 202 FK menunjuk tabel dan PK yang ada (generator sekarang memvalidasi 211 FK, 0 error).
- **Seed:** tidak ada error.
- **Sintaks:** 1.956 dari 1.958 perintah lolos parser dialek Oracle.
- **Eksekusi:** 33 dari 33 cek lolos di salinan PostgreSQL 16 yang dibuat dari definisi yang sama. Cek ini mencakup:
  - build ulang dua kali tanpa error
  - semua tabel ≥3 baris
  - `cek_validasi` = 0
  - 12 perintah invalid ditolak oleh constraint yang benar
  - COMMIT/ROLLBACK di 06
  - index dipakai setelah dibuat

### Verifikasi di Oracle (2 Desember 2026)

Dijalankan di container `oracle-alp` (Oracle AI Database 26ai Free 23.26.4, keluarga 23ai), skema `PASSSIJO_DEV` @ FREEPDB1, dengan SQL\*Plus 23.26.4 dan `NLS_LANG=AMERICAN_AMERICA.AL32UTF8`.

Hasil untuk versi 116 tabel (dibuat ulang dari generator):

- **`00-run-all.sql` dua kali berturut-turut:** tanpa error ORA/SP2. Setiap build membuat ulang 116 tabel dan mengisi 57.848 baris.
- **Objek:** 116 tabel, 4 view, 116 sequence, 217 index, semuanya VALID.
- **Constraint:** 211 FK, 116 PK, 96 unique, 283 CHECK bernama, semuanya ENABLED dan VALIDATED.
- **Jumlah baris:** ke-116 tabel sama persis dengan tabel jumlah baris di atas (total 57.848). `bns_cek_validasi` = 0. Teks UTF-8 (misalnya tanda `—`) tersimpan benar.
- **Kalender:** 1.095 hari (2025-01-01 s.d. 2027-12-31), 776 hari bursa, masing-masing tepat 6 fase; hari Jumat memakai istirahat 11:30–14:00 WIB. Identity `session_id` dilanjutkan dari 1096.
- **`03-test-invalid.sql`:** 13 dari 13 perintah ditolak, masing-masing dengan kode ORA dan constraint yang tertulis di komentarnya (termasuk password teks biasa → `CK_BNS_APP_USERS_PASSWORD_HASH`). Setelah ROLLBACK tidak ada baris yang berubah.
- **`06-transaksi.sql`:** dijalankan apa adanya dengan SQL\*Plus. Skenario A di-COMMIT (dana dicadangkan 530.795). Skenario B ditolak `ORA-02290 (CK_BNS_ORDER_RESERVATION_AMOUNTS)` lalu di-ROLLBACK, `order_demo_b` = 0, `bns_cek_validasi` = 0. Komentar yang dulu ada sesudah `;` (membuat SQL\*Plus menggabungkan INSERT dengan ROLLBACK) sudah dipindah ke baris sendiri di generator.
- **Uji tambahan (di-ROLLBACK):** hash berformat bcrypt diterima; refresh token AKTIF kedua untuk sesi yang sama ditolak `UX_BNS_REFRESH_TOKEN_ACTIVE`; outbox `PROCESSING` tanpa pemilik klaim ditolak `CK_BNS_OUTBOX_EVENT_CLAIM`; Idempotency-Key yang sama untuk user dan operasi yang sama ditolak `ORA-00001`; sesi `REVOKED` tanpa alasan ditolak `CK_BNS_AUTH_SESSION_REVOKED`; aturan simulator AKTIF kedua ditolak `UX_BNS_SIMULATION_POLICY_ACTIVE`; settlement sebelum `due_at` ditolak `CK_BNS_TRADE_SETTLEMENT_DUE`; `due_at` di hari yang salah muncul di `bns_cek_validasi`.

### Verifikasi trigger dan aturan baru (3 Desember 2026)

Dijalankan di skema `PASSSIJO_TEST` (dibangun ulang dengan `npm run db:build:test`):

- **`00-run-all.sql`** (sekarang termasuk `08-trigger.sql`): tanpa error ORA/SP2, 116 tabel, 57.848 baris. Kedua trigger VALID.
- **`03-test-invalid.sql`:** 15 dari 15 perintah ditolak (13 constraint, `ORA-20101` dan `ORA-20103` dari trigger), lalu `Rollback complete`.
- **`bns_cek_validasi`:** 0 baris di `PASSSIJO_TEST` dan di `PASSSIJO_DEV` (lima aturan baru dicoba dulu di data DEV, semuanya 0 baris).
- **Uji integrasi backend** (`npm run test:integration`): UPDATE/DELETE jurnal POSTED ditolak `ORA-20101`/`ORA-20103`, POST jurnal tidak seimbang ditolak `ORA-20102`, jurnal pembalik mengembalikan kas.

### Verifikasi pemisahan seed dan upgrade (3 Desember 2026)

Dijalankan di skema `PASSSIJO_TEST`:

- **`02a-reference.sql` + `02b-demo.sql`:** berisi pernyataan yang sama persis dengan `02-seed.sql` lama (dibandingkan baris per baris).
- **`00-run-reference.sql`** (`npm run db:build:test -- --reference`): tanpa error ORA/SP2, 116 tabel, 5.892 baris. 0 pengguna, 0 akun, 0 order, 9 peran, 1.095 hari kalender, `bns_cek_validasi` = 0, kedua trigger ENABLED.
- **`npm run staff:create:test`** di skema itu: satu pengguna STAFF dengan hash bcrypt, dua grant peran dan satu catatan audit `STAFF_USER_CREATED` (tanpa password). Nama yang sudah dipakai, peran yang tidak dikenal dan password terlalu pendek ditolak tanpa meninggalkan baris. Pengguna staf itu bisa login dan membuka `GET /staff/ops/status`.
- **`00-run-all.sql`** sesudahnya: tanpa error, 116 tabel, **57.848 baris** (sama seperti sebelum pemisahan). `03-test-invalid.sql`: 15 dari 15 ditolak.
- **`npm run db:upgrade:test`:** 4 view dan 2 trigger diganti, jumlah baris semua tabel tidak berubah, semua objek VALID, cek data lolos. Uji integrasi MIG-01 menghapus kedua trigger dan mengganti view validasi dengan versi lama, menjalankan upgrade, lalu memastikan trigger kembali menolak perubahan jurnal POSTED (`ORA-20101`) dan tidak ada satu baris pun yang berubah.

### Kunci dokumen dan index harga terbaru (slice C2, 3 Desember 2026)

Generator sekarang bisa membuat **index biasa** (non-unique) lewat `indexes=[('nama', [kolom...])]` di `changes_v11.py`. Namanya `ix_bns_<tabel>_<nama>`, dibuat di bagian 5 `01-ddl.sql` (Oracle dan salinan PostgreSQL).

| Objek | Isi | Gunanya |
| --- | --- | --- |
| `ux_bns_generated_document_confirmation` | unique bersyarat `(order_id, version_no)` untuk `TRADE_CONFIRMATION` | Satu konfirmasi per order per versi. Worker yang mengirim event dua kali tidak bisa membuat dokumen kedua. |
| `ux_bns_generated_document_statement` | unique bersyarat `(paper_run_id, period_start, period_end, version_no)` untuk `MONTHLY_STATEMENT` | Satu laporan per run per periode per versi. Versi baru memakai `version_no` berikutnya dan `supersedes_document_id`, tidak menimpa yang lama. |
| `ix_bns_market_quote_newest` | index `(instrument_id, dataset_id, observed_at)` | Mencari harga terbaru satu saham (quote, watchlist, penilaian, batas harga). |

Hasil di `PASSSIJO_TEST` dan `PASSSIJO_DEV` (keduanya dibangun ulang dengan `db:build`): tanpa error ORA/SP2, 116 tabel, 57.848 baris, **220 index** (sebelumnya 217), ketiga index baru VALID. Uji yang di-ROLLBACK: konfirmasi kedua untuk order dan versi yang sama, serta laporan kedua untuk run dan periode yang sama, ditolak `ORA-00001`; versi 2 diterima. Pada data contoh, tabel quote masih kecil sehingga Oracle memilih `TABLE ACCESS FULL`; index ini baru terpakai setelah worker menulis banyak quote.

### Tipe notifikasi `DOCUMENT_READY` dan kanal e-mail (slice C2, 3 Desember 2026)

Perubahan data referensi di `tools/seed_v11.py` (tabel `bns_notification_type`), tanpa perubahan struktur:

| Tipe | Kategori | Kanal yang diizinkan | Versi aturan |
| --- | --- | --- | --- |
| `DOCUMENT_READY` (baru, id 9) | `ACCOUNT`, wajib (`REQUIRED_SERVICE`) | `IN_APP`, `EMAIL` | `SIM-NOTIF-2` |
| `ACCOUNT_APPROVED`, `SUPPORT_REPLY` | tetap | `IN_APP`, `PUSH`, `EMAIL` (sebelumnya tanpa `EMAIL`) | `SIM-NOTIF-2` |
| `PROMO_WEBINAR` | tetap | `IN_APP`, `EMAIL` | `SIM-NOTIF-1` |
| Tipe lain | tetap | `IN_APP`, `PUSH` | `SIM-NOTIF-1` |

`DOCUMENT_READY` memberi tahu nasabah bahwa konfirmasi transaksi atau laporan bulanan (PDF simulasi) siap diunduh. E-mail hanya dikirim backend bila `EMAIL_ENABLED=true`, ke alamat yang sudah terverifikasi (`email_verified_at`), dan bila saklar `EMAIL` pengguna menyala. Setiap percobaan kirim dicatat di `bns_notification_delivery` (`QUEUED`, `SENT`, `FAILED`, `attempt_no`).

Hasil di `PASSSIJO_TEST` dan `PASSSIJO_DEV` (dibangun ulang dengan `db:build`, lalu `seed:dev` dan `check:data`): tanpa error ORA/SP2, 116 tabel, **57.849 baris**, cek data lulus. Hanya data referensi: 5.893 baris.

### Kunci dan index komunitas (slice D1, 4 Desember 2026)

Slice D1 (komunitas dan moderasi) tidak menambah tabel. Generator sekarang juga bisa menambah **unique key** ke tabel yang sudah ada lewat `uniques=[[kolom...]]` di `changes_v11.py` (`build_schema.py` mencatatnya di daftar perubahan). Namanya `uq_bns_<tabel>_<kolom>`.

| Objek | Isi | Gunanya |
| --- | --- | --- |
| `uq_bns_content_report_reporter_user_id_post_revision_id` | unique `(reporter_user_id, post_revision_id)` | Satu laporan per nasabah per revisi. Laporan kedua untuk revisi yang sama ditolak (API: `409 ALREADY_REPORTED`). |
| `uq_bns_user_restriction_event_revokes_event_id` | unique `(revokes_event_id)` | Satu pembatasan hanya bisa dicabut satu kali, juga bila dua moderator mencabut bersamaan. |
| `ix_bns_community_post_feed` | index `(status, published_at)` | Feed: postingan `PUBLISHED` terbaru. |
| `ix_bns_community_post_replies` | index `(parent_post_id, published_at)` | Balasan sebuah postingan. |
| `ix_bns_community_post_author` | index `(author_profile_id, created_at)` | Postingan sebuah profil, dan batas 10 postingan per jam. |
| `ix_bns_profile_relation_target` | index `(target_profile_id, relation_type)` | Jumlah pengikut dan cek blokir dari sisi target. |
| `ix_bns_post_reaction_post` | index `(post_id, reaction_type)` | Jumlah reaksi per postingan. |
| `ix_bns_content_report_queue` | index `(status, post_revision_id)` | Antrean moderasi: laporan `OPEN` per revisi. |
| `ix_bns_moderation_action_revision` | index `(post_revision_id, created_at)` | Riwayat keputusan sebuah revisi. |
| `ix_bns_automated_content_flag_revision` | index `(post_revision_id)` | Tanda otomatis sebuah revisi. |
| `ix_bns_user_restriction_event_subject` | index `(subject_user_id, restriction_scope, starts_at)` | Pembatasan aktif seorang nasabah, dicek setiap kali menulis. |

Perubahan data referensi di `tools/seed_v11.py` (tabel `bns_notification_type`), versi aturan `SIM-NOTIF-3`:

| Tipe | Kategori | Kanal yang diizinkan |
| --- | --- | --- |
| `COMMUNITY_REPLY` (baru, id 10) | `COMMUNITY`, opsional (`OPTIONAL`) | `IN_APP`, `PUSH` |
| `CONTENT_MODERATED` (baru, id 11) | `COMMUNITY`, wajib (`REQUIRED_SERVICE`) | `IN_APP`, `EMAIL` |

`COMMUNITY_REPLY` memberi tahu penulis bahwa ada balasan (tanpa isi balasan). `CONTENT_MODERATED` memberi tahu penulis keputusan moderasi atas postingannya (sedang ditinjau, disembunyikan, dihapus, tampil lagi, peringatan, pembatasan).

Hasil di `PASSSIJO_TEST` (dibangun ulang dengan `db:build:test`, lalu `seed:test`): tanpa error ORA/SP2, 116 tabel, **57.851 baris**, 211 FK, **98 unique** (sebelumnya 96), **231 index** (sebelumnya 220: 9 index baru dan 2 index untuk unique key), semua index dan objek VALID, kedua unique key ENABLED dan VALIDATED, 11 tipe notifikasi. Uji yang di-ROLLBACK: laporan kedua dari nasabah yang sama untuk revisi yang sama, dan pencabutan kedua untuk pembatasan yang sama, keduanya ditolak `ORA-00001`. Generator: 116 tabel, 211 FK, 0 error.

### Unggahan dan riset terbit (slice D2, 4 Desember 2026)

Slice D2 menambah satu tabel, `BNS_STORED_FILE` (domain "Generated documents"), dan satu kolom `stored_file_id` di dua tabel yang sudah ada. Setiap file yang diunggah (lampiran postingan, PDF riset) punya satu baris di `BNS_STORED_FILE`. File masuk karantina (`PENDING`), dipindai ClamAV oleh worker, lalu menjadi `CLEAN`, `BLOCKED` (ancaman ditemukan, isinya langsung dihapus) atau `FAILED` (tidak bisa dipindai). Hanya file `CLEAN` yang boleh ditampilkan atau diunduh.

| Objek | Isi | Gunanya |
| --- | --- | --- |
| `bns_stored_file` (tabel baru) | `purpose`, pengunggah, `storage_key` (unik, dibuat server), tipe yang dikirim dan tipe dari isi file, ukuran, SHA-256, `status`, `scan_attempts`, `next_scan_at`, versi pemindai, hasil, `purged_at` dan `purge_reason` | Bukti untuk setiap unggahan. Baris tetap ada setelah isinya dihapus. CHECK: `BLOCKED` wajib `purged_at`; `purged_at` dan `purge_reason` diisi bersama |
| `document_version.stored_file_id` | FK ke `bns_stored_file`, **unique** | Satu file hanya untuk satu versi riset |
| `post_attachment.stored_file_id` | FK ke `bns_stored_file` | Lampiran menunjuk file unggahan; `scan_status` di lampiran mengikuti status file |
| `ix_bns_stored_file_scan_queue` | index `(status, next_scan_at)` | Worker mengambil file `PENDING` yang sudah waktunya dipindai |
| `ix_bns_stored_file_uploader` | index `(uploaded_by_user_id, created_at)` | Batas unggahan per jam per pengguna |
| `ix_bns_document_version_workflow` | index `(document_id, workflow_status)` | Versi `PUBLISHED` sebuah dokumen, dan cek "satu versi dalam proses" |
| `ix_bns_post_attachment_revision`, `ix_bns_post_attachment_file` | index `(post_revision_id)` dan `(stored_file_id)` | Lampiran sebuah revisi; lampiran yang statusnya ikut berubah setelah pemindaian |
| `ix_bns_research_access_grant_user_document` | index `(user_id, document_id)` | Cek hak baca dokumen `ENTITLED` |
| `ix_bns_research_workflow_event_version` | index `(document_version_id, occurred_at)` | Riwayat alur kerja sebuah versi, dan siapa yang terakhir mengajukan (prinsip empat mata) |

Perubahan data demo di `tools/seed_v11.py`:
- pengguna staf `sim.editor` (id 10) dengan peran `RESEARCH_PUBLISHER` (`SIM-AR-0008`): penerbit riset kedua, karena persetujuan riset harus dari orang lain selain yang mengajukan;
- tiga baris `bns_stored_file` untuk tiga lampiran contoh (`CLEAN`, `BLOCKED`, `PENDING`), dengan pemindai `SIM-SEED (contoh, tanpa pemindaian)`.

Versi riset contoh tetap tanpa file (kunci penyimpanan dan hash contoh). Di DEV, `npm run seed:dev` membuat PDF kecil untuk setiap versi tersebut dan mencatatnya sebagai unggahan `PENDING`, lalu worker memindainya. Di TEST versi contoh sengaja dibiarkan tanpa file.

Hasil di `PASSSIJO_TEST` (dibangun ulang dengan `db:build:test`, lalu `seed:test`): tanpa error ORA/SP2, **117 tabel**, **57.856 baris**, **214 FK**, **100 unique** (sebelumnya 98), **241 index** (sebelumnya 231: 7 index baru, PK tabel baru, dan 2 index untuk unique key), semua index dan objek VALID. Generator: 117 tabel, 214 FK, 0 error. Data referensi tidak berubah (5.895 baris).

### Perangkat, kode masuk dan token push (slice E1, 4 Desember 2026)

Slice E1 menambah satu tabel, `BNS_PUSH_REGISTRATION` (domain "Identity"), dan beberapa kolom di tabel yang sudah ada. Masuk dari perangkat yang belum dikenal, dan setiap kali staf masuk, butuh kode 6 digit yang dikirim lewat e-mail. Perangkat dikenali dari kunci acak yang hanya disimpan klien (aplikasi: penyimpanan aman; browser: cookie HttpOnly); database hanya menyimpan hash SHA-256 dari kunci dan kode, tidak pernah kodenya.

| Objek | Isi | Gunanya |
| --- | --- | --- |
| `bns_device` (kolom baru) | `client_type` (`WEB`/`MOBILE`), `label`, `trusted_at`, `revoked_at` | Perangkat `PENDING` menjadi `TRUSTED` setelah kode pertama, dan `REVOKED` untuk selamanya bila pengguna menghapusnya. CHECK: `REVOKED` wajib `revoked_at` |
| `bns_device_verification` (kolom baru) | `code_hash` (64 karakter hex), `client_type`; tujuan baru `STAFF_SIGN_IN` | Hash dari "id tantangan : kode". `challenge_reference` berisi hash dari id tantangan. Maksimal 5 percobaan |
| `bns_auth_session` | alasan pencabutan baru `DEVICE_REVOKED` | Sesi ikut berakhir ketika perangkatnya dihapus |
| `bns_push_registration` (tabel baru) | pengguna, perangkat, `provider` (`FCM`), `platform`, `token`, `token_hash`, `status`, waktu daftar dan terakhir dipakai, `revoked_at`, `revoke_reason` | Token push per perangkat. CHECK: status selain `ACTIVE` wajib `revoked_at` dan `revoke_reason` |
| `ux_bns_push_registration_active_device`, `ux_bns_push_registration_active_token` | unique sebagian (`WHERE status = 'ACTIVE'`) pada `device_id` dan pada `token_hash` | Satu token aktif per perangkat, dan satu token hanya aktif di satu perangkat |
| `ix_bns_push_registration_user` | index `(user_id, status)` | Token push milik seorang pengguna |
| `ix_bns_device_verification_device`, `ix_bns_device_verification_user` | index `(device_id, status)` dan `(user_id, created_at)` | Membatalkan kode lama sebuah perangkat; batas kode per 15 menit per pengguna |
| `ix_bns_auth_session_device` | index `(device_id, status)` | Mengakhiri semua sesi sebuah perangkat |

Perubahan data di `tools/seed_v11.py`:
- tipe notifikasi `NEW_DEVICE_SIGN_IN` (data referensi; kategori `SECURITY`, wajib, kanal `IN_APP`, `PUSH`, `EMAIL`, kebijakan `SIM-NOTIF-4`);
- perangkat contoh mendapat `client_type`, `label` dan waktu `trusted_at`/`revoked_at` yang sesuai statusnya; tantangan contoh mendapat `code_hash`;
- satu token push contoh untuk `sim.budi` di perangkatnya yang terpercaya.

Hasil di `PASSSIJO_TEST` (dibangun ulang dengan `db:build:test`, lalu `seed:test`): tanpa error ORA/SP2, **118 tabel**, **57.858 baris**, **216 FK**, 100 unique (tidak berubah: unique sebagian dibuat sebagai index), **248 index** (sebelumnya 241: PK tabel baru, 2 unique sebagian, 4 index baru), semua index dan objek VALID. Generator: 118 tabel, 216 FK, 0 error. Data referensi: 5.896 baris.

### Pengajuan akun dan profil risiko (slice C3, 4 Desember 2026)

Slice C3 memakai tiga tabel yang sudah ada tetapi belum dipakai backend: `BNS_RISK_ASSESSMENT`, `BNS_ACCOUNT_APPLICATION` dan `BNS_APPLICATION_EVENT` (domain "Consent & onboarding"). Akun simulasi sekarang hanya dibuka lewat pengajuan: nasabah menyetujui syarat layanan, mengisi kuesioner profil risiko, lalu mengajukan. Sistem langsung menyetujui pengajuan dan membuka akun, run pertama dan saldo awal dalam satu transaksi. Persetujuan ini hanya berarti "boleh memakai simulator", bukan persetujuan broker sungguhan. Tidak ada tabel atau kolom baru; yang bertambah hanya kunci dan index:

| Objek | Isi | Gunanya |
| --- | --- | --- |
| `uq_bns_account_application_account_id` | unique `(account_id)` | Satu akun berasal dari paling banyak satu pengajuan (NULL boleh berulang) |
| `uq_bns_risk_assessment_supersedes_assessment_id` | unique `(supersedes_assessment_id)` | Setiap hasil hanya bisa digantikan satu kali, jadi riwayat profil risiko seorang nasabah selalu satu rantai |
| `ix_bns_account_application_user` | index `(user_id, created_at)` | Daftar pengajuan seorang nasabah, terbaru dulu |
| `ix_bns_risk_assessment_user` | index `(user_id, completed_at)` | Hasil profil risiko terbaru seorang nasabah (dicek setiap pengajuan) |

Isi kolom yang dipakai backend:
- `bns_risk_assessment`: `questionnaire_version` `SIM-RQ-3` dan `scoring_version` `SIM-RS-3` (pertanyaannya ada di kode backend, `onboarding.rules.js`); `answers_protected` hanya berisi kode pilihan, misalnya `{"q1": "B", "q2": "C", ...}`, tidak pernah teks bebas; `score` 0 sampai 100; `risk_band` di bawah 40 `CONSERVATIVE`, di bawah 70 `MODERATE`, selain itu `AGGRESSIVE`; `valid_until` 12 bulan setelah `completed_at`; `application_id` diisi dengan pengajuan yang memakai hasil itu.
- `bns_account_application`: `status` `APPROVED`, `application_number` seperti `APP-20261204-7K3QX9`, `decision_reason` berisi alasan persetujuan otomatis, `account_id` akun yang dibuka.
- `bns_application_event`: tiga baris per pengajuan, `CREATED` dan `SUBMITTED` (`CUSTOMER`) lalu `APPROVED` (`SYSTEM`, tanpa `actor_user_id`).

Data contoh tidak berubah: empat pengajuan dan empat hasil profil risiko dari seed (`SIM-RQ-1` dan `SIM-RQ-2`) tetap ada dan bisa dibaca lewat API.

Hasil di `PASSSIJO_TEST` (dibangun ulang dengan `db:build:test`, lalu `seed:test`): tanpa error ORA/SP2, **118 tabel**, **57.858 baris**, **216 FK**, **102 unique** (sebelumnya 100), **252 index** (sebelumnya 248: 2 unique baru dan 2 index baru), semua index dan objek VALID. Generator: 118 tabel, 216 FK, 0 error. Data referensi tidak berubah: 5.896 baris.

Skor cek resmi di bawah masih harus diisi setelah menjalankan cek resmi di Oracle:

| Cek | Skor |
| --- | --- |
| `cek-erd.mjs` (sesi 21) | TODO / 80 |
| `cek-lab.sql` sesi 22 | TODO / 80 |
| `cek-lab.sql` sesi 23 | TODO / 80 |
| `00-run-all.sql` dua kali berturut-turut | Berhasil di Oracle (`PASSSIJO_DEV`, 2 Des 2026): dua kali tanpa error, 57.848 baris tiap build |
| Plan query utama | cost 242 → 12 (`INDEX RANGE SCAN` pada `BNS_IDX_ORDER_AKUN_WAKTU`). Sebelum index, Oracle memakai `TABLE ACCESS FULL` pada `BNS_TRADE_ORDER` (cost 239 dari total 242) |

### Data yang ditampilkan frontend (21 Desember 2026)

Audit integrasi frontend dan backend (`frontend/docs/backend-dependencies.md` bagian 9) menemukan data yang ditampilkan web app tetapi belum bisa disimpan di database. Perubahannya:

| Objek | Perubahan | Gunanya |
| --- | --- | --- |
| `BNS_INDEX_CONSTITUENT` (tabel baru, domain "Market data") | `index_id`, `instrument_id`, `index_shares` (> 0), `valid_from`, `valid_to`; unique `(index_id, instrument_id, valid_from)`, index `(instrument_id)` | Saham anggota setiap index dan bobotnya. Worker menghitung level index setiap hari dari anggota ini (value-weighted, dirantai dari penutupan sebelumnya) |
| `bns_community_post` | status `DELETED` dan kolom `deleted_at` (wajib diisi untuk `DELETED`) | Penulis bisa menghapus post atau balasannya. Revisi, laporan dan keputusan moderasi tetap disimpan |
| `bns_public_profile` | kolom `cover_code` (`portofolio`, `beranda`, `pasar`, `order` atau NULL) | Gambar sampul profil yang dipilih nasabah |
| `bns_order_reservation` | kolom `initial_reserved_cash` dan `initial_reserved_quantity` (default 0, tidak lebih kecil dari sisa hold) | Dana atau saham yang ditahan saat order dibuat, untuk detail order |
| `bns_user_preference` | kolom `compact_layout` (0/1, default 0) | Tampilan ringkas di web app |

Data seed yang bertambah (100 baris, semuanya data referensi):
- 13 baris `BNS_INDEX_CONSTITUENT`: SIMCOMP berisi enam saham simulasi, SIMBANK dua saham bank (BNSA, BMDK), SIM30 lima saham.
- 87 level index lama: 29 hari bursa sebelum 2 Maret 2026 untuk setiap index, jadi grafik index di dashboard punya riwayat 30 hari. `previous_close` setiap hari sama dengan penutupan hari sebelumnya.
- Kolom baru di baris yang sudah ada: hold awal setiap order contoh, sampul profil `budi` (`pasar`) dan `analis` (`portofolio`), dan tampilan ringkas untuk satu user.

Hasil di `PASSSIJO_TEST` (dibangun ulang dengan `db:build:test`, lalu `seed:test`): tanpa error ORA/SP2, **119 tabel**, **57.958 baris**, **218 FK**, **103 unique**, **255 index**, semua objek VALID. Generator: 119 tabel, 0 error, 0 peringatan. Data referensi: 5.996 baris. Kamus data (`gen_docs.py`) dan diagram belum dibuat ulang.

## Alur presentasi (5 menit)

1. **Pembuka (30 detik):** investor pemula butuh tempat berlatih yang aman. Idenya mengintegrasikan BIONS dan wondr by BNI, dengan fitur MVP simulasi trading, riset + AI, dan komunitas.
2. **ERD:**
   - Entity pusat: `BNS_TRADE_ORDER` dan buku besar `BNS_LEDGER_ENTRY`.
   - Relasi akun → simulasi → order → eksekusi → settlement.
   - Tabel user + role (`BNS_APP_USERS`, `BNS_USER_ROLE` berbatas waktu).
   - Perubahan dari starter: v1.0 → v1.1, 45 tabel baru.
   - Satu aturan data: `ck_bns_order_reservation_target`.
3. **Demo:**
   - Jalankan `00-run-all.sql`.
   - Satu perintah dari `03-test-invalid.sql` (ubah akun ke `LIVE` → `ORA-02290`).
   - Tampilkan view `bns_lap_ringkasan`.
4. **Peta fitur:** `POST /auth/login`, `POST /orders`, `GET /accounts/:id/orders`.

## Checklist sebelum presentasi

- [ ] `00-run-all.sql` jalan dua kali berturut-turut tanpa error, di laptop yang dipakai presentasi.
- [x] ERD punya tabel user + role; ERD dan data dictionary sama dengan tabel di database (dibuat dari satu definisi).
- [x] Bagian "Perubahan dari starter" di `docs/starter-changes.md` terisi.
- [x] `03-test-invalid.sql` minimal 3 perintah ditolak, kode ORA dicatat di komentar (15 perintah).
- [x] Empat view Lab 23 ada; `bns_cek_validasi` 0 baris.
- [ ] Bagian "Bukti cek" terisi (skor cek resmi dan cost plan dari Oracle).
- [x] Posisi ide terhadap produk BNI terisi dan titik integrasinya ada di ERD.
- [ ] Semua bagian `TODO` di README terisi (nama anggota, skor cek).

## Membuat ulang dari definisi skema

Jangan mengedit `db/*.sql` atau `docs/data-dictionary.md` secara manual. Ubah definisinya, lalu buat ulang semuanya:

| File di `tools/` | Isi |
| --- | --- |
| `v10.json` | Kamus data ERD v1.0 (diekstrak dari PDF v1.0) |
| `changes_v11.py` | Setiap perubahan v1.1 sebagai patch dan tabel baru |
| `seed_v11.py` | Data contoh SIM, dan `REFERENCE_TABLES` (tabel mana yang masuk `02a-reference.sql`) |
| `build_schema.py` | Menggabungkan keduanya menjadi `schema_v11.json` dan memvalidasi FK, PK, nama, kata cadangan |
| `gen_sql.py` | `db/00`–`08` (Oracle, termasuk `00-run-reference.sql`, `02a-reference.sql` dan `02b-demo.sql`) dan salinan PostgreSQL di `tools/pg` (seed tetap satu file `02-seed.sql`) |
| `gen_diagrams.py` | Diagram SVG per domain dan `docs/erd.drawio.png` (bisa diedit di draw.io) |
| `gen_docs.py` | `docs/data-dictionary.md`, `schema.dbml`, `relationships.csv` dan PDF ERD v1.1 |
| `verify_pg.py` | Menjalankan salinan PostgreSQL dan memeriksa ekspektasi lab (butuh PostgreSQL 16 di `/tmp:5433`) |

```bash
python3 tools/build_schema.py && python3 tools/gen_sql.py && python3 tools/gen_diagrams.py \
  && python3 tools/verify_pg.py && python3 tools/gen_docs.py
```

Butuh Python 3, Graphviz (`dot`), Playwright dengan Chrome (untuk PDF), dan PostgreSQL 16 (opsional, untuk verifikasi).

Di Windows, Python menulis akhir baris CRLF dan memakai encoding bawaan Windows, sehingga hasilnya berbeda dari file di repo (LF, UTF-8). Jalankan dengan mode UTF-8 lalu ubah akhir baris file hasil ke LF, atau jalankan generator di Linux/WSL. `build_schema.py` dan `gen_sql.py` tidak butuh paket tambahan.
