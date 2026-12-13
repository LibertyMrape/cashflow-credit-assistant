"""Capture README screenshots of the running console with Playwright.

Prerequisites (dev only, not part of the API requirements):
    pip install playwright
    python -m playwright install chromium     # or pass --channel msedge / chrome

Run the API (with demo data) and the web app first, then:
    python scripts/capture_screenshots.py --web http://localhost:3000
"""

from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "screenshots"


def app_id(web: str, merchant: str) -> str:
    with urllib.request.urlopen(f"{web}/api/backend/api/applications") as resp:  # noqa: S310 - local dev server
        apps = json.load(resp)
    return next(a["id"] for a in apps if a["merchant_name"].startswith(merchant))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--web", default="http://localhost:3000")
    parser.add_argument("--channel", default=None)
    args = parser.parse_args()
    web = args.web.rstrip("/")
    OUT.mkdir(parents=True, exist_ok=True)

    shots = [
        ("console-overview.png", "/", {}),
        ("console-applications.png", "/applications", {}),
        ("application-detail.png", f"/applications/{app_id(web, 'Tendai')}", {"height": 1100}),
        ("application-fraud-referral.png", f"/applications/{app_id(web, 'QuickCash')}", {"height": 1100}),
        ("new-assessment.png", "/assess", {}),
        ("whatsapp-assistant.png", "/whatsapp", {}),
        ("console-dark.png", "/", {"dark": True}),
        ("mobile.png", f"/applications/{app_id(web, 'QuickCash')}", {"width": 390, "height": 844}),
    ]

    with sync_playwright() as p:
        browser = p.chromium.launch(channel=args.channel) if args.channel else p.chromium.launch()
        for name, path, opt in shots:
            page = browser.new_page(viewport={"width": opt.get("width", 1440), "height": opt.get("height", 900)})
            theme = "dark" if opt.get("dark") else "light"
            page.add_init_script(f"localStorage.setItem('theme', '{theme}')")
            page.goto(web + path, wait_until="networkidle")
            page.wait_for_timeout(1000)
            page.screenshot(path=str(OUT / name))
            page.close()
            print("saved", name)
        browser.close()


if __name__ == "__main__":
    main()
