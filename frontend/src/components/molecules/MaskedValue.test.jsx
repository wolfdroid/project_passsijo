// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaskedValue } from './MaskedValue.jsx';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MaskedValue', () => {
  it('starts masked, and the full value is not in the page', () => {
    const { container } = render(<MaskedValue value="raka.demo@example.test" kind="email" label="Email" />);
    expect(screen.getByText('r***@e***.test')).toBeInTheDocument();
    expect(container).not.toHaveTextContent('raka.demo@example.test');
    expect(screen.getByRole('button', { name: 'Tampilkan Email' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows the value on request and hides it again', async () => {
    render(<MaskedValue value="raka_demo" kind="username" label="Nama pengguna" />);
    expect(screen.getByText('ra***o')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan Nama pengguna' }));
    expect(screen.getByText('raka_demo')).toBeInTheDocument();
    const hide = screen.getByRole('button', { name: 'Sembunyikan Nama pengguna' });
    expect(hide).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(hide);
    expect(screen.getByText('ra***o')).toBeInTheDocument();
  });

  it('is masked again when it is drawn again (nothing is remembered)', async () => {
    const { unmount } = render(<MaskedValue value="raka_demo" kind="username" label="Nama pengguna" />);
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan Nama pengguna' }));
    unmount();
    render(<MaskedValue value="raka_demo" kind="username" label="Nama pengguna" />);
    expect(screen.getByText('ra***o')).toBeInTheDocument();
  });

  it('is masked again by itself after 30 seconds', () => {
    vi.useFakeTimers();
    render(<MaskedValue value="raka_demo" kind="username" label="Nama pengguna" />);
    fireEvent.click(screen.getByRole('button'));
    act(() => vi.advanceTimersByTime(29_999));
    expect(screen.getByText('raka_demo')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText('raka_demo')).toBeNull();
    expect(screen.getByRole('button', { name: 'Tampilkan Nama pengguna' })).toBeInTheDocument();
  });

  it('is masked again when the tab is left', () => {
    render(<MaskedValue value="raka_demo" kind="username" label="Nama pengguna" />);
    fireEvent.click(screen.getByRole('button'));
    fireEvent(document, new Event('visibilitychange')); // still visible: nothing changes
    expect(screen.getByText('raka_demo')).toBeInTheDocument();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByText('raka_demo')).toBeNull();
  });

  it('starts masked for another value: one person shown does not show the next', () => {
    const { rerender } = render(<MaskedValue value="raka_demo" kind="username" label="Nama pengguna" />);
    fireEvent.click(screen.getByRole('button'));
    rerender(<MaskedValue value="dimas_putra" kind="username" label="Nama pengguna" />);
    expect(screen.queryByText('dimas_putra')).toBeNull();
    expect(screen.getByText('di***a')).toBeInTheDocument();
  });

  it('with onReveal it draws the masked value as it came, asks once per press for the full one, and hides it again after 30 seconds', async () => {
    vi.useFakeTimers();
    let answer;
    const onReveal = vi.fn(() => new Promise((resolve) => { answer = resolve; }));
    render(<MaskedValue value="a***" label="nama nasabah" onReveal={onReveal} />);
    expect(screen.getByText('a***')).toBeInTheDocument(); // not masked a second time
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('button'));
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true');
    await act(async () => answer('ani'));
    expect(screen.getByText('ani')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(30_000));
    expect(screen.queryByText('ani')).toBeNull();
    fireEvent.click(screen.getByRole('button'));
    expect(onReveal).toHaveBeenCalledTimes(2); // the full value was not kept
  });

  it('says so when the server does not give the full value, and can be asked again', async () => {
    const onReveal = vi.fn().mockRejectedValueOnce(new Error('403')).mockResolvedValueOnce('raka_demo');
    render(<MaskedValue value="ra***o" label="nama nasabah" onReveal={onReveal} />);
    await userEvent.click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Belum bisa ditampilkan. Coba lagi.');
    expect(screen.getByText('ra***o')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button'));
    expect(await screen.findByText('raka_demo')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has a button large enough to touch (44 px)', () => {
    render(<MaskedValue value="raka_demo" kind="username" label="Nama pengguna" />);
    expect(screen.getByRole('button').className).toMatch(/\bsize-11\b/);
  });
});
