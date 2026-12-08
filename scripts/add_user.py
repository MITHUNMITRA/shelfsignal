"""Set someone up so they can sign in (like adding a person in a company directory).

Run it from the project folder:
    python -m scripts.add_user you@gmail.com "Your Name" admin
    python -m scripts.add_user maria@example.com "Maria G." crew "Store 103"

Roles: crew, manager, admin. Crew and managers need a home store; admins see every store.
Running it again for the same email updates that person.
"""

import sys

from sqlmodel import Session, select

from app.db import engine
from app.models import Store, User

ROLES = ("crew", "manager", "admin")


def main():
    if len(sys.argv) < 4 or sys.argv[3] not in ROLES:
        print(__doc__)
        sys.exit(1)
    email, name, role = sys.argv[1].strip().lower(), sys.argv[2], sys.argv[3]
    store_name = sys.argv[4] if len(sys.argv) > 4 else None
    if role != "admin" and not store_name:
        print("Crew and managers need a home store, for example \"Store 103\".")
        sys.exit(1)

    with Session(engine) as session:
        store = None
        if store_name:
            store = session.exec(select(Store).where(Store.name == store_name)).first()
            if not store:
                print(f"No store called {store_name!r}.")
                sys.exit(1)
        user = session.exec(select(User).where(User.email == email)).first() or User(email=email, name=name, role=role)
        user.name, user.role, user.store_id, user.is_active = name, role, store.id if store else None, True
        session.add(user)
        session.commit()
        print(f"Done. {name} <{email}> can sign in as {role}{f' at {store_name}' if store_name else ' (all stores)'}.")


if __name__ == "__main__":
    main()
