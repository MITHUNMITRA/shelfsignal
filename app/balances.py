"""Inventory balances for a store over a period, day by day and item by item.

    On hand at the end of a day = the latest count of each item on or before that day
                                  (an item not counted that day carries its last count forward)
    Beginning of a day          = on hand at the end of the day before
    Purchases                   = deliveries received that day, at the vendor's price
    Transfers in                = stock other stores sent that arrived (counted when received)
    Transfers out               = stock sent to other stores (counted when sent)
    Waste                       = stock recorded as waste
    Usage                       = beginning + purchases + transfers in - transfers out - ending

All quantities are in cases; values use the cheapest case price (purchases use the price paid).
"""

import csv
import io
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlmodel import Session, select

from app.auth import current_user, require_store
from app.costs import Prices, each_per_case
from app.db import get_session
from app.models import (
    BalanceDay, BalanceItem, Balances, Category, CountForm, Delivery, Item, StockCount, Store, Transfer,
    TransferLine, User, Vendor, VendorItem, WasteEntry,
)
from app.shifts import local

router = APIRouter()
MAX_DAYS = 62
FIELDS = ["purchases", "transfers_in", "transfers_out", "waste"]


def compute(session: Session, store: Store, start: date, end: date):
    prices = Prices(session)
    category_of = dict(session.exec(select(Item.name, Category.name).join(Category, Item.category_id == Category.id)).all())
    per_case = {name: each_per_case(i.unit) for name, i in prices.items.items()}
    to_cases = lambda item, qty, uom: qty / per_case.get(item, 1) if uom == "each" else float(qty)  # noqa: E731
    days = [start + timedelta(days=i) for i in range((end - start).days + 1)]

    # Movement in cases and dollars: moves[(item, day)][field] = [cases, dollars]
    moves: dict[tuple[str, date], dict[str, list[float]]] = {}

    def add(item: str, day: date, field: str, cases: float, dollars: float):
        if start <= day <= end:
            slot = moves.setdefault((item, day), {f: [0.0, 0.0] for f in FIELDS})
            slot[field][0] += cases
            slot[field][1] += dollars

    vendor_price = {
        (v, i): c for v, i, c in session.exec(
            select(Vendor.name, Item.name, VendorItem.case_cost)
            .join(VendorItem, VendorItem.vendor_id == Vendor.id).join(Item, VendorItem.item_id == Item.id)
        ).all()
    }
    for d in session.exec(select(Delivery).where(Delivery.store_id == store.id, Delivery.delivered_on >= start, Delivery.delivered_on <= end)).all():
        # What this invoice line cost: its own price, else that vendor's list price, else the item's cost
        price = d.case_cost if d.case_cost is not None else vendor_price.get((d.vendor, d.item), prices.case_cost.get(d.item, 0.0))
        add(d.item, d.delivered_on, "purchases", d.quantity, d.quantity * price)

    for w in session.exec(select(WasteEntry).where(WasteEntry.store_id == store.id, WasteEntry.wasted_on >= start, WasteEntry.wasted_on <= end)).all():
        add(w.item, w.wasted_on, "waste", to_cases(w.item, w.qty, w.uom), w.value or 0.0)

    for t, line in session.exec(
        select(Transfer, TransferLine).join(TransferLine, TransferLine.transfer_id == Transfer.id)
        .where((Transfer.from_store_id == store.id) | (Transfer.to_store_id == store.id), Transfer.status != "cancelled")
    ).all():
        if t.from_store_id == store.id:
            add(line.item, local(t.sent_at, store.time_zone).date(), "transfers_out",
                to_cases(line.item, line.qty_sent, line.uom), line.qty_sent * line.unit_value)
        if t.to_store_id == store.id and t.status == "received" and t.received_at:
            got = line.qty_received or 0
            add(line.item, local(t.received_at, store.time_zone).date(), "transfers_in",
                to_cases(line.item, got, line.uom), got * line.unit_value)

    # Counts: the latest count of each item on each day (last one submitted wins)
    counted: dict[str, dict[date, float]] = {}
    for c in session.exec(
        select(StockCount).where(StockCount.store_id == store.id, StockCount.counted_on <= end)
        .order_by(StockCount.counted_on, StockCount.id)
    ).all():
        counted.setdefault(c.item, {})[c.counted_on] = to_cases(c.item, c.counted_qty, c.uom)

    items = sorted(set(counted) | {item for item, _ in moves})
    closed = set(session.exec(select(CountForm.counted_on).where(
        CountForm.store_id == store.id, CountForm.shift == "night", CountForm.counted_on >= start, CountForm.counted_on <= end)).all())

    def on_hand(item: str, day: date) -> tuple[float, date | None]:
        """Cases on hand at the end of a day: the most recent count on or before it."""
        history = counted.get(item, {})
        best = max((d for d in history if d <= day), default=None)
        return (history[best], best) if best else (0.0, None)

    day_rows = {d: {"beginning": 0.0, "ending": 0.0, "counted": 0, **{f: 0.0 for f in FIELDS}} for d in days}
    item_rows = []
    for item in items:
        cost = prices.case_cost.get(item, 0.0)  # no cost: its dollars stay 0 and it's counted in items_without_cost
        begin_qty, _ = on_hand(item, start - timedelta(days=1))
        totals = {f: [0.0, 0.0] for f in FIELDS}
        last = None
        for d in days:
            row = day_rows[d]
            row["beginning"] += on_hand(item, d - timedelta(days=1))[0] * cost
            qty, last = on_hand(item, d)
            row["ending"] += qty * cost
            row["counted"] += 1 if last == d else 0
            for f, (cases, dollars) in moves.get((item, d), {}).items():
                row[f] += dollars
                totals[f][0] += cases
                totals[f][1] += dollars
        end_qty = on_hand(item, end)[0]
        usage_qty = begin_qty + totals["purchases"][0] + totals["transfers_in"][0] - totals["transfers_out"][0] - end_qty
        usage = begin_qty * cost + totals["purchases"][1] + totals["transfers_in"][1] - totals["transfers_out"][1] - end_qty * cost
        item_obj = prices.items.get(item)
        item_rows.append(BalanceItem(
            item=item, category=category_of.get(item, "Other"), countable=item_obj.countable if item_obj else True,
            case_cost=cost if prices.has_cost(item) else None,
            beginning_qty=round(begin_qty, 2), beginning=round(begin_qty * cost, 2),
            purchases_qty=round(totals["purchases"][0], 2), purchases=round(totals["purchases"][1], 2),
            transfers_in_qty=round(totals["transfers_in"][0], 2), transfers_in=round(totals["transfers_in"][1], 2),
            transfers_out_qty=round(totals["transfers_out"][0], 2), transfers_out=round(totals["transfers_out"][1], 2),
            waste_qty=round(totals["waste"][0], 2), waste=round(totals["waste"][1], 2),
            ending_qty=round(end_qty, 2), ending=round(end_qty * cost, 2),
            usage_qty=round(usage_qty, 2), usage=round(usage, 2), last_counted=last,
        ))

    def day_obj(d: date, r: dict) -> BalanceDay:
        usage = r["beginning"] + r["purchases"] + r["transfers_in"] - r["transfers_out"] - r["ending"]
        return BalanceDay(day=d, beginning=round(r["beginning"], 2), purchases=round(r["purchases"], 2),
                          transfers_in=round(r["transfers_in"], 2), transfers_out=round(r["transfers_out"], 2),
                          waste=round(r["waste"], 2), ending=round(r["ending"], 2), usage=round(usage, 2),
                          items_counted=r["counted"], night_count=d in closed)

    day_list = [day_obj(d, day_rows[d]) for d in days]
    period = {
        "beginning": day_rows[start]["beginning"], "ending": day_rows[end]["ending"], "counted": 0,
        **{f: sum(day_rows[d][f] for d in days) for f in FIELDS},
    }
    return day_list, item_rows, period, day_obj


def period_or_422(start: date | None, end: date | None) -> tuple[date, date]:
    end = end or date.today()
    start = start or end - timedelta(days=6)
    if start > end:
        raise HTTPException(status_code=422, detail="Start date must be on or before the end date")
    if (end - start).days + 1 > MAX_DAYS:
        raise HTTPException(status_code=422, detail=f"Pick at most {MAX_DAYS} days")
    return start, end


@router.get("/stores/{store_id}/balances", response_model=Balances)
def balances(store_id: int, start: date | None = None, end: date | None = None,
             session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Beginning and ending balances, purchases, transfers, waste and usage for a period (default: last 7 days)."""
    store = session.get(Store, store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    require_store(user, store_id, session)
    start, end = period_or_422(start, end)
    days, items, period, day_obj = compute(session, store, start, end)
    totals = day_obj(end, period).model_copy(update={"day": start, "items_counted": days[-1].items_counted})
    items.sort(key=lambda i: -i.usage)
    return Balances(store_id=store_id, start=start, end=end, totals=totals, days=days, items=items,
                    items_without_cost=sum(1 for i in items if i.case_cost is None))


@router.get("/stores/{store_id}/balances.csv")
def balances_csv(store_id: int, start: date | None = None, end: date | None = None,
                 session: Session = Depends(get_session), user: User = Depends(current_user)):
    """The same numbers, one row per item, as a CSV file: the feed for a food cost dashboard."""
    data = balances(store_id, start, end, session, user)
    store = session.get(Store, store_id)
    out = io.StringIO()
    writer = csv.writer(out)
    columns = ["beginning_qty", "beginning", "purchases_qty", "purchases", "transfers_in_qty", "transfers_in",
               "transfers_out_qty", "transfers_out", "waste_qty", "waste", "ending_qty", "ending", "usage_qty", "usage"]
    writer.writerow(["store", "period_start", "period_end", "item", "category", "case_cost", *columns])
    for i in data.items:
        writer.writerow([store.name, data.start, data.end, i.item, i.category, i.case_cost, *[getattr(i, c) for c in columns]])
    filename = f"balances_{store.name.replace(' ', '_')}_{data.start}_{data.end}.csv"
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})
