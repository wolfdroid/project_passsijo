import { readdirSync, readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { instruments } from '../../mocks/data/instruments.js';
import { StockLogo } from './StockLogo.jsx';
import { STOCK_LOGOS } from './stockLogos.js';

describe('StockLogo', () => {
  it('has one safe SVG file for each listed company, and lists every company of the database seed, the trading history and the mock', () => {
    expect(readdirSync('public/assets/logos').sort()).toEqual(STOCK_LOGOS.map((code) => `${code.toLowerCase()}.svg`));
    for (const code of STOCK_LOGOS) expect(readFileSync(`public/assets/logos/${code.toLowerCase()}.svg`, 'utf8')).not.toMatch(/<script|href=|<text|on\w+=/);
    const seed = readFileSync('../database_template/db/02a-reference.sql', 'utf8');
    const seeded = [...seed.matchAll(/INSERT INTO bns_instrument \(.*?VALUES \(\d+, \d+, '([A-Z]+)'/g)].map((match) => match[1]);
    const history = readFileSync('../backend/scripts/seed-market-history.js', 'utf8');
    const added = [...history.matchAll(/\{ symbol: '([A-Z]+)', name: 'PT /g)].map((match) => match[1]);
    expect(added).toHaveLength(16);
    expect([...seeded, ...added].sort()).toEqual(STOCK_LOGOS);
    for (const { symbol } of instruments) expect(STOCK_LOGOS).toContain(symbol);
  });

  it('is decorative, and falls back to the first letter of a code without a logo', () => {
    const { container, rerender } = render(<StockLogo symbol="BNSA" />);
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
    expect(container.querySelector('img').getAttribute('src')).toMatch(/assets\/logos\/bnsa\.svg$/);
    rerender(<StockLogo symbol="XYZ" size="lg" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.firstChild).toHaveTextContent('X');
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  });
});
