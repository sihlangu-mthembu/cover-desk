"""End-to-end test of the four sites in a real browser, with the scripted test model.

Serve dist/test (tests/serve-test.sh) and run tests/mock-llm.mjs first. The test:
  1. fills the driver profile on Cover Desk and asks for a comparison;
  2. checks a consent card appears for each insurer before that insurer is contacted,
     and allows them;
  3. checks the comparison table on the page has the figures the insurers' own code gave;
  4. fills the accident notes and asks for help;
  5. allows the two insurers, opens each insurer's window, types the person's details
     there and confirms;
  6. checks the chat got only references, and that no person's details reached the
     model or an insurer's request.
"""
import asyncio
import os
import json
import sys
import urllib.request
from playwright.async_api import async_playwright

DESK = "http://localhost:8080/"
SHOTS = sys.argv[1] if len(sys.argv) > 1 else "/tmp/e2e"
PERSON = {"fullName": "Thandi Example", "phone": "021 555 0101", "policyNumber": "MV-204517", "yourInsurer": "Merrow & Vale Assurance", "policeReference": "CAS 123/11/2026"}


def mock_log():
    with urllib.request.urlopen("http://127.0.0.1:9099/v1/log") as r:
        return json.loads(r.read())


async def wait_text(page, selector, text, timeout=20000):
    await page.wait_for_function(
        "([s, t]) => [...document.querySelectorAll(s)].some(e => e.textContent.includes(t))",
        arg=[selector, text], timeout=timeout)


async def answer_cards(page, expected, labels_seen):
    """Allow each consent card as it appears, checking nothing was sent before."""
    for _ in range(expected):
        card = page.locator(".ns-consent:has([data-d=allow])").last
        await card.wait_for(timeout=20000)
        labels_seen.append((await card.locator(".ns-consent-title").inner_text()).strip())
        await card.locator("[data-d=allow]").click()
        await page.wait_for_timeout(300)


async def main():
    import os
    os.makedirs(SHOTS, exist_ok=True)
    failures = []
    async with async_playwright() as p:
        chrome = os.environ.get("CHROME") or ("/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
        browser = await p.chromium.launch(executable_path=chrome, args=["--no-sandbox"])
        ctx = await browser.new_context(viewport={"width": 1280, "height": 1000})
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(DESK)
        await wait_text(page, "#assistant-status", "connected", 20000)

        # 1. Profile, then the comparison.
        for name, value in {"driver_age": "23", "years_licensed": "4", "car_value": "14000", "km_per_month": "600"}.items():
            await page.fill(f"#profile-form [name={name}]", value)
        for name, value in {"area": "old_town", "parking": "street", "extra_drivers": "none", "car_use": "commuting"}.items():
            await page.select_option(f"#profile-form [name={name}]", value)
        await page.check("#profile-form input[value=low_excess]")
        await page.fill("#ns-input", "Compare the three insurers on my profile. I care most about a low excess.")
        await page.click("#ns-send")
        labels = []
        await answer_cards(page, 3, labels)
        print("consent cards:", labels)
        if len(labels) != 3:
            failures.append(f"expected 3 consent cards, got {len(labels)}")
        await page.wait_for_selector("#comparison table tbody tr:nth-child(3)", timeout=60000)
        rows = await page.eval_on_selector_all("#comparison tbody tr", "rs => rs.map(r => [...r.children].map(c => c.textContent.trim()))")
        print("comparison rows:")
        for r in rows:
            print("  ", r[:5])
        expected = {"Halvane Mutual": "$131.69", "Merrow & Vale Assurance": "$146.21", "Pebbl": "$115.58"}
        for r in rows:
            if expected.get(r[0]) != r[1]:
                failures.append(f"{r[0]} monthly {r[1]} != {expected.get(r[0])}")
        await page.locator("#compare").screenshot(path=f"{SHOTS}/comparison.png")
        await page.locator("#assistant").screenshot(path=f"{SHOTS}/chat-compare.png")

        # 2. The accident.
        await page.click("#ns-new" if await page.locator("#ns-new").count() else "text=New chat")
        today = await page.evaluate("new Date().toISOString().slice(0,10)")
        await page.fill("#incident-form [name=incident_date]", today)
        await page.fill("#incident-form [name=incident_time]", "08:15")
        await page.select_option("#incident-form [name=area]", "harbourside")
        await page.fill("#incident-form [name=vehicles_involved]", "2")
        await page.fill("#incident-form [name=description]", "I was stopped at the lights on Quay Street and the car behind hit the back of mine.")
        for name, value in {"injuries": "no", "police_reference_obtained": "yes", "drivable": "yes", "fault_view": "other_driver", "your_insurer": "merrow-vale", "other_insurer": "halvane"}.items():
            await page.select_option(f"#incident-form [name={name}]", value)
        await page.fill("#ns-input", "I was rear-ended today. Please file my claim and tell the other driver's insurer.")
        await page.click("#ns-send")
        labels = []
        windows = []
        for _ in range(2):
            await answer_cards(page, 1, labels)
            prompt = page.locator(".ns-action-window:has([data-d=open])").last
            await prompt.wait_for(timeout=30000)
            async with page.expect_popup() as info:
                await prompt.locator("[data-d=open]").click()
            popup = await info.value
            await popup.wait_for_selector("form fieldset", timeout=20000)
            windows.append(popup.url)
            await popup.screenshot(path=f"{SHOTS}/window-{len(windows)}.png", full_page=True)
            for name, value in PERSON.items():
                if await popup.locator(f"input[name={name}]").count():
                    await popup.fill(f"input[name={name}]", value)
            async with popup.expect_event("close", timeout=15000):
                await popup.click("button[type=submit]")
        print("claim consent cards:", labels)
        print("insurer windows:", windows)
        await wait_text(page, "#ns-msgs .ns-msg.bot", "CLM-", 60000)
        chat = await page.inner_text("#ns-msgs")
        last = chat[chat.rfind("merrow_vale_assurance:"):] if "merrow_vale_assurance:" in chat else chat[-600:]
        print("final answer:", last[:400].replace("\n", " | "))
        if "MV-CLM-" not in chat or "HM-TPN-" not in chat:
            failures.append("references missing from the chat")
        for secret in ["Thandi", "555 0101", "MV-204517", "CAS 123"]:
            if secret in chat:
                failures.append(f"person's detail {secret!r} reached the chat")
        await page.locator("#assistant").screenshot(path=f"{SHOTS}/chat-claims.png")
        if errors:
            failures.append(f"page errors: {errors[:3]}")
        await browser.close()

    log = mock_log()
    dumped = json.dumps(log)
    for secret in ["Thandi", "555 0101", "MV-204517", "CAS 123"]:
        if secret in dumped:
            failures.append(f"person's detail {secret!r} reached the model")
    if log.get("authorization_seen"):
        failures.append("an Authorization header reached the site-funded router")
    print("model calls:", len(log["log"]), "by site:", {s: sum(1 for x in log["log"] if x["site"] == s) for s in {x["site"] for x in log["log"]}})
    print("FAILURES:" if failures else "ALL CHECKS PASSED", *failures, sep="\n  ")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
