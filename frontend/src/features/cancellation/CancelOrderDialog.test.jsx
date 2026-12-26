// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelPreviewOf } from './cancelFixture.js';
import { CancelOrderDialog } from './CancelOrderDialog.jsx';

afterEach(() => { document.body.style.overflow = ''; }); // a test that mounts two dialogs would otherwise leave the scroll lock of the first behind
const props = (variant = 'confirm') => cancelPreviewOf(variant);
const show = (variant, extra = {}) => {
  const { dialog, lotSize } = props(variant);
  const handlers = { onConfirm: vi.fn(), onBack: vi.fn() };
  const view = render(<CancelOrderDialog draft={dialog.draft} lotSize={lotSize} busy={dialog.busy === true} {...handlers} {...extra} />);
  return { ...view, ...handlers };
};
const FORBIDDEN = /dana yang dilepas|dilepas|Rp\s?\d|settle|diselesaikan|biaya|fee|diurungkan kembali|dapat diurungkan\b(?!\.)/i;

describe('CancelOrderDialog (FigCraft s39), Batch 15b: what it says', () => {
  it('is a modal dialog named by its heading and described by its first sentence, with the order, the status, what is filled and what would be cancelled', () => {
    show('confirm');
    const dialog = screen.getByRole('dialog', { name: 'Batalkan sisa order?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Order 1042, Beli BNSA.');
    expect(within(dialog).getByText('Terisi sebagian')).toBeInTheDocument(); // PARTIALLY_FILLED through the shared status words
    expect(within(dialog).getByText('Sudah terisi')).toBeInTheDocument();
    expect(within(dialog).getByText('2 lot, tetap berlaku')).toBeInTheDocument();
    expect(within(dialog).getByText('Sisa yang dibatalkan')).toBeInTheDocument();
    expect(within(dialog).getByText('3 lot')).toBeInTheDocument();
  });

  it('says the cancellation can not be undone, and that a changed order makes the server refuse it (the version the user saw is what the request is bound to)', () => {
    show('confirm');
    expect(screen.getByRole('dialog')).toHaveTextContent('Pembatalan tidak bisa diurungkan.');
    expect(screen.getByRole('dialog')).toHaveTextContent('server menolak pembatalan ini dan Anda diminta memeriksa order lagi');
  });

  it('does NOT show "Dana yang dilepas" or any money, settlement, fee or reversal claim (the contract has no such figure: CAN-05)', () => {
    show('confirm');
    expect(document.body.textContent).not.toMatch(/dana yang dilepas|\bRp\b|\d\.\d{3}|settle|T\+2|biaya|fee/i);
    expect(screen.queryByText(/dilepas/i)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/dapat diurungkan|bisa diurungkan\s+(?!\.)/); // never presented as reversible
  });

  it('an order with nothing filled says so, and the remainder is the whole order; shares are used when the lot size is not known', () => {
    const first = show('confirm-unfilled');
    expect(screen.getByText('Belum ada yang terisi')).toBeInTheDocument();
    expect(screen.getByText('5 lot')).toBeInTheDocument();
    first.unmount(); // one dialog at a time: two would nest their scroll locks
    const { dialog } = props('confirm');
    render(<CancelOrderDialog draft={dialog.draft} lotSize={null} onConfirm={() => {}} onBack={() => {}} />);
    expect(screen.getAllByText('300 lembar').length).toBeGreaterThan(0);
  });

  it('the confirm button names the part it cancels: "Batalkan sisa 3 lot"; "Tetap aktif" goes back', () => {
    show('confirm');
    expect(screen.getByRole('button', { name: 'Batalkan sisa 3 lot' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tetap aktif' })).toBeInTheDocument();
  });

  it('every state is told in words: the status has a word, not only a colour', () => {
    show('confirm');
    expect(screen.getByRole('dialog')).toHaveTextContent('Status');
    expect(screen.getByRole('dialog')).toHaveTextContent('Terisi sebagian');
  });
});

describe('CancelOrderDialog: behaviour', () => {
  it('the buttons call their callbacks, and only those', async () => {
    const user = userEvent.setup();
    const view = show('confirm');
    await user.click(screen.getByRole('button', { name: 'Batalkan sisa 3 lot' }));
    expect(view.onConfirm).toHaveBeenCalledTimes(1);
    expect(view.onBack).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Tetap aktif' }));
    expect(view.onBack).toHaveBeenCalledTimes(1);
  });

  it('opens with focus on the HEADING (not a tab stop), makes the page behind inert, stops its scrolling, and gives everything back when it closes, with focus on the control that opened it', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'Batalkan sisa';
    document.body.append(opener);
    opener.focus();
    const { unmount } = show('confirm');
    expect(screen.getByRole('heading', { name: 'Batalkan sisa order?' })).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Batalkan sisa order?' })).toHaveAttribute('tabindex', '-1');
    expect(opener).toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(opener).not.toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('');
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('Escape goes back; Tab and Shift+Tab stay inside the dialog; a click on the backdrop does not close it', async () => {
    const user = userEvent.setup();
    const view = show('confirm');
    const back = screen.getByRole('button', { name: 'Tetap aktif' });
    const confirm = screen.getByRole('button', { name: 'Batalkan sisa 3 lot' });
    await user.tab();
    expect(back).toHaveFocus();
    await user.tab();
    expect(confirm).toHaveFocus();
    await user.tab(); // wraps: the last control to the first
    expect(back).toHaveFocus();
    await user.tab({ shift: true }); // and back to the last
    expect(confirm).toHaveFocus();
    await user.click(document.querySelector('.fixed.inset-0'));
    expect(view.onBack).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(view.onBack).toHaveBeenCalledTimes(1);
  });

  it('while the cancellation is being sent (busy): the confirm button is aria-disabled and aria-busy (NOT disabled, so focus stays), its click and Escape and "Tetap aktif" do nothing', async () => {
    const user = userEvent.setup();
    const view = show('confirming-busy');
    const working = screen.getByRole('button', { name: 'Membatalkan…' });
    expect(working).toHaveAttribute('aria-disabled', 'true');
    expect(working).toHaveAttribute('aria-busy', 'true');
    expect(working).not.toBeDisabled();
    working.focus();
    expect(working).toHaveFocus();
    await user.click(working);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Tetap aktif' }));
    expect(view.onConfirm).not.toHaveBeenCalled();
    expect(view.onBack).not.toHaveBeenCalled();
  });

  it('keeps the SAME button element when it turns busy (keyboard focus is not lost)', () => {
    const { dialog, lotSize } = props('confirm');
    const { rerender } = render(<CancelOrderDialog draft={dialog.draft} lotSize={lotSize} onConfirm={() => {}} onBack={() => {}} />);
    const before = screen.getByRole('button', { name: 'Batalkan sisa 3 lot' });
    before.focus();
    rerender(<CancelOrderDialog draft={dialog.draft} lotSize={lotSize} busy onConfirm={() => {}} onBack={() => {}} />);
    const after = screen.getByRole('button', { name: 'Membatalkan…' });
    expect(after).toBe(before);
    expect(after).toHaveFocus();
  });

  it('describes the confirm button by the warning, so a screen reader reads that it can not be undone with it', () => {
    show('confirm');
    expect(screen.getByRole('button', { name: 'Batalkan sisa 3 lot' })).toHaveAccessibleDescription(/Pembatalan tidak bisa diurungkan/);
  });

  it('draws what it is given and changes nothing: the draft is not modified', () => {
    const { dialog } = props('confirm');
    const snapshot = JSON.stringify(dialog.draft);
    show('confirm');
    expect(JSON.stringify(dialog.draft)).toBe(snapshot);
  });
});

describe('CancelOrderDialog: nothing in the words is a money figure', () => {
  it.each(['confirm', 'confirm-unfilled', 'confirming-busy'])('%s', (variant) => {
    show(variant);
    expect(document.body.textContent).not.toMatch(FORBIDDEN);
  });
});

describe('CancelOrderDialog: motion (guide L05)', () => {
  it('the backdrop and the dialog come in together on opening; when it replaces the result panel it has no entrance', () => {
    const { unmount } = show('confirm');
    expect(screen.getByRole('dialog')).toHaveClass('mo-sheet');
    expect(screen.getByRole('dialog').closest('.mo-backdrop')).not.toBeNull();
    unmount();
    show('confirm', { entrance: false });
    expect(screen.getByRole('dialog')).not.toHaveClass('mo-sheet');
    expect(document.querySelector('.mo-backdrop')).toBeNull();
  });
});
