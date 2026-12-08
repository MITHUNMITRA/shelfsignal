"""Fill the database with realistic sample data for ShelfSignal.

WARNING: this deletes every table and rebuilds it. Only run it on your
local test database.

Run it from the project folder:
    python -m scripts.seed
"""

import random
from datetime import date, timedelta

from sqlmodel import Session, SQLModel

from app.db import engine
from app.models import (
    Category, Corporate, Delivery, Item, Market, Region, StockCount, Store,
    Vendor, VendorItem,
)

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
                store = Store(name=f"Store {store_number}", city=city, market_id=market.id)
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
            item = Item(sku=f"SKU-{sku}", name=name, unit=unit, category_id=category.id)
            base_cost[name] = cost
            session.add(item)
            items_by_category[category_name].append(item)
            sku += 1
    session.flush()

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
            session.add(VendorItem(vendor_id=vendor.id, item_id=item.id,
                                   case_cost=round(base_cost[item.name] * markup, 2)))
        supplies[vendor_name] = items
    return supplies


def seed_activity(session, stores, supplies):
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
            for item in items:
                qty = random.randint(2, 20)
                line = Delivery(
                    store_id=store.id, vendor=vendor_name, item=item.name, quantity=qty,
                    delivered_on=delivered_on, reference=f"INV-{invoice}",
                )
                session.add(line)
                store_lines.append(line)
                delivered[item.name] = delivered.get(item.name, 0) + qty
            invoice += 1

        # About 1 store in 4 gets a duplicate line (the same invoice line entered twice)
        if random.random() < 0.25:
            line = random.choice(store_lines)
            session.add(Delivery(
                store_id=store.id, vendor=line.vendor, item=line.item, quantity=line.quantity,
                delivered_on=line.delivered_on, reference=line.reference,
            ))

        # Count what was delivered, plus a few extra items from the shelf
        counted_items = list(delivered)
        for item in random.sample(supplies["Summit Foodservice"], 4):
            if item.name not in delivered:
                counted_items.append(item.name)
                delivered[item.name] = random.randint(5, 40)

        for item_name in counted_items:
            expected = delivered[item_name]
            roll = random.random()
            if roll < 0.15:  # clearly short
                counted = max(0, expected - random.randint(2, max(2, expected // 3)))
            elif roll < 0.25:  # off by one: usually counting noise
                counted = expected - 1
            elif roll < 0.30:  # a little extra on the shelf
                counted = expected + random.randint(1, 3)
            else:
                counted = expected
            session.add(StockCount(
                store_id=store.id, item=item_name, counted_qty=counted,
                expected_qty=expected, counted_on=today,
            ))


def main():
    answer = input("This deletes ALL data in the database and reloads sample data. Type yes to continue: ")
    if answer.strip().lower() != "yes":
        print("Stopped. Nothing was changed.")
        return

    reset_tables()
    with Session(engine) as session:
        stores = seed_hierarchy(session)
        supplies = seed_catalog(session)
        seed_activity(session, stores, supplies)
        session.commit()

    print("Done.")
    print(f"  Stores: {len(stores)} in {sum(len(m) for m in REGIONS.values())} markets and {len(REGIONS)} regions")
    print(f"  Items: {sum(len(rows) for rows in CATALOG.values())} in {len(CATALOG)} categories")
    for name, _, _ in VENDORS:
        print(f"  {name}: {len(supplies[name])} items")


if __name__ == "__main__":
    main()
