// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LotBar } from './LotBar.jsx';

const widths = (bar) => [...bar.children].map((block) => block.firstChild?.style.width ?? '0');

describe('LotBar', () => {
  it.each([
    ['2 of 5 lots', { filled: 200, total: 500, lotSize: 100 }, ['100%', '100%', '0', '0', '0']],
    ['nothing filled', { filled: 0, total: 200, lotSize: 100 }, ['0', '0']],
    ['a lot filled in part', { filled: 150, total: 200, lotSize: 100 }, ['100%', '50%']],
    ['too many lots to count', { filled: 1100, total: 2200, lotSize: 100 }, ['50%']],
    ['lot size not known', { filled: 100, total: 400, lotSize: null }, ['25%']],
    ['not whole lots', { filled: 75, total: 150, lotSize: 100 }, ['50%']],
  ])('%s', (_, props, expected) => {
    render(<LotBar {...props} label="Terisi" />);
    expect(widths(screen.getByRole('progressbar', { name: 'Terisi' }))).toEqual(expected);
  });

  it('without a label it is decoration beside words', () => {
    const { container } = render(<LotBar filled={100} total={200} lotSize={100} />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  });
});
