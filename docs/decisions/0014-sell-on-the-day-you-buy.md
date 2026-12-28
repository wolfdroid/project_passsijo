# 0014. Shares can be sold on the day they were bought

- **Status:** Accepted, 28 December 2026 (asked for by the owner)
- **Related:** D08, developer guide 9.2 and its cases TRADE-03 and TRADE-04
- **Owner:** Backend

## Context

The guide lets a customer sell only settled shares: from 08:00 WIB on the second trading day after the purchase. Users saw a stock in their portfolio and could not sell it. Most real brokers in Indonesia do allow it.

## Decision

- **Sellable = owned − held by open SELL orders.** Settlement no longer matters for selling.
- **Settlement itself stays T+2.** The purchase is still paid then, and the money of a sale can still be spent or withdrawn only then (`SETTLED_ONLY`). So nobody can trade the same money twice on one day.
- `settled_quantity` stays as information. A sale takes settled shares first. When a purchase settles, the worker works the number out again: owned − bought and still waiting, never below 0. Adding the bought quantity would be wrong, because those shares may have been sold already.

## Consequences

- It holds for every run at once, also those already open. No table changes and no data changes.
- One rule of the view `bns_cek_validasi` compares with the owned shares now and is called `RESERVASI_JUAL_MELEBIHI_SAHAM`. A running database needs `npm run db:upgrade`; without it the data check reports a healthy sale as a fault.
- The web refuses answers it finds impossible, and before this change a sellable quantity above the settled one was impossible. So release the web and the API together. A tab that was open during the release needs a reload.
- The developer guides, the v1.1 data dictionary and the work logs still state the old rule. They stay as they were written; this decision goes before them.
- The terms do not change: they only say that shares and cash settle after two trading days.

## Evidence

- `backend/test/integration/worker.test.js` (Oracle): sold before settlement and never twice; bought and sold on one day; bought again before the first purchase settled
- `backend/test/unit/orderEstimate.test.js`, `frontend/src/utils/portfolioContract.test.js`, `mobile/bions-mobile/tests/firebase.test.mjs`
