# FE-BIONS
## Backend Dependencies & Integration Backlog

**Project:** BIONS Frontend
**Status:** Frontend-first development
**Scope:** Authentication & Session Management (Batch 8) dan audit integrasi seluruh frontend–backend (§9)
**Backend Integration:** Tersambung di localhost (27 Desember 2026, §9.7); belum ada backend yang di-hosting
**Last updated:** 27 Desember 2026 (integrasi localhost, §9.7)

---

## 1. Tujuan

Dokumen ini mencatat seluruh ketergantungan frontend terhadap backend yang ditemukan selama pengembangan BIONS.

Pengembangan frontend tetap berjalan menggunakan kontrak API dan mock yang telah tersedia.

Pengujian dan perubahan backend akan dilakukan pada tahap integrasi tersendiri.

**Prinsip utama:**

- Frontend boleh melanjutkan pengembangan berdasarkan kontrak yang sudah disepakati.
- Backend tidak diubah selama fase frontend.
- Keberhasilan pengujian dengan MSW tidak dianggap sebagai bukti keberhasilan integrasi backend nyata.
- Temuan keamanan yang membutuhkan backend tetap dicatat sebagai production blocker.
- Tidak membuat workaround frontend yang mengklaim memperbaiki masalah keamanan backend.

---

## 2. Backend Issues

### BE-01 — Logout Cookie Ownership (B-4)

**Status:** SELESAI (21 Desember 2026, INTG-04 di §9.5; tes `frontendGaps.test.js` di backend). Uraian di bawah mencatat keadaan sebelumnya.
**Prioritas:** HIGH
**Kategori:** Backend Security

**Permasalahan:**

Implementasi logout backend berpotensi membersihkan refresh cookie tanpa memastikan bahwa sesi yang diwakili access token Bearer sama dengan sesi yang diwakili refresh cookie.

**Dampak terhadap frontend:**

- Dua tab browser dapat mempunyai konteks autentikasi lokal yang berbeda.
- Logout dari satu tab berpotensi memengaruhi refresh cookie yang dipakai tab lainnya.
- Frontend tidak dapat membuktikan kesamaan session ownership hanya melalui `/me`.
- Sign-out service tidak dapat menjamin pengelolaan cookie lintas sesi sepenuhnya aman.

**Kebutuhan backend:**

Memastikan kebijakan logout mempertimbangkan hubungan antara Bearer session dan refresh cookie session.

**Validasi saat integrasi:**

- Logout dengan Bearer dan cookie dari sesi yang sama.
- Logout dengan Bearer dan cookie dari sesi berbeda.
- Logout ketika cookie sudah tidak valid.
- Logout ketika access token sudah kedaluwarsa.
- Logout dalam kondisi dua tab menggunakan konteks autentikasi berbeda.

**Kriteria penyelesaian:**

Perilaku logout terhadap session dan cookie telah didefinisikan, diimplementasikan, dan dibuktikan melalui pengujian backend.

**Pemeriksaan kode 21 Desember 2026:** `POST /auth/logout` mencabut sesi milik access token Bearer (`authService.logout({ sessionId })`), lalu selalu memanggil `clearRefreshCookie(res)` tanpa memeriksa bahwa refresh cookie milik sesi yang sama (`backend/src/modules/identity/auth.controller.js`). Akibatnya, bila dua akun pernah masuk di satu browser, logout akun A menghapus cookie akun B, sedangkan sesi B tetap aktif di server sampai kedaluwarsa (lihat FE-BE-04).

---

### BE-02 — Refresh Error Cookie Handling (B-9)

**Status:** FIXED 2026-12-17 (cookie hanya dihapus pada 401; diuji di `backend/test/api/auth.test.js`). Respons yang hilang setelah rotasi token tetap mengakhiri sesi (REFRESH_TOKEN_REUSED).
**Prioritas:** HIGH
**Kategori:** Backend Security

**Permasalahan:**

Backend berpotensi menghapus refresh cookie ketika endpoint refresh mengalami kegagalan internal, termasuk HTTP 5xx.

**Dampak terhadap frontend:**

- Pengguna dapat kehilangan kemampuan memulihkan sesi akibat gangguan server sementara.
- Frontend tidak dapat mengasumsikan cookie masih tersedia setelah refresh gagal.
- Automatic retry dapat menimbulkan risiko tambahan ketika hasil rotasi token tidak pasti.

**Kebutuhan backend:**

Memastikan penanganan cookie membedakan kegagalan autentikasi definitif dan kegagalan server sementara.

**Validasi saat integrasi:**

- Refresh sukses.
- Refresh token invalid.
- Refresh token expired.
- Refresh token reused.
- Refresh HTTP 500.
- Refresh HTTP 503.
- Network failure saat refresh.
- Respons refresh hilang setelah server memproses rotasi.

**Kriteria penyelesaian:**

Perilaku refresh cookie pada setiap kategori kegagalan telah diverifikasi dan konsisten dengan kontrak keamanan.

---

## 3. Authentication Integration Dependencies

| ID | Area | Ketergantungan backend | Status |
|---|---|---|---|
| BE-03 | Login | Respons `POST /auth/login` untuk login sukses dan verification required harus sesuai kontrak. | VERIFIED (backend nyata lokal, 17 Des 2026): 200 untuk perangkat tepercaya; 202 `CODE_REQUIRED` untuk perangkat baru (`NEW_DEVICE_SIGN_IN`) dan staf (`STAFF_SIGN_IN`); 401 `INVALID_CREDENTIALS` untuk kata sandi salah |
| BE-04 | Device Verification | Backend harus memvalidasi challenge, OTP, expiration, dan attemptsLeft. | PARTIALLY VERIFIED (17 Des 2026): challenge dengan kode benar → 200; `attemptsLeft` tampil; challenge terikat cookie perangkat (tanpa cookie: 401 `CODE_CHALLENGE_INVALID`, diamati lewat API); 429 `TOO_MANY_CODES` setelah 5 kode per 15 menit (lewat API). Belum diuji: kode salah, kode kedaluwarsa, dan tampilan 429 di UI |
| BE-05 | Identity Verification | `GET /me` harus mengembalikan identitas dan role sesuai kontrak. | VERIFIED (17 Des 2026): `GET /me` 200 setelah masuk; customer dan staf masuk ke area masing-masing |
| BE-06 | Session Bootstrap | Refresh cookie harus mendukung pemulihan sesi setelah browser reload. | VERIFIED secara lokal (17 Des 2026): setiap muat ulang halaman memanggil `POST /auth/refresh` (200) lalu `GET /me`. Hanya dengan origin yang sama lewat proxy Vite; lintas domain belum (BE-09, BE-10) |
| BE-07 | Refresh Rotation | Rotasi refresh token harus konsisten ketika digunakan dari browser. | PARTIALLY VERIFIED: refresh berurutan berkali-kali berhasil (17 Des 2026); dua tab bersamaan (INT-09) berhasil di backend nyata lokal (27 Des 2026) |
| BE-08 | Session Revocation | Logout harus menghasilkan pencabutan sesi sesuai kontrak. | PARTIALLY VERIFIED: logout 204, lalu refresh berikutnya 401 `REFRESH_TOKEN_INVALID` (17 Des 2026); access token langsung ditolak setelah logout menurut tes backend (lihat FE-BE-05) |
| BE-09 | Cookie Attributes | HttpOnly, Secure, SameSite, Path, dan atribut cookie lainnya harus sesuai deployment. | CHECKED IN CODE (21 Des 2026): refresh dan device cookie `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth`, `Secure` hanya di production. **Strict berarti frontend dan API harus berada di situs yang sama** (§9.1) |
| BE-10 | CORS & Origin | Browser harus dapat menggunakan endpoint autentikasi pada origin frontend yang diizinkan. | VERIFIED secara lokal (27 Des 2026): origin asing ditolak saat masuk dan refresh, lewat proxy Vite dan lewat gateway HTTPS. Backend memakai `cors({ origin: CORS_ORIGINS, credentials: true })` |
| BE-11 | Authorization | Backend harus memvalidasi role dan hak akses secara independen dari frontend. | PARTIALLY VERIFIED: rute moderasi staf dipakai dengan akun moderator (lewat API, 17 Des 2026); penolakan customer di rute staf belum diuji dari browser |
| BE-12 | Error Contract | HTTP status dan application error code harus sesuai OpenAPI. | PARTIALLY VERIFIED (17 Des 2026): kode error auth, pasar, dan komunitas yang ditemui sesuai harapan frontend (§9.4); satu selisih: `field` item daftar bernama `symbols.0`, sudah ditangani frontend |

**Catatan:** NOT VERIFIED berarti belum diuji menggunakan frontend yang terhubung ke backend nyata. Ini tidak berarti implementasi backend pasti salah.

Status di atas diperbarui 21 Desember 2026 dari uji manual: browser (Chrome) → proxy Vite → backend nyata di komputer lokal, Oracle `PASSSIJO_DEV` dan `PASSSIJO_TEST`. Belum ada uji integrasi otomatis.

---

## 4. Cross-Tab Session Dependencies

### FE-BE-01 — Active Refresh & Sign-Out Marker

**Status:** MITIGATED IN FRONTEND — BACKEND VALIDATION PENDING (Batch 8g-3b)
**Prioritas:** HIGH
**Owner:** Frontend, dengan dependency pada backend session behavior

**Temuan:**

Refresh sesi aktif belum memeriksa sign-out marker.

**Risiko:**

Tab lain dapat mencoba refresh meskipun logout telah terjadi pada tab berbeda.

Hasilnya bergantung pada validitas cookie dan status sesi di backend.

**Mitigasi frontend (8g-3b):** refresh sesi aktif membaca marker di dalam critical section yang sama dengan refresh (shared Web Lock sudah dipegang, generation sudah diperiksa ulang). Marker `valid/stale/malformed` memblokir tanpa POST dan mengakhiri sesi lokal tab itu; storage tidak terbaca memblokir tanpa mengakhiri sesi. Terbukti di jsdom dan di browser dua tab dengan mock; **bukan** bukti perilaku cookie backend nyata.

**Tindak lanjut:**

- Verifikasi interaksi dengan backend nyata pada tahap integrasi (INT-08, INT-10).
- Risiko sisa: marker bukan identitas sesi (FE-BE-06); keluar yang dikonfirmasi ditegakkan oleh server, bukan marker.

---

### FE-BE-02 — Cross-Tab Logout Synchronization

**Status:** DEFERRED
**Prioritas:** HIGH
**Owner:** Frontend, dengan dependency pada backend session identity

**Temuan:**

Logout Tab A tidak otomatis mengubah authentication state Tab B.

**Risiko:**

Tab B dapat tetap menampilkan konten privat berdasarkan sesi lokalnya sampai terjadi perubahan atau pemeriksaan autentikasi berikutnya.

**Tindak lanjut:**

- Evaluasi kebutuhan sinkronisasi lintas tab.
- Hindari menganggap sign-out marker sebagai bukti identitas sesi.
- Pastikan mitigasi tidak menghapus sesi akun lain secara tidak tepat.
- Verifikasi session revocation pada backend nyata.

---

### FE-BE-03 — Session Ownership Verification

**Status:** BE-DEPENDENT
**Prioritas:** HIGH

**Temuan:**

Verifikasi `/me` membuktikan identitas pengguna yang terkait dengan access token, tetapi belum membuktikan bahwa refresh cookie yang sedang digunakan berasal dari authentication session ID yang sama.

**Tindak lanjut:**

Evaluasi apakah kontrak backend memerlukan mekanisme untuk memverifikasi hubungan antara access token, refresh cookie, dan authentication session.

Keputusan implementasi harus mempertimbangkan kebijakan keamanan serta risiko B-4.

---

### FE-BE-04 — Orphaned Backend Session

**Status:** BE-DEPENDENT (OPEN RISK)
**Prioritas:** HIGH

**Temuan:**

Backend mungkin sudah membuat sesi ketika proses login atau verifikasi di frontend terputus sebelum sesi diterima secara lokal.

Contoh:

- Pengguna membatalkan proses sign-in.
- Halaman ditutup setelah backend membuat sesi.
- `/me` gagal setelah login berhasil.
- Respons login lama dibuang karena generation berubah.

**Dampak:**

Refresh cookie mungkin tetap tersedia sehingga bootstrap pada reload berpotensi memulihkan sesi yang tidak berhasil diselesaikan di UI.

**Tindak lanjut:**

Evaluasi kebijakan penanganan sesi yang sudah dibuat backend tetapi tidak diterima frontend.

Jangan melakukan logout otomatis sebagai workaround tanpa kepastian session ownership.

### FE-BE-05 — Access Token Revocation Semantics

**Status:** RESOLVED IN BACKEND (bukti kode dan tes backend, 21 Desember 2026); belum diuji lintas tab di browser (INT-10)
**Prioritas:** HIGH

**Temuan:**

Belum diverifikasi apakah access token yang sudah diterbitkan langsung kehilangan validitas setelah logout, atau tetap berlaku sampai expiry.

**Dampak terhadap frontend:**

Menentukan berapa lama tab lain (yang tidak melakukan logout) dapat memakai API setelah sesi dicabut. Frontend tidak dapat menyimpulkannya dari mock.

**Tindak lanjut:**

Backend mendefinisikan dan membuktikan semantik pencabutan access token dan pemeriksaan status sesi pada request. Verifikasi saat integrasi (INT-06, INT-10).

**Jawaban backend (21 Desember 2026):** setiap request ber-Bearer memeriksa sesinya di database (`resolveSession` di `backend/src/modules/identity/auth.service.js`: sesi harus ACTIVE dan belum kedaluwarsa, user harus ACTIVE). Setelah logout, access token yang masih berlaku langsung ditolak dengan 401 `SESSION_ENDED`, termasuk di tab lain. Dibuktikan oleh tes backend `test/api/auth.test.js` ("logout ends the session at once").

---

### FE-BE-06 — Sign-Out Marker Is Not Session Identity

**Status:** DOCUMENTED LIMITATION

**Temuan:**

Marker `{v, at}` tidak membuktikan kepemilikan sesi atau identitas pengguna. Sign-in yang sukses di tab mana pun menghapus marker sesuai kontrak.

**Dampak:**

Gerbang marker (FE-BE-01) hanya menutup celah saat keluar tidak pasti dan marker masih ada. Identitas pada refresh tetap dijaga verifikasi `/me` (R4) hanya untuk akun yang berbeda; sesi berbeda milik akun yang sama tidak terdeteksi (FE-BE-03). Tidak ada klaim keamanan di luar itu.

---

## 5. Browser Integration Test Backlog

Pengujian berikut belum diselesaikan menggunakan backend nyata.

| ID | Skenario | Expected result |
|---|---|---|
| INT-01 | Customer login | Login berhasil, `/me` valid, masuk area Customer. |
| INT-02 | Staff login + OTP | Challenge dan kode diverifikasi, masuk area Staff sesuai grant. |
| INT-03 | Browser reload | Sesi yang valid dipulihkan melalui HttpOnly refresh cookie. |
| INT-04 | Refresh token expired | Frontend menangani sesi tidak valid dengan aman. |
| INT-05 | Refresh HTTP 500/503 | Tidak ada retry otomatis yang tidak aman. |
| INT-06 | Customer logout | Session revocation dan cookie behavior sesuai kontrak. |
| INT-07 | Staff logout | Sama seperti Customer, termasuk verification lifecycle. |
| INT-08 | Logout outcome uncertain | Frontend dan backend tidak menghasilkan pemulihan sesi yang tidak diharapkan. |
| INT-09 | Dua tab refresh bersamaan | Rotasi token dan Web Locks bekerja sesuai kebijakan. |
| INT-10 | Tab A logout, Tab B refresh | Session revocation dan cross-tab behavior aman. |
| INT-11 | Dua sesi berbeda dalam browser | Logout tidak salah mencabut cookie/session lain. |
| INT-12 | CORS dan Origin | Browser dapat mengirim request yang diizinkan. |
| INT-13 | Cookie attributes | HttpOnly, Secure, SameSite, dan Path sesuai kebijakan deployment. |
| INT-14 | Role authorization | Backend menolak akses yang tidak dimiliki user. |
| INT-15 | Error contract | HTTP status dan error code sesuai OpenAPI. |

---

## 5a. Customer Dashboard Dependencies (Batch 9a, 9b)

Sejak Batch 9b Beranda membaca data lewat service frontend (`src/services/dashboardApi.js` di atas `readTransport.js`, hanya GET, Bearer) dan dijawab oleh **MSW** pada mode mock. Tidak ada endpoint ringkasan: kontrak (`backend/docs/openapi.yaml`, dibaca saja) tidak punya `/dashboard`, jadi layar disusun dari pembacaan terpisah. **"Terhubung (mock)" berarti frontend sudah memanggil endpoint yang sama dengan kontrak dan dijawab MSW; bukan bukti terhadap backend nyata.** Bentuk respons dibaca dari skema OpenAPI, dan perbedaan dengan backend nyata belum diketahui.

| ID | Kebutuhan layar | Endpoint OpenAPI yang dipakai | Status |
|---|---|---|---|
| DASH-01 | Total ekuitas, laba bersih, nilai saham, daya beli, dana ditahan | `GET /api/v1/accounts/{accountId}/performance?paperRunId`, `GET .../cash?paperRunId` | CONNECTED (MOCK); backend NOT VERIFIED |
| DASH-02 | Akun dan run aktif (label, `activeRun.paperRunId`, `startedAt`) | `GET /api/v1/accounts` | CONNECTED (MOCK); NOT VERIFIED |
| DASH-03 | Posisi saham (jumlah, rata-rata, harga, nilai, laba/rugi) | `GET .../positions?paperRunId` + valuasi per holding dari `performance.holdings` (dicocokkan per `instrumentId`) | CONNECTED (MOCK); NOT VERIFIED |
| DASH-04 | Order terbaru | `GET /api/v1/orders?accountId&paperRunId&page=1&pageSize=3` | CONNECTED (MOCK); NOT VERIFIED |
| DASH-05 | Level indeks, perubahan dari `previousClose`, penanda basi | `GET /api/v1/market/indices` (hanya level terbaru; `isStale` dipakai untuk pemberitahuan "data indeks terakhir per ...") | CONNECTED (MOCK); NOT VERIFIED |
| DASH-06 | **Grafik penutupan harian 22 hari bursa** indeks | **Tidak ada endpoint riwayat indeks** (riwayat hanya per instrumen: `GET /instruments/{id}/bars`, bukan pengganti indeks) | **CONTRACT PENDING**: tidak ada area grafik dan tidak ada grafik karangan |
| DASH-07 | **Jumlah saham naik/turun/tetap**, volume, nilai transaksi, frekuensi | **Tidak ada di OpenAPI** | **CONTRACT PENDING**: tidak digambar |
| DASH-08 | Riset terbaru (judul, penerbit, versi, waktu terbit) | `GET /api/v1/research?page=1&pageSize=2` | CONNECTED (MOCK); NOT VERIFIED |
| DASH-09 | Diskusi komunitas terbaru | **`GET /api/v1/feed?page=1&pageSize=2`** (koreksi: entri 9a menyebut `GET /posts`, yang di OpenAPI hanya `POST` untuk menulis; membaca memakai `/feed`) | CONNECTED (MOCK); NOT VERIFIED |
| DASH-10 | Strip "Pantauan" di layout | `GET /api/v1/watchlists`, `.../items` | NOT CONNECTED pada 9b (strip masih kerangka). Catatan penelusuran (pemulihan dokumentasi 2026-12-16): strip Pantauan dikerjakan kemudian di Batch 10d (`PantauanStrip`, lihat MKT-12 dan MKT-22); status baris ini dipertahankan sebagai catatan historis 9b. |
| DASH-11 | Asisten belajar AI (tombol bulat di sudut halaman pelanggan; di bawah 1280 px lewat "Tanya asisten" di Menu): tanya jawab dari materi belajar, termasuk pertanyaan lanjutan, bukan dari riset yang terbit | `POST /ai/education/questions`; tampil bila `VITE_ENABLE_AI=true`, selain itu "Segera hadir" | CONNECTED (MOCK); NOT VERIFIED dengan Gemini |
| DASH-12 | Pindah akun | Hanya satu akun | DEFERRED (informasi saja) |
| DASH-13 | "Modal awal run" | **Nilai kas awal tidak dapat dibaca lewat GET**: hanya ada di respons `POST /accounts/{id}/runs`. `performance.netContributions` (kas awal + tambah dana − tarik dana) dipakai sebagai "Modal bersih run" | PERBEDAAN dengan prototype (dua baris 9a diganti: Modal bersih run, Laba/rugi terealisasi) |
| DASH-14 | Jumlah lot (posisi dan order) | `GET /api/v1/instruments?pageSize=100` (`lotSize`). Bila instrumen di luar 100 pertama atau `lotSize` null, layar menulis jumlah lembar | NOT VERIFIED; batas 100 instrumen |
| DASH-15 | Indeks yang ditampilkan | Kontrak tidak menyebut indeks utama; frontend memakai indeks komposit (`SIMCOMP`), atau **indeks pertama** bila tidak ada | KEPUTUSAN FRONTEND; perlu konfirmasi kontrak |
| DASH-16 | Nomor run ("Run 2") | Kontrak memberi `runNumber` di `activeRun` dan di daftar run akun, dan meminta nomor itu yang ditampilkan, bukan id. Semua layar memakainya, termasuk dialog dan hasil "Mulai run baru". Respons 201 `POST /accounts/{id}/runs` hanya memuat id, jadi nomornya dibaca dari `GET /accounts/{id}`; bila belum diketahui tampil "Run" saja | SUPPORTED |
| DASH-17 | Komposisi kas dan saham | Dihitung frontend dari `settledCash` dan `marketValue` (piutang/utang belum settle tidak termasuk, agar keduanya berjumlah 100%) | KEPUTUSAN FRONTEND |
| DASH-18 | Penegakan Bearer pada endpoint bisnis | Handler mock bisnis **tidak** menegakkan Bearer (hanya `/me`, logout); data mock sama untuk semua pengguna. Perilaku 401 di tes disimulasikan lewat skenario `error` | ASUMSI MOCK |
| DASH-19 | Penanda "basi" dan waktu data | Hanya tersedia di: `performance.valuationStale`, `performance.holdings[].isStale` dan `priceAsOf`, `market/indices[].isStale`. Tidak ada pada `cash`, `positions`, `orders`, `research`, `feed`. Layar hanya menandai basi dari field itu dan tidak mengarang waktu | NOT VERIFIED; keadaan "gagal memuat ulang, data lama dipertahankan" belum dapat dipicu dari UI (tanpa kontrol refresh) |
| DASH-20 | Identitas keuangan kontrak | Layar memeriksa `totalEquity = settledCash + unsettledSellReceivables - unsettledBuyPayables + marketValue` dan `netProfitLoss = totalEquity - netContributions` (deskripsi OpenAPI). Bila tidak cocok: komposisi tidak ditampilkan dan ada catatan; angka tetap ditampilkan apa adanya | KEPUTUSAN FRONTEND; perlu konfirmasi rumus backend |
| DASH-21 | Perubahan dan persen indeks | Dihitung frontend dari `close` dan `previousClose` (aritmetika bilangan bulat, dua desimal), hanya bila keduanya positif | KEPUTUSAN FRONTEND; kontrak tidak menyediakan perubahan |
| DASH-22 | Akun tanpa run aktif | `Account.activeRun` dapat `null` (kontrak); layar menulis "Belum ada run simulasi aktif." dan tidak memanggil endpoint per-akun | NOT VERIFIED |

Catatan: `returnPercent` belum dibaca aplikasi ini (PRT-08), jadi layar tidak menggambar barisnya dan tidak menghitung persentase sendiri. Uang tetap string kanonik, waktu UTC, `null` tetap `null` (tidak pernah jadi nol). Mock yang ditambah di 9b mengikuti pola yang ada dan hanya hidup di `src/mocks`: `GET /market/indices`, `GET /research`, `GET /feed`.

---

## 5b. Pasar & Detail Saham Dependencies (Batch 10a, 10b, 10c, 10d)

Batch 10a hanya visual. **Batch 10b** menghubungkan Pasar dan Detail Saham ke data layer frontend (`services/marketApi.js` → `readTransport` GET-only → `useReadResource`). Pada mode mock datanya dijawab MSW; pada mode non-mock layer yang sama akan memanggil backend, tetapi **integrasi backend tetap DEFERRED** (tidak dijalankan/diuji). Kolom Endpoint hanya memuat path yang ada di OpenAPI; tanpa path berarti `CONTRACT PENDING`. Fixture visual 10a sudah dihapus dari aplikasi (kini `src/test/marketFixtures.js`, hanya untuk test).

| ID | Kebutuhan UI | Endpoint (OpenAPI) | Status 10b | Catatan |
|---|---|---|---|---|
| MKT-01 | Daftar instrumen (tabel Daftar saham) | `GET /api/v1/instruments?page&pageSize` | CONNECTED (MSW) | `pageSize` 10 (kontrak 1..100, default 20). Respons `{data,page,pageSize,total}` divalidasi; halaman yang dijawab harus sama dengan yang diminta. |
| MKT-02 | Detail instrumen (nama, status, lot, settlementDays) | `GET /api/v1/instruments/{instrumentId}` | CONNECTED (MSW) | `priceStepRules` dipakai sejak 14e (kelipatan di harga terakhir); rentang harga dari bar hari ini; `priceLimit` adalah metode, bukan rentang, jadi tidak dipakai. |
| MKT-03 | Harga terakhir (quote) | `GET /api/v1/instruments/{instrumentId}/quote` | CONNECTED (MSW) | Satu request per baris halaman aktif (maks 10) dan satu di detail. Quote untuk instrumen lain ditolak (INVALID_RESPONSE). 404 `QUOTE_NOT_FOUND` = harga belum ada. |
| MKT-04 | Umur/timestamp quote | quote: `observedAt`, `isStale`, `ageSeconds`, `maxQuoteAgeSeconds`, `tradingStatus` | CONNECTED (MSW) | `observedAt` ditampilkan per quote; `isStale` → "Data lama"/catatan; `tradingStatus` → badge sesi. Tidak ada timestamp global daftar (tiap quote dibaca pada waktunya sendiri). |
| MKT-05 | Perubahan harga dan persen | tidak ada field di quote; `previousClose` pada bar harian (`GET /instruments/{id}/bars`) | CONDITIONAL (10c, MSW) | Perubahan = `lastPrice` quote vs `previousClose` bar TERBARU, dihitung eksak (BigInt, setengah menjauhi nol), HANYA bila: hari Jakarta `observedAt` quote = `sessionDate` bar terbaru yang berharga (hari quote dibandingkan dengan hari bar, bukan dipakai sebagai hari server), `previousClose` bar terisi, quote tidak `isStale`, instrumen sama. Selain itu "Perubahan belum tersedia". Tidak pernah selisih dua penutupan terakhir. Bukti semantik: kolom DB `previous_close` berkomentar "Previous close." dan backend memakainya sebagai harga referensi batas (`NVL(limit_reference_price, previous_close)`), tetapi OpenAPI tidak mendefinisikannya. **Perlu konfirmasi backend** bahwa `previousClose` = penutupan hari perdagangan sebelumnya; atau tambahkan field change pada quote. Untuk indeks, perubahan memakai `previousClose` di `GET /market/indices`. |
| MKT-06 | Tertinggi, terendah, volume per baris daftar | tidak ada field level daftar | CONTRACT PENDING | Tampil "—"/"Belum tersedia". Hanya ada di bar harian per instrumen. Butuh field di daftar atau endpoint batch. |
| MKT-07 | Grafik harga harian | `GET /api/v1/instruments/{instrumentId}/bars[?from&to]` | CONNECTED (10c, MSW) | Interval harian; per menit ada di MKT-07b. `from`/`to` = tanggal Jakarta, keduanya inklusif; tanpa parameter = 30 hari sampai hari ini menurut jam SERVER, dan jawabannya menyebut `from`/`to` yang dipakai (field respons OpenAPI). Maks 366 hari (400 `RANGE_TOO_LONG`; backend menolak selisih ≥ 366 hari), `from` > `to` = 400 `AFTER_TO`. Backend mengurutkan dari yang terlama (dibuktikan dari kode, bukan OpenAPI); FE mengurutkan sendiri dan menolak tanggal ganda. Hanya revisi terbaru tiap hari. Bar tanpa harga = OHLC semuanya null; sebagian null atau OHLC bertentangan = seluruh jawaban ditolak (INVALID_RESPONSE). `isFinal` false = sesi berjalan. Tidak ada paging. |
| MKT-07b | Grafik harga per menit | `GET /api/v1/instruments/{instrumentId}/minute-bars` | CONNECTED (MSW; server diuji di Oracle) | Tanpa parameter: hari bursa terakhir yang punya harga (`sessionDate`, null bila belum ada), terlama dulu. Dihitung dari harga tersimpan, tanpa volume. `startsAt` = awal menit (UTC); menit tanpa harga dilewati. `isFinal` false = menit berjalan. FE membaca ulang tiap menit selama grafik 1 menit terbuka; rentang 1 jam / 3 jam / 1 sesi dipotong di FE. |
| MKT-08 | Pencarian saham | tidak ada parameter pencarian di `GET /instruments` | CONTRACT PENDING | Kotak pencarian tidak digambar. Tidak ada parameter `search`/`q`, tidak ada filter lokal satu halaman, tidak ada pemuatan seluruh katalog. Perlu parameter pencarian server-side di kontrak. |
| MKT-09 | Paging daftar | `page`, `pageSize` pada MKT-01 | CONNECTED (MSW) | Halaman ada di alamat (`?page=N`, tidak valid → 1). Jumlah halaman = ceil(`total`/`pageSize`) dari server. Halaman di luar jangkauan ≠ katalog kosong (`total` 0). Respons halaman lama dibatalkan/diabaikan. |
| MKT-10 | Kartu indeks | `GET /api/v1/market/indices` | CONNECTED (MSW) | Jumlah kartu = jumlah indeks dari server (mock hanya SIMCOMP; SIMBANK/SIM30 prototipe tidak ada). Hanya level terbaru, tanpa riwayat. |
| MKT-11 | Status sesi pasar | `GET /api/v1/market/sessions/today` | CONNECTED | Dibaca di Detail saham hanya saat harga terakhir sudah lama: harga lama menahan order selama harga bergerak, tidak di fase tanpa pencocokan (sebelum buka, istirahat, sebelum tutup). Badge sesi memakai `tradingStatus` quote, yang sejak 2026-12-27 dihitung backend dari fase bursa saat ini (`CLOSED` di luar jam terima order). |
| MKT-12 | Pantauan saya / bintang / ticker Pantauan | `GET /api/v1/watchlists` (daftar milik pengguna BESERTA item dan quote terbaru tiap item). Koreksi: `GET /watchlists/{id}/items` yang tertulis pada versi dokumen 10a TIDAK ada di OpenAPI; endpoint item hanya `POST` dan `DELETE`. | CONNECTED (10d, MSW, hanya baca) | Ticker di layout dan bintang di Pasar membaca SATU request ini. Detail di MKT-22. |
| MKT-13 | Posisi Anda di Detail Saham | `GET /api/v1/accounts/{accountId}/positions?paperRunId`, `GET /api/v1/accounts/{accountId}/performance?paperRunId` | CONNECTED (MSW) | Memakai `totalQuantity`, `sellableQuantity`, `averageCost` (positions) dan `unrealizedProfitLoss` per holding (performance). Akun/run dari `GET /accounts` + workspace store; tanpa akun/run tidak ada request privat. Tombol Jual nonaktif. |
| MKT-14 | Tiket order | endpoint order | DEFERRED ke Batch 13+ | Panel hanya placeholder tanpa input. |
| MKT-15 | Aturan "Jenis order", "Penyelesaian pukul 08.00" | tidak ada field terdokumentasi (hanya `settlementDays`) | CONTRACT PENDING | Penyelesaian tampil `T+{settlementDays}`; sisanya "Belum tersedia". |
| MKT-16 | Bearer pada handler bisnis MSW | n/a | KETERBATASAN MOCK | Seperti DASH-18, handler bisnis MSW belum menegakkan Bearer; "Bearer terlampir" dibuktikan dari header request klien, bukan dari penolakan server. |
| MKT-17 | Satuan volume | OpenAPI: `volume: integer` tanpa satuan | CONTRACT PENDING (OpenAPI) | Komentar kolom DB `bns_market_daily_bar.volume`: "Volume in shares." (bukan OpenAPI). FE menampilkan volume sebagai angka polos tanpa label lot/lembar (grafik, tabel, rata-rata, kartu Harga hari ini). Backend memetakan volume kosong ke `0`, sehingga 0 tidak dapat dibedakan dari "tidak ada". Minta satuan didokumentasikan di OpenAPI. |
| MKT-18 | Pustaka grafik | n/a | KEPUTUSAN | Recharts BELUM ada di `package.json` dan TIDAK dipasang tanpa persetujuan. Grafik lilin + volume + garis harga terakhir digambar dengan SVG buatan sendiri (`StockChartPanel`, `chartModel`); Recharts tidak punya lilin native sehingga tetap memerlukan kode kustom. Tidak ada bagian grafik yang BLOCKED. Usulan dependency (opsional, perlu persetujuan): `recharts` hanya jika tim ingin tooltip/animasi bawaan. |
| MKT-19 | Rentang grafik dan sumber tanggal server | bars tanpa parameter + `from`&`to` | CONNECTED (10c, diperbaiki pada tindak lanjut 10c, MSW) | **Tidak ada jam perangkat.** 1 bln = permintaan default kontrak (tanpa parameter, 30 hari sampai hari ini server): tidak ada tanggal dihitung di klien. 3 bln/6 bln/1 thn = `from`&`to` dengan `to` = `to` pada jawaban default (hari server, Asia/Jakarta, sumber terdokumentasi: field respons `to` pada bars) dan `from` dihitung mundur: 90/180/365 hari inklusif (selisih 89/179/364 hari, di bawah batas backend 366). Mengirim `to` eksplisit membuat panjang rentang pasti walau hari server berganti di antara dua permintaan. Jika jawaban default gagal atau tidak menyebut `to`/`from` yang sah, rentang lebih panjang berstatus "Rentang ini belum dapat ditampilkan" dan TIDAK mengirim permintaan; 1 bln tetap berjalan. Grafik TIDAK bergantung pada quote: kegagalan atau timestamp lama pada quote tidak memengaruhi rentang. Asumsi yang masih perlu konfirmasi: jawaban default tanpa `from`/`to` selalu menamai hari server pada `to` (terbukti di kode backend `getBars`, tidak dijanjikan eksplisit di OpenAPI selain "Default: the 30 days up to today"). |
| MKT-20 | Kesegaran quote | quote: `observedAt`, `asOf`, `ageSeconds`, `maxQuoteAgeSeconds`, `isStale`, `tradingStatus` | CONNECTED (10c, MSW) | UI menampilkan waktu pengamatan, "Umur harga saat dibaca server: N, batas M" (nilai `ageSeconds`/`maxQuoteAgeSeconds` dari server, bukan umur saat ini), catatan bila `isStale`, dan status sesi dari `tradingStatus`. Tidak ada kata "real-time", tidak ada ambang stale buatan, dan pasar CLOSED tidak dianggap stale. Umur dapat berbeda dari waktu layar dibuka: nilai itu milik saat server menjawab. |
| MKT-21 | Harga hari ini (kartu info) | bar terbaru dari jawaban default bars | CONNECTED (10c, MSW) | Pembukaan/tertinggi/terendah/penutupan kemarin/volume hanya dari bar terbaru bila `sessionDate` = `to` jawaban default (hari server); jika tidak "Belum tersedia". Tidak butuh quote dan tidak ada request tambahan (jawaban yang sama dengan grafik 1 bln). Jika `isFinal` false: "Sesi masih berjalan". |
| MKT-22 | Model baca ticker Pantauan | `GET /watchlists` → `Watchlist{watchlistId,name,createdAt,items[]}`, `WatchlistItem{instrumentId,symbol,name,status,sortOrder,addedAt,quote{lastPrice,observedAt,tradingStatus,ageSeconds,isStale}\|null}` | CONNECTED (10d, MSW) | Milik PENGGUNA (kontrak tidak mengaitkannya dengan akun atau paper run): request tidak membawa akun/run dan tidak bergantung pada Account Selector. Maks 10 daftar × 50 item. Kontrak TIDAK menyebut daftar mana yang menjadi "Pantauan" strip: FE menampilkan instrumen dari SEMUA daftar (daftar terlama dulu, tiap instrumen sekali, maks 20 digambar, sisanya "dan N lainnya") dan status "ada di pantauan" = ada di salah satu daftar. **Perlu keputusan backend/produk**: satu daftar default, atau gabungan. Item membawa quote-nya sendiri (harga hanya milik item itu): satu request, bukan satu per instrumen. `lastPrice` dan `quote` dapat null (tampil "Belum tersedia", bukan nol). Item TIDAK punya `previousClose` atau perubahan: strip menampilkan "—" ("Perubahan belum tersedia"). Opsi bila perubahan diperlukan: field change pada item watchlist (disarankan), atau bars default per item (sampai 20 request tambahan di setiap pemuatan layout; tidak dilakukan karena beban). Kesegaran: `isStale` → "Data lama" dan waktu pengamatan untuk pembaca layar; tanpa kata "real-time"; tanpa polling, jadi harga ticker adalah saat dibaca, diperbarui hanya oleh muat ulang/retry. |
| MKT-23 | Mutasi watchlist | `POST /watchlists`, `POST /watchlists/{id}/items`, `DELETE /watchlists/{id}/items/{instrumentId}`, `DELETE /watchlists/{id}` | DEFERRED ke Batch 17 (WatchlistsPage) | Tidak ada mutasi di 10d: tombol "Tambah ke pantauan"/"Hapus dari pantauan" di Detail saham digambar nonaktif, "Pantauan saya" di Pasar nonaktif, "Kelola pantauan" hanya menaut ke `/app/watchlists` (placeholder). Layar FigCraft s43 (Kelola pantauan: daftar, Tambah saham, Hapus) = Batch 17. Mock hanya membaca; mutasi tidak dimock. |
| MKT-24 | Keterbatasan mock Pantauan | n/a | KETERBATASAN MOCK | Satu daftar fiktif "Pantauan utama" berisi DEMO-A..D; quote item identik dengan quote route instrumen. Satu pengguna mock, jadi kepemilikan daftar antar pengguna tidak terbukti di mock (handler bisnis MSW tidak menegakkan Bearer, seperti DASH-18/MKT-16). Skenario `watchlists` ditambahkan (success/slow/error/empty). Perilaku nyata kontrak `404 WATCHLIST_NOT_FOUND` untuk daftar pengguna lain tidak diuji (belum ada endpoint baca per-daftar). |
| MKT-25 | Pertimbangan kinerja | n/a | CATATAN | Pantauan = 1 request per pemuatan layout (bukan per halaman, bukan per instrumen); di mode dev React StrictMode menggandakan sekali (yang pertama dibatalkan), di build tidak. Pasar: 1 request daftar + 1 quote per baris (maks 10) + indeks + akun; Detail: instrumen + quote + bars default (+1 bars untuk rentang 3/6/12 bln) + akun/posisi/performa. Tidak ada polling. Field harga pada daftar instrumen (MKT-06) akan menghapus N quote per halaman. |

Batch 10c menambah grafik harian, rentang, tabel alternatif, kesegaran quote, dan perubahan harga bersyarat (baris MKT-05, 07, 17-21 di bawah). Pembacaan 10b/10c tidak melakukan mutasi: semua request GET (dibuktikan test integrasi). Backlog lama tetap berlaku, termasuk **Account Selector yang ditunda dari Batch 9** dan seluruh DASH-01..22. Status integrasi backend tetap DEFERRED.

## 5c. Daftar Order & Detail Order Dependencies (Batch 11a, 11b, 11c)

Batch 11a hanya visual (fixture mock, kini dipindah ke `src/test/ordersFixtures.js`, hanya test). **Batch 11b** menghubungkan Daftar Order dan Detail Order ke data layer frontend (`services/orderApi.js` → `readTransport` GET-only → `useReadResource`); pada mode mock datanya dijawab MSW, pada mode non-mock layer yang sama akan memanggil backend, tetapi **integrasi backend tetap DEFERRED** (tidak dijalankan/diuji). Kolom Endpoint hanya memuat path yang ada di OpenAPI; tanpa path berarti `CONTRACT PENDING`. Bukti dari kode backend (read-only) disebut sebagai "bukti kode", bukan kontrak.

| ID | Kebutuhan UI | Endpoint (OpenAPI) | Status | Catatan |
|---|---|---|---|---|
| ORD-01 | Daftar order (tabel) | `GET /api/v1/orders?accountId&paperRunId&status&page&pageSize` | CONNECTED (11b, MSW) | `accountId` wajib; `paperRunId` default run ACTIVE akun (FE selalu mengirimnya eksplisit dari workspace); terbaru dulu; respons `{data[Order],page,pageSize,total,paperRunId}`. FE memakai `pageSize` 10 (kontrak 1..100), mengirim `status` hanya bila ada filter, dan MENOLAK jawaban yang halamannya/run-nya berbeda, yang memuat order akun/run lain, atau (bila difilter) order berstatus lain (INVALID_RESPONSE). Field `Order`: `orderId, accountId, paperRunId, instrumentId, symbol, side, orderType(LIMIT), quantity(lembar), limitPrice, timeInForce(DAY), status, version, sessionDate, expiresAt, submittedAt, queuedAt, cancelRequestedAt, terminalReasonCode, filledQuantity`. Waktu pada daftar = `submittedAt`, jika null `queuedAt`, jika null "Belum tersedia". |
| ORD-02 | Detail order | `GET /api/v1/orders/{orderId}` | PARTIAL (11b: hanya Order; events/fills/reservation CONTRACT PENDING, DEFERRED pada 11c) | Skema respons di OpenAPI hanya `Order`; deskripsi menyebut "history, reservation and fills" tetapi bentuknya TIDAK ada di skema, sehingga 11b tidak membaca/menormalisasinya (kartu Dana, Isian, Riwayat menampilkan "belum tersedia"). Bukti kode (`trading.service.getOrder`, bukan kontrak): `reservation{status,reservedCash,reservedQuantity}`, `fills[{fillId,quantity,price,executedAt}]`, `events[{sequenceNo,eventType,occurredAt,reasonCode}]`. Permintaan detail TIDAK membawa akun/run (endpoint tidak punya parameter itu): isolasi dijamin FE dengan membandingkan `accountId`/`paperRunId` pada jawaban dengan akun/run terpilih; order di luar konteks diperlakukan "tidak ditemukan" (kalimat sama dengan 404, tanpa data pribadi). `404 ORDER_NOT_FOUND` juga untuk order pengguna lain. Perlu dokumentasi skema detail di OpenAPI (Batch 11c memeriksa ulang: masih hanya `Order`, sehingga events/fills/reservation DEFERRED). |
| ORD-03 | Riwayat kejadian (kata-kata) | `events[].eventType` dan `reasonCode` (bukti kode, tidak di OpenAPI) | CONTRACT PENDING | Jenis event teramati di kode: `SUBMITTED, QUEUED, CANCEL_REQUESTED, CANCEL_CONFIRMED, CANCEL_REJECTED, FILL, PARTIAL_FILL, REJECTED, TRADE` (dan lainnya mungkin ada). Pemetaan jenis → kalimat ("Dikirim", "Aktif di pasar", "Terisi 1 lot di 5.500,00") belum dapat diverifikasi; 11a menerima kalimat dari pemanggil dan tidak memilih jenis. Urutan: `sequenceNo` naik; FigCraft menampilkan terbaru di atas. |
| ORD-04 | Isian (fill): waktu, jumlah, harga, nilai, biaya | `fills[]` (bukti kode) | PARTIAL | Aplikasi membaca `quantity`, `price`, `executedAt`, dan sejak 2026-12-27 `fees` dan `settlement` (tanggal settle atau jatuh temponya, di kartu "Lot terisi"). **Nilai dan rincian pungutan (`value`, `charges`) belum dibaca**; tidak ada perkalian atau penjumlahan. Harga rata-rata terisi dan "Biaya terpakai" pada Ringkasan juga belum dibaca. |
| ORD-05 | "Dana untuk order ini" (ditahan, terpakai, masih ditahan) | `reservation{reservedCash,reservedQuantity,status}` (bukti kode); `POST /orders` mengembalikan `reservedCash`, `estimatedFees` | CONTRACT PENDING | "Ditahan saat dikirim", "Terpakai untuk N lot terisi" dan "Masih ditahan" tidak sebagai field; formula (ditahan − terpakai) tidak diverifikasi. Kalimat tanggal settlement T+N dari FigCraft tidak dipakai (kontrak hanya `settlementDays` pada instrumen, tanpa jam). Kartu menampilkan "belum tersedia" bila tidak diberi. |
| ORD-06 | Jumlah dalam lot | `Order.quantity` (lembar); `lotSize` ada di instrumen (`GET /instruments`, `/instruments/{id}`) | CONNECTED (11b, join di FE) | Order tidak membawa ukuran lot. Daftar membaca `GET /instruments?page=1&pageSize=100` (satu request; instrumen di luar 100 pertama = lembar); detail membaca `GET /instruments/{instrumentId}`. Lot hanya bila habis dibagi; bila gagal/null = lembar, bukan error. Field `lotSize` pada Order akan menghilangkan join ini. |
| ORD-07 | Catatan alasan di bawah saham ("Tidak ada DEMO-C yang bisa dijual", "Harga tidak tercapai sampai tutup") | `terminalReasonCode` (kode tanpa daftar di OpenAPI; contoh kode di backend: `CUSTOMER_CANCEL`) | CONTRACT PENDING | Pemetaan kode → kalimat belum terverifikasi; kalimat prototipe bukan data API. Jangan menampilkan kode mentah. |
| ORD-08 | Status order | `Order.status` enum `QUEUED, PENDING_ACK, WORKING, PARTIALLY_FILLED, FILLED, CANCELED, REJECTED, EXPIRED, UNKNOWN` | VERIFIED (OpenAPI); kebijakan 11b | Daftar sama dengan rencana frontend. Normalizer kontrak menerima teks status apa pun (agar satu status baru tidak merusak seluruh daftar); presentasi (`orderStatus.js`) memetakan kata: status di luar daftar (termasuk `__proto__`, `toString`) = "Status belum dikenal" (netral, catatan, tanpa tombol, tidak dianggap berhasil/gagal). **`CANCELED` selalu "Dibatalkan"** (catatan review 11a: status saja tidak menyatakan ada fill atau tidak); kalimat "sisa N lot dibatalkan, M lot yang terisi tetap berlaku" hanya dari `filledQuantity` kontrak; `PARTIALLY_FILLED`, `CANCELED` dengan fill, dan `CANCELED` tanpa fill tidak digabung. Backend aktual mungkin tidak memakai semua status. |
| ORD-09 | Filter daftar (status) dan tab Semua / Terbuka / Selesai | `status` (query) | PARTIAL (11b: satu status) | Bukti kode: backend memvalidasi `status` sebagai SATU nilai enum (`z.enum`) dan mencocokkan persis; OpenAPI hanya menulis `string`. FE mengimplementasikan filter satu status (select "Status" + alamat `?status=`), bukan kelompok. "Terbuka"/"Selesai" (kelompok status) dan angka tab TIDAK ada di kontrak dan tidak ada endpoint hitungan: tetap nonaktif tanpa angka; tidak ada filter lokal pada satu halaman. Filter lain (sisi, instrumen, tanggal) tidak ada di kontrak dan tidak dibaca dari alamat. Perlu keputusan: dukungan beberapa status/kelompok dan hitungan. |
| ORD-10 | "Status diperbarui otomatis selama ada order terbuka" | tidak ada push/SSE di OpenAPI; polling GET biasa | IMPLEMENTED (11c, FE polling) | Kalimat ditampilkan di Daftar Order HANYA saat polling aktif (ada order tidak final di halaman). Lihat ORD-19..24. |
| ORD-11 | "Berlaku sampai … hari ini" | `Order.expiresAt` | READY IN OPENAPI | Ditampilkan sebagai tanggal dan jam (tanpa kata "hari ini": butuh jam referensi). |
| ORD-12 | Batalkan sisa | `POST /orders/{orderId}/cancel` (`expectedVersion` opsional, `Idempotency-Key`) | DEFERRED ke Batch 15 | Tombol digambar nonaktif dengan alasan; tanpa dialog dan tanpa request. Dialog konfirmasi FigCraft s39 dan hasil s40 ("Dibatalkan sebagian" + pesan) = Batch 15 (pesan dan label status sudah ada sebagai tampilan). |
| ORD-13 | Kirim order / tiket order | `POST /orders` | CONNECTED (14e, mock) — **DIGERBANGKAN (17b-PM): mati kecuali `VITE_ENABLE_ORDER_SUBMISSION=true`; terverifikasi di backend nyata lokal 27 Des 2026 (§9.7)** | Dari tiket di Detail saham; hasilnya membuka `/app/orders/{id}`. |
| ORD-14 | Akun dan run di hero ("Akun simulasi utama, Run 2, aktif sejak 1 Des 2026") | `GET /accounts` | 11b | Kotak hanya informasi; Account Selector tetap backlog Batch 9. |
| ORD-15 | Keterbatasan mock | n/a | KETERBATASAN MOCK | Dataset mock `orders.js` (11 order, id 1..11) tidak memiliki events, fills, atau reservation, dan id/isinya berbeda dari prototipe (1042/1031/1019/987). Fixture 11a bersifat presentasional dan terpisah; 11b harus memutuskan perluasan mock dengan bentuk yang sudah terverifikasi (ORD-02). Handler bisnis MSW belum menegakkan Bearer (DASH-18/MKT-16). |
| ORD-16 | Kepemilikan dan isolasi akun/run | list: `accountId` (wajib) dan `paperRunId`; detail: tanpa keduanya | PARTIAL | Order milik pengguna dan terikat pada akun dan paper run (field pada `Order`). List dapat difilter akun+run lewat query; detail tidak, sehingga FE memverifikasi dari jawaban (ORD-02). Backend memeriksa kepemilikan run (`findOwnedRun`) dan 404 untuk order orang lain (bukti kode + OpenAPI). Mock MSW tidak menegakkan Bearer dan route detailnya mengembalikan order mana pun (diuji: FE tetap menyembunyikan order di luar konteks); keandalan jaminan backend perlu diverifikasi di Batch 22. |
| ORD-17 | Filter dan halaman di URL | `status`, `page` | IMPLEMENTED (11b, FE) | Alamat `?status=<enum>&page=<n>`: nilai tidak sah diabaikan dan dikatakan (status), halaman tidak sah = 1; status baru mulai di halaman 1; Back/Forward dan muat ulang mempertahankan daftar. Tanpa parameter lain. |
| ORD-18 | Status dan data tidak dikenal / kontradiktif | `filledQuantity`, `quantity`, `limitPrice` | KEBIJAKAN FE | `filledQuantity` di atas `quantity`, harga/kuantitas tidak sah, side bukan BUY/SELL, atau id tidak sah = seluruh jawaban ditolak (INVALID_RESPONSE), tidak dikoreksi. `filledQuantity` kosong = "Jumlah terisi belum tersedia" tanpa tombol batal. |
| ORD-19 | Definisi status akhir (terminal) | `Order.status` | VERIFIED DARI KODE BACKEND + MOCK, BUKAN OPENAPI | `FILLED, CANCELED, REJECTED, EXPIRED` (`FINAL_ORDER_STATES` di `trading.rules.js`; cancel pada status ini = 409 `ORDER_NOT_CANCELABLE`; mock tidak punya transisi keluar dari status ini). OpenAPI tidak mendaftarkannya: perlu dikonfirmasi tertulis. Hanya status ini yang menghentikan polling. |
| ORD-20 | Kebijakan interval polling | Panduan FE §10.3 (5 dtk untuk order yang sedang dilihat) | KONFIGURASI FE, BUKAN KONTRAK | `orderPolling.js` (`intervalMs` 5000, `maxIntervalMs` 40000), memakai `createPoller` yang sudah ada: tanpa request tumpang tindih, jeda berlipat dua setiap gagal sampai 8x (tanpa badai request), tab tersembunyi menghentikan dan tab terlihat membaca ulang seketika, berhenti saat unmount/logout/ganti akun/run/order. Pembacaan pertama tetap dari `useReadResource`; poll pertama satu interval sesudahnya. Satu poller per layar (halaman daftar = satu request `GET /orders` per interval, bukan per baris). **Koreksi (follow-up 11c, 2026-12-16):** angka "12 request/menit" adalah hitungan FE sendiri (60 dtk / 5 dtk), BUKAN batas yang ada di backend; pemeriksaan kode backend ada di ORD-25. Setelah gagal, jeda polling kini tidak pernah lebih pendek dari `Retry-After` yang dikirim server (dibatasi 15 menit; berlaku untuk satu jeda). |
| ORD-21 | Semantik UNKNOWN dan status di luar enum | `Order.status` | KEBIJAKAN FE | `UNKNOWN` ("Hasil belum pasti") BUKAN akhir: polling berlanjut dan tidak pernah dianggap berhasil atau gagal. Status di luar enum juga tidak dianggap akhir (polling konservatif) dan tampil "Status belum dikenal". Backend perlu menjelaskan kapan UNKNOWN diselesaikan dan oleh siapa. |
| ORD-22 | Events, fills, reservation pada detail | `GET /orders/{orderId}` (hanya skema `Order` di OpenAPI) | RESOLVED 2026-12-17 (termasuk ORD-02, ORD-03; ORD-04 dan ORD-05 sebagian: nilai/biaya per fill dan dana awal tetap tidak ada) | Skema `OrderDetail` ada di OpenAPI sejak 2026-12-17 dan dibaca `normalizeOrderDetail`. Sejak 2026-12-26 mock juga mengirim bagian ini (`src/mocks/orderDetail.js`). Catatan lama: Kartu Dana, Isian, Riwayat tetap "belum tersedia". Riwayat TIDAK dibuat dari perubahan status hasil polling dan mock TIDAK diubah agar tampak resmi. Dibutuhkan: skema OpenAPI untuk `events[]`, `fills[]`, `reservation` (bentuk dari bukti kode ada di ORD-02) atau endpoint terpisah, termasuk daftar `eventType`/`reasonCode` dan biaya per fill. |
| ORD-23 | Konsistensi pembaruan status daftar vs detail | `GET /orders`, `GET /orders/{orderId}` | KETERBATASAN KONTRAK | Daftar dan detail adalah dua pembacaan terpisah pada waktu berbeda: tidak ada snapshot atomik, tidak ada ETag/`If-None-Match`, dan tidak ada filter "diubah sejak". Layar dapat sesaat berbeda; FE tidak mengklaim sebaliknya. Poll yang gagal menandai data "mungkin tidak terbaru" tanpa mengubah status. Poll dengan akun/run berbeda = "tidak ditemukan". Pembaruan bersyarat/`version` perlu dipertimbangkan backend. |
| ORD-24 | Keterbatasan mock untuk polling | n/a | KETERBATASAN MOCK | Transisi status mock datang dari simulasi `orderSimulation.js` (jam yang dapat disuntik; bukan endpoint). MSW tidak menegakkan Bearer, tidak ada rate limit, tidak ada latensi/kegagalan jaringan nyata, dan tidak mensimulasikan UNKNOWN yang kemudian selesai. Backend nyata NOT EXECUTED / BLOCKED; otorisasi backend per order tetap perlu diverifikasi (ORD-16). |
| ORD-25 | Batas laju (rate limit) untuk polling order | `GET /orders`, `GET /orders/{orderId}`; `429`/`503` + `Retry-After` | BACKEND VERIFICATION REQUIRED (production/gateway); tidak ada batas pada kode backend | Bukti kode backend (read-only, bukan kontrak): satu-satunya rate limiter umum adalah `loginRateLimit` (`middleware/rateLimit.js`), dipasang hanya pada `POST /auth/register`, `/auth/login`, `/auth/login/verify`: per alamat IP, 20 per 15 menit (`LOGIN_RATE_LIMIT_PER_15_MIN`), dihitung di memori proses. Rute order (`authenticate` + `validate`) tidak memakai limiter apa pun, jadi TIDAK ADA batas 12 request/menit per pengguna/token pada kode. `429` lain yang ada: `TOO_MANY_CODES`, `TOO_MANY_POSTS`, `TOO_MANY_UPLOADS` (bukan rute order). `Retry-After` ada pada `503 DATABASE_BUSY` (2 dtk), `503 SERVICE_UNAVAILABLE` (10 dtk), dan `429 TOO_MANY_REQUESTS` login; OpenAPI mendokumentasikan `429` hanya pada rute login/verify. Poll yang tertolak `503` dengan `Retry-After` kini dihormati FE (follow-up 11c). Tidak diketahui: batas pada gateway/reverse proxy produksi (`TRUST_PROXY` dikonfigurasi, tetapi aturan gateway tidak ada di repo). Penghitungan FE: halaman Order aktif = 12 request/menit (satu jenis request per layar; daftar membaca `GET /orders` saja, ukuran lot dibaca sekali) ditambah 1 pembacaan awal; dua tab terlihat = 24/menit; tab tersembunyi tidak membaca. Jika gateway produksi membatasi ≤ 12/menit/pengguna, 5 dtk akan melampauinya: butuh konfirmasi, lalu ubah `ORDER_POLLING.intervalMs` (satu tempat). |

Backlog lama (Account Selector yang ditunda dari Batch 9, DASH-01..22, MKT-01..25) tetap berlaku; integrasi backend tetap DEFERRED.

## 5d. Portofolio Dependencies (Batch 12b)

Batch 12b membaca Portofolio lewat `services/portfolioApi.js` (GET-only di atas `readTransport`) dan dijawab MSW pada mode mock; **integrasi backend tetap DEFERRED** (backend nyata NOT EXECUTED). Bukti dari OpenAPI (read-only, kontrak) dan kode backend (read-only, hanya bukti).

| ID | Kebutuhan UI | Endpoint (OpenAPI) | Status | Catatan |
|---|---|---|---|---|
| PRT-01 | Total ekuitas, laba/rugi, valuasi tiap saham | `GET /accounts/{accountId}/performance?paperRunId` | CONNECTED (12b, MSW) | Satu snapshot. Identitas: `totalEquity = settledCash + unsettledSellReceivables − unsettledBuyPayables + marketValue`; `netProfitLoss = totalEquity − netContributions`. Harga kosong → `valuationComplete` false dan field nilai null (bukan nol). FE menyalin tiap angka dari field-nya, memeriksa identitas dengan aritmetika bilangan bulat, dan menolak jawaban yang menyebut akun/run lain. |
| PRT-02 | Kas, daya beli, bisa ditarik | `GET /accounts/{accountId}/cash?paperRunId` | CONNECTED (12b, MSW) | Satu snapshot. Bukti kode: `withdrawableCash = buyingPower` (`ledger.rules.js`); OpenAPI tidak memberi rumus `withdrawableCash`. |
| PRT-03 | Posisi saham | `GET /accounts/{accountId}/positions?paperRunId` | CONNECTED (12b, MSW) | `totalQuantity` termasuk yang belum settle; `sellableQuantity = totalQuantity − reservedForSell` (sejak 28 Desember 2026); `averageCost` bisa null. Bukti kode: SQL tidak menyaring kuantitas 0 (PORT-14). Nama lot dari `GET /instruments` (ORD-06). |
| PRT-04 | Run aktif dan run sebelumnya | `GET /accounts/{accountId}` (dengan `runs`) | CONNECTED (12b, MSW) | Satu-satunya tempat kontrak mendaftar semua run (tidak ada endpoint daftar run). |
| PRT-05 | Komposisi aset (persen) | `GET /accounts/{id}/performance` (`settledCash`, `marketValue`) | CONNECTED (MOCK) sejak 2026-12-26 | Kontrak tidak memberi persentase; FE menghitungnya dari dua angka itu dengan aturan yang sama seperti Beranda (`buildSplit`), dan tidak menggambar cincin bila angkanya bertentangan. |
| PRT-06 | Mutasi kas | tidak ada buku kas; `GET /accounts/{id}/transfers` hanya top-up/penarikan | CONTRACT PENDING | PORT-11. `transfers` tidak punya mock handler. |
| PRT-07 | Modal awal run berjalan | tidak ada field baca (`startingCash` hanya pada respons `POST /runs`) | ACCEPTED LIMITATION | Ditampilkan `netContributions` berlabel "Modal bersih run" (PORT-12). |
| PRT-08 | Imbal hasil (%) | `returnPercent` | CONTRACT PENDING | Kontrak: selalu null sampai metode disetujui (PORT-04). |
| PRT-09 | Kepemilikan dan isolasi akun/run | `accountId`/`paperRunId` ada pada jawaban cash, performance, positions; `accountId` pada detail akun | PARTIAL | FE membandingkan identitas jawaban dengan permintaan; backend memeriksa kepemilikan run (`findOwnedRun`, bukti kode) dan 404 `ACCOUNT_NOT_FOUND`/`PAPER_RUN_NOT_FOUND`. Mock MSW tidak menegakkan Bearer; keandalan jaminan backend diverifikasi di Batch 22. |
| PRT-10 | Konsistensi antar kartu | performance, cash, positions, akun adalah empat pembacaan | KETERBATASAN KONTRAK | Masing-masing snapshot sendiri; tidak ada endpoint ringkasan atomik (PORT-13). |
| PRT-11 | Posisi berkuantitas 0 | `GET /accounts/{id}/positions` | CONTRACT PENDING | OpenAPI tidak menyatakan apakah posisi 0 dikembalikan. Bukti kode: baris tidak pernah dihapus, jual menurunkan jumlah ke 0 (CHECK ≥ 0), `realized_pnl` kumulatif; posisi mengembalikan semua baris, `performance.holdings` hanya `totalQuantity > 0` (PORT-14). |
| PRT-12 | Cap waktu respons | `asOf` pada performance dan cash; `asOf` pada tiap posisi; `priceAsOf` per holding | KETERBATASAN KONTRAK | Bukti kode: `asOf` performance dan cash = waktu permintaan (`clock.now`); `asOf` posisi = waktu terakhir posisi berubah; `priceAsOf` = waktu pengamatan quote. Tidak ada snapshot id/versi: pembacaan antar endpoint tidak dapat dibuktikan satu snapshot (PORT-13). |
| PRT-13 | Valuasi tiap holding | `performance.holdings[]` | CONNECTED (12c, MSW) | Harga valuasi = quote terbaru; `isStale` menurut kebijakan simulasi (tanpa kebijakan aktif dianggap basi); `marketValue = totalQuantity × harga`; `unrealizedProfitLoss = marketValue − biaya perolehan holding`. |

## 5e. Tiket Order Dependencies (Batch 13a)

Batch 13a hanya tampilan tiket (tanpa pembacaan atau penulisan tiket). Tabel ini mencatat apa yang kontrak (OpenAPI, read-only) berikan dan belum berikan untuk Batch 13b/13c/14; **integrasi backend tetap DEFERRED**.

| ID | Kebutuhan UI | Kontrak | Status | Catatan |
|---|---|---|---|---|
| TKT-BE-01 | Jenis order "Limit, berlaku hari ini" | `PlaceOrderRequest.orderType` const `LIMIT`, `timeInForce` const `DAY` | VERIFIED (OpenAPI) | Satu-satunya order yang diterima; teks 13a didukung kontrak. |
| TKT-BE-02 | Kelipatan dan rentang harga | `Instrument.priceStepRules`, `priceLimit` (hanya pada rute satu instrumen) | CONNECTED (14e) | Skema `PriceStepRules`/`PriceLimitRule` ada di OpenAPI. Kelipatan diperiksa di tiket; rentang hari ini dari bar (`lowerLimit`, `upperLimit`); server memutuskan. |
| TKT-BE-03 | Ukuran lot | `Instrument.lotSize` (bisa null) | VERIFIED (OpenAPI) | Dipakai pada hint "1 lot = N lembar". |
| TKT-BE-04 | Satuan jumlah | `PlaceOrderRequest.quantity` dalam lembar (kelipatan lot) | VERIFIED; RESOLVED di FE 13b | UI memakai lot; lembar = lot × `lotSize`, BigInt, `lotSize` null menutup kolom (TKT-03). |
| TKT-BE-05 | Perkiraan nilai dan biaya | `GET /orders/estimate` (skema `OrderEstimate`) | CONNECTED (14e) | Dipanggil sekali saat Review dibuka, tidak saat mengetik. Tidak menahan apa pun; server memeriksa lagi saat order dikirim. |
| TKT-BE-06 | Daya beli / bisa dijual | `cash.buyingPower`, `positions.sellableQuantity` | SUPPORTED (dipakai Portofolio, PRT-02/03) | Dipasang pada tiket di 13b: Beli = `buyingPower` (satu bacaan kas tambahan), Jual = `sellableQuantity`; kecukupan daya beli butuh biaya (TKT-02), jadi tidak diperiksa lokal. |
| TKT-BE-07 | Pengiriman order | `POST /orders` dengan `Idempotency-Key`; 409 `INSUFFICIENT_BUYING_POWER`/`INSUFFICIENT_SHARES`/`PAPER_RUN_CLOSED`, 503 `SERVICE_PAUSED`/`SETTLEMENT_CALENDAR_MISSING` | CONNECTED (14e, mock) — digerbangkan 17b-PM; verifikasi backend nyata: retensi kuitansi (SUB-02), skema `response` (SUB-18), semantik 404 (SUB-03) | Lewat `services/orderTransport.js`. Pembatalan order tetap Batch 15. |
| TKT-BE-08 | Idempotency pengiriman order (Batch 14a) | header `Idempotency-Key` (UUID) wajib; lingkup (user, operasi, kunci); sidik badan; replay `Idempotency-Replayed: true`; 409/422 disimpan, 400/5xx/konflik sementara tidak | SUPPORTED (OpenAPI parameter + kode backend) | Retensi tanda terima TIDAK ditetapkan (SUB-02) |
| TKT-BE-09 | Pemulihan hasil kirim (Batch 14a) | `GET /requests/{idempotencyKey}?operation=PLACE_ORDER` → `outcome`, `httpStatus`, `response`, `resourceKey`; 404 `REQUEST_NOT_FOUND` ambigu | SUPPORTED dengan batas (SUB-03) | `Order` tidak membawa kunci klien; pencocokan daftar bukan bukti |
| TKT-BE-10 | Penerimaan di luar jam dan aturan harga sisi server (Batch 14a) | PENDING_ACK/QUEUED; `INVALID_LOT_MULTIPLE`/`INVALID_PRICE_STEP`/`PRICE_OUTSIDE_LIMIT` di 400 `VALIDATION_FAILED`; rincian galat dan `ORDER_VALUE_TOO_LARGE`, batas `quantity` 2^53−1, tidak memeriksa HALTED kuotasi: hanya dari kode | PARTIALLY SUPPORTED | Bukan kontrak publik; lihat TKT-01/17/19, SUB-06/07 |

## 5f. Pembatalan Order & Run Paper Baru (Batch 15a)

Bukti baru (backend NOT EXECUTED; "[kode]" = bacaan kode, bukan uji). Rincian dan matriks: `batches/batch-15-cancellation-reset.md`.

| ID | Kebutuhan | Sumber | Status | Catatan |
|---|---|---|---|---|
| CAN-C1 | Endpoint batal | `POST /api/v1/orders/{orderId}/cancel`, `Idempotency-Key` wajib, badan opsional `{expectedVersion}` strict | VERIFIED (OpenAPI) | 200 = Order; hanya 404/409 didaftar (CAN-02) |
| CAN-C2 | Status layak batal | [kode] `OPEN_ORDER_STATES` / `FINAL_ORDER_STATES`; UNKNOWN = 409 sementara | CONTRACT PENDING | CAN-01 |
| CAN-C3 | `VERSION_CONFLICT` | [kode] tersimpan atau sementara dengan kode sama | CONTRACT PENDING | CAN-03 |
| CAN-C4 | Receipt batal | `GET /requests/{key}?operation=CANCEL_ORDER` (enum OpenAPI); `resourceKey` = id order [kode] | PARTIALLY SUPPORTED | skema `response` dan retensi tak ada (CAN-06) |
| RUN-C1 | Run baru = reset | `POST /api/v1/accounts/{accountId}/runs`, badan wajib `{currentPaperRunId}`, 201 `{accountId, previousPaperRunId, paperRunId, startedAt, rulesVersion, startingCash}` | VERIFIED (OpenAPI) | satu operasi; tidak ada tutup/ganti/reset di tempat (RUN-01) |
| RUN-C2 | Pemblokir reset | [kode] OPEN_ORDERS (termasuk UNKNOWN), ACTIVE_RESERVATIONS, UNSETTLED_FILLS, PENDING_TRANSFERS; `details` = `[{blocker,count}]` | CONTRACT PENDING | RUN-02, RUN-04 |
| RUN-C3 | Perlindungan run ganda | `PAPER_RUN_CLOSED` bila `currentPaperRunId` bukan run aktif | VERIFIED (OpenAPI + kode) | RUN-07 |
| RUN-C4 | Receipt run | `operation=RESET_RUN` | PARTIALLY SUPPORTED | RUN-10 |

## 6. Backend Environment Dependencies

Pengujian integrasi nyata memerlukan:

- Backend service tersedia.
- Database **Oracle** pengujian tersedia (bukan PostgreSQL): skema `PASSSIJO_TEST` lewat `backend/.env.test`; bisa dibangun ulang dengan `npm run db:build:test` lalu `npm run seed:test`.
- Mailpit berjalan dan `EMAIL_ENABLED=true`: tanpa itu API tidak mau start (`email_required`), dan kode masuk perangkat baru atau staf tidak bisa dibaca.
- Batas 5 kode masuk per 15 menit per pengguna (`SIGN_IN_CODES_PER_15_MIN`): uji yang sering masuk ulang cepat habis kuotanya.
- Postingan dan balasan tidak bisa dihapus: uji menulis di komunitas meninggalkan data, jadi pakai skema test.
- Konfigurasi environment backend yang sesuai.
- Data uji Customer dan Staff.
- Data uji verifikasi perangkat.
- Konfigurasi origin frontend/backend.
- Pengelolaan cookie yang sesuai lingkungan pengujian.

**Catatan:**

Jangan menjalankan `db:build`, `seed:dev`, atau operasi database yang berpotensi mengubah data tanpa persetujuan dan lingkungan pengujian yang jelas.

---

## 7. Frontend Development Policy

Selama backend integration ditunda:

1. Frontend dikembangkan menggunakan kontrak OpenAPI yang tersedia.
2. MSW digunakan untuk pengujian perilaku frontend.
3. Browser mock dipakai untuk validasi interaksi UI.
4. Web Locks dan marker dapat diuji pada browser nyata dengan keterbatasan mock yang terdokumentasi.
5. Tidak ada perubahan backend dari task frontend.
6. Tidak ada workaround yang memanipulasi cookie HttpOnly.
7. Risiko keamanan yang memerlukan backend tidak dinyatakan selesai.
8. Perubahan kontrak backend di masa mendatang harus ditinjau dampaknya pada frontend.

---

## 8. Status Keseluruhan

| Area | Status |
|---|---|
| Authentication frontend implementation | IMPLEMENTED |
| Authentication mock integration | TESTED |
| Browser single-tab mock | TESTED |
| Browser multi-tab Web Locks | TESTED |
| Backend integration | PARTIAL: uji manual lokal 17 Des 2026 (masuk, Beranda, Pasar, Order (baca), Portofolio, Komunitas); belum ada backend yang di-hosting (§9) |
| Backend B-4 | OPEN (diperiksa ulang di kode 21 Des 2026) |
| Backend B-9 | FIXED 2026-12-17 (BE-02) |
| Cross-tab security hardening | PARTIAL: FE-BE-01 mitigated in frontend (backend validation pending); FE-BE-02 deferred; FE-BE-03/04 backend-dependent; FE-BE-05 resolved in backend |
| Production readiness | NOT READY |

**Kesimpulan:**

Pengembangan frontend BIONS dapat dilanjutkan tanpa menjalankan backend nyata untuk saat ini.

Namun, penyelesaian backend dependencies dan pengujian integrasi yang relevan merupakan prasyarat sebelum autentikasi dinyatakan siap produksi.

## Batch 17b — Pantauan dan Dokumen (CONNECTED pada MSW saja; bukan integrasi backend nyata)

| ID | Fitur | Endpoint (OpenAPI) | Status | Catatan |
|---|---|---|---|---|
| WL-01 | Kelola pantauan: lihat | `GET /watchlists` | CONNECTED (17b, MSW) | Setiap daftar = satu kartu (tidak digabung). Strip Pantauan tetap meratakan semua daftar (MKT-12); halaman menyatakannya. |
| WL-02 | Buat daftar "Pantauan Utama" | `POST /watchlists` `{name}` | CONNECTED (17b, MSW) | Hanya atas aksi pengguna; baca dulu; tidak ada POST ulang otomatis; 409 saja bukan bukti sukses (W17-02). Tanpa `Idempotency-Key` (kontrak tidak punya). |
| WL-03 | Tambah saham | `POST /watchlists/{id}/items` `{instrumentId}` | CONNECTED (17b, MSW) | 201 baru / 200 sudah ada / 404 / 409 `WATCHLIST_FULL`. Pemilih saham memakai `GET /instruments` berhalaman: **tidak ada parameter pencarian di kontrak (W17-03, CONTRACT PENDING)**. |
| WL-04 | Hapus saham | `DELETE /watchlists/{id}/items/{instrumentId}` | CONNECTED (17b, MSW) | 204 juga bila tidak ada. |
| WL-05 | Detail saham: tambah/hapus | (WL-02..04) | CONNECTED (17b, MSW) | Target daftar: "Pantauan Utama" bila ada, selain itu daftar TERTUA; instrumen di beberapa daftar: tombol menuju halaman Pantauan (tanpa multi-write tersembunyi). Tidak ada atomisitas antara membuat daftar dan menambah saham. |
| DOC-01 | Daftar dokumen | `GET /accounts/{id}/documents` | CONNECTED (17b, MSW) | Semua run (default kontrak); filter `documentType`; paging server. Jawaban yang memuat dokumen akun lain ditolak seluruhnya. |
| DOC-02 | Unduh PDF | `GET /documents/{id}/download` | CONNECTED (17b, MSW) | URL hanya dari ID; tipe `application/pdf`, tidak kosong, awalan `%PDF-`, hash `X-Document-SHA256` = hash daftar bila keduanya ada. Perilaku nyata (hash berkas, 503) belum terbukti. |
| DOC-03 | Minta laporan bulanan | `POST /accounts/{id}/statements` | DEFERRED (K7) | Tidak diimplementasikan; baris "Tersedia 1 Jan 2027" pada FigCraft tidak ada padanan di kontrak dan tidak digambar. |

## Batch 17c — Notifikasi (CONNECTED pada MSW saja; bukan integrasi backend nyata)

| ID | Fitur | Endpoint (OpenAPI) | Status | Catatan |
|---|---|---|---|---|
| NOTIF-01 | Daftar notifikasi, jumlah belum dibaca, bel | `GET /notifications` (`unreadOnly`, `page`, `pageSize`) | CONNECTED (17c, MSW) | `unreadCount` = semua yang belum dibaca. Dibaca saat layout dipasang, panel dibuka, dan setelah tulis (K9); tanpa polling/push/SSE. |
| NOTIF-02 | Tandai satu dibaca | `POST /notifications/{id}/read` | CONNECTED (17c, MSW) | Transport tulis 17a (tanpa allowlist baru). Tanpa `Idempotency-Key`. Hasil tak pasti diverifikasi dengan membaca ulang. |
| NOTIF-03 | Tandai semua dibaca | `POST /notifications/read-all` | CONNECTED (17c, MSW) | `{updated}` tidak dibandingkan dengan hitungan layar. |
| NOTIF-04 | Tujuan tautan | `Notification.deepLink`, `POST /me/deep-links/check` | Tautan: CONNECTED (validasi lokal, W17-04). Pemeriksaan server: TIDAK DIPAKAI (di luar allowlist 17a) | Lihat N17-02, N17-03, N17-04. |
| NOTIF-05 | Preferensi notifikasi | `GET/PUT /me/notification-preferences` | GET: CONNECTED (17d, MSW, baca saja). PUT: TIDAK DIPAKAI (K6) | Status per kanal dari `enabled`/`locked`/`deliveryAvailable`; push selalu "Belum tersedia" selagi `deliveryAvailable` false. |
| ACCT-01 | Nama tampilan akun | `GET /me` tanpa nama tampilan; tidak ada endpoint ubah nama akun | CONTRACT PENDING (K3) | Tab Profil baca saja. `PUT /me/profile` adalah profil Komunitas dan tidak dipakai. |
| DEV-01 | Daftar perangkat | `GET /me/devices` | CONNECTED (17a baca, 17d layar; MSW) | `current` dipercaya hanya bila tepat satu. Sesi lama (sebelum slice E1) mungkin tanpa `current`: pencabutan nonaktif. |
| DEV-02 | Cabut perangkat | `POST /me/devices/{id}/revoke` | CONNECTED (17d, MSW) | Hanya perangkat non-current terverifikasi; tanpa `Idempotency-Key`; hasil tak pasti diverifikasi dengan membaca ulang. Perilaku `currentSessionEnded` untuk perangkat lain belum terbukti di backend nyata. |
| DEV-03 | Ganti nama perangkat, push | `PATCH /me/devices/{id}`, `PUT /me/push-registration` | DITUNDA / TIDAK DIPAKAI | Tanpa UI di FigCraft; tanpa izin browser. |
| CONSENT-01 | Kebijakan yang disetujui | `GET /me/consents` | CONNECTED (17d, MSW, baca saja) | `textUri` "simulated" dan tidak dirender; `POST /me/consents` tidak dipakai. |
| PREF-01 | Preferensi tampilan server | `GET/PUT /me/preferences` | DITUNDA (K5) | `usePreferencesStore` tidak disambungkan. |

## Batch 18b — Registrasi (CONNECTED pada MSW saja; bukan integrasi backend nyata)

| ID | Kebutuhan | Endpoint | Status | Catatan |
|---|---|---|---|---|
| REG-01 | Buat akun pelanggan | `POST /auth/register` | CONNECTED (18b, MSW) | Publik, 201 User tanpa token; 400, 409 `USERNAME_TAKEN`/`EMAIL_TAKEN`, 429. Tidak idempoten. Perilaku nyata (batas laju, email) belum terbukti. |
| REG-02 | Aturan sandi | `POST /auth/register` | CONTRACT PENDING | Panjang minimum = konfigurasi server; hanya batas 72 byte yang diketahui klien. |
| REG-03 | Nama tampilan saat daftar | tidak ada di `/auth/register` | NOT SUPPORTED | Desain s8 memilikinya; kontrak tidak. `PUT /me/profile` (Komunitas) terpisah. |
| REG-04 | Persetujuan dan kebijakan privasi saat daftar | `POST /me/consents` (butuh sesi) | DITUNDA ke 18c; teks hukum BELUM ADA | Tidak ada purpose code privasi; `textUri` simulasi. |
| REG-05 | Lanjutan onboarding | `GET /accounts`, `/me/consents`, `/risk-*`, `/applications` | NOT STARTED (18c–18e) | Lihat `batches/batch-18-plan.md`. |

## Batch 18c — Gerbang onboarding dan consent (CONNECTED pada MSW saja; bukan integrasi backend nyata)

| ID | Kebutuhan | Endpoint | Status | Catatan |
|---|---|---|---|---|
| ONB-01 | Apakah pelanggan punya akun | `GET /accounts` | CONNECTED (18c, MSW) | Satu-satunya fakta untuk "perlu onboarding". Tidak ada field `onboardingCompleted`. Status aplikasi: 18d. |
| ONB-02 | Terima ketentuan | `POST /me/consents` `TERMS_ACCEPTANCE` | **CONTRACT PENDING (teks resmi BELUM ADA)** | Layanan, transport, dan baca-balik selesai dan diuji dengan fixture sintetis; UI penerimaan NONAKTIF sampai Syarat resmi ada. Tanpa purpose code privasi; email riset tidak dipetakan. |
| ONB-03 | Posisi kebijakan | `GET /me/consents` | CONNECTED (18c, MSW) | `textUri`/`textSha256` tidak dipakai. |
| REG-08 | Hasil 5xx registrasi | `POST /auth/register` | CONTRACT PENDING | Kontrak hanya 400/409/429; semua 5xx diperlakukan "belum pasti". Perlu konfirmasi apakah backend dapat menjawab 5xx setelah komit. |
| ONB-04 | Kuesioner risiko, pengajuan akun, aktivasi | `/risk-*`, `/applications` | NOT STARTED (18d) | Saldo awal hanya dari server (D-10). |

## Batch 18d — Profil risiko, pengajuan, aktivasi (CONNECTED pada MSW saja; bukan integrasi backend nyata)

| ID | Kebutuhan | Endpoint | Status | Catatan |
|---|---|---|---|---|
| ONB-04 | Kuesioner risiko | `GET /risk-questionnaire` | CONNECTED (18d, MSW) | Versi dan soal dari server, tanpa poin. |
| ONB-04b | Asesmen risiko | `GET/POST /risk-assessments` | CONNECTED (18d, MSW) | Skor dan band dari server; 200 jawaban sama, 201 baru, 409 `QUESTIONNAIRE_OUTDATED`; tanpa `Idempotency-Key`; 5xx diperlakukan tak pasti. |
| ONB-09 | Pengajuan akun | `POST /applications` | CONNECTED (18d, MSW) | `Idempotency-Key` wajib (satu per niat, di memori); tanpa replay; rekonsiliasi dengan GET. Perilaku nyata (kunci, balapan, 5xx) belum terbukti. |
| ONB-10 | Daftar dan detail pengajuan | `GET /applications`, `GET /applications/{id}` | CONNECTED (18d, MSW) | Status selain APPROVED hanya hasil hook tes di mock. |
| ACCT-02 | Saldo awal akun baru | `GET /accounts/{id}/cash` | CONNECTED (18d, MSW) | Satu-satunya sumber saldo (D-10). Nilai fixture mock bukan nilai backend. |
| ONB-02 | Terima ketentuan | `POST /me/consents` | **CONTRACT PENDING (teks resmi BELUM ADA)** | Menghambat pelanggan baru menyelesaikan onboarding lewat UI biasa. |

## Batch 18e — Integrasi dan klarifikasi lingkup

| ID | Kebutuhan | Endpoint | Status | Catatan |
|---|---|---|---|---|
| ONB-02 | Terima ketentuan | `POST /me/consents` | **CONNECTED (2026-12-28)** | Teks datang dari `GET /legal`, setelah ADMIN menyetujuinya di Kontrol Simulasi (`POST /staff/legal/approval`). Sebelum itu langkah Ketentuan tetap nonaktif. Teksnya masih draf. |
| ONB-06 | Reload dan niat pengajuan | `POST /applications`, `GET /applications`, `GET /accounts` | **OPEN** sampai perilaku backend nyata diverifikasi | Kunci idempotensi hanya di memori; pengajuan yang masih diproses saat reload bisa tampak belum ada. |
| ACCT-03 | Federasi dengan akun BIONS nyata (live) | tidak ada di kontrak | **NOT SUPPORTED — keputusan produk/arsitektur terpisah** | `User` = identitas login simulator; `Account` dari onboarding = PAPER; Paper Run milik akun itu. Tidak ada SSO, tidak ada penggabungan identitas PAPER/live. |
| ACCT-04 | Trading pada akun sintetis di mock | `POST /orders` pada akun baru | SUPPORTED (mock, sejak 2026-12-22) | Order (estimasi, kirim, daftar, detail, batal), top-up/tarik dana, run baru, dan `GET /requests/{key}` berjalan pada akun milik pelanggan itu sendiri (`mocks/handlers/tradingScope.js`). Order tidak pernah terisi (tidak ada matching engine). |
| VERIF-01 | Verifikasi backend nyata untuk registrasi dan onboarding | semua endpoint Batch 18 | DEFERRED (Batch 22) | Semua bukti Batch 18 adalah mock/jsdom. |

| SUP-BE-01 | Baca kasus pelanggan (Batch 19b) | `GET /support/cases?page&pageSize`, `GET /support/cases/{id}` (kasus orang lain = 404 `CASE_NOT_FOUND`) | SUPPORTED (OpenAPI + kode backend dibaca) | Tanpa pencarian, sort, atau filter. Verifikasi backend nyata ditunda ke Batch 22. |
| SUP-BE-02 | Buka kasus dan balas (19c) | `POST /support/cases`, `POST /support/cases/{id}/messages` | SUPPORTED di kontrak, DIPAKAI FE (mock) sejak 19c | Tanpa `Idempotency-Key`: hasil tak pasti tidak dapat dipastikan (D-S3, SUP-06). 5xx diperlakukan tak pasti. Batas lima kasus berjalan (409 `TOO_MANY_OPEN_CASES`) dan `CASE_CLOSED` dari kode backend. Verifikasi backend nyata ditunda ke Batch 22. |
| SUP-BE-03 | Lampiran Support | — | NOT SUPPORTED | `purpose` unggah hanya `POST_ATTACHMENT` dan `RESEARCH_VERSION`. |
| SUP-BE-04 | Pelanggan menutup atau membuka ulang kasus | — | NOT SUPPORTED | Hanya staf yang menyelesaikan; `CLOSED` belum pernah diisi backend. |
| SUP-BE-05 | Kesetiaan mock Support (Batch 19d) | OpenAPI + kode backend dibaca vs mock | Dibandingkan; lihat tabel di `batch-19-plan.md` | Belum dimodelkan di mock: 415 jenis media, batas laju, pembersihan teks dan hitungan byte di server. Verifikasi backend nyata ditunda ke Batch 22. |
| RES-BE-01 | Baca riset pelanggan (Batch 20b) | `GET /research` (documentType, symbol, page, pageSize), `GET /research/{id}`, `GET /research/{id}/versions/{n}`, `.../download` | SUPPORTED (OpenAPI + kode backend dibaca) | Tanpa pencarian atau sort. `mayRead`: PUBLIC; ENTITLED dengan hibah aktif; INTERNAL hanya staf; selainnya 404. Verifikasi backend nyata ditunda ke Batch 22. |
| RES-BE-02 | Isi dan ringkasan riset | — | NOT SUPPORTED | Tidak ada field teks artikel, ringkasan, atau catatan versi. Butuh keputusan produk atau kontrak baru. |
| RES-BE-03 | Integritas PDF | `sha256` pada versi dan header `X-Document-SHA256` | SUPPORTED | Server memeriksa file CLEAN terhadap hash; peramban mencocokkan header dan hash byte bila bisa. |
| RES-BE-04 | Ide trading (`tradingIdeas`) | di detail versi | SUPPORTED di kontrak, DITUNDA di FE | D-R3. |
| COM-BE-01 | Riwayat revisi postingan (Batch 20c) | `GET /posts/{postId}/revisions` | SUPPORTED (OpenAPI + kode backend dibaca) | Penulis melihat semua revisi; pembaca lain tidak melihat revisi lama yang di-HIDE/REMOVE kecuali dipulihkan moderator. Mock memakai isi lama buatan untuk postingan data contoh yang direvisi sebelum halaman dimuat. |
| COM-BE-02 | Penulisan Community hanya CUSTOMER dengan profil | semua POST/PUT/DELETE Community | SUPPORTED | Staf: 403 `CUSTOMERS_ONLY`; pelanggan tanpa profil: 409 `PROFILE_REQUIRED` (laporan tidak butuh profil). Tidak butuh akun PAPER. |
| COM-BE-03 | Tulis post/balasan tanpa idempotency | `POST /posts`, `POST /posts/{id}/replies` | NOT SUPPORTED | Hasil hilang tak bisa dipastikan; FE hanya memberi kandidat dan tidak mengulang. Butuh kunci idempotensi di backend. |
| COM-BE-04 | Urutan penolakan tulis Community (Batch 20d) | semua tulis Community | SUPPORTED (kode backend dibaca) | `authenticate`, lalu validasi params dan body, lalu `requireCustomer` di service. Mock mengikuti urutan ini; bentuk body lengkap (mis. batas panjang) dan kode galat rinci tetap perlu dicocokkan di Batch 22. |
| STF-BE-01 | Model peran staf (Batch 21b) | `GET /me` (`staffRoles`), `requireStaffRole` di semua route `/staff/*` | SUPPORTED (kode backend dibaca) | Grant independen; ADMIN bukan superuser; grant dibaca tiap permintaan; sesi harus selesai langkah kode email (`MFA_REQUIRED`). FE hanya membentuk antarmuka. |
| STF-BE-02 | Baca log audit staf | — | NOT SUPPORTED | Audit hanya ditulis; tidak ada endpoint baca. |
| STF-BE-03 | Administrasi peran dan sesi staf | — | NOT SUPPORTED | Tidak ada endpoint; halaman "Belum tersedia". |
| STF-BE-04 | Ringkasan staf | — | NOT SUPPORTED | Tidak ada endpoint ringkasan; kartu landing hanya navigasi dan satu bacaan `attention`. |
| STF-BE-05 | Pencarian pengguna untuk grant riset dan pembatasan | — | NOT SUPPORTED | Hanya `userId`; keputusan produk (S6) untuk 21e dan 21f. |
| STF-BE-06 | Saklar layanan (Batch 21c) | `GET` dan `PUT /staff/ops/service-controls` | SUPPORTED (kode dibaca) | Enam layanan; ubah perlu grant tim layanan, SECURITY_OPS, atau ADMIN; tanpa Idempotency-Key. Efek saklar AI belum terbukti di kode. |
| STF-BE-07 | Status ops (Batch 21c) | `GET /staff/ops/status` | SUPPORTED | Dibaca penuh; kode `attention` yang tak dikenal tampil sebagai teks. |
| STF-BE-08 | Outbox gagal dan kirim ulang (Batch 21c) | `GET /staff/ops/outbox/dead`, `POST .../replay` | SUPPORTED | Tanpa payload; kirim ulang hanya TRADING_OPS dan ADMIN; 404 dan 409 terdokumentasi; tanpa Idempotency-Key, jadi jawaban yang hilang tidak dapat dipastikan. |
| STF-BE-09 | Antrean dan detail kasus staf (Batch 21d) | `GET /staff/support/cases`, `GET /staff/support/cases/{id}` | SUPPORTED (kode dibaca) | SUPPORT atau ADMIN; `all` = antrean + milik saya; ADMIN membuka kasus apa pun lewat ID; detail kasus petugas lain = 404; catatan internal hanya di tampilan staf. |
| STF-BE-10 | Ambil, balas atau catat, selesaikan kasus (Batch 21d) | `POST .../assign`, `.../messages`, `.../resolve` | SUPPORTED | Hanya petugas yang ditugaskan yang bekerja (409 `CASE_NOT_ASSIGNED_TO_YOU`); ambil hanya kasus OPEN tanpa petugas (409 `CASE_NOT_ASSIGNABLE`); tanpa Idempotency-Key, jadi jawaban yang hilang tidak dapat dipastikan dan balasan ganda mungkin terjadi bila dikirim ulang. |
| STF-BE-11 | Notifikasi balasan dukungan (Batch 21d) | worker outbox, `SUPPORT_REPLY` | SUPPORTED (kode dibaca) | Dibuat oleh worker setelah balasan CUSTOMER atau penyelesaian; tidak mengulang isi; tautan `/support/cases/{id}`; tidak untuk catatan INTERNAL. Waktu kemunculan di backend nyata tidak dijamin seketika. |
| STF-BE-12 | Pencarian, ganti petugas, buka ulang, prioritas, lampiran Dukungan | — | NOT SUPPORTED | Tidak ada endpoint; tidak dibuat di FE. |
| STF-BE-13 | Moderasi: antrean, revisi, lampiran, keputusan, pembatasan (Batch 21e) | tujuh operasi `/staff/moderation/**` | SUPPORTED (kode dibaca) | Hanya MODERATOR. `reports`, `flags`, `actions` bertipe `object` di OpenAPI: FE membaca bidang yang kini ditulis backend; kepastian skema perlu dari tim backend. |
| STF-BE-14 | Konkurensi keputusan (Batch 21e) | `POST .../actions` | SUPPORTED (kode dibaca) | Baris kiriman dikunci; 409 REVISION_NOT_CURRENT atau POST_REMOVED. Tidak ada Idempotency-Key: hasil tidak pasti tidak dapat dibuktikan lewat permintaan ulang. |
| STF-BE-15 | Pencarian pengguna, banding moderasi, ACCOUNT_ACCESS | — | NOT SUPPORTED | Tidak ada endpoint atau belum ditegakkan; tidak dibuat di FE. |
| STF-BE-16 | Daftar dokumen staf dan isi `latestVersion` (Batch 21f) | `GET /staff/research/documents` | SUPPORTED (kode dibaca) | Item hanya `object` di OpenAPI; FE membaca bidang yang kini ditulis backend. Kepastian skema perlu dari tim backend. |
| STF-BE-17 | Status unggahan (Batch 21f) | `GET /uploads/{fileId}` | SUPPORTED, TANPA GERBANG STAF | Hanya `authenticate` dan pemilik berkas; tidak ada pemeriksaan MFA atau grant. Perlu keputusan backend apakah itu disengaja. |
| STF-BE-18 | Pemindaian dan penerbitan terjadwal (Batch 21f) | worker | SUPPORTED (kode dibaca) | Berkas PENDING sampai worker memindai; tanpa pemindai unggahan 503. Penerbitan terjadwal dilakukan worker atas nama penyetuju. FE tidak memodelkan jeda dan tidak polling. |
| STF-BE-19 | Daftar unggahan milik publisher, penyuntingan ide trading, pencarian pengguna | — | NOT SUPPORTED / tidak dalam lingkup | Tidak ada endpoint daftar unggahan: unggahan yang jawabannya hilang tidak dapat ditemukan lagi oleh FE. |
| STF-BE-20 | Perilaku `GET /uploads/{id}` untuk staf (Batch 21g) | `GET /uploads/{fileId}` | DIVERIFIKASI DARI KODE | Hanya `authenticate`; pemilik berkas saja yang melihat; tidak ada MFA atau grant. Pertanyaan tetap: apakah staf tanpa langkah kode memang boleh membaca status unggahan sendiri. FE tidak menambah pemeriksaan sendiri. |
| STF-BE-21 | Matriks grant yang dipegang FE (Batch 21g) | seluruh `/staff/**` | DIVERIFIKASI | 31 rute dicocokkan dengan berkas rute backend: Ops (status, antrean mati: TRADING_OPS, SECURITY_OPS, ADMIN; kirim ulang: TRADING_OPS, ADMIN; kontrol: gabungan peran pengalih), Support (SUPPORT, ADMIN), Moderasi (MODERATOR), Riset (RESEARCH_PUBLISHER). Tes gagal bila backend mengubahnya dan berkasnya terbaca. |

---

## 9. Audit Integrasi Frontend–Backend (21 Desember 2026)

> Catatan penggabungan PR #28 (21 Desember 2026): tabel 9.2 ditulis sebelum PR #28 digabung. Halaman Registrasi, Onboarding, Pantauan, Notifikasi, Bantuan, Dokumen, Riset, Pengaturan dan konsol staf sekarang terhubung ke MSW (lihat tabel Batch 17b–21 di atas); yang masih placeholder hanya `/app/funding`. Keadaan terbaru sisi pelanggan (22 Desember 2026) ada di 9.6.

Perbandingan dua arah antara `backend/docs/openapi.yaml` (120 operasi, cocok dengan router backend) dan kode frontend (`src/services`, `src/app/routes.jsx`). Sumber bukti: bacaan kode 21 Desember 2026, serta uji manual browser → proxy Vite → backend nyata lokal pada 17 Desember 2026. Hanya `main` yang dihitung.

### 9.1 Yang masih kurang agar keduanya bisa dipakai bersama

| ID | Masalah | Dampak | Tindak lanjut |
|---|---|---|---|
| INTG-01 | Belum ada backend yang di-hosting. Keputusan tempat jalan masih terbuka (`docs/decisions/0009-production-topology-open.md`). Netlify (`netlify.toml`) dan `vercel.json` hanya membangun demo mock (`build:demo`). | Situs yang di-deploy tidak bisa memakai data nyata. | Putuskan hosting backend; buat build `VITE_API_MODE=real` untuk situs itu. |
| INTG-02 | Refresh dan device cookie memakai `SameSite=Strict` (BE-09). `*.netlify.app` ada di Public Suffix List, jadi situs Netlify dan API di domain lain adalah dua situs berbeda. | Cookie refresh tidak terkirim: pengguna keluar setiap kali halaman dimuat ulang. | Paling sederhana: alihkan `/api/*` lewat Netlify ke backend (rewrite 200), sehingga origin sama dan `VITE_API_BASE_URL=/api/v1` tetap berlaku. Lalu atur `CORS_ORIGINS` dan HTTPS (`Secure`) di backend. |
| INTG-03 | 17 commit backend ada di cabang yang tidak pernah masuk `main` (`origin/docs/fix-doc-errors`, `origin/feat/guide-gaps`, `origin/fix/small-bugs`). Isinya antara lain 8 operasi API tambahan (`/staff/users*`, `/staff/ops/incidents*`), push notification, waktu settlement per fill, laporan status, dan Frontend Developer Guide v1.5. | Frontend dan dokumen ini mengikuti `main`; fitur tersebut tidak tersedia di backend yang dijalankan dari `main`. | Putuskan apakah cabang itu digabung ke `main`. |
| INTG-04 | Logout menghapus cookie tanpa memeriksa kepemilikan sesi (BE-01). | Dua akun di satu browser: logout salah satu bisa mengeluarkan yang lain. | Perbaikan backend. |
| INTG-05 | Preferensi tidak tersambung. Frontend menyimpan `theme` (`light`/`dark`/`system`), `language`, `compactLayout`, `maskBalances` hanya di browser (`stores/usePreferencesStore.js`). Backend punya `GET/PUT /me/preferences` dengan `theme` (`LIGHT`/`DARK`/`SYSTEM`), `languageCode` (`id`/`en`), `hideBalances`, `textScale`. | Pilihan tidak ikut ke perangkat lain. Ejaan `theme` berbeda; `compactLayout` tidak ada di backend; `textScale` tidak ada di frontend. | Petakan nilai saat halaman Pengaturan dibangun; putuskan nasib `compactLayout` dan `textScale`. |
| INTG-06 | Kode saham demo (`DEMO-A`, `DEMO-B`) mengandung tanda hubung; backend hanya menerima `^[A-Z0-9]{1,12}$`. Pola frontend (`utils/postContract.js`) ikut mengizinkan `-` demi data demo. | Kode bertanda hubung hanya berhasil di mock; di backend nyata ditolak (pesan sudah tampil di kolomnya). | Samakan data mock dengan aturan backend, lalu perketat pola frontend. |
| INTG-07 | Indeks tidak pernah berubah: worker belum menghitung indeks, hanya contoh dari seed (README backend). | Beranda selalu menandai indeks sebagai data lama. | Perhitungan indeks di worker. |

### 9.2 Ada di backend, belum dipakai frontend

Frontend memanggil 44 dari 120 operasi; 2 di antaranya (`POST /orders/{id}/cancel`, `POST /accounts/{id}/runs`) sudah dibangun dan dites tetapi tombolnya dimatikan di UI (`features/activationGuard.test.jsx`). 76 operasi belum dipakai:

| Area | Operasi backend | Jumlah | Keadaan frontend |
|---|---|---|---|
| Health | `GET /health/live`, `GET /health/ready` | 2 | Tidak diperlukan UI |
| Daftar akun | `POST /auth/register` | 1 | `/register` placeholder |
| Perangkat (lebih untuk mobile) | `GET /me/devices`, `PATCH /me/devices/{id}`, `POST /me/devices/{id}/revoke`, `GET/PUT/DELETE /me/push-registration`, `POST /me/deep-links/check` | 7 | Belum ada (daftar perangkat cocok untuk Pengaturan) |
| Onboarding | `GET /risk-questionnaire`, `GET/POST /risk-assessments`, `GET/POST /applications`, `GET /applications/{id}` | 6 | `/onboarding` placeholder |
| Pasar | `GET /market/sessions/today` | 1 | Tidak dipakai (MKT-11) |
| Dana | `GET/POST /accounts/{id}/transfers` | 2 | `/app/funding` placeholder; ditunda atas keputusan user (FE-FUND-01) |
| Pengaturan | `GET/PUT /me/preferences`, `GET/POST /me/consents`, `GET/PUT /me/notification-preferences` | 6 | `/app/settings` placeholder (INTG-05) |
| Watchlist | `POST /watchlists`, `DELETE /watchlists/{id}`, `POST /watchlists/{id}/items`, `DELETE /watchlists/{id}/items/{instrumentId}` | 4 | Hanya baca; `/app/watchlists` placeholder (MKT-23) |
| Notifikasi | `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all` | 3 | Lonceng dan `/app/notifications` placeholder |
| Bantuan | `GET/POST /support/cases`, `GET /support/cases/{id}`, `POST /support/cases/{id}/messages` | 4 | `/app/support` placeholder |
| Dokumen | `GET /accounts/{id}/documents`, `POST /accounts/{id}/statements`, `GET /documents/{id}`, `GET /documents/{id}/download` | 4 | `/app/documents` placeholder |
| Riset | `GET /research/{id}`, `GET /research/{id}/versions/{v}`, `GET .../download` | 3 | Hanya daftar ringkas di Beranda; `/app/research` placeholder |
| Komunitas | `GET /posts/{id}/revisions`; `researchLinks` dan lampiran PDF pada `POST /posts`; `GET /uploads/{fileId}` | 2 | Riwayat revisi, tautan riset, dan PDF belum; gambar sudah |
| Staf: moderasi | `GET /staff/moderation/queue`, `GET .../revisions/{id}`, `GET .../revisions/{id}/attachments/{aid}`, `POST .../revisions/{id}/actions`, `GET/POST /staff/moderation/users/{id}/restrictions`, `POST .../restrictions/{id}/revoke` | 7 | `/staff/moderasi` placeholder |
| Staf: bantuan | `GET /staff/support/cases`, `GET .../{id}`, `POST .../{id}/assign`, `POST .../{id}/messages`, `POST .../{id}/resolve` | 5 | `/staff/dukungan` placeholder |
| Staf: penerbitan riset | `POST /staff/research/uploads`; dokumen (GET, POST, GET satu, PATCH); versi (POST, PATCH, workflow, download); grant (GET, POST, revoke); penulis (GET, POST) | 14 | `/staff/riset` placeholder |
| Staf: operasi | `GET /staff/ops/status`, `GET /staff/ops/service-controls`, `PUT .../service-controls/{code}`, `GET /staff/ops/outbox/dead`, `POST .../outbox/{id}/replay` | 5 | `/staff/status-layanan`, `/staff/kontrol-simulasi` placeholder |

### 9.3 Ada di frontend (desain atau UI), belum ada di backend

Keadaan pada 21 Desember 2026, sebelum perbaikan backend. Yang berlaku sekarang: 9.5 (backend) dan 9.6 b (layar).

| Kebutuhan UI | Yang kurang di backend | Rujukan |
|---|---|---|
| Grafik penutupan harian indeks di Beranda | Tidak ada riwayat indeks; `GET /market/indices` hanya level terakhir | DASH-06 |
| Ringkasan pasar (naik/turun/tetap, volume, nilai, frekuensi) | Tidak ada endpoint | DASH-07 |
| Pencarian saham | `GET /instruments` hanya `page`, `pageSize` | MKT-08 |
| Harga, tertinggi, terendah, volume per baris Daftar saham | Item daftar tanpa kuotasi | MKT-06 |
| Satuan volume | OpenAPI `volume: integer` tanpa satuan | MKT-17 |
| Nilai dan biaya tiap fill | Fill hanya `fillId`, `quantity`, `price`, `executedAt` | ORD-04 |
| Tab "Terbuka"/"Selesai" dan angkanya | `GET /orders` hanya satu `status`; tidak ada hitungan | ORD-09 |
| Riwayat mutasi kas | Hanya top-up/penarikan (`/transfers`), tidak ada buku kas | PRT-06 |
| Imbal hasil (%) | `returnPercent` selalu `null` (`performance.service.js`) | PRT-08 |
| Gambar cover dan avatar profil | Kontrak tidak punya gambar; frontend memilih satu dari empat ilustrasi | A36 (`mock-assumptions.md`) |
| "Riset yang sering dirujuk" di samping Komunitas | Tidak ada endpoint (dibiarkan tidak tampil) | Desain FigCraft |
| Menghapus postingan sendiri | Tidak ada endpoint | — |
| Tanya jawab AI tentang riset yang terbit atau portofolio | Tidak ada; hanya asisten belajar (`POST /ai/education/questions`) | DASH-11 |
| Akun asli ("segera hadir") | Hanya akun simulasi | — |
| Halaman staf "Log audit" dan "Peran & akses" | Tidak ada endpoint audit log; alat pengguna staf (status, sesi, peran) hanya ada di cabang di luar `main` (INTG-03) | — |

### 9.4 Yang sudah dicoba dengan backend nyata (manual, lokal)

| Area | Endpoint | Tanggal, skema | Hasil |
|---|---|---|---|
| Masuk dan sesi | login (200, 202, 401), `login/verify`, `refresh` (200, 401, 503), `logout` (204), `GET /me` | 17 Des, `PASSSIJO_DEV` | Sesuai (BE-03 s.d. BE-08) |
| Beranda | `accounts`, `cash`, `performance`, `positions`, `orders`, `market/indices`, `research`, `feed`, `watchlists` | 17 Des, `PASSSIJO_DEV` | 200, diterima normalisasi; kebenaran angka tidak dibandingkan dengan perhitungan backend |
| Pasar | `instruments`, `instruments/{id}`, `quote` (200, 404 `QUOTE_NOT_FOUND`), `bars` | 17 Des, `PASSSIJO_DEV` | Sesuai |
| Order | `GET /orders`, `GET /orders/{id}`, `GET /orders/estimate` | 17 Des, `PASSSIJO_DEV` | Sesuai. **`POST /orders` belum dikirim ke backend nyata** (uji kirim order memakai mock) |
| Komunitas | feed (semua, topik, diikuti), post, balasan, reaksi, laporan, edit, konflik revisi, jawaban hilang, moderasi, pembatasan, batas 10 tulisan/jam, tanpa profil | 17 Des, `PASSSIJO_TEST` | Sesuai; satu perbaikan frontend (`field` `symbols.0`) |
| Belum dicoba | unggah gambar (`POST /uploads`, butuh ClamAV), `GET /posts/{id}/attachments/{id}`, batal order, run baru, semua rute staf dari browser | — | — |

Jumlah halaman bacaan komunitas yang dinormalisasi tanpa galat: 226 postingan dan 23 balasan (`PASSSIJO_TEST`, 17 Des 2026).

### 9.5 Perbaikan backend dan database (21 Desember 2026)

Backend dan database sekarang bisa menyimpan dan mengirim data dari 9.1 dan 9.3. Layarnya disambungkan pada 27 Desember 2026 (9.6 b). Rinciannya ada di `backend/docs/openapi.yaml`, `backend/README.md` dan `database_template/README.md`.

| ID | Status | Yang tersedia sekarang |
| --- | --- | --- |
| INTG-03 | Selesai | `origin/docs/fix-doc-errors` digabung ke `main` (`53e6079`, sudah di-push): alat pengguna staf, insiden, push, waktu settlement per fill, Frontend Developer Guide v1.5 (`docs/BIONS-Frontend-Developer-Guide-v1.5.md`). |
| INTG-04 | Selesai | `POST /auth/logout` tidak menghapus cookie refresh milik sesi lain yang masih aktif. |
| INTG-05 | Backend siap | `compactLayout` ditambahkan ke `/me/preferences`. Pemetaan `theme` (`light` ↔ `LIGHT`), `language` ↔ `languageCode`, `maskBalances` ↔ `hideBalances` dikerjakan saat penyambungan. |
| INTG-06 | Tetap di frontend | Data mock yang harus disamakan; backend tidak berubah. |
| INTG-07 | Selesai | Worker (`index_levels`) menghitung level indeks setiap hari bursa dari saham anggotanya (`BNS_INDEX_CONSTITUENT`). |
| DASH-06 | Selesai | `GET /market/indices/{indexId}/bars?from=&to=`; seed berisi 30 hari bursa per indeks. |
| DASH-07 | Selesai | `GET /market/summary?sessionDate=`: naik, turun, tetap, tidak ditransaksikan, volume, nilai, frekuensi. |
| MKT-08 | Selesai | `GET /instruments?q=` (kode diawali, atau nama berisi). |
| MKT-06 | Selesai | Setiap item `GET /instruments` punya `latestDay`: harga terakhir, perubahan dan persen, pembukaan, tertinggi, terendah, volume, frekuensi, nilai. |
| MKT-17 | Selesai | Volume dalam lembar saham (bukan lot), tertulis di OpenAPI. |
| ORD-04 | Selesai | Setiap fill punya `value`, `fees` dan `charges` (BROKER, EXCHANGE, TAX); order punya `fillSummary` dan hold awal (`initialReservedCash`, `initialReservedQuantity`). |
| ORD-09 | Selesai | `GET /orders?group=OPEN\|FINISHED` atau `status=A,B`; jawaban berisi `counts` (`all`, `open`, `finished`). Tab "Terbuka" ikut memuat `UNKNOWN`, sama dengan frontend. |
| PRT-06 | Selesai | `GET /accounts/{id}/cash/activity`: semua mutasi kas settled dengan saldo setelahnya. |
| PRT-08 | Selesai | `returnPercent` = laba/rugi bersih ÷ dana bersih yang disetor × 100 (`returnMethod: RET-SIMPLE-1`); `null` bila valuasi belum lengkap. |
| A36 | Selesai | `coverCode` di profil (`portofolio`, `beranda`, `pasar`, `order`, atau `null` = frontend memilih dari handle). Avatar tetap inisial. |
| Riset sering dirujuk | Selesai | `GET /research/most-cited?days=30&limit=5`. |
| Hapus postingan | Selesai | `DELETE /posts/{postId}` (penulis saja, 204). Postingan hilang untuk semua orang; riwayatnya tetap disimpan. |
| Log audit, Peran & akses | Selesai | `GET /staff/audit-events` (COMPLIANCE, SECURITY_OPS, ADMIN) dan `GET /staff/role-grants`; mencabut peran lewat `POST /staff/users/{id}/roles/{userRoleId}/revoke`. Memberi peran tetap lewat perintah `npm run staff:create`. |
| Asisten AI | Sebagian (26 Desember 2026) | Asisten belajar dibangun: lihat DASH-11. |
| Akun asli | Tetap "segera hadir" | Sesuai keputusan, tidak ada backend. |

### 9.6 Audit sisi pelanggan (22 Desember 2026, `main` di `63ec06d`)

Yang diperiksa: rute (`src/app/routes.jsx`), semua layanan (`src/services`), catatan di komponen, dan layar pelanggan di desain FigCraft (`A · 10 Prototipe Desktop – Visual Enhancement`, `A · 11 Fitur tambahan`). Konsol staf tidak termasuk. Uji otomatis tidak dijalankan untuk audit ini.

Ringkasnya (27 Desember 2026): setiap layar pelanggan di desain sudah punya halaman, dan data yang dikirim backend sejak 21 Desember (9.5) sudah tampil. Bagian 9.2 di atas mencatat keadaan sebelum PR #28 dan tidak berlaku lagi.

#### a. Layar yang belum dibangun pada 22 Desember

| ID | Layar | Keadaan frontend | Backend |
|---|---|---|---|
| CUS-01 | Dana virtual (`/app/funding`) | Sudah dibangun | `GET/POST /accounts/{id}/transfers` |
| CUS-02 | Halaman depan publik (`/`) | Sudah dibangun | Tidak perlu |
| CUS-03 | Lupa sandi (`/forgot-password`) | Sudah dibangun (28 Desember). Staf: halaman penjelasan | `POST /auth/password/forgot` dan `/auth/password/reset` |
| CUS-04 | Masuk lewat BIONS dan pindah mode (`A · 12`). Asisten belajar AI sudah dibangun: lihat DASH-11. | "Segera hadir", sesuai keputusan | Tidak ada |

#### b. Disambungkan ke layar (27 Desember 2026)

Semua baris di bawah ini sebelumnya "Belum tersedia" atau hanya baca. Mock (MSW) punya endpoint yang sama. Yang sudah dicoba ke backend nyata ada di 9.7.

| ID | Layar sekarang | Endpoint |
|---|---|---|
| DASH-06, DASH-07 | Beranda: grafik indeks dengan pilihan rentang, dan ringkasan pasar | `GET /market/indices/{indexId}/bars`, `GET /market/summary` |
| MKT-06, MKT-08 | Pasar: kotak cari, dan angka harian tiap baris | `GET /instruments?q=` dengan `latestDay` |
| ORD-04, ORD-09 | Order: tab "Terbuka" dan "Selesai" dengan angkanya; detail order dengan nilai, biaya dan pungutan tiap fill | `GET /orders?group=`, `GET /orders/{id}` |
| PRT-06, PRT-08 | Portofolio: mutasi kas dan imbal hasil (%) | `GET /accounts/{id}/cash/activity`, `GET /accounts/{id}/performance` |
| CUS-11, CUS-12, CUS-10 | Komunitas: riset yang sering dirujuk, menghapus tulisan sendiri, lampiran PDF dan tautan riset | `GET /research/most-cited`, `DELETE /posts/{postId}`, `POST /uploads` |
| A36 | Profil: memilih gambar sampul | `coverCode` di `GET/PUT /me/profile` |
| CUS-05, CUS-06, CUS-07 | Pengaturan: saluran notifikasi, persetujuan kebijakan, nama perangkat | `PUT /me/notification-preferences`, `POST /me/consents`, `PATCH /me/devices/{deviceId}` |
| INTG-05 | Tema, bahasa, dan saldo tersembunyi ikut ke perangkat lain. `compactLayout` ikut disimpan tetapi belum dipakai layar web; `textScale` milik aplikasi mobile. | `GET/PUT /me/preferences` |
| CUS-08 | Pantauan: membuat daftar bernama dan menghapus daftar | `POST /watchlists`, `DELETE /watchlists/{watchlistId}` |
| CUS-09 | Dokumen: meminta laporan bulanan | `POST /accounts/{id}/statements` |
| TKT-16 | Tiket order: tombol + dan − untuk harga dan jumlah | Frontend saja |
| Staf | Log Audit, pemegang peran (dan mencabutnya), akun pengguna (menangguhkan, memulihkan, mengakhiri sesi), Insiden, dan asisten belajar di Kontrol Simulasi | `/staff/audit-events`, `/staff/role-grants`, `/staff/users*`, `/staff/ops/incidents*`, `/staff/ai/capabilities*` |

#### c. Masih belum ada di layar

| ID | Yang belum ada | Yang dibutuhkan |
|---|---|---|
| CUS-04 | Masuk lewat BIONS, akun asli dan pindah mode | Keputusan dan backend |
| Staf | Memberi peran dan membuat akun staf | Endpoint di backend. Sekarang lewat perintah `npm run staff:create`. |

#### d. Sudah dibangun, mati secara bawaan

- Mengirim order, membatalkan order, memulai run baru, dan transfer dana dimatikan kecuali `VITE_ENABLE_ORDER_SUBMISSION`, `VITE_ENABLE_ORDER_CANCEL`, `VITE_ENABLE_RUN_RESET` dan `VITE_ENABLE_TRANSFERS` bernilai `true`. Yang menyalakannya: `.env.demo` (demo), `.env.gateway`, dan `frontend-real` di `.claude/launch.json`.
- Keempatnya sudah dicoba ke backend nyata pada 27 Desember 2026 (9.7). `POST /uploads` dari layar web belum.

#### e. Penghalang memakai backend nyata

INTG-01 (belum ada backend yang di-hosting), INTG-02 (cookie refresh tidak terkirim ke API di domain lain) dan INTG-06 (kode saham demo `DEMO-A` ditolak backend) di 9.1 masih terbuka.

#### f. Belum dipakai, dan memang tidak dibutuhkan layar saat ini

`GET/PUT/DELETE /me/push-registration` (untuk aplikasi mobile), `POST /me/deep-links/check` (alasannya di `utils/deepLink.js`), `GET /applications/{applicationId}`, `GET /documents/{documentId}` dan `GET /uploads/{fileId}`.

### 9.7 Integrasi localhost (27 Desember 2026)

Web dijalankan di backend nyata di satu komputer: lewat proxy Vite, dan sebagai build jadi di belakang gateway HTTPS (`infra/`). Hasil lengkapnya ada di `docs/integration/` di akar repo (bahasa Inggris).

| Yang dicoba | Hasil |
|---|---|
| Daftar, kode email, masuk, muat ulang, dua tab, keluar, mengeluarkan perangkat | Berhasil |
| Kirim order, batal, run baru, isi dan tarik dana, termasuk saat balasannya hilang | Berhasil, tanpa duplikat |
| Dua belas halaman dengan aturan keamanan (CSP) seperti di server | Berhasil, tidak ada yang diblokir |
| API dimatikan saat halaman terbuka | Pesan jelas, tanpa data palsu |
| Persetujuan syarat pelanggan baru | Tertahan: belum ada teks yang disetujui |
| Order terisi pada jam bursa, unggah gambar dari layar, konsol staf | Belum dicoba |

Yang masih terbuka dari 9.1: INTG-01 (hosting). INTG-02 terjawab bila web dan API memakai satu alamat, seperti di gateway.
