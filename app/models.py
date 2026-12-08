from datetime import date, datetime, timezone

from sqlmodel import Field, SQLModel
from pydantic import model_validator


# ---------- Store hierarchy: Corporate -> Region -> Market -> Store ----------

class Corporate(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(max_length=100)


class Region(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    corporate_id: int = Field(foreign_key="corporate.id")
    name: str = Field(max_length=100)


class Market(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    region_id: int = Field(foreign_key="region.id")
    name: str = Field(max_length=100)


class StoreBase(SQLModel):
    name: str = Field(min_length=1, max_length=100)
    city: str = Field(max_length=100)
    market_id: int | None = Field(default=None, foreign_key="market.id")


class Store(StoreBase, table=True):
    id: int | None = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class StoreCreate(StoreBase):
    pass


class StoreRead(StoreBase):
    id: int
    created_at: datetime


# ---------- Catalog: categories, items, vendors ----------

class Category(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(max_length=100, unique=True)


class Item(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    sku: str = Field(max_length=20, unique=True)
    name: str = Field(max_length=100)
    unit: str = Field(max_length=30)
    category_id: int = Field(foreign_key="category.id")


class Vendor(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(max_length=100, unique=True)
    vendor_type: str = Field(max_length=30)


class VendorItem(SQLModel, table=True):
    vendor_id: int = Field(foreign_key="vendor.id", primary_key=True)
    item_id: int = Field(foreign_key="item.id", primary_key=True)
    case_cost: float = Field(gt=0)


# ---------- People who sign in ----------
# Roles, from least to most access:
#   crew    - counts and receives invoices at their own store
#   manager - everything crew can do, plus the shelf order of their store
#   admin   - corporate: every store

class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(max_length=200, unique=True, index=True)
    name: str = Field(max_length=100)
    role: str = Field(max_length=20)  # "crew", "manager" or "admin"
    store_id: int | None = Field(default=None, foreign_key="store.id")  # home store; empty for admins
    is_active: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UserRead(SQLModel):
    id: int
    email: str
    name: str
    role: str
    store_id: int | None
    store_name: str | None = None


class LoginResult(SQLModel):
    token: str  # send it back as "Authorization: Bearer <token>"
    user: UserRead


class DevLogin(SQLModel):
    email: str


class GoogleLogin(SQLModel):
    credential: str  # the ID token Google's sign-in button hands the browser


class AuthConfig(SQLModel):
    google_client_id: str | None
    demo_logins: bool


# ---------- Storage locations inside a restaurant ----------
# Where stock physically sits: walk-in cooler, freezer, dry storage, the front line.
# One item can live in several places (buns in dry storage AND on the line),
# so items and locations are linked many-to-many through ItemArea.

class StorageArea(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(max_length=60, unique=True)
    walk_order: int  # the order a counter walks the restaurant: 1 = first stop


class ItemArea(SQLModel, table=True):
    item_id: int = Field(foreign_key="item.id", primary_key=True)
    area_id: int = Field(foreign_key="storagearea.id", primary_key=True)


class ShelfPosition(SQLModel, table=True):
    """Where an item sits on the shelf in one location of one store (1 = counted first).
    Set by the store manager so the count walk matches the real shelf, top-left to bottom-right."""
    store_id: int = Field(foreign_key="store.id", primary_key=True)
    area_id: int = Field(foreign_key="storagearea.id", primary_key=True)
    item_id: int = Field(foreign_key="item.id", primary_key=True)
    position: int = Field(ge=1)


class ShelfOrder(SQLModel):
    """One location's items, in shelf order."""
    area: str
    items: list[str]


# ---------- Deliveries and counts ----------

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


# ---------- Stock counts ----------
# A count FORM is one walk of the shelves by one person on one day.
# Each item counted on that walk is one StockCount LINE that points back to its form.

class CountForm(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    store_id: int = Field(foreign_key="store.id")
    counted_on: date
    counted_by: str = Field(max_length=100)
    user_id: int | None = Field(default=None, foreign_key="user.id")  # who was signed in
    started_at: datetime | None = None  # when the counter started this count
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))  # when it was submitted


class CountBase(SQLModel):
    store_id: int = Field(foreign_key="store.id")
    item: str = Field(min_length=1, max_length=100)
    counted_qty: int = Field(ge=0)
    expected_qty: int = Field(ge=0)
    counted_on: date
    uom: str = Field(default="case", max_length=20)  # unit of measure: "case" or "each"
    count_form_id: int | None = Field(default=None, foreign_key="countform.id")


class StockCount(CountBase, table=True):
    id: int | None = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CountCreate(CountBase):
    pass


class CountRead(CountBase):
    id: int
    created_at: datetime


class CountLineArea(SQLModel, table=True):
    """How much of one counted item was found in one location (same unit as its line)."""
    id: int | None = Field(default=None, primary_key=True)
    count_line_id: int = Field(foreign_key="stockcount.id")
    area: str = Field(max_length=60)
    counted_qty: int = Field(ge=0)


class AreaQty(SQLModel):
    area: str = Field(min_length=1, max_length=60)
    counted_qty: int = Field(ge=0)


class CountLineIn(SQLModel):
    item: str = Field(min_length=1, max_length=100)
    uom: str = Field(default="case", max_length=20)
    expected_qty: int = Field(ge=0)
    counted_qty: int = Field(ge=0)  # the item's total across all locations
    areas: list[AreaQty] = []       # optional breakdown by location; must add up to counted_qty

    @model_validator(mode="after")
    def areas_add_up(self):
        if self.areas and sum(a.counted_qty for a in self.areas) != self.counted_qty:
            raise ValueError(f"Location counts for {self.item} do not add up to {self.counted_qty}")
        return self


class CountLineRead(CountRead):
    areas: list[AreaQty] = []


class CountFormCreate(SQLModel):
    store_id: int
    counted_on: date
    started_at: datetime | None = None
    lines: list[CountLineIn] = Field(min_length=1)
    # "counted by" is not sent: the API takes it from the signed-in user


class CountFormRead(SQLModel):
    id: int
    store_id: int
    counted_on: date
    counted_by: str
    started_at: datetime | None
    created_at: datetime  # submitted
    lines: list[CountLineRead]


class StoreEvents(SQLModel):
    store: StoreRead
    deliveries: list[DeliveryRead]
    counts: list[CountRead]


class StoreLocation(SQLModel):
    store_id: int
    store: str
    city: str
    market: str
    region: str


class CatalogItem(SQLModel):
    item_id: int
    sku: str
    name: str
    unit: str
    category: str
    vendors: list[str]
    case_cost: float = 0  # lowest price any vendor charges for one case
    locations: list[str] = []  # where this item is stored, in walk order
