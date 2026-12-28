import { useEffect, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { pressPoint } from '../hooks/pressPoint.js';
import { usePreferencesStore } from '../stores/usePreferencesStore.js';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const darkQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null);

/** The theme that is drawn: 'system' follows the device, and changes with it. */
export function resolveTheme(theme, deviceIsDark) {
  if (theme === 'system') return deviceIsDark ? 'dark' : 'light';
  return theme;
}

/** The browser can draw the change as a passage from the old picture of the page to the new one, and the user allows motion. */
const canBlend = () => Boolean(document.startViewTransition) && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;

/** The new theme opens as a circle from the place where it was chosen (motion.css, mo-open); at once on the first paint, when the device changed it, with reduced motion and in a browser that can not do it. */
function paintTheme(theme) {
  const html = document.documentElement;
  const paint = () => { html.dataset.theme = theme; };
  const from = pressPoint();
  const still = !html.dataset.theme || html.dataset.theme === theme || from === null || !canBlend();
  if (still) {
    paint();
    return;
  }
  html.dataset.blend = 'theme';
  html.style.setProperty('--mo-x', `${from.x}px`);
  html.style.setProperty('--mo-y', `${from.y}px`);
  document.startViewTransition(paint);
}

/** Chooses the language of the screens: its words fade in while the old ones fade out, and what is the same in both does not blink (motion.css, data-blend). */
export function chooseLanguage(language) {
  const choose = () => usePreferencesStore.getState().setPreferences({ language });
  if (!canBlend()) {
    choose();
    return;
  }
  document.documentElement.dataset.blend = 'words';
  document.startViewTransition(() => flushSync(choose)); // the new words must be on the page when the browser takes its second picture
}

/**
 * Puts the chosen theme and language on <html>: `data-theme` picks the colours (src/styles/index.css), `lang` tells the
 * browser and screen readers which language the page is in. Before the first paint, so a dark page never flashes light.
 * Called once, by AppProviders.
 */
export function usePreferenceEffects() {
  const theme = usePreferencesStore((state) => state.theme);
  const language = usePreferencesStore((state) => state.language);
  const [deviceIsDark, setDeviceIsDark] = useState(() => darkQuery()?.matches ?? false);

  useEffect(() => {
    const query = darkQuery();
    if (!query) return undefined;
    const onChange = (event) => setDeviceIsDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const drawn = resolveTheme(theme, deviceIsDark);
  useLayoutEffect(() => {
    paintTheme(drawn);
  }, [drawn]);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
}
