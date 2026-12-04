from datetime import datetime, timezone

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