"""Sign-in for ShelfSignal.

How it works (the same shape as company single sign-on):
  1. The person proves who they are to an identity provider (Google here; Okta or
     Azure AD work the same way, because they all speak OpenID Connect).
  2. The browser gets a signed ID token from the provider and sends it to our API.
  3. The API checks the token's signature with the provider, looks the email up in
     our User table (only people we've set up can get in), and hands back our own
     short-lived session token (a JWT).
  4. Every later request sends that JWT in the Authorization header.

Demo logins skip step 1 so you can try every role without real accounts.
Turn them off in production with AUTH_DEV_LOGIN=false.
"""

import os
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlmodel import Session, select

from app.db import get_session
from app.models import Market, Region, Store, User, UserRead

JWT_SECRET = os.getenv("JWT_SECRET", "dev-only-secret-change-me-before-going-live")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID") or None
DEMO_LOGINS = os.getenv("AUTH_DEV_LOGIN", "true").lower() == "true"
TOKEN_HOURS = 12  # one shift

bearer = HTTPBearer(auto_error=False)


def make_token(user: User) -> str:
    claims = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
        "exp": datetime.now(timezone.utc) + timedelta(hours=TOKEN_HOURS),
    }
    return jwt.encode(claims, JWT_SECRET, algorithm="HS256")


def scope_label(session: Session, user: User) -> str:
    """What this person can see, in words."""
    if user.role in ("crew", "manager") and user.store_id:
        return session.get(Store, user.store_id).name
    if user.role == "market_manager" and user.market_id:
        return f"{session.get(Market, user.market_id).name} market"
    if user.role == "region_ops" and user.region_id:
        return f"{session.get(Region, user.region_id).name} region"
    return "All stores"


def user_read(session: Session, user: User) -> UserRead:
    store = session.get(Store, user.store_id) if user.store_id else None
    return UserRead(**user.model_dump(), store_name=store.name if store else None, scope=scope_label(session, user))


def verify_google_token(credential: str) -> dict:
    """Ask Google's public keys whether this ID token is real and meant for our app."""
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token

    if not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=400, detail="Google sign-in is not set up (GOOGLE_CLIENT_ID is empty)")
    try:
        return id_token.verify_oauth2_token(credential, google_requests.Request(), GOOGLE_CLIENT_ID)
    except ValueError:
        raise HTTPException(status_code=401, detail="Google sign-in failed: the token is not valid")


def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    session: Session = Depends(get_session),
) -> User:
    """Every protected endpoint asks for this: who is calling?"""
    if creds is None:
        raise HTTPException(status_code=401, detail="Please sign in")
    try:
        claims = jwt.decode(creds.credentials, JWT_SECRET, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Your session has ended. Please sign in again")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Please sign in")
    user = session.get(User, int(claims["sub"]))
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="This account is not active")
    return user


def store_filter(user: User):
    """A WHERE clause for the stores this person may see, or None for every store.
    Use it in queries that join Store and Market."""
    if user.role == "admin":
        return None
    if user.role == "market_manager":
        return Store.market_id == user.market_id
    if user.role == "region_ops":
        return Market.region_id == user.region_id
    return Store.id == user.store_id  # crew and store managers: their own store


def can_see_store(session: Session, user: User, store_id: int) -> bool:
    if user.role == "admin":
        return True
    if user.role in ("crew", "manager"):
        return user.store_id == store_id
    store = session.get(Store, store_id)
    if not store or store.market_id is None:
        return False
    if user.role == "market_manager":
        return store.market_id == user.market_id
    if user.role == "region_ops":
        market = session.get(Market, store.market_id)
        return market is not None and market.region_id == user.region_id
    return False


def require_store(user: User, store_id: int, session: Session) -> None:
    """Crew and store managers work on their own store, market managers on their market,
    region ops on their region, admins on every store. Anything else is refused (403)."""
    if not can_see_store(session, user, store_id):
        if user.role == "market_manager":
            detail = "You can only do this for stores in your market"
        elif user.role == "region_ops":
            detail = "You can only do this for stores in your region"
        else:
            detail = "You can only do this for your own store"
        raise HTTPException(status_code=403, detail=detail)


def require_manager(user: User) -> None:
    if user.role == "crew":
        raise HTTPException(status_code=403, detail="Only a manager can do this")


def find_user_by_email(session: Session, email: str) -> User | None:
    return session.exec(select(User).where(User.email == email.strip().lower())).first()
