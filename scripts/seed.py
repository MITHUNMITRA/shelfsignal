"""Fill the database with realistic sample data for ShelfSignal.

WARNING: this deletes every table and rebuilds it. Only run it on your
local test database.

Run it from the project folder:
    python -m scripts.seed
"""

import random
from datetime import date, datetime, time, timedelta, timezone

from zoneinfo import ZoneInfo

from sqlmodel import Session, SQLModel, select

from app.db import engine
from app.costs import each_per_case
from app.shifts import SHIFTS
from app.models import (
    Category, CountForm, CountLineArea, Corporate, Delivery, Item, ItemArea, Market, Region,
    PurchaseOrder, PurchaseOrderLine, StockCount, StorageArea, Store, Transfer, TransferLine, User, Vendor, VendorItem, WasteEntry,
)

# Demo people, one per role, so you can sign in as each and see what they can do
DEMO_USERS = [
    # email, name, role, what they look after: a store, a market or a region (None = corporate admin, every store)
    ("admin@shelfsignal.dev", "Alex Morgan", "admin", None),
    ("omar@shelfsignal.dev", "Omar K.", "region_ops", "West"),
    ("dana@shelfsignal.dev", "Dana P.", "market_manager", "Phoenix"),
    ("kevin@shelfsignal.dev", "Kevin W.", "manager", "Store 103"),
    ("maria@shelfsignal.dev", "Maria G.", "crew", "Store 103"),
    ("priya@shelfsignal.dev", "Priya S.", "manager", "Store 202"),
    ("luis@shelfsignal.dev", "Luis R.", "crew", "Store 202"),
]

# Storage locations in a restaurant, in the order a counter walks them,
# and which categories are kept in each. A category can be in more than one place:
# buns sit in dry storage AND on the line, fryer oil in dry storage AND at the fryer.
STORAGE_AREAS = [
    ("Front Line", ["Bread & Bakery", "Cooking Oils", "Produce", "Sauces & Condiments", "Beverages"]),
    ("Walk-in Cooler", ["Produce", "Meat & Poultry", "Seafood", "Dairy & Eggs"]),
    ("Freezer", ["Frozen"]),
    ("Dry Storage", ["Bread & Bakery", "Cooking Oils", "Dry Goods", "Sauces & Condiments", "Beverages", "Paper & Packaging"]),
]

# What each item may be used for. Everything is countable, wastable and transferable unless listed here.
NOT_COUNTABLE = {"Kosher Salt", "Black Pepper Ground", "Pan Release Spray", "Nitrile Gloves", "Napkins", "Straws Wrapped"}  # cheap supplies, expensed when bought
NOT_WASTABLE_CATEGORIES = {"Paper & Packaging"}  # packaging isn't food waste
NOT_TRANSFERABLE = {"Vanilla Soft Serve Mix", "Ice Cream Vanilla"}  # cold chain: must not leave the store
NOT_TRANSFERABLE_CATEGORIES = {"Seafood"}

# Each market's local time zone, so count windows follow the store's own clock
MARKET_TIME_ZONES = {
    "Los Angeles": "America/Los_Angeles", "Seattle": "America/Los_Angeles", "Phoenix": "America/Phoenix",
    "Dallas": "America/Chicago", "Chicago": "America/Chicago",
}
NEW_ITEMS_WITHOUT_COST = [("Produce", "Microgreens Mix", "case of 4"), ("Sauces & Condiments", "Hot Honey", "4 x 1 gal")]
HISTORY_DAYS = 14  # days of count history to create

random.seed(42)  # same "random" data every time you run it
engine.echo = False  # keep the terminal quiet

# ---------------------------------------------------------------------------
# 1. Store hierarchy: 1 corporate -> 2 regions -> 5 markets -> 50 stores
# ---------------------------------------------------------------------------
CORPORATE = "ShelfSignal Foods"

REGIONS = {
    "West": {
        "Los Angeles": ["Los Angeles", "Pasadena", "Long Beach", "Santa Monica", "Burbank",
                        "Glendale", "Torrance", "Irvine", "Anaheim", "Riverside"],
        "Phoenix": ["Phoenix", "Scottsdale", "Tempe", "Mesa", "Chandler",
                    "Gilbert", "Peoria", "Surprise", "Goodyear", "Avondale"],
        "Seattle": ["Seattle", "Bellevue", "Redmond", "Kirkland", "Tacoma",
                    "Everett", "Renton", "Kent", "Bothell", "Olympia"],
    },
    "Central": {
        "Dallas": ["Dallas", "Plano", "Irving", "Garland", "Frisco",
                   "McKinney", "Arlington", "Fort Worth", "Denton", "Richardson"],
        "Chicago": ["Chicago", "Evanston", "Naperville", "Aurora", "Joliet",
                    "Schaumburg", "Skokie", "Oak Park", "Elgin", "Waukegan"],
    },
}

# ---------------------------------------------------------------------------
# 2. Catalog: 150 items in 11 categories. Each row is (name, unit, case cost)
# ---------------------------------------------------------------------------
CATALOG = {
    "Bread & Bakery": [
        ("Hamburger Buns 4in", "case of 96", 28.50), ("Brioche Buns", "case of 48", 34.00),
        ("Hot Dog Buns", "case of 96", 26.00), ("Sesame Seed Buns", "case of 96", 29.50),
        ("Pretzel Buns", "case of 48", 38.00), ("Sandwich White Bread", "case of 12 loaves", 30.00),
        ("Whole Wheat Bread", "case of 12 loaves", 33.00), ("Sourdough Loaf", "case of 10 loaves", 36.00),
        ("Flour Tortillas 10in", "case of 144", 24.00), ("Corn Tortillas 6in", "case of 360", 19.50),
        ("English Muffins", "case of 72", 27.00), ("Plain Bagels", "case of 60", 31.00),
        ("Croissants", "case of 48", 42.00), ("Texas Toast", "case of 8 loaves", 25.00),
        ("Dinner Rolls", "case of 120", 29.00),
    ],
    "Cooking Oils": [
        ("Canola Frying Oil", "35 lb jug", 48.00), ("Soybean Oil", "35 lb jug", 44.00),
        ("Peanut Oil", "35 lb jug", 72.00), ("Extra Virgin Olive Oil", "4 x 1 gal", 96.00),
        ("Vegetable Shortening", "50 lb cube", 58.00), ("Sunflower Oil", "35 lb jug", 61.00),
        ("Corn Oil", "35 lb jug", 52.00), ("Pan Release Spray", "6 x 17 oz", 32.00),
    ],
    "Produce": [
        ("Iceberg Lettuce", "case of 24 heads", 34.00), ("Romaine Hearts", "case of 48", 39.00),
        ("Roma Tomatoes", "25 lb case", 29.00), ("Yellow Onions", "50 lb bag", 26.00),
        ("Red Onions", "25 lb bag", 22.00), ("Russet Potatoes", "50 lb case", 31.00),
        ("Sweet Potatoes", "40 lb case", 35.00), ("Hass Avocados", "case of 48", 58.00),
        ("Limes", "case of 200", 41.00), ("Lemons", "case of 140", 44.00),
        ("Jalapenos", "10 lb case", 18.00), ("Green Bell Peppers", "25 lb case", 30.00),
        ("Red Bell Peppers", "11 lb case", 32.00), ("Cilantro", "case of 30 bunches", 21.00),
        ("Garlic Peeled", "5 lb jar", 19.00), ("Carrots", "50 lb bag", 27.00),
        ("Celery", "case of 30", 33.00), ("Cucumbers", "case of 24", 24.00),
        ("Spinach", "4 x 2.5 lb", 29.00), ("Mushrooms Sliced", "10 lb case", 28.00),
        ("Shredded Cabbage", "4 x 5 lb", 23.00), ("Bananas", "40 lb case", 25.00),
        ("Strawberries", "8 x 1 lb", 31.00), ("Pickles Sliced", "5 gal pail", 36.00),
        ("Green Onions", "case of 48 bunches", 26.00),
    ],
    "Meat & Poultry": [
        ("Beef Patties 4oz", "case of 160", 112.00), ("Beef Patties 6oz", "case of 106", 118.00),
        ("Ground Beef 80/20", "4 x 10 lb", 135.00), ("Chicken Breast Boneless", "4 x 10 lb", 98.00),
        ("Chicken Tenders Breaded", "4 x 5 lb", 74.00), ("Chicken Wings", "40 lb case", 126.00),
        ("Chicken Thighs Boneless", "4 x 10 lb", 89.00), ("Bacon Sliced", "15 lb case", 82.00),
        ("Breakfast Sausage Patties", "case of 160", 61.00), ("Sliced Ham", "4 x 3 lb", 54.00),
        ("Sliced Turkey", "4 x 3 lb", 58.00), ("Pepperoni Sliced", "2 x 5 lb", 49.00),
        ("Italian Sausage", "10 lb case", 46.00), ("Pulled Pork", "4 x 5 lb", 92.00),
        ("Beef Brisket", "case of 2", 145.00), ("Hot Dogs All Beef", "case of 80", 52.00),
        ("Carne Asada Steak", "4 x 5 lb", 128.00), ("Chorizo", "10 lb case", 41.00),
        ("Shredded Chicken", "4 x 5 lb", 76.00), ("Steak Strips", "4 x 5 lb", 115.00),
    ],
    "Seafood": [
        ("Breaded Cod Fillets", "10 lb case", 88.00), ("Shrimp 21/25", "5 x 2 lb", 96.00),
        ("Salmon Fillets", "10 lb case", 132.00), ("Tilapia Fillets", "10 lb case", 64.00),
        ("Fish Sticks", "10 lb case", 47.00), ("Crab Cakes", "case of 48", 99.00),
        ("Tuna Canned", "6 x 66 oz", 72.00), ("Popcorn Shrimp", "4 x 3 lb", 69.00),
    ],
    "Dairy & Eggs": [
        ("American Cheese Sliced", "4 x 5 lb", 62.00), ("Cheddar Cheese Shredded", "4 x 5 lb", 68.00),
        ("Mozzarella Shredded", "4 x 5 lb", 64.00), ("Pepper Jack Sliced", "4 x 3 lb", 51.00),
        ("Swiss Cheese Sliced", "4 x 3 lb", 55.00), ("Parmesan Grated", "2 x 5 lb", 58.00),
        ("Whole Milk", "4 x 1 gal", 18.00), ("Heavy Cream", "12 x 1 qt", 42.00),
        ("Butter Salted", "36 x 1 lb", 129.00), ("Sour Cream", "4 x 5 lb", 27.00),
        ("Shell Eggs Large", "15 dozen", 39.00), ("Liquid Eggs", "6 x 2 lb", 33.00),
        ("Cream Cheese", "10 x 3 lb", 71.00), ("Vanilla Soft Serve Mix", "6 x 0.5 gal", 31.00),
        ("Queso Dip", "4 x 5 lb", 45.00),
    ],
    "Frozen": [
        ("French Fries Shoestring", "6 x 5 lb", 38.00), ("Crinkle Cut Fries", "6 x 5 lb", 36.00),
        ("Sweet Potato Fries", "6 x 2.5 lb", 44.00), ("Tater Tots", "6 x 5 lb", 34.00),
        ("Onion Rings Battered", "4 x 2.5 lb", 39.00), ("Hash Brown Patties", "case of 120", 33.00),
        ("Mozzarella Sticks", "4 x 3 lb", 52.00), ("Frozen Corn", "12 x 2.5 lb", 29.00),
        ("Frozen Peas", "12 x 2.5 lb", 28.00), ("Pizza Dough Balls", "case of 60", 37.00),
        ("Waffles", "case of 144", 31.00), ("Ice Cream Vanilla", "3 gal tub", 26.00),
    ],
    "Dry Goods": [
        ("All Purpose Flour", "50 lb bag", 24.00), ("Granulated Sugar", "50 lb bag", 39.00),
        ("Long Grain Rice", "50 lb bag", 36.00), ("Penne Pasta", "2 x 10 lb", 22.00),
        ("Spaghetti", "2 x 10 lb", 21.00), ("Black Beans Canned", "6 x #10 can", 27.00),
        ("Pinto Beans Canned", "6 x #10 can", 26.00), ("Diced Tomatoes Canned", "6 x #10 can", 29.00),
        ("Panko Breadcrumbs", "4 x 5 lb", 38.00), ("Tortilla Chips", "case of 6 bags", 28.00),
        ("Kosher Salt", "12 x 3 lb", 25.00), ("Black Pepper Ground", "6 x 1 lb", 47.00),
        ("Seasoning Salt", "6 x 5 lb", 41.00), ("Oatmeal", "12 x 42 oz", 34.00),
        ("Croutons", "4 x 2.5 lb", 23.00),
    ],
    "Sauces & Condiments": [
        ("Ketchup Packets", "case of 1000", 24.00), ("Ketchup Bulk", "6 x #10 can", 31.00),
        ("Yellow Mustard", "4 x 1 gal", 22.00), ("Mayonnaise", "4 x 1 gal", 38.00),
        ("Ranch Dressing", "4 x 1 gal", 42.00), ("BBQ Sauce", "4 x 1 gal", 36.00),
        ("Hot Sauce", "4 x 1 gal", 33.00), ("Buffalo Wing Sauce", "4 x 1 gal", 39.00),
        ("Salsa Roja", "4 x 1 gal", 31.00), ("Marinara Sauce", "6 x #10 can", 37.00),
        ("Honey Mustard", "4 x 1 gal", 40.00), ("Soy Sauce", "4 x 1 gal", 26.00),
        ("Relish", "4 x 1 gal", 25.00), ("Pancake Syrup", "4 x 1 gal", 29.00),
    ],
    "Beverages": [
        ("Cola Syrup", "5 gal bag in box", 92.00), ("Diet Cola Syrup", "5 gal bag in box", 92.00),
        ("Lemon Lime Syrup", "5 gal bag in box", 88.00), ("Root Beer Syrup", "5 gal bag in box", 86.00),
        ("Iced Tea Brew Bags", "case of 48", 34.00), ("Ground Coffee", "case of 42 packs", 79.00),
        ("Orange Juice", "8 x 64 oz", 36.00), ("Bottled Water", "case of 24", 6.50),
        ("Lemonade Concentrate", "4 x 1 gal", 44.00), ("Hot Cocoa Mix", "6 x 2 lb", 37.00),
    ],
    "Paper & Packaging": [
        ("Burger Clamshells", "case of 500", 46.00), ("Napkins", "case of 6000", 32.00),
        ("16oz Cups", "case of 1000", 58.00), ("Cup Lids", "case of 1000", 39.00),
        ("Straws Wrapped", "case of 2000", 21.00), ("To Go Bags", "case of 500", 35.00),
        ("Foil Sandwich Wrap", "case of 2000", 49.00), ("Nitrile Gloves", "case of 1000", 44.00),
    ],
}

# Three vendors: one sells everything, two are specialists
VENDORS = [
    ("Summit Foodservice", "broadline", None),          # sells all 150 items
    ("Golden Crust Bakery", "bread", "Bread & Bakery"),  # bread only
    ("Prairie Gold Oils", "oil", "Cooking Oils"),        # cooking oil only
]


# item name -> (category, pack size, case cost)
ITEM_INFO = {name: (category, unit, cost) for category, rows in CATALOG.items() for name, unit, cost in rows}

WASTE_REASON_WEIGHTS = [("Expired", 4), ("Spoiled", 3), ("Dropped or damaged", 2),
                        ("Prep or cooking error", 3), ("Returned by guest", 1), ("Other", 1)]


def wastable(name):
    return ITEM_INFO[name][0] not in NOT_WASTABLE_CATEGORIES


def transferable(name):
    return name not in NOT_TRANSFERABLE and ITEM_INFO[name][0] not in NOT_TRANSFERABLE_CATEGORIES


# item name -> the storage locations it is kept in, in walk order
AREAS_OF = {
    name: [area for area, categories in STORAGE_AREAS if category in categories]
    for category, rows in CATALOG.items() for name, _unit, _cost in rows
}


PRICE = {}  # (vendor, item) -> case price, filled in when the catalog is loaded
# Stock moving in (+) and out (-) of each store, in cases: MOVES[store_id][item][day].
# The counts are simulated from these, so beginning + purchases + transfers - waste - usage = ending.
MOVES = {}


def move(store_id, item, day, cases):
    by_item = MOVES.setdefault(store_id, {}).setdefault(item, {})
    by_item[day] = by_item.get(day, 0) + cases


def reset_tables():
    SQLModel.metadata.drop_all(engine)
    SQLModel.metadata.create_all(engine)


def seed_hierarchy(session):
    corporate = Corporate(name=CORPORATE)
    session.add(corporate)
    session.flush()  # flush gives the row its id without finishing the save

    stores = []
    store_number = 101
    for region_name, markets in REGIONS.items():
        region = Region(corporate_id=corporate.id, name=region_name)
        session.add(region)
        session.flush()
        for market_name, cities in markets.items():
            market = Market(region_id=region.id, name=market_name)
            session.add(market)
            session.flush()
            for city in cities:
                store = Store(name=f"Store {store_number}", city=city, market_id=market.id,
                              time_zone=MARKET_TIME_ZONES[market_name])
                session.add(store)
                stores.append(store)
                store_number += 1
            store_number = (store_number // 100 + 1) * 100 + 1  # next market starts at 201, 301...
    session.flush()
    return stores


def seed_catalog(session):
    items_by_category = {}
    base_cost = {}  # item name -> case cost, used for vendor prices below
    sku = 10001
    for category_name, rows in CATALOG.items():
        category = Category(name=category_name)
        session.add(category)
        session.flush()
        items_by_category[category_name] = []
        for name, unit, cost in rows:
            item = Item(
                sku=f"SKU-{sku}", name=name, unit=unit, category_id=category.id,
                countable=name not in NOT_COUNTABLE,
                wastable=category_name not in NOT_WASTABLE_CATEGORIES,
                transferable=name not in NOT_TRANSFERABLE and category_name not in NOT_TRANSFERABLE_CATEGORIES,
            )
            base_cost[name] = cost
            session.add(item)
            items_by_category[category_name].append(item)
            sku += 1
    session.flush()

    # Storage locations, and which items are kept in each
    for order, (area_name, categories) in enumerate(STORAGE_AREAS, start=1):
        area = StorageArea(name=area_name, walk_order=order)
        session.add(area)
        session.flush()
        for category_name in categories:
            for item in items_by_category[category_name]:
                session.add(ItemArea(item_id=item.id, area_id=area.id))

    supplies = {}  # vendor name -> list of items it sells
    for vendor_name, vendor_type, only_category in VENDORS:
        vendor = Vendor(name=vendor_name, vendor_type=vendor_type)
        session.add(vendor)
        session.flush()
        if only_category is None:
            items = [i for rows in items_by_category.values() for i in rows]
            markup = 1.00
        else:
            items = items_by_category[only_category]
            markup = 0.92  # specialists are a bit cheaper
        for item in items:
            PRICE[(vendor_name, item.name)] = round(base_cost[item.name] * markup, 2)
            session.add(VendorItem(vendor_id=vendor.id, item_id=item.id, case_cost=PRICE[(vendor_name, item.name)]))
        supplies[vendor_name] = items

    # Two new items just added to the catalog: no vendor sells them yet and nothing has been invoiced,
    # so they have no cost. They show up on the admin's "Missing cost" list.
    for category_name, name, unit in NEW_ITEMS_WITHOUT_COST:
        category_id = items_by_category[category_name][0].category_id
        session.add(Item(sku=f"SKU-{sku}", name=name, unit=unit, category_id=category_id))
        sku += 1
    return supplies


def seed_activity(session, stores, supplies, stock):
    """Two weeks of invoices and one stock count per store, with a few problems
    mixed in so the app has something to flag.

    A real invoice has several lines: one per item on the truck. Every line is
    saved as one Delivery row, and all lines of an invoice share its number.
    """
    today = date.today()
    invoice = 5001
    vendor_names = list(supplies)
    vendor_weights = [3, 1, 1]  # the broadline vendor delivers most often

    for store in stores:
        delivered = {}  # item name -> units delivered, used for the stock count
        store_lines = []

        for _ in range(5):  # 5 invoices per store
            vendor_name = random.choices(vendor_names, weights=vendor_weights)[0]
            items = random.sample(supplies[vendor_name], random.randint(3, min(8, len(supplies[vendor_name]))))
            delivered_on = today - timedelta(days=random.randint(1, 14))
            # Every invoice starts as an order placed the day before; now and then the truck comes up short
            order = PurchaseOrder(
                store_id=store.id, vendor=vendor_name, status="received", delivery_date=delivered_on,
                ordered_by="Kevin W.", ordered_at=datetime.combine(delivered_on - timedelta(days=1), time(18), tzinfo=timezone.utc),
                received_by="Maria G.", received_at=datetime.combine(delivered_on, time(16), tzinfo=timezone.utc),
                invoice=f"INV-{invoice}",
            )
            session.add(order)
            session.flush()
            for item in items:
                qty = random.randint(2, 20)
                ordered = qty + 1 if random.random() < 0.1 else qty
                # What was actually charged: usually the list price, sometimes a few percent off it
                paid = PRICE[(vendor_name, item.name)]
                if random.random() < 0.3:
                    paid = round(paid * random.uniform(0.95, 1.08), 2)
                session.add(PurchaseOrderLine(order_id=order.id, item=item.name, qty=ordered, qty_received=qty,
                                              case_cost=paid))
                line = Delivery(
                    store_id=store.id, vendor=vendor_name, item=item.name, quantity=qty,
                    delivered_on=delivered_on, reference=f"INV-{invoice}", case_cost=paid,
                )
                session.add(line)
                store_lines.append(line)
                delivered[item.name] = delivered.get(item.name, 0) + qty
                move(store.id, item.name, delivered_on, qty)
            invoice += 1

        # One order placed today, coming tomorrow
        vendor_name = "Summit Foodservice"
        order = PurchaseOrder(store_id=store.id, vendor=vendor_name, delivery_date=today + timedelta(days=1), ordered_by="Kevin W.")
        session.add(order)
        session.flush()
        for name in random.sample(list(delivered), min(4, len(delivered))):
            session.add(PurchaseOrderLine(order_id=order.id, item=name, qty=random.randint(2, 8), case_cost=PRICE[(vendor_name, name)]))

        # About 1 store in 4 gets a duplicate line (the same invoice line entered twice)
        if random.random() < 0.25:
            line = random.choice(store_lines)
            session.add(Delivery(
                store_id=store.id, vendor=line.vendor, item=line.item, quantity=line.quantity,
                delivered_on=line.delivered_on, reference=line.reference, case_cost=line.case_cost,
            ))

        stock[store.id] = delivered


def seed_waste(session, store, delivered):
    """A few items thrown away most days, mostly loose units from an open case."""
    can_waste = [n for n in delivered if wastable(n)]
    reasons, weights = zip(*WASTE_REASON_WEIGHTS)
    today = date.today()
    for back in range(HISTORY_DAYS):
        day = today - timedelta(days=back)
        for _ in range(random.randint(0, 3)):
            name = random.choice(can_waste)
            _cat, unit, cost = ITEM_INFO[name]
            per_case = each_per_case(unit)
            if per_case > 1 and random.random() < 0.8:
                qty, uom, value = random.randint(1, max(1, per_case // 4)), "each", cost / per_case
            else:
                qty, uom, value = 1, "case", cost
            move(store.id, name, day, -(qty / per_case if uom == "each" else qty))
            session.add(WasteEntry(
                store_id=store.id, wasted_on=day, item=name, qty=qty, uom=uom,
                reason=random.choices(reasons, weights=weights)[0], value=round(qty * value, 2),
                recorded_by=random.choice(["Maria G.", "James T.", "Ana P.", "Kevin W."]),
                recorded_at=datetime.combine(day, time(random.randint(15, 23), random.randint(0, 59)), tzinfo=timezone.utc),
            ))


def seed_transfers(session, stores, stock):
    """Stores lend each other stock within a market: most transfers arrived, a few are still on
    the road, one or two were cancelled, and now and then less arrived than was sent."""
    by_market = {}
    for s in stores:
        by_market.setdefault(s.market_id, []).append(s)
    now = datetime.now(timezone.utc)
    for store in stores:
        partners = [s for s in by_market[store.market_id] if s.id != store.id]
        items = [n for n in stock[store.id] if transferable(n)]
        for _ in range(2):
            to = random.choice(partners)
            sent_at = now - timedelta(days=random.randint(0, HISTORY_DAYS - 1), hours=random.randint(0, 12))
            age = now - sent_at
            status = "in_transit" if age < timedelta(days=1) else random.choices(["received", "cancelled"], weights=[12, 1])[0]
            t = Transfer(from_store_id=store.id, to_store_id=to.id, status=status, sent_by="Kevin W.", sent_at=sent_at,
                         received_by="Priya S." if status == "received" else None,
                         received_at=sent_at + timedelta(hours=random.randint(1, 5)) if status == "received" else None)
            session.add(t)
            session.flush()
            for name in random.sample(items, min(random.randint(1, 4), len(items))):
                qty = random.randint(1, 4)
                short = status == "received" and random.random() < 0.15
                if status != "cancelled":
                    move(store.id, name, sent_at.astimezone(ZoneInfo(store.time_zone)).date(), -qty)
                if status == "received":
                    move(to.id, name, t.received_at.astimezone(ZoneInfo(to.time_zone)).date(), qty - 1 if short else qty)
                session.add(TransferLine(
                    transfer_id=t.id, item=name, uom="case", qty_sent=qty, unit_value=ITEM_INFO[name][2],
                    qty_received=(qty - 1 if short else qty) if status == "received" else None,
                ))


def seed_counts(session, store, delivered, supplies):
    """Two weeks of counts in the three daily windows (7-9 AM, 4-6 PM, 8-10 PM, store time).
    The night count is a full count; morning and afternoon are quick checks of a few items.
    A few windows are missed, and a few counts are done late (outside the window)."""
    counters = ["Maria G.", "James T.", "Priya S.", "Luis R.", "Ana P.", "Kevin W."]
    countable = [name for name in delivered if name not in NOT_COUNTABLE]
    extras = [i.name for i in random.sample(supplies["Summit Foodservice"], 6)
              if i.name not in delivered and i.name not in NOT_COUNTABLE][:4]
    full_items = countable + extras
    zone = ZoneInfo(store.time_zone)
    now = datetime.now(zone)
    newest_full = None  # the latest full count gets a breakdown by storage location

    # Simulate the stock of every item, day by day: deliveries, transfers and waste from MOVES,
    # plus what the kitchen uses. Now and then a few cases go missing (shrink): the night count catches it.
    moves = MOVES.get(store.id, {})
    first = now.date() - timedelta(days=HISTORY_DAYS + 1)  # the opening day: its night count starts the balances
    stock_at = {}  # item -> {day: cases on the shelf at the end of that day}
    shrink = {}    # day -> {item: cases that went missing}
    for item_name in full_items:
        total_in = sum(q for q in moves.get(item_name, {}).values() if q > 0)
        rate = max(0.3, total_in / HISTORY_DAYS * random.uniform(0.75, 1.0))  # cases used per day
        level = random.uniform(4, 8) * rate + random.uniform(2, 6)
        stock_at[item_name] = {first: level}
        for back in range(HISTORY_DAYS, -1, -1):
            day = now.date() - timedelta(days=back)
            level += moves.get(item_name, {}).get(day, 0)
            level = max(0.0, level - rate * random.uniform(0.6, 1.4))
            if level > 3 and random.random() < 0.04:
                lost = random.randint(1, 3)
                shrink.setdefault(day, {})[item_name] = lost
                level -= lost
                stock_at[item_name][day] = level + lost  # what the books expect; the count finds less
            else:
                stock_at[item_name][day] = level

    for back in range(HISTORY_DAYS + 1, -1, -1):  # from the opening day (its night count is the first balance)
        day = now.date() - timedelta(days=back)
        for key, _label, opens, closes in SHIFTS:
            roll = random.random()
            if roll < 0.07:
                continue  # missed: nobody counted in this window
            late = roll < 0.11  # counted, but after the window closed
            window_start = datetime.combine(day, opens, tzinfo=zone)
            minutes = (datetime.combine(day, closes) - datetime.combine(day, opens)).seconds // 60
            submitted = window_start + timedelta(minutes=random.randint(minutes + 10, minutes + 50) if late else random.randint(20, minutes - 5))
            if submitted > now:
                continue  # this window hasn't happened yet
            items = full_items if key == "night" else random.sample(countable, min(8, len(countable)))
            form = CountForm(
                store_id=store.id, counted_on=day, counted_by=random.choice(counters),
                started_at=(submitted - timedelta(minutes=random.randint(10, 40 if key == "night" else 15))).astimezone(timezone.utc),
                created_at=submitted.astimezone(timezone.utc),
                shift=None if late else key,
            )
            session.add(form)
            session.flush()
            lines = []
            for item_name in items:
                # Night counts see the stock at the end of the day; earlier counts see last night's stock
                seen = stock_at[item_name]
                expected = round(seen[day] if key == "night" else seen.get(day - timedelta(days=1), seen[day]))
                counted = expected
                roll = random.random()
                if key == "night" and item_name in shrink.get(day, {}):
                    counted = max(0, expected - shrink[day][item_name])  # stock went missing today
                elif roll < 0.05 and key != "night":
                    counted = max(0, expected - 1)  # counting noise on a quick check
                line = StockCount(
                    store_id=store.id, item=item_name, counted_qty=counted, expected_qty=expected,
                    counted_on=day, uom="case", count_form_id=form.id,
                )
                session.add(line)
                lines.append(line)
            if key == "night":
                newest_full = lines

    # Split the latest full count across the places each item is kept
    if newest_full:
        session.flush()
        for line in newest_full:
            places = AREAS_OF[line.item]
            left = line.counted_qty
            for i, place in enumerate(places):
                qty = left if i == len(places) - 1 else random.randint(0, left)
                session.add(CountLineArea(count_line_id=line.id, area=place, counted_qty=qty))
                left -= qty


def seed_users(session, stores):
    by_name = {s.name: s for s in stores}
    markets = {m.name: m.id for m in session.exec(select(Market)).all()}
    regions = {r.name: r.id for r in session.exec(select(Region)).all()}
    for email, name, role, scope in DEMO_USERS:
        store = by_name.get(scope) if role in ("crew", "manager") else None
        session.add(User(email=email, name=name, role=role, store_id=store.id if store else None,
                         market_id=markets.get(scope) if role == "market_manager" else None,
                         region_id=regions.get(scope) if role == "region_ops" else None))


def main():
    answer = input("This deletes ALL data in the database and reloads sample data. Type yes to continue: ")
    if answer.strip().lower() != "yes":
        print("Stopped. Nothing was changed.")
        return

    reset_tables()
    with Session(engine) as session:
        stores = seed_hierarchy(session)
        supplies = seed_catalog(session)
        stock = {}  # store id -> items delivered there
        seed_activity(session, stores, supplies, stock)
        for store in stores:
            seed_waste(session, store, stock[store.id])
        seed_transfers(session, stores, stock)
        for store in stores:  # counts last: they're simulated from everything that moved
            seed_counts(session, store, stock[store.id], supplies)
        seed_users(session, stores)
        session.commit()

    print("Done.")
    print(f"  Stores: {len(stores)} in {sum(len(m) for m in REGIONS.values())} markets and {len(REGIONS)} regions")
    print(f"  Items: {sum(len(rows) for rows in CATALOG.values())} in {len(CATALOG)} categories, plus {len(NEW_ITEMS_WITHOUT_COST)} new ones with no cost yet")
    print(f"  Demo users: {', '.join(f'{n} ({r})' for _, n, r, _ in DEMO_USERS)}")
    print("  Add yourself for Google sign-in: python -m scripts.add_user you@gmail.com \"Your Name\" admin")
    print(f"  Storage locations: {', '.join(a for a, _ in STORAGE_AREAS)}")
    for name, _, _ in VENDORS:
        print(f"  {name}: {len(supplies[name])} items")


if __name__ == "__main__":
    main()
