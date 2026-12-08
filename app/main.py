from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException
from sqlmodel import Session, select

from app.db import create_tables, get_session
from app.models import (
    CountCreate,
    CountRead,
    Delivery,
    DeliveryCreate,
    DeliveryRead,
    StockCount,
    Store,
    StoreCreate,
    StoreEvents,
    StoreRead,
    Market, 
    Region, 
    StoreLocation,
)

STORE_NOT_FOUND = {404: {"description": "Store not found"}}


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()
    yield


app = FastAPI(
    title="ShelfSignal API",
    description="Catches inventory and delivery anomalies across store locations.",
    version="0.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_store_or_404(session: Session, store_id: int) -> Store:
    store = session.get(Store, store_id)
    if store is None:
        raise HTTPException(status_code=404, detail="Store not found")
    return store


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/stores", response_model=StoreRead, status_code=201)
def create_store(store_in: StoreCreate, session: Session = Depends(get_session)):
    store = Store.model_validate(store_in)
    session.add(store)
    session.commit()
    session.refresh(store)
    return store


@app.get("/stores", response_model=list[StoreRead])
def list_stores(session: Session = Depends(get_session)):
    return session.exec(select(Store)).all()


@app.get("/stores/{store_id}", response_model=StoreRead, responses=STORE_NOT_FOUND)
def get_store(store_id: int, session: Session = Depends(get_session)):
    return get_store_or_404(session, store_id)


@app.post("/deliveries", response_model=DeliveryRead, status_code=201, responses=STORE_NOT_FOUND)
def create_delivery(delivery_in: DeliveryCreate, session: Session = Depends(get_session)):
    get_store_or_404(session, delivery_in.store_id)
    delivery = Delivery.model_validate(delivery_in)
    session.add(delivery)
    session.commit()
    session.refresh(delivery)
    return delivery


@app.post("/counts", response_model=CountRead, status_code=201, responses=STORE_NOT_FOUND)
def create_count(count_in: CountCreate, session: Session = Depends(get_session)):
    get_store_or_404(session, count_in.store_id)
    count = StockCount.model_validate(count_in)
    session.add(count)
    session.commit()
    session.refresh(count)
    return count


@app.get("/stores/{store_id}/events", response_model=StoreEvents, responses=STORE_NOT_FOUND)
def get_store_events(store_id: int, session: Session = Depends(get_session)):
    store = get_store_or_404(session, store_id)
    deliveries = session.exec(
        select(Delivery).where(Delivery.store_id == store_id).order_by(Delivery.delivered_on)
    ).all()
    counts = session.exec(
        select(StockCount).where(StockCount.store_id == store_id).order_by(StockCount.counted_on)
    ).all()
    return {"store": store, "deliveries": deliveries, "counts": counts}


@app.get("/locations", response_model=list[StoreLocation])
def list_locations(session: Session = Depends(get_session)):
    rows = session.exec(
        select(Store, Market, Region)
        .join(Market, Store.market_id == Market.id)
        .join(Region, Market.region_id == Region.id)
        .order_by(Region.name, Market.name, Store.name)
    ).all()
    return [
        StoreLocation(store_id=s.id, store=s.name, city=s.city, market=m.name, region=r.name)
        for s, m, r in rows
    ]