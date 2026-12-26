import { formatInstant } from '../../utils/dates.js';
import { ATTENTION_WORDS } from '../../utils/staffContract.js';
import { STAFF_PAGES } from '../../utils/staffPermissions.js';

/**
 * What a staff workspace card says (Batch 21b, refined after Batch 21g): the title, what the page is for, what a person can really do there (every line is something the built page does; no figure, count or status is drawn, because no staff
 * endpoint gives a summary), the words of the link that opens it and, where the app has a real route for them, a few more links. The sidebar keeps the short names of the pages (app/navigation.js).
 */
export const STAFF_CARDS = Object.freeze({
  support: {
    title: 'Dukungan Nasabah',
    about: 'Kelola antrean bantuan, tangani kasus nasabah, dan tindak lanjuti permintaan dukungan.',
    does: ['Lihat antrean kasus baru dan kasus yang ditugaskan kepada Anda', 'Ambil kasus, balas nasabah, atau simpan catatan internal', 'Selesaikan kasus dengan catatan yang dapat dibaca nasabah'],
    cta: 'Buka Dukungan',
  },
  moderation: {
    title: 'Moderasi Komunitas',
    about: 'Tinjau tulisan yang dilaporkan atau ditahan, putuskan tindakannya, dan kelola pembatasan pengguna.',
    does: ['Tinjau revisi tulisan lengkap dengan laporan dan tanda otomatis', 'Pertahankan, sembunyikan, hapus, beri peringatan, atau batasi penulis', 'Buat dan cabut pembatasan pengguna berdasarkan ID'],
    cta: 'Buka Moderasi',
  },
  research: {
    title: 'Penerbitan Riset',
    about: 'Kelola dokumen riset, tinjau versinya, dan jalankan alur persetujuan sampai terbit.',
    does: ['Buat dokumen dan unggah PDF untuk setiap versi', 'Ajukan versi, setujui versi publisher lain, dan terbitkan', 'Kelola penulis dan izin baca untuk dokumen yang diatur "Hanya yang diberi izin baca"'],
    cta: 'Buka Penerbitan Riset',
    links: [{ label: 'Buat dokumen baru', to: '/staff/riset/baru' }, { label: 'Kelola penulis', to: '/staff/riset/penulis' }],
  },
  serviceStatus: {
    title: 'Status Layanan',
    about: 'Pantau keadaan operasional yang tersedia: antrean, penyelesaian, dan koneksi database.',
    does: ['Lihat status antrean dan layanan pendukung', 'Periksa peristiwa yang gagal permanen, dan kirim ulang bila peran Anda berwenang'],
    cta: 'Lihat Status Layanan',
  },
  serviceControls: {
    title: 'Kontrol Simulasi',
    about: 'Atur saklar layanan simulasi yang menjadi kewenangan peran Anda, lengkap dengan alasan perubahannya.',
    does: ['Lihat keadaan semua saklar layanan simulasi', 'Ubah saklar yang boleh Anda ubah, dengan alasan dan konfirmasi'],
    cta: 'Buka Kontrol Simulasi',
  },
});

/** The card of a page key, with its path. */
export const cardOf = (page) => ({ page, ...STAFF_CARDS[page], to: STAFF_PAGES[page].path });

/** The "needs attention" line: the codes of the server in words, never a guess about codes it does not know. */
export function describeAttention({ attention, asOf }) {
  if (attention.length === 0) return { tone: 'none', text: `Tidak ada yang perlu perhatian per ${formatInstant(asOf)}.` };
  return { tone: 'attention', text: `Perlu perhatian: ${attention.map((code) => ATTENTION_WORDS[code]).join('; ')}. Per ${formatInstant(asOf)}.` };
}

/** What a failed read of the status says to a person: about THEIR access for 403, never the server's own text. */
export function describeStaffReadError(error) {
  if (error?.status === 403 && error?.code === 'MFA_REQUIRED') return 'Langkah verifikasi kode belum selesai untuk sesi ini. Masuk lagi untuk melanjutkan.';
  if (error?.status === 403) return 'Peran Anda tidak lagi mengizinkan membaca data ini. Muat ulang halaman, atau masuk lagi bila peran Anda baru berubah.';
  if (error?.status === 429) return 'Terlalu banyak permintaan. Coba lagi sebentar lagi.';
  return 'Data tidak dapat dimuat. Coba lagi sebentar lagi.';
}
