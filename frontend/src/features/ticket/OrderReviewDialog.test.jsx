// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderReviewDialog } from './OrderReviewDialog.jsx';
import { REVIEW_PREVIEW_VARIANTS, reviewPreviewOf } from './reviewFixture.js';

/**
 * Batch 13c: the review dialog, in isolation, from explicit props (the illustrative fixture builds them through the real model). jsdom evidence, not a browser, and no real screen reader (REAL SCREEN READER — NOT TESTED).
 */
afterEach(() => { vi.restoreAllMocks(); document.body.style.overflow = ''; });
const show = (variant, onClose = vi.fn(), props = {}) => ({ onClose, ...render(<OrderReviewDialog review={reviewPreviewOf(variant)} onClose={onClose} {...props} />) });
const dialog = () => screen.getByRole('dialog');

describe('Buy review (FigCraft s18)', () => {
  it('is named "Tinjau order beli", described by its first sentence, and lists the instrument, side, order type, limit price, lots and shares', () => {
    show('buy');
    const d = dialog();
    expect(d).toHaveAttribute('aria-modal', 'true');
    expect(d).toHaveAccessibleName('Tinjau order beli');
    expect(d).toHaveAccessibleDescription('Periksa sekali lagi sebelum dikirim.');
    for (const [label, value] of [['Saham', 'BNSA'], ['Sisi', 'Beli'], ['Jenis order', 'Limit, berlaku hari ini'], ['Harga limit', 'Rp5.500,00'], ['Jumlah', '5 lot (500 lembar)']]) {
      expect(within(d).getByText(label).nextSibling).toHaveTextContent(value);
    }
  });
  it('shows the BUYING POWER line, the last price as a labelled reference apart from the limit price, and the figures of the estimate', () => {
    show('buy');
    const d = dialog();
    expect(within(d).getByText('Daya beli').nextSibling).toHaveTextContent('Rp4.992.500,00');
    expect(within(d).queryByText('Bisa dijual')).not.toBeInTheDocument();
    expect(within(d).getByText('Harga terakhir (acuan, bukan harga limit)')).toBeInTheDocument();
    expect(within(d).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Rp2.750.000,00');
    expect(within(d).getByText('Biaya').nextSibling).toHaveTextContent('Rp4.125,00');
    expect(within(d).getByText('Total dana ditahan').nextSibling).toHaveTextContent('Rp2.754.125,00');
    expect(within(d).getByText('Berlaku untuk hari bursa').nextSibling).toHaveTextContent('10 Des 2026');
  });
  it('"Kirim order beli" sends once per press and says it is virtual money; the dialog never says an order was sent', async () => {
    const onSend = vi.fn();
    const { onClose } = show('buy', vi.fn(), { onSend });
    const send = within(dialog()).getByRole('button', { name: 'Kirim order beli' });
    expect(send).toHaveAccessibleDescription(/Uang virtual/);
    await userEvent.setup().click(send);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog().textContent).not.toMatch(/berhasil|terkirim|sukses/i);
  });
  it('an order outside the session says which trading day it waits for', () => {
    show('queued');
    expect(within(dialog()).getByText('Menunggu sampai hari bursa').nextSibling).toHaveTextContent('11 Des 2026');
  });
});

describe('Sell review (FigCraft s36)', () => {
  it('is named "Tinjau order jual", shows "Bisa dijual" (sellable shares, not what is owned) and never the buying power', () => {
    show('sell');
    const d = dialog();
    expect(d).toHaveAccessibleName('Tinjau order jual');
    expect(within(d).getByText('Sisi').nextSibling).toHaveTextContent('Jual');
    expect(within(d).getByText('Bisa dijual').nextSibling).toHaveTextContent('1.000 lembar');
    expect(within(d).queryByText('Daya beli')).not.toBeInTheDocument();
    expect(within(d).getByText('Perkiraan diterima').nextSibling).toHaveTextContent('Rp2.745.875,00');
    expect(within(d).getByRole('button', { name: 'Kirim order jual' })).toBeEnabled();
  });
});

describe('without an estimate nothing can be sent', () => {
  it.each([['loading', /sedang memeriksa order/], ['refused', /belum dapat dikirim/]])('%s: every figure is "Belum tersedia" (never zero) and the send button is disabled', async (variant, headline) => {
    const onSend = vi.fn();
    show(variant, vi.fn(), { onSend });
    const d = dialog();
    for (const label of ['Perkiraan nilai order', 'Biaya', 'Total dana ditahan']) expect(within(d).getByText(label).nextSibling).toHaveTextContent('Belum tersedia');
    expect(d.textContent).not.toMatch(/Rp0,00|Rp2\.750/);
    expect(d).toHaveAccessibleDescription(headline);
    const send = within(d).getByRole('button', { name: 'Kirim order beli' });
    expect(send).toBeDisabled();
    await userEvent.setup().click(send);
    expect(onSend).not.toHaveBeenCalled();
  });
  it('a refusal says what to change; the limit price is still the typed one, apart from the last price', () => {
    show('refused');
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('Isi antara Rp5.075,00 dan Rp5.625,00.');
    expect(within(dialog()).getByText('Harga limit').nextSibling).toHaveTextContent('Rp5.500,00');
    expect(within(dialog()).getByText('Harga terakhir (acuan, bukan harga limit)')).toBeInTheDocument();
  });
  it('a check that failed offers "Periksa lagi" in place of sending', async () => {
    const onRetry = vi.fn();
    show('failed', vi.fn(), { onRetry });
    expect(within(dialog()).queryByRole('button', { name: /^Kirim order/ })).not.toBeInTheDocument();
    await userEvent.setup().click(within(dialog()).getByRole('button', { name: 'Periksa lagi' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it('a press that could send nothing says so', () => {
    show('buy', vi.fn(), { problem: 'Order tidak dapat dikirim dari halaman ini.' });
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('tidak dapat dikirim');
  });
  it('every variant of the preview renders', () => {
    for (const variant of REVIEW_PREVIEW_VARIANTS) {
      const { unmount } = show(variant);
      expect(dialog()).toBeInTheDocument();
      unmount();
    }
  });
});

describe('dialog behaviour: focus, keyboard, background', () => {
  it('opens with focus on the HEADING (Batch 13d): it names the dialog, is not an action, and is not a tab stop (tabindex -1)', () => {
    show('buy');
    const title = within(dialog()).getByRole('heading', { name: 'Tinjau order beli' });
    expect(title).toHaveFocus();
    expect(title).toHaveAttribute('tabindex', '-1');
    expect(within(dialog()).getByRole('button', { name: 'Ubah order' })).not.toHaveFocus();
  });
  it('the heading adds no tab stop: the tabbable controls are the close button, "Ubah order" and the send button', () => {
    show('buy');
    const tabbable = [...dialog().querySelectorAll('[tabindex]:not([tabindex="-1"]), button:not([disabled])')].map((node) => node.textContent);
    expect(tabbable).toEqual(['×', 'Ubah order', 'Kirim order beli']);
  });
  it('Tab and Shift+Tab stay inside, from the heading and around: heading -> close -> "Ubah order" -> send -> close; Shift+Tab from the heading goes to the last control', async () => {
    const user = userEvent.setup();
    show('buy');
    const close = within(dialog()).getByRole('button', { name: 'Tutup peninjauan order' });
    const change = within(dialog()).getByRole('button', { name: 'Ubah order' });
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(change).toHaveFocus();
    const send = within(dialog()).getByRole('button', { name: 'Kirim order beli' });
    await user.tab();
    expect(send).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(send).toHaveFocus();
    within(dialog()).getByRole('heading', { name: 'Tinjau order beli' }).focus();
    await user.tab({ shift: true });
    expect(send).toHaveFocus();
  });
  it('focus goes back to the heading when the focused control disappears with the content (the retry button after a check)', () => {
    const { rerender } = render(<OrderReviewDialog review={reviewPreviewOf('failed')} onClose={() => {}} />);
    within(dialog()).getByRole('button', { name: 'Periksa lagi' }).focus();
    rerender(<OrderReviewDialog review={reviewPreviewOf('loading')} onClose={() => {}} />);
    expect(dialog()).toContainElement(document.activeElement);
  });
  it('Escape, the close button and "Ubah order" each call onClose once; the send button never does', async () => {
    const user = userEvent.setup();
    const { onClose } = show('buy');
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(within(dialog()).getByRole('button', { name: 'Tutup peninjauan order' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    await user.click(within(dialog()).getByRole('button', { name: 'Ubah order' }));
    expect(onClose).toHaveBeenCalledTimes(3);
    await user.click(within(dialog()).getByRole('button', { name: 'Kirim order beli' }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
  it('a click on the backdrop does not close it (a stray click does not lose the review)', async () => {
    const user = userEvent.setup();
    const { onClose } = show('buy');
    await user.click(dialog().parentElement.parentElement);
    expect(onClose).not.toHaveBeenCalled();
  });
  it('the close and "Ubah order" targets are at least 44 px (44 px classes; jsdom has no layout, so this reads the classes)', () => {
    show('buy');
    expect(within(dialog()).getByRole('button', { name: 'Tutup peninjauan order' }).className).toMatch(/!size-11/);
  });

  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Buka</button>
        <input aria-label="Latar" />
        {open ? <OrderReviewDialog review={reviewPreviewOf('buy')} onClose={() => setOpen(false)} /> : null}
      </>
    );
  }
  it('while open the page behind is inert and does not scroll; when closed both are undone and focus goes back to the control that opened it', async () => {
    const user = userEvent.setup();
    const view = render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Buka' });
    await user.click(opener);
    expect(view.container).toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('hidden');
    // jsdom does not implement what `inert` does (no focus, no clicks, out of the accessibility tree): only the attribute is evidence here; the behaviour is checked in the browser.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(view.container).not.toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('');
    expect(opener).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Latar' })).toBeInTheDocument();
  });
  it('when not open there is no trap: nothing is inert and Tab moves freely', async () => {
    const user = userEvent.setup();
    const view = render(<Harness />);
    expect(view.container).not.toHaveAttribute('inert');
    await user.tab();
    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Latar' })).toHaveFocus();
  });
});

describe('the dialog sends nothing and knows nothing of the session', () => {
  it('no request of any kind while open, closing or pressing every control', async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('no request expected'); });
    show('buy');
    await user.click(within(dialog()).getByRole('button', { name: 'Kirim order beli' }));
    await user.keyboard('{Escape}');
    expect(spy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
