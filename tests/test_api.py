import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from sqlmodel.pool import StaticPool

from app.db import get_session
from app.main import app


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
    yield TestClient(app)
    app.dependency_overrides.clear()


def make_store(client):
    return client.post("/stores", json={"name": "Store 101", "city": "Austin"}).json()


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