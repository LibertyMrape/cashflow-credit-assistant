"""HTTP routes for sign-in, profiles, user management, merchants and organisation settings.

Kept apart from main.py so the credit workflow and the account plumbing can be
read separately. Rules live in auth.py, users.py, merchants.py and
org_settings.py; these handlers only wire them to the contract in
docs/ACCOUNTS.md.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import applications as apps
from . import auth, merchants, org_settings, users
from .auth import Principal
from .users import User

router = APIRouter()


# ================================================================== auth and me


@router.post("/api/auth/login", response_model=auth.LoginOut, tags=["accounts"])
def login(body: auth.LoginIn, request: Request) -> auth.LoginOut:
    """Exchange email and password for a session token (rate limited per IP and per email)."""
    return auth.login(request, body)


@router.post("/api/auth/logout", status_code=204, tags=["accounts"])
def logout(principal: Principal = Depends(auth.current_user)) -> Response:
    """Revoke the current session. A no-op for service keys."""
    auth.revoke(principal)
    return Response(status_code=204)


@router.get("/api/auth/me", response_model=User, tags=["accounts"])
def me(principal: Principal = Depends(auth.require_session_user)) -> User:
    assert principal.user is not None
    return users.get_user(principal.user.id)


@router.patch("/api/me", response_model=User, tags=["accounts"])
def update_me(body: users.ProfilePatch, principal: Principal = Depends(auth.require_session_user)) -> User:
    """Change your own name, title, phone or branch. Role and limit are for admins to set."""
    assert principal.user is not None
    return users.update_profile(principal.user.id, body)


class PasswordChangeIn(BaseModel):
    current_password: str = Field(..., max_length=200)
    new_password: str = Field(..., max_length=200)


@router.post("/api/me/password", status_code=204, tags=["accounts"])
def change_my_password(body: PasswordChangeIn, principal: Principal = Depends(auth.require_session_user)) -> Response:
    """Change your password. Every other session of yours is signed out; this one stays."""
    assert principal.user is not None
    users.change_password(
        principal.user.id, body.current_password, body.new_password, keep_session_id=principal.session_id
    )
    return Response(status_code=204)


# ================================================================== users (admin)


@router.get("/api/users", response_model=list[User], tags=["accounts"], dependencies=[Depends(auth.require_admin)])
def list_users() -> list[User]:
    return users.list_users()


@router.post(
    "/api/users", response_model=User, status_code=201, tags=["accounts"], dependencies=[Depends(auth.require_admin)]
)
def create_user(body: users.UserCreate) -> User:
    """Create an account. Officers get the organisation's default approval limit unless one is given."""
    return users.create_user(body)


@router.patch("/api/users/{user_id}", response_model=User, tags=["accounts"])
def update_user(user_id: int, body: users.UserPatch, principal: Principal = Depends(auth.require_admin)) -> User:
    """Change someone's details, role, limit or active flag. Deactivating signs them out everywhere."""
    acting = principal.user.id if principal.user else None
    return users.admin_update_user(user_id, body, acting_user_id=acting)


# ================================================================== merchants


@router.get(
    "/api/merchants",
    response_model=list[merchants.MerchantSummary],
    tags=["merchants"],
    dependencies=[Depends(auth.current_user), Depends(apps.ensure_demo_portfolio)],
)
def merchant_list(q: str | None = Query(None, max_length=80)) -> list[merchants.MerchantSummary]:
    """Merchants derived from applications, most recently active first. Phones are masked here."""
    return merchants.list_merchants(q)


@router.get(
    "/api/merchants/{merchant_id}",
    response_model=merchants.MerchantProfile,
    tags=["merchants"],
    dependencies=[Depends(auth.current_user), Depends(apps.ensure_demo_portfolio)],
)
def merchant_detail(merchant_id: str) -> merchants.MerchantProfile:
    return merchants.get_merchant(merchant_id)


# ================================================================== organisation settings


@router.get(
    "/api/settings",
    response_model=org_settings.OrgSettings,
    tags=["settings"],
    dependencies=[Depends(auth.current_user)],
)
def get_settings() -> org_settings.OrgSettings:
    return org_settings.get_org_settings()


@router.patch(
    "/api/settings",
    response_model=org_settings.OrgSettings,
    tags=["settings"],
    dependencies=[Depends(auth.require_admin)],
)
def patch_settings(body: org_settings.OrgSettingsPatch) -> org_settings.OrgSettings:
    """Partial update. ``whatsapp_provider`` comes from the environment and is ignored here."""
    return org_settings.update_org_settings(body)
