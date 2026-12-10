"""Plain-language explanation for the merchant.

Deterministic templates are always available (fully offline). When
OPENAI_API_KEY is set, an LLM rewrites the same facts in friendlier
language; any error silently falls back to the template.
"""

from __future__ import annotations

import json
import logging
import os
import urllib.request

from .fraud import FraudReport
from .loan import LoanRecommendation
from .scoring import ScoreResult

log = logging.getLogger(__name__)

OPENAI_URL = "https://api.openai.com/v1/chat/completions"


def template_narrative(name: str, score: ScoreResult, loan: LoanRecommendation, fraud: FraudReport) -> str:
    cur = loan.currency
    parts = [
        f"Hello {name}. Based on your sales and mobile-money records, your cash-flow credit score is "
        f"{score.score} out of 850 (band {score.band}: {score.band_label.lower()})."
    ]
    if score.positive_reasons:
        parts.append("What is working well: " + " ".join(r.explanation for r in score.positive_reasons))
    if score.negative_reasons:
        parts.append("What is holding your score back: " + " ".join(r.explanation for r in score.negative_reasons))

    if loan.decision == "approve":
        parts.append(
            f"We suggest a loan of up to {cur} {loan.amount:,.0f} over {loan.tenor_months} months, "
            f"with a monthly repayment of about {cur} {loan.instalment:,.0f}. That is no more than "
            f"{loan.max_instalment_share:.0%} of a typical month's spare cash, and it could still be paid in "
            "your weakest month on record."
        )
    elif loan.decision == "refer":
        parts.append(
            f"Your cash flow could support about {cur} {loan.amount:,.0f}, but some transactions need to be "
            "checked by a loan officer before an offer can be made."
        )
    else:
        parts.append("We cannot safely recommend a loan right now. " + " ".join(loan.notes))

    if fraud.flags:
        titles = ", ".join(f.title.lower() for f in fraud.flags[:3])
        parts.append(
            f"We also noticed some unusual activity ({titles}). This is not an accusation; it just needs a closer look."
        )

    tips = [r for r in score.negative_reasons[:2]]
    if tips:
        advice = {
            "income_level": "growing regular sales",
            "volatility": "smoothing income, for example by keeping more stock in slow months",
            "growth": "reversing the sales decline",
            "seasonality": "adding products that sell in the off-season",
            "inflow_outflow": "cutting costs or raising margins",
            "trading_days": "trading on more days and recording every sale digitally",
            "concentration": "selling to more customers so no single buyer dominates",
            "negative_months": "avoiding months where spending exceeds income",
            "history_length": "continuing to record transactions so we can see a longer history",
        }
        parts.append("To improve your score, focus on " + " and ".join(advice[t.factor] for t in tips) + ".")
    return "\n\n".join(parts)


def llm_narrative(facts: dict, api_key: str, model: str, timeout: float = 20.0) -> str:
    body = {
        "model": model,
        "temperature": 0.3,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You explain credit assessments to small African business owners in simple, warm, plain English "
                    "(max 180 words). Use only the facts given. Never invent numbers. Do not give financial advice "
                    "beyond the recommendation provided."
                ),
            },
            {"role": "user", "content": json.dumps(facts, default=str)},
        ],
    }
    req = urllib.request.Request(
        OPENAI_URL,
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https URL
        data = json.loads(resp.read())
    return data["choices"][0]["message"]["content"].strip()


def build_narrative(
    name: str, score: ScoreResult, loan: LoanRecommendation, fraud: FraudReport, use_llm: bool = True
) -> tuple[str, str]:
    """Return (text, source) where source is 'template' or 'llm'."""
    text = template_narrative(name, score, loan, fraud)
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not (use_llm and api_key):
        return text, "template"
    facts = {
        "merchant": name,
        "score": score.score,
        "band": score.band,
        "strengths": [r.explanation for r in score.positive_reasons],
        "weaknesses": [r.explanation for r in score.negative_reasons],
        "loan": {
            "decision": loan.decision,
            "amount": loan.amount,
            "currency": loan.currency,
            "tenor_months": loan.tenor_months,
            "instalment": loan.instalment,
            "notes": loan.notes,
        },
        "fraud_flags": [f.title for f in fraud.flags],
        "reference_text": text,
    }
    try:
        return llm_narrative(facts, api_key, os.getenv("OPENAI_MODEL", "gpt-4o-mini")), "llm"
    except Exception as exc:  # network, quota, parsing: never break the assessment
        log.warning("LLM narrative failed, using template: %s", exc)
        return text, "template"
