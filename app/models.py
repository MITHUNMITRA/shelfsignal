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
    time_zone: str = Field(default="America/Los_Angeles", max_length=40)  # count windows use the store's local time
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
    # What a store is allowed to do with this item
    countable: bool = True     # shows up on stock counts
    wastable: bool = True      # can be recorded as waste
    transferable: bool = True  # can be sent to another store


class ItemFlags(SQLModel):
    """Change one or more of an item's flags. Leave a flag out to keep it as it is."""
    countable: bool | None = None
    wastable: bool | None = None
    transferable: bool | None = None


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
#   crew           - counts and receives invoices at their own store
#   manager        - everything crew can do, plus the shelf order of their store
#   market_manager - every store in one market (about 10 stores)
#   region_ops     - every store in one region
#   admin          - corporate: every store, plus the catalog and settings

ROLES = ("crew", "manager", "market_manager", "region_ops", "admin")

class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(max_length=200, unique=True, index=True)
    name: str = Field(max_length=100)
    role: str = Field(max_length=20)  # one of ROLES
    store_id: int | None = Field(default=None, foreign_key="store.id")  # crew and managers: home store
    market_id: int | None = Field(default=None, foreign_key="market.id")  # market managers: their market
    region_id: int | None = Field(default=None, foreign_key="region.id")  # region ops: their region
    is_active: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UserRead(SQLModel):
    id: int
    email: str
    name: str
    role: str
    store_id: int | None
    store_name: str | None = None
    market_id: int | None = None
    region_id: int | None = None
    scope: str = "All stores"  # what they can see, in words: "Store 202", "Phoenix market", "West region"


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
    case_cost: float | None = Field(default=None, ge=0)  # price per case on the invoice, if known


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
    shift: str | None = Field(default=None, max_length=20)  # "morning", "afternoon", "night"; empty = outside every window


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
    shift: str | None = None  # the count window it was submitted in; None = outside every window
    lines: list[CountLineRead]


# ---------- Count windows: every store counts three times a day ----------

class ShiftWindow(SQLModel):
    key: str     # "morning"
    label: str   # "Morning"
    window: str  # "7–9 AM"


class ShiftSlot(SQLModel):
    shift: str
    status: str  # "done", "missed", "open" (window is open now), "upcoming"
    form_ids: list[int] = []
    counted_by: list[str] = []
    submitted_at: list[datetime] = []


class CountDay(SQLModel):
    day: date
    slots: list[ShiftSlot]
    outside_ids: list[int] = []  # counts submitted outside every window that day


class CountSchedule(SQLModel):
    time_zone: str
    now_local: datetime
    current_shift: str | None  # the window open right now, if any
    windows: list[ShiftWindow]
    days: list[CountDay]  # newest first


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
    case_cost: float | None = None  # what one case costs; empty = no cost yet
    cost_source: str | None = None  # "last invoice" or "vendor catalog"
    locations: list[str] = []  # where this item is stored, in walk order
    countable: bool = True
    wastable: bool = True
    transferable: bool = True


# ---------- Waste: stock thrown away, and why ----------

WASTE_REASONS = ["Expired", "Spoiled", "Dropped or damaged", "Prep or cooking error", "Returned by guest", "Other"]


class WasteEntry(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    store_id: int = Field(foreign_key="store.id", index=True)
    wasted_on: date
    item: str = Field(max_length=100)
    qty: int = Field(gt=0)
    uom: str = Field(default="case", max_length=20)  # "case" or "each"
    reason: str = Field(max_length=40)
    note: str = Field(default="", max_length=200)
    value: float | None = None  # what it cost, worked out when it was recorded; empty = item has no cost
    recorded_by: str = Field(max_length=100)
    user_id: int | None = Field(default=None, foreign_key="user.id")
    recorded_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class WasteLineIn(SQLModel):
    item: str = Field(min_length=1, max_length=100)
    qty: int = Field(gt=0)
    uom: str = Field(default="case", regex="^(case|each)$")
    reason: str
    note: str = Field(default="", max_length=200)

    @model_validator(mode="after")
    def known_reason(self):
        if self.reason not in WASTE_REASONS:
            raise ValueError(f"Reason must be one of: {', '.join(WASTE_REASONS)}")
        return self


class WasteCreate(SQLModel):
    store_id: int
    wasted_on: date
    lines: list[WasteLineIn] = Field(min_length=1)


class WasteRead(SQLModel):
    id: int
    store_id: int
    wasted_on: date
    item: str
    qty: int
    uom: str
    reason: str
    note: str
    value: float | None
    recorded_by: str
    recorded_at: datetime


# ---------- Transfers: stock sent from one store to another ----------
# The sending store creates it ("in transit"); the receiving store confirms what
# actually arrived ("received"). The sender can cancel while it's still in transit.

class Transfer(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    from_store_id: int = Field(foreign_key="store.id", index=True)
    to_store_id: int = Field(foreign_key="store.id", index=True)
    status: str = Field(default="in_transit", max_length=20)  # "in_transit", "received", "cancelled"
    note: str = Field(default="", max_length=200)
    sent_by: str = Field(max_length=100)
    sent_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    received_by: str | None = Field(default=None, max_length=100)
    received_at: datetime | None = None


class TransferLine(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    transfer_id: int = Field(foreign_key="transfer.id", index=True)
    item: str = Field(max_length=100)
    uom: str = Field(default="case", max_length=20)
    qty_sent: int = Field(gt=0)
    qty_received: int | None = Field(default=None, ge=0)
    unit_value: float = 0  # value of one unit (case or each) when sent


class TransferLineIn(SQLModel):
    item: str = Field(min_length=1, max_length=100)
    qty: int = Field(gt=0)
    uom: str = Field(default="case", regex="^(case|each)$")


class TransferCreate(SQLModel):
    from_store_id: int
    to_store_id: int
    note: str = Field(default="", max_length=200)
    lines: list[TransferLineIn] = Field(min_length=1)


class ReceivedQty(SQLModel):
    line_id: int
    qty_received: int = Field(ge=0)


class TransferReceive(SQLModel):
    lines: list[ReceivedQty] = []  # leave a line out = it arrived exactly as sent


class TransferLineRead(SQLModel):
    id: int
    item: str
    uom: str
    qty_sent: int
    qty_received: int | None
    unit_value: float


class TransferRead(SQLModel):
    id: int
    from_store_id: int
    from_store: str
    to_store_id: int
    to_store: str
    status: str
    note: str
    sent_by: str
    sent_at: datetime
    received_by: str | None
    received_at: datetime | None
    value_sent: float
    value_received: float | None
    lines: list[TransferLineRead]


class StoreBrief(SQLModel):
    store_id: int
    store: str
    city: str


# ---------- Ordering from vendors ----------
# A store orders whole cases from one vendor. When the truck comes, the store
# checks in what arrived; that becomes the invoice (delivery lines) for the order.

class PurchaseOrder(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    store_id: int = Field(foreign_key="store.id", index=True)
    vendor: str = Field(max_length=100)
    status: str = Field(default="ordered", max_length=20)  # "ordered", "received", "cancelled"
    delivery_date: date
    note: str = Field(default="", max_length=200)
    ordered_by: str = Field(max_length=100)
    ordered_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    received_by: str | None = Field(default=None, max_length=100)
    received_at: datetime | None = None
    invoice: str | None = Field(default=None, max_length=50)  # the invoice number its delivery was saved under


class PurchaseOrderLine(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    order_id: int = Field(foreign_key="purchaseorder.id", index=True)
    item: str = Field(max_length=100)
    qty: int = Field(gt=0)  # cases ordered
    case_cost: float  # the vendor's price when ordered
    qty_received: int | None = Field(default=None, ge=0)


class OrderLineIn(SQLModel):
    item: str = Field(min_length=1, max_length=100)
    qty: int = Field(gt=0)


class OrderCreate(SQLModel):
    store_id: int
    vendor: str
    delivery_date: date
    note: str = Field(default="", max_length=200)
    lines: list[OrderLineIn] = Field(min_length=1)


class OrderReceive(SQLModel):
    invoice: str | None = Field(default=None, max_length=50)  # the vendor's invoice number, if there is one
    lines: list[ReceivedQty] = []  # leave a line out = it arrived exactly as ordered


class OrderLineRead(SQLModel):
    id: int
    item: str
    qty: int
    case_cost: float
    qty_received: int | None


class OrderRead(SQLModel):
    id: int
    store_id: int
    vendor: str
    status: str
    delivery_date: date
    note: str
    ordered_by: str
    ordered_at: datetime
    received_by: str | None
    received_at: datetime | None
    invoice: str | None
    total: float
    total_received: float | None
    lines: list[OrderLineRead]


class OrderGuideLine(SQLModel):
    """One item a vendor sells, with what the store has and what it should order."""
    item: str
    category: str
    pack: str
    case_cost: float
    on_hand: float     # cases, from the latest count of this item
    counted_on: date | None
    on_order: int      # cases on open orders not yet received
    par: int           # cases the store aims to have after a delivery
    suggested: int     # par - on hand - on order, never below zero


# ---------- Inventory balances: what stock was worth, day by day ----------
#   usage (what the store actually used up) =
#       beginning + purchases + transfers in - transfers out - ending
# Waste is part of usage; it's shown on its own so you can see how much of usage was thrown away.

class BalanceDay(SQLModel):
    day: date
    beginning: float
    purchases: float
    transfers_in: float
    transfers_out: float
    waste: float
    ending: float
    usage: float
    items_counted: int  # items with a count that day (the rest carry their last count forward)
    night_count: bool = True  # was the closing (8-10 PM) count done? If not, the day's numbers are estimates


class BalanceItem(SQLModel):
    item: str
    category: str
    countable: bool
    case_cost: float | None  # empty = no cost yet; its dollar columns are 0 and left out of totals
    beginning_qty: float  # cases
    beginning: float      # $
    purchases_qty: float
    purchases: float
    transfers_in_qty: float
    transfers_in: float
    transfers_out_qty: float
    transfers_out: float
    waste_qty: float
    waste: float
    ending_qty: float
    ending: float
    usage_qty: float
    usage: float
    last_counted: date | None


class Balances(SQLModel):
    store_id: int
    start: date
    end: date
    totals: BalanceDay  # the whole period: beginning of the first day, ending of the last
    days: list[BalanceDay]
    items: list[BalanceItem]
    items_without_cost: int = 0  # left out of the dollar totals until someone adds a cost
