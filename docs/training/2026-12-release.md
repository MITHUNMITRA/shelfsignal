# What's new in ShelfSignal: December 2026

**Releases covered:** 0.8 (count windows, waste, transfers, ordering, inventory balances) and 0.9 (market and region roles, item cost)
**Training impact:** Major

This note is for the training team. Each section says who it affects, what changed, and what to teach, with a screenshot from the release build. Use the role table first to decide which sections each audience needs.

| Section | Crew | Store manager | Market manager | Region ops | Admin |
|---------|:----:|:-------------:|:--------------:|:----------:|:-----:|
| 1. Count windows | ✓ | ✓ | | | |
| 2. Count history and missed counts | | ✓ | ✓ | ✓ | |
| 3. Recording waste | ✓ | ✓ | | | |
| 4. Transfers between stores | ✓ | ✓ | ✓ | | |
| 5. Ordering from vendors | | ✓ | ✓ | | |
| 6. Inventory balances | | ✓ | ✓ | ✓ | ✓ |
| 7. Picking a store (new roles) | | | ✓ | ✓ | |
| 8. Item settings and missing costs | | | | | ✓ |

---

## 1. Count windows

**Who:** Crew, store managers
**What changed:** Stock counts now belong to one of three windows a day, by the store's local time: **Morning 7–9 AM, Afternoon 4–6 PM, Night 8–10 PM**. The night count is the full count used for closing inventory.

![Today's count windows](img/crew-count-windows.png)

**Teach:**
- The **Stock counts** page shows today's three windows. Green means counted; "Upcoming" means not open yet.
- Start a count with **＋ Start stock count** while a window is open. The count is tagged to that window automatically.
- If no window is open, the count page shows a yellow warning. The count still saves, but it doesn't cover a shift.
- Only items marked *countable* appear. Cheap supplies like salt and gloves are no longer on the count.

![Counting outside a window](img/crew-count-walk.png)

**Common mistake to call out:** starting the night count at 7:55 PM. It lands outside the window and the night shows as missed.

## 2. Count history and missed counts

**Who:** Store managers, market managers, region ops
**What changed:** New **Count history** page. Every day shows each window as done (with who counted and when), **Missed**, or upcoming, plus the percentage of windows counted on time.

![Count history](img/manager-count-history.png)

**Teach:**
- A window that closes without a count shows a red **Missed** badge.
- Click a person's name to open the count they submitted.
- Use **Only days with a missed count** to follow up quickly.

## 3. Recording waste

**Who:** Crew, store managers
**What changed:** New **Waste** page for anything thrown away.

![Waste page](img/waste.png)

**Teach:**
1. Pick the item, enter full cases and/or loose units, and choose a reason (Expired, Spoiled, Dropped or damaged, Prep or cooking error, Returned by guest, Other).
2. Add more lines if needed, then save once.
3. The dollar value is calculated for you. If it says **No cost**, record it anyway; an admin will add the price.

Only items marked *wastable* are offered. Packaging isn't recorded as food waste.

## 4. Transfers between stores

**Who:** Crew, store managers, market managers
**What changed:** Stock lent to another store is now recorded as a transfer. It only moves into the other store's stock when that store confirms what arrived.

**Sending:** pick the store (only stores in your market are listed), add items, then send.

![Sending a transfer](img/transfer-send.png)

**Receiving:** the **Transfers** menu item shows a count when something is on its way. Open it with **Check in →**, change a number only if what came off the truck differs, then click **Confirm what arrived**.

![Checking in a transfer](img/transfer-check-in.png)

**Teach:** a transfer stays "In transit" on both stores' screens until it's received. Seafood and soft serve or ice cream mix can't be transferred (cold chain).

## 5. Ordering from vendors

**Who:** Store managers, market managers
**What changed:** New **Order from vendors** and **Order history** pages.

![Ordering](img/manager-ordering.png)

**Teach:**
- Pick the vendor and delivery date. **Suggested** shows how many cases to order: par minus what's on hand minus what's already on order.
- **Use all suggestions** fills the order; adjust any line before sending.
- When the truck arrives, open the order in **Order history** and receive it. That creates the invoice lines, so there's no separate invoice entry.

## 6. Inventory balances

**Who:** Store managers, market managers, region ops, admins
**What changed:** New **Inventory balances** page showing beginning inventory, purchases, transfers in and out, ending inventory and usage, by day and by item.

![Inventory balances](img/manager-balances.png)

**Teach:**
- Usage = Beginning + Purchases + Transfers in − Transfers out − Ending. Waste is part of usage and shown separately.
- A day marked **Missed: estimate** had no night count, so its numbers are estimates. This is why the night count matters.
- **Download for food cost (CSV)** exports the numbers for the food cost report.

## 7. Picking a store (new roles)

**Who:** Market managers, region ops
**What changed:** Two new roles. Market managers see every store in their market; region ops see every store in their region. They pick a store at the top of the page; choices they don't need (like region, for a market manager) are skipped.

![Store picker for a market manager](img/market-store-picker.png)

**Teach:** once a store is picked, every page works the same as for that store's manager. Stores outside their market or region aren't listed.

## 8. Item settings and missing costs

**Who:** Admins
**What changed:**
- Each item in **Item catalog** has three switches: **Countable**, **Wastable**, **Transferable**. They control which items appear on counts, waste and transfers.
- An item's cost is now the **last price paid on an invoice**, falling back to the vendor's list price. The catalog shows which one was used.

![Item catalog](img/admin-item-flags.png)

- Items with no cost show **No cost** instead of $0. A yellow banner counts them; **Show them** lists them.

![Missing cost list](img/admin-missing-cost.png)

**Teach:** check the Missing cost list after adding new items, and fix them before period close so balances include them.
