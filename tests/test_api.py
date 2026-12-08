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


def add_user(client, email, name, role, store_id=None):
    from app.models import User
    with Session(client.engine) as session:
        session.add(User(email=email, name=name, role=role, store_id=store_id))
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
