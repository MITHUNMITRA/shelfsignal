"""Stock that leaves the shelf without being sold: waste, and transfers to other stores."""

from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select

from app.auth import current_user, require_store
from app.costs import Prices
from app.db import get_session
from app.models import (
    WASTE_REASONS, Item, Store, StoreBrief, Transfer, TransferCreate, TransferLine,
    TransferLineRead, TransferRead, TransferReceive, User, WasteCreate, WasteEntry, WasteRead,
)

router = APIRouter()
STORE_NOT_FOUND = {404: {"description": "Store not found"}}


def store_or_404(session: Session, store_id: int) -> Store:
    store = session.get(Store, store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    return store


def check_items(session: Session, names: list[str], flag: str, verb: str):
    """Every item must be in the catalog and allowed for this use (wastable / transferable)."""
    known = {i.name: i for i in session.exec(select(Item).where(Item.name.in_(names))).all()}
    unknown = [n for n in names if n not in known]
    if unknown:
        raise HTTPException(status_code=422, detail=f"Not in the item catalog: {', '.join(unknown)}")
    blocked = [n for n in names if not getattr(known[n], flag)]
    if blocked:
        raise HTTPException(status_code=422, detail=f"Can't be {verb}: {', '.join(blocked)}")


# ---------- Waste ----------

@router.get("/waste-reasons", response_model=list[str])
def waste_reasons(user: User = Depends(current_user)):
    return WASTE_REASONS


@router.post("/waste", response_model=list[WasteRead], status_code=201, responses=STORE_NOT_FOUND)
def record_waste(sheet: WasteCreate, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Record one or more items thrown away. The value is worked out from the item's cost (empty if it has none)."""
    store_or_404(session, sheet.store_id)
    require_store(user, sheet.store_id, session)
    check_items(session, [l.item for l in sheet.lines], "wastable", "recorded as waste")
    prices = Prices(session)
    entries = [
        WasteEntry(
            store_id=sheet.store_id, wasted_on=sheet.wasted_on, item=l.item, qty=l.qty, uom=l.uom,
            reason=l.reason, note=l.note, value=prices.value(l.item, l.qty, l.uom),
            recorded_by=user.name, user_id=user.id,
        )
        for l in sheet.lines
    ]
    session.add_all(entries)
    session.commit()
    for e in entries:
        session.refresh(e)
    return entries


@router.get("/stores/{store_id}/waste", response_model=list[WasteRead], responses=STORE_NOT_FOUND)
def list_waste(store_id: int, days: int = 14, session: Session = Depends(get_session), user: User = Depends(current_user)):
    store_or_404(session, store_id)
    require_store(user, store_id, session)
    since = date.today() - timedelta(days=max(1, min(days, 365)))
    return session.exec(
        select(WasteEntry).where(WasteEntry.store_id == store_id, WasteEntry.wasted_on > since)
        .order_by(WasteEntry.wasted_on.desc(), WasteEntry.id.desc())
    ).all()


# ---------- Transfers ----------

def transfer_read(session: Session, t: Transfer, names: dict[int, str] | None = None) -> TransferRead:
    names = names or {s.id: s.name for s in session.exec(select(Store).where(Store.id.in_([t.from_store_id, t.to_store_id]))).all()}
    lines = session.exec(select(TransferLine).where(TransferLine.transfer_id == t.id).order_by(TransferLine.id)).all()
    return TransferRead(
        **t.model_dump(exclude={"id"}), id=t.id,
        from_store=names.get(t.from_store_id, "?"), to_store=names.get(t.to_store_id, "?"),
        value_sent=round(sum(l.qty_sent * l.unit_value for l in lines), 2),
        value_received=round(sum((l.qty_received or 0) * l.unit_value for l in lines), 2) if t.status == "received" else None,
        lines=[TransferLineRead(**l.model_dump()) for l in lines],
    )


@router.get("/stores/{store_id}/transfer-partners", response_model=list[StoreBrief], responses=STORE_NOT_FOUND)
def transfer_partners(store_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Stores this store can send to: the other stores in its market."""
    store = store_or_404(session, store_id)
    require_store(user, store_id, session)
    others = session.exec(
        select(Store).where(Store.market_id == store.market_id, Store.id != store_id).order_by(Store.name)
    ).all()
    return [StoreBrief(store_id=s.id, store=s.name, city=s.city) for s in others]


@router.post("/transfers", response_model=TransferRead, status_code=201, responses=STORE_NOT_FOUND)
def send_transfer(body: TransferCreate, session: Session = Depends(get_session), user: User = Depends(current_user)):
    sender = store_or_404(session, body.from_store_id)
    receiver = store_or_404(session, body.to_store_id)
    require_store(user, body.from_store_id, session)  # you can only send stock from your own store
    if sender.id == receiver.id:
        raise HTTPException(status_code=422, detail="Pick a different store to send to")
    if sender.market_id != receiver.market_id:
        raise HTTPException(status_code=422, detail="Transfers are only allowed between stores in the same market")
    check_items(session, [l.item for l in body.lines], "transferable", "transferred")
    prices = Prices(session)
    t = Transfer(from_store_id=sender.id, to_store_id=receiver.id, note=body.note, sent_by=user.name)
    session.add(t)
    session.flush()
    for l in body.lines:
        session.add(TransferLine(transfer_id=t.id, item=l.item, uom=l.uom, qty_sent=l.qty,
                                 unit_value=round(prices.unit_value(l.item, l.uom) or 0.0, 4)))  # 0 if no cost yet
    session.commit()
    session.refresh(t)
    return transfer_read(session, t)


def transfer_or_404(session: Session, transfer_id: int) -> Transfer:
    t = session.get(Transfer, transfer_id)
    if not t:
        raise HTTPException(status_code=404, detail="Transfer not found")
    return t


@router.post("/transfers/{transfer_id}/receive", response_model=TransferRead)
def receive_transfer(transfer_id: int, body: TransferReceive, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """The receiving store confirms what arrived. Lines not listed arrived exactly as sent."""
    t = transfer_or_404(session, transfer_id)
    require_store(user, t.to_store_id, session)
    if t.status != "in_transit":
        raise HTTPException(status_code=409, detail=f"This transfer is already {t.status.replace('_', ' ')}")
    lines = {l.id: l for l in session.exec(select(TransferLine).where(TransferLine.transfer_id == t.id)).all()}
    received = {r.line_id: r.qty_received for r in body.lines}
    unknown = [i for i in received if i not in lines]
    if unknown:
        raise HTTPException(status_code=422, detail="Some lines are not on this transfer")
    for line in lines.values():
        line.qty_received = received.get(line.id, line.qty_sent)
        session.add(line)
    t.status, t.received_by, t.received_at = "received", user.name, datetime.now(timezone.utc)
    session.add(t)
    session.commit()
    session.refresh(t)
    return transfer_read(session, t)


@router.post("/transfers/{transfer_id}/cancel", response_model=TransferRead)
def cancel_transfer(transfer_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    t = transfer_or_404(session, transfer_id)
    require_store(user, t.from_store_id, session)
    if t.status != "in_transit":
        raise HTTPException(status_code=409, detail=f"This transfer is already {t.status.replace('_', ' ')}")
    t.status = "cancelled"
    session.add(t)
    session.commit()
    session.refresh(t)
    return transfer_read(session, t)


@router.get("/stores/{store_id}/transfers", response_model=list[TransferRead], responses=STORE_NOT_FOUND)
def list_transfers(store_id: int, days: int = 30, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Transfers in and out of this store, newest first."""
    store_or_404(session, store_id)
    require_store(user, store_id, session)
    since = datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 365)))
    found = session.exec(
        select(Transfer).where((Transfer.from_store_id == store_id) | (Transfer.to_store_id == store_id), Transfer.sent_at >= since)
        .order_by(Transfer.sent_at.desc())
    ).all()
    names = {s.id: s.name for s in session.exec(select(Store)).all()}
    return [transfer_read(session, t, names) for t in found]
