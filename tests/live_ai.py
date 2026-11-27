"""Live check of the deployed sites with the real free model (Workers AI), in a clean browser.

Asks Cover Desk to compare, allows the three consent cards, and reports what happened:
whether every insurer answered through its hidden-frame bridge (no windows to open), how
long it took, and the comparison saved. Uses a few hundred of the day's free neurons.

    DESK_URL=https://cover-desk.pages.dev/ python3 tests/live_ai.py /tmp/live
"""
import asyncio
import os
import sys
import time
from playwright.async_api import async_playwright

DESK = os.environ.get("DESK_URL", "https://cover-desk.pages.dev/")
SHOTS = sys.argv[1] if len(sys.argv) > 1 else "/tmp/live"
PROFILE = {"driver_age": "23", "years_licensed": "4", "area": "old_town", "parking": "street", "car_value": "14000", "km_per_month": "600", "extra_drivers": "none", "car_use": "commuting"}


async def main():
    os.makedirs(SHOTS, exist_ok=True)
    async with async_playwright() as p:
        chrome = os.environ.get("CHROME") or ("/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
        browser = await p.chromium.launch(executable_path=chrome, args=["--no-sandbox"])
        page = await browser.new_page(viewport={"width": 1280, "height": 1000})
        await page.goto(DESK)
        await page.wait_for_function("document.querySelector('#assistant-status')?.textContent.includes('connected')", timeout=30000)
        for name, value in PROFILE.items():
            await page.locator(f"#profile-form [name={name}]").fill(value) if name in ("driver_age", "years_licensed", "car_value", "km_per_month") else await page.select_option(f"#profile-form [name={name}]", value)
        await page.check('#profile-form input[value="low_excess"]')
        start = time.time()
        await page.fill("#ns-input", "Compare the three insurers on my profile. I care most about a low excess.")
        await page.click("#ns-send")
        allowed = 0
        windows = 0
        deadline = start + 240
        while time.time() < deadline:
            card = page.locator(".ns-consent:not(.ns-action-window):has([data-d=allow])")
            if await card.count():
                await card.first.locator("[data-d=allow]").click()
                allowed += 1
                print(f"{time.time() - start:5.1f}s allowed consent card {allowed}")
                continue
            if await page.locator(".ns-action-window:has([data-d=open])").count():
                windows += 1
                print(f"{time.time() - start:5.1f}s an insurer asked to open a window (bridge did not load in a frame)")
                await page.locator(".ns-action-window:has([data-d=open]) button:has-text('Cancel')").first.click()
            if await page.locator("#comparison tbody tr").count() and await page.locator("#ns-msgs .ns-msg.bot").last.inner_text():
                status = await page.locator("#ns-status-text, .ns-turn-status").last.inner_text() if await page.locator(".ns-turn-status").count() else ""
                if not status:
                    break
            await page.wait_for_timeout(1000)
        elapsed = time.time() - start
        rows = await page.eval_on_selector_all("#comparison tbody tr", "rs => rs.map(r => r.innerText.replace(/\\s+/g, ' ').slice(0, 120))")
        answer = (await page.locator("#ns-msgs .ns-msg.bot").last.inner_text())[:600]
        await page.locator("#assistant").screenshot(path=f"{SHOTS}/live-compare.png")
        await page.locator("#comparison").screenshot(path=f"{SHOTS}/live-table.png")
        print(f"elapsed {elapsed:.0f}s, consent cards {allowed}, window fallbacks {windows}")
        print("comparison rows:", *rows, sep="\n  ")
        print("last answer:", answer.replace("\n", " | "))
        await browser.close()
        return 0 if rows and not windows else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
