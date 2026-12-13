"""Who may do what with an application.

The table lives in docs/ACCOUNTS.md. The rules are kept here, in one place,
so the decision endpoint enforces exactly what ``permissions`` in the
application detail tells the console to show.
"""

from __future__ import annotations

from fastapi import HTTPException

from . import applications as apps
from .auth import VIEWER_READ_ONLY, Principal
from .org_settings import get_org_settings

LIMITED_ACTIONS = {"approve": ("approval", "approve"), "disburse": ("disbursement", "disburse")}


def _money(value: float) -> str:
    return f"{value:,.0f}" if float(value).is_integer() else f"{value:,.2f}"


def limit_message(action: str, limit: float) -> str:
    noun, verb = LIMITED_ACTIONS[action]
    currency = get_org_settings().currency
    return f"This {noun} is above your limit of {currency} {_money(limit)}. An admin needs to {verb} it."


def over_limit(principal: Principal, amount: float) -> bool:
    """Admins (and service keys) have no limit; officers are capped by their own approval_limit."""
    if principal.role != "officer" or principal.approval_limit is None:
        return False
    return amount > principal.approval_limit + 0.005


def check_decision(principal: Principal, app: apps.Application, decision: apps.DecisionIn) -> None:
    """Raise 403 when this user may not take this action at this amount."""
    if principal.role == "viewer":
        raise HTTPException(status_code=403, detail=VIEWER_READ_ONLY)
    if decision.action not in app.allowed_actions:
        return  # not a valid transition: let the workflow answer with its 409
    if decision.action in LIMITED_ACTIONS and over_limit(principal, apps.approve_amount(app, decision)):
        raise HTTPException(status_code=403, detail=limit_message(decision.action, principal.approval_limit or 0))


def permissions_for(principal: Principal, app: apps.Application) -> apps.Permissions:
    """Actions open to this user right now, at the default amounts (the model offer, or the approved amount).

    An officer may still approve a smaller amount than an offer above their limit
    by sending ``amount``; ``reason`` explains why ``approve`` is missing then.
    """
    if principal.role == "viewer":
        return apps.Permissions(can_decide=False, actions=[], reason=VIEWER_READ_ONLY)
    actions: list[str] = []
    reason: str | None = None
    for action in app.allowed_actions:
        if action in LIMITED_ACTIONS:
            amount = apps.approve_amount(app, apps.DecisionIn(action=action))
            if over_limit(principal, amount):
                reason = reason or limit_message(action, principal.approval_limit or 0)
                continue
        actions.append(action)
    return apps.Permissions(can_decide=bool(actions), actions=actions, reason=reason)


def with_permissions(principal: Principal, app: apps.Application) -> apps.Application:
    return app.model_copy(update={"permissions": permissions_for(principal, app)})
