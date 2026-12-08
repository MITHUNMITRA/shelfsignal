# ShelfSignal: Product Requirements

**Version:** 0.2 (draft) · **Owner:** Mithun Nomula · **Status:** Pre-pilot

**Bottom line:** ShelfSignal tells a restaurant team, the same day, when money is leaking between the back door and the shelf: a vendor invoices twice, a delivery arrives short, or a count drifts from what's expected. Today operators find out weeks later, if ever. The first goal is to prove this with one operator and 3–5 stores, with data they already have, inside 12 weeks.

## 1. Problem

Multi-unit restaurant operators lose money in three quiet ways:

- **Duplicate invoices:** the same delivery is billed twice and approved before anyone notices.
- **Short deliveries:** the truck leaves with less than was invoiced.
- **Count drift:** what's on the shelf slowly moves away from what should be there.

Each one is easy to spot on its own. The problem is that nobody sees it in time to act. By the time it shows up in food cost, the trail is cold.

## 2. Users

| # | User | What they need |
|---|------|----------------|
| 1 | Store manager | "What's wrong in my store today, and what do I do about it?" |
| 2 | Market manager (about 10 stores) | "Which of my stores need attention this week?" |
| 3 | Region / corporate ops | "Is this getting better or worse, and where?" |

The store manager is the primary user. If it doesn't work for them in under a minute, nothing above them matters.

## 3. Where it's used (field workflow)

| # | Moment | Where | Device | What ShelfSignal does |
|---|--------|-------|--------|-----------------------|
| 1 | Delivery arrives | Back door, truck waiting | Phone or tablet | Log received quantities against the invoice; warn on a duplicate invoice before saving |
| 2 | Stock count | Walk-in and dry storage, at close | Tablet | Enter counts; flag items short of expected |
| 3 | Start of shift | Office | Any | Show today's open flags for the store |
| 4 | Weekly review | Market manager's office | Laptop | Rank stores by open flags and dollar impact |

**Constraint:** back doors often have weak signal. Delivery entry must work offline and sync when the device reconnects.

## 4. MVP scope

| # | Capability | Priority | Done when | Built today |
|---|-----------|----------|-----------|-------------|
| 1 | Record deliveries (vendor, item, quantity, invoice) and counts by store | P1 | Entry takes no longer than the operator's current process | Yes: API and dashboard form |
| 2 | Flag duplicate invoices, at entry and after saving | P1 | The warning shows before save; matches on the rules in section 6 | Partly: matches on invoice number per store |
| 3 | Flag counts short of expected by more than a threshold | P1 | Each flag shows the item, the gap in units and dollars, and the last delivery and count | Partly: units and %, not dollars yet |
| 4 | Drill down from Region to Market to Store to Item | P2 | A market manager gets from "something's off" to the item in three clicks | Yes: Region → Market → Store → item alerts |
| 5 | Work offline for delivery entry | P2 | Entries made offline sync without loss or duplication | Not started |

## 5. Data onboarding

Most of the deployment effort goes here. ShelfSignal has to start from what the operator already has.

| # | Data | Starting source | Fallback |
|---|------|-----------------|----------|
| 1 | Stores and hierarchy (region, market, store) | Spreadsheet from operations | Manual setup during onboarding |
| 2 | Items, units and categories | Export from the operator's inventory or ordering system | CSV template we provide |
| 3 | Vendors | Accounts-payable vendor list | CSV template |
| 4 | Invoices | Vendor invoice export or accounts-payable file, daily | Manual entry at delivery |
| 5 | Opening stock | First full count in each pilot store | None. This is required to start |

**Rule:** no pilot store goes live without an opening count. Without a starting balance, every shortage flag is wrong.

## 6. Configuration per customer

| # | Configurable | Default |
|---|-------------|---------|
| 1 | Shortage threshold, by category | 5% or 2 units, whichever is larger |
| 2 | Duplicate invoice match rules | Vendor + invoice number; or vendor + amount + date within 3 days |
| 3 | Hierarchy levels and names | Region → Market → Store |
| 4 | Who receives each alert | Store manager; market manager after 48 hours unresolved |

Fixed across all customers: the data model, the flag logic, and the drill-down path.

## 7. Value model (illustrative; replace with pilot baseline)

| # | Leak | Example input (assumed) | Weekly value per store |
|---|------|-------------------------|------------------------|
| 1 | Duplicate invoices | 1 per month at $400 | ~$90 |
| 2 | Short deliveries | 2 short items a week at $30 | ~$60 |
| 3 | Count drift caught earlier | $150 a week of shrink, 20% recovered | ~$30 |
| | **Total** | | **~$180 a week per store, ~$9,400 a year** |

For a 10-store market, that's roughly $94K a year. Every input above is an assumption to be replaced with real numbers from the pilot stores' first 4 weeks.

## 8. Success metrics (pilot targets)

| # | Measure | Target | How measured |
|---|---------|--------|--------------|
| 1 | Duplicate invoices flagged before invoice approval | 95% | Flags before approval ÷ duplicates later confirmed |
| 2 | Time from shortage to alert | Weeks → same day | Hours from entry to flag |
| 3 | Units missing per store per week | Down 20% after 12 weeks | Against each store's baseline in weeks 1–4 |
| 4 | Delivery entries made the same day | 90% | Entry timestamp vs. delivery date |
| 5 | Flags acted on within 48 hours | 80% | Flag status change time |

Metrics 4 and 5 measure adoption. If they fail, metrics 1–3 won't mean anything.

## 9. Deployment plan

| # | Phase | Weeks | Exit criteria |
|---|-------|-------|---------------|
| 1 | Onboard: data loaded, opening counts done, users trained | 1–2 | All pilot stores have an opening count and can enter a delivery |
| 2 | Baseline: run without acting on flags; measure | 3–4 | Baseline for each metric; thresholds tuned |
| 3 | Live: flags on, store and market managers act | 5–12 | Adoption metrics met; first dollar recoveries confirmed |
| 4 | Review: results versus targets; go or no-go for the rest of the market | 12 | Decision with the operator |

## 10. Risks

| # | Risk | Impact | What we'll do |
|---|------|--------|---------------|
| 1 | Deliveries not entered the same day | Shortage flags arrive late or are wrong | Track metric 4 daily; market manager follow-up |
| 2 | Too many false flags | Managers stop trusting alerts | Two-week baseline before going live; thresholds by category |
| 3 | Invoice data arrives late or incomplete | Duplicates slip through | Manual entry at the door as a fallback |
| 4 | "Expected" stock ignores sales (no POS in MVP) | Shortage flags wrong for items sold directly | MVP flags only non-sold or ingredient-level items; POS in v2 |

## 11. Feedback loop

- Weekly 20-minute check-in with pilot store managers: what was wrong, what was noise.
- Every piece of feedback is logged as a GitHub issue, labelled `field-feedback` and given a priority.
- Thresholds are reviewed every two weeks against false-flag rates.

## 12. Out of scope (MVP)

- Vendor payments and credits. ShelfSignal flags problems; it doesn't pay or chase vendors.
- Live POS integration. Planned for v2 (Customer Integration Hub).

## 13. Open questions

| # | Question | Decides | Why it matters |
|---|----------|---------|----------------|
| 1 | Does the shortage threshold differ by category (bread vs. oil)? | Pilot operator | Too tight is noise; too loose misses loss |
| 2 | Who owns an alert: store or market manager? | Pilot operator | Unowned alerts don't get acted on |
| 3 | Which items are in scope for shortage flags before POS data arrives? | Product (me) | Sold items will show false shortages without sales data |
| 4 | Can the operator send a daily invoice file, or is it manual entry only? | Pilot operator's AP team | Decides how reliable duplicate detection can be |
