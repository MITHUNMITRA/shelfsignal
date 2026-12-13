"""Set someone up so they can sign in (like adding a person in a company directory).

Run it from the project folder:
    python -m scripts.add_user you@gmail.com "Your Name" admin
    python -m scripts.add_user maria@example.com "Maria G." crew "Store 103"
    python -m scripts.add_user dana@example.com "Dana P." market_manager Phoenix
    python -m scripts.add_user omar@example.com "Omar K." region_ops West

Roles: crew, manager, market_manager, region_ops, admin.
Crew and managers need a home store, market managers a market, region ops a region.
Admins see every store. Running it again for the same email updates that person.
"""

import sys

from sqlmodel import Session, select

from app.db import engine
from app.models import ROLES, Market, Region, Store, User

NEEDS = {"crew": "store", "manager": "store", "market_manager": "market", "region_ops": "region"}
EXAMPLE = {"store": '"Store 103"', "market": "Phoenix", "region": "West"}


def main():
    if len(sys.argv) < 4 or sys.argv[3] not in ROLES:
        print(__doc__)
        sys.exit(1)
    email, name, role = sys.argv[1].strip().lower(), sys.argv[2], sys.argv[3]
    scope = sys.argv[4] if len(sys.argv) > 4 else None
    kind = NEEDS.get(role)
    if kind and not scope:
        print(f"A {role} needs a {kind}, for example {EXAMPLE[kind]}.")
        sys.exit(1)

    with Session(engine) as session:
        store_id = market_id = region_id = None
        if kind:
            table = {"store": Store, "market": Market, "region": Region}[kind]
            row = session.exec(select(table).where(table.name == scope)).first()
            if not row:
                print(f"No {kind} called {scope!r}.")
                sys.exit(1)
            store_id = row.id if kind == "store" else None
            market_id = row.id if kind == "market" else None
            region_id = row.id if kind == "region" else None
        user = session.exec(select(User).where(User.email == email)).first() or User(email=email, name=name, role=role)
        user.name, user.role, user.is_active = name, role, True
        user.store_id, user.market_id, user.region_id = store_id, market_id, region_id
        session.add(user)
        session.commit()
        print(f"Done. {name} <{email}> can sign in as {role}{f' for {scope}' if scope and kind else ' (all stores)'}.")


if __name__ == "__main__":
    main()
