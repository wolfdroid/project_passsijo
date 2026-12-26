# Language (Indonesian | English)

The screens are in Indonesian by default. A customer picks English in the account menu ("Tampilan" → "Bahasa"), or with the ID | EN switch on the sign-in pages (`src/app/layouts/PublicLayout.jsx`). The choice is stored in the preference store (`language`), and `<html lang>` follows it (`src/app/usePreferenceEffects.js`).

## A new page

1. Put the words in a `messages.js` next to the page, both languages, the same keys:

   ```js
   import { defineMessages } from '../../i18n/index.js';

   export const WATCHLIST_MESSAGES = defineMessages({
     id: { title: 'Pantauan', count: '{count} saham', empty: 'Belum ada saham di daftar ini.' },
     en: { title: 'Watchlists', count: ({ count }) => `${count} ${count === 1 ? 'stock' : 'stocks'}`, empty: 'No stocks on this list yet.' },
   });
   ```

2. Ask for them by key:

   ```jsx
   const t = useT(WATCHLIST_MESSAGES);
   <h1>{t('title')}</h1>
   <p>{t('count', { count: list.length })}</p>
   ```

3. Numbers and dates: `const { numberLocale } = useLocale();` and `new Intl.NumberFormat(numberLocale)`. Don't write `'id-ID'`.

A sentence has `{name}` gaps, or it is a function of the values when its words change with them (an English plural).

## What the tests check

- `rawText.test.js`: a `.jsx` file writes no words itself. That covers JSX text and the props a person reads or hears (`aria-label`, `title`, `placeholder`, `alt`, `label`, `description`, `data-tip`, `…Label`, `…Title`). A new page that does fails the test.
- `messages.test.js`: every `messages.js` has the same keys and the same `{gaps}` in both languages, and no empty sentence.
- An unknown key throws, so a test that draws the page finds it.

## Moving an older page over

The pages written before this were listed in `legacyText.js`. Since 2026-12-18 every customer page is moved over. On 2026-12-21 PR #28 brought in the staff console, written in Indonesian only; its screens went on the list (the one exception to "a new screen is never added"), and the customer pages of that PR were moved over when it was merged. With the redesign of PR #42 the menu, the header and the page titles of the staff console are in both languages (app/layouts/messages.js); what its pages say is still on the list. The list only gets shorter from here.

To move one over:
1. Move its words to a `messages.js` and write the English.
2. Replace the words with `t(key)`.
3. Take the file off the list. The test says when a listed file no longer writes words itself.

Its tests can stay in Indonesian, because Indonesian is the default.

Moved over, from first to last:
- The customer frame (`src/app/layouts`: header, main navigation, account menu, footer).
- The mode switch, the simulation strip, Timestamp and the "(wajib)" of FormField (`src/components/messages.js`). Dates follow the language: `10 Dec 2026, 14:06 WIB` in English.
- The community (`src/features/community/messages.js`): the feed, writing a post or a reply, the post popup, the edit popup and the page of a post, with what `communityModel.js` says.
- A post wherever it stands (`src/features/profile/postMessages.js`): the card, its "…" list, its picture, a page of posts, the report dialog, and the post words of `profileModel.js` (`badgeWord`, `describeStatus`, `describeReadError`, `describeWriteError`, `formatCount`, `dayOf`).
- What the post contract says before a post is sent (`src/utils/postContractMessages.js`).
- The shared states (loading, error, stale, crash, quote), the app frame and its pages (`src/app/layouts/messages.js`, placeholder pages included: their titles are `placeholder.*` there), and the sign-in and device-check pages (`src/features/auth/messages.js`, with `src/services/authErrorMessages.js` and `src/utils/sessionNoticeMessages.js`).
- Market, Home, Portfolio, Orders, the order ticket, cancelling an order, a new run and the rest of the profile, each with a `messages.js` in its folder. The profile form checks are in `src/utils/profileInputMessages.js`. The demo notice drawn outside React follows the language too (`src/mocks/demoBannerMessages.js`).
- `englishScreens.test.jsx` draws every state of the ticket result, the cancel and new-run panels and the profile in English, and finds no Indonesian word.

## Numbers on the trading screens

Prices, amounts, volumes, lots and index levels on Market, Home, Portfolio, Orders and the order ticket keep the Indonesian style (`5.500,50`) in both languages. They are what a customer types into the order ticket, which reads that style only (`parseMoneyInput`), so the screen and the field never disagree. Counts in the community and on profiles follow the language (`1,200` in English).

Names that come from the server (stocks, indices, accounts) and what people wrote (posts, research titles) are data: they are shown as received, in whatever language they were written. The mock data is Indonesian.

A model or contract takes the language as its last argument (Indonesian when it is left out) and imports from `src/i18n/translate.js`, which has no React and no store, so the mock API can use it too. Where a folder has more than one word list, the second is `<name>Messages.js`; `messages.test.js` checks those too.

## Not done yet

- The backend keeps the same choice as `languageCode` in `/me/preferences`, and uses it for e-mails and PDFs. The screen choice is not sent there yet.
- Text that models and hooks build in plain JavaScript is not checked by `rawText.test.js`; `englishScreens.test.jsx` and the browser check covered it this time. The message inside an `AppError` (services) stays Indonesian: no screen shows it, each screen says the error in its own words.
- The mock API answers in Indonesian. The screens do not show its words.
- The English screens are not designed in FigCraft yet.
