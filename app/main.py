from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from fastapi.middleware.cors import CORSMiddleware
from fastapi import Depends, FastAPI, HTTPException
from sqlmodel import Session, select
from app.db import create_tables, get_session
from app.models import (Store, StoreCreate, StoreRead, Delivery, DeliveryCreate, DeliveryRead,
    StockCount, CountCreate, CountRead, StoreEvents, Market, Region, StoreLocation,
    Category, Item, Vendor, VendorItem, CatalogItem,
    CountForm, CountFormCreate, CountFormRead, CountLineRead, CountLineArea, AreaQty,
    StorageArea, ItemArea, ShelfPosition, ShelfOrder,
    User, UserRead, LoginResult, DevLogin, GoogleLogin, AuthConfig, ItemFlags, CountSchedule)
from app import auth, shifts
from app.movements import router as movements_router
from app.ordering import router as ordering_router
from app.balances import router as balances_router
from app.costs import Prices
from app.auth import current_user, require_manager, require_store

@asynccontextmanager
async def lifespan(app):
    create_tables()
    yield

app = FastAPI(
    title="ShelfSignal API",
    description="Catches inventory and delivery anomalies across store locations.",
    version="0.9.0",
    lifespan=lifespan,
)
app.include_router(movements_router)
app.include_router(ordering_router)
app.include_router(balances_router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)
STORE_NOT_FOUND = {404: {"description": "Store not found"}}

def get_store_or_404(session, store_id):
    store = session.get(Store, store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    return store

@app.get("/health")
def health():
    return {"status": "ok"}


# ---------- Sign-in (these are the only endpoints you can call without signing in) ----------

@app.get("/auth/config", response_model=AuthConfig)
def auth_config():
    """Tells the sign-in page which sign-in options to show."""
    return AuthConfig(google_client_id=auth.GOOGLE_CLIENT_ID, demo_logins=auth.DEMO_LOGINS)


@app.get("/auth/demo-users", response_model=list[UserRead])
def demo_users(session: Session = Depends(get_session)):
    if not auth.DEMO_LOGINS:
        raise HTTPException(status_code=404, detail="Demo logins are turned off")
    users = session.exec(select(User).where(User.is_active).order_by(User.role, User.name)).all()
    return [auth.user_read(session, u) for u in users]


@app.post("/auth/dev-login", response_model=LoginResult)
def dev_login(body: DevLogin, session: Session = Depends(get_session)):
    """Demo only: sign in as a set-up user without a password. Off in production."""
    if not auth.DEMO_LOGINS:
        raise HTTPException(status_code=404, detail="Demo logins are turned off")
    user = auth.find_user_by_email(session, body.email)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="No such user")
    return LoginResult(token=auth.make_token(user), user=auth.user_read(session, user))


@app.post("/auth/google", response_model=LoginResult)
def google_login(body: GoogleLogin, session: Session = Depends(get_session)):
    """Single sign-on with Google: check Google's ID token, then match the email to a set-up user."""
    claims = auth.verify_google_token(body.credential)
    if not claims.get("email_verified"):
        raise HTTPException(status_code=401, detail="Google has not verified this email")
    user = auth.find_user_by_email(session, claims["email"])
    if not user or not user.is_active:
        # Like a company directory: signing in with Google is not enough, someone must set you up first
        raise HTTPException(status_code=403, detail=f"{claims['email']} is not set up in ShelfSignal. Ask your admin to add you.")
    return LoginResult(token=auth.make_token(user), user=auth.user_read(session, user))


@app.get("/auth/me", response_model=UserRead)
def me(user: User = Depends(current_user), session: Session = Depends(get_session)):
    return auth.user_read(session, user)


# ---------- Everything below needs a signed-in user ----------

@app.post("/stores", response_model=StoreRead, status_code=201)
def create_store(store: StoreCreate, session: Session = Depends(get_session), user: User = Depends(current_user)):
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Only an admin can add stores")
    db_store = Store.model_validate(store)
    session.add(db_store); session.commit(); session.refresh(db_store)
    return db_store

@app.get("/stores", response_model=list[StoreRead])
def list_stores(session: Session = Depends(get_session), user: User = Depends(current_user)):
    query = select(Store).join(Market, Store.market_id == Market.id, isouter=True)
    scope = auth.store_filter(user)
    return session.exec(query if scope is None else query.where(scope)).all()

@app.get("/locations", response_model=list[StoreLocation])
def list_locations(session: Session = Depends(get_session), user: User = Depends(current_user)):
    query = select(Store, Market, Region).join(Market, Store.market_id == Market.id).join(Region, Market.region_id == Region.id)
    scope = auth.store_filter(user)  # only the stores this person may see
    if scope is not None:
        query = query.where(scope)
    rows = session.exec(query.order_by(Region.name, Market.name, Store.name)).all()
    return [StoreLocation(store_id=s.id, store=s.name, city=s.city, market=m.name, region=r.name) for s, m, r in rows]

@app.get("/stores/{store_id}", response_model=StoreRead, responses=STORE_NOT_FOUND)
def get_store(store_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    store = get_store_or_404(session, store_id)
    require_store(user, store_id, session)
    return store

@app.post("/deliveries", response_model=DeliveryRead, status_code=201, responses=STORE_NOT_FOUND)
def create_delivery(delivery: DeliveryCreate, session: Session = Depends(get_session), user: User = Depends(current_user)):
    get_store_or_404(session, delivery.store_id)
    require_store(user, delivery.store_id, session)
    d = Delivery.model_validate(delivery)
    session.add(d); session.commit(); session.refresh(d)
    return d

@app.post("/counts", response_model=CountRead, status_code=201, responses=STORE_NOT_FOUND)
def create_count(count: CountCreate, session: Session = Depends(get_session), user: User = Depends(current_user)):
    get_store_or_404(session, count.store_id)
    require_store(user, count.store_id, session)
    c = StockCount.model_validate(count)
    session.add(c); session.commit(); session.refresh(c)
    return c

@app.get("/stores/{store_id}/events", response_model=StoreEvents, responses=STORE_NOT_FOUND)
def store_events(store_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    store = get_store_or_404(session, store_id)
    require_store(user, store_id, session)
    deliveries = session.exec(select(Delivery).where(Delivery.store_id == store_id).order_by(Delivery.delivered_on)).all()
    counts = session.exec(select(StockCount).where(StockCount.store_id == store_id).order_by(StockCount.counted_on)).all()
    return {"store": store, "deliveries": deliveries, "counts": counts}


@app.get("/catalog", response_model=list[CatalogItem])
def list_catalog(session: Session = Depends(get_session), user: User = Depends(current_user)):
    items = session.exec(
        select(Item, Category)
        .join(Category, Item.category_id == Category.id)
        .order_by(Category.name, Item.name)
    ).all()
    sells = session.exec(
        select(VendorItem.item_id, Vendor.name, VendorItem.case_cost).join(Vendor, VendorItem.vendor_id == Vendor.id)
    ).all()

    vendors_by_item: dict[int, list[str]] = {}
    for item_id, vendor_name, _ in sells:
        vendors_by_item.setdefault(item_id, []).append(vendor_name)
    prices = Prices(session)  # last invoice price, else cheapest vendor price, else no cost

    # Where each item is stored, in the order a counter walks the restaurant
    stored = session.exec(
        select(ItemArea.item_id, StorageArea.name).join(StorageArea, ItemArea.area_id == StorageArea.id)
        .order_by(StorageArea.walk_order)
    ).all()
    areas_by_item: dict[int, list[str]] = {}
    for item_id, area_name in stored:
        areas_by_item.setdefault(item_id, []).append(area_name)

    return [
        CatalogItem(
            item_id=item.id, sku=item.sku, name=item.name, unit=item.unit,
            category=category.name, vendors=sorted(vendors_by_item.get(item.id, [])),
            case_cost=round(prices.case_cost[item.name], 2) if prices.has_cost(item.name) else None,
            cost_source=prices.source.get(item.name),
            locations=areas_by_item.get(item.id, []),
            countable=item.countable, wastable=item.wastable, transferable=item.transferable,
        )
        for item, category in items
    ]


@app.patch("/items/{item_id}/flags", response_model=ItemFlags, responses={404: {"description": "Item not found"}})
def set_item_flags(item_id: int, flags: ItemFlags, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Turn countable / wastable / transferable on or off for one item (corporate admins only)."""
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Only a corporate admin can change the item catalog")
    item = session.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    for name, value in flags.model_dump(exclude_none=True).items():
        setattr(item, name, value)
    session.add(item); session.commit(); session.refresh(item)
    return ItemFlags(countable=item.countable, wastable=item.wastable, transferable=item.transferable)


def items_where(session: Session, names: list[str], flag: str) -> list[str]:
    """Of these item names, the catalog items that have this flag turned off."""
    return list(session.exec(select(Item.name).where(Item.name.in_(names), getattr(Item, flag) == False)).all())  # noqa: E712


# ---------- Count forms: one form per walk of the shelves, with its lines inside ----------

def form_with_lines(session: Session, form: CountForm) -> CountFormRead:
    lines = session.exec(
        select(StockCount).where(StockCount.count_form_id == form.id).order_by(StockCount.item)
    ).all()
    # The per-location breakdown of every line, fetched in one query
    breakdown: dict[int, list[AreaQty]] = {}
    if lines:
        for part in session.exec(
            select(CountLineArea).where(CountLineArea.count_line_id.in_([l.id for l in lines])).order_by(CountLineArea.id)
        ).all():
            breakdown.setdefault(part.count_line_id, []).append(AreaQty(area=part.area, counted_qty=part.counted_qty))
    return CountFormRead(
        id=form.id, store_id=form.store_id, counted_on=form.counted_on, counted_by=form.counted_by,
        started_at=form.started_at, created_at=form.created_at, shift=form.shift,
        lines=[CountLineRead(**l.model_dump(), areas=breakdown.get(l.id, [])) for l in lines],
    )


@app.post("/count-forms", response_model=CountFormRead, status_code=201, responses=STORE_NOT_FOUND)
def create_count_form(form_in: CountFormCreate, session: Session = Depends(get_session), user: User = Depends(current_user)):
    store = get_store_or_404(session, form_in.store_id)
    require_store(user, form_in.store_id, session)
    not_countable = items_where(session, [l.item for l in form_in.lines], "countable")
    if not_countable:
        raise HTTPException(status_code=422, detail=f"Not countable: {', '.join(not_countable)}")
    submitted = datetime.now(timezone.utc)
    form = CountForm(
        store_id=form_in.store_id, counted_on=form_in.counted_on,
        counted_by=user.name, user_id=user.id,  # taken from the sign-in, so it can't be typed wrong or faked
        started_at=form_in.started_at, created_at=submitted,
        shift=shifts.shift_at(submitted, store.time_zone),  # the count window it landed in, by the store's clock
    )
    session.add(form)
    session.flush()  # gives the form its id, so the lines can point to it
    for line in form_in.lines:
        count = StockCount(
            store_id=form_in.store_id, counted_on=form_in.counted_on, count_form_id=form.id,
            item=line.item, uom=line.uom, expected_qty=line.expected_qty, counted_qty=line.counted_qty,
        )
        session.add(count)
        session.flush()  # gives the line its id, so its locations can point to it
        for part in line.areas:
            session.add(CountLineArea(count_line_id=count.id, area=part.area, counted_qty=part.counted_qty))
    session.commit()  # the form and all its lines are saved together, or not at all
    session.refresh(form)
    return form_with_lines(session, form)


@app.get("/stores/{store_id}/count-forms", response_model=list[CountFormRead], responses=STORE_NOT_FOUND)
def list_count_forms(store_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    get_store_or_404(session, store_id)
    require_store(user, store_id, session)
    forms = session.exec(
        select(CountForm).where(CountForm.store_id == store_id)
        .order_by(CountForm.counted_on.desc(), CountForm.id.desc())
    ).all()
    return [form_with_lines(session, f) for f in forms]


@app.get("/stores/{store_id}/count-schedule", response_model=CountSchedule, responses=STORE_NOT_FOUND)
def count_schedule(store_id: int, days: int = 14, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """The last few days, window by window: counted, missed, open now, or still to come."""
    store = get_store_or_404(session, store_id)
    require_store(user, store_id, session)
    days = max(1, min(days, 90))
    since = datetime.now(timezone.utc) - timedelta(days=days + 1)
    forms = session.exec(select(CountForm).where(CountForm.store_id == store_id, CountForm.created_at >= since)).all()
    return shifts.schedule(forms, store.time_zone, days)


@app.get("/storage-areas", response_model=list[str])
def list_storage_areas(session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Storage locations in walk order: the route a counter takes through the restaurant."""
    return session.exec(select(StorageArea.name).order_by(StorageArea.walk_order)).all()


# ---------- Shelf order: the counting route inside each location ----------

def shelf_order_for(session: Session, store_id: int, area: StorageArea) -> ShelfOrder:
    """Items in one location, in the order this store set. Items with no saved spot
    go at the end, grouped by category so similar items stay together."""
    items = session.exec(
        select(Item, Category).join(ItemArea, ItemArea.item_id == Item.id)
        .join(Category, Item.category_id == Category.id)
        .where(ItemArea.area_id == area.id)
        .order_by(Category.name, Item.name)
    ).all()
    saved = {
        p.item_id: p.position
        for p in session.exec(
            select(ShelfPosition).where(ShelfPosition.store_id == store_id, ShelfPosition.area_id == area.id)
        ).all()
    }
    default_place = {item.id: i for i, (item, _) in enumerate(items)}
    ordered = sorted(
        (item for item, _ in items),
        key=lambda item: (0, saved[item.id]) if item.id in saved else (1, default_place[item.id]),
    )
    return ShelfOrder(area=area.name, items=[item.name for item in ordered])


@app.get("/stores/{store_id}/shelf-order", response_model=list[ShelfOrder], responses=STORE_NOT_FOUND)
def get_shelf_order(store_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    get_store_or_404(session, store_id)
    require_store(user, store_id, session)
    areas = session.exec(select(StorageArea).order_by(StorageArea.walk_order)).all()
    return [shelf_order_for(session, store_id, area) for area in areas]


@app.put("/stores/{store_id}/shelf-order", response_model=ShelfOrder, responses=STORE_NOT_FOUND)
def set_shelf_order(store_id: int, order: ShelfOrder, session: Session = Depends(get_session), user: User = Depends(current_user)):
    """Save the shelf order for one location: the full list of its items, first to last."""
    get_store_or_404(session, store_id)
    require_store(user, store_id, session)
    require_manager(user)
    area = session.exec(select(StorageArea).where(StorageArea.name == order.area)).first()
    if not area:
        raise HTTPException(status_code=404, detail="Storage location not found")
    in_area = {
        item.name: item.id
        for item in session.exec(
            select(Item).join(ItemArea, ItemArea.item_id == Item.id).where(ItemArea.area_id == area.id)
        ).all()
    }
    unknown = [name for name in order.items if name not in in_area]
    if unknown:
        raise HTTPException(status_code=422, detail=f"Not kept in {area.name}: {', '.join(unknown)}")
    if len(set(order.items)) != len(order.items):
        raise HTTPException(status_code=422, detail="Each item can appear only once")

    # Replace this location's order for this store, all at once
    for old in session.exec(
        select(ShelfPosition).where(ShelfPosition.store_id == store_id, ShelfPosition.area_id == area.id)
    ).all():
        session.delete(old)
    for position, name in enumerate(order.items, start=1):
        session.add(ShelfPosition(store_id=store_id, area_id=area.id, item_id=in_area[name], position=position))
    session.commit()
    return shelf_order_for(session, store_id, area)


@app.get("/count-forms/{form_id}", response_model=CountFormRead, responses={404: {"description": "Count form not found"}})
def get_count_form(form_id: int, session: Session = Depends(get_session), user: User = Depends(current_user)):
    form = session.get(CountForm, form_id)
    if not form:
        raise HTTPException(status_code=404, detail="Count form not found")
    require_store(user, form.store_id, session)
    return form_with_lines(session, form)
