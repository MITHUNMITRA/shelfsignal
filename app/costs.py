"""What stock is worth. Prices are per CASE (the cheapest vendor's price);
counts and waste can be in cases or single units ("each")."""

import re

from sqlmodel import Session, select

from app.models import Item, VendorItem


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
    """Case cost and units per case for every catalog item, looked up once."""

    def __init__(self, session: Session):
        self.items = {i.name: i for i in session.exec(select(Item)).all()}
        name_of = {i.id: i.name for i in self.items.values()}
        self.case_cost: dict[str, float] = {}
        for item_id, cost in session.exec(select(VendorItem.item_id, VendorItem.case_cost)).all():
            name = name_of[item_id]
            self.case_cost[name] = min(cost, self.case_cost.get(name, cost))

    def unit_value(self, item: str, uom: str) -> float:
        """Value of one unit of this item: a whole case, or a single 'each'."""
        cost = self.case_cost.get(item, 0.0)
        if uom == "each":
            return cost / each_per_case(self.items[item].unit if item in self.items else None)
        return cost

    def value(self, item: str, qty: float, uom: str) -> float:
        return round(qty * self.unit_value(item, uom), 2)
