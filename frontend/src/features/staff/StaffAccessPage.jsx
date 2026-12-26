import { describeGrant, STAFF_GRANTS, STAFF_PAGES } from '../../utils/staffPermissions.js';
import { EmptyState } from '../../components/index.js';
import { maskUsername } from '../../utils/credentialMask.js';

const CARD = 'min-w-0 rounded-card bg-panel p-5 shadow-card sm:p-8';
const CHIP = 'inline-flex min-h-8 items-center rounded-pill bg-bg px-3 text-label text-ink';
const PAGE_WORDS = Object.freeze({ support: 'Dukungan', moderation: 'Moderasi', research: 'Penerbitan riset', serviceStatus: 'Status layanan', serviceControls: 'Kontrol simulasi' });
/** The modules of the matrix, in the order of the sidebar's domain menus (FigCraft "Peran dan modul yang bisa dibuka"). */
const MODULES = Object.freeze([
  { page: 'support', label: 'Dukungan Nasabah' },
  { page: 'moderation', label: 'Moderasi Komunitas' },
  { page: 'research', label: 'Penerbitan Riset' },
  { page: 'serviceStatus', label: 'Status Layanan' },
  { page: 'serviceControls', label: 'Kontrol Simulasi' },
]);

/** The pages a known grant opens (the words of the menu), from the same table the menu uses. */
const opensOf = (code) => Object.keys(PAGE_WORDS).filter((page) => STAFF_PAGES[page].grants.includes(code)).map((page) => PAGE_WORDS[page]);
const adminModules = () => MODULES.filter((module) => STAFF_PAGES[module.page].grants.includes('ADMIN')).map((module) => module.label);
const joinWords = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')}, dan ${words[words.length - 1]}` : words.join(''));

/**
 * "Peran dan Akses" (FigCraft "Peran dan akses"): what THIS person can open now, from the profile of the session (GET /me): the user name and the ACTIVE grants, and a table of which role opens which module, drawn from the same table
 * as the menu and the route guard (so it cannot drift from them). Read only, and nothing here changes a role: making, changing, giving or taking away a role is not offered by the server to this console, and the page says so. A grant
 * this app does not know is shown as "Peran lain" with its code as plain text; it opens no page. It fetches nothing.
 *
 * The visible title of the page is the layout header; the h1 repeats it for assistive technology only.
 *
 * @param {object} props
 * @param {string} props.username
 * @param {{ known: string[], unknown: string[] }} props.grants see readStaffGrants
 */
export function StaffAccessPage({ username, grants }) {
  const held = STAFF_GRANTS.filter((code) => grants.known.includes(code));
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <h1 className="sr-only">Peran dan Akses</h1>
        <p className="text-body text-ink-2">Pengelolaan peran staf belum tersedia. Halaman ini menampilkan peran Anda saat ini.</p>
      </div>
      <section aria-labelledby="akses-saya" className={CARD}>
        <h2 id="akses-saya" className="text-section text-ink">Peran Anda saat ini</h2>
        <p className="mt-1 text-label text-ink-2">Masuk sebagai <span className="break-words font-bold text-ink">{maskUsername(username) || '—'}</span>. Menu yang tampil mengikuti peran Anda. Setiap tindakan tetap diperiksa ulang oleh server saat dikirim.</p>
        {held.length + grants.unknown.length === 0 ? (
          <div className="mt-4"><EmptyState embedded title="Tidak ada peran aktif." description="Akun ini tidak memiliki peran staf yang aktif." /></div>
        ) : (
          <ul aria-label="Peran aktif" className="mt-4 flex flex-col gap-4">
            {held.map((code) => (
              <li key={code} className="flex flex-col gap-1">
                <span className={`${CHIP} self-start border border-line font-bold`}>{describeGrant(code)}</span>
                <span className="text-label text-ink-2">{opensOf(code).length > 0 ? `Membuka: ${opensOf(code).join(', ')}.` : 'Tidak membuka halaman operasional di konsol ini.'}</span>
              </li>
            ))}
            {grants.unknown.map((code) => (
              <li key={code} className="flex flex-col gap-1">
                <span className={`${CHIP} self-start border border-line`}>Peran lain: <span className="ml-1 break-all">{code}</span></span>
                <span className="text-label text-ink-2">Peran ini tidak membuka halaman operasional di konsol ini.</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="peran-modul" className={CARD}>
        <h2 id="peran-modul" className="text-section text-ink">Peran dan modul yang bisa dibuka</h2>
        <p className="mt-1 text-body text-ink-2">Admin bukan akses penuh: hanya {joinWords(adminModules())}. Moderasi dan Penerbitan Riset tetap memerlukan peran masing-masing.</p>
        <div role="region" aria-label="Tabel peran dan modul (dapat digulir)" tabIndex={0} className="focus-ring relative mt-4 overflow-x-auto rounded-sm">
          <table className="w-full min-w-[640px] border-collapse text-left text-body">
            <caption className="sr-only">Modul yang dibuka tiap peran. Kolom peran Anda diberi tanda.</caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="py-2 pr-3 text-label font-bold text-ink-2">Modul</th>
                {STAFF_GRANTS.map((code) => (
                  <th key={code} scope="col" className="px-2 py-2 text-center text-label font-bold text-ink-2">
                    {describeGrant(code)}
                    {grants.known.includes(code) ? <span className="block text-caption font-bold text-ink">(peran Anda)</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MODULES.map((module) => (
                <tr key={module.page} className="border-b border-line last:border-b-0">
                  <th scope="row" className="py-3 pr-3 font-bold text-ink">{module.label}</th>
                  {STAFF_GRANTS.map((code) => {
                    const opens = STAFF_PAGES[module.page].grants.includes(code);
                    return (
                      <td key={code} className="px-2 py-3 text-center">
                        {opens ? <span className="font-bold text-ink">Ya</span> : <><span aria-hidden="true" className="text-ink-3">—</span><span className="sr-only">Tidak</span></>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-label text-ink-2">Tabel ini hanya menjelaskan menu konsol. Ia tidak memberi atau mengubah peran apa pun.</p>
      </section>
      <section aria-labelledby="administrasi-peran" className={CARD}>
        <p className="inline-flex rounded-sm border border-line bg-bg px-2 py-1 text-caption font-bold text-ink-2">Belum tersedia</p>
        <h2 id="administrasi-peran" className="mt-2 text-section text-ink">Pengelolaan peran belum bisa dilakukan di sini</h2>
        <p className="mt-1 text-body text-ink-2">Mencabut peran, menangguhkan staf, dan mengakhiri sesi staf belum bisa dilakukan dari konsol. Karena itu halaman ini tidak menampilkan formulir.</p>
        <p className="mt-3 text-body text-ink-2">Untuk mengubah peran seseorang, ikuti prosedur internal tim keamanan sampai fitur ini tersedia.</p>
      </section>
    </div>
  );
}
