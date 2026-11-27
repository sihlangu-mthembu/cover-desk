"""Browser test of the "Watch a demo run" buttons, with no model server running at all.

Serve the four test sites without the scripted model server (it must be down: a demo run
must not call any model), then: python3 tests/demo_run.py /tmp/demo
"""
import asyncio
import os
import sys
from playwright.async_api import async_playwright

DESK = os.environ.get("DESK_URL", "http://localhost:8080/")
SHOTS = sys.argv[1] if len(sys.argv) > 1 else "/tmp/demo"
PERSON = {"fullName": "Thandi Example", "phone": "021 555 0101", "policyNumber": "MV-204517", "yourInsurer": "Merrow & Vale Assurance", "policeReference": "CAS 123/11/2026"}


async def allow_cards(page, n):
    for _ in range(n):
        card = page.locator(".ns-consent:has([data-d=allow])").last
        await card.wait_for(timeout=20000)
        await card.locator("[data-d=allow]").click()
        await page.wait_for_timeout(300)


async def main():
    os.makedirs(SHOTS, exist_ok=True)
    failures = []
    async with async_playwright() as p:
        chrome = os.environ.get("CHROME") or ("/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
        browser = await p.chromium.launch(executable_path=chrome, args=["--no-sandbox"])
        ctx = await browser.new_context(viewport={"width": 1280, "height": 1000})
        page = await ctx.new_page()
        model_calls = []
        page.on("request", lambda r: model_calls.append(r.url) if r.url.endswith("/chat/completions") else None)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(DESK)
        await page.wait_for_function("document.querySelector('#assistant-status')?.textContent.includes('connected')", timeout=20000)
        await page.click("text=Demo: compare the insurers")
        await allow_cards(page, 3)
        await page.wait_for_selector("#comparison table", timeout=30000)
        rows = await page.eval_on_selector_all("#comparison tbody tr", "rs => rs.map(r => [...r.cells].slice(0, 2).map(c => c.innerText.trim()))")
        print("comparison:", rows)
        if [r[1] for r in rows] != ["$131.69", "$146.21", "$115.58"]:
            failures.append(f"unexpected comparison {rows}")
        await page.wait_for_function("[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].some(e => e.textContent.includes('Demo run'))", timeout=20000)
        await page.locator("#assistant").screenshot(path=f"{SHOTS}/demo-compare.png")

        await page.click("text=Demo: after an accident")
        for _ in range(2):
            card = page.locator(".ns-consent:has([data-d=allow])").last
            await card.wait_for(timeout=20000)
            await card.locator("[data-d=allow]").click()
            prompt = page.locator(".ns-action-window [data-d=open]").last
            await prompt.wait_for(timeout=20000)
            async with page.expect_popup() as info:
                await prompt.click()
            popup = await info.value
            await popup.wait_for_selector("form", timeout=20000)
            for name, value in PERSON.items():
                if await popup.locator(f"input[name={name}]").count():
                    await popup.fill(f"input[name={name}]", value)
            async with popup.expect_event("close", timeout=15000):
                await popup.click("button[type=submit]")
        await page.wait_for_function("[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].some(e => e.textContent.includes('HM-TPN-'))", timeout=30000)
        chat = await page.inner_text("#ns-msgs")
        print("final:", chat[chat.rfind("Here is where"):][:400].replace("\n", " | "))
        if "MV-CLM-" not in chat:
            failures.append("claim reference missing")
        for secret in ["Thandi", "555 0101", "MV-204517", "CAS 123"]:
            if secret in chat:
                failures.append(f"{secret!r} reached the chat")
        await page.locator("#assistant").screenshot(path=f"{SHOTS}/demo-claims.png")
        print("requests that left the page for a model:", model_calls)
        if model_calls:
            failures.append("a demo run called a model")
        if errors:
            failures.append(f"page errors: {errors[:3]}")
        await browser.close()
    print("FAILURES:" if failures else "ALL CHECKS PASSED", *failures, sep="\n  ")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
