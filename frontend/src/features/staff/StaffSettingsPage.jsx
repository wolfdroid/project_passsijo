import { describeGrant, STAFF_GRANTS } from '../../utils/staffPermissions.js';
import { EmptyState, MaskedValue } from '../../components/index.js';

const CARD = 'min-w-0 rounded-card bg-panel p-5 shadow-card sm:p-8';
const CHIP = 'inline-flex min-h-8 items-center rounded-pill bg-bg px-3 text-label font-bold text-ink';
const ROW = 'grid gap-1 border-t border-line py-4 sm:grid-cols-[240px_minmax(0,1fr)] sm:gap-6';

/**
 * "Pengaturan" (FigCraft "Staf · Pengaturan"): what the session says about this account (the user name and the ACTIVE grants, from GET /me) and how the session is protected. Read only: the server offers no staff setting to change,
 * so "Preferensi" says so in words and draws no switch, field or button. It fetches nothing. The visible title is the layout header; the h1 repeats it for assistive technology only.
 *
 * @param {object} props
 * @param {string} props.username
 * @param {{ known: string[], unknown: string[] }} props.grants see readStaffGrants
 */
export function StaffSettingsPage({ username, grants }) {
  const held = STAFF_GRANTS.filter((code) => grants.known.includes(code));
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <h1 className="sr-only">Pengaturan</h1>
        <p className="text-body text-ink-2">Informasi akun dan sesi staf. Pengaturan lain belum tersedia.</p>
      </div>
      <section aria-labelledby="akun-staf" className={CARD}>
        <h2 id="akun-staf" className="text-body font-bold text-ink">Akun staf</h2>
        <p className="mt-1 mb-4 text-label text-ink-2">Informasi akun yang sedang masuk. Data ini hanya dibaca dan tidak bisa diubah dari sini.</p>
        <dl>
          <div className={ROW}>
            <dt className="text-body text-ink-2">Nama pengguna</dt>
            <dd className="min-w-0 break-words text-body text-ink">{username ? <MaskedValue value={username} kind="username" label="Nama pengguna" /> : '—'}</dd>
          </div>
          <div className={ROW}>
            <dt className="text-body text-ink-2">Peran aktif</dt>
            <dd className="min-w-0">
              {held.length + grants.unknown.length === 0 ? (
                <EmptyState embedded title="Tidak ada peran aktif." description="Akun ini tidak memiliki peran staf yang aktif." />
              ) : (
                <ul aria-label="Peran aktif" className="flex flex-wrap gap-2">
                  {held.map((code) => <li key={code} className={CHIP}>{describeGrant(code)}</li>)}
                  {grants.unknown.map((code) => <li key={code} className={`${CHIP} font-normal`}>Peran lain: <span className="ml-1 break-all">{code}</span></li>)}
                </ul>
              )}
            </dd>
          </div>
          <div className={ROW}>
            <dt className="text-body text-ink-2">Masa berlaku peran</dt>
            <dd className="text-body text-ink">Setiap peran punya tanggal berakhir. Peran yang sudah berakhir tidak membuka menu apa pun.</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="keamanan-sesi" className={CARD}>
        <h2 id="keamanan-sesi" className="text-body font-bold text-ink">Keamanan sesi</h2>
        <p className="mt-1 mb-4 text-label text-ink-2">Cara sesi staf dijaga.</p>
        <dl>
          <div className={ROW}>
            <dt className="text-body text-ink-2">Verifikasi dua langkah</dt>
            <dd className="text-body text-ink">Wajib pada setiap masuk ke konsol staf. Kode 6 digit diminta setelah kata sandi.</dd>
          </div>
          <div className={ROW}>
            <dt className="text-body text-ink-2">Mengakhiri sesi</dt>
            <dd className="text-body text-ink">Pilih Keluar di menu samping untuk mengakhiri sesi di perangkat ini.</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="preferensi" className={CARD}>
        <h2 id="preferensi" className="text-body font-bold text-ink">Preferensi</h2>
        <p className="mt-1 text-label text-ink-2">Pengaturan tampilan dan notifikasi konsol staf.</p>
        <p className="mt-4 rounded-md border border-line bg-bg p-5 text-body text-ink-2">Belum ada pengaturan yang bisa diubah. Pengaturan tampilan dan notifikasi untuk staf belum tersedia.</p>
      </section>
    </div>
  );
}
