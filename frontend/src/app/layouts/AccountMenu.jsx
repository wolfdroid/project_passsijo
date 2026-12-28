import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router';
import { ChoiceGroup, Icon } from '../../components/index.js';
import { ProfileCard } from '../../features/profile/ProfileCard.jsx';
import { ProfileLinkContext } from '../../features/profile/profileLinks.js';
import { useOwnProfile } from '../../features/profile/useOwnProfile.js';
import { LANGUAGE_NAMES, LANGUAGES, useT } from '../../i18n/index.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { chooseLanguage } from '../usePreferenceEffects.js';
import { ACCOUNT_MENU } from '../navigation.js';
import { SHELL_MESSAGES } from './messages.js';
import { UserAvatar } from './UserAvatar.jsx';
import { useExit } from './useExit.js';

const renderLink = (props) => <Link {...props} />;

/**
 * The avatar button of the customer header and the panel it opens (from the button, `mo-pop`): the profile card (features/profile: cover, name, numbers, sign-in data; read on the first opening, then read again
 * behind the card each time the panel opens, so it never shrinks to a placeholder and grows back), then the routes of FE guide §6 that the prototype
 * does not show in the main navigation (Pantauan, Dana virtual, Dokumen, Bantuan, Pengaturan).
 * Disclosure pattern: a button with aria-expanded; Escape and a click outside close it. "Keluar" (prototype s15, no confirmation step)
 * Under the links: the display settings, theme and language (stored in the preference store, drawn by src/app/usePreferenceEffects.js). They change the page at once, and the menu stays open.
 * asks the sign-out service (useExit.js); while it runs the menu stays open, and a failure before anything was sent is shown in the menu.
 */
export function AccountMenu() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const menuId = useId();
  const user = useAuthStore((state) => state.user);
  // Asked for on the first opening and kept while this session lasts (a new sign-in clears it): the card then opens at its full size with the last profile, which is read again behind it.
  const [asked, setAsked] = useState(false);
  const profile = useOwnProfile({ enabled: open || asked });
  const { pending, message, exit, clear } = useExit();
  const t = useT(SHELL_MESSAGES);
  const theme = usePreferencesStore((state) => state.theme);
  const language = usePreferencesStore((state) => state.language);
  const setPreferences = usePreferencesStore((state) => state.setPreferences);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (event.target === document.documentElement) return; // a press while a new theme or language comes in (motion.css) lands there
      if (containerRef.current && !containerRef.current.contains(event.target) && !pending) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !pending) {
        setOpen(false);
        clear();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, pending, clear]);

  return (
    <div ref={containerRef} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && !pending) setOpen(false); }} className="sm:relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t('accountMenu')}
        onClick={() => {
          if (open && pending) return;
          if (open) clear();
          else if (asked) profile.retry();
          else setAsked(true);
          setOpen((value) => !value);
        }}
        className="mo-control focus-ring inline-flex items-center rounded-pill"
      >
        <span className="mo-face"><UserAvatar /></span>
      </button>
      {open ? (
        <div id={menuId} className="mo-pop absolute inset-x-4 top-16 z-30 mt-2 overflow-hidden rounded-card border border-line bg-panel shadow-overlay sm:inset-x-auto sm:right-0 sm:top-full sm:w-88">
          <ProfileLinkContext.Provider value={renderLink}>
            <ProfileCard section={profile} user={user} onNavigate={() => setOpen(false)} />
          </ProfileLinkContext.Provider>
          <ul className="border-t border-line p-2">
            {ACCOUNT_MENU.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `mo-control mo-tint focus-ring flex min-h-11 items-center gap-3 rounded-sm px-3 text-body text-ink hover:bg-bg ${isActive ? 'font-bold' : ''}`
                  }
                >
                  <span className="mo-icon"><Icon name={item.icon} size={20} /></span>
                  {t(item.labelKey)}
                </NavLink>
              </li>
            ))}
          </ul>
          <section aria-labelledby={`${menuId}-display`} className="flex flex-col gap-3 border-t border-line px-3 pb-3 pt-2">
            <h2 id={`${menuId}-display`} className="text-label font-bold text-ink">{t('display')}</h2>
            <ChoiceGroup
              legend={t('theme')}
              value={theme}
              onChange={(value) => setPreferences({ theme: value })}
              options={['light', 'dark', 'system'].map((value) => ({ value, label: t(`theme.${value}`) }))}
            />
            <ChoiceGroup
              legend={t('language')}
              value={language}
              onChange={chooseLanguage}
              options={LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value], lang: value }))}
            />
          </section>
          <div className="border-t border-line p-2">
            <button
              type="button"
              aria-busy={pending ? 'true' : undefined}
              aria-disabled={pending ? 'true' : undefined}
              onClick={exit}
              className="mo-control mo-tint focus-ring flex min-h-11 w-full items-center gap-3 rounded-sm px-3 text-left text-body text-ink hover:bg-bg aria-disabled:cursor-wait aria-disabled:text-ink-3"
            >
              <span className="mo-icon"><Icon name="logout" size={20} /></span>
              {pending ? t('exiting') : t('exit')}
            </button>
            {message ? <p role="alert" className="px-3 py-2 text-label text-loss">{message}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
