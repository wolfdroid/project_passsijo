# BIONS web motion and theme guide

**An Atomic Design companion to [BIONS Frontend Developer Guide v1.4](https://chatgpt.com/library?file_id=libfile_cedb8b8181f08191b1dd45ee03efbf5d&account_id=personal)**  
Web edition 1.2 · 17 December 2026 · React + JavaScript · Tailwind CSS v4 · React Router · Recharts

A trader opens a stock, checks the price and reviews an order. The **button** responds to the press, the **review panel** moves into place, and the **price** stays still. The reader can see what changed and still compare the figures.

> **Changed on 27 December 2026, at the owner's request.** Where this note and the text below differ, this note and `frontend/src/styles/motion.css` win.
>
> - Dialogs, menus and detail pages grow from the point that was pressed (`src/hooks/pressPoint.js`). A page opened without a press grows from its centre.
> - Buttons shrink to .94 while pressed and spring back.
> - A theme change opens as a circle from the switch.
> - A language change fades the new words in over the old ones; what is the same in both languages does not blink (2026-12-28).
> - Placeholders fade out over the content that replaces them, also when the answer is empty.
> - Risk questions slide in from the right going forward and from the left going back.
>
> Unchanged: amounts, prices and errors switch at once. Closing a dialog is immediate, and nothing celebrates a trade.

Use this guide to choose an effect, decide which component controls it and test how it behaves when a request fails. The timings are proposed design values for BIONS. The course and CP3 do not prescribe these millisecond values.

[Themes and charts](#7-apply-the-figcraft-themes) · [Start here](#1-start-with-six-interactions) · [Timing](#2-use-one-timing-scale) · [64 patterns](#3-choose-a-pattern-by-component) · [Order flow](#4-compose-the-order-flow) · [Implementation](#5-implement-the-shared-patterns) · [Checks](#6-test-the-experience)

## 1. Start with six interactions

| Build first | What the user experiences | Patterns |
| --- | --- | --- |
| Button feedback | The label compresses slightly while pressed. The button stays easy to hit. | A01–A03 |
| Field validation | A short message appears by the field. The user keeps their cursor and can correct the value. | A04, M01 |
| Quote changes | The new price appears at once. A small mark beside it fades away. | A06–A07, M03 |
| Order review | One panel opens. The values inside stay still so the user can compare them. | O01–O02, L05 |
| Loading and retry | A reserved area changes from a placeholder to the result. A failed refresh can keep clearly labelled data for the same account. | A08, O09, P03 |
| Navigation | The selected link changes, the header stays put and only the new content enters. | L01–L03, P02 |

**Try the examples.** Open `BIONS-Motion-Preview.html` in a browser. Start with **Charts** and choose **System**, **Light** or **Dark** in the header. The preview includes the theme CSS. Use `BIONS-Theme.css` separately in the React project as shown in section 7. Choose a demo and try the interaction shown on the right or below the example. Turn on **Reduce motion** to see the same state changes without movement. The preview uses synthetic local data and shares the CSS in section 5. It does not connect to a trading account.

| Preview tab | Try this | Look for |
| --- | --- | --- |
| Charts | Switch between 7D, 14D and 30D. Inspect a date, change theme and select **View table** or **Export CSV**. | The chart, amounts and asset mix stay synchronized. |
| Splash | Select **Replay splash**. Try **Skip intro** during the next run. | Three bars rise once. Skipping hides the artwork while the session check continues. |
| Hover | Hover, focus with Tab or use **Preview hover**. Activate the quote card. | The surface lifts, the link draws an underline and the arrow moves. Clicking or tapping opens details. |
| Loading | Compare **Fast**, **Slow**, **Error** and **Refresh**. | The placeholders stop moving on a long wait. Refresh keeps the same watchlist in place. |
| Atoms | Hold **Watchlist**, release, then select **Update quote**. | The button stays in place. A fine line fades next to the new price. |
| Molecules | Open a row, type **XYZ**, then clear the field. | The chevron turns. Clearing puts the cursor back in the field. |
| Organisms | Choose **Timeout**, review and confirm. Select **Check original status**. | The same simulated order resolves. Acceptance is distinct from a fill. |
| Templates | Open **Orders**, then filter to **RAYA**. | The underline moves. Closing the filter returns focus to its button. |
| Pages | Choose **Failed refresh**, run it and retry. | The last known values remain labelled. A successful retry clears the warning. |

### Three effects to build next

**Hover and focus.** Place the quote and its details link inside one button that spans the card. Hover gives a hint about the action. Reserve room for the optional details below the card. Keep the outer button still so a pointer near the edge cannot repeatedly enter and leave as the card moves. Let the inner surface rise 3 px and tint its border. Start the underline and arrow together. Return along the same path when the pointer leaves. Keep the price, the direction and the action readable throughout. Use a link instead of a button when the destination is another route.

**Splash screen.** On a cold launch, the public layout can show a short brand sequence while the initial session check is pending. Keep the simulation label above it. Three decorative bars appear above the text in the preview. Use the approved logo file unchanged when available. Skip the sequence on Back, normal page changes, token refresh and account switches.

| Time after launch | What the visitor sees if the session is still pending |
| --- | --- |
| 0 ms | The brand name, simulation label, status text and skip action are readable. Start the real check immediately. |
| 0, 60 and 120 ms | Each decorative bar moves 4 px sideways and 8 px up over 320 ms. The last piece finishes at 440 ms. |
| 0–720 ms | A fine orbit turns once through 38 degrees and settles. The text stays still. |
| After 720 ms | Keep the static mark and a clear status message. Provide recovery if the check fails. Avoid repeating the intro. |
| At any time | If the session resolves, replace the splash immediately with the permitted destination. A signed-out visitor sees sign-in. An error leads to retry. Skipping the intro hides the ornament and keeps the check running. |

**Loading screen.** A skeleton is a set of neutral shapes that reserve space for the content. Match the real icon, label and amount columns. Keep the heading, filters and navigation usable. A shimmer is a narrow band of light that passes over the shapes. Draw it only when the first read takes long enough to see it. Avoid inventing a completion percentage.

| Preview scenario | Simulated wait | What the implementation should do |
| --- | ---: | --- |
| Fast | 65 ms | Display the result immediately. The light has a 160 ms start delay so it never flashes on this request. |
| Normal | 1.9 s | Show a loading label and reserved rows. Stop the effect as soon as data arrives. Reveal the rows as one group. |
| Slow | 5.2 s | After two 1.1 s passes, leave the shapes still. Keep the loading message until the operation finishes. |
| Error | 1.55 s | Replace the placeholders with an explanation and retry. A retry in the preview simulates a successful request. |
| Refresh | 2 s | Keep the same authorized watchlist with its timestamp. A thin moving line indicates activity. Preserve the old timestamp if the refresh fails. |

These times let a designer reproduce the examples. The real app uses session and request state. Never add a minimum wait to finish a transition. An account change clears the previous watchlist even if the new request has barely started.

### Let one component lead

- **Atoms** are small controls and labels. They respond to focus, a press or a change in value.
- **Molecules** group atoms into a complete control or row. They own the relationship between a field and its error, or a price and its change indicator.
- **Organisms** own a whole task, such as reviewing an order or loading a table.
- **Templates** correspond to `PublicLayout`, `CustomerLayout` and `StaffLayout` in the frontend guide. They keep navigation, landmarks and the simulation label in place.
- **Pages** decide when a new screen may appear. Data refreshes and URL filters should leave the current screen mounted.

When the order review opens, animate the panel once. Leave the title, fields, badge and buttons in their final positions. If a user presses a button inside the panel, that button can still respond independently.

### Keep these changes immediate

1. Show the simulation label **Simulasi — menggunakan uang virtual** at all times, including during loading, errors and modal review.
2. Display the latest verified value directly. Avoid counting through intermediate prices, balances, fees, share counts or returns. Use the exact-money formatter from section 11 of the main guide.
3. On masking, sign-out, permission loss or account/run change, remove sensitive text immediately. Clear any corresponding tooltip, chart label, live message or overlay. Never fade out the previous user’s content.
4. Keep focus rings, error text, disabled states and pending labels visible from the first frame. An animation may decorate a state. It must never authorize an action or delay it.
5. Keep Verdana, the FigCraft colour roles in section 7, and tabular numerals. Show direction through words, signs or icons as well as colour. Reserve red and gain green for their documented meanings.

## 2. Use one timing scale

A **transition** smoothly changes a property between two states, such as a chevron rotating when a disclosure opens. A **keyframe animation** runs a defined sequence, such as a one-time highlight. An **easing curve** controls how speed changes during that time.

| Name | Duration | Best use | Example |
| --- | ---: | --- | --- |
| Instant | 0 ms | Critical information and state | Hide balance, display new amount, clear a private panel |
| Press | 90 ms | Direct physical feedback | Label scales from 1 to 0.98 while held |
| Fast | 140 ms | Small changes | Hover tint, error-border emphasis, short decorative exit |
| Enter | 180 ms | A small group or indicator | Reveal a field hint or turn a chevron |
| Panel | 240 ms | A larger surface | Order review or filter sheet |
| Accent | 360 ms | One fading trace | Small mark beside a newly confirmed status |

Use `--mo-out` for arrival and fading accents. Its quick start makes the response feel immediate. Use `--mo-both` for changes that can reverse, such as an expand/collapse icon. The exact curves are in section 5. For most controls, start with **no delay**. A page can use 6 px of travel, a sheet 12 px, and an icon 1–3 px. These are maximum starting distances for the examples.

The splash and pending indicators have separate limits. Their timing never controls navigation or data. See the first three examples in section 1.

If the user reverses a control halfway through, let CSS transition from its current position. A new action replaces the old decorative effect. Do not queue effects for later. For lists, reveal one group together. Avoid making the last row wait for every earlier row.

**Reduced motion is the baseline.** All patterns below have an instant alternative. Keep the final icon, label, role, focus and selected state. Remove travel, scaling, rotation transitions, shimmer, pulsing, smooth scrolling and timed entrance effects. A chevron can still point up instantly. A pending request still says “Mengirim…” even when the spinner is static. An app setting may reduce motion further and must respect the operating system preference.

## 3. Choose a pattern by component

The IDs are local to this guide. Each row describes a design option. Start with section 1 and add the others when their feature exists. A duration of zero is an intentional design choice.

### Atoms

| ID | Component and trigger | Visual behaviour | Timing | Detail to preserve |
| --- | --- | --- | --- | --- |
| A01 | Button, pointer enters | Darken the fill one shade. Restore it on leave. | 140 ms | Only for a fine pointer that supports hover. Keep text contrast. |
| A02 | Button, pressed | Scale the inner label and icon to 0.98, then release. | 90 ms each way | Keep the outer hit area fixed. Disabled buttons stay still. |
| A03 | Button, request starts | Swap the label for “Mengirim…” and lock repeat actions. | Instant | Reserve width for the longer label. The controller owns duplicate protection. |
| A04 | TextInput, focus | Draw the focus outline immediately. A subtle border tint can follow. | 0 / 140 ms | No width change, floating placeholder or delayed focus ring. |
| A05 | StatusBadge, verified state change | Replace the wording now. Fade a small decorative mark beside it. | 0 / 360 ms | One effect per new state. Keep the stable badge mounted. |
| A06 | MoneyText, amount updates | Replace the whole formatted string in place. | Instant | Fixed alignment and tabular numerals. Show unavailable for missing data. |
| A07 | Timestamp, quote becomes stale | Show the last update time and “Data tertunda”. | Instant | No flashing timer. Use the verified freshness rule. |
| A08 | Spinner, work pending | Optional small rotating arc beside a visible verb. Stop the arc after a few turns. | 800 ms per turn, up to 3 | Keep the text for as long as work continues. Hide the decorative arc from assistive technology. |
| A09 | Checkbox, checked | Set the native checked state, then fade in a decorative tick. | 0 / 140 ms | The user explicitly checks consent. No automatic selection. |
| A10 | Switch, changed | Slide the thumb within its track. | 180 ms | The label and checked state update instantly. Support Space. |
| A11 | IconButton, watchlist change confirmed | Swap the star between outline and solid. Ease the button tint. | 0 / 140 ms | Keep the accessible name stable and update `aria-pressed`. Failure keeps the last confirmed state. |
| A13 | Arrow icon, actionable card engaged | Nudge the arrow 3 px toward the destination. | 180 ms | Leave room on the trailing edge. The action name remains visible. |
| A14 | Link label, hover or focus | Grow a 2 px line from the leading edge with horizontal scale. | 180 ms | Keep the focus outline. Avoid text or layout movement. |
| A15 | Brand mark, initial check pending | Assemble three bars with a 60 ms offset between starts. | 320 ms each, 440 ms total | The brand name is already visible. Show the complete static mark with reduced motion. |
| A16 | Skeleton bar, waiting for data | Sweep one soft highlight across a clipped shape. | 160 ms delay, 1.1 s × 2 | The base shape is visible immediately. No endless shimmer or flashing. |
| A12 | Disclosure chevron, expanded | Rotate the chevron 180 degrees in place. | 180 ms | Drive it from `aria-expanded`. Keep the control and target connected. |

### Molecules

| ID | Component and trigger | Visual behaviour | Timing | Detail to preserve |
| --- | --- | --- | --- | --- |
| M01 | FormField, invalid value | Show an inline explanation and change the border tint. | 0 / 140 ms | Reserve space for the first line. Allow wrapping. Link the error to the input and avoid shaking. |
| M02 | SearchBar, query changes | Show a clear action in a reserved slot. Keep the field still. | Instant | Preserve caret and focus. Remove inactive actions from the tab order. |
| M03 | QuoteSummary, changed price | Replace the price and signed change. Let a single side mark fade. | 0 / 360 ms | Compare consecutive fresh quotes for the same instrument. Skip the first value, repeats and stale data. |
| M04 | AccountSelector, opens | Reveal authorized choices as a group, with up to 6 px of travel. | 180 ms | Use native selection when practical. Switching accounts immediately clears old private data. |
| M05 | OrderRow, status changes | Change only the badge and remaining amount. | A05 + A06 | Stable order key. A partial fill stays on the same row. |
| M06 | AccountSummaryCard, eye control | Immediately replace cash with dots and swap the eye icon. | Instant | Remove raw text from the accessible name, title, secondary labels and tooltips too. |
| M07 | Period filter, choice changes | Move a short underline between equal-width options. | 180 ms | Keep the selected name and URL current. With unequal widths, use a local underline on each choice. |
| M08 | Filter chip, removed | Clear selection immediately. The reset button remains in place. | 0 / 140 ms tint | Move focus to the next control if the active chip disappears. |
| M09 | Menu trigger, activated | Show the popup at its anchor. A short fade on the surface is enough. | 140 ms | Provide keyboard access, Escape and focus return. No hover-only menu. |
| M11 | Quote card, hover or focus | Lift one inner surface by 3 px and tint the border. | 180 ms lift, 140 ms tint | Maintain a fixed target. Click, Enter and touch still activate it directly. |
| M12 | Icon and label, card engaged | Tint the icon tile while the arrow and underline answer together. | 140 / 180 ms | A touch user can see the action without a preliminary tap. |
| M13 | Watchlist row, first read | Reserve the same three columns used for loaded data. | Instant, then A16 | Mark all placeholders decorative and announce loading once for the region. |
| M14 | Pending label, action submitted | Raise three dots by 3 px in sequence next to a plain status verb. | 800 ms × 3, 90 ms offsets | One indicator per action. The verb remains after the dots stop. |
| M10 | Password or code field, visibility toggled | Switch between hidden and visible text immediately. | Instant | Preserve selection and focus. Never duplicate sensitive characters for a crossfade. |

### Organisms

| ID | Component and trigger | Visual behaviour | Timing | Detail to preserve |
| --- | --- | --- | --- | --- |
| O01 | OrderTicket, open review | Bring one sheet up by 12 px. Keep prices and buttons still inside it. | 240 ms | Focus the review title or a safe control. Show side, quantity, limit and estimated costs. |
| O02 | OrderTicket, submit | Lock the action, change the label and show the pending state in place. | Instant | See section 4. Never complete an order on a timer. |
| O03 | HoldingsTable, first load | Reserve the same row geometry with placeholders. Optionally use A16. Reveal the first result group together. | 180 ms | Keep headers in place. Later price updates use A06. |
| O04 | ActivityPanel, new events | Show a “New activity” action above the list. On request, add the group together. | 180 ms | Hold the reader’s position. A background event must not jump the scroll. |
| O05 | ResearchList, filter applied | Replace the results region and show a short accent on the active filter. | 140 ms | Keep search text and focus. Ignore responses from an older query. |
| O06 | SupportThread, reply arrives | Place the message in its final position. Show a new-message link if the reader has scrolled up. | 140 ms | Keep keyboard focus in the composer. Preserve a failed draft in its authorized context. |
| O07 | Portfolio chart, period changes | Draw final values immediately. Optionally fade a small legend marker. | 0 / 140 ms | Keep axes and chart box stable. Disable series interpolation. Provide a table and matching CSV scope. |
| O08 | Upload panel, progress | Move the bar to the latest measured fraction using horizontal scale from the left. | 140 ms | Use a native progress element when practical. Without measurements show a named stage. Upload and scanner approval are different states. |
| O09 | Results panel, read fails | Show the error in place with “Coba lagi”. Use a static last-updated label for eligible old values. | Instant | Keep values only for the same account, run and query. Never turn a failed request into a successful empty list. |
| O10 | Notification area, ordinary success | Introduce one brief message. Dismiss it manually or after four seconds. | 180 ms entry | Keep the underlying result visible. Never auto-dismiss an unresolved order or critical error. |
| O11 | Community feed, post removed | Remove the private content immediately. If allowed, replace it with a neutral explanation. | Instant | Clear cached previews. Do not leave a fading copy or expose the moderation reason. |
| O13 | Watchlist, first successful read | Replace all skeletons together. Introduce the result group once. | 180 ms | Skip the entrance on a fast response. Avoid staggering rows and hiding the last result. |
| O14 | Quote preview, details requested | Set expanded state and expose the facts immediately. Ease in the grouped details. | 180 ms in, 0 out | Keep the activating control mounted and focused. Never put essential facts behind hover. |
| O15 | Order list, pointer or focus moves between rows | Tint the active row background. Keep its controls and numbers fixed. | 140 ms | The highlight must not imply that the order was selected, accepted or filled. |
| O16 | Watchlist, a different request starts | Stop the previous decoration. Restore placeholders only when the old results no longer apply. | Instant | Abort the old read when possible and ignore any response from the old request. |
| O12 | RecentOrdersPanel, open details | Show the facts in one expanding disclosure with an A12 chevron. | 0 / 180 ms | The content becomes available immediately. Closing returns focus to its trigger if needed. |

### Templates and layouts

| ID | Component and trigger | Visual behaviour | Timing | Detail to preserve |
| --- | --- | --- | --- | --- |
| L01 | PublicLayout, landing to sign-in | Keep branding and the simulation label in position. Introduce the form once. | 180 ms | Do not delay autofocus or password-manager interaction. |
| L02 | CustomerLayout, route change | Keep the header and navigation mounted. Use one small active-link marker. | 180 ms | Use `NavLink` and `aria-current`. Direct links and Back still work. |
| L03 | CustomerLayout, narrow navigation | Open a menu panel over the content with a short 12 px movement. | 240 ms | If modal, use L05. Provide a visible close action and close after a chosen route. |
| L04 | StaffLayout, permission changes | Remove restricted controls and content immediately. | Instant | Move focus to a permitted heading. A role change must never leave an actionable old control. |
| L05 | Modal host, open or close | Open the backdrop and surface together. On close remove the modal immediately and restore focus. | 240 ms in, 0 out | Use one entrance for the shell and its organism. Keep the label visible inside a covering dialog. |
| L07 | PublicLayout, cold start | Place a fine arc behind the static wordmark. Let it rotate once by 38 degrees. | 720 ms maximum | This layer is decorative. Stop immediately on skip, readiness, failure or a change in motion preference. |
| L08 | Panel header, refreshing an existing read | Run a short light across a narrow track. | 160 ms delay, 1.1 s × 2 | Keep values and timestamp still. Use a status message. Only use measured progress for real percentages. |
| L06 | Responsive layout, size changes | Switch grid or table presentation at the breakpoint without animating dimensions. | Instant | Preserve reading order, focus and access to values at 375, 768 and 1280 px. |

### Pages

| ID | Page and trigger | Visual behaviour | Timing | Detail to preserve |
| --- | --- | --- | --- | --- |
| P01 | Sign-in or device verification | On challenge, show the next form with one brief entrance. | 180 ms | The previous credential form disappears immediately. Focus the new heading or input. |
| P02 | DashboardPage, first authorized view | Reveal one summary group. Keep the rest readable from the start. | 180 ms | Three KPI cards share one entrance. Background updates never replay it. |
| P03 | Market list, search or pagination | Keep the heading and filters fixed. Change the results region in place. | 0 / 180 ms | Reset page when applicable. Retain eligible old data only with an accurate label. |
| P04 | InstrumentPage, selected symbol changes | Replace identity and clear the old quote together. Introduce the new overview once. | 0 / 180 ms | Do not morph between two instruments. Block review when quote/rules are stale. |
| P05 | OrderDetailPage, receipt or fill | Update the factual heading and timeline. Mark the new event once. | 0 / 360 ms | An accepted order may still be waiting. A fill may still need settlement. |
| P06 | Portfolio, change run | Remove the earlier run immediately. Show a labelled placeholder until the new summary arrives. | Instant | Never animate the numbers between balances for different accounts, runs or periods. |
| P07 | Virtual funding, confirm | Keep the review and result in one predictable area. | O01 then O02 | A timeout must leave a durable recovery path. Never animate an estimated balance as final. |
| P09 | Session check resolves | Swap the public waiting screen for the authorized route or sign-in. | Instant | Do not mount private content underneath the splash. Show a retry screen if verification fails. |
| P10 | Slow first read or interrupted navigation | Stop the decorative loop while keeping the real state visible. On navigation discard the obsolete view. | Instant | Never infer an error from animation duration. Use the request outcome and the existing timeout policy. |
| P08 | Logout, session expiry or access denied | Clear protected content and show the safe destination immediately. | Instant | Cancel decorative timers and obsolete reads. No old-page snapshot, cached tooltip or exit animation. |

## 4. Compose the order flow

For `/app/market/:instrumentId` → review → `/app/orders/:orderId`, let the feature controller from sections 12–14 of the frontend guide own the request. Motion is a visual response to its state.

| Event | What changes immediately | What may move |
| --- | --- | --- |
| User opens review | Show the current instrument, side, quantity, limit price and labelled estimate. Move focus inside. | One 240 ms sheet entrance. |
| User confirms | Guard against a second send, freeze the reviewed body and key, and show “Mengirim…”. Start the request immediately. | The button face may respond to the press. No minimum waiting time. |
| Receipt confirms acceptance | Show “Order simulasi diterima. Menunggu proses berikutnya.” and the actual identifier. Load the current order. | One small status accent. Suppress it if the page is already entering. |
| Request times out | Show “Kami sedang memastikan hasil permintaan ini. Jangan kirim ulang sebagai order baru.” Keep the original intent and expose status checking. | None. Keep the message until resolved. |
| Business rejection | Show the safe reason and the next action. Allow a corrected draft to go through a new review. | A field tint only. No shake. |
| Order partially fills | Display filled and remaining quantities from the latest response. | One accent on the changed state. No row movement or counting. |
| Cancellation races a fill | Reload the authoritative state after a conflict. Keep known fills visible. | Keep the order visible until the server confirms its status. |
| User leaves the page | Preserve any unresolved intent in the recovery controller. Drop obsolete UI work. | No private exit overlay. |

**Timing example.** If the API answers after 65 ms, show that answer at 65 ms even if the press effect lasts 90 ms. If it takes six seconds, the pending label remains. A timer, CSS `animationend` event or finished spinner provides no evidence about the transaction.

**Other screens follow the same logic.** First load has a labelled placeholder. A successful empty read explains what to do next, such as clearing a filter. A failed initial read offers retry. A failed refresh can retain values only in the same authorized context, with a stale label and timestamp. Missing capability gets a plain explanation. A new account, user or run starts with cleared private data.

## 5. Implement the shared patterns

The examples fit the proposed `frontend/src/` tree in section 4.2 of the main guide. They use ordinary CSS alongside the existing Tailwind v4 setup. No additional animation package is needed. These snippets are implementation examples. They have not been tested in the project repository.

### Step 1. Share a small stylesheet

Place this in `src/styles/motion.css`. Import it once from `src/main.jsx` with `import './styles/motion.css';` after the existing stylesheet. Load `BIONS-Theme.css` after `src/styles/index.css` as explained in section 7. Remove any conflicting hard-coded colours from these components. For inline Tailwind utilities use complete class names such as `motion-safe:transition-colors`. If you offer an extra in-app reduce switch, guard those utilities with that setting too. The CSS below handles both preferences.

```css
:root {
  --mo-press: 90ms;
  --mo-fast: 140ms;
  --mo-enter: 180ms;
  --mo-panel: 240ms;
  --mo-accent: 360ms;
  --mo-out: cubic-bezier(.2, 0, 0, 1);
  --mo-both: cubic-bezier(.4, 0, .2, 1);
}

.mo-control { min-block-size: 44px; min-inline-size: 44px; }
.mo-face { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; }
.mo-chevron { display: inline-flex; }
[aria-expanded="true"] > .mo-chevron { transform: rotate(180deg); }
.mo-control:focus-visible {
  outline: 3px solid var(--bions-focus);
  outline-offset: 3px;
}
.mo-control:disabled { cursor: not-allowed; }
.mo-accent { pointer-events: none; opacity: 0; }

@keyframes mo-surface {
  from { opacity: .78; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes mo-mark {
  from { opacity: 1; }
  to { opacity: 0; }
}
@keyframes mo-sheet {
  from { transform: translateY(12px); }
  to { transform: translateY(0); }
}

@media (prefers-reduced-motion: no-preference) {
  :root:not([data-motion="reduce"]) .mo-face {
    transition: transform var(--mo-press) var(--mo-out);
  }
  :root:not([data-motion="reduce"]) .mo-control:enabled:active > .mo-face {
    transform: scale(.98);
  }
  :root:not([data-motion="reduce"]) .mo-chevron {
    transition: transform var(--mo-enter) var(--mo-both);
  }
  :root:not([data-motion="reduce"]) .mo-enter {
    animation: mo-surface var(--mo-enter) var(--mo-out);
  }
  :root:not([data-motion="reduce"]) .mo-sheet {
    animation: mo-sheet var(--mo-panel) var(--mo-out);
  }
  :root:not([data-motion="reduce"]) .mo-accent {
    animation: mo-mark var(--mo-accent) var(--mo-out);
  }
}
```

Use `.mo-enter` on a newly mounted, non-critical group, or `.mo-sheet` on a newly opened surface. Choose one. `.mo-accent` is an empty decorative element beside a change. It needs a size and a colour from the calling component. If the user chooses less motion in the app, put `data-motion="reduce"` on `document.documentElement`. Remove the attribute to follow the OS again. Avoid setting a global animation duration that could break unrelated components.

### Step 2. Add press feedback to a Button atom

In `src/components/atoms/Button.jsx`, adapt the shared button. The label moves inside a fixed target. Keep the main guide's regular, disabled and focus styles. The focus ring follows the theme. On a fixed dark brand surface use a white outline.

```jsx
/**
 * @param {object} props
 * @param {import('react').ReactNode} props.children
 * @param {() => void} [props.onClick]
 * @param {boolean} [props.busy=false]
 * @param {boolean} [props.disabled=false]
 * @param {'button'|'submit'} [props.type='button']
 */
export function Button({
  children, onClick, busy = false, disabled = false, type = 'button'
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy}
      className="mo-control bions-button"
    >
      <span className="mo-face">{busy ? 'Mengirim…' : children}</span>
    </button>
  );
}
```

For an order, use one form submit handler and a synchronous guard in the controller. Never bind the same send function to both the button click and form submit. Keep progress wording in a persistent status region beside the form. Give the button enough room for either label.

### Step 3. Compose an OrderRow molecule

In `src/components/molecules/OrderRow.jsx`, use the stable order ID on the row. A small decorative child may change its key when a verified state changes. The order itself keeps focus and selection. The parent supplies the display values. Map the API fields in the feature layer.

```jsx
/** @param {{order: object, onOpen: (id: string) => void}} props */
export function OrderRow({ order, onOpen }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className="mo-control" onClick={() => onOpen(order.id)}>
        {order.symbol} · {order.id}
      </button>
      <span className="inline-flex items-center gap-2">
        <span className="inline-flex w-1">
          {order.changeId != null && (
            <span aria-hidden="true" key={order.changeId}
              className="mo-accent h-4 w-1 rounded bg-[var(--bions-focus)]" />
          )}
        </span>
        {order.statusLabel}
      </span>
    </li>
  );
}
```

The parent sets `changeId` to `null` on initial load and after a context change. On a **verified status change** it assigns a new event ID or local sequence once. Do not use the fetch time or a random key. Leave the value unchanged on repeated responses. Keep keying rows by `order.id` and avoid remounting the list on polling. Reset decorative flags when a list reopens. If an event needs an announcement, use one polite status region for the relevant order. Avoid a live region on every price or row.

### Step 4. Choose the owner at higher levels

- **Organism.** Use a labelled native dialog or your existing accessible modal. Apply `.mo-sheet` only while it is open. Focus a heading or the least destructive option, contain keyboard focus, support safe Escape and restore focus when closing. A close action does not cancel a submitted request.
- **Template.** Keep `CustomerLayout`, the simulation ribbon and `Outlet` mounted. Apply the page entrance inside the new page. Avoid keying the entire router by `location.key` or the full query string. That can discard a draft, reset scroll or replay animations on filtering.
- **Page.** On a genuine route change, move focus to the heading when appropriate. On a filter update, keep focus in the same field. Preserve the browser's Back and Forward behaviour. Never delay navigation for an exit animation.
- **Chart.** For example, pass `isAnimationActive={false}` to a Recharts `Bar` series. Check the other series and tooltips in your installed version. Their animations may run independently of CSS. Render the exact labelled values and table immediately.
- **Timers.** The main guide's four-second success toast needs cleanup when replaced, dismissed or unmounted. Pause dismissal while the user interacts with it. Keep important information available outside the toast.

### Step 5. Add optional hover, splash and skeleton styles

Append this block to `src/styles/motion.css` after the base rules in step 1. The HTML preview uses these same classes. A13 and A14 share the card’s 180 ms timing so the underline and arrow settle together. Keep `data-preview="on"` for the design preview only. The production card responds to real hover and keyboard focus.

```css
/* The outer control stays still. Only its inner surface moves. */
.mo-tile { display: block; width: 100%; text-align: left; }
.mo-tile-face {
  display: block;
  background: var(--bions-panel);
  border: 1px solid var(--bions-muted);
  border-radius: 16px;
  padding: 1rem;
  position: relative;
}
.mo-arrow { display: inline-flex; }
.mo-tile:is(:focus-visible, [data-preview="on"]) .mo-tile-face {
  background: var(--bions-active);
  border-color: var(--bions-focus);
}
@media (hover: hover) and (pointer: fine) {
  .mo-tile:hover .mo-tile-face { background: var(--bions-active); border-color: var(--bions-focus); }
}

/* The placeholders occupy the final row slots. */
.mo-bone {
  display: block;
  position: relative;
  overflow: hidden;
  background: var(--bions-disabled);
  border-radius: 6px;
  block-size: .8rem;
}
.mo-bone::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 20%, var(--bions-glint), transparent 80%);
  transform: translateX(-100%);
}
@keyframes mo-sweep { to { transform: translateX(100%); } }
@keyframes mo-piece {
  from { opacity: 0; transform: translate(-4px, 8px); }
  to { opacity: 1; transform: translate(0, 0); }
}
@media (prefers-reduced-motion: no-preference) {
  :root:not([data-motion="reduce"]) .mo-piece {
    animation: mo-piece 320ms var(--mo-out) var(--offset, 0ms) backwards;
  }
  :root:not([data-motion="reduce"]) .mo-bone::after {
    animation: mo-sweep 1100ms var(--mo-both) 160ms 2;
  }
  :root:not([data-motion="reduce"]) .mo-tile-face {
    transition: transform var(--mo-enter) var(--mo-out),
      background-color var(--mo-fast) var(--mo-out),
      border-color var(--mo-fast) var(--mo-out);
  }
  :root:not([data-motion="reduce"]) .mo-arrow {
    transition: transform var(--mo-enter) var(--mo-out);
  }
  :root:not([data-motion="reduce"]) .mo-tile:is(:focus-visible, [data-preview="on"]) .mo-tile-face {
    transform: translateY(-3px);
  }
  :root:not([data-motion="reduce"]) .mo-tile:is(:focus-visible, [data-preview="on"]) .mo-arrow {
    transform: translateX(3px);
  }
}
@media (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine) {
  :root:not([data-motion="reduce"]) .mo-tile:hover .mo-tile-face { transform: translateY(-3px); }
  :root:not([data-motion="reduce"]) .mo-tile:hover .mo-arrow { transform: translateX(3px); }
}

.mo-link-text { position: relative; display: inline-block; }
.mo-link-text::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: -2px;
  width: 100%;
  height: 2px;
  background: currentColor;
  transform-origin: left;
  transform: scaleX(0);
}
.mo-tile:is(:focus-visible, [data-preview="on"]) .mo-link-text::after {
  transform: scaleX(1);
}
@media (hover: hover) and (pointer: fine) {
  .mo-tile:hover .mo-link-text::after { transform: scaleX(1); }
}
@media (prefers-reduced-motion: no-preference) {
  :root:not([data-motion="reduce"]) .mo-link-text::after {
    transition: transform var(--mo-enter) var(--mo-out);
  }
}
```

### Step 6. Connect the effects to React state

These examples use plain JavaScript and JSX. Pass display-ready strings from the same formatter used elsewhere. Keep API calls and authentication in the existing feature hooks.

**Quote card.** Place this molecule in `src/components/molecules/QuoteCard.jsx`. The parent owns the selected quote and the details region. Use a unique `detailsId` for each row and set `hidden={!expanded}` on the controlled region.

```jsx
export function QuoteCard({ symbol, priceText, expanded, detailsId, onToggle }) {
  return (
    <button type="button" className="mo-control mo-tile"
      aria-expanded={expanded} aria-controls={detailsId} onClick={onToggle}>
      <span className="mo-tile-face">
        <strong>{symbol}</strong>
        <span className="block tabular-nums">{priceText}</span>
        <span className="mo-link-text">
          {expanded ? 'Tutup detail' : 'Lihat detail'}
        </span>{' '}
        <span aria-hidden="true" className="mo-arrow">→</span>
      </span>
    </button>
  );
}
```

**Initial session check.** Render this component only while the initial session is unresolved. Keep the simulation label in the parent layout. Mount the actual route as soon as the session controller permits it. A skip action hides the artwork locally. This component never grants access or initiates a second request.

```jsx
import { useState } from 'react';

export function SessionIntro() {
  const [skip, setSkip] = useState(false);
  return (
    <section aria-label="BIONS">
      {!skip && (
        <span className="flex h-12 items-end gap-2" aria-hidden="true">
          {[24, 44, 32].map((height, i) => (
            <span key={height} className="mo-piece w-3 rounded-full"
              style={{ height, '--offset': i * 60 + 'ms', background: [
                'var(--bions-focus)', 'var(--bions-orange)', 'var(--bions-selection)'
              ][i] }} />
          ))}
        </span>
      )}
      <h1>BIONS</h1>
      <p role="status">Memeriksa sesi…</p>
      <button type="button" className="mo-control" aria-disabled={skip}
        onClick={() => setSkip(true)}>
        {skip ? 'Menunggu verifikasi' : 'Lewati animasi'}
      </button>
    </section>
  );
}
```

**Watchlist.** Use the same grid for the real rows. Put the live status outside the busy results region. In this example `children` holds the existing success, empty or error panel. The parent must clear previous data on an account or query change before rendering.

```jsx
export function WatchlistBody({ firstLoad, refreshing, children }) {
  return (
    <section aria-label="Daftar pantauan">
      <p role="status" className="min-h-6">
        {firstLoad ? 'Memuat daftar…' : refreshing ? 'Memperbarui…' : ''}
      </p>
      <div aria-busy={firstLoad || refreshing}>
        {firstLoad ? (
          <div aria-hidden="true">
            {[0, 1, 2].map(slot => (
              <div key={slot}
                className="grid min-h-16 grid-cols-[36px_1fr_1fr] items-center gap-3">
                <span className="mo-bone" style={{ height: 36 }} />
                <span className="mo-bone" />
                <span className="mo-bone" />
              </div>
            ))}
          </div>
        ) : children}
      </div>
    </section>
  );
}
```

For the optional first entrance, apply `mo-enter` to the first successful group when it mounts. Leave the group mounted during refresh. Clear the old request in the hook's cleanup. The preview uses local timers only to imitate network delays.

### Step 7. Check performance while building

Prefer small transforms and opacity changes for decorative movement. A brief colour change on a small control is usually enough. Avoid animating dimensions across the whole dashboard, large blurred shadows, continuous glows, `transition: all` and permanent `will-change` on every row. Limit hover-specific decoration to `(hover: hover) and (pointer: fine)`. Leave room for a keyboard outline around every target.

Reserve height for the first result, chart and field hint. Keep the text layer steady during a quote update. Use the existing state change to start an effect. Avoid a global animation store, a separate timer for each quote and a React state update for every frame.

## 6. Test the experience

These checks extend the main guide's test matrix. They do not add grading rules to CP3.

| Main guide test | What to try | Pass condition |
| --- | --- | --- |
| FE-UI-01 / FE-UI-03 | 375, 768 and 1280 CSS px, then 1.5× text and browser zoom | No page overflow or clipped numbers. The simulation label is readable. Web targets stay at least 44×44 px, aiming for 48×48 on touch. |
| FE-UI-02 | Tab, Shift+Tab, Enter and Escape during a panel entrance | Focus is immediately visible and remains inside a modal. Closing restores it. The next control never waits for animation. |
| FE-UI-02 | Enable reduced motion before loading and again mid-interaction | Critical labels, status, selection and actions stay usable without movement. No waiting for an animation event. |
| FE-ROUTE-01 | Search, change a filter, refresh, open details and go Back | Header stays put within the app. The filter survives. Typing does not replay page entry. |
| FE-DATA-01 / FE-AUTH-04–05 | Switch accounts, mask a value or log out during a slow response | No prior amount, tooltip, dialog, toast or cached preview survives. A late response cannot restore it. |
| FE-DATA-02–04 | Throttle, go offline, retry, clear results and let polling run | Four read states remain distinct. No duplicate skeletons, flicker or animation on unchanged data. |
| FE-MONEY-01–02 | Change a large decimal, a negative value, zero and a missing amount | Exact text appears immediately, no invented intermediate values and no zero fallback. |
| FE-ORDER-01–06 | Double-click, lose a response, resolve the original receipt, then simulate a partial fill | Only one intent. No false success, premature settlement, disappearing row or retry with a new key. |
| FE-FILE-01 / FE-CONTENT-02 | Reach 100% uploaded with scanning pending, then revoke content visibility | Upload completion never promises approval. Hidden text disappears immediately. |

**Extra checks for the featured effects**

- Move repeatedly across a card edge, then leave halfway through the lift. The target should stay still. Tab to it, press Enter, then try a single tap on a touch device.
- Resolve the session before the last piece of the mark appears. The permitted destination should take over immediately. Skip during a slow check and verify that no private data appears early.
- Change the network speed from slow to fast. Only the new result may update the screen. Wait longer than 2.36 seconds on a slow load and confirm that the text remains visible after the shimmer ends.
- Enable reduced motion during the splash or loading sequence. The static mark, status and controls should stay readable. A failed request must still offer recovery.

**Automated checks.** With Vitest and React Testing Library, assert the displayed label, accessible state and callback count. Test that two clicks yield one guarded submit, focus stays on a row after a status update, and an unresolved notice survives a four-second timer. Restore fake timers and mocks. Use a real browser to check layout, CSS motion, keyboard focus and the OS preference. Use a screen reader to check announcements.

**Review smoothness.** Record a browser Performance trace during a menu open, a quote refresh and rapid filtering on a representative device. Look for repeated layout work, full-page paint and delayed input. If something stutters, first remove simultaneous parent/child animation, then shrink the animated area. Recheck with motion disabled. Record the browser, viewport, device, build and observed result before describing performance as verified.

**For CP3.** Show a short recorded journey from a real login to an order review, the actual server response and a reload of order details. Add a brief reduced-motion comparison if helpful. The example HTML demonstrates design behaviour only. The main guide's repository, README, live URL and API evidence requirements still apply.

## 7. Apply the FigCraft themes

Use the light palette from the supplied **BIONS Website Redesign** notes dated 14 December 2026. The notes describe the customer pages A00–A10 and identify A13 as the staff console. They provide one verified Light mode. The dark colours, chart styling and theme selector below are proposed extensions. The source for this update was the supplied text. The original FigCraft document and image exports were unavailable.

For the companion examples, the new light tokens replace the provisional blue-teal values in the frontend guide's section 5.1. The app still uses React with JavaScript, Tailwind CSS v4, Verdana and the same data boundaries. No backend work is needed to switch colours.

### Which colour goes where

The CSS names below start with `--bions-`. For example, use `var(--bions-action)` for a primary button.

| Role | CSS suffix | Light | Dark |
| --- | --- | --- | --- |
| Page / panel | `bg` / `panel` | `#F3F5F7` / `#FFFFFF` | `#0C151D` / `#15232E` |
| Main / secondary text | `ink` / `secondary` | `#18222E` / `#4A5563` | `#F0F6F7` / `#BCD0D3` |
| Input edge / divider | `muted` / `line` | `#5F6873` / `#D9DEE3` | `#9EB4BB` / `#344956` |
| Action / hover | `action` / `action-hover` | `#71DBD3` / `#5CCFC5` | `#71DBD3` / `#5CCFC5` |
| Disabled action / action label | `action-disabled` / `on-action` | `#A7ECE8` / `#18222E` | `#84B5B2` / `#18222E` |
| Focus / teal text | `focus` / `primary-ink` | `#0B7A70` / `#0A6B62` | `#71DBD3` / `#87E8DF` |
| Selected surface / orange text | `active` / `orange-ink` | `#E3F4F1` / `#B3420E` | `#153E40` / `#FFB58F` |
| Gain / loss | `gain` / `loss` | `#1E7B4A` / `#B42318` | `#88E3AE` / `#FFABA3` |
| Warning text / surface | `warning` / `warning-soft` | `#8A5A00` / `#FFF3D6` | `#FFD687` / `#42351F` |
| Simulation / label | `sim` / `on-action` | `#D6EC6A` / `#18222E` | `#D6EC6A` / `#18222E` |
| INVEST / LEARN / CONNECT | `invest` / `learn` / `connect` | `#D9F4F1` / `#FDEBDD` / `#E7E3FF` | `#133B3D` / `#432D24` / `#322B4F` |
| Equity / contributions / selected date | `equity` / `contributions` / `selection` | `#0B7A70` / `#C94E15` / `#7A4FD1` | `#71DBD3` / `#FF995F` / `#C8AAFF` |

Keep `#00A9AC` and `#F26522` for decorative brand accents. The small active indicator has a text label and a selected background. Use the darker ink colours for ordinary text. The preview uses the three pillar surfaces as a visual proposal for summary cards. It does not reclassify portfolio data as learning or community content.

Two extra light text colours improve readability on lavender. The small purple caption uses `#613CAB`. Positive amounts on that surface use `#16683E` because the original gain colour on lavender gives about 4.22 to 1. Keep the original gain colour for its pale green badge. Keep original brand colours unchanged in logo files.

### Layout and controls

| Component | How to implement it |
| --- | --- |
| Customer layout | Centre a maximum 1280 px container. At 1440 px the side margins are 80 px. Use 776 px for the main chart, 480 px for allocation and a 24 px gap. Stack at 960 px in the preview. |
| Type | Verdana Regular and Bold. Page heading 32/40, primary amount 37/48, section heading 23/32 regular, secondary amount 23/32 bold, body 14/22, label 13/18, caption 12/16. Allow amounts to wrap on smaller screens. |
| Cards | Use a 24 px radius and the two soft shadows in `--bions-shadow`. Use 16 px for notices. Use 4, 8, 12, 16, 24, 32 and 48 px for spacing. |
| Buttons | A 44 px pill with 20 px horizontal padding and bold 14 px dark text. Use 48 px for touch when practical. A pressed label may shrink slightly. The notes define no separate pressed colour. |
| Inputs | Use a 48 px input, a 12 px radius, a visible edge and 16 px horizontal padding. A pill search field is 44 px high. Place an outside focus ring so the layout stays still. |
| Badges | Use 24 px high labels with a 4 px radius and 4/8 px padding. Keep the simulation label visible. Mark proposed product features with a dashed `Usulan` badge and keep them unavailable until supported. |
| Range tabs | The 32 px FigCraft visual can sit inside a 44 px or larger target. Use an explicit selected state. The preview uses the larger button for both appearance and interaction. |
| Staff console | Keep the staff sidebar deep teal with pale navigation text. Do not carry that sidebar into a customer dashboard. |

### Connect the theme to React

1. Copy `BIONS-Theme.css` to `frontend/src/styles/BIONS-Theme.css`. In `src/main.jsx`, import it after `index.css` and before `motion.css`. Give the app wrapper the class `bions-page`. Use `bions-layout` around the chart and allocation cards, with `bions-card` on each.
2. Put the following script in the head of `frontend/index.html` before the first visible paint. If your deployment restricts inline scripts, put this code in an allowed startup file. System mode follows `prefers-color-scheme` in the stylesheet.
3. Place the appearance control near the existing navigation. Keep the theme, motion and simulation controls separate. Theme preference never enables live trading.

```html
<script>
  try {
    const saved = localStorage.getItem('bions.appearance');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.dataset.theme = saved;
    }
  } catch {
    // The stylesheet follows the system if browser storage is blocked.
  }
</script>
```

```jsx
import { useState } from 'react';

export function ThemeChoice() {
  const [choice, setChoice] = useState(
    () => document.documentElement.dataset.theme || 'system'
  );

  function choose(value) {
    document.documentElement.dataset.theme = value;
    setChoice(value);
    try {
      localStorage.setItem('bions.appearance', value);
    } catch {
      // Keep this tab usable even without storage.
    }
  }

  return (
    <div role="group" aria-label="Tema" className="flex flex-wrap gap-2">
      {Object.entries({ system: 'Sistem', light: 'Terang', dark: 'Gelap' })
        .map(([value, text]) => (
          <button key={value} type="button" aria-pressed={value === choice}
            onClick={() => choose(value)}
            className="mo-control rounded-full px-4 aria-pressed:font-bold"
            style={value === choice ? {
              background: 'var(--bions-action)', color: 'var(--bions-on-action)'
            } : { color: 'var(--bions-ink)' }}>
            {text}
          </button>
        ))}
    </div>
  );
}
```

Store only the appearance choice here. Apply theme changes at once. Keep the selected date, focus, route, dialog and request state in place. Changing the colour theme should never restart a session check, trigger a data fetch or replay the splash. Test changing the OS theme with **System** selected. A saved explicit choice takes priority.

### Build a chart people can read

The standalone preview uses inline SVG so it works offline. Use the project's Recharts components in React. Both versions should share the same theme variables. The chart design uses the supplied palette. It uses a fictional data series to demonstrate section 15 of the frontend guide.

| Atomic level | Responsibility |
| --- | --- |
| Atoms | `MoneyText` renders the exact formatted amount and sign. The selected dot has a contrasting outline. |
| Molecules | `PriceChange` combines direction with colour. `RangeTabs` changes the dates. The legend uses a solid teal line for equity and a dashed orange line for contributions. The inspection label gives an exact date and amount. |
| Organisms | `EquityChart` and `AssetMix` read the same selected record. The asset list pairs each swatch with a name, amount and percentage. |
| Template | Reserve chart height, keep the date axis readable and stack the cards before the labels collide. Only the table may scroll horizontally. |
| Page | Own the authorized report, account, run, selected range, selected date, read states and export. Use one filtered list as the source for the plot, table and CSV. |

**Line chart.** Use a 3 px solid equity line, 2 px dashed contribution line and a light area fill that fades down from 24% to 1% opacity. Keep grid lines decorative. Put the vertical cursor and selection ring in purple. Financial paths appear in their final positions without interpolation or an opening draw effect. The preview uses a fixed 9–13 million IDR scale for these samples. Production axes must cover the actual values and clearly show units. Leave a gap for a missing data point.

**Asset mix.** Separate the three ring segments with a narrow gap. The centre states the percentage held in securities. Colour identifies each segment. Gains and losses have separate text and signs. In a real portfolio, show the scope of included assets. If a total is missing or unsuitable for a percentage, show the amounts in a list and explain why the ring is unavailable. Avoid a pie or ring for negative values.

**One selection.** The preview starts at the latest sample. Drag, hover or use arrow keys to inspect a day. The three figures and allocation change together. Selecting 7D, 14D or 30D filters the last 7, 14 or 30 **calendar days** in the sample. Each day has a record. Changing the range returns to its latest day. Export includes the entire selected range. Inspecting a single point does not narrow the exported rows.

**Data rules.** Use the server's exact money strings and validated display coordinates under section 15.3. The offline fixture has only whole rupiah amounts in a small range. Never feed a chart coordinate back into an order, table or export. If the API provides only current balances, keep the summary and explain that history is unavailable. Do not invent a time series. The three chart elements below use display-only keys and assume the series is authorized. Place them inside a Recharts ComposedChart with an XAxis bound to the date and a YAxis labelled in million IDR.

```jsx
<Area dataKey="equityPlot" type="linear" stroke="var(--bions-equity)"
  strokeWidth={3} fill="url(#equityTint)" connectNulls={false}
  isAnimationActive={false} />
<Line dataKey="contributionsPlot" type="linear" dot={false}
  stroke="var(--bions-contributions)" strokeDasharray="7 5"
  strokeWidth={2} connectNulls={false} isAnimationActive={false} />
<ReferenceDot x={selected.date} y={selected.equityPlot}
  fill="var(--bions-selection)" stroke="var(--bions-panel)" r={5} />
```

Define the gradient in the chart's `defs` and use a unique ID per chart. Make the table and keyboard selection available independently of the pointer tooltip. For production CSV, use the safeguards in section 17.3 of the frontend guide, including quoting and protection of untrusted text.

### Acceptance examples

- Choose 30D. The first day is 18 November 2026. Equity is Rp 9.910.000,00 and the loss is Rp 90.000,00. Change to dark mode on that day. The date, sign and amounts must stay the same.
- Select 7D. The latest day is 17 December 2026. NUSA is Rp 6.900.000,00, RAYA is Rp 3.550.000,00 and cash is Rp 2.000.000,00. These total Rp 12.450.000,00. Holdings represent 83.9% of equity.
- Compare the table and CSV with the chart for all ranges. Counts must be 7, 14 and 30 data rows. Negative P&L must remain numeric. The preview exports fixed synthetic text and exact integer IDR only.
- Check focus, touch, reduced motion, loading, error, disabled controls, dark dialogs, table scrolling and long labels in both themes. Test 375, 768, 1280 and 1440 px and 1.5× text.

### Asset handoff

The supplied notes list the assets but do not include their files. The preview uses a text heading, geometric marks and initials. For the product, use the original approved PNG logos and the 19 exported SVG icons with `currentColor` and 1.75 px strokes. Request missing icons in FigCraft. Keep transparent illustrations separate from UI colours. Check alpha edges before converting illustrations to WebP, provide 1× and 2× sizes, and record dimensions and file sizes. Keep the simulation label visible even when decorative assets fail to load.


### References for implementation

- [React documentation on preserving and resetting state](https://react.dev/learn/preserving-and-resetting-state) explains why a changing key can reset a component.
- [Tailwind transition utilities](https://tailwindcss.com/docs/transition-property) and [MDN on reduced motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion) describe motion preferences.
- [W3C modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) covers keyboard interaction and focus.
- [Recharts Bar API](https://recharts.github.io/en-US/api/Bar/) describes series animation controls.
- [web.dev animation guide](https://web.dev/articles/animations-guide) explains how to inspect rendering cost.

