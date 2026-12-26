import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Reads the real design tokens from index.css so that a palette change cannot silently break contrast.
const css = readFileSync('src/styles/index.css', 'utf8');
const DARK = /:root\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const LIGHT = css.replace(DARK, '');
const find = (text, name) => new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(text)?.[1];
/** A colour of a theme: the dark theme gives the values it changes, the rest come from @theme. */
const colour = (name, theme = 'light') => {
  const value = (theme === 'dark' ? find(DARK, name) : undefined) ?? find(LIGHT, name);
  if (!value) throw new Error(`token --color-${name} not found`);
  return value;
};

function luminance(hex) {
  const channel = (offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a, b, theme = 'light') {
  const [light, dark] = [luminance(colour(a, theme)), luminance(colour(b, theme))].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('design tokens come from FigCraft', () => {
  it.each([
    ['action', '#71dbd3'],
    ['primary', '#0b7a70'],
    ['ink', '#18222e'],
    ['bg', '#f3f5f7'],
    ['panel', '#ffffff'],
    ['sim', '#d6ec6a'],
    ['gain', '#1e7b4a'],
    ['loss', '#b42318'],
  ])('--color-%s is %s', (name, hex) => {
    expect(colour(name).toLowerCase()).toBe(hex);
  });

  it('does not use the teal #006885 that the FE guide proposed (decision A)', () => {
    expect(css.toLowerCase()).not.toContain('#006885');
  });

  it('uses Verdana', () => {
    expect(css).toMatch(/--font-sans:\s*Verdana, Geneva, sans-serif/);
  });
});

describe.each(['light', 'dark'])('%s theme: text contrast is at least 4.5:1 (WCAG 1.4.3)', (theme) => {
  it.each([
    ['ink', 'panel'],
    ['ink', 'bg'],
    ['ink-2', 'panel'],
    ['ink-2', 'bg'],
    ['ink-3', 'panel'],
    ['ink-3', 'bg'],
    ['on-bright', 'action'], // the mint stays in both themes, and so does the text on it
    ['on-bright', 'action-hover'],
    ['ink-2', 'action-disabled'],
    ['on-bright', 'sim'],
    ['gain', 'panel'],
    ['gain', 'gain-soft'],
    ['loss', 'panel'],
    ['loss', 'loss-soft'],
    ['warning', 'warning-soft'],
    ['warning', 'panel'], // "Data lama" in the Pantauan strip and the market table (Batch 10d)
    ['primary-ink', 'primary-soft'],
    ['proposal', 'proposal-soft'],
    ['ink-2', 'disabled'],
    ['ink-3', 'disabled'],
    ['on-deep', 'teal-deep'],
    ['on-deep', 'nav-active'], // also the hovered Staff primary button
    ['on-deep', 'danger'], // Staff destructive button (UX-1B.1)
    ['on-deep', 'danger-hover'],
    ['panel', 'ink'], // an inverted note (a tooltip, the saved note)
    ['panel', 'gain'], // the last price on the chart
    // Beranda (Batch 9a): text on the hero surface; other pairs used on cards
    ['ink', 'surface-lime'],
    ['ink-2', 'surface-lime'],
    ['ink', 'surface-sky'],
    ['ink-2', 'surface-sky'],
    ['ink', 'surface-peach'], // the order list hero (Batch 11a)
    ['ink-2', 'surface-peach'],
    ['orange-ink', 'panel'], // "Beli" in the order list
    ['primary-ink', 'panel'], // "Jual" in the order list
    ['orange-ink', 'primary-soft'], // a hovered row
    ['primary-ink', 'primary-soft'],
    ['orange-ink', 'orange-soft'],
    ['ink', 'pillar-invest'],
    ['ink', 'pillar-learn'],
    ['ink', 'pillar-connect'],
    ['gain', 'gain-soft'],
    ['primary-ink', 'panel'],
  ])('%s on %s', (foreground, background) => {
    expect(contrast(foreground, background, theme)).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(['light', 'dark'])('%s theme: component boundaries, icons and focus indicators are at least 3:1 (WCAG 1.4.11)', (theme) => {
  it.each([
    ['ink-3', 'panel'], // input border on a card
    ['ink-3', 'bg'], // input border on the page, read-only border
    ['loss', 'panel'], // invalid border
    ['primary', 'panel'], // focus ring / focus border
    ['primary', 'bg'],
    ['panel', 'primary'], // the icon in a reaction mark
    ['panel', 'orange-strong'],
    ['on-deep', 'teal-deep'], // the light focus ring on the staff sidebar
  ])('%s against %s', (foreground, background) => {
    expect(contrast(foreground, background, theme)).toBeGreaterThanOrEqual(3);
  });

  it('documents the one pair that must NOT be used: ink-3 text on the simulation lime', () => {
    expect(contrast('ink-3', 'sim', theme)).toBeLessThan(4.5);
  });
});

describe('the dark theme', () => {
  it('keeps the BIONS accents: the mint, the simulation lime, the brand teal and orange, and the deep teal', () => {
    for (const name of ['action', 'sim', 'brand-teal', 'orange', 'teal-deep', 'nav-ink', 'nav-active', 'on-bright', 'on-deep']) expect(colour(name, 'dark'), name).toBe(colour(name));
  });

  it('gives every colour that text or a surface uses a value of its own', () => {
    for (const name of ['ink', 'ink-2', 'ink-3', 'bg', 'panel', 'line', 'primary', 'primary-soft', 'gain-soft', 'loss-soft', 'warning-soft', 'proposal-soft', 'orange-soft', 'surface-lime', 'surface-peach', 'surface-sky', 'pillar-invest']) {
      expect(find(DARK, name), name).toBeDefined();
    }
  });
});
