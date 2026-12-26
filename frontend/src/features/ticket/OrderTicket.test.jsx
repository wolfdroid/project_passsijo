// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderTicket } from './OrderTicket.jsx';
import { TICKET_FIGURES } from '../../test/ticketFixtures.js';

/**
 * Batch 13a: the order ticket as presentation (the look of FigCraft "Order BNSA", Beli and Jual). jsdom evidence, not a browser; the figures come from the test fixture and are shown AS GIVEN.
 */
afterEach(() => vi.restoreAllMocks());
const show = (props = {}) => render(<OrderTicket symbol="BNSA" lotSize={100} {...props} />);
const card = () => screen.getByRole('region', { name: 'Order BNSA' });

describe('the ticket follows the FigCraft frame', () => {
  it('is one card named for the instrument, with "Uang virtual", a Beli / Jual group, the order type, the price, the lots, the estimate and the review button, in that order', () => {
    show({ figures: TICKET_FIGURES });
    const panel = card();
    expect(within(panel).getByRole('heading', { level: 2, name: 'Order BNSA' })).toBeInTheDocument();
    expect(within(panel).queryByRole('heading', { level: 1 })).not.toBeInTheDocument(); // the page owns the h1
    expect(within(panel).getByText('Uang virtual')).toBeInTheDocument();
    expect(within(panel).getByRole('group', { name: 'Sisi order' })).toBeInTheDocument();
    const order = [...panel.querySelectorAll('label, dt, button')].map((e) => e.textContent.trim().replace(/\s+/g, ' ')).filter(Boolean);
    expect(order).toEqual(expect.arrayContaining(['Jenis order', 'Harga limit per lembar (wajib)*', 'Jumlah (lot) (wajib)*', 'Perkiraan nilai order', 'Biaya', 'Daya beli', 'Tinjau order beli']));
    expect(order.indexOf('Jenis order')).toBeLessThan(order.indexOf('Harga limit per lembar (wajib)*'));
    expect(order.indexOf('Jumlah (lot) (wajib)*')).toBeLessThan(order.indexOf('Perkiraan nilai order'));
    expect(order.at(-1)).toBe('Tinjau order beli');
  });

  it('the order type is the contract\'s only order, read-only: a limit order for the day; the hint says the simulation takes nothing else', () => {
    show();
    const type = within(card()).getByRole('textbox', { name: 'Jenis order' });
    expect(type).toHaveValue('Limit, berlaku hari ini');
    expect(type).toHaveAttribute('readonly');
    expect(type).toHaveAccessibleDescription('Simulasi hanya menerima order limit harian.');
  });
});

describe('Beli and Sell are told apart by words, by the checked radio, and by what the ticket says (never by colour)', () => {
  it('Beli (the start): the radio is checked, the button says "Tinjau order beli", the third line is "Daya beli"', () => {
    show({ figures: TICKET_FIGURES });
    const panel = card();
    expect(within(panel).getByRole('radio', { name: 'Beli' })).toBeChecked();
    expect(within(panel).getByRole('radio', { name: 'Jual' })).not.toBeChecked();
    expect(within(panel).getByRole('button', { name: 'Tinjau order beli' })).toBeInTheDocument();
    expect(within(panel).getByText('Daya beli')).toBeInTheDocument();
    expect(within(panel).queryByText('Bisa dijual')).not.toBeInTheDocument();
    expect(panel).toHaveTextContent(TICKET_FIGURES.footnote.BUY);
  });

  it('Jual: after choosing it, the button says "Tinjau order jual", the third line is "Bisa dijual", the footnote is the sell one, and nothing else changed (the fields keep what they show)', async () => {
    const user = userEvent.setup();
    show({ figures: TICKET_FIGURES });
    await user.click(within(card()).getByRole('radio', { name: 'Jual' }));
    const panel = card();
    expect(within(panel).getByRole('radio', { name: 'Jual' })).toBeChecked();
    expect(within(panel).getByRole('button', { name: 'Tinjau order jual' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Tinjau order beli' })).not.toBeInTheDocument();
    expect(within(panel).getByText('Bisa dijual')).toBeInTheDocument();
    expect(within(panel).getByText('10 lot (1.000 lembar)')).toBeInTheDocument();
    expect(within(panel).queryByText('Daya beli')).not.toBeInTheDocument();
    expect(panel).toHaveTextContent(TICKET_FIGURES.footnote.SELL);
    expect(within(panel).getByRole('textbox', { name: /^Harga limit per lembar/ })).toHaveValue(TICKET_FIGURES.price);
    expect(within(panel).getByRole('textbox', { name: /^Jumlah \(lot\)/ })).toHaveValue(TICKET_FIGURES.lots);
  });

  it('keyboard: the side is a native radio group, so Tab enters it once and the arrows move the choice; going back restores Beli', async () => {
    const user = userEvent.setup();
    show();
    await user.tab();
    expect(within(card()).getByRole('radio', { name: 'Beli' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(card()).getByRole('radio', { name: 'Jual' })).toBeChecked();
    await user.keyboard('{ArrowLeft}');
    expect(within(card()).getByRole('radio', { name: 'Beli' })).toBeChecked();
  });

  it('the selected segment is bold and the focus is drawn on the segment (the shared focus style), so keyboard focus is visible', () => {
    show();
    const labels = within(card()).getByRole('group', { name: 'Sisi order' }).querySelectorAll('label');
    expect(labels[0].className).toMatch(/font-bold/);
    expect(labels[1].className).not.toMatch(/font-bold/);
    for (const label of labels) expect(label.className).toMatch(/focus-ring-within/);
  });
});

describe('the fields are the shape of a form, not a working one', () => {
  it('price and lots are required (said in words), labelled, disabled with the reason read out, empty with a placeholder, with named steppers that are disabled too', () => {
    show();
    const panel = card();
    for (const [name, minus, plus] of [[/^Harga limit per lembar\s*\(wajib\)$/, 'Kurangi harga limit', 'Tambah harga limit'], [/^Jumlah \(lot\)\s*\(wajib\)$/, 'Kurangi jumlah lot', 'Tambah jumlah lot']]) {
      const input = within(panel).getByRole('textbox', { name });
      expect(input).toBeDisabled();
      expect(input).toHaveAttribute('aria-required', 'true');
      expect(input).toHaveValue('');
      expect(input).toHaveAttribute('placeholder', 'Belum diisi');
      expect(input).toHaveAccessibleDescription(/belum dapat diisi/);
      for (const label of [minus, plus]) {
        expect(within(panel).getByRole('button', { name: label })).toBeDisabled();
        expect(within(panel).getByRole('button', { name: label })).toHaveAccessibleDescription(/belum dapat diisi/);
      }
    }
  });

  it('the price rule is not invented: without it the hint says it is not available; the lot hint is the instrument\'s own lot size, or says it is not available', () => {
    const { unmount } = show();
    expect(within(card()).getByRole('textbox', { name: /^Harga limit per lembar/ })).toHaveAccessibleDescription(/Kelipatan dan rentang harga belum tersedia\./);
    expect(card()).toHaveTextContent('1 lot = 100 lembar.');
    expect(card().textContent).not.toMatch(/lembar\.\s*\d+ lot =/);
    unmount();
    show({ lotSize: null });
    expect(card()).toHaveTextContent('Ukuran lot belum tersedia.');
    expect(card().textContent).not.toMatch(/1 lot = \d/);
  });

  it('nothing is typed into the fields: typing and clicking on them changes nothing', async () => {
    const user = userEvent.setup();
    show();
    const price = within(card()).getByRole('textbox', { name: /^Harga limit per lembar/ });
    await user.click(price);
    await user.keyboard('5500');
    await user.click(within(card()).getByRole('button', { name: 'Tambah jumlah lot' }));
    expect(price).toHaveValue('');
    expect(within(card()).getByRole('textbox', { name: /^Jumlah \(lot\)/ })).toHaveValue('');
  });
});

describe('the estimate says what it was given, and "Belum tersedia" otherwise (never a zero, never a calculation)', () => {
  it('without figures every amount is "Belum tersedia": no amount, no price, no Rp', () => {
    show();
    const panel = card();
    expect(within(panel).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Belum tersedia');
    expect(within(panel).getByText('Biaya').nextSibling).toHaveTextContent('Belum tersedia');
    expect(within(panel).getByText('Daya beli').nextSibling).toHaveTextContent('Belum tersedia');
    expect(panel.textContent).not.toMatch(/Rp|\d\.\d{3}/);
  });

  it('the figures are shown as given: an estimate that is NOT price x lots is still shown exactly as given (nothing is calculated here), with MoneyText\'s formatting', () => {
    show({ figures: { ...TICKET_FIGURES, price: '5.500', lots: '5', estimate: '1234.00', buyingPower: '99.50' } });
    const panel = card();
    expect(within(panel).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Rp1.234,00');
    expect(within(panel).getByText('Daya beli').nextSibling).toHaveTextContent('Rp99,50');
    expect(within(panel).getByText('Biaya').nextSibling).toHaveTextContent('Dihitung setelah order dikirim');
  });

  it('a zero stays a zero and a missing amount stays missing (null is not zero)', () => {
    show({ figures: { ...TICKET_FIGURES, estimate: '0.00', buyingPower: null } });
    expect(within(card()).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Rp0,00');
    expect(within(card()).getByText('Daya beli').nextSibling).toHaveTextContent('Belum tersedia');
  });
});

describe('the review button is the place of a later step, and it is honest about that', () => {
  it('is disabled, says why, is not a submit, and a click does nothing: no success, no dialog, no navigation, no request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const user = userEvent.setup();
    const { container } = show({ figures: TICKET_FIGURES });
    const button = within(card()).getByRole('button', { name: 'Tinjau order beli' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAccessibleDescription(/Tiket order belum dapat diisi/);
    await user.click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(card().textContent).not.toMatch(/diterima|berhasil|terkirim|sukses/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.querySelectorAll('form, [type="submit"]')).toHaveLength(0);
  });

  it('every button of the ticket is disabled (the only live controls are the two radios)', () => {
    show({ figures: TICKET_FIGURES });
    for (const button of within(card()).getAllByRole('button')) expect(button).toBeDisabled();
    expect([...card().querySelectorAll('input')].filter((i) => !i.disabled && !i.readOnly).map((i) => i.type)).toEqual(['radio', 'radio']);
  });

  it('keeps no state beyond the side: it stores nothing and shows no token', () => {
    show({ figures: TICKET_FIGURES });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/Bearer|token|cookie/i);
  });
});

describe('a large amount stays inside the card on a narrow screen (found at 320 px in the browser: it crossed the card edge by 4 px)', () => {
  it('each line of the estimate wraps instead of squeezing its value, and the value sits at the end', () => {
    show({ figures: TICKET_FIGURES });
    for (const label of ['Perkiraan nilai order', 'Biaya', 'Daya beli']) {
      const row = within(card()).getByText(label).closest('div');
      expect(row).toHaveClass('flex-wrap');
      expect(row.querySelector('dd')).toHaveClass('ml-auto');
    }
  });
});

describe('accessibility of the ticket as the DOM can show it (REAL SCREEN READER: NOT TESTED)', () => {
  it('every form control has a name; every disabled control says why; the related controls are one named group; the hints are read with their fields', () => {
    show({ figures: TICKET_FIGURES });
    for (const control of [...card().querySelectorAll('input:not([type="radio"])'), ...within(card()).getAllByRole('button')]) {
      expect(control, control.outerHTML.slice(0, 60)).toHaveAccessibleName();
      if (control.disabled) expect(control, control.outerHTML.slice(0, 60)).toHaveAccessibleDescription();
    }
    expect(within(card()).getByRole('textbox', { name: /^Harga limit per lembar/ })).toHaveAccessibleDescription(/Kelipatan 25\. Rentang harga hari ini 5\.075 sampai 5\.625\./);
    expect(within(card()).getByRole('textbox', { name: /^Jumlah \(lot\)/ })).toHaveAccessibleDescription(/1 lot = 100 lembar\. 5 lot = 500 lembar\./);
  });

  it('keyboard: Tab goes to the side group, then to the read-only order type (it can be read); disabled fields and buttons are skipped, and the order is the order they are drawn', async () => {
    const user = userEvent.setup();
    show();
    const stops = [];
    for (let i = 0; i < 5; i += 1) {
      await user.tab();
      if (document.activeElement === document.body) break;
      stops.push(document.activeElement.getAttribute('aria-label') ?? document.activeElement.labels?.[0]?.textContent.trim() ?? document.activeElement.textContent.trim());
    }
    expect(stops).toEqual(['Beli', 'Jenis order']);
  });

  it('the controls are big enough to touch: the side segments, the fields and the steppers are 48 px (the review button 44 px) from the shared styles', () => {
    show();
    for (const label of within(card()).getByRole('group', { name: 'Sisi order' }).querySelectorAll('label')) expect(label.className).toMatch(/min-h-12/);
    for (const input of card().querySelectorAll('input:not([type="radio"])')) expect(input.closest('div').className).toMatch(/h-12/);
    for (const button of within(card()).getAllByRole('button')) expect(button.className).toMatch(/min-h-11|size-11|size-12/);
  });

  it('Beli and Jual are never only a colour: each is a word, and the chosen one is the checked radio, the bold word and the lifted segment', () => {
    show();
    for (const side of ['Beli', 'Jual']) expect(within(card()).getByRole('radio', { name: side })).toBeInTheDocument();
    expect(card().querySelector('legend')).toHaveTextContent('Sisi order');
  });

  it('a ready ticket announces nothing by itself: no live region, no alert, no status', () => {
    const { container } = show({ figures: TICKET_FIGURES });
    expect(container.querySelectorAll('[aria-live], [role="alert"], [role="status"]')).toHaveLength(0);
  });
});
