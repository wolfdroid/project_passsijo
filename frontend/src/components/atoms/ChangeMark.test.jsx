import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QuoteSummary } from '../molecules/QuoteSummary.jsx';
import { ChangeMark } from './ChangeMark.jsx';
import { PendingDots } from './PendingDots.jsx';
import { StatusBadge } from './StatusBadge.jsx';

const mark = (container) => container.querySelector('[data-change-mark]');

describe('ChangeMark', () => {
  it('draws nothing for the first value, a repeated value or a missing one', () => {
    const { container, rerender } = render(<ChangeMark value={null} />);
    rerender(<ChangeMark value="1" />);
    rerender(<ChangeMark value="1" />);
    rerender(<ChangeMark value={null} />);
    rerender(<ChangeMark value="1" />);
    expect(mark(container)).toBeNull();
  });

  it('draws one decorative mark per change: a new element each time, and the same one when nothing changed', () => {
    const { container, rerender } = render(<ChangeMark value="1" />);
    rerender(<ChangeMark value="2" />);
    const first = mark(container);
    expect(first).toHaveAttribute('aria-hidden', 'true');
    rerender(<ChangeMark value="2" />);
    expect(mark(container)).toBe(first);
    rerender(<ChangeMark value="3" />);
    expect(mark(container)).not.toBe(first);
    expect(container.querySelectorAll('[data-change-mark]')).toHaveLength(1);
  });

  it('compares the next fresh value with the last fresh one while paused', () => {
    const { container, rerender } = render(<ChangeMark value="1" />);
    rerender(<ChangeMark value="9" paused />);
    expect(mark(container)).toBeNull();
    rerender(<ChangeMark value="1" />);
    expect(mark(container)).toBeNull();
    rerender(<ChangeMark value="2" />);
    expect(mark(container)).not.toBeNull();
  });
});

describe('where it is used', () => {
  it('StatusBadge: the words change at once on the same badge, with a mark beside them', () => {
    const { container, rerender } = render(<StatusBadge tone="menunggu" changeValue="OPEN">Terbuka</StatusBadge>);
    const badge = screen.getByText('Terbuka');
    expect(mark(container)).toBeNull();
    rerender(<StatusBadge tone="naik" changeValue="FILLED">Terisi</StatusBadge>);
    expect(screen.getByText('Terisi')).toBe(badge);
    expect(mark(container)).not.toBeNull();
  });

  it('QuoteSummary: a new price of the same symbol is marked; another symbol, or stale data, is not', () => {
    const { container, rerender } = render(<QuoteSummary symbol="BNSA" price="1000.00" />);
    rerender(<QuoteSummary symbol="BMDK" price="2000.00" />);
    expect(mark(container)).toBeNull();
    rerender(<QuoteSummary symbol="BMDK" price="2005.00" stale />);
    expect(mark(container)).toBeNull();
    rerender(<QuoteSummary symbol="BMDK" price="2010.00" />);
    expect(mark(container)).not.toBeNull();
    expect(screen.getByText('2.010,00')).toBeInTheDocument(); // the exact figure, at once
  });

  it('PendingDots are decorative', () => {
    const { container } = render(<PendingDots />);
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.firstChild).toHaveTextContent('');
  });
});
