// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CANCEL_PREVIEW_VARIANTS, cancelPreviewOf } from './cancelFixture.js';
import { CancelResultPanel } from './CancelResultPanel.jsx';

const RESULT_VARIANTS = CANCEL_PREVIEW_VARIANTS.filter((variant) => !variant.startsWith('confirm'));
const show = (variant, handlers = {}) => render(<CancelResultPanel {...cancelPreviewOf(variant)} {...handlers} />);
// no claim of money released, settlement, fees, reversal, "pending cancel" or an unconfirmed cancellation
const FORBIDDEN = /dana (yang )?(dilepas|kembali|dikembalikan)|dilepas|dikembalikan|\bRp\b|settle|diselesaikan|T\+2|biaya|refund|dibatalkan sebagian|pembatalan diminta|menunggu pembatalan|berhasil dieksekusi|transaksi gagal|pembatalan gagal/i;

describe('CancelResultPanel (FigCraft s40 and the states the design does not have), Batch 15b: what each state says', () => {
  it('CANCELED: "dikonfirmasi server", what was cancelled and that the fills stay, from the order the server answered with', () => {
    show('canceled');
    expect(screen.getByRole('heading', { level: 2, name: 'Pembatalan berhasil dikonfirmasi server.' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Sisa 3 lot sudah dibatalkan. 2 lot yang sudah terisi tetap berlaku.');
    expect(screen.getByText('Nomor order').nextSibling).toHaveTextContent('1042');
    expect(screen.getByText('Dibatalkan')).toBeInTheDocument(); // the contract status CANCELED, always worded "Dibatalkan" (Batch 11b), never "Dibatalkan sebagian"
    expect(screen.getByText('2 dari 5 lot')).toBeInTheDocument();
    expect(screen.getByText('Versi order').nextSibling).toHaveTextContent('6');
  });

  it('CANCELED with nothing filled says so and does not say anything stays', () => {
    show('canceled-unfilled');
    expect(screen.getByRole('status')).toHaveTextContent('Order ini sudah dibatalkan. Tidak ada bagian yang terisi.');
    expect(document.body.textContent).not.toMatch(/tetap berlaku/);
  });

  it('CANCELED by a recheck says it was confirmed by a recheck; money and settlement are not mentioned, only a pointer to the Portofolio', () => {
    show('canceled-recovered');
    expect(screen.getByRole('status')).toHaveTextContent('Status ini dipastikan lewat pemeriksaan ulang.');
    expect(screen.getByText('Kas dan daya beli terbaru dapat dilihat di Portofolio.')).toBeInTheDocument();
  });

  it('a replayed answer is said to be the stored answer of the same request: no second cancellation', () => {
    const { cancellation } = cancelPreviewOf('canceled');
    render(<CancelResultPanel cancellation={{ ...cancellation, outcome: { ...cancellation.outcome, replayed: true } }} />);
    expect(screen.getByRole('status')).toHaveTextContent('tidak ada pembatalan kedua');
  });

  it('a cancelled order whose filled quantity the server did not give does not guess a remainder', () => {
    const { cancellation } = cancelPreviewOf('canceled');
    render(<CancelResultPanel cancellation={{ ...cancellation, outcome: { ...cancellation.outcome, order: { ...cancellation.outcome.order, filledQuantity: null } } }} lotSize={100} />);
    expect(screen.getByRole('status')).toHaveTextContent('Order ini sudah dibatalkan.');
    expect(screen.queryByText('Terisi')).not.toBeInTheDocument();
  });

  it('OUTCOME_UNCERTAIN: "belum dapat dipastikan", neither cancelled nor active, one action "Periksa status"', () => {
    show('uncertain');
    expect(screen.getByRole('heading', { level: 2, name: 'Hasil pembatalan belum pasti' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Status pembatalan belum dapat dipastikan.');
    expect(screen.getByRole('status')).toHaveTextContent('mungkin sudah diproses, mungkin belum');
    expect(screen.getByText('Jangan anggap order sudah dibatalkan atau masih aktif. Periksa status dulu.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Periksa status' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /coba lagi|batalkan lagi|kirim ulang/i })).not.toBeInTheDocument();
  });

  it('OUTCOME_UNCERTAIN after a check with no receipt says that is not proof, and counts the checks', () => {
    show('uncertain-notfound');
    expect(screen.getByRole('status')).toHaveTextContent('Itu belum berarti pembatalan tidak terjadi');
    expect(screen.getByRole('status')).toHaveTextContent('Sudah diperiksa 2 kali.');
  });

  it('an observation of the order is a FACT ABOUT THE ORDER, not the result of this request: it says it does not show what happened to the request', () => {
    show('uncertain-observed');
    expect(screen.getByRole('status')).toHaveTextContent('Saat diperiksa, order berstatus "Dibatalkan" (versi 6).');
    expect(screen.getByRole('status')).toHaveTextContent('Itu belum menunjukkan apa yang terjadi pada permintaan ini.');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('belum pasti'); // still uncertain, never a success heading
    expect(screen.queryByText('Pembatalan berhasil dikonfirmasi server.')).not.toBeInTheDocument();
  });

  it('RECOVERING: says nothing new is sent; the check button is aria-disabled and aria-busy (NOT disabled) and its click does nothing', async () => {
    const user = userEvent.setup();
    const onRecover = vi.fn();
    show('recovering', { onRecover });
    expect(screen.getByRole('status')).toHaveTextContent('Sedang memeriksa ke server. Tidak ada pembatalan baru yang dikirim.');
    const button = screen.getByRole('button', { name: 'Memeriksa…' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).not.toBeDisabled();
    await user.click(button);
    expect(onRecover).not.toHaveBeenCalled();
    expect(document.querySelector('section')).toHaveAttribute('aria-busy', 'true');
  });

  it.each([
    ['rejected-final', 'Pembatalan tidak diproses', 'sudah selesai atau sudah dibatalkan, jadi server tidak memproses pembatalan ini'],
    ['rejected-stale', 'Pembatalan tidak diproses', 'Order berubah sebelum pembatalan diproses'],
    ['rejected-unavailable', 'Pembatalan tidak diproses', 'Pembatalan belum diproses.'],
  ])('%s: "%s" with the reason the contract establishes', (variant, title, sentence) => {
    show(variant);
    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(sentence);
  });

  it('a stale version offers "Periksa order lagi" (a read, then a new confirmation) and never "Coba lagi" with the old key; a temporary refusal offers "Coba lagi"; a finished order offers neither', async () => {
    const user = userEvent.setup();
    const onReview = vi.fn();
    const onRetry = vi.fn();
    const { unmount } = show('rejected-stale', { onReview, onRetry });
    expect(screen.queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Periksa order lagi' }));
    expect(onReview).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
    unmount();
    show('rejected-unavailable', { onRetry });
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Periksa order lagi' })).not.toBeInTheDocument();
  });

  it('a finished-order refusal has no retry and no review button', () => {
    show('rejected-final');
    expect(screen.queryByRole('button', { name: /coba lagi|periksa order lagi/i })).not.toBeInTheDocument();
  });

  it('AUTH_REQUIRED: the sign-in ended before the cancellation was processed', () => {
    show('auth');
    expect(screen.getByRole('heading', { level: 2, name: 'Perlu masuk lagi' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Sesi masuk berakhir sebelum pembatalan diproses.');
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });

  it('unavailable (the attempt is gone): says the status can not be checked from here and sends the user to the order list; no key, no retry', async () => {
    const user = userEvent.setup();
    const onOpenOrders = vi.fn();
    show('unavailable', { onOpenOrders });
    expect(screen.getByRole('heading', { level: 2, name: 'Status pembatalan sebelumnya tidak dapat diperiksa' })).toBeInTheDocument();
    expect(screen.getByText('Periksa status order di Daftar order sebelum membatalkan lagi.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Buka Daftar order' }));
    expect(onOpenOrders).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /coba lagi|periksa status/i })).not.toBeInTheDocument();
  });

  it('CANCELLING: says the request is being sent and offers no second action', () => {
    render(<CancelResultPanel cancellation={{ status: 'CANCELLING', attempt: cancelPreviewOf('canceled').cancellation.attempt, outcome: null }} label="BNSA" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Membatalkan sisa order…' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Membatalkan…' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('IDLE, CONFIRMING (the dialog draws that) and an empty state draw nothing', () => {
    for (const cancellation of [null, { status: 'IDLE', attempt: null, outcome: null }, { status: 'CONFIRMING', attempt: null, outcome: null }, { status: 'CANCELED', attempt: null, outcome: null }]) {
      const { container, unmount } = render(<CancelResultPanel cancellation={cancellation} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});

describe('CancelResultPanel: words that must never appear (no invented money, settlement, fee, reversal or half-states)', () => {
  it.each(RESULT_VARIANTS)('%s', (variant) => {
    show(variant);
    expect(document.body.textContent).not.toMatch(FORBIDDEN);
  });

  it('shows no money at all: no amount, no "Rp"', () => {
    for (const variant of RESULT_VARIANTS) {
      const { unmount } = show(variant);
      expect(document.body.textContent, variant).not.toMatch(/\bRp\b|\d\.\d{3}\b/);
      unmount();
    }
  });
});

describe('CancelResultPanel: accessibility', () => {
  it('has one accessible heading naming the region, ONE live region (atomic) with the message, and a state told in words', () => {
    show('uncertain');
    const region = screen.getByRole('region', { name: 'Hasil pembatalan belum pasti' });
    expect(within(region).getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveAttribute('aria-atomic', 'true');
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('puts keyboard focus on the heading when it appears (the pressed control is gone), and the heading is not a tab stop', () => {
    show('canceled');
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('moves focus to the heading when the state changes, but NOT between OUTCOME_UNCERTAIN and RECOVERING, where the check button keeps the focus', () => {
    const uncertain = cancelPreviewOf('uncertain');
    const recovering = cancelPreviewOf('recovering');
    const { rerender } = render(<CancelResultPanel {...uncertain} />);
    const check = screen.getByRole('button', { name: 'Periksa status' });
    check.focus();
    expect(check).toHaveFocus();
    rerender(<CancelResultPanel {...recovering} />);
    const checking = screen.getByRole('button', { name: 'Memeriksa…' });
    expect(checking).toBe(check); // the same element
    expect(checking).toHaveFocus();
    rerender(<CancelResultPanel {...cancelPreviewOf('canceled-recovered')} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus(); // the control is gone: focus goes to the new result
  });

  it('every button is a real button reachable by keyboard; "Kembali ke BNSA" calls onClose with Enter and Space', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    show('canceled', { onClose });
    const back = screen.getByRole('button', { name: 'Kembali ke BNSA' });
    await user.tab();
    expect(back).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('describes the check button by the warning so a screen reader reads not to assume either result', () => {
    show('uncertain');
    expect(screen.getByRole('button', { name: 'Periksa status' })).toHaveAccessibleDescription('Jangan anggap order sudah dibatalkan atau masih aktif. Periksa status dulu.');
  });

  it('draws what it is given and changes nothing it is given', () => {
    const props = cancelPreviewOf('canceled');
    const snapshot = JSON.stringify(props);
    render(<CancelResultPanel {...props} />);
    expect(JSON.stringify(props)).toBe(snapshot);
  });
});
