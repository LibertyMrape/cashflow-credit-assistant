import pandas as pd
import pytest

from app import narrative
from app.features import compute_features
from app.fraud import detect_fraud
from app.loan import recommend_loan
from app.scoring import score_features
from app.synth import PROFILES, generate_merchant


def test_generator_is_deterministic():
    a = generate_merchant("chipo-agro")
    b = generate_merchant("chipo-agro")
    pd.testing.assert_frame_equal(a, b)
    c = generate_merchant("chipo-agro", seed=999)
    assert not a["amount"].equals(c["amount"])


@pytest.mark.parametrize("profile", PROFILES, ids=lambda p: p.id)
def test_generator_covers_twelve_months(profile):
    df = generate_merchant(profile)
    assert df["timestamp"].dt.to_period("M").nunique() == 12
    assert set(df["direction"]) == {"in", "out"}


def test_template_narrative_mentions_key_facts(healthy_df, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    f = compute_features(healthy_df)
    s = score_features(f)
    fr = detect_fraud(healthy_df)
    loan = recommend_loan(f, s, fr.risk_level)
    text, source = narrative.build_narrative("Tendai", s, loan, fr)
    assert source == "template"
    assert str(s.score) in text and "Tendai" in text
    assert f"{loan.amount:,.0f}" in text


def test_llm_failure_falls_back_to_template(healthy_df, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-not-real")

    def boom(*args, **kwargs):
        raise OSError("offline")

    monkeypatch.setattr(narrative, "llm_narrative", boom)
    f = compute_features(healthy_df)
    s = score_features(f)
    fr = detect_fraud(healthy_df)
    text, source = narrative.build_narrative("Tendai", s, recommend_loan(f, s), fr)
    assert source == "template" and text
