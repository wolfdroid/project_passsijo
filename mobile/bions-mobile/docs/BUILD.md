# Membuat APK BIONS Mobile

Guide v1.3 §15.4. Selama pengembangan app tetap dijalankan lewat Expo Go; APK hanya untuk uji akhir dan demo.

## 1. Identitas app (`app.json`)

| Hal | Nilai | Catatan |
| --- | --- | --- |
| Nama di HP | BIONS Simulasi | Dibedakan dari app BIONS yang asli. App uji punya nama dan package sendiri, lihat §2. |
| Package Android | `com.passsijo.bions` | Dipilih pemilik 23 Des 2026. Tidak memakai pola guide `id.co.bni.odp.<squad>`, karena nama BNI butuh persetujuan. Tidak bisa diganti setelah unggahan pertama ke Play. |
| Versi | `1.0.0`, `versionCode` 1 | `versionCode` di sini hanya nilai awal; setelah build pertama, EAS yang mencatat dan menaikkannya (`appVersionSource: remote`). |
| Ikon dan gambar pembuka | `assets/icon.png`, `android-icon-*.png`, `splash-icon*.png` | Gambar pembuka punya versi terang dan gelap. Expo Go tidak menampilkannya. |

Izin Android: internet, getar, notifikasi (ditanyakan saat pengguna menyalakan "Notifikasi order di HP"), dan jalan setelah HP dinyalakan ulang (supaya jadwal notifikasi tidak hilang). `expo-screen-capture` menambah izin mengetahui adanya tangkapan layar; di Android 14 ke atas HP bisa menampilkan pesan bahwa app mengetahuinya. App tidak memakainya. Izin penyimpanan, foto, dan tampil di atas app lain dimatikan di `app.json`; tidak ada lokasi, kontak, atau SMS.

## 2. Profil build (`eas.json`)

| Profil | Hasil | Nama dan akhiran package | Untuk |
| --- | --- | --- | --- |
| `development` | APK dengan alat pengembang | BIONS Dev, `.dev` | Bila perlu modul yang tidak ada di Expo Go. Pasang `expo-dev-client` dulu; sengaja belum dipasang karena `npx expo start` lalu tidak lagi membuka Expo Go secara bawaan. |
| `preview` | APK | BIONS Test, `.test` | Uji di HP dan demo. Selalu memakai backend BIONS. |
| `preview-firebase` | APK | BIONS Firebase, `.firebase` | App untuk tugas kelas. Datanya tidak pernah muncul di web. |
| `production` | AAB | Seperti §1 | Play. Selalu memakai backend BIONS dan `versionCode` naik sendiri. |

Karena package-nya berbeda, app-app itu bisa terpasang bersama. Yang mengaturnya `APP_VARIANT` di `eas.json`, dibaca `app.config.js`.

## 3. Variabel untuk EAS

Yang dikirim ke EAS hanya folder app ini, tanpa file `.env`. Yang mengaturnya `.easignore` di akar repo; **jangan dihapus**: tanpa file itu EAS mengemas seluruh folder repo, termasuk `LOCAL-CONTAINERS.md` dan semua `.env` di komputer Anda (diperiksa 28 Des 2026 dengan eas-cli 28.5.0).

Isi variabelnya di expo.dev → proyek → Environment variables, untuk lingkungan `preview` atau `production`:

| Profil | Variabel |
| --- | --- |
| `preview`, `production` | `EXPO_PUBLIC_API_BASE_URL`: alamat `https://` yang bisa dibuka dari HP, tanpa `/api/v1` |
| `preview-firebase` | `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID` |

`EXPO_PUBLIC_BACKEND` tidak perlu diisi di sana: `eas.json` menetapkannya, dan nilai itu yang menang.

Build rilis **berhenti dengan pesan "Build dihentikan"** bila alamatnya kosong, bukan `https://`, atau berisi path, dan bila nama backend salah ketik. Yang memeriksa `app.config.js`, jadi berlaku juga untuk `npx expo export`, `npx expo start --no-dev`, dan `gradlew assembleRelease`.

`FIREBASE_SEED_PASSWORD` jangan dimasukkan ke EAS.

## 4. Urutan

```
npm test
npm run test:jest
npx expo install --check
npx expo-doctor
npx eas-cli@28.5.0 login
npx eas-cli@28.5.0 env:list preview
npx eas-cli@28.5.0 build --platform android --profile preview
```

- Versi EAS ditetapkan di `eas.json` (`cli.version`); versi lain ditolak. Ganti di kedua tempat sekaligus.
- Proyeknya sudah dibuat di akun Expo pemilik (28 Des 2026); ID dan pemiliknya ada di `app.json`. Akun lain memakai `npx eas-cli@28.5.0 init` untuk membuat proyeknya sendiri.
- Kunci tanda tangan Android disimpan di akun Expo itu. Pembaruan app harus memakai kunci yang sama, jadi jangan dihapus.
- Perintah terakhir berjalan di server Expo dan memakai kuota build akun itu. Build pertama selesai dalam 20 menit; tautan unduhnya berlaku 14 hari.

### Di komputer sendiri (Gradle)

`eas.json` tidak dibaca di sini, dan `.env` berisi alamat untuk emulator. Isi ketiganya di jendela PowerShell yang sama, sebelum `npx expo prebuild` dan `gradlew assembleRelease`:

```powershell
$env:APP_VARIANT = 'test'
$env:EXPO_PUBLIC_BACKEND = 'api'
$env:EXPO_PUBLIC_API_BASE_URL = 'https://localhost:8443'
```

Nama dan package dipasang saat `prebuild`; mengubah `APP_VARIANT` sesudahnya tidak berpengaruh. Kerjakan di salinan folder ini, supaya folder `android` tidak muncul di repo.

## 5. Setelah APK terpasang

- [ ] Ikon dan nama benar; gambar pembuka benar di mode terang dan gelap.
- [ ] Metro dimatikan, app ditutup, lalu dibuka lagi: bisa masuk dan memuat data.
- [ ] Alur utama di `docs/UJI-ALUR.md` §2.
- [ ] Catat commit, profil, ID build, dan hasilnya.

Bila antrean EAS terlalu lama: `npx expo export --platform android` (dengan variabel dari §4) dan demo lewat Expo Go, seizin mentor. Catat bahwa itu bukan APK.

## 6. Yang perlu diketahui

- `npx expo prebuild` tidak diperlukan untuk EAS. Di Windows perintah itu berhenti lama di "Running prebuild", karena langkah ganti nama package ikut mencari ke seluruh `node_modules`. Build EAS berjalan di Linux.
- App untuk backend BIONS tidak memuat tiruan Firebase: `metro.config.js` menggantinya dengan file kosong. Diperiksa 28 Des 2026 dengan `npx expo export`: tidak ada alamat Firestore di bundelnya.
- iOS belum disiapkan: belum ada bundle ID dan akun Apple.
