import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../atoms/Button.jsx';
import { QuoteSummary } from './QuoteSummary.jsx';
import { StatusBadge } from '../atoms/StatusBadge.jsx';

afterEach(() => {
  vi.useRealTimers();
});

// "now" is injected so the caption never depends on the day the tests run.
const SAME_DAY = '2026-12-10T10:00:00Z'; // 17.00 WIB on 10 Des 2026

const BASE = {
  symbol: 'BNSA',
  name: 'PT Bank Nusa Sentosa Tbk (SIM)',
  price: '5500.00',
  change: { amount: '150.00', percent: '+2,80%' },
  asOf: '2026-12-10T07:05:00Z',
  caption: 'dari penutupan kemarin, harga sintetis',
  now: SAME_DAY,
};

describe('QuoteSummary', () => {
  it('shows the instrument, the price without a currency symbol, and the change', () => {
    render(<QuoteSummary {...BASE} />);
    const card = screen.getByRole('region', { name: 'Kutipan BNSA' });
    expect(within(card).getByText('BNSA')).toBeInTheDocument();
    expect(within(card).getByText('PT Bank Nusa Sentosa Tbk (SIM)')).toBeInTheDocument();
    expect(within(card).getByText('5.500,00')).toBeInTheDocument();
    expect(within(card).getByText('+150,00')).toBeInTheDocument();
    expect(within(card).getByText(/naik/)).toHaveClass('sr-only');
    expect(within(card).getByText('(+2,80%)')).toBeInTheDocument();
    expect(card).not.toHaveTextContent('Rp');
  });

  it('shows the logo of the company', () => {
    const { container } = render(<QuoteSummary {...BASE} />);
    expect(container.querySelector('img[data-logo="BNSA"]')).toBeInTheDocument();
  });

  it('colours the percentage with the direction of the change', () => {
    const { rerender } = render(<QuoteSummary {...BASE} />);
    expect(screen.getByText('(+2,80%)').parentElement).toHaveClass('text-gain');
    rerender(<QuoteSummary {...BASE} change={{ amount: '-15.00', percent: '\u22121,20%' }} />);
    expect(screen.getByText('(\u22121,20%)').parentElement).toHaveClass('text-loss');
  });

  describe('as-of caption', () => {
    it('shows the time only when the price is from today (Jakarta)', () => {
      render(<QuoteSummary {...BASE} />);
      expect(screen.getByText('14.05 WIB')).toBeInTheDocument();
      expect(screen.getByText(/dari penutupan kemarin/)).toBeInTheDocument();
      expect(screen.queryByText(/Des 2026/)).not.toBeInTheDocument();
    });

    it('shows date and time when the price is from an earlier day', () => {
      render(<QuoteSummary {...BASE} now="2026-12-11T01:00:00Z" />); // 08.00 WIB on 11 Des
      expect(screen.getByText('10 Des 2026, 14.05 WIB')).toBeInTheDocument();
    });

    it('shows date and time when the price is older by several days', () => {
      render(<QuoteSummary {...BASE} now="2026-12-24T03:00:00Z" />);
      expect(screen.getByText('10 Des 2026, 14.05 WIB')).toBeInTheDocument();
    });

    it('decides "today" by the Jakarta calendar, not the UTC one', () => {
      // asOf 23.59 WIB on 10 Des; now 00.01 WIB on 11 Des. Same UTC day, different Jakarta day.
      const { rerender } = render(<QuoteSummary {...BASE} asOf="2026-12-10T16:59:00Z" now="2026-12-10T17:01:00Z" />);
      expect(screen.getByText('10 Des 2026, 23.59 WIB')).toBeInTheDocument();
      // asOf 03.00 WIB on 11 Des (20.00 UTC on 10 Des); now 08.00 WIB on 11 Des. Same Jakarta day.
      rerender(<QuoteSummary {...BASE} asOf="2026-12-10T20:00:00Z" now="2026-12-11T01:00:00Z" />);
      expect(screen.getByText('03.00 WIB')).toBeInTheDocument();
    });

    it('accepts a Date for now', () => {
      render(<QuoteSummary {...BASE} now={new Date('2026-12-10T12:00:00Z')} />);
      expect(screen.getByText('14.05 WIB')).toBeInTheDocument();
    });

    it('without a now prop it uses the clock at the first render', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
      render(<QuoteSummary {...BASE} now={undefined} />);
      expect(screen.getByText('14.05 WIB')).toBeInTheDocument();
    });

    it('does not change the source timestamp: it stays in dateTime', () => {
      render(<QuoteSummary {...BASE} now="2026-12-11T01:00:00Z" />);
      expect(screen.getByText('10 Des 2026, 14.05 WIB')).toHaveAttribute('datetime', '2026-12-10T07:05:00Z');
    });

    it('reports an invalid as-of value instead of showing a made-up time', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      render(<QuoteSummary {...BASE} asOf="kemarin" />);
      expect(screen.getByText('Waktu tidak valid')).toBeInTheDocument();
    });

    it('shows no time when the as-of value is missing but keeps the caption', () => {
      render(<QuoteSummary {...BASE} asOf={null} />);
      expect(screen.getByText(/dari penutupan kemarin/)).toHaveTextContent('Belum tersedia');
    });
  });

  it('shows a negative change with the minus sign and a "turun" cue', () => {
    render(<QuoteSummary {...BASE} change={{ amount: '-15.00', percent: '\u22121,20%' }} />);
    expect(screen.getByText('\u221215,00')).toBeInTheDocument();
    expect(screen.getByText(/turun/)).toHaveClass('sr-only');
  });

  it('never turns a missing price into zero', () => {
    render(<QuoteSummary {...BASE} price={null} />);
    expect(screen.getByText('Belum tersedia')).toBeInTheDocument();
    expect(screen.queryByText('0,00')).not.toBeInTheDocument();
  });

  it('says so when the change is unavailable', () => {
    render(<QuoteSummary {...BASE} change={null} />);
    expect(screen.getByText('Perubahan belum tersedia')).toBeInTheDocument();
  });

  it('does not invent a percentage', () => {
    render(<QuoteSummary {...BASE} change={{ amount: '150.00', percent: null }} />);
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('renders status and actions slots', () => {
    render(
      <QuoteSummary
        {...BASE}
        status={<StatusBadge tone="aktif">Sesi simulasi buka</StatusBadge>}
        actions={<Button variant="secondary">Hapus dari pantauan</Button>}
      />,
    );
    expect(screen.getByText('Sesi simulasi buka')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus dari pantauan' })).toBeInTheDocument();
  });

  it('warns when the data may be stale', () => {
    render(<QuoteSummary {...BASE} stale />);
    expect(screen.getByRole('note')).toHaveTextContent('Data mungkin sudah berubah');
  });

  it('shows a loading state instead of values', () => {
    render(<QuoteSummary {...BASE} loading />);
    expect(screen.getByRole('status')).toHaveTextContent('Memuat harga…');
    expect(screen.queryByText('5.500,00')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Kutipan BNSA' })).toHaveAttribute('aria-busy', 'true');
  });

  it('shows no time caption when neither caption nor time is given', () => {
    render(<QuoteSummary {...BASE} caption={undefined} asOf={undefined} />);
    expect(screen.queryByText(/WIB/)).not.toBeInTheDocument();
  });
});
