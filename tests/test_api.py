import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from sqlmodel.pool import StaticPool

from app.db import get_session
from app.main import app


# ---------- Setup: a throwaway database just for tests ----------

@pytest.fixture
def client():
    engine = create_engine(
        "sqlite://",  # an empty database that lives in memory
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    def get_test_session():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = get_test_session
    test_client = TestClient(app)
    test_client.engine = engine  # lets a test add rows directly, like catalog items
    # Most tests act as a corporate admin, who may do everything
    add_user(test_client, "admin@test.dev", "Test Admin", "admin")
    sign_in(test_client, "admin@test.dev")
    yield test_client
    app.dependency_overrides.clear()


def add_user(client, email, name, role, store_id=None, market_id=None, region_id=None):
    from app.models import User
    with Session(client.engine) as session:
        session.add(User(email=email, name=name, role=role, store_id=store_id, market_id=market_id, region_id=region_id))
        session.commit()


def sign_in(client, email):
    """Sign in with a demo login and send the token on every later request."""
    token = client.post("/auth/dev-login", json={"email": email}).json()["token"]
    client.headers["Authorization"] = f"Bearer {token}"


def make_store(client):
    return client.post("/stores", json={"name": "Store 101", "city": "Austin"}).json()


# ---------- Tests ----------

def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_create_and_get_store(client):
    created = make_store(client)
    assert created["name"] == "Store 101"

    response = client.get(f"/stores/{created['id']}")
    assert response.status_code == 200
    assert response.json()["city"] == "Austin"


def test_missing_store_returns_404(client):
    response = client.get("/stores/999")
    assert response.status_code == 404
    assert response.json()["detail"] == "Store not found"


def test_store_without_name_is_rejected(client):
    response = client.post("/stores", json={"name": "", "city": "Austin"})
    assert response.status_code == 422


def test_delivery_with_zero_quantity_is_rejected(client):
    store = make_store(client)
    response = client.post("/deliveries", json={
        "store_id": store["id"], "vendor": "Summit Foodservice", "item": "Hamburger Buns 4in",
        "quantity": 0, "delivered_on": "2026-12-01", "reference": "INV-1",
    })
    assert response.status_code == 422


def test_delivery_for_unknown_store_returns_404(client):
    response = client.post("/deliveries", json={
        "store_id": 999, "vendor": "Summit Foodservice", "item": "Hamburger Buns 4in",
        "quantity": 5, "delivered_on": "2026-12-01", "reference": "INV-1",
    })
    assert response.status_code == 404


def test_events_show_deliveries_and_counts(client):
    store = make_store(client)
    client.post("/deliveries", json={
        "store_id": store["id"], "vendor": "Golden Crust Bakery", "item": "Hamburger Buns 4in",
        "quantity": 10, "delivered_on": "2026-12-01", "reference": "INV-1",
    })
    client.post("/counts", json={
        "store_id": store["id"], "item": "Hamburger Buns 4in",
        "counted_qty": 8, "expected_qty": 10, "counted_on": "2026-12-02",
    })

    events = client.get(f"/stores/{store['id']}/events").json()
    assert len(events["deliveries"]) == 1
    assert len(events["counts"]) == 1
    assert events["counts"][0]["counted_qty"] == 8


def test_count_form_saves_lines_inside_it(client):
    store = make_store(client)
    response = client.post("/count-forms", json={
        "store_id": store["id"], "counted_on": "2026-12-07",
        "lines": [
            {"item": "Hamburger Buns 4in", "uom": "case", "expected_qty": 10, "counted_qty": 8},
            {"item": "Canola Frying Oil", "uom": "case", "expected_qty": 4, "counted_qty": 4},
        ],
    })
    assert response.status_code == 201
    form = response.json()
    assert len(form["lines"]) == 2

    forms = client.get(f"/stores/{store['id']}/count-forms").json()
    assert len(forms) == 1
    assert forms[0]["counted_by"] == "Test Admin"  # taken from the sign-in, not typed


def test_count_form_needs_at_least_one_line(client):
    store = make_store(client)
    response = client.post("/count-forms", json={
        "store_id": store["id"], "counted_on": "2026-12-07", "lines": [],
    })
    assert response.status_code == 422


def test_count_line_keeps_its_location_breakdown(client):
    store = make_store(client)
    lines = [{
        "item": "Hamburger Buns 4in", "uom": "case", "expected_qty": 10, "counted_qty": 9,
        "areas": [{"area": "Dry Storage", "counted_qty": 7}, {"area": "Front Line", "counted_qty": 2}],
    }]
    response = client.post("/count-forms", json={
        "store_id": store["id"], "counted_on": "2026-12-07", "lines": lines,
    })
    assert response.status_code == 201
    saved = response.json()["lines"][0]
    assert saved["counted_qty"] == 9
    assert [a["area"] for a in saved["areas"]] == ["Dry Storage", "Front Line"]


def test_location_counts_must_add_up_to_the_total(client):
    store = make_store(client)
    lines = [{
        "item": "Hamburger Buns 4in", "uom": "case", "expected_qty": 10, "counted_qty": 9,
        "areas": [{"area": "Dry Storage", "counted_qty": 7}, {"area": "Front Line", "counted_qty": 5}],
    }]
    response = client.post("/count-forms", json={
        "store_id": store["id"], "counted_on": "2026-12-07", "lines": lines,
    })
    assert response.status_code == 422


# ---------- Shelf order ----------

def add_cooler_with_items(client, names):
    """A Walk-in Cooler location that holds the given items."""
    from app.models import Category, Item, ItemArea, StorageArea
    with Session(client.engine) as session:
        category = Category(name="Meat & Poultry")
        cooler = StorageArea(name="Walk-in Cooler", walk_order=1)
        session.add(category)
        session.add(cooler)
        session.flush()
        for i, name in enumerate(names):
            item = Item(sku=f"SKU-{i}", name=name, unit="case", category_id=category.id)
            session.add(item)
            session.flush()
            session.add(ItemArea(item_id=item.id, area_id=cooler.id))
        session.commit()


def test_shelf_order_starts_alphabetical_and_can_be_changed(client):
    store = make_store(client)
    add_cooler_with_items(client, ["Bacon", "Chicken", "Beef Patties"])

    first = client.get(f"/stores/{store['id']}/shelf-order").json()
    assert first == [{"area": "Walk-in Cooler", "items": ["Bacon", "Beef Patties", "Chicken"]}]

    new_order = {"area": "Walk-in Cooler", "items": ["Chicken", "Bacon", "Beef Patties"]}
    assert client.put(f"/stores/{store['id']}/shelf-order", json=new_order).status_code == 200
    assert client.get(f"/stores/{store['id']}/shelf-order").json()[0]["items"] == ["Chicken", "Bacon", "Beef Patties"]


def test_shelf_order_rejects_items_not_kept_there(client):
    store = make_store(client)
    add_cooler_with_items(client, ["Bacon"])
    response = client.put(f"/stores/{store['id']}/shelf-order", json={"area": "Walk-in Cooler", "items": ["Bacon", "Ice Cream"]})
    assert response.status_code == 422


# ---------- Sign-in and permissions ----------

def test_api_needs_sign_in(client):
    client.headers.pop("Authorization")
    assert client.get("/locations").status_code == 401
    assert client.get("/health").status_code == 200  # health checks stay open


def test_crew_counts_only_their_own_store(client):
    home = make_store(client)
    other = make_store(client)
    add_user(client, "maria@test.dev", "Maria G.", "crew", store_id=home["id"])
    sign_in(client, "maria@test.dev")
    line = [{"item": "Bacon", "uom": "case", "expected_qty": 2, "counted_qty": 2}]
    ok = client.post("/count-forms", json={"store_id": home["id"], "counted_on": "2026-12-07", "lines": line})
    assert ok.status_code == 201
    assert ok.json()["counted_by"] == "Maria G."
    blocked = client.post("/count-forms", json={"store_id": other["id"], "counted_on": "2026-12-07", "lines": line})
    assert blocked.status_code == 403


def test_only_managers_set_shelf_order(client):
    store = make_store(client)
    add_cooler_with_items(client, ["Bacon"])
    add_user(client, "maria@test.dev", "Maria G.", "crew", store_id=store["id"])
    sign_in(client, "maria@test.dev")
    response = client.put(f"/stores/{store['id']}/shelf-order", json={"area": "Walk-in Cooler", "items": ["Bacon"]})
    assert response.status_code == 403


def test_google_sign_in_matches_a_set_up_user(client, monkeypatch):
    from app import auth
    add_user(client, "mithun@example.com", "Mithun", "admin")
    # Pretend Google checked the token (the real check calls Google's servers)
    monkeypatch.setattr(auth, "verify_google_token", lambda credential: {"email": "Mithun@example.com", "email_verified": True})
    response = client.post("/auth/google", json={"credential": "fake-google-id-token"})
    assert response.status_code == 200
    assert response.json()["user"]["name"] == "Mithun"

    monkeypatch.setattr(auth, "verify_google_token", lambda credential: {"email": "stranger@example.com", "email_verified": True})
    assert client.post("/auth/google", json={"credential": "fake"}).status_code == 403


# ---------- Item flags and count windows ----------

def test_items_not_countable_are_rejected_on_a_count(client):
    store = make_store(client)
    add_cooler_with_items(client, ["Beef Patties", "Nitrile Gloves"])
    gloves = next(i for i in client.get("/catalog").json() if i["name"] == "Nitrile Gloves")
    assert gloves["countable"] and gloves["wastable"] and gloves["transferable"]  # everything is on by default

    changed = client.patch(f"/items/{gloves['item_id']}/flags", json={"countable": False})
    assert changed.json() == {"countable": False, "wastable": True, "transferable": True}

    line = {"item": "Nitrile Gloves", "expected_qty": 2, "counted_qty": 2}
    response = client.post("/count-forms", json={"store_id": store["id"], "counted_on": "2026-12-07", "lines": [line]})
    assert response.status_code == 422
    assert "Not countable: Nitrile Gloves" in response.json()["detail"]


def test_only_admins_change_item_flags(client):
    store = make_store(client)
    add_cooler_with_items(client, ["Beef Patties"])
    item_id = client.get("/catalog").json()[0]["item_id"]
    add_user(client, "kevin@test.dev", "Kevin", "manager", store["id"])
    sign_in(client, "kevin@test.dev")
    assert client.patch(f"/items/{item_id}/flags", json={"wastable": False}).status_code == 403


def test_count_windows_follow_the_store_clock():
    from datetime import datetime, timezone
    from app.shifts import shift_at
    la = "America/Los_Angeles"  # UTC-8 in December
    assert shift_at(datetime(2026, 12, 8, 15, 30, tzinfo=timezone.utc), la) == "morning"    # 7:30 AM
    assert shift_at(datetime(2026, 12, 9, 1, 0, tzinfo=timezone.utc), la) == "afternoon"    # 5:00 PM
    assert shift_at(datetime(2026, 12, 9, 4, 59, tzinfo=timezone.utc), la) == "night"       # 8:59 PM
    assert shift_at(datetime(2026, 12, 8, 17, 0, tzinfo=timezone.utc), la) is None          # 9:00 AM: window closed
    assert shift_at(datetime(2026, 12, 8, 15, 30, tzinfo=timezone.utc), "America/Chicago") is None  # 9:30 AM there


def test_schedule_marks_done_missed_open_and_upcoming():
    from datetime import datetime, timezone
    from app.models import CountForm
    from app.shifts import schedule
    la = "America/Los_Angeles"
    morning = CountForm(id=1, store_id=1, counted_on="2026-12-08", counted_by="Maria",
                        created_at=datetime(2026, 12, 8, 15, 40, tzinfo=timezone.utc), shift="morning")
    late = CountForm(id=2, store_id=1, counted_on="2026-12-08", counted_by="Luis",
                     created_at=datetime(2026, 12, 8, 19, 0, tzinfo=timezone.utc), shift=None)  # 11 AM
    now = datetime(2026, 12, 9, 0, 30, tzinfo=timezone.utc)  # 4:30 PM on Dec 8 in LA
    result = schedule([morning, late], la, days=2, now=now)
    today = result.days[0]
    assert str(today.day) == "2026-12-08"
    assert [s.status for s in today.slots] == ["done", "open", "upcoming"]
    assert today.slots[0].counted_by == ["Maria"]
    assert today.outside_ids == [2]
    assert result.current_shift == "afternoon"
    assert [s.status for s in result.days[1].slots] == ["missed", "missed", "missed"]  # nobody counted yesterday


# ---------- Waste and transfers ----------

def add_priced_items(client, items):
    """Catalog items with a vendor price: (name, pack size, case cost, flags)."""
    from app.models import Category, Item, Vendor, VendorItem
    with Session(client.engine) as session:
        category = Category(name="Test")
        vendor = Vendor(name="Summit", vendor_type="broadline")
        session.add(category); session.add(vendor); session.flush()
        for i, (name, unit, cost, flags) in enumerate(items):
            item = Item(sku=f"T-{i}", name=name, unit=unit, category_id=category.id, **flags)
            session.add(item); session.flush()
            session.add(VendorItem(vendor_id=vendor.id, item_id=item.id, case_cost=cost))
        session.commit()


def make_market_with_stores(client, count=2):
    from app.models import Corporate, Market, Region, Store
    with Session(client.engine) as session:
        corp = Corporate(name="Co"); session.add(corp); session.flush()
        region = Region(corporate_id=corp.id, name="West"); session.add(region); session.flush()
        market = Market(region_id=region.id, name="LA"); session.add(market); session.flush()
        stores = [Store(name=f"Store {i}", city="LA", market_id=market.id) for i in range(1, count + 1)]
        session.add_all(stores); session.commit()
        return [s.id for s in stores]


def test_waste_is_valued_and_listed(client):
    store = make_store(client)
    add_priced_items(client, [("Buns", "case of 96", 28.80, {}), ("Cups", "case of 1000", 58.0, {"wastable": False})])
    response = client.post("/waste", json={"store_id": store["id"], "wasted_on": "2026-12-08", "lines": [
        {"item": "Buns", "qty": 2, "uom": "case", "reason": "Expired"},
        {"item": "Buns", "qty": 24, "uom": "each", "reason": "Dropped or damaged", "note": "tray fell"},
    ]})
    assert response.status_code == 201
    assert [w["value"] for w in response.json()] == [57.6, 7.2]  # 2 cases, and a quarter case
    assert response.json()[0]["recorded_by"] == "Test Admin"

    blocked = client.post("/waste", json={"store_id": store["id"], "wasted_on": "2026-12-08", "lines": [
        {"item": "Cups", "qty": 1, "reason": "Expired"}]})
    assert blocked.status_code == 422 and "Can't be recorded as waste: Cups" in blocked.json()["detail"]

    bad_reason = client.post("/waste", json={"store_id": store["id"], "wasted_on": "2026-12-08", "lines": [
        {"item": "Buns", "qty": 1, "reason": "Felt like it"}]})
    assert bad_reason.status_code == 422


def test_transfer_is_sent_then_received(client):
    a, b = make_market_with_stores(client)
    add_priced_items(client, [("Buns", "case of 96", 28.80, {}), ("Shrimp", "5 x 2 lb", 96.0, {"transferable": False})])
    sent = client.post("/transfers", json={"from_store_id": a, "to_store_id": b, "lines": [{"item": "Buns", "qty": 3}]})
    assert sent.status_code == 201
    t = sent.json()
    assert t["status"] == "in_transit" and t["value_sent"] == 86.4 and t["to_store"] == "Store 2"

    # The receiving store finds only 2 cases on the truck
    received = client.post(f"/transfers/{t['id']}/receive", json={"lines": [{"line_id": t["lines"][0]["id"], "qty_received": 2}]})
    assert received.json()["status"] == "received"
    assert received.json()["value_received"] == 57.6
    assert client.post(f"/transfers/{t['id']}/receive", json={}).status_code == 409  # can't receive twice

    both = client.get(f"/stores/{b}/transfers").json()
    assert len(both) == 1 and both[0]["from_store"] == "Store 1"

    blocked = client.post("/transfers", json={"from_store_id": a, "to_store_id": b, "lines": [{"item": "Shrimp", "qty": 1}]})
    assert blocked.status_code == 422 and "Can't be transferred: Shrimp" in blocked.json()["detail"]


def test_crew_cannot_send_from_or_receive_for_another_store(client):
    a, b = make_market_with_stores(client)
    add_priced_items(client, [("Buns", "case of 96", 28.80, {})])
    add_user(client, "maria@test.dev", "Maria", "crew", a)
    t = client.post("/transfers", json={"from_store_id": a, "to_store_id": b, "lines": [{"item": "Buns", "qty": 1}]}).json()
    sign_in(client, "maria@test.dev")
    assert client.post("/transfers", json={"from_store_id": b, "to_store_id": a, "lines": [{"item": "Buns", "qty": 1}]}).status_code == 403
    assert client.post(f"/transfers/{t['id']}/receive", json={}).status_code == 403  # it's going to store b, not hers
    assert client.post(f"/transfers/{t['id']}/cancel").json()["status"] == "cancelled"  # but she can cancel her store's own


# ---------- Ordering ----------

def test_order_guide_suggests_par_minus_on_hand(client):
    store = make_store(client)
    add_priced_items(client, [("Buns", "case of 96", 28.80, {})])
    from datetime import date
    today = str(date.today())
    for qty in (8, 12):  # a typical delivery is 10 cases, so par is 15
        client.post("/deliveries", json={"store_id": store["id"], "vendor": "Summit", "item": "Buns", "quantity": qty,
                                         "delivered_on": today, "reference": f"INV-{qty}"})
    client.post("/count-forms", json={"store_id": store["id"], "counted_on": today,
                                       "lines": [{"item": "Buns", "uom": "each", "expected_qty": 0, "counted_qty": 384}]})  # 4 cases
    line = client.get(f"/stores/{store['id']}/order-guide", params={"vendor": "Summit"}).json()[0]
    assert (line["par"], line["on_hand"], line["on_order"], line["suggested"]) == (15, 4.0, 0, 11)


def test_order_is_placed_then_received_as_an_invoice(client):
    store = make_store(client)
    add_priced_items(client, [("Buns", "case of 96", 28.80, {})])
    from datetime import date, timedelta
    tomorrow = str(date.today() + timedelta(days=1))
    order = client.post("/orders", json={"store_id": store["id"], "vendor": "Summit", "delivery_date": tomorrow,
                                         "lines": [{"item": "Buns", "qty": 5}]})
    assert order.status_code == 201 and order.json()["total"] == 144.0
    o = order.json()

    # It shows as on order in the guide, so it isn't suggested twice
    assert client.get(f"/stores/{store['id']}/order-guide", params={"vendor": "Summit"}).json()[0]["on_order"] == 5

    got = client.post(f"/orders/{o['id']}/receive", json={"invoice": "INV-777", "lines": [{"line_id": o["lines"][0]["id"], "qty_received": 4}]})
    assert got.json()["status"] == "received" and got.json()["total_received"] == 115.2
    deliveries = client.get(f"/stores/{store['id']}/events").json()["deliveries"]
    assert [(d["reference"], d["quantity"]) for d in deliveries] == [("INV-777", 4)]


def test_order_rejects_items_the_vendor_does_not_sell(client):
    store = make_store(client)
    add_priced_items(client, [("Buns", "case of 96", 28.80, {})])
    from datetime import date
    response = client.post("/orders", json={"store_id": store["id"], "vendor": "Summit", "delivery_date": str(date.today()),
                                            "lines": [{"item": "Caviar", "qty": 1}]})
    assert response.status_code == 422 and "doesn't sell: Caviar" in response.json()["detail"]


# ---------- Inventory balances ----------

def test_balances_follow_the_usage_formula(client):
    a, b = make_market_with_stores(client)
    add_priced_items(client, [("Buns", "case of 96", 10.0, {})])

    def count(day, cases):
        client.post("/count-forms", json={"store_id": a, "counted_on": day,
                                           "lines": [{"item": "Buns", "expected_qty": 0, "counted_qty": cases}]})
    count("2026-12-01", 10)                       # ending Dec 1: 10 cases
    client.post("/deliveries", json={"store_id": a, "vendor": "Summit", "item": "Buns", "quantity": 6,
                                     "delivered_on": "2026-12-02", "reference": "INV-1"})  # bought 6
    client.post("/waste", json={"store_id": a, "wasted_on": "2026-12-02", "lines": [{"item": "Buns", "qty": 48, "uom": "each", "reason": "Expired"}]})  # half a case
    count("2026-12-02", 9)                        # ending Dec 2: 9 cases

    data = client.get(f"/stores/{a}/balances", params={"start": "2026-12-02", "end": "2026-12-03"}).json()
    day2, day3 = data["days"]
    assert (day2["beginning"], day2["purchases"], day2["waste"], day2["ending"], day2["usage"]) == (100.0, 60.0, 5.0, 90.0, 70.0)
    assert (day3["beginning"], day3["ending"], day3["usage"], day3["items_counted"]) == (90.0, 90.0, 0.0, 0)  # not counted: carried forward
    buns = data["items"][0]
    assert (buns["beginning_qty"], buns["purchases_qty"], buns["waste_qty"], buns["ending_qty"], buns["usage_qty"]) == (10.0, 6.0, 0.5, 9.0, 7.0)
    assert data["totals"]["usage"] == 70.0

    csv_text = client.get(f"/stores/{a}/balances.csv", params={"start": "2026-12-02", "end": "2026-12-03"}).text
    assert csv_text.splitlines()[0].startswith("store,period_start,period_end,item")
    assert "Buns" in csv_text.splitlines()[1]


# ---------- Market and region access ----------

def make_two_regions(client):
    """West region: LA market (stores 1, 2) and Phoenix market (store 3). Central region: Dallas market (store 4)."""
    from app.models import Corporate, Market, Region, Store
    with Session(client.engine) as session:
        corp = Corporate(name="Co"); session.add(corp); session.flush()
        west = Region(corporate_id=corp.id, name="West"); central = Region(corporate_id=corp.id, name="Central")
        session.add_all([west, central]); session.flush()
        la, phx, dal = Market(region_id=west.id, name="LA"), Market(region_id=west.id, name="Phoenix"), Market(region_id=central.id, name="Dallas")
        session.add_all([la, phx, dal]); session.flush()
        stores = [Store(name=f"Store {i}", city="X", market_id=m.id) for i, m in enumerate([la, la, phx, dal], start=1)]
        session.add_all(stores); session.commit()
        return {"west": west.id, "la": la.id, "stores": [s.id for s in stores]}


def test_market_manager_sees_only_their_market(client):
    ids = make_two_regions(client)
    s1, s2, s3, s4 = ids["stores"]
    add_user(client, "dana@test.dev", "Dana", "market_manager", market_id=ids["la"])
    sign_in(client, "dana@test.dev")
    assert client.get("/auth/me").json()["scope"] == "LA market"
    assert [l["store_id"] for l in client.get("/locations").json()] == [s1, s2]
    assert [s["id"] for s in client.get("/stores").json()] == [s1, s2]
    assert client.get(f"/stores/{s2}/count-forms").status_code == 200
    blocked = client.get(f"/stores/{s3}/count-forms")
    assert blocked.status_code == 403
    assert blocked.json()["detail"] == "You can only do this for stores in your market"


def test_region_ops_see_every_market_in_their_region(client):
    ids = make_two_regions(client)
    s1, s2, s3, s4 = ids["stores"]
    add_user(client, "omar@test.dev", "Omar", "region_ops", region_id=ids["west"])
    sign_in(client, "omar@test.dev")
    assert client.get("/auth/me").json()["scope"] == "West region"
    assert sorted(l["store_id"] for l in client.get("/locations").json()) == [s1, s2, s3]
    assert client.get(f"/stores/{s3}/waste").status_code == 200
    assert client.get(f"/stores/{s4}/waste").status_code == 403


def test_crew_cannot_open_another_store(client):
    ids = make_two_regions(client)
    s1, s2 = ids["stores"][:2]
    add_user(client, "crew@test.dev", "Crew", "crew", store_id=s1)
    sign_in(client, "crew@test.dev")
    assert client.get(f"/stores/{s1}").status_code == 200
    assert client.get(f"/stores/{s2}").status_code == 403
    assert [l["store_id"] for l in client.get("/locations").json()] == [s1]


# ---------- Item cost ----------

def test_item_cost_is_the_last_invoice_price(client):
    store = make_store(client)
    add_priced_items(client, [("Buns", "case of 96", 28.80, {})])
    item = lambda: next(i for i in client.get("/catalog").json() if i["name"] == "Buns")  # noqa: E731
    assert (item()["case_cost"], item()["cost_source"]) == (28.80, "vendor catalog")
    for day, price in [("2026-12-01", 30.00), ("2026-12-05", 31.50)]:
        client.post("/deliveries", json={"store_id": store["id"], "vendor": "Summit", "item": "Buns", "quantity": 2,
                                         "delivered_on": day, "reference": f"INV-{day}", "case_cost": price})
    assert (item()["case_cost"], item()["cost_source"]) == (31.50, "last invoice")
    waste = client.post("/waste", json={"store_id": store["id"], "wasted_on": "2026-12-06",
                                        "lines": [{"item": "Buns", "qty": 2, "uom": "case", "reason": "Expired"}]})
    assert waste.json()[0]["value"] == 63.0


def test_items_without_a_cost_show_no_value(client):
    from app.models import Category, Item
    store = make_store(client)
    with Session(client.engine) as session:
        category = Category(name="New"); session.add(category); session.flush()
        session.add(Item(sku="N-1", name="Hot Honey", unit="4 x 1 gal", category_id=category.id)); session.commit()
    hot_honey = next(i for i in client.get("/catalog").json() if i["name"] == "Hot Honey")
    assert hot_honey["case_cost"] is None and hot_honey["cost_source"] is None
    waste = client.post("/waste", json={"store_id": store["id"], "wasted_on": "2026-12-06",
                                        "lines": [{"item": "Hot Honey", "qty": 1, "uom": "case", "reason": "Spoiled"}]})
    assert waste.status_code == 201
    assert waste.json()[0]["value"] is None  # not a made-up $0
    balances = client.get(f"/stores/{store['id']}/balances?start=2026-12-06&end=2026-12-06").json()
    assert balances["items_without_cost"] == 1
    assert balances["items"][0]["case_cost"] is None
