// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DocumentsPage } from './DocumentsPage.jsx';
import { describeDocument } from './documentModel.js';

const raw = (over = {}) => ({ documentId: 7, accountId: 1, paperRunId: 2, documentType: 'TRADE_CONFIRMATION', orderId: 3, period: null, versionNo: 1, status: 'GENERATED', sha256: 'a'.repeat(64), createdAt: '2026-12-10T06:50:00Z', generatedAt: '2026-12-10T06:51:00Z', ...over });
const RUNS = new Map([[2, 2], [1, 1]]);
const ready = (rows) => ({ status: 'ready', stale: false, error: null, retry: vi.fn(), data: { rows: rows.map((row) => describeDocument(row, RUNS)), page: 1, pageCount: 1, total: rows.length, from: 1, to: rows.length } });
const props = (over = {}) => ({ hero: { name: 'Akun simulasi utama', detail: 'Run 2, aktif sejak 1 Des 2026' }, list: ready([raw()]), page: 1, type: null, downloads: { busyId: null, notice: null, download: vi.fn(), clearNotice: vi.fn() }, onPageChange: vi.fn(), onTypeChange: vi.fn(), ...over });

describe('DocumentsPage (presentation: draws what it is given)', () => {
  it('draws the title, the account box, the SIMULASI note and the table with the five columns', () => {
    render(<DocumentsPage {...props()} />);
    expect(screen.getByRole('heading', { name: 'Dokumen', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Akun yang ditampilkan' })).toHaveTextContent('Run 2, aktif sejak 1 Des 2026');
    expect(screen.getByText('Setiap halaman PDF bertanda SIMULASI.')).toBeInTheDocument();
    for (const name of ['Dokumen', 'Run', 'Dibuat', 'Status', 'Aksi']) expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
  });

  it('"Unduh PDF" only for a ready row, with a name that says which document; the others say why not', async () => {
    const p = props({ list: ready([raw(), raw({ documentId: 8, status: 'PENDING', sha256: null, generatedAt: null }), raw({ documentId: 9, status: 'FAILED', sha256: null, generatedAt: null })]) });
    render(<DocumentsPage {...p} />);
    const buttons = screen.getAllByRole('button', { name: /Unduh PDF/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName('Unduh PDF Konfirmasi transaksi, Order 3, Run 2');
    await userEvent.setup().click(buttons[0]);
    expect(p.downloads.download).toHaveBeenCalledWith(expect.objectContaining({ id: 7, sha256: 'a'.repeat(64) }));
    expect(screen.getByText('Belum bisa diunduh')).toBeInTheDocument();
    expect(screen.getByText('Tidak dapat diunduh')).toBeInTheDocument();
  });

  it('while one download runs the other rows wait; its own button is busy', () => {
    render(<DocumentsPage {...props({ list: ready([raw(), raw({ documentId: 8 })]), downloads: { busyId: 7, notice: null, download: vi.fn(), clearNotice: vi.fn() } })} />);
    const buttons = screen.getAllByRole('button', { name: /Unduh PDF|Mengunduh/ });
    expect(buttons[0]).toHaveAttribute('aria-busy', 'true');
    expect(buttons[1]).toBeDisabled();
  });

  it('the tabs name the type that is chosen, and choosing another calls back', async () => {
    const p = props({ type: 'MONTHLY_STATEMENT' });
    render(<DocumentsPage {...p} />);
    expect(screen.getByText('Laporan bulanan', { selector: '[aria-current="true"]' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Konfirmasi transaksi' }));
    expect(p.onTypeChange).toHaveBeenCalledExactlyOnceWith('TRADE_CONFIRMATION');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Laporan bulanan' }));
    expect(p.onTypeChange).toHaveBeenCalledTimes(1); // the chosen tab asks for nothing again
  });

  it('loading, error (one retry, reference code, no raw text), empty (filtered offers all) and the result of the last download in words', async () => {
    const { rerender } = render(<DocumentsPage {...props({ list: { status: 'loading', data: null } })} />);
    expect(screen.getByText('Memuat dokumen…')).toBeInTheDocument();
    const retry = vi.fn();
    rerender(<DocumentsPage {...props({ list: { status: 'error', data: null, error: { requestId: 'r-3' }, errorMessage: 'Data belum dapat dimuat. Coba lagi sebentar lagi.', retry } })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Kode referensi: r-3');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalled();
    const p = props({ list: { status: 'empty', reason: 'filtered', data: null }, type: 'MONTHLY_STATEMENT', downloads: { busyId: null, notice: { tone: 'error', text: 'File dokumen sedang tidak tersedia. Coba lagi nanti.' }, download: vi.fn(), clearNotice: vi.fn() } });
    rerender(<DocumentsPage {...p} />);
    expect(screen.getByText('Tidak ada dokumen untuk jenis ini.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Gagal: File dokumen sedang tidak tersedia');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tampilkan semua dokumen' }));
    expect(p.onTypeChange).toHaveBeenCalledWith(null);
  });

  it('paging: the buttons follow the page, and the status line says where you are', async () => {
    const list = { ...ready([raw()]), data: { ...ready([raw()]).data, page: 2, pageCount: 3, total: 25, from: 11, to: 11 } };
    const p = props({ list, page: 2 });
    render(<DocumentsPage {...p} />);
    expect(screen.getByText('Menampilkan 11–11 dari 25 dokumen, halaman 2 dari 3')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(p.onPageChange).toHaveBeenCalledWith(3);
  });

  it('makes no promise about a month that has not ended and offers no way to ask for a statement', () => {
    render(<DocumentsPage {...props()} />);
    expect(within(document.body).queryByText(/Tersedia|otomatis setelah bulan/)).toBeNull();
    expect(screen.queryByRole('button', { name: /minta|ajukan/i })).toBeNull();
  });
});
