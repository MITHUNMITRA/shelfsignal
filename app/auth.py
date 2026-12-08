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
from app.models import Store, User, UserRead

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


def user_read(session: Session, user: User) -> UserRead:
    store = session.get(Store, user.store_id) if user.store_id else None
    return UserRead(**user.model_dump(), store_name=store.name if store else None)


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


def require_store(user: User, store_id: int) -> None:
    """Crew and managers can only work on their own store. Admins can work on any."""
    if user.role != "admin" and user.store_id != store_id:
        raise HTTPException(status_code=403, detail="You can only do this for your own store")


def require_manager(user: User) -> None:
    if user.role not in ("manager", "admin"):
        raise HTTPException(status_code=403, detail="Only a manager can do this")


def find_user_by_email(session: Session, email: str) -> User | None:
    return session.exec(select(User).where(User.email == email.strip().lower())).first()
