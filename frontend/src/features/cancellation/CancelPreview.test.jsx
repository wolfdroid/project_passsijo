// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANCEL_PREVIEW_VARIANTS, cancelPreviewOf } from './cancelFixture.js';
import CancelPreview from './CancelPreview.jsx';

/** The development preview (Batch 15b): illustrative states, no timer, nothing sent, buttons only close it or move it to RECOVERING. jsdom evidence; the layout and focus are measured in Chromium (see the batch document). */
afterEach(() => { document.body.style.overflow = ''; });
const source = readFileSync(join(import.meta.dirname, 'CancelPreview.jsx'), 'utf8');

describe('CancelPreview', () => {
  it('knows every variant of the fixture and nothing else: an unknown variant draws nothing', () => {
    expect(cancelPreviewOf('nope')).toBeNull();
    const { container } = render(<CancelPreview variant="nope" onClose={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    for (const variant of CANCEL_PREVIEW_VARIANTS) expect(cancelPreviewOf(variant), variant).not.toBeNull();
  });

  it.each(CANCEL_PREVIEW_VARIANTS)('%s draws a heading and a way out', (variant) => {
    const { unmount } = render(<CancelPreview variant={variant} onClose={() => {}} />);
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
    unmount();
  });

  it('the confirmation variants are the dialog (modal); the others are the result panel in a plain scrim, not a dialog', () => {
    const dialog = render(<CancelPreview variant="confirm" onClose={() => {}} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    dialog.unmount();
    render(<CancelPreview variant="canceled" onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('"Periksa status" only moves the preview to RECOVERING: nothing is sent, nothing is stored, and the focus stays on the same button', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const onClose = vi.fn();
    render(<CancelPreview variant="uncertain" onClose={onClose} />);
    const check = screen.getByRole('button', { name: 'Periksa status' });
    check.focus();
    fireEvent.click(check);
    expect(screen.getByRole('heading', { level: 2, name: 'Memeriksa status pembatalan…' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Memeriksa…' })).toBe(check);
    expect(check).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('every other button only closes the preview (confirm included: no cancellation exists)', () => {
    for (const [variant, name] of [['confirm', 'Batalkan sisa 3 lot'], ['confirm', 'Tetap aktif'], ['canceled', 'Kembali ke BNSA'], ['rejected-stale', 'Periksa order lagi'], ['rejected-unavailable', 'Coba lagi'], ['unavailable', 'Buka Daftar order']]) {
      const onClose = vi.fn();
      const { unmount } = render(<CancelPreview variant={variant} onClose={onClose} />);
      fireEvent.click(screen.getByRole('button', { name }));
      expect(onClose, `${variant} ${name}`).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it('has no timer, no request, no storage, no router and no controller: the repository rule that timers live in the poller and the HTTP client only is kept', () => {
    expect(source).not.toMatch(/\bset(?:Timeout|Interval)\b|useEffect|fetch\s*\(|localStorage|sessionStorage|react-router|cancelController|orderCancel|services\//);
  });

  it('the illustrative fixture has no money at all and says it is not data', () => {
    const text = readFileSync(join(import.meta.dirname, 'cancelFixture.js'), 'utf8');
    expect(text).toMatch(/ILLUSTRATIVE/);
    expect(text).not.toMatch(/reservedCash|estimatedFees|releasedCash|Rp\s?\d/);
  });
});
