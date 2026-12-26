// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RESULT_PREVIEW_VARIANTS, resultPreviewOf } from './resultFixture.js';
import { SubmissionResultPanel } from './SubmissionResultPanel.jsx';

const show = (variant, handlers = {}) => render(<SubmissionResultPanel {...resultPreviewOf(variant)} {...handlers} />);
const FORBIDDEN = /berhasil dieksekusi|sudah terisi|pasti sudah ditahan|transaksi gagal|order gagal|pengiriman gagal|settle|diselesaikan/i;

describe('SubmissionResultPanel: what each state says (Batch 14c)', () => {
  it('ACCEPTED: "Order diterima untuk diproses." = received, not executed; the figures are the server\'s, labelled "menurut server"', () => {
    show('accepted');
    expect(screen.getByRole('heading', { level: 2, name: 'Order diterima untuk diproses.' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Itu belum berarti order terisi atau selesai.');
    expect(screen.getByText('1042')).toBeInTheDocument();
    expect(screen.getByText('Menunggu konfirmasi')).toBeInTheDocument(); // PENDING_ACK through the shared status words
    expect(screen.getByText('Dana ditahan (menurut server)')).toBeInTheDocument();
    expect(screen.getByText('Biaya (menurut server)')).toBeInTheDocument();
    expect(screen.getByText('500 lembar di', { exact: false })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FORBIDDEN);
  });
  it('ACCEPTED sell: shares held instead of cash, and no fee line when the server gave none (null is not shown as zero)', () => {
    show('accepted-sell');
    expect(screen.getByText('Saham ditahan (menurut server)')).toBeInTheDocument();
    expect(screen.getByText('500 lembar')).toBeInTheDocument();
    expect(screen.queryByText('Dana ditahan (menurut server)')).not.toBeInTheDocument();
    expect(screen.queryByText('Biaya (menurut server)')).not.toBeInTheDocument();
  });
  it('ACCEPTED by recovery says the status was confirmed by a recheck, and still not that it is executed', () => {
    show('accepted-recovered');
    expect(screen.getByRole('status')).toHaveTextContent('dipastikan lewat pemeriksaan ulang');
    expect(document.body.textContent).not.toMatch(FORBIDDEN);
  });
  it('UNCERTAIN: "Status pengiriman order belum dapat dipastikan.", never "gagal", the warning not to send the same order again, and the one action "Periksa status"', () => {
    show('uncertain');
    expect(screen.getByRole('heading', { name: 'Hasil order belum pasti' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Status pengiriman order belum dapat dipastikan.');
    expect(screen.getByText(/Jangan kirim order yang sama lagi/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Periksa status' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /kirim|coba lagi/i })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/gagal/i);
  });
  it('UNCERTAIN after a check that found nothing: says that is not proof the order is absent, and how many checks were made', () => {
    show('uncertain-notfound');
    expect(screen.getByText(/Itu belum berarti order tidak ada/)).toBeInTheDocument();
    expect(screen.getByText('Sudah diperiksa 2 kali.')).toBeInTheDocument();
  });
  it('RECOVERING: says it is checking and that no new order is sent; the check button is disabled and busy', () => {
    show('recovering');
    expect(screen.getByRole('heading', { name: 'Memeriksa status order…' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Tidak ada order baru yang dikirim.');
    const busy = screen.getByRole('button', { name: 'Memeriksa…' });
    expect(busy).toHaveAttribute('aria-disabled', 'true'); // not `disabled`: a disabled button drops keyboard focus (Batch 14d)
    expect(busy).not.toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('region')).toHaveAttribute('aria-busy', 'true');
  });
  it('REJECTED: "Order tidak dibuat" with the words of its category; "Coba lagi" only when the model allows the same intent again', () => {
    const { unmount } = show('rejected');
    expect(screen.getByRole('heading', { name: 'Order tidak dibuat' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Daya beli atau saham yang bisa dijual tidak cukup');
    expect(screen.queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument();
    unmount();
    show('rejected-retry');
    expect(screen.getByRole('status')).toHaveTextContent('Tidak ada order yang dibuat.');
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });
  it('AUTH_REQUIRED: the sign-in ended before anything was made', () => {
    show('auth');
    expect(screen.getByRole('heading', { name: 'Perlu masuk lagi' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Tidak ada order yang dibuat.');
  });
  it('UNAVAILABLE (the attempt is gone): says the status can not be checked from here, that the order may exist, and sends the user to the order list; there is no "Periksa status" and no way to send again', () => {
    show('unavailable');
    expect(screen.getByRole('heading', { name: 'Status order sebelumnya tidak dapat diperiksa' })).toBeInTheDocument();
    expect(screen.getByText(/Order mungkin sudah tercatat/)).toBeInTheDocument();
    expect(screen.getByText(/Periksa Daftar order sebelum mengirim order lagi/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buka Daftar order' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /periksa status|coba lagi/i })).not.toBeInTheDocument();
  });
  it('IDLE, no state, or an ACCEPTED state without an order draws nothing', () => {
    for (const submission of [null, undefined, { status: 'IDLE', attempt: null, outcome: null }, { status: 'ACCEPTED', attempt: null, outcome: { kind: 'ACCEPTED' } }]) {
      const { container, unmount } = render(<SubmissionResultPanel submission={submission} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
  it.each(RESULT_PREVIEW_VARIANTS)('%s: one h2 names the section, one status message, nothing that claims execution, settlement, a certain reservation or a failure of an unknown order', (variant) => {
    show(variant);
    const region = screen.getByRole('region');
    expect(region).toHaveAccessibleName(within(region).getByRole('heading', { level: 2 }).textContent);
    expect(within(region).getAllByRole('status')).toHaveLength(1);
    expect(region.textContent).not.toMatch(FORBIDDEN);
  });
});

describe('SubmissionResultPanel: it only calls what it is given', () => {
  it('"Periksa status", "Coba lagi", "Lihat detail order" (with the order id), "Buka Daftar order" and "Kembali ke BNSA" call their callbacks once, and nothing else is called', async () => {
    const user = userEvent.setup();
    const handlers = { onRecover: vi.fn(), onRetry: vi.fn(), onClose: vi.fn(), onOpenOrder: vi.fn(), onOpenOrders: vi.fn() };
    const { unmount } = show('uncertain', handlers);
    await user.click(screen.getByRole('button', { name: 'Periksa status' }));
    await user.click(screen.getByRole('button', { name: 'Kembali ke BNSA' }));
    expect(handlers.onRecover).toHaveBeenCalledTimes(1);
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    unmount();
    show('accepted', handlers);
    await user.click(screen.getByRole('button', { name: 'Lihat detail order' }));
    expect(handlers.onOpenOrder).toHaveBeenCalledWith(1042);
    unmount();
    show('rejected-retry', handlers);
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(handlers.onRetry).toHaveBeenCalledTimes(1);
    unmount();
    show('unavailable', handlers);
    await user.click(screen.getByRole('button', { name: 'Buka Daftar order' }));
    expect(handlers.onOpenOrders).toHaveBeenCalledTimes(1);
    expect(handlers.onRecover).toHaveBeenCalledTimes(1);
    expect(handlers.onRetry).toHaveBeenCalledTimes(1);
  });
  it('missing callbacks do not throw', async () => {
    const user = userEvent.setup();
    show('uncertain');
    await user.click(screen.getByRole('button', { name: 'Periksa status' }));
    await user.click(screen.getByRole('button', { name: 'Kembali ke BNSA' }));
  });
  it('an unknown preview variant has no props, and an unknown rejected category or uncertain reason still gets a safe sentence', () => {
    expect(resultPreviewOf('nope')).toBeNull();
    const { unmount } = render(<SubmissionResultPanel submission={{ status: 'REJECTED', attempt: null, outcome: { kind: 'REJECTED', category: 'NEW' } }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Server menolak order ini.');
    unmount();
    render(<SubmissionResultPanel submission={{ status: 'OUTCOME_UNCERTAIN', attempt: null, outcome: { kind: 'OUTCOME_UNCERTAIN', reason: 'NEW' } }} />);
    expect(screen.getByText(/belum dikenali/)).toBeInTheDocument();
  });
});

describe('SubmissionResultPanel: accessibility details (Batch 14d)', () => {
  it('the live region is ONE atomic status that holds the message and what changes with each check (reason, wait, count); the title is outside it', () => {
    show('uncertain-notfound');
    const live = screen.getByRole('status');
    expect(live).toHaveAttribute('aria-atomic', 'true');
    expect(live).toHaveTextContent('Status pengiriman order belum dapat dipastikan.');
    expect(live).toHaveTextContent('Itu belum berarti order tidak ada');
    expect(live).toHaveTextContent('Sudah diperiksa 2 kali.');
    expect(live).not.toContainElement(screen.getByRole('heading', { level: 2 }));
  });
  it('a second check with the same reason still changes the live region (the count), so it is announced again', () => {
    const base = resultPreviewOf('uncertain-notfound');
    const { rerender } = render(<SubmissionResultPanel {...base} />);
    const before = screen.getByRole('status').textContent;
    rerender(<SubmissionResultPanel {...base} submission={{ ...base.submission, outcome: { ...base.submission.outcome, recoveryAttempts: 3 } }} />);
    expect(screen.getByRole('status').textContent).not.toBe(before);
    expect(screen.getByRole('status')).toHaveTextContent('Sudah diperiksa 3 kali.');
  });
  it('"Periksa status" is described by the warning not to send the same order again', () => {
    show('uncertain');
    const button = screen.getByRole('button', { name: 'Periksa status' });
    expect(button).toHaveAccessibleDescription(/Jangan kirim order yang sama lagi/);
  });
  it('while RECOVERING the check button keeps keyboard focus when the state changes to RECOVERING (it is not disabled), and its click does nothing', async () => {
    const user = userEvent.setup();
    const onRecover = vi.fn();
    const base = resultPreviewOf('uncertain');
    const { rerender } = render(<SubmissionResultPanel {...base} onRecover={onRecover} />);
    const button = screen.getByRole('button', { name: 'Periksa status' });
    button.focus();
    expect(button).toHaveFocus();
    rerender(<SubmissionResultPanel {...resultPreviewOf('recovering')} onRecover={onRecover} />);
    const busy = screen.getByRole('button', { name: 'Memeriksa…' });
    expect(busy).toBe(button); // the same element, kept in place
    expect(busy).toHaveFocus();
    await user.click(busy);
    expect(onRecover).not.toHaveBeenCalled();
  });
  it('status is never by colour alone: every state has a heading and words; the badge of an accepted order carries its label', () => {
    show('accepted');
    expect(screen.getByText('Menunggu konfirmasi')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/\S/);
  });
  it('a very long reason and a large amount do not need a fixed width: the rows wrap (classes), and nothing is truncated by the component', () => {
    show('accepted');
    const row = screen.getByText('Dana ditahan (menurut server)').closest('div');
    expect(row.className).toMatch(/flex-wrap/);
    expect(document.body.innerHTML).not.toMatch(/truncate|text-ellipsis|overflow-hidden/);
  });
});
