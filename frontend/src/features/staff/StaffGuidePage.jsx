import { describeGrant, STAFF_GRANTS, STAFF_PAGES } from '../../utils/staffPermissions.js';
import { InlineNotice } from '../../components/index.js';
import { StaffLink } from './StaffLink.jsx';

const CARD = 'min-w-0 rounded-card bg-panel p-5 shadow-card sm:p-8';

/** The five domain menus, in the order of the sidebar, with what each is for (FigCraft "Panduan staf"). The roles are read from the same table the menu and the route guard use, so this page cannot drift from them. */
const MENUS = Object.freeze([
  { page: 'moderation', label: 'Moderasi', about: 'Meninjau antrean postingan, memutuskan tindak lanjut, dan mencabut pembatasan pengguna.' },
  { page: 'support', label: 'Dukungan', about: 'Mengambil kasus dari antrean, menanggapi nasabah, dan menyelesaikan kasus yang Anda tangani.' },
  { page: 'research', label: 'Penerbitan riset', about: 'Mengelola dokumen riset, mengunggah PDF, mengajukan versi, dan menerbitkan setelah disetujui.' },
  { page: 'serviceControls', label: 'Kontrol simulasi', about: 'Menjeda atau melanjutkan pengiriman order dan data pasar simulasi.' },
  { page: 'serviceStatus', label: 'Status layanan', about: 'Melihat kondisi layanan dan tugas sistem yang gagal. Mengirim ulang tugas hanya untuk Operasi trading dan Admin.' },
]);

const rolesOf = (page) => STAFF_GRANTS.filter((code) => STAFF_PAGES[page].grants.includes(code)).map(describeGrant).join(', ');

/** The rules that most often surprise a new staff member. Each says only what the console does; none promises a feature that is not there. */
const RULES = Object.freeze([
  { title: 'Admin bukan akses penuh', text: 'Peran Admin hanya membuka Dukungan, Status layanan, dan Kontrol simulasi. Moderasi dan Penerbitan riset tetap memerlukan peran masing-masing.' },
  { title: 'Riset diperiksa dua orang', text: 'Versi riset harus disetujui orang lain, bukan pengaju. Berkas PDF harus lolos pemindaian (berstatus Bersih) sebelum diajukan, disetujui, atau diterbitkan, dan hanya berkas Bersih yang dapat diunduh.' },
  { title: 'Jika akses ditolak', text: 'Pesan peran tidak cukup tidak mengeluarkan Anda dari sesi. Jika peran Anda berakhir atau perlu ditambah, hubungi administrator.' },
]);

/** Things to keep in mind while working: what a step does NOT do, and what to do when an answer is missing. */
const REMEMBER = Object.freeze([
  { title: 'Disetujui belum berarti terbit', text: 'Menyetujui versi riset tidak menerbitkannya. Menerbitkan adalah langkah terpisah dengan konfirmasi sendiri.' },
  { title: 'Hasil "Belum pasti"', text: 'Jika jawaban server tidak diterima, tindakan itu belum tentu berhasil atau gagal. Aplikasi tidak mengirim ulang sendiri. Muat ulang untuk melihat keadaan terbaru sebelum mencoba lagi.' },
  { title: 'Izin baca dokumen riset', text: 'Dokumen yang diatur "Hanya yang diberi izin baca" hanya dapat dibaca nasabah yang Anda beri izin baca. Dokumen "Internal" hanya dapat dibaca staf.' },
  { title: 'Fitur yang belum tersedia', text: 'Log audit dan pengelolaan peran belum bisa dipakai dari konsol ini. Halamannya hanya menjelaskan hal itu dan tidak menampilkan catatan atau tombol.' },
]);

/**
 * "Panduan Staf" (FigCraft "Panduan staf"): a read-only explanation of the console: which menu each role opens (with a link only to the menus THIS person may open), the three rules that most often surprise a new staff member, and
 * what to remember while working. Plain text from constants and the permission table; it fetches nothing and invents no figure or feature. The visible title is the layout header; the h1 repeats it for assistive technology only.
 *
 * @param {object} props
 * @param {string[]} [props.openPages] the domain pages (keys of STAFF_PAGES) this person may open, from the same permission table as the menu; a menu not in it has no link
 */
export function StaffGuidePage({ openPages = [] }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <h1 className="sr-only">Panduan Staf</h1>
        <p className="text-body text-ink-2">Cara memakai konsol staf sesuai peran, aturan keamanan, dan batas yang berlaku.</p>
      </div>
      <InlineNotice tone="info">Konsol ini memakai data simulasi dan uang virtual. Tidak ada perdagangan atau dana nyata yang diproses di sini.</InlineNotice>
      <section aria-labelledby="menu-peran" className={CARD}>
        <h2 id="menu-peran" className="text-section text-ink">Menu mengikuti peran Anda</h2>
        <p className="mt-1 text-label text-ink-2">Menu yang tidak sesuai peran tidak ditampilkan. Server tetap memeriksa peran pada setiap permintaan.</p>
        <ul aria-label="Menu dan peran yang membukanya" className="mt-4 flex flex-col divide-y divide-line border-t border-line">
          {MENUS.map((menu) => (
            <li key={menu.page} className="grid gap-1 py-4 xl:grid-cols-[200px_minmax(0,300px)_minmax(0,1fr)] xl:gap-6">
              <div className="min-w-0">
                <p className="text-body font-bold text-ink">{menu.label}</p>
                {openPages.includes(menu.page) ? (
                  <StaffLink to={STAFF_PAGES[menu.page].path} aria-label={`Buka ${menu.label}`}>Buka halaman</StaffLink>
                ) : (
                  <p className="text-label text-ink-2">Tidak dibuka peran Anda</p>
                )}
              </div>
              <p className="text-body text-ink"><span className="text-label text-ink-2 xl:sr-only">Peran: </span>{rolesOf(menu.page)}</p>
              <p className="text-body text-ink-2">{menu.about}</p>
            </li>
          ))}
        </ul>
      </section>
      <ul aria-label="Aturan penting" className="grid gap-6 xl:grid-cols-3">
        {RULES.map((rule) => (
          <li key={rule.title} className="min-w-0 rounded-card bg-panel p-5 shadow-card sm:p-7">
            <h2 className="text-body font-bold text-ink">{rule.title}</h2>
            <p className="mt-2 text-body text-ink-2">{rule.text}</p>
          </li>
        ))}
      </ul>
      <section aria-labelledby="yang-perlu-diingat" className={CARD}>
        <h2 id="yang-perlu-diingat" className="text-section text-ink">Yang perlu diingat</h2>
        <ul aria-label="Hal yang perlu diingat" className="mt-4 grid gap-6 md:grid-cols-2">
          {REMEMBER.map((item) => (
            <li key={item.title} className="min-w-0">
              <h3 className="text-body font-bold text-ink">{item.title}</h3>
              <p className="mt-1 text-body text-ink-2">{item.text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
