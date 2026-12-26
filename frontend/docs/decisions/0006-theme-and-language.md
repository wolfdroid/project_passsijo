# ADR 0006 — Tema terang/gelap dan bahasa Indonesia/Inggris (fondasi)

- **Status:** PROPOSED. Fondasinya sudah ada di kode, menunggu review pemilik desain dan FE guide.
- **Tanggal:** 2026-12-18
- **Mengganti:** Batch 07 "Bahasa: Indonesia saja" dan aturan arsitektur "is Indonesian only". Catatan tema di Batch 06 ("Dark mode belum diimplementasikan") tidak berlaku lagi.
- **Terkait:** FE guide §7.1 (preferensi tema), design-system.md §12 butir 8 (tampilan bahasa Inggris belum didesain), backend `/me/preferences` (`languageCode`, `theme`)

## Konteks
Aplikasi perlu tema gelap dengan aksen BIONS yang sama, dan pilihan ID | EN. Tidak semua halaman sudah dibuat, jadi halaman baru harus otomatis ikut.

## Keputusan
1. **Tema lewat token, tanpa library.**
   - Semua warna sudah berupa token di `src/styles/index.css`. Tema gelap memberi token yang sama nilai lain di `:root[data-theme="dark"]`.
   - Ada tiga token tetap: `on-bright`, `on-deep` dan `scrim`.
   - Mint, lime, teal dan oranye BIONS tidak berubah.
   - Pilihannya `light | dark | system` di preference store, dan `src/app/usePreferenceEffects.js` memasangnya di `<html>`.
2. **Bahasa lewat helper sendiri, tanpa library i18n.**
   - `src/i18n/index.js` berisi `defineMessages`, `useT`, `useLocale` dan `translate`.
   - Teks tiap folder ada di `messages.js` dalam dua bahasa.
   - Bentuk `t(key, values)` sama dengan react-i18next, jadi bisa diganti nanti tanpa mengubah halaman.
   - Alasan: dependensi tetap empat, dan bahasa Indonesia tidak punya bentuk jamak.
3. **Aturan untuk halaman baru ditegakkan tes.**
   - `src/i18n/rawText.test.js`: file `.jsx` tidak menulis kata sendiri.
   - `src/i18n/messages.test.js`: kunci dan `{gap}` sama di kedua bahasa.
   - `src/styles/tokens.test.js`: kontras di kedua tema.
4. **Bahasa bawaan Indonesia, tema bawaan terang.** Tes yang ada tetap berbahasa Indonesia.

## Konsekuensi
- Semua halaman pelanggan sudah dipindahkan (2026-12-18), dan konsol staf menyusul (2026-12-26). Daftar pengecualian `legacyText.js` sudah dihapus: tidak ada halaman yang boleh menulis kata sendiri.
- Angka di layar perdagangan (harga, nilai, volume, lot, indeks) tetap bergaya Indonesia (`5.500,50`) dalam kedua bahasa, karena tiket order hanya membaca gaya itu. Hitungan di komunitas dan profil mengikuti bahasa.
- Di halaman masuk ada tombol ID | EN, jadi bahasa bisa dipilih sebelum masuk.
- Pilihan bahasa belum dikirim ke `languageCode` backend. Bawaan tema backend `SYSTEM` berbeda dengan bawaan frontend `light`. Keduanya perlu disamakan.
- Nilai warna gelap belum didesain di FigCraft. Tampilan bahasa Inggris juga belum.
