"""What stock is worth. Prices are per CASE (the last price paid on an invoice);
counts and waste can be in cases or single units ("each")."""

import re

from sqlmodel import Session, select

from app.models import Delivery, Item, VendorItem


def each_per_case(pack_size: str | None) -> int:
    """How many single units are in one case, read from the pack size text.
    "case of 96" -> 96, "4 x 10 lb" -> 4, "15 dozen" -> 180, "35 lb jug" -> 1. Same rule as the web app."""
    if not pack_size:
        return 1
    if m := re.search(r"case of (\d+)", pack_size):
        return int(m.group(1))
    if m := re.match(r"^(\d+) x ", pack_size):
        return int(m.group(1))
    if m := re.match(r"^(\d+) dozen", pack_size):
        return int(m.group(1)) * 12
    return 1


class Prices:
    """What one case of each item costs, looked up once.

    The cost is the price on the most recent invoice that had one (what we actually paid last).
    Items never invoiced with a price fall back to the cheapest vendor catalog price.
    Items with neither have NO cost: their value is None, never a made-up $0.
    """

    def __init__(self, session: Session):
        self.items = {i.name: i for i in session.exec(select(Item)).all()}
        name_of = {i.id: i.name for i in self.items.values()}
        self.case_cost: dict[str, float] = {}
        self.source: dict[str, str] = {}
        for item_id, cost in session.exec(select(VendorItem.item_id, VendorItem.case_cost)).all():
            name = name_of[item_id]
            self.case_cost[name] = min(cost, self.case_cost.get(name, cost))
            self.source[name] = "vendor catalog"
        # Oldest first, so the latest invoice price is the one left standing
        for item, cost in session.exec(
            select(Delivery.item, Delivery.case_cost).where(Delivery.case_cost.is_not(None))
            .order_by(Delivery.delivered_on, Delivery.id)
        ).all():
            self.case_cost[item] = cost
            self.source[item] = "last invoice"

    def has_cost(self, item: str) -> bool:
        return item in self.case_cost

    def unit_value(self, item: str, uom: str) -> float | None:
        """Value of one unit of this item: a whole case, or a single 'each'. None if the item has no cost."""
        cost = self.case_cost.get(item)
        if cost is None:
            return None
        if uom == "each":
            return cost / each_per_case(self.items[item].unit if item in self.items else None)
        return cost

    def value(self, item: str, qty: float, uom: str) -> float | None:
        unit = self.unit_value(item, uom)
        return None if unit is None else round(qty * unit, 2)
