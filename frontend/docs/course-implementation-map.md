# Peta Implementasi Materi Kelas Frontend (Sesi 1–11) ke Proyek BIONS

Sumber materi: `Catatan_Pembelajaran_Frontend_Sesi_1-11.docx`. Dibuat dengan membaca daftar bagian tiap sesi lalu memeriksa kode `src/` (pencarian file dan hitungan; angka = jumlah file non-tes yang memakai pola itu).

Status: **ADA** (dipakai nyata) · **SEBAGIAN** · **BERBEDA** (kebutuhan sama, cara lain, dengan alasan) · **TIDAK ADA** (belum / tidak dipakai).
Pengecekan ini berdasarkan kode, bukan penilaian mutu. Bukti terhadap backend nyata: tidak ada (semua mock).

## Sesi 1 — JavaScript ES6+

| Materi | Status | Di proyek |
|---|---|---|
| const/let, arrow function, template literal, destructuring, spread/rest, `?.` dan `??` | ADA | Dipakai di seluruh `src/` (JavaScript ES6+; ADR `docs/decisions/0003`) |
| `Intl.NumberFormat` untuk Rupiah | ADA | `features/dashboard/dashboardFormat.js`, `features/market/format.js`, `features/orders/orderFormat.js` (locale `id-ID`); `utils/money.js` (`formatIDR`) |
| Uang tanpa float | BERBEDA (lebih ketat) | `utils/money.js`: `moneyToMinor`, `minorToMoney`, `compareMoney` (teks desimal kanonik, bukan `Number`) |
| ES6 class | ADA (sedikit) | `services/appError.js` (`AppError`), `config.js` (`ConfigError`), `components/organisms/ErrorBoundary.jsx` |
| map, filter, find, some, every, `Object.entries` | ADA | Tersebar di model/hook |
| reduce | ADA | `features/market/chartModel.js`, `features/portfolio/AllocationDonut.jsx`, `features/portfolio/portfolioFormat.js` |
| Pipeline filter → map → reduce, immutability | ADA | Model murni per fitur (`*Model.js`, `*Contract.js`), objek dibekukan (`Object.freeze`) |

## Sesi 2 — ES Modules, async, Fetch

| Materi | Status | Di proyek |
|---|---|---|
| Pemisahan `utils` / `models` / `services` | ADA | `src/utils`, `src/services`, `src/features/*/…Model.js` |
| Named/default export, barrel file | ADA | `components/index.js`, `atoms/index.js`, `molecules/index.js`, `organisms/index.js` |
| Promise, async/await, Fetch, `response.ok` | ADA | `services/httpClient.js` (fetch tunggal), `services/readTransport.js` |
| try/catch/finally + normalisasi error | ADA | `services/errorNormalizer.js`, `appError.js` (error terstruktur, tanpa pesan server mentah) |
| `Promise.all` | ADA | `features/market/useMarketPage.js`, `features/portfolio/usePortfolio.js` |
| `Promise.allSettled` | TIDAK ADA | Kegagalan sebagian ditangani per kartu/hook terpisah |
| API service layer | ADA | `marketApi`, `orderApi`, `portfolioApi`, `dashboardApi`, `authApi` di `src/services` |

## Sesi 3 — React 19, Vite 8, JSX

| Materi | Status | Di proyek |
|---|---|---|
| React 19 + Vite 8 | ADA | `react 19.3.1`, `vite 8.4.2` (`package.json`) |
| JSX, ekspresi, conditional rendering | ADA | Semua komponen `.jsx` |
| List rendering dengan `.map()` dan `key` | ADA | `key={…}` di 31 file |
| Thinking in React (komposisi) | ADA | `app/App.jsx` → providers → `routes.jsx` → layouts → halaman |
| Lazy loading | SEBAGIAN | `React.lazy` hanya di `app/pages/StockDetailRoute.jsx` |

## Sesi 4 — Props, data flow, Atomic Design

| Materi | Status | Di proyek |
|---|---|---|
| Props, `children`, callback props | ADA | `children` di 34 file; callback (`onSubmit`, `onRetry`, dll.) di komponen form/dialog |
| Kontrak props (PropTypes → JSDoc) | BERBEDA | JSDoc `@param`/`@typedef` di 160 file; tanpa PropTypes dan tanpa TypeScript (ADR 0003) |
| Atomic Design | ADA | **Atoms (8):** Button, Icon, MockDataBadge, MoneyText, Spinner, StatusBadge, TextInput, Timestamp. **Molecules (5):** DetailRow, FormField, ModeSwitch, QuoteSummary, SearchBar. **Organisms (4):** ComingSoon, ErrorBoundary, SimulationBanner, StateViews. Template/halaman: `app/layouts`, `app/pages`, `features/*` |
| UI kit reusable | ADA | Aturan arsitektur dijaga tes (`components/index.test.js`, `*.architecture.test.js`) |

## Sesi 5 — State dan Hooks

| Materi | Status | Di proyek |
|---|---|---|
| `useState` (stateful vs stateless) | ADA | 18 file |
| `useEffect` + cleanup | ADA | 12 file; cleanup lewat `AbortController` (7 file) |
| Lifting state up, derived state | ADA | mis. filter order/halaman diangkat ke URL; form tiket order |
| Controlled input + validasi | ADA | `features/auth/LoginPage.jsx`, `atoms/TextInput.jsx`, `molecules/FormField.jsx`, `features/ticket/*` |
| `useReducer` | TIDAK ADA | Tidak dibutuhkan; mesin status ditulis sebagai fungsi murni (`*Model.js`) |
| Toast + timer cleanup | TIDAK ADA | Tidak ada toast; umpan balik lewat `role="alert"`, panel hasil. Timer dibatasi arsitektur (hanya poller dan HTTP client) |
| Form transfer/QRIS studi kasus | BERBEDA | Padanannya Order Ticket (beli/jual): isi, validasi, review. **Kirim order dinonaktifkan** (terkunci sampai kontrak backend) |

## Sesi 6 — Fetch di React, empat state async, Tailwind

| Materi | Status | Di proyek |
|---|---|---|
| Empat UI state async | ADA | `components/organisms/StateViews.jsx`: `LoadingState`, `ErrorState`, `EmptyState`, `StaleNotice`, `UnavailableState` |
| Fetch di `useEffect`, service terpisah dari komponen | ADA | `hooks/useReadResource.js` + `services/*Api.js` |
| Race condition + `AbortController` | ADA | `hooks/requestContext.js`; tes jawaban lambat akun A tak muncul di B |
| Retry | ADA | Tombol "Coba lagi" (mis. Daftar Order) |
| Search/filter | ADA | Filter status order via URL. `molecules/SearchBar.jsx` belum dipakai layar mana pun sampai pencarian saham disambungkan (MKT-08) |
| TanStack Query | TIDAK ADA | Diganti hook sendiri (`useReadResource`, `usePolling`); tanpa dependensi baru |
| Tailwind v4 + Vite plugin | ADA | `tailwindcss 4.3.5`, `@tailwindcss/vite`, token di `src/styles` |
| Responsive mobile-first | ADA | Diperiksa manual 1440/1280/768/390/320; **375 px dan teks 150% belum diuji** (QA 16b ditunda) |
| Skeleton | TIDAK ADA | Loading memakai `LoadingState`/`Spinner` |

## Sesi 7 — React Router v7

| Materi | Status | Di proyek |
|---|---|---|
| `BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink` | ADA | `app/App.jsx`, `app/routes.jsx`, navigasi di layout |
| Nested route, `Outlet`, index route, layout shell | ADA | `app/layouts` (publik, pelanggan, staf) |
| `useParams` | ADA | Detail saham, detail order (4 file) |
| `useSearchParams` / URL state | ADA | `MarketRoute`, `OrdersRoute`, `StockDetailRoute` |
| `useNavigate` | ADA | 3 file |
| Fallback 404 | ADA | `path="*"` → `NotFoundPage` (2 tempat) |
| Routing aman (beyond kelas) | ADA | Hanya `src/app` yang mengimpor router; halaman tujuan ada di navigation state, bukan di alamat, dan hanya allowlist (`routePolicy.js`) |
| Rute yang masih placeholder | SEBAGIAN | register, onboarding, watchlists, funding, documents, research, notifications, support, settings, dan rute staf selain layout |

## Sesi 8 — State global (Zustand + Immer) dan SSR

| Materi | Status | Di proyek |
|---|---|---|
| Zustand v5 (store, actions, atomic selector) | ADA | `stores/useAuthStore.js` (23 file pemakai), `useWorkspaceStore.js` (5 file pemakai), `usePreferencesStore.js` (0 pemakai). Selector atomik: `useAuthStore((state) => state.status)` di `app/guards.jsx`, `AccountMenu.jsx`. `zustand 5.1.0` |
| Middleware `persist` | SEBAGIAN | `stores/usePreferencesStore.js` memakai `persist` dengan allowlist (tema, layout ringkas, sembunyikan saldo) dan dites, tetapi **belum dipakai komponen atau fitur mana pun** (0 file pemakai). Store auth tidak disimpan di browser |
| Immer | TIDAK ADA | Tidak ada dependensi Immer; update state dilakukan immutable manual |
| Context | ADA | 5 file memakai `createContext` (mis. Pantauan, workspace, ticket) |
| SSR/hydration/RSC | TIDAK ADA (konsep saja) | Proyek CSR (SPA). Tidak ada SSR |
| Akun aktif / multi-currency (studi kasus) | BERBEDA | Padanannya pemilih akun dan run aktif di workspace store |

## Sesi 9 — Autentikasi, keamanan, dashboard

| Materi | Status | Di proyek |
|---|---|---|
| Auth store + siklus login | ADA | `useAuthStore`, `services/authApi.js`, `signInFlow.js`, verifikasi perangkat baru, `/me` |
| ProtectedRoute + redirect kembali | ADA | `app/guards.jsx`, `routePolicy.js` (navigation state, allowlist); tes `guards`/`guardMatrix`/`authFlow` |
| `authFetch` Bearer + 401 | ADA (lebih lengkap) | `authTransport.js`, `refreshCoordinator.js`: refresh tunggal, replay GET sekali, lock lintas tab, marker sign-out |
| Penyimpanan token | ADA (versi produksi) | Token hanya di memori; refresh lewat cookie HttpOnly (tanpa `localStorage`; ada tes) |
| Role-aware UI | ADA | Guard pelanggan vs staf (`staffRoles`); pembeda Maker/Approver tidak relevan |
| Masking nomor rekening | SEBAGIAN | Hanya preferensi `maskBalances` di `usePreferencesStore`; masking nomor rekening tidak ditemukan |
| Dashboard 4 KPI | BERBEDA | Beranda pelanggan (ekuitas, komposisi, indeks, posisi, order terbaru) — `features/dashboard` |
| Grafik (Recharts) | BERBEDA | Tanpa Recharts; grafik SVG buatan sendiri + tabel alternatif (`features/market/StockChartPanel.jsx`, `chartModel.js`) |
| Ekspor CSV | SEBAGIAN | `utils/csv.js` (escape, defuse formula, uang) ada dan dites, **belum dipakai fitur mana pun** |
| Audit keamanan | ADA | `*.architecture.test.js`, `productionIsolation.test.js` |

## Sesi 10 — Testing dan deployment

| Materi | Status | Di proyek |
|---|---|---|
| Vitest + jsdom + React Testing Library | ADA | `vitest 5.1.2`, `jsdom`, `@testing-library/react`, `user-event`; 194 file / 5.640 tes lulus (stabil saat mesin tenang; flaky di bawah beban, F-26 OPEN) |
| AAA, prioritas query (`getByRole`) | ADA | Dipakai luas di tes komponen/integrasi |
| Mock fetch / API | ADA | MSW 3 (`src/mocks`) |
| Tes validasi (mis. melebihi saldo) | ADA | `features/ticket/*` (validasi, kelayakan review) |
| Empat tes minimal kursus | ADA | Dipetakan di `docs/acceptance.md` §4 |
| Environment variables Vite | ADA | `src/config.js` (`parseConfig`), `.env.example` bebas secret |
| Build | ADA | `vite build` sukses (`npm run build`) |
| Preview | SEBAGIAN | `npm run preview` ada, belum diuji sistematis |
| 404 saat refresh SPA | TIDAK ADA | Belum ada `vercel.json`/fallback; uji refresh rute bersarang belum dilakukan (16b ditunda) |
| Deploy | TIDAK ADA | Belum ada |

## Sesi 11 — React Native

| Materi | Status | Di proyek |
|---|---|---|
| React Native / Expo | TIDAK ADA | Proyek ini web (React). Mobile native dicatat sebagai keputusan terbuka (FE-D15 di Developer Guide), di luar 22 batch |
| Prinsip ergonomi mobile | SEBAGIAN | Web responsif, target sentuh min. 44 px (`min-h-11`), diperiksa sampai 320 px; bukan native |
| Peta HTML → komponen native | TIDAK ADA | — |

## Ringkasan

- **Sesi 1–7**: hampir seluruhnya ada; perbedaan sadar: tanpa TypeScript/PropTypes (JSDoc), tanpa TanStack Query (hook sendiri), uang tanpa float.
- **Sesi 8**: Zustand ada (auth dan workspace aktif dipakai; preferences belum dipakai UI); Immer dan SSR tidak dipakai (alasan: tidak dibutuhkan / SPA).
- **Sesi 9**: autentikasi dan keamanan melampaui materi; masking nomor rekening, Recharts, dan penggunaan CSV tidak ada di aplikasi.
- **Sesi 10**: pengujian kuat; **deploy dan fallback SPA belum ada** (cocok dengan hasil `mvp-audit.mjs`, Dimensi 1 dan 4).
- **Sesi 11**: tidak diimplementasikan (proyek web).

Batas klaim: tabel ini menunjukkan keberadaan fitur di kode dan tes, bukan kebenaran terhadap backend nyata atau kepatuhan a11y/WCAG.
