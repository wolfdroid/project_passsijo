# BIONS Frontend

Web frontend untuk **BIONS**, aplikasi latihan investasi (paper trading) dengan uang virtual. Semua saldo, harga, dan order bersifat simulasi.

> Status (2026-12-17): masuk dengan kode email, Beranda, Pasar, Detail saham, order beli/jual, daftar dan detail order, Portofolio, Profil, dan Komunitas sudah berfungsi, dengan data mock maupun backend nyata. Pembatalan order dan run baru sudah dibuat tetapi belum diaktifkan. Pendaftaran, penyiapan akun, pantauan, dana virtual, riset, dokumen, notifikasi, bantuan, pengaturan, dan area staf masih halaman sementara. Pengerjaan dilakukan per batch: lihat [indeks batch](docs/batches/README.md).

## Pendekatan pengembangan

Frontend dibangun **mock-first**: UI dikerjakan lebih dulu dengan data dummy, integrasi backend menyusul. Variabel `VITE_API_MODE` (`mock` atau `real`) disiapkan untuk itu. Lapisan mock (MSW) dibuat di Batch 5 dan hanya berjalan di development dan test. Lihat `docs/decisions/`.

## Technology stack

| Area | Teknologi | Versi (terkunci di `package-lock.json`) |
|---|---|---|
| UI | React | 19.3.1 |
| Bahasa | JavaScript (ES6+) + JSX, tanpa TypeScript ([ADR 0003](docs/decisions/0003-javascript-instead-of-typescript.md)) | — |
| Build/dev server | Vite | 8.4.2 |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) | 4.3.5 |
| Routing | react-router (satu `BrowserRouter`) | 7.18.7 |
| State | Zustand | 5.1.0 |
| Lint | ESLint + react-hooks + react-refresh | 10.17.0 |
| Test | Vitest + React Testing Library + user-event + jest-dom + jsdom | 5.1.2 |

## Prasyarat

- Node.js 24 atau lebih baru (dikembangkan dengan v26.13.1; backend meminta `>=24`).
- npm 11 (dikembangkan dengan 11.20.0).

## Instalasi

```bash
npm ci
```

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Dev server di http://localhost:5173 |
| `npm run lint` | ESLint |
| `npm test` | Vitest (watch) |
| `npm run test:run` | Vitest sekali jalan |
| `npm run build` | Build produksi ke `dist/` |
| `npm run build:demo` | Build mockup publik dengan data fiktif (tanpa backend), untuk Netlify; lihat ADR 0002 |
| `npm run preview` | Menjalankan hasil build secara lokal |

## Konfigurasi environment

Salin `.env.example` ke `.env.local` bila perlu mengubah nilai. Nilai `VITE_*` masuk ke bundle browser, jadi **jangan** menaruh secret, password, atau token di dalamnya.

| Variabel | Arti | Default |
|---|---|---|
| `VITE_API_BASE_URL` | Base path API, dibaca `src/config.js` dan dipakai HTTP client. Wajib bila mode `real`; di mode `mock` yang kosong memakai `/api/v1` | `/api/v1` |
| `VITE_API_MODE` | `mock` (data dummy) atau `real`. Wajib di build produksi | `mock` (dev) |
| `VITE_APP_ENV` | `development`, `test`, `staging`, `production` (alias `dev`, `prod`). Wajib di build produksi | `development` (dev) |
| `VITE_ENABLE_AI` | Menampilkan asisten belajar AI (tombol bulat di sudut halaman pelanggan; di layar kecil lewat Menu). Nilai: `true`, `false`, `1`, `0` | `false` |
| `VITE_ENABLE_PUSH` | Feature flag push. Nilai: `true`, `false`, `1`, `0` | `false` |
| `VITE_ENABLE_ORDER_SUBMISSION` | Saklar pengiriman order pelanggan (Review, Kirim, dan layanan `POST /orders`; Batch 17b-PM). **Mati bila kosong, di semua mode.** Nyalakan hanya di mock development atau setelah kontrak order terverifikasi di backend nyata. Nilai: `true`, `false`, `1`, `0` | `false` |
| `VITE_DEV_PROXY_TARGET` | Target proxy `/api` saat dev (opsional) | `http://localhost:3000` |

### Proxy development

`vite.config.js` meneruskan `/api` ke `http://localhost:3000`, yaitu port backend pada `.env.example` repo backend. Ini hanya untuk development dan bukan konfigurasi produksi. Backend belum dipakai pada tahap mock-first.

## Mode mock (Batch 5)

Mock API memakai MSW 3 (devDependency) dan melayani `/api/v1` dengan data dummy fiktif. **MSW tidak boleh dipakai di production.**

| Lingkungan | `VITE_API_MODE` | Perilaku |
|---|---|---|
| Development (`npm run dev`) | `mock` | MSW aktif |
| Development | tidak ditentukan | MSW aktif (default mock-first) |
| Development | `real` | MSW tidak aktif; `/api` diteruskan ke proxy dev |
| Test (`npm run test:run`) | (tidak relevan) | Vitest memakai `setupServer` lewat `setupMockServer()` |
| Build produksi (`npm run build`) | `real` | Build berhasil, tanpa kode MSW, dataset, atau file worker |
| Build produksi | `mock` | **Build ditolak** dengan error: `VITE_API_MODE=mock is not allowed in a build` |

Sebagai pengaman kedua, `src/main.jsx` melempar error bila bundle production dengan mode `mock` tetap dijalankan.

### Menjalankan

Variabel diatur lewat `.env.local` (salin dari `.env.example`) atau variabel environment shell.

| Tujuan | Cara |
|---|---|
| Dev server dengan mock API | `npm run dev` dengan `VITE_API_MODE=mock` atau tanpa nilai |
| Dev server dengan API asli | `VITE_API_MODE=real` dan `VITE_API_BASE_URL=/api/v1` di `.env.local`, lalu `npm run dev` (proxy `/api` ke `VITE_DEV_PROXY_TARGET`) |
| Test | `npm run test:run` (sekali jalan) atau `npm test` (watch) |
| Build produksi | `VITE_API_MODE=real`, `VITE_API_BASE_URL`, dan `VITE_APP_ENV` diisi, lalu `npm run build` |

Contoh build produksi mode real (PowerShell): `$env:VITE_API_MODE='real'; $env:VITE_API_BASE_URL='/api/v1'; $env:VITE_APP_ENV='production'; npm run build`.

### File service worker

Tidak ada file worker statis di `public/`. Plugin Vite `tools/mswWorkerPlugin.js` menyajikan `/mockServiceWorker.js` hanya di dev server, langsung dari `node_modules/msw` tanpa mengubah isinya. Karena tidak ada di `public/`, file itu tidak ikut tersalin ke `dist/`. Plugin yang sama menggagalkan `vite build` bila `VITE_API_MODE=mock`. Saat MSW diganti versi, tidak ada file yang perlu disalin ulang.

### Kontrol di konsol browser (dev, mode mock)

```js
bionsMock.setScenario('slow')                                        // success | slow | error | empty
bionsMock.setScenario({ name: 'error', status: 503, domains: ['orders'] })
bionsMock.resetScenario()
bionsMock.resetOrderSimulation()
bionsMock.resetOrderPlacement()                                      // lupakan order yang dikirim di mode mock
bionsMock.resetCommunity()                                           // kembalikan profil, ikuti, blokir, dan reaksi ke data awal
bionsMock.resetCommunity({ ownProfile: false })                      // pengguna yang belum punya profil (alur 'Buat profil')
```

Atau lewat alamat: `?mockScenario=slow`. Asumsi mock ada di [docs/mock-assumptions.md](docs/mock-assumptions.md). Di test, panggil `setupMockServer()` dari `src/test/mockServer.js`.

## Struktur project

```text
src/
  app/          # App, routes, providers, guards, routePolicy, layouts/, pages/ (Batch 7; BrowserRouter, react-router 7.18.7)
  components/   # atoms/ molecules/ organisms/ (Batch 3; organisms juga state views, ComingSoon, ErrorBoundary di Batch 7); layout di app/layouts, halaman fitur di features/
  features/     # modul per fitur
  config.js     # konfigurasi environment tervalidasi (Batch 4)
  services/     # httpClient, appError, errorNormalizer, retryAfter, download (Batch 4); service fitur menyusul
  stores/       # useAuthStore, useWorkspaceStore, usePreferencesStore (Batch 6)
  hooks/        # useReadResource, usePolling, requestContext (Batch 6)
  utils/        # fungsi murni (Batch 2)
  styles/       # index.css (Tailwind), motion.css (semua animasi; kelas mo-*)
  mocks/        # MSW, dataset dummy, skenario, simulasi order (Batch 5; hanya dimuat di dev mode mock)
  tools/        # plugin Vite untuk worker MSW (dev) dan penolakan build mode mock
  test/         # setup.js, setupMockServer, dan tes tooling
docs/
  decisions/    # Architecture Decision Records (ADR)
```

Folder yang masih kosong hanya berisi `.gitkeep` dan diisi di batch yang relevan.

## Dokumen panduan

`docs/BIONS-Frontend-Developer-Guide.md` adalah salinan FE guide v1.2 yang disesuaikan ke JavaScript (v1.3-JS). Dokumen asli v1.2 (TypeScript) tidak diubah dan tetap menjadi referensi aturan perilaku, keuangan, dan keamanan.

## Dokumentasi per batch

Setiap batch yang selesai punya dokumen sendiri di `docs/batches/` (indeks: `docs/batches/README.md`). Dokumen baru dibuat dari `docs/batches/_template.md`.
