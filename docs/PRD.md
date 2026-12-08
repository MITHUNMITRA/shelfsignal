# ShelfSignal: Product Requirements

**Version:** 0.4 (draft, updated 12/8/2026) · **Owner:** Mithun Nomula · **Status:** Pre-pilot

**Bottom line:** ShelfSignal gives a restaurant team a reliable inventory trail (counts, deliveries, waste, transfers and balances), and uses it to flag the same day when money is leaking between the back door and the shelf: a vendor invoices twice, a delivery arrives short, or a count drifts from what's expected. Today operators find out weeks later, if ever. The first goal is to prove this with one operator and 3–5 stores, using data they already have, within 12 weeks.

## 1. Problem

Multi-unit restaurant operators lose money in three quiet ways, all sitting on top of a fourth problem:

- **Duplicate invoices:** the same delivery is billed twice and approved before anyone notices.
- **Short deliveries:** the truck leaves with less than was invoiced.
- **Count drift:** what's on the shelf slowly moves away from what should be there.

**Underneath all three: no reliable inventory trail.** Counts are skipped or done at the wrong time, waste and store-to-store transfers aren't written down, and orders are placed from memory. Without that trail, beginning and ending balances are guesses and food cost can't be trusted.

Each leak is easy to spot on its own. The problem is that nobody sees it in time to act. By the time it shows up in food cost, the trail is cold.

## 2. Users

| # | User | What they need |
|---|------|----------------|
| 1 | Crew member | "What do I count now, what did I throw away, what did I send to the next store?" |
| 2 | Store manager | "What's wrong in my store today, and what do I do about it?" |
| 3 | Market manager (about 10 stores) | "Which of my stores need attention this week?" |
| 4 | Region / corporate ops | "Is this getting better or worse, and where?" |

**Access (enforced by the API):**

- Crew members and store managers see and act on their own store only.
- Market managers see the stores in their market.
- Region ops see the markets in their region.
- Admins see every store and manage the catalog and configuration.

The store manager is the primary user. If it doesn't work for them in under a minute, nothing above them matters.

## 3. Where it's used (field workflow)

| # | Moment | Where | Device | What ShelfSignal does |
|---|--------|-------|--------|-----------------------|
| 1 | Delivery arrives | Back door, truck waiting | Phone or tablet | Log received quantities against the invoice; warn on a duplicate invoice before saving |
| 2 | Stock count, three windows a day: 7–9 AM, 4–6 PM, 8–10 PM (store local time) | Walk-in and dry storage | Tablet | Enter counts for countable items only; tag each count with its window; flag a window that closed with no count as missed |
| 3 | Start of shift | Office | Any | Show today's open flags and missed counts for the store |
| 4 | Product thrown away | Line or prep area | Phone or tablet | Record waste with a reason and dollar value (wastable items only) |
| 5 | Stock sent to or borrowed from a nearby store | Back door | Phone or tablet | Send a transfer; the receiving store confirms what arrived (transferable items, same market only) |
| 6 | Ordering day | Office | Laptop or tablet | Build a vendor order from a suggested quantity (par minus on hand minus on order); receive it against the invoice |
| 7 | Period close | Office | Laptop | Review beginning and ending balances and usage; export balances to CSV |
| 8 | Weekly review | Market manager's office | Laptop | Rank stores by open flags and dollar impact |

**Constraint:** back doors often have weak signal. Delivery entry must work offline and sync when the device reconnects.

## 4. MVP scope

Pilot phase shows when each capability must be live: Onboard (weeks 1–2) or Live (weeks 5–12).

| # | Capability | Priority | Pilot phase | Done when | Status (12/8) |
|---|-----------|----------|-------------|-----------|---------------|
| 1 | Record deliveries (vendor, item, quantity, invoice) and counts by store | P1 | Onboard | Entry takes no longer than the operator's current process | Built: API and dashboard form |
| 2 | Flag duplicate invoices, at entry and after saving | P1 | Onboard | The warning shows before save; matches on the rules in section 6 | Partly: matches on invoice number per store only |
| 3 | Flag counts short of expected by more than a threshold | P1 | Onboard | Each flag shows the item, the gap in units and dollars, and the last delivery and count | Partly: units and %, not dollars yet |
| 4 | Count schedule: three windows a day, missed counts per day | P1 | Onboard | Each count shows its window; count history shows done, missed and late windows by day | Built |
| 5 | Item attributes: countable, wastable, transferable | P1 | Onboard | Admin sets them in the catalog; each page only offers items allowed for it | Built |
| 6 | Inventory balances: beginning, purchases, transfers in and out, ending, usage | P1 | Onboard | Usage = Beginning + Purchases + Transfers in − Transfers out − Ending; days with a missed night count marked as estimates; CSV export | Built |
| 7 | Waste recording with reasons | P1 | Live | Entry takes under a minute; value shown in dollars | Built |
| 8 | Inter-unit transfers (send, receive, cancel) | P1 | Live | Both stores see the same transfer; stock moves only when received | Built, same market only |
| 9 | Drill down from Region to Market to Store to Item | P2 | Live | A market manager gets from "something's off" to the item in three clicks | Built: Region → Market → Store → item alerts |
| 10 | Ordering from vendors and order history | P2 | Live | Suggested quantity per item; receiving an order logs the delivery | Built |
| 11 | Work offline for delivery entry | P2 | Live | Entries made offline sync without loss or duplication | Not started |

## 5. Data onboarding

Most of the deployment effort goes here. ShelfSignal has to start from what the operator already has.

| # | Data | Starting source | Fallback |
|---|------|-----------------|----------|
| 1 | Stores and hierarchy (region, market, store) | Spreadsheet from operations | Manual setup during onboarding |
| 2 | Store time zone | Operations spreadsheet | Set from the store's market |
| 3 | Items, units and categories | Export from the operator's inventory or ordering system | CSV template we provide |
| 4 | Item attributes (countable, wastable, transferable) | Operator's inventory setup | Defaults by category, adjusted by admin |
| 5 | Item cost | Last received price on the vendor invoice | Price list from accounts payable |
| 6 | Vendors | Accounts-payable vendor list | CSV template |
| 7 | Invoices | Vendor invoice export or accounts-payable file, daily | Manual entry at delivery |
| 8 | Opening stock | First full count in each pilot store | None. This is required to start |

**Rules:**

- No pilot store goes live without an opening count. Without a starting balance, every shortage flag is wrong.
- No item shows dollar values until it has a cost. Items without a cost are listed for the admin to fix.

## 6. Configuration per customer

| # | Configurable | Default |
|---|-------------|---------|
| 1 | Shortage threshold, by category | 5% or 2 units, whichever is larger |
| 2 | Duplicate invoice match rules | Vendor + invoice number; or vendor + amount + date within 3 days |
| 3 | Hierarchy levels and names | Region → Market → Store |
| 4 | Who receives each alert | Store manager; market manager after 48 hours unresolved |
| 5 | Count windows | 7–9 AM, 4–6 PM, 8–10 PM store local time; the 8–10 PM count is the full count used for ending balances |
| 6 | Item attributes | Countable, wastable and transferable, set per item by admin |
| 7 | Waste reasons | Expired, Spoiled, Dropped or damaged, Prep or cooking error, Returned by guest, Other |
| 8 | Transfer partners | Stores in the same market |
| 9 | Order suggestion | Weeks 1–4: par = 1.5 × average delivery over the last 28 days. After baseline: par based on average usage from inventory balances |

Fixed across all customers: the data model, the flag logic and the drill-down path.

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
| 6 | Count windows completed | 95% of windows, 100% of night counts | Done windows ÷ scheduled windows |
| 7 | Waste and transfers recorded the same day | 90% | Entry time vs. event date |

Metrics 4 to 7 measure adoption. If they fail, metrics 1 to 3 won't mean anything.

## 9. Deployment plan

| # | Phase | Weeks | Exit criteria |
|---|-------|-------|---------------|
| 1 | Onboard: data loaded, opening counts done, users trained | 1–2 | All pilot stores have an opening count, item costs loaded, and can enter a delivery |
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
| 5 | Night counts missed | Ending balance and usage for that day are estimates | Missed counts shown daily; days marked "estimate" in balances |
| 6 | Transfers sent but never received | Stock disappears between stores | Transfers stay "in transit" and visible to both stores until received or cancelled |
| 7 | Three count windows a day is too much for crews | Counts skipped; trail breaks | Track metric 6 by window; reduce to two windows if the morning count fails in baseline |

## 11. Feedback loop

- Weekly 20-minute check-in with pilot store managers: what was wrong, what was noise.
- Every piece of feedback is logged as a GitHub issue, labelled `field-feedback` and given a priority.
- Thresholds are reviewed every two weeks against false-flag rates.

## 12. Out of scope (MVP)

- Vendor payments and credits. ShelfSignal flags problems; it doesn't pay or chase vendors.
- Live POS integration. Planned for v2 (Customer Integration Hub).
- Food cost % dashboard. Balances and usage are ready; it needs food sales per store and period.
- Sending orders to vendors electronically. Orders are recorded in ShelfSignal and placed the usual way.

## 13. Open questions

| # | Question | Decides | Why it matters |
|---|----------|---------|----------------|
| 1 | Does the shortage threshold differ by category (bread vs. oil)? | Pilot operator | Too tight is noise; too loose misses loss |
| 2 | Who owns an alert: store or market manager? | Pilot operator | Unowned alerts don't get acted on |
| 3 | Which items are in scope for shortage flags before POS data arrives? | Product (me) | Sold items will show false shortages without sales data |
| 4 | Can the operator send a daily invoice file, or is it manual entry only? | Pilot operator's AP team | Decides how reliable duplicate detection can be |
| 5 | Are the three count windows the same for every store, or set per store? | Pilot operator | Late-night or breakfast stores may need different windows |
| 6 | Should transfers be allowed across markets? | Pilot operator | Today they're limited to the same market |
| 7 | At period close, which store holds stock that's still in transit? | Pilot operator's accounting | Otherwise it's missing from both stores' ending balances |
| 8 | Where will food sales come from for food cost %? | Pilot operator | Blocks the food cost dashboard (v2) |

## Changes from v0.3

- Removed food cost % from the MVP table; it's now only in out of scope (v2).
- Fixed the broken metrics table (rows 6–7).
- Added item cost as a data source, with a rule that items without a cost show no dollar values.
- Added market and region access rules.
- Added a Pilot phase column to the MVP table and reordered it so the onboarding capabilities come first.
- The order suggestion now switches from delivery-based to usage-based par after the baseline.
- Added open question 7 (in-transit stock at period close) and risk 7 (count load on crews).
- Renumbered users from 1 to 4, reworded section 1, updated the bottom line, and renamed the status column to "Status (12/8)".
