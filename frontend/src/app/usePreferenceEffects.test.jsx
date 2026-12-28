import { act, fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePreferencesStore } from '../stores/usePreferencesStore.js';
import { chooseLanguage, resolveTheme, usePreferenceEffects } from './usePreferenceEffects.js';

const html = document.documentElement;

function fakeDevice(dark) {
  const listeners = new Set();
  const query = { matches: dark, addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) };
  vi.stubGlobal('matchMedia', vi.fn(() => query));
  return {
    turn(next) {
      query.matches = next;
      for (const fn of listeners) fn({ matches: next });
    },
    listeners,
  };
}

describe('usePreferenceEffects', () => {
  it('puts the chosen theme and language on <html>, and changes them at once', () => {
    renderHook(() => usePreferenceEffects());
    expect(html.dataset.theme).toBe('light');
    expect(html.lang).toBe('id');
    act(() => usePreferencesStore.getState().setPreferences({ theme: 'dark', language: 'en' }));
    expect(html.dataset.theme).toBe('dark');
    expect(html.lang).toBe('en');
  });

  it('"Perangkat" follows the device, also when the device changes, and stops listening when it is gone', () => {
    const device = fakeDevice(true);
    usePreferencesStore.getState().setPreferences({ theme: 'system' });
    const { unmount } = renderHook(() => usePreferenceEffects());
    expect(html.dataset.theme).toBe('dark');
    act(() => device.turn(false));
    expect(html.dataset.theme).toBe('light');
    unmount();
    expect(device.listeners.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it('a theme that was chosen opens from the press; not on the first paint, not when the device changed it, not with reduced motion', () => {
    const device = fakeDevice(true); // every media query answers this, so also "no-preference"
    document.startViewTransition = vi.fn((paint) => paint());
    try {
      usePreferencesStore.getState().setPreferences({ theme: 'light' });
      fireEvent.pointerDown(document.body, { clientX: 40, clientY: 30 });
      const { unmount } = renderHook(() => usePreferenceEffects());
      expect(document.startViewTransition).not.toHaveBeenCalled();

      act(() => usePreferencesStore.getState().setPreferences({ theme: 'dark' }));
      expect(document.startViewTransition).toHaveBeenCalledTimes(1);
      expect(html.dataset.theme).toBe('dark');
      expect(html.style.getPropertyValue('--mo-x')).toBe('40px');

      act(() => device.turn(false)); // now it answers no
      act(() => usePreferencesStore.getState().setPreferences({ theme: 'light' }));
      expect(document.startViewTransition).toHaveBeenCalledTimes(1);
      expect(html.dataset.theme).toBe('light');
      unmount();
    } finally {
      delete document.startViewTransition;
      vi.unstubAllGlobals();
    }
  });

  it('a language that was chosen fades in; with reduced motion, or in a browser that can not do it, it is there at once', () => {
    const device = fakeDevice(true);
    renderHook(() => usePreferenceEffects());
    act(() => chooseLanguage('en'));
    expect(html.lang).toBe('en');
    document.startViewTransition = vi.fn((paint) => paint());
    try {
      act(() => chooseLanguage('id'));
      expect(document.startViewTransition).toHaveBeenCalledTimes(1);
      expect(html.dataset.blend).toBe('words');
      expect(html.lang).toBe('id');

      act(() => device.turn(false));
      act(() => chooseLanguage('en'));
      expect(document.startViewTransition).toHaveBeenCalledTimes(1);
      expect(html.lang).toBe('en');
    } finally {
      delete document.startViewTransition;
      vi.unstubAllGlobals();
    }
  });

  it('resolveTheme: a choice of its own wins over the device', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
  });
});
