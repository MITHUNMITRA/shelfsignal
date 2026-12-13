# ShelfSignal

**An inventory control app for multi-unit restaurants.** It keeps a reliable inventory trail for every store (counts, deliveries, waste, transfers and orders) and uses that trail to flag money leaking between the back door and the shelf on the same day, instead of weeks later in the food cost report.

![Inventory balances](docs/screenshots/07-inventory-balances.png)

## The problem

Multi-unit operators lose money in quiet ways: a vendor bills the same delivery twice, a truck arrives short, or what's on the shelf drifts away from what should be there. Underneath all of these sits a bigger gap: counts get skipped or done at the wrong time, waste and store-to-store transfers aren't written down, and orders are placed from memory. Without that trail, beginning and ending inventory are guesses and food cost can't be trusted.

ShelfSignal is built around the people doing the work: a crew member counting the walk-in at 8 PM, a store manager checking what's wrong today, and a market manager deciding which of 10 stores needs a visit this week.

## What it does

| Area | What you can do |
|------|-----------------|
| **Stock counts** | Count by storage area, in walking order. Counts happen in three windows a day (7–9 AM, 4–6 PM, 8–10 PM, store local time), and a window that closes with no count is flagged as missed. |
| **Count history** | See each day's windows as done, missed or late, plus the percentage counted on time. |
| **Invoices** | Log deliveries against the invoice, and catch duplicate invoice lines before they're paid. |
| **Ordering** | Build a vendor order from a suggested quantity (par minus on hand minus on order), then receive it into an invoice. |
| **Waste** | Record what was thrown away, with a reason and a dollar value. |
| **Transfers** | Send stock to another store in the same market. The other store confirms what actually arrived. |
| **Inventory balances** | Beginning + Purchases + Transfers in − Transfers out − Ending = Usage, by day and by item, with CSV export as the feed for a food cost dashboard. Days with a missed night count are marked as estimates. |
| **Item catalog** | Mark each item as countable, wastable or transferable. Item cost is the last price paid on an invoice, and items without a cost are flagged rather than shown as $0. |

### Who sees what

Access is enforced by the API, not just hidden in the UI. Asking for another store's data returns 403.

| Role | Sees and acts on |
|------|------------------|
| Crew | Their own store: counts, invoices, waste, transfers |
| Store manager | Their own store, plus the shelf order (the count walking order) |
| Market manager | Every store in their market (about 10) |
| Region ops | Every store in their region |
| Corporate admin | Every store, plus the item catalog settings |

Sign-in uses Google (OpenID Connect, the same flow as Okta or Azure AD), checked against a list of set-up users. Demo logins for each role can be turned on for trying the app.

## Screenshots

| | |
|---|---|
| ![Store overview](docs/screenshots/02-overview.png) **Store overview:** today's flags | ![Count history](docs/screenshots/03-count-history.png) **Count history:** three windows a day |
| ![Ordering](docs/screenshots/04-ordering.png) **Ordering:** suggested quantities from par | ![Waste](docs/screenshots/05-waste.png) **Waste:** reasons and dollars |
| ![Transfers](docs/screenshots/06-transfers.png) **Transfers:** send and receive between stores | ![Item catalog](docs/screenshots/08-item-catalog.png) **Item catalog:** item attributes and costs |

## How it's built

```
React + TypeScript (Vite, Astryx design system)
        │  JSON over HTTPS, JWT in the Authorization header
        ▼
FastAPI (Python) ── SQLModel ──► PostgreSQL
        │
        └── Google ID token check at sign-in
```

| Part | Choice | Why |
|------|--------|-----|
| API | FastAPI + SQLModel | Typed request and response models, automatic API docs at `/docs` |
| Database | PostgreSQL | Relational data: stores, items, counts and movements all join together |
| Web | React 19, TypeScript, Vite | Fast local development and type-checked UI code |
| Auth | Google sign-in, then a short-lived JWT (12 hours, one shift) | Single sign-on without storing passwords |
| Time | Each store has its own time zone | Count windows follow the store's clock, not the server's |
| Tests | pytest, 33 tests on an in-memory database | Covers access rules, count windows, waste, transfers, ordering, balances and costs |

Some design decisions worth calling out:

- **The night count is the closing balance.** Ending inventory comes from the 8–10 PM count. If that count is missed, items carry their last count forward and the day is labelled an estimate rather than silently wrong.
- **Stock moves only when a transfer is received.** A transfer stays "in transit" and visible to both stores until it's received or cancelled, so stock can't vanish between them.
- **No made-up numbers.** An item with no cost shows "No cost" and is left out of dollar totals, instead of quietly counting as $0.

### Project layout

```
app/          FastAPI app: models, auth, counts, ordering, waste and transfers, balances
scripts/      seed.py (sample data for 50 stores), add_user.py (set up a person to sign in)
tests/        pytest suite
web/          React app
docs/         PRD, API spec (openapi.json), screenshots
```

## Run it locally

You need Python 3.12+, Node 20+ and PostgreSQL.

```bash
git clone https://github.com/MITHUNMITRA/shelfsignal.git
cd shelfsignal

# 1. API
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
createdb shelfsignal
cp .env.example .env          # then set DATABASE_URL to your database
python -m scripts.seed        # 50 stores, 152 items, 14 days of history
python -m pytest -q
fastapi dev app/main.py       # http://127.0.0.1:8000, docs at /docs

# 2. Web app, in a second terminal
cd web
npm install
npm run dev                   # http://localhost:5173
```

Open http://localhost:5173 and sign in with any demo account. To use Google sign-in, add your `GOOGLE_CLIENT_ID` to `.env` and set yourself up with `python -m scripts.add_user you@gmail.com "Your Name" admin`.

## Status and roadmap

Built as a portfolio project to learn cloud architecture end to end, from product requirements to deployment. See the [product requirements](docs/PRD.md) for scope, pilot plan and success metrics.

- [x] Counts, invoices, duplicate and shortage flags, store hierarchy drill-down
- [x] Count windows, waste, transfers, ordering, inventory balances
- [x] Role-based access for store, market, region and corporate
- [ ] Deploy to AWS (next)
- [ ] Food cost % (needs sales data per store and period)
- [ ] Offline delivery entry for back doors with weak signal

## License

MIT
