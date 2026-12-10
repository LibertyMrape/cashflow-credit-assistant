"""Capture README screenshots of the running dashboard with Playwright.

Prerequisites (dev only, not part of the API requirements):
    pip install playwright
    python -m playwright install chromium     # or pass --channel msedge / chrome

Run the API and the web app first, then:
    python scripts/capture_screenshots.py --web http://localhost:3000
"""

from __future__ import annotations

import argparse
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "screenshots"

SHOTS = [
    ("dashboard-healthy.png", "tendai-grocery", "full"),
    ("seasonal-merchant.png", "chipo-agro", "viewport"),
    ("risky-merchant-declined.png", "joseph-veg", "viewport"),
    ("fraud-flags.png", "quickcash-electronics", "fraud"),
    ("csv-upload.png", "amina-salon", "upload"),
]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--web", default="http://localhost:3000")
    parser.add_argument("--channel", default=None, help="use an installed browser, e.g. msedge or chrome")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(channel=args.channel) if args.channel else p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 1000}, device_scale_factor=1)
        for filename, sample, mode in SHOTS:
            page.goto(f"{args.web}/?sample={sample}")
            page.wait_for_selector("text=Cash-flow credit score", timeout=30_000)
            page.wait_for_selector(".recharts-surface", timeout=30_000)
            page.wait_for_timeout(1200)  # let chart animations settle
            path = OUT / filename
            if mode == "full":
                page.screenshot(path=path, full_page=True)
            elif mode == "fraud":
                section = page.locator("section", has_text="Fraud & anomaly checks").first
                for summary in section.locator("summary").all()[:3]:
                    summary.click()
                section.scroll_into_view_if_needed()
                page.wait_for_timeout(400)
                section.screenshot(path=path)
            elif mode == "upload":
                page.fill("input[placeholder='Merchant name']", "My Salon (uploaded CSV)")
                page.set_input_files("input[type=file]", str(ROOT / "data" / "samples" / f"{sample}.csv"))
                page.wait_for_selector("h1:has-text('My Salon (uploaded CSV)')", timeout=30_000)
                page.wait_for_timeout(1200)
                page.screenshot(path=path)
            else:
                page.screenshot(path=path)
            print(f"saved {path.relative_to(ROOT)}")
        browser.close()


if __name__ == "__main__":
    main()
