# BIONS Frontend Developer Guide

**Version 1.4 | 11 December 2026 | React web MVP | Course-aligned implementation plan**

This guide explains how to build the BIONS frontend and connect it to the existing backend. It uses simple English, small steps, and clear boundaries. Read it together with the backend API specification. The frontend must show what the server actually knows, especially when money, orders, sessions, or permissions are involved.

The confirmed project stack is **Oracle for the database, Node.js + Express for the backend, React + JavaScript for the web frontend, and React Native + JavaScript for mobile**. The main CP3 delivery is the responsive web application. Mobile is a confirmed technology choice with its own delivery scope; the CP3 slide does not require two complete applications at once.

## How to use this guide

Start with sections 1–6. Before connecting any screen, read sections 7–10. Before building funding, orders, or portfolio screens, read sections 11–15. Sections 16–21 cover the other product areas. Sections 22–30 cover setup, tests, delivery, decisions, and references. Use sections 26.3–26.9 for the CP3 requirement matrix, prototype comparison, README, evidence and submission checklist.

| Label | Meaning |
| --- | --- |
| Course core | A technique practised in the supplied frontend sessions. |
| BIONS requirement | Extra behaviour needed by this application, even when the lesson only teaches a simpler example. |
| Proposed default | A starting choice in this guide. Record it when creating the frontend repository. It is not a measured result. |
| Contract check | Verify the exact operation, field, permission, or response in the checked-in backend OpenAPI and implementation. |
| Backend dependency | Work that the frontend cannot complete safely by itself. |
| Later extension | Planned work that must not be presented as available today. |

**Evidence boundary.** The sources are the supplied CP3 project-guideline screenshot, the twelve supplied frontend session PDFs, `BIONS-Developer-Guide-withNodeandExpress.md`, and the two status reports `BACKEND-SUMMARY.md` and `GUIDE-CHECK.md` in the repository root. For version 1.4 the backend statements were checked against the code and `backend/docs/openapi.yaml` on the branch `docs/fix-doc-errors` at `62fc226` (11 December 2026). That branch holds pull requests #23, #24 and #25, and `main` was still at `f4406e0`: before you rely on a fix named here, check that the backend commit you use contains it. The frontend prototype source was not inspected and no live API was called. This guide does not certify a running frontend, a successful end-to-end run, or a deployed product.

**Example boundary.** Repository paths are proposed paths. Examples teach a pattern; they are not evidence that the file or endpoint already exists. The package lockfile, verified API contract, and accepted decision records must be added during implementation. Never create an empty script or return fake success merely to satisfy this guide.

## Contents

1. [Product and scope](#1-product-and-scope)
2. [Current backend and integration limits](#2-current-backend-and-integration-limits)
3. [Course alignment and technology decisions](#3-course-alignment-and-technology-decisions)
4. [Application architecture and ownership](#4-application-architecture-and-ownership)
5. [Design system and accessibility](#5-design-system-and-accessibility)
6. [Routes and screen map](#6-routes-and-screen-map)
7. [State ownership and data lifecycle](#7-state-ownership-and-data-lifecycle)
8. [Backend contract and API services](#8-backend-contract-and-api-services)
9. [Authentication, sessions and permissions](#9-authentication-sessions-and-permissions)
10. [Reading data and handling slow networks](#10-reading-data-and-handling-slow-networks)
11. [Money, identifiers and dates](#11-money-identifiers-and-dates)
12. [Financial requests and safe recovery](#12-financial-requests-and-safe-recovery)
13. [Account, onboarding and virtual funding](#13-account-onboarding-and-virtual-funding)
14. [Market, order entry and order tracking](#14-market-order-entry-and-order-tracking)
15. [Portfolio, performance and charts](#15-portfolio-performance-and-charts)
16. [Community, research and moderation](#16-community-research-and-moderation)
17. [Documents, uploads and exports](#17-documents-uploads-and-exports)
18. [Notifications, support and settings](#18-notifications-support-and-settings)
19. [Staff operations and observability](#19-staff-operations-and-observability)
20. [AI and future integrations](#20-ai-and-future-integrations)
21. [Mobile learning and product boundary](#21-mobile-learning-and-product-boundary)
22. [Local setup and repository commands](#22-local-setup-and-repository-commands)
23. [Tests and acceptance evidence](#23-tests-and-acceptance-evidence)
24. [Build, deployment and release](#24-build-deployment-and-release)
25. [Delivery plan and team workflow](#25-delivery-plan-and-team-workflow)
26. [Course assessment, CP3 submission and demo preparation](#26-course-assessment-cp3-submission-and-demo-preparation)
27. [Troubleshooting](#27-troubleshooting)
28. [Decisions and unresolved contracts](#28-decisions-and-unresolved-contracts)
29. [Source map and technical references](#29-source-map-and-technical-references)
30. [Glossary, handoff and revision history](#30-glossary-handoff-and-revision-history)

## 1. Product and scope

### 1.1 What BIONS provides

BIONS is an investing practice application. Customers use virtual money, place simulated stock orders, read research, and join a moderated community. Staff manage the areas allowed by their roles.

| Area | Customer outcome |
| --- | --- |
| Account | Register, verify a new device when required, sign in, manage permitted preferences, and complete onboarding. |
| Paper money | See available virtual cash, top up, withdraw, and start a new simulation run when allowed. |
| Trading | Inspect an instrument, review a LIMIT/DAY order, submit it once, and follow its actual progress. |
| Portfolio | See holdings, settled shares, reservations, unsettled cash, equity, and profit or loss. |
| Documents | Read simulated confirmations and statements generated by the backend. |
| Research | Read published research and approved attachments. |
| Community | Publish ideas, reply, react, follow, block, and report content. |
| Support | Open a case and read or send permitted replies. |
| AI | A future capability. The whole assistant is unbuilt. |

### 1.2 Simulation is visible everywhere

- Display a persistent label such as **“Simulasi — menggunakan uang virtual”** on every customer screen, including login, loading, error, and narrow mobile layouts.
- Do not imply that an order reaches an exchange or broker.
- Do not collect real bank passwords, real RDN credentials, or real bank-account access tokens.
- Treat a WondR demo wallet label as a simulation label. It does not prove bank connectivity.
- Keep demonstrations and test fixtures synthetic. A future PAPER_PROD system may contain real identities and private conversations; simulated trading does not remove privacy obligations.
- Use instruments and quotes returned by the approved simulator. Do not replace synthetic quotes with real market prices without a separate data and product decision.
- Research and community content may link to an instrument page. The backend guide requires trading actions to start from instrument or holding screens, not directly from an AI answer or social post.

### 1.3 First complete flow

Build one complete customer flow before expanding screens:

1. Sign in and complete any required verification.
2. Select an owned PAPER account and its active run.
3. Read server-calculated cash and one synthetic instrument.
4. Review and submit a buy order.
5. Observe acknowledgement, fill, and settlement through the worker.
6. Sell settled shares and inspect the resulting cash and profit/loss.
7. Download a simulated document and sign out.

A screen is not complete because it looks correct with a local array. It must handle the agreed success, empty, failure, permission, and uncertain-outcome cases.

## 2. Current backend and integration limits

### 2.1 Backend baseline

| Item | Condition at `62fc226` | Frontend implication |
| --- | --- | --- |
| Runtime and API | Node 24, Express 5, Zod 4 | Use the team's tested Node 24 patch for development unless a reviewed compatibility issue requires another choice. |
| Database | Oracle Thin driver, direct SQL, 118 generated tables | Browser code has no database connection, credentials, or SQL. |
| API specification | `backend/docs/openapi.yaml`, 128 operations | This is the current path. The older guide's root `docs/openapi.yaml` is not the path to assume. |
| Trading | Funding, holds, partial fills, cancellation, expiry, T+2, reset, and valuation implemented | Integrate these flows. Order detail also shows the price data the order was checked against and when each fill settles. |
| Auth | Sessions, refresh rotation, new-device codes, and staff email codes | Login needs more than a single form returning a token. |
| Content | Community, moderation, research, support, uploads, PDFs, email | Build role-aware screens and asynchronous file/document states. |
| Staff | Service switches, incidents, status page, dead-event replay, user suspension and session tools | Every action needs a role, and most need a written reason. |
| Worker | 16 jobs; API and worker are separate processes | A running API alone does not demonstrate working settlement or document delivery. |
| Tests | 269 unit, 102 API, 131 Oracle integration; four need ClamAV | Counts are an inventory. They do not prove that every test ran on the commit you use. |
| Frontend | No web/mobile application in the repository; `frontend/` holds only this guide | This document plans new work; it does not claim the old prototype is present. |

The review of 10 December listed 25 small bugs, 13 missing guide items and 13 documentation errors. They are fixed or added at `62fc226`, except for a few leftovers (section 2.3). No medium findings from the recorded reviews remain open. That does not mean the backend has no remaining release risks.

### 2.2 Capabilities that must remain unavailable

| Capability | Current limitation | UI treatment |
| --- | --- | --- |
| AI conversations and answers | Whole assistant is unbuilt | Omit the active chat route or show a clearly labelled planned page without a send action. |
| Push delivery | The worker can queue pushes when `PUSH_ENABLED=true` (off by default), but its sender only writes a log line: nothing reaches a phone or browser | Do not request browser notification permission or advertise push delivery. |
| External identity login | Open decision D05 | Hide provider buttons until a real tested flow exists. |
| Account recovery | Not built | Do not display a recovery form that returns fake success. Use a verified support path if available. |
| Percentage investment return | D19 keeps `returnPercent` empty | Display “Belum tersedia”; never turn null into 0%. |
| Full production release | Hosting, TLS, backup and retention decisions remain open | Label a demo/staging release accurately. |

Staff tools to suspend a user, end sessions and remove a staff role were on this list in version 1.3. They exist now (section 19.3). Granting a role still has no API route.

### 2.3 Risks to track with backend owners

What the review found, and how the backend behaves at `62fc226`:

| Review reference | Behaviour now | Frontend action |
| --- | --- | --- |
| Bug 1 | Text that is too long in characters or UTF-8 bytes gets a 400 field error, no longer a 500. | Use the limits in section 11.3 for early feedback. |
| Bugs 6, 7, 10 | Database outages give 503. `Retry-After` is sent on every 429 and on "busy" or "unavailable" 503 answers. | Follow section 8.3; still handle a missing header. |
| Bug 11 | Every fill checks the time, quote age and suspension again. | Show quote age; never claim the UI freshness check secures execution. |
| Bugs 12, 13 | Cancelling a finished order gives `ORDER_NOT_CANCELABLE`. An order waiting for acknowledgement can be cancelled; one never acknowledged by the close is REJECTED. | Use the table in section 14.3; fetch the current order after a conflict. |
| Bugs 15, 16 | Screening ignores invisible characters. Each notification channel follows its own switch. | Render text safely; build preferences from section 18.1. |
| Bug 17 | PDFs are made outside the database transaction, and an uncertain result is checked first. | Show a recoverable download failure; do not generate substitute financial PDFs. |
| Bug 18 | CI fails when an Oracle or scanner test is skipped. | Still record which suites ran for the submitted commit. |
| Missing item 11 | Order detail has `marketCheck` and a settlement date per fill. | Show them (section 14.4); never compute them. |

Still open on the backend side:

| Open point | Effect on the frontend |
| --- | --- |
| `infra/compose.yml` always sets a ClamAV address. With uploads switched on and no ClamAV container, every upload ends `FAILED`. | Start ClamAV before testing uploads. |
| The push sender only writes a log line. | Keep `VITE_ENABLE_PUSH=false`. |
| No test covers a database commit whose result is unknown (D04). | Keep the recovery flow in section 12 and test it with a lost response. |
| Some fixes have no test of their own, such as the lock order between refresh and logout and the device lock during code entry (`log-small-bugs.md`, section 5). | Test two tabs, logout during refresh, and device removal. |
| Two jobs (`activate_queued` and `settlement`) take the oldest 50 items first, so items that keep failing can delay others. This is accepted. | Allow for delay; do not promise a fixed completion time. |

## 3. Course alignment and technology decisions

### 3.1 Selected frontend direction

The user confirmed Oracle, Node.js + Express, React and React Native on 10 December 2026, then changed the web and mobile language to JavaScript on 11 December 2026. This latest language decision replaces the TypeScript direction in version 1.2; React Native remains the mobile framework. Record the stack in the decision log. Supporting libraries and exact versions below remain proposed until checked against the actual repository. This document does not migrate application code or edit the older backend guide.

| Layer | Confirmed technology | Responsibility |
| --- | --- | --- |
| Database | Oracle | Durable data, constraints and transactions behind the backend. |
| Backend | Node.js + Express | REST APIs, authentication, authorization, financial rules and database access. |
| Web frontend | React + JavaScript | Browser screens, routing, UI state and API integration. |
| Mobile | React Native + JavaScript | Native screens and device behaviour using the same authorized backend services. |

Web and mobile call Express over the API. They never connect directly to Oracle or receive database credentials. Use JavaScript ES Modules for application code. Keep the backend's reported JavaScript implementation; this frontend language decision does not require a backend rewrite.

| Concern | Baseline in this guide | Boundary |
| --- | --- | --- |
| Language | JavaScript ES Modules; `.jsx` components and `.js` logic | Confirmed for web and mobile. Document props, state and API contracts with focused JSDoc and validate external data at runtime. |
| UI | React 19 major family | Pin a tested patch and matching ReactDOM. Do not infer a working patch from a slide date. |
| Build | Vite, with the course's Vite 8 direction subject to compatibility verification | Record exact Vite, React plugin, Node and npm versions. |
| Styling | Tailwind CSS v4, Vite plugin, CSS `@theme` | Replaces CSS Modules as the default for this new frontend. Small ordinary CSS rules remain acceptable. |
| Routing | React Router v7 declarative/library mode | Do not add framework-mode SSR to the first authenticated SPA. |
| Local forms | `useState`, controlled inputs, pure validation | React Hook Form is not a prerequisite. |
| Shared client state | Zustand v5; Immer where nested updates need it | Do not put all fetched server data in a permanent global store. |
| HTTP | Native `fetch` through one client and domain services | Abortable read hooks, explicit errors, no global automatic POST retries. |
| Server data | Manual fetching and refresh coordination | TanStack Query is a later optional refactor with the same behaviour tests. |
| Charts | Recharts for agreed charts | Charts show backend-derived facts; chart data does not authorize trading. |
| Tests | ESLint, Vitest, React Testing Library, user-event, jsdom | Lint, runtime validation and behaviour tests are required; real-browser integration checks the connected flow. |
| Mobile | React Native + JavaScript | Confirmed framework/language. Expo versus a native CLI workflow, SDK versions and delivery dates still need repository-specific decisions. |
| Rendering | Client-rendered web SPA | SSR/SSG/RSC are concepts taught for later architecture choices. |

The slides' broad “Node 20+” wording is not an exact compatibility guarantee. The current Vite documentation gives more specific runtime requirements. Use the tested Node 24 patch already selected by the backend team, then verify package engines, installation, tests, and build together. Do not run a major upgrade just because a slide calls a package “latest”.

### 3.2 Changes from the older guide

| Older frontend direction | Direction here | What must remain |
| --- | --- | --- |
| React + TypeScript in the older backend guide | React + JavaScript as confirmed on 11 December 2026 | Documented contracts plus runtime validation at API boundaries. |
| CSS Modules | Tailwind v4 and shared tokens | Verdana, BIONS colours, accessibility and consistent layout. |
| TanStack Query | Manual service calls and focused read hooks | Correct loading, stale data, invalidation and private-data cleanup. |
| React Hook Form + Zod | Controlled forms and pure validators | Server remains authoritative. Zod may be added for complex runtime validation as an explicit extension. |
| Capacitor wrapper | React Native + JavaScript is the confirmed mobile direction | Native auth, storage and device testing must exist before any mobile release. |
| Generated API client | Handwritten domain adapters first, contract matrix required | D14 remains open until a generator and drift check are implemented. |

If an existing working frontend is later supplied, inspect it before converting its language or replacing libraries. Existing code is not disposable merely because the teaching examples use a different setup.

### 3.3 Lesson details that need adaptation

- Use the lessons' JavaScript patterns directly: ES Modules, destructuring, promises, immutable updates and JSX. Add clear JSDoc where a component or service contract needs explanation.
- Preserve the lessons' component and data-flow patterns, but replace their Maker/Approver roles with actual BIONS permissions.
- Keep amount inputs as strings. Do not copy `Number(rawAmount) || 0` into a financial payload builder.
- Do not turn missing or failed balance data into a zero balance.
- Demo sessionStorage authentication is not the production BIONS session design.
- Replacing browser history after submit improves navigation. It does not prevent duplicate server actions; idempotency does.
- A disabled button reduces accidental clicks. Server constraints still decide whether an action is valid.
- CSV examples need escaping and spreadsheet-formula protection when fields contain user text.
- A clickable `div` with `role="button"` still needs keyboard behaviour. Prefer a real button or link.
- Course legal summaries are learning context, not a compliance sign-off or a substitute for the project's consent policy.

## 4. Application architecture and ownership

### 4.1 Dependency direction

```mermaid
flowchart TD
  Router["Routes and layouts"] --> Pages["Feature pages"]
  Pages --> UI["Reusable UI components"]
  Pages --> Hooks["Feature hooks and actions"]
  Hooks --> Services["Domain API services"]
  Services --> Client["HTTP client and auth transport"]
  Client --> API["Express API"]
  Hooks --> State["Client state stores"]
```

UI components receive data and callbacks. Feature hooks manage the screen's asynchronous work. Domain services map BIONS operations. The HTTP client handles transport details. The backend enforces permissions, financial rules, and durable transactions.

| Layer | Owns | Must not own |
| --- | --- | --- |
| Route/layout | Page matching, shared shell, authentication boundaries | Financial calculations or raw HTTP code. |
| Page | Screen composition, selected resource context | A second copy of the backend ledger. |
| Atom | One reusable visual/input element | API calls or business permissions hidden inside styles. |
| Molecule/organism | A useful group of UI elements | Independent cash balances or session truth. |
| Hook | Read lifecycle, refresh triggers, cleanup, screen actions | Unbounded retries or hidden writes from effects. |
| Domain service | Endpoint, request DTO, response mapping | Navigation or React rendering. |
| HTTP client | Fixed API base, headers, safe parsing, transport errors | Arbitrary remote URLs or inferred business success. |
| Store | Shared client context and temporary auth state | Durable financial outcomes. |
| Pure helper | Formatting, input parsing, local validation | Network access, hidden time, global mutable state. |

### 4.2 Proposed structure

```text
frontend/
  package.json
  package-lock.json
  index.html
  vite.config.js
  eslint.config.js
  .env.example
  src/
    main.jsx
    app/
      App.jsx
      routes.jsx
      providers.jsx
      layouts/
    components/
      atoms/
      molecules/
      organisms/
    features/
      auth/
      onboarding/
      accounts/
      market/
      trading/
      portfolio/
      documents/
      research/
      community/
      notifications/
      support/
      staff/
    services/
      httpClient.js
      authTransport.js
      errors.js
    stores/
      useAuthStore.js
      useWorkspaceStore.js
      usePreferencesStore.js
    hooks/
    utils/
      money.js
      dates.js
      identifiers.js
      textLimits.js
      csv.js
    styles/
      index.css
    test/
      setup.js
      fixtures/
      helpers/
  public/
  tests/e2e/
  docs/
    decisions/
    api-contract-matrix.md
    acceptance.md
    run-and-test.md
```

For example, `features/trading/` can contain `OrdersPage.jsx`, `OrderDetailPage.jsx`, `OrderTicket.jsx`, `trading.service.js`, `trading.mapper.js`, `trading.validation.js`, `useOrderDetail.js`, and related tests. Keep feature-only components inside that feature. Move a component to shared Atomic folders when reuse is real.

Do not force every file into five Atomic Design levels. Templates can be layouts, and pages can live inside features. Explain this mapping so reviewers can see the lesson's architecture without unnecessary folders.

### 4.3 Coding rules

Use clear English identifiers, PascalCase for components, and `use` prefixes for hooks. Keep JSX files focused. Comments explain a business rule, a limitation, or a reason; they should not narrate every assignment. Prefer named exports for helpers and services. Keep import casing correct on Linux.

Use immutable updates, stable data IDs as keys, and functional state setters when the next value depends on the previous value. Keep all hooks above conditional returns. Avoid circular imports between the auth store and HTTP client; pass token/session callbacks into transport setup rather than making both modules import each other.

### 4.4 JavaScript rules for web and mobile

Use `.jsx` for components containing JSX and `.js` for services, hooks, stores, validators and other logic. Name tests `*.test.js` or `*.test.jsx` as appropriate. In React Native, follow the selected template's JavaScript entrypoint convention; component files may use `.js` when its bundler supports JSX there.

- Use focused JSDoc to explain component props, callbacks, store actions and service inputs/results. JSDoc documents a contract; it does not validate live data by itself.
- Keep form drafts as strings, including money and quantity fields, until the validated API contract requires another representation.
- Validate untrusted JSON before displaying or using it. Check required fields, allowed values, nullability and formats in a domain validator or mapper. A successful HTTP response is not proof that its payload has the expected shape.
- Keep API status mappings beside the relevant feature. Handle missing or unrecognized statuses safely instead of assuming success.
- Keep ESLint and React Hooks rules enabled. Fix undefined variables, invalid imports and hook dependency problems instead of hiding warnings with blanket suppression comments.
- Keep money as validated decimal strings in requests/responses. JavaScript numbers do not solve decimal precision. Use the exact helpers in section 11 where appropriate, and never JSON-serialize a `bigint` directly.
- Validate configuration at runtime. A documented environment variable can still be missing or invalid in a deployment.
- Use component and service tests to check correct values, missing fields and invalid payloads. Do not assume that removing compiler checks removes the need for clear contracts.

For a balance component, document that `amount` is a decimal string or `null`, `loading` is a boolean, and `onRetry` is a callback. Treat `null` as unavailable rather than as zero. Check that the API amount is valid before passing it into the display component.

Web and mobile may share pure JavaScript helpers, validators and documented API contracts. Keep browser DOM, CSS, web routing, cookies and storage out of shared modules. Native components, navigation, session storage and device APIs belong in the mobile app. Each application must use a React version compatible with its own framework and dependencies.

If an existing application already contains TypeScript, inspect it before converting it. Remove type-only syntax and imports, update file references and tooling, and preserve runtime validation. Renaming files alone is not a complete conversion. Remove direct compiler dependencies and scripts only after checking that project tooling no longer needs them. Dependencies may still ship declaration files; those do not mean this application's source uses TypeScript. This guide changes the implementation instructions, not an uninspected repository.

## 5. Design system and accessibility

### 5.1 BIONS visual baseline

Use Verdana across the application, including form controls, tooltips, and charts where supported. Preserve the BIONS teal primary colour, a limited orange accent, red for loss/sell states, and teal-green for gains. The course's Work Sans/Inter examples do not override the earlier BIONS typography requirement.

This is a proposed token starting point. Check actual contrast on the finished backgrounds.

```css
@import "tailwindcss";

@theme {
  --font-sans: Verdana, Geneva, sans-serif;
  --color-bions-teal: #006885;
  --color-bions-orange: #b94716;
  --color-bions-gain: #087f67;
  --color-bions-loss: #b42318;
  --color-bions-surface: #ffffff;
  --color-bions-background: #f4f7f8;
}

body { font-family: Verdana, Geneva, sans-serif; }
button, input, select, textarea { font: inherit; }
```

Use complete Tailwind class strings in a mapping. Do not build class names such as `bg-${status}-500`, which may not be found during the CSS build. Put status labels and colours in one shared mapping.

### 5.2 Component inventory

| Level | Examples | Required behaviour |
| --- | --- | --- |
| Atoms | Button, TextInput, StatusBadge, MoneyText, Timestamp, Spinner | Labels, keyboard focus, explicit button type, disabled/loading state. |
| Molecules | FormField, SearchBar, QuoteSummary, AccountSelector, OrderRow | Compose atoms; show field-level errors and useful callbacks. |
| Organisms | OrderTicket, HoldingsTable, ActivityPanel, ResearchList, SupportThread | Handle relevant state panels and feature context. |
| Layouts | PublicLayout, CustomerLayout, StaffLayout | Navigation, simulation label, main landmark, responsive shell. |
| Pages | DashboardPage, InstrumentPage, OrderDetailPage | Connect route/context, hooks and composed UI. |

### 5.3 Accessibility and responsive checks

Test at 375, 768, and 1280 CSS pixels. Avoid horizontal page overflow. Wide tables may have a labelled scroll region or switch to cards. Keep labels readable and do not hide order status or held amounts on small screens.

- Use semantic headings, landmarks, labels and real buttons/links.
- Make actions usable by keyboard. Keep focus visible.
- Use at least 44×44 CSS-pixel web action targets; aim for 48×48 on touch-first controls.
- Support 1.5× text scaling and check browser zoom. Do not truncate values needed to confirm an order.
- Use text or icons alongside colour for buy/sell, profit/loss, errors and statuses.
- Dialogs need an accessible name, focus containment, Escape behaviour where safe, and focus restoration.
- Announce errors with `role="alert"`; use restrained live regions for order updates. Do not repeatedly announce every quote tick.
- Respect reduced-motion preferences. Skeleton animation is optional; communicating loading is required.
- Provide a text/table alternative to charts. Tooltips must not be the only place a value exists.

## 6. Routes and screen map

These are proposed browser URLs. They are not backend endpoint promises. Browser paths and API paths can differ.

| Browser route | Screen | Access and key behaviour |
| --- | --- | --- |
| `/` | Landing | Public; simulation explanation and sign-in/register actions. |
| `/login` | Sign in | Public; support verification-required responses. |
| `/register` | Registration | Public; policy links and valid registration contract. |
| `/verify-device` | Verification | Pending challenge context; never put credentials or codes in URL. |
| `/onboarding` | Account setup | Authenticated customer; policy/risk/application state. |
| `/app` | Dashboard | Owned account/run summary and available capabilities. |
| `/app/market` | Instruments | Search and paging through server results. |
| `/app/market/:instrumentId` | Instrument detail | Quote age, chart, rule information, order entry when permitted. |
| `/app/watchlists` | Watchlists | Owned lists and membership management. |
| `/app/orders` | Orders | Run, status and date filters; stable paging. |
| `/app/orders/:orderId` | Order detail | Events, fills, remaining quantity and cancellation. |
| `/app/portfolio` | Portfolio | Cash, positions, equity and separate P&L values. |
| `/app/funding` | Top-up/withdrawal | Exact amounts, confirmation, durable request recovery. |
| `/app/documents` | Statements/confirmations | Generation state and authorized downloads. |
| `/app/research` and `/app/research/:researchId` | Published research | Authorized published versions and clean attachments. |
| `/app/community` and `/app/community/posts/:postId` | Feed/post detail | Revisions, visibility, moderation and reporting. |
| `/app/notifications` | Notices | Unread state and supported preferences. |
| `/app/support` and `/app/support/:caseId` | Support | Customer-owned cases. |
| `/app/settings` | Preferences/devices/sessions | Show only implemented settings. |
| `/staff/*` | Staff workspace | Verified staff session plus specific permission per page/action. |
| `*` | Not found | Safe link back; does not expose another user's resource existence. |

Use one `BrowserRouter`. Put shared layouts above nested routes and render children through `Outlet`. Use `Link` or `NavLink` for ordinary navigation, and `useNavigate` after a completed action. Keep query filters in `useSearchParams` when they should survive refresh and browser Back.

Validate route IDs before fetching. The current guide uses positive safe-integer IDs; route parameters arrive as strings. Reject malformed, zero, negative, fractional, or unsafe values. Confirm this contract against the actual API before implementing a shared parser.

Preserve existing query fields when changing one filter. Reset page to 1 when search/filter criteria change. Use URL search parameters for encoding. Never place tokens, OTPs, passwords, private text, or sensitive form drafts in URLs.

Deep-link access must survive a direct browser refresh. After login, return only to an allowlisted internal route. Preserve safe search parameters; reject external redirect destinations. Recheck resource access after returning.

## 7. State ownership and data lifecycle

### 7.1 Give each value one owner

| Value | Owner | Lifetime |
| --- | --- | --- |
| Input text, open dialog, selected tab within one panel | Local React state | Current mounted screen/dialog. |
| Search, sort, page, shareable status filter | URL search parameters | Browser navigation and refresh. |
| Selected owned account and run | Workspace store, validated against server | Current authenticated workspace. |
| Access token and authenticated profile | In-memory auth store | Current session; no browser persistence. |
| Theme, compact layout, balance masking preference | Preference store | May persist if explicitly allowlisted and non-sensitive. |
| Quotes, cash, positions, orders, documents | Backend; temporary read state in feature hooks | Refresh or invalidate when their context changes. |
| A submitted financial intent and its key | Dedicated mutation/recovery controller | Until a confirmed result or an explicit unresolved handoff. |
| Derived labels and validation | Pure functions during render | Recomputed from the inputs. |

Do not store the same balance in a hook, a Zustand store, and a form. A stale copy can outlive a new order. Share server reads through a scoped feature provider or an explicit refresh coordinator where several panels need the same data. Do not accidentally build a second general-purpose query library.

Use Zustand selectors for individual fields. If a selector returns a new object or array, use an appropriate stable-selection pattern such as `useShallow`; do not return fresh references on every call without handling equality. Use Immer for nested updates that would otherwise need several spreads. Immer does not make arbitrary mutations outside its draft callback safe.

### 7.2 Switching accounts or simulation runs

1. Load the authenticated user's permitted accounts.
2. Validate any remembered selection against that list.
3. Select a run using the API's actual current-run/history contract.
4. Abort previous reads and increase a workspace generation counter.
5. Clear private data associated with the previous account/run before rendering the new context.
6. Load the new cash, positions and relevant orders.
7. Apply a response only if user, session generation, account and run still match the request context.

Do not silently move a submitted order into a different run. A pending financial operation remains attached to its original account/run even if the user changes screens. Keep a visible activity/recovery indicator for it.

### 7.3 Logout and user changes

Clear private hooks, stores, drafts, timers and cached downloads. Abort reads. Increment the auth/workspace generation so a late response from the previous user cannot repopulate the screen. Keep only allowlisted non-sensitive presentation preferences.

A request may have committed before logout. Logging out does not cancel an order or undo a transfer. Reconcile that operation after the same user signs in again, using the original key and server history.

### 7.4 Persistence boundaries

Use Zustand `persist` only with an explicit `partialize` allowlist. Never persist the whole workspace or auth store. Do not persist tokens, OTPs, support messages, portfolios, or order payloads through a convenience middleware.

For reload recovery, a proposed limited sessionStorage record may contain an opaque operation key, operation code, creation time, and an opaque owner reference. Treat it as untrusted browser data; after login, confirm ownership through the server before showing anything. Keep amounts and full request bodies out of that record. Clear records on account change of identity and according to a defined retention period. The backend receipt/history is the durable record.

If the application cannot recover an intent after a browser restart, say so and guide the user to the order/transfer history. Never infer failure from the missing local record.

## 8. Backend contract and API services

### 8.1 Contract inspection comes before screen wiring

Obtain `backend/docs/openapi.yaml` from the same backend commit used for integration. For each screen, create a row in `docs/api-contract-matrix.md` containing:

- Backend commit and operation ID.
- Method and path.
- Authentication and permitted roles.
- Path/query/header/body schemas and required fields.
- Account/run context and ownership rules.
- Success status, response shape, nullability and pagination.
- Error codes, response details, request ID, and retry semantics.
- Idempotency and expected-version requirements.
- A sanitized actual success example and at least one failure example.
- The frontend service and test that consume the operation.

The older guide's endpoint inventory helps plan screens, but the actual contract must be checked. The cut-off OpenAPI descriptions and missing statuses that the review reported are fixed at `62fc226`, and `npm run check:openapi` in `backend/` confirms that the file lists exactly the routes the app has. If you still find a conflict, resolve it with the backend owner and record the result. Do not silently adapt the UI to an unsafe bug because the current code happens to permit it.

### 8.2 One transport, services by domain

The HTTP client should accept only relative paths under a configured, trusted API base. Domain services should not accept arbitrary remote URLs. Keep API credentials from being forwarded to external links or storage hosts.

Required transport behaviour:

1. Join the base and path consistently. Do not accidentally produce `/api/v1/api/v1`.
2. Add an access token only for the intended API origin and authenticated operation.
3. Include cookies only where the agreed session contract needs them.
4. Add JSON Content-Type only for JSON bodies. An upload sends the file itself as the body with its own type, for example `image/png`. The backend does not accept `FormData` (section 17.1).
5. Pass an AbortSignal for reads and a documented timeout policy.
6. Check `response.ok`. A returned HTTP error does not automatically reject `fetch`.
7. Handle 204 or empty-body responses without unconditional JSON parsing.
8. Treat a non-JSON error response as a safe transport failure. Never render proxy HTML or a raw stack trace.
9. Preserve machine error code, request ID, normalized safe field details and Retry-After metadata.
10. Use a separate authenticated binary-download path for files.

An application-owned error object can contain `status`, `code`, `messageKey`, `fieldErrors`, `requestId`, `retryAfterSeconds`, and `outcomeUncertain`. These are frontend fields, not a claim about the backend JSON shape.

Every backend error has this shape:

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "...", "requestId": "...", "details": [] } }
```

`details` is optional and has two forms:

- **Field errors (400):** an array of `{ location, field, issue, message }`. Some rows carry extra values, such as `lotSize`, `priceStep`, `lowerLimit` or `upperLimit`.
- **Business errors (mostly 409):** an object with facts for that code, for example `{ required, available }` or `{ status }`. A wrong sign-in code (401 `CODE_INVALID`) gives `{ attemptsLeft }`, and a file that is too large (413) gives `{ maxBytes }`. A few staff research 400s also use an object.

Normalize only known structures into the UI format. Unknown details should not crash the screen or be dumped into the page.

### 8.3 Error handling table

| Response | UI behaviour |
| --- | --- |
| 400 | Show known field errors; focus the first invalid field. Unknown validation errors get a general message and request ID. |
| 401 | Use the verified refresh/session flow; otherwise clear private data and ask for login. |
| 403 | Explain that the action is unavailable for this account or role. Do not loop through login. |
| 404 | Show missing/unavailable resource. Do not reveal whether it belongs to another user. |
| 409 | Interpret the business code: insufficient funds, closed run, stale version, reused key, or processing. Each needs different guidance. |
| 413 / 415 | Explain allowed file/body size or format using the confirmed limits. |
| 429 | Respect Retry-After when valid. Keep form contents; do not restart a failed financial action with a new key. |
| 500 / 503 | Show a safe service message. For writes, determine whether the result is uncertain before offering another submission. |
| Network loss / timeout | Reads may offer retry. A dispatched financial write may already have committed. |
| Aborted read | Ignore normal navigation cancellation. Do not show a red error for intentionally cancelled work. |

The backend sends Retry-After in seconds: on every 429 (the sign-in limit sends the time left in its window) and on the 503 codes `DATABASE_BUSY` and `SERVICE_UNAVAILABLE`. `503 OUTCOME_UNCONFIRMED` has none on purpose: check the result instead of retrying (section 12). The HTTP standard also allows a date, and a proxy may send one, so parse both forms. If the header is absent, use a bounded backoff for safe reads and display no invented server countdown.

CORS lets the browser read these response headers: `X-Request-Id`, `Retry-After`, `Location`, `Idempotency-Replayed`, `Content-Disposition` and `X-Document-SHA256`.

### 8.4 Pagination and search

Paged lists take `?page=1&pageSize=20` and answer `{ data, page, pageSize, total }`. Page numbers start at 1 and the maximum page size is 100. Some answers add a field, such as the unread count for notifications, and a few short staff lists are not paged (`{ environment, data }`). Check the OpenAPI entry of each list. Do not read `.items` just because a classroom mock used that field.

Use server filters for the full dataset. Client filtering of the current page is not a global search. Debounce search as a proposed 300 ms starting point and cancel obsolete reads. Sort only by supported fields. Preserve a stable tie-breaker through the API contract. Bound history/date ranges and reset page when filters change.

### 8.5 Generated clients

D14 remains open. A generated client is not required to start course-aligned adapters, but all handwritten services must trace to reviewed operations. Later generation must preserve auth, exact money, safe retries and response mapping. Do not put a script named `api:generate` in package.json until a real generator and reproducible input are configured.

## 9. Authentication, sessions and permissions

### 9.1 Session state machine

Use explicit states: `checking`, `anonymous`, `verificationRequired`, `authenticated`, and `temporarilyUnavailable`. Do not render a private page while the initial session is still being checked.

Section 9.2 gives the login and challenge answers. A frontend boolean such as `isAuthenticated` must reflect a verified server session; a persisted boolean is not proof of login.

### 9.2 Customer and staff login

1. Collect credentials with labelled fields and suitable autocomplete attributes.
2. Disable repeated submission while that request is active.
3. Send credentials only through the approved auth endpoint.
4. If verification is required, keep the challenge context in memory and show the code screen.
5. Show the expiry from `expiresAt`. A UI countdown is informational; the server decides expiry. There is no resend route: to get a new code, sign in again.
6. Do not expose the access token, challenge code, or password in logs, URLs or analytics.
7. Once verified, load the current user and permissions and initialize the workspace.
8. Return to an allowed internal destination or the dashboard.

New customer devices need an emailed code, and staff need one at every login. No setting skips it. Do not skip those screens merely because the course mock returns a JWT immediately.

The contract at `62fc226` (paths are under `/api/v1`):

| Step | Request | Answer |
| --- | --- | --- |
| Register | `POST /auth/register` with `{ username, password, email }`. Username: 3–50 of a–z, 0–9, `.` and `_`. Password: at least 15 characters and at most 72 bytes. | `201` |
| Sign in | `POST /auth/login` with `{ username, password, clientType: "WEB" }`. A browser must not send `deviceKey`. | `200` with tokens, or `202` with `{ status: "CODE_REQUIRED", challengeId, sentTo, expiresAt, attemptsLeft, ... }` |
| Enter the code | `POST /auth/login/verify` with `{ challengeId, code }` (6 digits). | `200` with tokens. Five wrong codes end the challenge. |
| Who am I | `GET /me` | The user and `staffRoles`, each with `code` and `expiresAt` |

A token answer holds `accessToken`, `tokenType`, `accessTokenExpiresAt` and `refreshTokenExpiresAt`. The refresh token is never in a browser's JSON answer; it is only in the cookie (section 9.3).

Codes to handle: `INVALID_CREDENTIALS`, `CODE_INVALID`, `CODE_EXPIRED`, `CODE_CHALLENGE_INVALID`, `CODE_CHALLENGE_ENDED` and `TOO_MANY_ATTEMPTS` (401); `DEVICE_REVOKED` and `VERIFICATION_UNAVAILABLE` (403); `TOO_MANY_REQUESTS` and `TOO_MANY_CODES` (429); `CODE_NOT_SENT` (503).

### 9.3 Token storage and refresh

Keep the access token in memory. The browser holds the refresh token in a cookie that JavaScript cannot read. Do not put refresh tokens in localStorage. The cookie flow, confirmed in the code:

- **Cookies:** `bions_refresh` (refresh token) and `bions_device` (remembers the device). Both are HttpOnly, SameSite=Strict, with path `/api/v1/auth`, and Secure in production.
- **Fetch option:** use `credentials: 'include'` for the `/auth` calls. With the local proxy (section 22.3) the browser also sees them as same-origin.
- **Refresh:** `POST /auth/refresh` with the JSON body `{}`. It answers new tokens and replaces the cookie.
- **Origin check:** refresh and logout accept only origins listed in the backend's `CORS_ORIGINS`; others get `403 ORIGIN_NOT_ALLOWED`. The example setting allows `http://localhost:5173` only.
- **Lifetimes:** by default the access token lives 15 minutes and the session 7 days. Read the expiry fields; do not hardcode them.
- **Failure:** `REFRESH_TOKEN_INVALID`, `SESSION_EXPIRED` and `REFRESH_TOKEN_REUSED` (all 401) mean: clear private data and ask for login.

Use one in-flight refresh Promise per tab. Concurrent requests should share that attempt. After refresh, replay a safe read at most once. A repeated 401 ends the recovery attempt. Financial writes need their own unchanged-intent/idempotency policy; never replay arbitrary POSTs automatically.

Cross-tab refresh can still race, and here it matters: each refresh token works once, and using an old one ends the whole session (`REFRESH_TOKEN_REUSED`). Two tabs that refresh at the same moment with the same cookie can therefore sign the user out. Let only one tab refresh at a time, for example with the Web Locks API, and do not broadcast tokens between tabs. A fallback may require explicit re-login rather than weakening reuse detection. Test two tabs, refresh reuse, expiry, revoked sessions and logout during refresh.

A refresh response started before logout must not restore the session afterward. Compare an auth generation before accepting the result. If session refresh temporarily fails because the server is unavailable, avoid claiming credentials were wrong; use a bounded unavailable state with safe retry.

### 9.4 Logout and session management

Call the actual logout endpoint and clear browser-private state. If the server cannot be reached, make the local sign-out effective and explain that server revocation could not be confirmed when that distinction affects the user. Do not claim every remote session ended.

Customer device/session pages must use existing owned-resource operations: `GET /me/devices`, `PATCH /me/devices/{deviceId}` to rename one, and `POST /me/devices/{deviceId}/revoke` to remove it and end its sessions. Ending the sessions of another user is a staff tool (section 19.3). The reported races between device removal, refresh and logout are fixed, but no test covers the lock order; include them in integration testing.

### 9.5 Roles and authorization

The BIONS roles are CUSTOMER, MODERATOR, SUPPORT, RESEARCH_PUBLISHER, COMPLIANCE, TRADING_OPS, AI_OPS, SECURITY_OPS and ADMIN. COMPLIANCE exists in the database, but no API route uses it yet, so build no screen for it. Read the staff roles from `staffRoles` in `GET /me`. A refused staff call gives 403 with `STAFF_ONLY`, `MFA_REQUIRED` or `ROLE_REQUIRED`.

| Area | UI access rule |
| --- | --- |
| Customer account/order/document/chat data | Current user owns the resource and its account/run. |
| Moderation | Current moderation permission and required staff verification. |
| Support cases | Customer ownership or scoped staff permission/assignment. |
| Research editing/publishing | Specific publisher permission; publication gates still apply. |
| Simulator controls | Specific operations permission, reason and audited endpoint. |
| Audit/compliance review | No API route exists yet; build no screen. |
| Role/security administration | Only existing audited actions; ADMIN is not a blanket customer-data bypass. |

A route guard and hidden button improve the interface. The API still enforces authorization. React must tolerate permissions changing while a page is open and handle the next denied response safely.

## 10. Reading data and handling slow networks

### 10.1 Four states, plus stale and unavailable data

Each read screen needs loading, error, empty and success states. BIONS also needs stale data and capability-unavailable states.

| State | Example |
| --- | --- |
| Loading | Skeleton with a readable loading label. |
| Error with no data | Safe message, request ID where useful, retry action. |
| Empty | “Belum ada order pada simulasi ini.” This requires a successful empty response. |
| Success | Current data and relevant timestamps. |
| Refresh failed with old data | Keep previous values with a clear stale/as-of label. |
| Capability unavailable | Explain the service pause or unbuilt feature; no fake success. |

### 10.2 Abortable reads

A read effect creates a controller and a request-generation value. Its cleanup cancels the request. Before applying data, error or loading completion, verify that the response still belongs to the current generation and workspace.

Do not use `useEffect(async () => ...)`. Define the async function inside the effect and call it. Handle AbortError separately. Include actual dependencies instead of disabling the hook linter. Use primitive keys or stable function references to avoid loops.

For account-private screens, clear the previous account's data when the account changes. Keeping stale data is helpful only when it belongs to the same authorized context. A slow request for Account A must never overwrite Account B's screen.

### 10.3 Polling defaults

During trading phases the simulator writes a quote every five seconds, and the worker runs once per second. Outside those hours no new quotes arrive. Proposed UI starting points are five seconds for an actively viewed quote/order and a longer interval for general notices. These are configuration choices, not execution promises.

Use a non-overlapping async loop: complete one read before scheduling the next. Pause unnecessary polling in hidden tabs, use bounded backoff after failures, and refresh on returning to an active screen. Stop on unmount/logout. Do not create separate pollers for every row in a list.

### 10.4 Refresh after changes

| Confirmed change | Refresh |
| --- | --- |
| Order accepted/cancelled/fill observed | Relevant order, order list, cash, positions and portfolio summary. |
| Funding completed | Cash, transfers and portfolio contributions/performance. |
| Run reset | Active run context and all run-scoped reads. |
| Watchlist change | That list and any membership indicator. |
| Post edit/moderation result | Current revision, visibility and affected feed. |
| Notice marked read | Notice row and unread total. |
| Consent changed | Consent state and any dependent capability state. |

Do not optimistically change balances, available shares or order execution status. Reversible community interactions may use optimistic state with rollback, if duplicate/permission failures are handled.

## 11. Money, identifiers and dates

### 11.1 Money is a decimal string

The BIONS API guide uses canonical amounts such as `"5000.00"`. Keep that representation across the API boundary. The backend uses exact arithmetic; the frontend must not lose precision while parsing or formatting.

Use strings for input drafts. Normalize Indonesian entry in one explicit parser, with a documented policy for separators. Reject ambiguous input rather than guessing. For the first version, an ungrouped input with clear guidance is easier to validate. Show a separate localized preview.

Never use `parseInt`, `parseFloat`, or `Number` to prepare a financial payload. Do not use `Number(value) || 0` to hide missing data. Local validation is feedback; the server recalculates reservations, fees and availability.

### 11.2 Reference exact-money helpers

These standalone JavaScript functions accept canonical two-decimal values. They do not accept localized user input or arbitrary Oracle output. API validation must enforce the actual column/domain limits separately.

```js
export function moneyToMinor(value) {
  if (typeof value !== 'string' || !/^-?(0|[1-9]\d*)\.\d{2}$/.test(value)) {
    throw new Error('INVALID_MONEY');
  }
  const negative = value.startsWith('-');
  const [whole, fraction] = (negative ? value.slice(1) : value).split('.');
  if (whole === undefined || fraction === undefined) throw new Error('INVALID_MONEY');
  const units = BigInt(whole) * 100n + BigInt(fraction);
  return negative ? -units : units;
}

export function minorToMoney(value) {
  if (typeof value !== 'bigint') throw new Error('EXPECTED_BIGINT');
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  return `${negative ? '-' : ''}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, '0')}`;
}

export function formatIDR(value) {
  const units = moneyToMinor(value);
  const negative = units < 0n;
  const magnitude = negative ? -units : units;
  const whole = (magnitude / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = String(magnitude % 100n).padStart(2, '0');
  return `${negative ? '-' : ''}Rp ${whole},${fraction}`;
}
```

This formatter intentionally preserves both fractional digits without a floating-point conversion. It adapts the course's formatting lesson to BIONS's exact-money contract. Use a separately agreed compact formatter for chart axes. Full exact values must remain available beside the chart.

### 11.3 Input and text boundaries

| Type | Check |
| --- | --- |
| Positive money | Canonical decimal string, greater than zero, within the operation's confirmed limits. |
| Signed P&L | Signed decimal string; preserve a valid zero. |
| Quantity | Positive integer; safe range; current instrument lot multiple. |
| ID | Positive safe integer: a number in request bodies, digits in URLs. Never silently round a large string ID. |
| Price | Positive canonical money; current instrument tick/limit rules; server validates again. |
| Text | Length, allowed content and actual UTF-8 byte limit where Oracle uses BYTE semantics. |
| Business date | Valid calendar date, not merely a matching regular expression. |

`new TextEncoder().encode(text).length` gives UTF-8 byte length in the browser. An accented letter counts as 2 bytes and an emoji as 4 or more. There is no single global limit. The main limits at `62fc226`:

| Field | Characters | Bytes |
| --- | ---: | ---: |
| Watchlist name; account label; profile display name | 80 | 80 |
| Device label | 60 | 60 |
| Post body | 3000 | 4000 |
| Post title | 150 | 200 |
| Post investment horizon; sponsor name | 100 | 200 |
| Support subject (at least 5) | 400 | 400 |
| Support message | 4000 | 4000 |
| Staff reasons (at least 10 for service, user and incident tools) | 400 | 400 |

Text over a limit gets `400 VALIDATION_FAILED` with the field name. The UI check only gives earlier feedback; check the OpenAPI entry for fields not listed here.

### 11.4 Time

Render UTC instants in Asia/Jakarta using an explicit `Intl.DateTimeFormat` timeZone. Keep business-date strings separate from instants. Do not parse a date-only value and accidentally shift it through the browser's timezone.

Settlement is at 08:00 WIB on T+2, and the trading calendar runs through 31 December 2027. The browser must not compute a settlement date by adding two calendar days, because weekends and holidays matter. Each fill in `GET /orders/{orderId}` has `settlement` with `status`, `dueDate`, `dueAt` and `settledAt`: show those. If `settlement` is null, show that the date is unavailable.

Inject time into helpers/tests. Avoid tests that depend on the day or timezone of the developer's laptop.

## 12. Financial requests and safe recovery

### 12.1 Separate an intent from a request attempt

An intent is the final action the user confirmed: for example, buying a particular quantity at a particular limit price in a particular run. A network attempt is one effort to send that intent.

Create one UUID key when the final intent is submitted. Freeze the normalized payload with it. Retry that unchanged payload with the same key. A changed amount, side, quantity, price, account or run is a new intent and needs a new review and key.

Do not create the key inside every fetch attempt. Do not reuse a key after editing the payload. Do not allow a reload or refresh interceptor to silently turn an uncertain order into a new order.

### 12.2 Form state

```mermaid
stateDiagram-v2
  [*] --> Editing
  Editing --> Reviewing: Input valid
  Reviewing --> Editing: Change input
  Reviewing --> Sending: Confirm intent and key
  Sending --> Confirmed: Committed receipt
  Sending --> Rejected: Known business rejection
  Sending --> Uncertain: Timeout or unconfirmed outcome
  Uncertain --> Confirmed: Receipt proves success
  Uncertain --> Rejected: Receipt proves rejection
  Uncertain --> Uncertain: Still reconciling
  Rejected --> Editing: User revises intent
```


### 12.3 Submission procedure

1. Validate the current draft and read the latest account/run context.
2. Show a review screen with instrument, side, quantity, limit price, and any clearly labelled estimated fees/reservation.
3. On confirmation, create the intent key and immutable request snapshot.
4. Acquire an immediate local in-flight guard before awaiting anything. React state updates alone may not close every double-click window.
5. Send the confirmed body with Idempotency-Key and the exact required headers.
6. On success, show the returned committed result. Order accepted does not mean order filled.
7. Refresh affected reads.
8. On a known rejection, show its safe business reason.
9. On timeout, lost connection, malformed success response or OUTCOME_UNCONFIRMED, preserve the key and show confirmation-in-progress.
10. Resolve through the authenticated request-status operation and order/transfer history.

The status operation is `GET /requests/{idempotencyKey}?operation=...`. `operation` is required and is one of `PLACE_ORDER`, `CANCEL_ORDER`, `TOP_UP`, `WITHDRAW`, `RESET_RUN` or `OPEN_ACCOUNT`. It answers the stored result: `outcome`, `httpStatus`, the original `response`, `resourceType`, `resourceKey` and `completedAt`. `404 REQUEST_NOT_FOUND` means that no finished result is stored yet.

A missing receipt alone is not proof of rollback while a request may still be in progress. Use bounded polling and a visible manual retry/status path. If replay is permitted, replay only the frozen body and same key. After receiving an original receipt, fetch the current resource because its state may have advanced.

### 12.4 UI wording

| Situation | Example Indonesian wording |
| --- | --- |
| Accepted | “Order simulasi diterima. Menunggu proses berikutnya.” |
| Uncertain transport outcome | “Kami sedang memastikan hasil permintaan ini. Jangan kirim ulang sebagai order baru.” |
| Request still processing | “Permintaan masih diproses. Status akan diperiksa kembali.” |
| Rejected | Use the specific safe reason, such as insufficient virtual buying power. |
| Cancel requested | Do not say cancelled until the server confirms the cancellation. |

Navigating away or aborting a fetch does not prove that the server cancelled the operation. Keep transaction recovery separate from read-request cancellation.

## 13. Account, onboarding and virtual funding

### 13.1 Registration and onboarding

Keep registration, login, device verification, policy acceptance, risk assessment, account application and account activation as distinct states when the API does. Do not assume that creating a user automatically creates a funded trading account.

Load the current policy versions and show readable links before acceptance. Do not preselect optional consent. Show required and optional purposes separately. Submit the actual policy/version identifiers. A checkbox labelled only “Agree to the law” is not a clear product policy explanation.

Preserve completed steps using server state. Refreshing the onboarding screen must not seed another account balance. If the application is pending or rejected, show that state and the supported next action. Never simulate an approved account in the browser.

### 13.2 Account dashboard

The dashboard should show the selected account/run, settled cash, buying power, total equity, absolute profit/loss, open orders, and useful activity links. Each financial panel must have a clear as-of time or documented shared snapshot time.

Do not merge independently timed figures into a supposedly exact snapshot. If separate endpoints have different update times, retain their labels and refresh after financial changes. The backend owns consistent financial snapshots.

### 13.3 Funding form

Top-up and withdrawal are virtual-money actions. Label both clearly. Use separate operation types and confirmation text. Show withdrawable cash from the server; a displayed settled cash value alone may not be withdrawable because of reservations and obligations.

Use the same intent/recovery pattern as orders. A transfer may be immediate or pending; map actual statuses. If pending withdrawals are supported, show the hold and its state without subtracting it from an already-net server balance again.

### 13.4 Resetting a simulation

Reset means closing one run and starting another while keeping history. Use an explicit confirmation that explains this. Do not label reset as deletion.

Before confirmation, show the old run and its account. After success, reload the current run from the server and invalidate all old active-run reads. If reset returns blockers, list actionable items such as open orders or unsettled trades. Do not hide them behind a generic “try again”.

An old tab may receive PAPER_RUN_CLOSED. Refresh its context and ask the user to review any new action. Do not automatically submit its old draft into the new run.

## 14. Market, order entry and order tracking

### 14.1 Market screens

Instrument list and detail screens use synthetic feed data. Display symbol/name, price, timestamp, market phase and applicable suspension/stale state when exposed. Values must include a synthetic/simulation indication.

Use the server's active rule versions for lot size, tick size and daily limits. Do not hardcode one lot size or fee percentage for all future instruments. The fee schedule changes by itself: a buy costs 0.15% until 31 December 2026 (SIM-FEE v1) and 0.13% from 1 January 2027 (v2). The newest version in force when the order is placed applies, so a hardcoded rate would become wrong.

A chart should have a clear period, price source and missing-data state. Do not invent intermediate trades to fill gaps. A missing quote must not become a zero price. Chart downsampling is a display choice and cannot change the order's submitted limit price.

### 14.2 Order ticket

| Field | Input behaviour |
| --- | --- |
| Account/run | Display current owned context; include required explicit IDs in the request. |
| Instrument | Fixed from the selected instrument/holding page; validate it remains available. |
| Side | BUY or SELL; clear text and colour, not colour alone. |
| Order type | LIMIT only for the stated MVP. Do not display unsupported MARKET choices. |
| Quantity | Whole shares, with a clearly labelled lot conversion if used. |
| Limit price | Exact decimal input; show localized preview. |
| Time in force | DAY only for the stated MVP. |
| Estimated fees/hold | Only if supported by current rules/quote API; label as estimate. |
| Available funds/shares | Server values with age/status indication. |

There is no preview endpoint, so a local estimate is advisory and may differ from final server calculations. Do not invent a `/preview` endpoint. Record the estimate formula/rule source and show the final `reservedCash` and `estimatedFees` returned when a BUY is accepted. A SELL holds shares, not cash, and returns no fee estimate.

A BUY check uses buying power. A SELL check uses sellable settled shares, not total owned quantity. When data is stale or required rules are unavailable, require refresh before a new confirmation. The backend checks again during submission and execution.

### 14.3 Order status mapping

| Backend state | Customer meaning | UI action |
| --- | --- | --- |
| QUEUED | Waiting for the configured session | Show queue/session context; can be cancelled. |
| PENDING_ACK | Accepted request awaiting acknowledgement | Show held amounts and pending progress; can be cancelled. |
| WORKING | Eligible to be matched | Show remaining quantity; can be cancelled. |
| PARTIALLY_FILLED | Some quantity filled | Separate filled and remaining quantities; the rest can be cancelled; retain settlement obligations. |
| FILLED | All quantity executed | Trading is complete; settlement may still be pending. |
| CANCELED | Unfilled remainder cancelled | Preserve historical fills and their settlement. |
| REJECTED | Order not accepted or later rejected under rules | Show safe reason; release effects come from server data. |
| EXPIRED | Unfilled remainder reached expiry | Preserve completed fills. |
| UNKNOWN | Execution/acknowledgement needs reconciliation | Show known facts and retained holds; cannot be cancelled (409 `ORDER_STATUS_UNCERTAIN`); no guessed terminal outcome. |

Two details at `62fc226`: cancelling a PENDING_ACK order first records the market's acceptance and then cancels it, in one step, so its history shows both events. An order that was never acknowledged by the end of its session becomes REJECTED with the reason `NOT_ACKNOWLEDGED`, not EXPIRED.

Never map an unfamiliar state to “completed”. Use an unknown-status display and record a contract error without exposing private payloads.

### 14.4 Detail and cancellation

The order detail page should show submitted facts, current state/version, event sequence, fills, executed price/quantity, persisted fee charges, remaining quantity and the settlement of each fill. Distinguish trade time from settlement time. `marketCheck` holds what the order was checked against when it was placed: the reference price and its source, the daily limits, the rule and fee schedule, and the settlement date. It can be null for older orders.

Cancel with `POST /orders/{orderId}/cancel`, an Idempotency-Key and, optionally, the `expectedVersion` from your last read. After VERSION_CONFLICT, reload the order and explain that it changed. Do not silently repeat cancellation against a newer version without checking the updated state. If a fill wins the race, show the fill and the cancellation rejection; do not subtract shares locally.

A finished order answers `409 ORDER_NOT_CANCELABLE` whatever version was sent, and the refusal is recorded in the order's history (`CANCEL_REJECTED`).

### 14.5 Accounting example for UI acceptance

Use the backend guide's test fixture, not a real brokerage fee schedule:

| Stage | Settled cash | Buy hold | Buy payable | Sell receivable | Buying power | Owned / settled shares |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Seed | 10,000,000.00 | 0.00 | 0.00 | 0.00 | 10,000,000.00 | 0 / 0 |
| Buy submitted | 10,000,000.00 | 5,007,500.00 | 0.00 | 0.00 | 4,992,500.00 | 0 / 0 |
| Buy filled | 10,000,000.00 | 0.00 | 5,007,500.00 | 0.00 | 4,992,500.00 | 1,000 / 0 |
| Buy settled | 4,992,500.00 | 0.00 | 0.00 | 0.00 | 4,992,500.00 | 1,000 / 1,000 |
| Sell filled | 4,992,500.00 | 0.00 | 0.00 | 5,491,750.00 | 4,992,500.00 | 0 / 0 |
| Sell settled | 10,484,250.00 | 0.00 | 0.00 | 0.00 | 10,484,250.00 | 0 / 0 |

The fixture buys 1,000 shares at 5,000.00 and sells at 5,500.00 with a simple illustrative 0.15% fee on each side. Final realized profit is 484,250.00. The review recomputed it with the backend's own functions and every figure matched. The frontend must display those results from the API; this table is not permission to duplicate its accounting engine.

## 15. Portfolio, performance and charts

### 15.1 Keep financial labels separate

| Label | Meaning |
| --- | --- |
| Settled cash | Cash after posted cash movements. |
| Buying power | Amount currently usable for a new buy under server policy. |
| Withdrawable cash | Amount currently available for a virtual withdrawal. |
| Buy reservation | Cash held for an unfilled order. |
| Buy payable | Amount owed for a filled buy before settlement. |
| Sell receivable | Proceeds expected from a filled sale before settlement. |
| Total owned quantity | Shares economically held, including unsettled buys under the guide's policy. |
| Settled quantity | Shares eligible for sale before active sell reservations are deducted. |
| Sellable quantity | Settled quantity minus active sell reservations. |
| Total equity | Cash and holdings adjusted for unsettled obligations. |
| Net contributions | Seed cash plus completed top-ups minus completed withdrawals. |
| Realized/unrealized P&L | Separate measures of completed sales and remaining holdings. |

Do not label total equity “available cash”. Do not present top-ups as trading profit. Show absolute P&L while `returnPercent` is unavailable.

### 15.2 Reference rules for review

Under the guide's SETTLED_ONLY policy:

```text
buyingPower = settledCash - activeBuyReservations
            - unsettledBuyPayables - pendingWithdrawalHolds

sellableQuantity = settledQuantity - activeSellReservations

totalEquity = settledCash + unsettledSellReceivables
            - unsettledBuyPayables + marketValue

netProfitLoss = totalEquity - netContributions
```

These equations explain the display. The backend remains the calculation source. Do not subtract reservations a second time from total equity. At sell fill, shares are already removed and a receivable is created; sell settlement collects cash without removing the shares again.

### 15.3 Chart boundary

Recharts uses numeric chart coordinates. If exact-money strings need a numeric display projection, first apply a documented scaling/range check and keep the original exact values for labels/tables. A rounded chart coordinate must never flow back into an order, fee, balance or export payload.

If only current values exist, do not fabricate a historical equity curve. Add a chart only when the API provides the required series or a separately approved aggregation source. Do not aggregate a single paginated page and label it the whole account.

## 16. Community, research and moderation

### 16.1 Community screens

Support feed paging, post detail, replies, reactions, follows, blocks and reports using verified operations. Store a text draft locally within its screen unless a separate draft-retention decision exists. Preserve the draft on a recoverable error, but clear it on user change.

Edits create revisions. Send the required expected version and show an edit conflict if the post changed. Do not overwrite another revision automatically. Reports must identify the revision the user actually saw, not only the current post ID.

Hidden/held/removed content must follow server visibility. Do not reveal text cached before a restriction to another user. Handle deleted or moderated content when a detail page is already open. A post disappearing from a feed can be a valid visibility change, not a network failure.

### 16.2 Safe rendering

Render ordinary user text as React text. Do not insert it as raw HTML. If rich text or Markdown is approved, use a reviewed renderer and sanitizer, disable unsafe HTML/URLs, and test hostile content. Server moderation and safe browser rendering solve different problems; both are needed.

The backend screening now ignores invisible characters, but no word screening is complete. Avoid client-only moderation decisions that pretend to replace the backend policy. Use clear feedback for held content and explain that publication is pending review.

### 16.3 Research

Customer research views show published, authorized versions only. Display title, author, publication date, version and attachments as exposed by the API. A draft must not appear because the frontend fetched a broader staff list.

Publisher screens can cover draft creation, revision, upload, review and publication only where those operations exist. Disable publication while required files are not clean. Show scheduled publication or pending processing accurately. Do not make an upload scan result editable in a normal form.

### 16.4 Moderation workspace

Show the reported revision, permitted evidence, reason, current restrictions and allowed actions. The actions are KEEP, HIDE, REMOVE, WARN and RESTRICT, for the MODERATOR role: `POST /staff/moderation/revisions/{postRevisionId}/actions` with `action`, `reason`, and optionally `reportId` and `restriction`.

Require a reason where the backend requires one. Show restriction dates and current effective state. Use server decisions for expired/revoked restrictions; a missed browser timer must not keep a restriction active. After an action, reload the item and audit-visible result instead of assuming the whole queue is unchanged.

## 17. Documents, uploads and exports

### 17.1 Upload lifecycle

Present user-facing states for selected, uploading, processing/scanning, ready, rejected and failed. Map actual server statuses into these labels rather than inventing database enum values.

1. Validate the allowed file type and size. Post attachments: PNG, JPEG, WebP or PDF. Research files: PDF only.
2. Send the file itself as the request body, with its own type as Content-Type (`body: file`, `'Content-Type': file.type`). Use `POST /uploads` for customers and `POST /staff/research/uploads` for publishers. Do not use `FormData`.
3. The answer is `202` with a `fileId`. A completed network upload does not mean the file is clean.
4. Poll `GET /uploads/{fileId}` with a bounded loop until `status` leaves `PENDING`: `CLEAN`, `BLOCKED` or `FAILED`.
5. Enable download/publication only when the server says the file is usable (`usable: true`).
6. On rejection/failure, show a safe reason and a supported replacement action.

The default limits are 10 MiB for a PDF, 5 MiB for an image, and 20 uploads per hour. They are backend settings, so also handle `413 FILE_TOO_LARGE` (with `maxBytes`) and `429 TOO_MANY_UPLOADS`. Client MIME/extension checks improve feedback and cannot certify file content. Never send `clean: true` to bypass scanning.

Uploads are off unless the backend sets `UPLOADS_ENABLED=true`; until then they answer `503 UPLOADS_DISABLED`. ClamAV must be running for the corresponding integration flow, or scans end `FAILED`. Do not mark failed scan jobs as successful demo uploads.

### 17.2 Financial documents

The backend generates confirmations and monthly statements. The UI lists their type, account/run, period and status. Do not enable a download before the server reports readiness.

Use the authenticated file endpoint, check the response, create an object URL from the blob when needed, trigger a safe download and release the URL after it is no longer used. Keep the token out of the download URL. Handle 401/403/404 and missing files without replacing the document with a browser-generated statement.

The backend streams downloads from disk, with a `Content-Length`. Browser blob downloads still use memory in the tab; agree size limits and test them. Do not promise streaming performance because the frontend uses `fetch`.

Acceptance includes checking that the backend PDF has its simulation banner on every page (“SIMULASI - BUKAN DOKUMEN EFEK RESMI”, or “SIMULATED - NOT A REAL SECURITIES DOCUMENT” in English) and shows the correct run/period and financial content. A frontend “download succeeded” event does not verify the PDF's accounting.

### 17.3 CSV reports

Only export data the current user is authorized to see. Label whether an export contains the current page, filtered loaded results, or a complete server-provided report. Do not call a partial list “all transactions”.

Use canonical exact amounts in data cells. Escape embedded quotes, commas and line breaks using proper CSV quoting. Apply a documented spreadsheet-formula defence to untrusted text beginning with formula-control characters, including leading whitespace/control cases. Handle validated numeric fields separately so a negative P&L stays numeric rather than being confused with an untrusted formula.

Include useful headings, dates, run context and a simulation marker. Test Indonesian text and spreadsheet opening. Revoke temporary object URLs. Do not log exported private rows.

## 18. Notifications, support and settings

### 18.1 Notifications

Read notices and mark them read through owned-resource operations. Refresh the unread count after changes. Opening a notice should fetch the current authorized target; its text does not prove that an order settled.

Build the preference screen from `GET /me/notification-preferences`. Each row has `category`, `channel`, `enabled`, `locked`, `requiresConsent`, `consentGiven` and `deliveryAvailable`:

- Show a `locked` row as always on. SECURITY is an example.
- Show a row as unavailable when `deliveryAvailable` is false. That is the case for PUSH unless the backend switches it on, and even then nothing reaches a device yet.
- MARKETING is off by default and needs consent first.
- Community notices can be switched off in the app. Moderation notices about the user's own content still arrive; say so next to the switch.
- Each channel follows its own switch: turning off in-app notices does not stop e-mail.

### 18.2 Support

A case page includes subject, status and permitted messages. The API has no support attachments. The text limits are in section 11.3. Preserve a failed message draft for retry within the same user context. Prevent repeated accidental submissions in the UI: the support routes do not use an Idempotency-Key.

The staff list shows the open queue, the agent's own cases, or both, also for ADMIN. ADMIN can open any case by its id, but no list shows every case. Show a permission error rather than working around that boundary.

### 18.3 Preferences and settings

Separate local presentation preferences from server account preferences. A theme change may be local; notification permissions and consent changes need the server. On save failure, retain an unsaved indicator or roll back the display. Do not show a green success toast before a committed response.

Device/session pages must distinguish “this device”, “this session”, and “all sessions” according to actual operations. Account deletion, retention changes and data export are not assumed to exist because a generic settings template contains them.

## 19. Staff operations and observability

### 19.1 Service controls

Display the current environment and control state before changing it. Require a deliberate action and reason. Do not put a control toggle in a reusable component that fires a request merely when it mounts or receives new props.

Read the switches with `GET /staff/ops/service-controls`. Change one with `PUT /staff/ops/service-controls/{serviceCode}` and `action` (`DISABLE` or `ENABLE`), `reason`, and optionally `expiresAt` and `incidentId`.

| Switch | Who may change it | Effect while off |
| --- | --- | --- |
| ORDER_SUBMISSION | TRADING_OPS, SECURITY_OPS, ADMIN | No new orders (`503 SERVICE_PAUSED`). Cancels, matching and settlement go on. |
| SIMULATED_TRANSFERS | TRADING_OPS, SECURITY_OPS, ADMIN | No new top-ups or withdrawals. |
| MARKET_DATA | TRADING_OPS, SECURITY_OPS, ADMIN | No new quotes. Accepted orders wait for a fresh quote. |
| AI | AI_OPS, SECURITY_OPS, ADMIN | Nothing to pause yet; the assistant is unbuilt. |
| COMMUNITY_POSTING, UPLOADS | SECURITY_OPS, ADMIN | No new posts, or no new uploads. |

Do not hide cancellation or claim that settlement stopped when ORDER_SUBMISSION is off. Put the effect in the confirmation text.

Incidents have their own operations under `/staff/ops/incidents`: list, open, view and record a step. A switch may name an `incidentId`; the incident must be for the same service and not closed, or the answer is a 400 with the issue `INCIDENT_NOT_USABLE`. The steps staff follow are in `docs/runbooks/incident.md`. Tell staff in the form not to write customer data in incident text.

### 19.2 Status page

Show available server metrics such as queue age, worker heartbeat, readiness and validation findings. A green API check is not proof of worker health. `GET /staff/ops/status` (TRADING_OPS, SECURITY_OPS, ADMIN) returns the `attention` codes and the outbox, settlement, unknown-order, market, document, email, scan, validation and database-pool figures. A missing metric must display as unavailable, not zero.

For dead-event replay, show the original event identity, safe reason and replay result. Warn within the workflow when the server says delivery might already have occurred. Do not create a new event ID to bypass deduplication. Do not add a generic delete-queue action.

### 19.3 User tools

SECURITY_OPS and ADMIN can find a user by exact username and see the status, staff roles and number of open sessions (`/staff/users`). They can also:

- suspend or reinstate the user: `PUT /staff/users/{userId}/status` with `SUSPENDED` or `ACTIVE`. Suspending ends every session at once;
- end every session without suspending: `POST /staff/users/{userId}/sessions/revoke`;
- remove a staff role: `POST /staff/users/{userId}/roles/{userRoleId}/revoke`.

Each action needs a reason of 10–400 characters and is audited. Only ADMIN can change another staff user or remove an ADMIN role, and nobody can change themselves (`SELF_CHANGE_NOT_ALLOWED`). Ask for confirmation and name the user in the dialog.

### 19.4 Frontend diagnostics

Capture safe event categories, route templates, build ID, timing, API status/code and request ID. Do not log tokens, raw bodies, OTPs, full query strings, private messages or personal account labels.

Keep an error boundary around page content so an unexpected rendering failure has a safe fallback. It does not replace explicit asynchronous error handling. A crash fallback must not claim an in-flight order failed; retain the recovery path.

## 20. AI and future integrations

The entire AI assistant is unbuilt, and decision D13 says so: there are no AI routes, no provider and no retrieval. Only the AI service switch and the AI tables in the database exist. Do not connect an external model directly from the browser to make the feature appear complete. API keys remain on the backend.

Before enabling AI, require backend support for owned conversations, current purpose-specific consent, approved model releases, authorized retrieval, read-only tools, source provenance, quotas, failures and evaluation evidence.

A future AI screen must:

- Show citations tied to approved source versions and make them inspectable.
- Distinguish factual claims, calculations, interpretation and limitations.
- Explain insufficient evidence instead of inventing an answer.
- Stop new personal-data use after consent revocation according to server boundaries.
- Avoid automatic trading/funding/cancellation actions.
- Keep provider errors safe and preserve conversation ownership.
- Link stock mentions to instrument pages rather than directly to an order ticket.

A demo fixture may be used in isolated component tests or a clearly labelled design preview. It must not be presented as a live AI integration or counted as accepted product functionality.

## 21. Mobile learning and product boundary

### 21.1 Session 11 exercise

Create a separate React Native + JavaScript learning example when needed for the course. Expo is an optional workflow, not a replacement for the selected stack. The exercise contains a synthetic balance card, show/hide balance action, three touch-friendly quick actions, and a FlatList of synthetic activity. Reuse appropriate pure formatting/validation logic, but use native components and styling.

| Web | Native adaptation |
| --- | --- |
| div/section | View and a verified safe-area setup. |
| Text inside HTML | Text component for visible strings. |
| button/onClick | Pressable/onPress. |
| input/onChange | TextInput/onChangeText. |
| CSS/Tailwind | StyleSheet and native layout primitives in the lesson. |
| Long mapped list | FlatList with stable keys and bounded rendering. |
| Browser route | Native stack/tab routing when that scope is introduced. |

The slides' exact Expo/React Native version labels and safe-area APIs must be checked against the selected SDK before implementation. Do not promise a specific SDK is installed based on the PDF.

### 21.2 Full mobile product

React Native + JavaScript is the confirmed mobile stack. The framework choice is settled; the mobile feature scope and release date still need acceptance. Use `.jsx` screens/components and `.js` services, state, validation and navigation configuration, following the chosen template's JavaScript conventions. Choose a compatible Expo or native CLI workflow based on the existing project and required device capabilities.

Keep the mobile project in its existing location, or use a separate `mobile/` directory for a new application. Use JavaScript application files with the selected workflow's compatible Babel/Metro setup. Preserve its required entrypoint, such as `index.js`. If a starter includes TypeScript source, convert that source and its configuration as described in section 4.4 before adopting it. Do not copy the web Vite configuration, browser-only APIs or web React version into the native project.

Require JavaScript linting, runtime validation and behaviour tests for mobile. Select the native component-test setup supported by the chosen template; web jsdom tests do not prove native rendering. Record Android/iOS targets, supported OS versions, build steps and device-test evidence in a mobile README.

The mobile API base must be reachable from the emulator or physical device; the device's `localhost` is not the development computer. Native sign-in differs from the browser: send `clientType: "MOBILE"` and a 43-character `deviceKey` that the app keeps, and the refresh token comes back in the JSON answer instead of a cookie. Select secure credential storage with the chosen mobile workflow; do not store tokens in ordinary unencrypted app storage. Backend authorization remains mandatory.

Include device identity, deep links, keyboard/safe areas, accessibility and real-device testing. Verify shared exact-money helpers on the selected JavaScript engine, including BigInt support. Web success is not native acceptance evidence. Push and biometric features need real backend/device support and cannot be inferred from an Expo demonstration.

## 22. Local setup and repository commands

### 22.1 What must exist first

The team must provide the actual repository URL, tested Node/npm versions, frontend package lockfile, public environment example, backend README/RUN-AND-TEST instructions, current OpenAPI, fictional account enrolment method and known backend limitations.

This document does not provide database credentials. Do not put Oracle, JWT signing, SMTP or AI secrets in the frontend environment. The backend's Python schema generator replaces the older guide's proposed Flyway path; do not set up a second migration system for the browser project.

### 22.2 One-time frontend bootstrap

Only use this when creating a new `frontend/` directory. Do not run it over an existing application.

```bash
npm create vite@8 frontend -- --template react
cd frontend
npm install --save-exact react@19 react-dom@19 react-router@7 zustand@5 immer recharts
npm install -D --save-exact vite@8 @vitejs/plugin-react tailwindcss@4 @tailwindcss/vite@4
npm install -D --save-exact vitest jsdom @testing-library/react @testing-library/user-event @testing-library/jest-dom
```

These are candidate bootstrap commands for the course's major-version direction, not an installed/tested dependency set. The owner must confirm available package versions and peer/engine compatibility, select compatible exact versions where required, and commit package.json plus package-lock.json. `--save-exact` records resolved direct versions; the lockfile records transitive versions. The scaffold may include additional dependencies that also need review.

After the initial lockfile is accepted, teammates use `npm ci`. They should not rerun bootstrap or update packages during ordinary setup. Record versions in `docs/run-and-test.md`, including operating system and any native dependency limitations.

### 22.3 Vite and Tailwind reference configuration

The following is a reference `vite.config.js`. It adds an optional local proxy so browser requests can use `/api/v1`. This is development infrastructure, not a production proxy deployment.

```js
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
  },
});
```

If the API runs elsewhere, change the local target through a documented development setting. Do not disable HTTPS verification against a deployed API. The proxy must keep the `/api/v1` path, because the cookies are limited to `/api/v1/auth`. Check refresh-cookie Domain/Path/Secure behaviour with the chosen proxy; a proxy does not automatically repair an incompatible auth contract.

The test setup should register matchers and cleanup explicitly:

```js
import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
```

Tests that use fake timers must restore real timers. Store-based tests must reset stores and any persistence between cases. A shared setup alone cannot clean every test-specific resource.

Use the JavaScript `react` template and retain its compatible React plugin and ESLint setup. This guide does not require a TypeScript compiler, `tsconfig` files or a `typecheck` script. For a new app, use the package scripts in section 22.6. For an existing app, review dependencies and remove obsolete TypeScript-only configuration after conversion rather than deleting packages blindly.

Keep browser support compatible with the BigInt literals in section 11 and verify the exact-money helpers in each supported browser or native engine. A successful Vite build does not validate live API payloads; the runtime validators and tests remain required.

### 22.4 Public configuration

Example frontend `.env.example` for the local proxy approach:

```dotenv
VITE_API_BASE_URL=/api/v1
VITE_APP_ENV=DEV
VITE_ENABLE_AI=false
VITE_ENABLE_PUSH=false
```

Parse booleans explicitly. `Boolean('false')` is true and must not enable a capability. Validate the API base and environment at startup. A missing production API setting must not fall back silently to a developer's localhost.

Feature flags hide or expose UI only. The server remains responsible for capability controls and permission checks. Enabling a flag cannot create an unavailable endpoint.

Use `.env.local` for local public configuration overrides. Commit the example, not populated private backend settings. VITE-prefixed values are public build inputs. Restart the dev server after changing them and rebuild production artifacts when their values change.

### 22.5 Running the integrated app

1. Follow the current backend README/RUN-AND-TEST for Oracle provisioning, the Python schema generator, reference data and fictional fixtures.
2. Verify the dedicated development database connection and backend readiness.
3. Start the API in one terminal using its existing `npm run dev` script.
4. Start the worker in another terminal using its existing `npm run worker:dev` script.
5. Start Mailpit for verification/notification flows and ClamAV for upload tests, following the backend setup.
6. From `frontend/`, run `npm ci`, prepare `.env.local` if needed, then `npm run dev`.
7. Open the frontend and test login, account selection, one read operation and logout.
8. Verify worker progress before testing fills, settlement or generated documents.

For a new frontend environment copy, Bash uses `cp .env.example .env.local`; PowerShell uses `Copy-Item .env.example .env.local`. Commands below run inside `frontend/` unless stated otherwise.

### 22.6 Required frontend scripts

| Script | Command or contract |
| --- | --- |
| `dev` | `vite` |
| `build` | `vite build` |
| `preview` | `vite preview` for local production-build inspection. |
| `lint` | ESLint across JavaScript source/config/tests with React Hooks rules enabled; keep the compatible setup from the `react` template. |
| `test` | `vitest` for local watch mode. |
| `test:run` | `vitest run` for a single CI run. |
| `test:coverage` | `vitest run --coverage` only after a compatible coverage provider is installed. |
| `test:e2e` | A real browser runner only after configured; not an empty success script. |
| `check:api` | A real contract/drift check only after its input and implementation exist. |

The backend's own npm scripts are not proof that frontend scripts already exist. Do not copy backend Jest commands into the Vitest project without a reason.

A second developer should be able to clone, configure, run and test the same flow using the committed instructions. Record a clean-clone result before calling setup complete.

## 23. Tests and acceptance evidence

### 23.1 Test layers

| Layer | Tool/dataset | What it proves |
| --- | --- | --- |
| Static checks | ESLint and React Hooks rules | Common JavaScript and hook mistakes; does not validate live JSON. |
| Pure helpers | Vitest, synthetic values | Parsing, formatting, date/ID boundaries, validators, CSV escaping. |
| Components | Vitest + RTL + user-event + jsdom | What users see and can activate; field errors, states, keyboard-friendly controls. |
| API adapters | Mocked fetch/fixtures from reviewed contract | URL/body/header mapping, 204 handling, error normalization, cancellation. |
| Integrated browser | Real browser against TEST API/worker | Cookies, navigation, account isolation, real financial status and document flows. |
| Backend guarantees | Existing Oracle suites and recovery tests | Ledger/locking/worker correctness; frontend mocks cannot prove these. |
| Manual accessibility/device | Browser and actual supported devices | Responsive layout, focus, zoom, touch and native behaviour where in scope. |

Prefer queries by role and accessible name or label. Use `findBy*` for asynchronous appearance and `queryBy*` for absence. Await user interactions. Assert behaviour, not internal variable names or Tailwind class order. Use Arrange–Act–Assert so another team member can read the test easily.

### 23.2 Minimum course demonstrations

Session 10 asks for four or more tests; Session 12 uses three to four. Use at least four meaningful cases for course evidence: a status/amount component, invalid form submission, failed API read with retry, and a protected-route redirect. These are a floor, not enough coverage for BIONS financial flows.

### 23.3 BIONS acceptance matrix

| ID | Scenario | Required result |
| --- | --- | --- |
| FE-SETUP-01 | Fresh clone and documented environment | Install, lint, tests and build succeed with recorded versions. |
| FE-UI-01 | 375/768/1280 layouts, 1.5× text | No lost actions or unreadable confirmation values; no unintended page overflow. |
| FE-UI-02 | Keyboard and dialog navigation | Focus is visible, controls are labelled, and focus returns after closing. |
| FE-UI-03 | Simulation identification | Label remains visible on public/private/loading/error screens. |
| FE-ROUTE-01 | Deep-link refresh and browser Back | Correct page/filter restored without server 404 or lost route context. |
| FE-ROUTE-02 | Invalid/unsafe ID and unknown URL | Safe missing-resource/not-found state; no malformed request loop. |
| FE-AUTH-01 | Initial session check | Private data does not flash before identity is confirmed. |
| FE-AUTH-02 | Customer new device and staff login | Required verification cannot be skipped by direct navigation. |
| FE-AUTH-03 | Concurrent reads receive 401 | Supported single refresh, bounded replay, no refresh loop. |
| FE-AUTH-04 | Logout while refresh/read is pending | Late result cannot restore auth or private data. |
| FE-AUTH-05 | Two users use one browser | No old private rows, drafts or download links appear. |
| FE-AUTH-06 | Two tabs rotate refresh / revoked session | Agreed backend policy holds; no token persistence workaround. |
| FE-API-01 | 204, non-JSON error, array/object details | Safe parsing and normalized errors; no white screen. |
| FE-API-02 | 429 with seconds/date/missing Retry-After | Correct bounded guidance; no fabricated countdown. |
| FE-DATA-01 | Slow A response arrives after switching to B | Only B's data can populate B's screen. |
| FE-DATA-02 | Loading, error, empty, success | Each is distinct; failed reads never become empty success. |
| FE-DATA-03 | Refresh fails after successful load | Old data retained only in the same context with stale labels. |
| FE-DATA-04 | Polling, unmount, hidden tab | No overlapping loops or leaked timers; appropriate resume refresh. |
| FE-MONEY-01 | Large exact decimals and signed P&L | Exact parsing/formatting round trips, no unsafe Number conversion. |
| FE-MONEY-02 | Null versus zero | Missing value displays unavailable; actual zero remains zero. |
| FE-TEXT-01 | Long multibyte input | Correct known byte limit feedback; server still validates. |
| FE-ORDER-01 | Double-click confirm | One frozen intent and key; no accidental duplicate send path. |
| FE-ORDER-02 | Commit succeeds but response is lost | Same key resolves original order; no new order created. |
| FE-ORDER-03 | Change price after a rejected intent | New review/key; original uncertain intent cannot be overwritten. |
| FE-ORDER-04 | Partial fill then DAY expiry | Filled portion retained; remainder shown expired; obligations preserved. |
| FE-ORDER-05 | Fill wins cancellation race | Current fill shown; no optimistic cancellation or share release. |
| FE-ORDER-06 | Unexpected order state / UNKNOWN | Honest unresolved state; no invented successful outcome. |
| FE-RUN-01 | Reset blocked by obligations | Actionable blockers; old history and context remain. |
| FE-RUN-02 | Old tab submits after reset | Closed-run response handled; no automatic resubmission into new run. |
| FE-FUND-01 | Pending/completed withdrawal | Hold/status accurate; no double subtraction in UI. |
| FE-VALUE-01 | Worked accounting fixture | Display agrees with server values at each step. |
| FE-VALUE-02 | Missing price or returnPercent | Incomplete/stale valuation or unavailable return; no fake loss or 0%. |
| FE-CONTENT-01 | Edit after another revision/report | Conflict handled; report binds the seen revision. |
| FE-CONTENT-02 | Held/removed content and hostile text | Visibility preserved; no unsafe HTML execution. |
| FE-FILE-01 | Upload pending, rejected, scanner offline | No premature publication/download or fake clean state. |
| FE-FILE-02 | Authorized PDF and missing file | Correct download handling; clear failure without substitute statement. |
| FE-CSV-01 | Quotes, commas, newlines, formulas, Unicode | Valid safe export with accurate scope and exact amounts. |
| FE-STAFF-01 | Role changes / unauthorized control | UI handles denial; no ADMIN bypass or unsupported raw-SQL action. |
| FE-NOTICE-01 | Unsupported push or preference separation | No misleading working switch or browser permission prompt. |
| FE-RELEASE-01 | Production build and supported route refresh | Build artifact works; API paths do not return SPA HTML. |

Tests relying on server capabilities must be marked blocked/skipped with a reason and owner, not counted as passes. At `62fc226` the backend has a test for every acceptance ID except AI-01 to AI-03 (the assistant is unbuilt), including TRADE-06 and a test that kills a real worker process. Still untested are a commit whose result is unknown (D04) and the fixes named in section 2.3. Frontend tests complement those gaps; they do not close them by themselves.

### 23.4 End-to-end demonstrations

Use a protected TEST clock/fixture mechanism if the backend supports one. Do not add a public fast-forward-settlement button.

1. Register/sign in, verify device, complete required onboarding, select account/run.
2. Read market data, submit a buy, show held cash, fill and eventual settlement.
3. Attempt to sell unsettled shares or withdraw held funds and show the correct denial.
4. Sell settled shares, observe receivable, settle and withdraw virtual funds.
5. Partially fill then cancel/expire the remainder and inspect documents.
6. Simulate a lost response and recover the original order using the same intent key.
7. Publish/edit/report a post and moderate the reported revision under a different permitted test role.
8. Read research, upload a permitted file through scanning, and download an authorized document.

AI is excluded until its backend release gate is met. Show it as planned, not as a completed journey.

### 23.5 Evidence record

For each accepted feature, record frontend commit, backend commit, OpenAPI version/hash, dependency lockfile, environment, fixture/run, clock/calendar setup, commands, results and sanitized screenshots/reports. Record actual user testing separately from automated checks. A demo viewed by the development team is not automatically a user-validation study.

## 24. Build, deployment and release

### 24.1 Local release sequence

```bash
npm ci
npm run lint
npm run test:run
npm run build
npm run preview -- --port 4173
```

Run configured browser tests separately. The preview runs on another port than the dev server: add `http://localhost:4173` to the backend's `CORS_ORIGINS`, or refresh and logout answer `403 ORIGIN_NOT_ALLOWED`. Inspect the production build, not only the dev server. Test direct entry and F5 on a nested route, missing API responses, login/cookies and static assets.

### 24.2 Hosting boundary

The frontend build produces static assets. A static host or Nginx can serve them. Vite preview is for local inspection, not the production application server.

Prefer a common production origin with `/api` forwarded to Express. Configure the reverse proxy so `/api/*` errors remain API responses and only UI navigation receives the SPA fallback. Do not copy a blanket rewrite over API/download routes.

Check HTTPS, cookie attributes, CORS, trusted proxy configuration, CSP and asset caching together. Give versioned static assets long cache lifetimes and use a suitable revalidation policy for index.html. Do not cache private API data in a service worker without a separate reviewed design. Offline trading is outside scope.

Production hosting, registry, TLS, backups and targets are still open under D15. A frontend deploy does not close those decisions. Use a labelled demo environment until the combined release requirements are satisfied.

### 24.3 CI requirements

| Stage | Required result |
| --- | --- |
| Install | Exact supported runtime and committed lockfile. |
| Static checks | JavaScript ESLint and Hooks checks pass; documented contract changes reviewed. |
| Unit/component/API-adapter tests | Required suites execute and pass; reports retained safely. |
| Production build | No missing assets or secret values; build metadata recorded. |
| Integrated browser tests | TEST API and worker ready; required scenarios actually execute. |
| Dependency/security review | Findings triaged; no forced blind upgrade or hidden skipped suite. |
| Preview smoke | Direct nested route, auth flow, one authorized read, simulation label. |
| Release | Tested artifact promoted with backend/API compatibility recorded. |

The backend CI fails when an Oracle or scanner test is skipped (`INTEGRATION_REQUIRED=true`), scans the repository and image for secrets, keeps the test reports and records the image digest. It does not scan the image for known vulnerabilities. Still require evidence that the integration suites ran on the backend commit you release with.

### 24.4 Rollback

Record the frontend artifact/build ID and compatible backend version range. If a UI release fails, revert to a compatible tested artifact. A frontend rollback does not undo an already committed order or database migration.

After rollback, recover uncertain intents and refresh state from the server. Do not delete browser recovery records merely to make the error disappear. Use forward fixes when the previous frontend cannot understand the deployed API.

## 25. Delivery plan and team workflow

### 25.1 Build in complete slices

| Slice | Scope | Evidence before expansion |
| --- | --- | --- |
| FE-A: foundation | Tooling, tokens, Atomic components, routes, HTTP contract, sign-in/verification | Clean setup, protected routes, safe errors, no token persistence. |
| FE-B: read workspace | Account/run selection, market, cash, holdings, orders | Ownership/context switching, four read states, exact formatting. |
| FE-C: trading flow | Order ticket/review, funding, cancellation, receipt recovery, reset | Real API/worker flow, duplicate protection, uncertain outcome and race handling. |
| FE-D: account services | Watchlists, statements, notifications, support/settings | Authorized documents, preference limitations, recoverable failures. |
| FE-E: content and staff | Community, research, uploads, moderation, operations | Revision/visibility controls, scanner flow and role checks. |
| FE-F: release and course demo | Browser tests, accessibility, production build, demo rehearsal | Required evidence and honest scope declaration. |
| Later | Full AI and native app | Backend readiness, separate decisions and evaluation/device tests. |

The earlier project window was four people and 3.5 weeks. It is not confirmed as the current frontend deadline. Do not promise every slice inside that window without estimating and agreeing a dated acceptance scope. A narrow demo may stop after the trading flow plus selected read/content screens, with remaining work visible in the backlog.

### 25.2 Working allocation

| Person from earlier planning | Proposed responsibility | Collaboration needed |
| --- | --- | --- |
| Ilham | Scope, decisions, acceptance, demo coordination | Confirm priorities and actual availability. |
| Athiya | Frontend implementation and UI tests | Backend contract review with Jo. |
| Jo | Backend integration, defects, OpenAPI and TEST setup | Help reproduce auth, trading and worker issues. |
| Farel | Future AI contract/evaluation planning | Keep AI disabled until backend support exists; may assist testing/review where agreed. |

These are planning roles, not evidence of assigned or completed work. Each financial/auth change needs a reviewer who understands the relevant behaviour.

### 25.3 Definition of done

A feature is done when its scope and environment are explicit, its API contract is verified, its success and failure states work, required tests pass, accessibility checks are complete, and another developer can run it. Update the contract matrix, decision log and run guide in the same change.

A PR should explain the user problem, changed behaviour, endpoint dependencies, tests and known limits. Include screenshots for UI changes and a concrete example for money/recovery changes. Avoid claims such as “secure”, “production-ready”, or “all tests passed” without specific evidence.

## 26. Course assessment, CP3 submission and demo preparation

### 26.1 Rubric mapping

| Course criterion | Weight | BIONS evidence |
| --- | ---: | --- |
| Function and SPA routing | 25% | Login → account/dashboard → instrument/order → detail → logout; deep links and safe validation. |
| Architecture and state | 20% | Atomic reuse, documented props/callbacks, local versus shared state, Zustand selectors and appropriate Immer. |
| API, auth and resilient UX | 25% | Services, cancellation, four read states, route guard, verified auth integration and synthetic demo data. |
| UI, testing and build | 15% | Responsive Tailwind UI, meaningful Vitest/RTL tests, clean build and usable preview/live URL. |
| Pitch and collaboration | 15% | Clear business value, working demonstration and visible team contributions. |

Session 12 gives a target of at least 80/100 and no uncaught console errors. Its minimum test count is an educational floor. Keep the broader BIONS acceptance matrix for product correctness.

### 26.2 Five-minute demonstration

- About 45 seconds: explain the practice-investing problem and simulation boundary.
- About 2 minutes 45 seconds: demonstrate login, dashboard, instrument/order flow, one validation or retry case, and a relevant result.
- About 1 minute 30 seconds: show architecture, tests and the value of the implementation.
- Prepare for two minutes of questions and answer unfinished-feature questions honestly.

Choose a TEST scenario that can finish within the demonstration. If settlement requires time advancement, disclose the protected test fixture mechanism. Do not claim that T+2 happens instantly in normal operation.

Prepare a local backup build and fictional test accounts. Freeze features before the final rehearsal. Verify nested-route refresh, API/worker availability and readable presentation zoom. Do not use an unlabelled mock when the real API is unavailable.

### 26.3 CP3 requirements and current assessment

The supplied **Checkpoint 3 | React Web MVP** slide asks the team to turn the prototype into a React web app connected to the backend. It names components, state, routing and API integration as the learning areas. The table below maps every work item and submission item on that slide.

**Current result: the guide covers the required work, but CP3 completion is not yet verified.** On 11 December 2026 the project repository held no frontend code: `frontend/` contained only this guide. No running frontend, deployed URL or frontend test report was available to review.

| ID | Requirement from the CP3 slide | Guide coverage | Evidence needed to mark it complete |
| --- | --- | --- | --- |
| CP3-W1 | Build a React web app based on the prototype. | Sections 3–6 and 26.4: components, visual rules, routes and prototype mapping. | Prototype reference, implemented screens and a comparison explaining changes. |
| CP3-W2 | Implement the main business flow and core features. | Sections 1, 13–18, 25 and 26.5: accepted MVP scope and complete user journeys. | A working journey with a useful result, plus a feature list showing completed and deferred work. |
| CP3-W3 | Integrate REST APIs and login. | Sections 8–12 and 26.7: real contracts, sessions, permissions and request handling. | Successful real login, protected reads and a saved action through the backend; failure behaviour and logout also demonstrated. |
| CP3-W4 | Test the main application flows. | Section 23: unit/component tests and integrated browser scenarios. | Dated results for the submitted commit, including expected results, actual results and unresolved defects. |
| CP3-W5 | Prepare a demo or deployment version. | Sections 22, 24 and 26.8: reproducible setup, build and deployment checks. | A working build and reachable demo/deployment URL with its required backend services available. |
| CP3-S1 | Submit the React source repository and README. | Sections 4, 22 and 26.6: repository structure, commands and README requirements. | Accessible repository URL, submission commit/tag and a README that another person has followed. |
| CP3-S2 | Submit the web demo/deployment URL. | Sections 24 and 26.8: hosting and access checks. | The exact URL, tested using the intended reviewer access method. |
| CP3-S3 | Submit screenshots or a demo recording showing the main flow and API integration. | Sections 23.5, 26.2 and 26.7: evidence records and demonstration steps. | Accessible screenshots or recording, labelled with the build and showing the backend connection. |

The CP3 slide does not give scoring weights, a minimum test count or a required demo length. The weights and timing in sections 26.1–26.2 come from Session 12. Keep those sources separate; do not describe the course rubric as a weighting printed on the CP3 slide.

The slide also does not require a full native mobile app, a particular AI provider, every backend feature, or production banking operations. Their inclusion depends on the accepted project scope and any additional instructor requirements. A paper-trading MVP can demonstrate a real backend integration while all funds and trades remain simulated.

### 26.4 Prove that the app follows the prototype

Before building screens, obtain the actual CP1/prototype link or file and record its revision. Compare the accepted user journey with section 6. Do not assume that the proposed route map proves prototype alignment.

Create `docs/prototype-mapping.md` in the frontend repository. Use one row per accepted screen or meaningful step:

| Prototype reference | User task | Implemented route/component | Change and reason | Review evidence |
| --- | --- | --- | --- | --- |
| Record the actual frame/page ID. | Explain what the user needs to do. | Record the implemented route and key component. | State whether it matches, changes, combines or defers the prototype step. | Link a screenshot, reviewer decision and date. |

Check navigation order, labels, primary actions, visible information, validation and the result of each action. Include desktop and narrow-screen comparisons where the layout changes. Add loading, empty and error states even if the original prototype only showed successful screens. Explain these additions in the mapping.

A prototype change is acceptable when the team records why it helps the user or is required by the real API. If it removes a promised core feature, agree the scope change before claiming that CP3 fulfils the original prototype. FE-D01 stays open until the prototype has actually been inspected.

### 26.5 Freeze a clear and achievable CP3 scope

Use FE-D18 to record the accepted scope, owner, due date and acceptance evidence. The following is a **proposed demonstration scope**, not proof that the team or instructor has accepted a reduction of the original BIONS concept:

1. The user signs in through the real backend, including the applicable verification step.
2. The user selects an authorized paper account and simulation run, and sees server-provided virtual cash.
3. The user opens the market and an instrument detail screen.
4. The user enters a paper order, sees validation and reviews the proposed action.
5. The user confirms once; the app sends the real request and shows the server's accepted or rejected result.
6. The user opens order details, refreshes the screen and sees the persisted order. Show an updated holding only after the backend actually reports a fill.
7. The user sees one failure case handled clearly, then logs out. Protected data is cleared and protected routes require login again.

Use a clearly labelled pre-funded fictional account when funding is outside the accepted demo scope. If funding is included, it must use the real virtual-funding API. Prepare the market/worker fixture so the chosen order behaviour is repeatable. An accepted order is not automatically a filled or settled order.

For community, research, support, staff tools and AI, record whether each feature is **included**, **deferred**, or **blocked**, with a reason and owner. If the accepted prototype promises one of these as a core feature, it must be implemented or explicitly re-scoped. A disabled button or mock response does not complete a promised backend feature.

### 26.6 Required README and source repository

The source repository must contain the actual React implementation, package manifest, lockfile, required tool configuration, tests and public environment example. Keep secrets, local dependencies and private customer data out of the repository. In a monorepo, state the exact frontend directory and link its README from the root README.

Write the README so a reviewer can start from a fresh clone:

1. **Project purpose:** the user problem, intended user and paper-trading boundary.
2. **MVP scope:** implemented features, deferred features and known limitations.
3. **References:** prototype link/revision, this guide and the verified API specification path/revision.
4. **Stack:** tested Node/npm versions and the frameworks used; point to the lockfile for exact dependency versions.
5. **Prerequisites:** backend/API/worker setup and any services needed by the selected demo, such as Oracle or an email test inbox.
6. **Installation:** actual clone URL, frontend directory and tested commands, including `npm ci` for an existing lockfile.
7. **Environment:** how to copy the public example, what each variable means and the required frontend/API origins. Never put a secret in a `VITE_` variable.
8. **Run and build:** actual development, test, lint, build and preview commands. Explain the chosen ports and backend startup order.
9. **Reviewer access:** how to obtain a fictional demo account and complete any verification step, without publishing passwords or tokens in the repository.
10. **Main journey:** the demo steps, starting state, expected results and simulation constraints.
11. **Testing:** commands, test coverage by behaviour, latest evidence location and any blocked checks. A test that was skipped is not a pass.
12. **Deployment:** the exact demo URL, environment requirements, SPA fallback behaviour and frontend/backend revision identifiers.
13. **Team and evidence:** responsibilities, prototype mapping, screenshots/recording, test results and submission record.
14. **Troubleshooting:** common setup, login, API, worker and route-refresh problems with useful checks.

Ask another team member to follow these instructions from a clean checkout. Fix missing steps before marking CP3-S1 complete. A README copied from a template without working project commands is not sufficient.

### 26.7 Capture evidence of the flow and API integration

A polished screenshot alone does not prove that the app uses the backend. Capture a connected sequence. Screenshots are allowed by the CP3 slide; a short recording is often easier to follow. Either format should show:

| Evidence | What to show | What it proves |
| --- | --- | --- |
| Login and access | Successful real login and the protected dashboard; show any required verification without exposing the code. | The user can start an authenticated session. |
| Backend read | A market/account screen and a redacted Network view or integration trace showing the actual method, path and response status. | Displayed data comes through the real REST API. |
| Backend write | Order review, request outcome and returned order identifier. | The main action reaches the backend. |
| Persistence | Reload the order detail and show the same identifier and authoritative status. | The result survives a client refresh. |
| Failure and logout | A meaningful validation/API failure, useful recovery, then protected-route behaviour after logout. | The app handles more than the successful path. |
| Test record | Test command/report, date and matching submission commit. | The submitted version has recorded checks. |

Remove Authorization headers, cookies, passwords, one-time codes and personal details from screenshots or recordings. Use fictional demo data. Do not attach an unreviewed HAR export, because it may contain credentials. Browser DevTools is an optional way to show integration evidence, not a requirement printed on the CP3 slide.

Store evidence in `docs/evidence/cp3/` or link accessible external files from the submission record. Suggested names are `01-login.png`, `02-market-api.png`, `03-order-result.png`, `04-order-after-refresh.png`, `05-failure-logout.png`, and `demo.mp4`. Use only the files actually captured; names are examples, not existing artifacts. Add short captions explaining action, expected result, actual result and frontend/backend revisions.

### 26.8 Submission record and final checks

Create `docs/cp3-submission.md`. Fill it with real values before submission:

| Field | Required content |
| --- | --- |
| Project and scope | BIONS React web MVP, accepted features and explicit simulation label. |
| Source | Repository URL, frontend directory and exact commit/tag. |
| Run instructions | README link and the result of the clean-checkout test. |
| Prototype | Prototype reference/revision and mapping document link. |
| Demo | Exact web URL and the intended reviewer access method. |
| Backend | API environment, backend revision and required worker/services status. |
| Evidence | Screenshots or recording link, test report and capture date. |
| Limits | Deferred features, blocking defects and any controlled TEST behaviour. |
| Ownership | Team members, responsibilities and the person maintaining demo availability. |

Before handing it in:

- [ ] All eight rows in section 26.3 have evidence or an explicitly unresolved status.
- [ ] The reviewer can access the repository, README, URL and evidence links.
- [ ] The submitted commit matches the demonstrated build and test report.
- [ ] Login, the chosen main flow and logout work against the real backend.
- [ ] The API and worker remain available for the review period.
- [ ] A nested route still opens correctly after a browser refresh.
- [ ] The production build passes the section 24 checks; required tests pass without hidden skips.
- [ ] The prototype mapping and scope record explain any omitted core feature.
- [ ] Screenshots/recording show API integration and contain no credentials or personal data.
- [ ] Known limitations and the simulation boundary are clear to the reviewer.

A local preview is useful for rehearsal, but `localhost` is not a reachable URL for a remote reviewer. Because CP3 separately asks for a demo/deployment URL, provide a reachable environment. If only a local demonstration is possible, resolve the submission arrangement with the instructor; do not mark the URL requirement complete by supplying an unusable address. A demo environment does not by itself establish production readiness.

### 26.9 General quality checks beyond the submission list

The guide also covers concerns that make the MVP understandable and dependable: reusable components and clear state ownership (sections 4 and 7), responsive and accessible UI (section 5), loading/error/empty states (section 10), session and permission handling (section 9), exact money and duplicate-request recovery (sections 11–12), safe uploads and rendering (sections 16–17), and reproducible tests and releases (sections 22–24).

Apply these checks to the accepted scope. Do not expand CP3 into every future BIONS feature merely because the backend has many capabilities. Equally, do not drop money correctness, account isolation or authentication safeguards from a financial flow to save demo time. The required evidence should demonstrate a small complete product that behaves honestly.

## 27. Troubleshooting

| Symptom | Likely cause | First check |
| --- | --- | --- |
| White screen after API failure | Unhandled async error or wrong payload shape | Network response, mapper and error state. |
| Data from the previous account appears | Missing context/generation check | Request owner and abort lifecycle. |
| Balance becomes zero during outage | Fallback coerces missing value to 0 | Remove numeric default and show unavailable/stale. |
| Duplicate order after timeout | A new key was created for retry | Inspect original intent/receipt safely. |
| Order accepted but never fills | Worker, phase, quote/control or backend issue | Worker heartbeat and authoritative order status. |
| Cancellation says version conflict | Order changed during the request | Reload current order; do not optimistically release holds. |
| Login succeeds but refresh fails | Cookie/proxy/CORS mismatch; `403 ORIGIN_NOT_ALLOWED` means the page's origin is not in `CORS_ORIGINS` | Actual Set-Cookie and request behaviour without sharing tokens. |
| User is signed out while using two tabs | Both tabs refreshed with the same token (`REFRESH_TOKEN_REUSED`) | One refresh at a time across tabs (section 9.3). |
| Logged-out user reappears | Late refresh response restored state | Auth generation and in-flight logout handling. |
| Zustand update loop | Selector returns a new reference | Individual selectors or stable shallow selection. |
| Effects run repeatedly | Unstable dependencies or setter loop | Hooks lint and stable dependencies; do not disable StrictMode as a fix. |
| Tailwind class missing | Dynamically constructed class name | Complete allowlisted class strings and CSS import. |
| Recharts panel is blank | Parent has no usable dimensions | Explicit chart container dimensions and data state. |
| Refresh on detail route gives 404 | Static hosting lacks UI fallback | SPA rewrite without intercepting API routes. |
| Upload finishes but stays failed | Scanner unavailable or rejected content | Actual file state and ClamAV setup. |
| Upload is refused although the file is fine | The file was sent as `FormData` or without its own Content-Type | Send the file itself as the body (section 17.1). |
| Text with accents or emoji returns 400 | The text is over the byte limit, even if the character count is fine | Byte limits in section 11.3. A 500 here means the backend is older than `62fc226`. |
| Download opens login/HTML instead of PDF | Wrong auth/path or proxy fallback | Response status and Content-Type. |
| Tests pass while live flow fails | Mocks hide contract/cookie/worker issues | Integrated browser test against the recorded backend. |
| Build behaves differently from dev | Public environment or asset-path mismatch | Rebuild and inspect production preview. |

## 28. Decisions and unresolved contracts

Record owner, chosen behaviour, date, source, affected API and verification evidence for each item. “Documented” and “closed” are different states.

| ID | Decision/check | Proposed direction or completion condition |
| --- | --- | --- |
| FE-D01 | Existing prototype availability | Inspect before reusing or replacing its tooling; no source was supplied here. |
| FE-D02 | Exact runtime/package versions | Tested Node 24 patch, compatible React/Vite/Tailwind/router/test versions, committed lockfile. |
| FE-D03 | Language/style baseline | React + JavaScript confirmed by the user on 11 December 2026. Tailwind v4 remains the proposed styling baseline; verify actual tooling, JSDoc contracts and runtime validation. |
| FE-D04 | Actual API snapshot | Contract read at `62fc226` (128 operations). Record the backend commit you build against and recheck after each backend update. |
| FE-D05 | Browser session transport | Login, code, cookie, origin and logout rules are confirmed in the code (sections 9.2–9.3). Open: choose and test one refresh at a time across tabs, against a running API. |
| FE-D06 | Account/run contract | Explicit selection, historical reads, closed-run response and switch cleanup. |
| FE-D07 | Mutation recovery | Operation codes and receipt fields are confirmed (section 12.3). Open: frozen payload and limited reload-recovery storage policy. |
| FE-D08 | Cancellation states/version | Resolved in the backend at `62fc226` (sections 14.3–14.4). Implement and test the table. |
| FE-D09 | Financial preview and dates | Quote evidence (`marketCheck`) and per-fill settlement dates are in the API. No preview endpoint exists; agree how a local estimate is labelled. |
| FE-D10 | Text/upload limits | Confirmed: byte limits in section 11.3, raw-body uploads and statuses in section 17.1. Keep them in one shared file in the frontend. |
| FE-D11 | Preferences and notices | Categories and channels are independent now (section 18.1). Push stays disabled until a real sender exists. |
| FE-D12 | Historical charts/export scope | Confirm series, complete versus paginated data and exact/rounded display policy. |
| FE-D13 | Generated client | Optional later adoption; D14 remains open until generation and drift checking work. |
| FE-D14 | AI activation | Whole backend assistant, consent, retrieval, provenance and evaluation must exist first. |
| FE-D15 | Mobile implementation | React Native framework confirmed on 10 December 2026; JavaScript language confirmed on 11 December 2026. Decide workflow, SDK versions, session transport, feature scope and release evidence. |
| FE-D16 | Hosting and release | Production origin, TLS/cookies/proxy, artifact identity, backend D15/D16 dependencies. |
| FE-D17 | Integrated test gates | Backend CI no longer skips Oracle tests silently. Open: the required browser/recovery scenarios. |
| FE-D18 | Dated acceptance scope | Confirm current team/time budget; select accepted slices and unfinished backlog. |

Do not silently mark the backend's open D04/D05/D13/D14/D15/D16/D19 decisions closed because this frontend guide mentions them. In particular, uncertain-commit testing, account recovery, privacy/retention, hosting and percentage-return methodology still require actual work and evidence.

## 29. Source map and technical references

### 29.1 Supplied project documents

| Source | Role in this guide |
| --- | --- |
| [CP3 project guideline](https://chatgpt.com/library?file_id=libfile_f866c479ba9081918799b16c2691ef0b&account_id=personal) | Five required work items and three submission items for the React web MVP; mapped in section 26.3. |
| [Backend developer guide](https://chatgpt.com/library?file_id=libfile_114f742b15108191a3f9e5701d3635a3&account_id=personal) | Product boundaries, finance, security, API direction, UI requirements and release expectations. |
| [Backend implementation summary](https://chatgpt.com/library?file_id=libfile_266926402850819192eb84f99839ec03&account_id=personal) | Implemented capabilities, stack, counts and repository paths. The linked copy describes `f4406e0`; the current one is `BACKEND-SUMMARY.md` in the repository (`62fc226`). |
| [Guide compliance review](https://chatgpt.com/library?file_id=libfile_1e226fdb07148191a5511dc1ab23d2e8&account_id=personal) | Defects, missing requirements, documentation errors and open decisions. The linked copy describes `f4406e0`; the current one is `GUIDE-CHECK.md` in the repository, which shows what was fixed. |
| `backend/docs/openapi.yaml` and the backend code at `62fc226` | The API facts in sections 8–19: paths, fields, limits, roles and error codes. |

When sources disagree, use the current review to qualify completion claims. Use the actual checked-in contract for integration, and record any requirement conflict for review. Existing schema/code behaviour must not silently override financial or authorization requirements.

### 29.2 Course mapping

| Session | Source and key pages | Application here |
| --- | --- | --- |
| 1 | [Modern JavaScript](https://chatgpt.com/library?file_id=libfile_acca186930808191ba202fe92af64d3a&account_id=personal), pp. 7–14, 18–27 | Pure helpers, null handling, immutable transforms; exact money adapts the numeric lab examples. |
| 2 | [Modules and async](https://chatgpt.com/library?file_id=libfile_89374798e2bc81918037aa86f8abef0f&account_id=personal), pp. 6–14, 18–27 | ESM, services, fetch errors, async/await and independent parallel reads. |
| 3 | [React fundamentals](https://chatgpt.com/library?file_id=libfile_b7acd54add4c8191b53064d1d946ae04&account_id=personal), pp. 6–15, 18–27 | Vite, JSX, functional components, stable keys and component boundaries. |
| 4 | [Props and Atomic Design](https://chatgpt.com/library?file_id=libfile_8cbe05466fe481918bc0e4bed94e310a&account_id=personal), pp. 6–15, 18–27 | One-way data, callbacks, children and reusable UI; use JSDoc to document props and callbacks. |
| 5 | [State and Hooks](https://chatgpt.com/library?file_id=libfile_4299545e7e6c8191b5860c2ccf6090f6&account_id=personal), pp. 6–15, 18–27 | Local state, functional updates, effect cleanup, controlled forms and derived validation. |
| 6 | [Fetching and Tailwind](https://chatgpt.com/library?file_id=libfile_6cb45d1a6b088191b7b7c01ae6d7c14b&account_id=personal), pp. 6–15, 18–27 | Four states, AbortController, retry, Tailwind v4, tokens and responsiveness. |
| 7 | [React Router SPA](https://chatgpt.com/library?file_id=libfile_6aa832e703788191b4b742b8c2e8e315&account_id=personal), pp. 6–15, 18–27 | Nested layout, Outlet, route/query parameters and browser navigation. |
| 8 | [Zustand, Immer and SSR](https://chatgpt.com/library?file_id=libfile_d3da655c89688191ac1787c315800bcc&account_id=personal), pp. 6–15, 18–27 | State ownership, selectors, selective persistence and rendering concepts. |
| 9 | [Auth and analytics](https://chatgpt.com/library?file_id=libfile_6610e0f1ee4c8191825134ce10cb5493&account_id=personal), pp. 5–15, 18–27 | Route guards, safe auth handling, masking, Recharts and exports; BIONS session rules replace mock shortcuts. |
| 10 | [Testing and deployment](https://chatgpt.com/library?file_id=libfile_9e538b68a274819181a06536f67e43b1&account_id=personal), pp. 6–15, 18–26 | Vitest/RTL, accessible queries, API mocks, public env settings, build/preview and fallback. |
| 11 | [React Native](https://chatgpt.com/library?file_id=libfile_670293aea9bc8191a7757dc44a1f1a8d&account_id=personal), pp. 6–15, 18–26 | Native primitives, lists, layout and touch controls applied with JavaScript; mobile product delivery has separate acceptance. |
| 12 | [MVP review](https://chatgpt.com/library?file_id=libfile_0635211753dc819183f8c24adc860266&account_id=personal), pp. 4–11, 19–27 | Acceptance, scope control, rubric, demo and distinction between course core and later extensions. |

The supplied materials are PDFs of teaching slides. Their example applications, banking scenarios, version labels and performance illustrations are not proof of BIONS implementation or measured BIONS performance.

The user's stack clarification on 10 December 2026 and language correction on 11 December 2026 are the authority for Oracle, Node.js + Express, React + JavaScript and React Native + JavaScript. Earlier language or mobile alternatives in source documents are superseded for this guide. This clarification identifies the technologies in use, but does not establish current feature completion.

### 29.3 Primary implementation references

Official references checked while drafting: [Vite setup and runtime compatibility](https://vite.dev/guide/), [Tailwind's Vite integration](https://tailwindcss.com/docs/installation/using-vite), [React Router declarative installation](https://reactrouter.com/start/declarative/installation), and [Zustand v5 selector/migration guidance](https://zustand.docs.pmnd.rs/reference/migrations/migrating-to-v5).

The Vite reference supports checking exact runtime requirements and using a committed setup; it does not certify the candidate package combination in section 22. Tailwind documents its Vite plugin and CSS import. React Router documents the BrowserRouter setup. Zustand's v5 guidance explains the need for stable selector results. Recheck the official documentation for the exact pinned versions during implementation.

The following official pages are also linked by the lessons and are useful implementation references; they were not all independently reopened for this document:

- [React: synchronizing with effects](https://react.dev/learn/synchronizing-with-effects)
- [React: you might not need an effect](https://react.dev/learn/you-might-not-need-an-effect)
- [Vitest guide](https://vitest.dev/guide/)
- [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/)
- [Recharts guide](https://recharts.org/en-US/guide)
- [React Native components](https://reactnative.dev/docs/components-and-apis)
- [Expo documentation](https://docs.expo.dev/)

## 30. Glossary, handoff and revision history

### 30.1 Plain-English glossary

| Term | Meaning here |
| --- | --- |
| JSX | HTML-like syntax used to describe React or React Native component trees. |
| JSDoc | Comments that explain JavaScript inputs, outputs and contracts for readers and editor tools. |
| Runtime validation | Checking actual values while the application runs, especially at API and input boundaries. |
| SPA | A web app that changes screens through browser-side routing. |
| Props | Values or callbacks a parent passes to a component. |
| Derived value | A result calculated from existing state/props without another stored copy. |
| Effect | Code that keeps a component synchronized with an outside system. |
| Cleanup | Stopping a timer, listener or obsolete read when it is no longer needed. |
| Atomic Design | Building larger UI parts from reusable smaller parts. |
| DTO | The defined data shape sent to or received from an API operation. |
| Mapper | Code that converts a verified API shape into a screen-friendly shape. |
| Idempotency key | The identity of one submitted intent, reused for its retries. |
| Receipt | Server evidence of the outcome of a particular request. |
| Uncertain outcome | The client cannot yet tell whether the server committed the action. |
| Reservation | Virtual cash or shares held for an action and unavailable for another one. |
| Settlement | Completion of the cash obligation created by a filled trade. |
| Paper run | One identifiable simulation history within a paper account. |
| Stale data | Previously valid data that may no longer describe the current state. |
| Contract check | Verification of the actual endpoint's inputs, outputs and rules. |
| Release gate | Evidence that must exist before enabling or releasing a capability. |

### 30.2 Handoff checklist

Before implementation starts, assign owners for FE-D01–FE-D18, obtain the actual API snapshot, agree the first accepted slice, and confirm the browser session contract. Before a slice is accepted, attach its tests and known backend dependencies. Keep this document synchronized with demonstrated behaviour.

### 30.3 Validation of this document

Document validation covers Markdown structure, section links, table shape, source-link inventory and standalone code examples where possible. It does not execute a React application or prove package compatibility. The authoring checks and their actual results are recorded below after validation.

- Confirmed 30 numbered sections and working internal table-of-contents targets.
- Checked 40 Markdown tables for consistent columns and all fenced code blocks for closure.
- Checked 3 JavaScript examples with Node syntax checking. Imports and package compatibility were not executed.
- Executed 2,021 assertions for the standalone exact-money helpers, including signed round trips, large values, invalid inputs and Indonesian formatting; all passed.
- Included all 12 course source links, all three project-document source links and the CP3 guideline screenshot.
- Checked that all eight CP3 requirements remain mapped and the active setup, paths, examples and build instructions use JavaScript.
- For version 1.4: 44 Markdown tables have consistent columns, every code fence is closed, all internal links work, and the three JavaScript examples still pass Node syntax checking. The money helpers did not change, so their assertions were not run again.
- No React/native build, browser/device journey, Oracle integration, package installation or deployment was performed as part of authoring this guide. Application code was not migrated.


### 30.4 Revision record

| Version | Change | Limits |
| --- | --- | --- |
| 1.4 — 11 December 2026 | Brought the backend statements up to date with `62fc226` (pull requests #23–#25): operations, jobs, tests, fixed bugs, staff user tools, incidents and the settlement date per fill. Replaced open contract checks with facts from the code: sign-in, cookies, errors, paging, text limits, request status, cancellation, uploads and notification switches. Uploads send the raw file, not multipart. The language, stack, screens and CP3 requirements did not change. | The branch was not merged to `main` yet. Facts come from reading the code and the OpenAPI file; no live API was called and no frontend was built. |
| 1.3 — 11 December 2026 | Changed web and mobile to JavaScript at the user's request; retained Oracle, Node.js + Express, React and React Native. Updated examples, file paths, setup, checks and contracts while preserving all CP3 requirements. | Guide updated only; application code, builds and live integration remain unverified. |
| 1.2 — 10 December 2026 | Historical choice, superseded by version 1.3: applied Oracle / Node.js + Express / React + TypeScript / React Native + TypeScript. Updated paths, bootstrap, typed helpers, compiler gates, mobile boundaries and decisions. | Application code and installed dependencies were not inspected or migrated; repository-wide type checking and web/native builds remain required. |
| 1.1 — 10 December 2026 | Added the eight-item CP3 matrix, prototype mapping, proposed demo scope, README requirements, API evidence plan and final submission checklist. | Guide coverage is confirmed; implementation, tests, deployment and submission evidence remain unverified. |
| 1.0 — 10 December 2026 | First frontend implementation guide aligned with Sessions 1–12 and reported backend `f4406e0`; defines course choices, integration rules, screens, recovery, tests and release boundaries. | Actual repository/OpenAPI/live integration not inspected; implementation and release evidence remain required. |
