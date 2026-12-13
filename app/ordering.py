"""Ordering from vendors: an order guide with suggested quantities, orders, and checking in deliveries."""

import math
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select

from app.auth import current_user, require_store
from app.costs import each_per_case
from app.db import get_session
from app.models import (
    Category, Delivery, Item, OrderCreate, OrderGuideLine, OrderLineRead, OrderRead, OrderReceive,
    PurchaseOrder, PurchaseOrderLine, StockCount, Store, User, Vendor, VendorItem,
)

router = APIRouter()
PAR_DAYS = 28  # look back this many days of deliveries to set a par level
PAR_BUFFER = 1.5  # aim for 1.5x a typical delivery, so a late truck doesn't empty the shelf


def store_or_404(session: Session, store_id: int) -> Store:
    store = session.get(Store, store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    return store


def vendor_or_404(session: Session, name: str) -> Vendor:
    vendor = session.exec(select(Vendor).where(Vendor.name == name)).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    return vendor


def order_read(session: Session, o: PurchaseOrder) -> OrderRead:
    lines = session.exec(select(PurchaseOrderLine).where(PurchaseOrderLine.order_id == o.id).order_by(PurchaseOrderLine.id)).all()
    return OrderRead(
        **o.model_dump(exclude={"id"}), id=o.id,
        total=round(sum(l.qty * l.case_cost for l in lines), 2),
        total_received=round(sum((l.qty_received or 0) * l.case_cost for l in lines), 2) if o.status == "received" else None,
        lines=[OrderLineRead(**l.model_dump()) for l in lines],
    )


@router.get("/vendors", response_model=list[str])
def list_vendors(session: Session = Depends(get_session), user: User = Depends(current_user)):
    return session.exec(select(Vendor.name).order_by(Vendor.name)).all()


@router.get("/stores/{store_id}/order-guide", response_model=list[OrderGuideLine])
def order_guide(store_id: int, vendor: str, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Everything this vendor sells, with on hand (latest count), on order, par and a suggested quantity."""
    store_or_404(session, store_id)
    require_store(user, store_id, session)
    v = vendor_or_404(session, vendor)
    sold = session.exec(
        select(Item, Category, VendorItem.case_cost)
        .join(VendorItem, VendorItem.item_id == Item.id).join(Category, Item.category_id == Category.id)
        .where(VendorItem.vendor_id == v.id).order_by(Category.name, Item.name)
    ).all()

    # On hand: the most recent count of each item at this store, in cases
    latest: dict[str, StockCount] = {}
    for c in session.exec(select(StockCount).where(StockCount.store_id == store_id).order_by(StockCount.counted_on, StockCount.id)).all():
        latest[c.item] = c

    # On order: cases on this store's open orders (any vendor)
    on_order: dict[str, int] = {}
    for line in session.exec(
        select(PurchaseOrderLine).join(PurchaseOrder, PurchaseOrderLine.order_id == PurchaseOrder.id)
        .where(PurchaseOrder.store_id == store_id, PurchaseOrder.status == "ordered")
    ).all():
        on_order[line.item] = on_order.get(line.item, 0) + line.qty

    # Par: 1.5x the typical delivery of the last 4 weeks
    since = date.today() - timedelta(days=PAR_DAYS)
    delivered: dict[str, list[int]] = {}
    for d in session.exec(select(Delivery).where(Delivery.store_id == store_id, Delivery.delivered_on >= since)).all():
        delivered.setdefault(d.item, []).append(d.quantity)

    guide = []
    for item, category, cost in sold:
        count = latest.get(item.name)
        on_hand = 0.0
        if count:
            on_hand = count.counted_qty / each_per_case(item.unit) if count.uom == "each" else float(count.counted_qty)
        history = delivered.get(item.name, [])
        par = math.ceil(PAR_BUFFER * sum(history) / len(history)) if history else 0
        waiting = on_order.get(item.name, 0)
        guide.append(OrderGuideLine(
            item=item.name, category=category.name, pack=item.unit, case_cost=cost,
            on_hand=round(on_hand, 1), counted_on=count.counted_on if count else None,
            on_order=waiting, par=par, suggested=max(0, math.ceil(par - on_hand - waiting)),
        ))
    return guide


@router.post("/orders", response_model=OrderRead, status_code=201)
def place_order(body: OrderCreate, session: Session = Depends(get_session), user: User = Depends(current_user)):
    store_or_404(session, body.store_id)
    require_store(user, body.store_id, session)
    v = vendor_or_404(session, body.vendor)
    if body.delivery_date < date.today() - timedelta(days=1):
        raise HTTPException(status_code=422, detail="Delivery date can't be in the past")
    prices = dict(session.exec(
        select(Item.name, VendorItem.case_cost).join(VendorItem, VendorItem.item_id == Item.id).where(VendorItem.vendor_id == v.id)
    ).all())
    not_sold = [l.item for l in body.lines if l.item not in prices]
    if not_sold:
        raise HTTPException(status_code=422, detail=f"{v.name} doesn't sell: {', '.join(not_sold)}")
    order = PurchaseOrder(store_id=body.store_id, vendor=v.name, delivery_date=body.delivery_date, note=body.note, ordered_by=user.name)
    session.add(order)
    session.flush()
    for l in body.lines:
        session.add(PurchaseOrderLine(order_id=order.id, item=l.item, qty=l.qty, case_cost=prices[l.item]))
    session.commit()
    session.refresh(order)
    return order_read(session, order)


@router.get("/stores/{store_id}/orders", response_model=list[OrderRead])
def list_orders(store_id: int, days: int = 60, session: Session = Depends(get_session), user: User = Depends(current_user)):
    store_or_404(session, store_id)
    require_store(user, store_id, session)
    since = datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 365)))
    orders = session.exec(
        select(PurchaseOrder).where(PurchaseOrder.store_id == store_id, PurchaseOrder.ordered_at >= since)
        .order_by(PurchaseOrder.ordered_at.desc())
    ).all()
    return [order_read(session, o) for o in orders]


def order_or_404(session: Session, order_id: int) -> PurchaseOrder:
    o = session.get(PurchaseOrder, order_id)
    if not o:
        raise HTTPException(status_code=404, detail="Order not found")
    return o


@router.post("/orders/{order_id}/receive", response_model=OrderRead)
def receive_order(order_id: int, body: OrderReceive, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Check in the delivery. What arrived is saved as the invoice lines for this order."""
    o = order_or_404(session, order_id)
    require_store(user, o.store_id, session)
    if o.status != "ordered":
        raise HTTPException(status_code=409, detail=f"This order is already {o.status}")
    lines = {l.id: l for l in session.exec(select(PurchaseOrderLine).where(PurchaseOrderLine.order_id == o.id)).all()}
    received = {r.line_id: r.qty_received for r in body.lines}
    if any(i not in lines for i in received):
        raise HTTPException(status_code=422, detail="Some lines are not on this order")
    invoice = (body.invoice or "").strip() or f"PO-{o.id}"
    today = date.today()
    for line in lines.values():
        line.qty_received = received.get(line.id, line.qty)
        session.add(line)
        if line.qty_received > 0:
            session.add(Delivery(store_id=o.store_id, vendor=o.vendor, item=line.item, quantity=line.qty_received,
                                 delivered_on=today, reference=invoice, case_cost=line.case_cost))
    o.status, o.received_by, o.received_at, o.invoice = "received", user.name, datetime.now(timezone.utc), invoice
    session.add(o)
    session.commit()
    session.refresh(o)
    return order_read(session, o)


@router.post("/orders/{order_id}/cancel", response_model=OrderRead)
def cancel_order(order_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    o = order_or_404(session, order_id)
    require_store(user, o.store_id, session)
    if o.status != "ordered":
        raise HTTPException(status_code=409, detail=f"This order is already {o.status}")
    o.status = "cancelled"
    session.add(o)
    session.commit()
    session.refresh(o)
    return order_read(session, o)
