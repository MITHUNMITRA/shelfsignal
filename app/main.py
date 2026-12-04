from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException
from sqlmodel import Session, select

from app.db import create_tables, get_session
from app.models import Store, StoreCreate, StoreRead


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()
    yield


app = FastAPI(
    title="ShelfSignal API",
    description="Catches inventory and delivery anomalies across store locations.",
    version="0.2.0",
    lifespan=lifespan,
)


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


@app.get("/stores/{store_id}", response_model=StoreRead)
def get_store(store_id: int, session: Session = Depends(get_session)):
    store = session.get(Store, store_id)
    if store is None:
        raise HTTPException(status_code=404, detail="Store not found")
    return store