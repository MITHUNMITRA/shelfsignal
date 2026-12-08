from datetime import date, datetime, timezone

from sqlmodel import Field, SQLModel


class StoreBase(SQLModel):
    name: str = Field(min_length=1, max_length=100)
    city: str = Field(max_length=100)


class Store(StoreBase, table=True):
    id: int | None = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class StoreCreate(StoreBase):
    pass


class StoreRead(StoreBase):
    id: int
    created_at: datetime


class DeliveryBase(SQLModel):
    store_id: int = Field(foreign_key="store.id")
    vendor: str = Field(min_length=1, max_length=100)
    item: str = Field(min_length=1, max_length=100)
    quantity: int = Field(gt=0)
    delivered_on: date
    reference: str = Field(min_length=1, max_length=50)


class Delivery(DeliveryBase, table=True):
    id: int | None = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class DeliveryCreate(DeliveryBase):
    pass


class DeliveryRead(DeliveryBase):
    id: int
    created_at: datetime


class CountBase(SQLModel):
    store_id: int = Field(foreign_key="store.id")
    item: str = Field(min_length=1, max_length=100)
    counted_qty: int = Field(ge=0)
    expected_qty: int = Field(ge=0)
    counted_on: date


class StockCount(CountBase, table=True):
    id: int | None = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CountCreate(CountBase):
    pass


class CountRead(CountBase):
    id: int
    created_at: datetime


class StoreEvents(SQLModel):
    store: StoreRead
    deliveries: list[DeliveryRead]
    counts: list[CountRead]