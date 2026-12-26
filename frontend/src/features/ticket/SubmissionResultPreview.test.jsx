// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import SubmissionResultPreview from './SubmissionResultPreview.jsx';

/** The development preview of the result panel (Batch 14d): illustrative, no timer, no request. */
describe('SubmissionResultPreview', () => {
  it('"Periksa status" moves to RECOVERING at once; the button stays the same element and keeps focus; no request is made and no timer is created', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<SubmissionResultPreview variant="uncertain" onClose={() => {}} />);
    const button = screen.getByRole('button', { name: 'Periksa status' });
    button.focus();
    fireEvent.click(button);
    expect(screen.getByRole('heading', { name: 'Memeriksa status order…' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Memeriksa…' })).toBe(button);
    expect(button).toHaveFocus();
    expect(readFileSync('src/features/ticket/SubmissionResultPreview.jsx', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/setTimeout|setInterval|useEffect|fetch/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('the static variant "recovering" stays RECOVERING, and its busy button ignores clicks', () => {
    render(<SubmissionResultPreview variant="recovering" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Memeriksa…' }));
    expect(screen.getByRole('heading', { name: 'Memeriksa status order…' })).toBeInTheDocument();
  });
  it('the other buttons only close the preview; an unknown variant draws nothing', () => {
    const onClose = vi.fn();
    const { unmount } = render(<SubmissionResultPreview variant="rejected-retry" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kembali ke BNSA' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    unmount();
    expect(render(<SubmissionResultPreview variant="nope" onClose={onClose} />).container).toBeEmptyDOMElement();
  });
  it('the preview keeps its own state, so the ROUTE keys it by the variant: a changed variant under a new key shows the new panel (and the source of the route keeps that key)', () => {
    const { rerender } = render(<SubmissionResultPreview key="accepted" variant="accepted" onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Order diterima untuk diproses.' })).toBeInTheDocument();
    rerender(<SubmissionResultPreview key="rejected" variant="rejected" onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Order tidak dibuat' })).toBeInTheDocument();
    expect(readFileSync('src/app/pages/StockDetailRoute.jsx', 'utf8')).toMatch(/<ResultPreview\.Component key=\{resultVariant\} variant=\{resultVariant\}/);
  });
});
