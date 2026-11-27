"""Film the live sites for the demo video, in a clean browser, with the real free model.

Each shot is captured as JPEG frames (Chrome's screencast, quality 92) with their times, so
the editor can rebuild them at an even frame rate. A filing window is its own page, so it is
filmed as its own shot. A small cursor dot is drawn on the page so clicks can be followed.

    python3 tests/record.py /tmp/rec

Writes /tmp/rec/<shot>/frame-NNNNN.jpg, /tmp/rec/<shot>/frames.json ([{file, t}]),
/tmp/rec/marks.json (named moments, seconds since the start) and /tmp/rec/stills/*.png.
"""
import asyncio
import base64
import json
import os
import sys
import time
from datetime import date

from playwright.async_api import async_playwright

DESK = os.environ.get("DESK_URL", "https://cover-desk.pages.dev/")
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/rec"
W, H, SCALE = 1600, 900, 1
T0 = time.time()
MARKS = []

CURSOR = """
(() => {
  if (window.__cursor) return;
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;z-index:2147483647;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(32,36,58,.35);border:2px solid rgba(255,255,255,.9);box-shadow:0 1px 4px rgba(0,0,0,.35);pointer-events:none;transition:transform .12s;left:-50px;top:-50px';
  const put = () => document.documentElement.appendChild(dot);
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', put) : put();
  addEventListener('mousemove', e => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => { dot.style.transform = 'scale(.7)'; }, true);
  addEventListener('mouseup', () => { dot.style.transform = ''; }, true);
  window.__cursor = dot;
})();
"""


def mark(name):
    MARKS.append({"name": name, "t": round(time.time() - T0, 2)})
    print(f"{time.time() - T0:6.1f}s  {name}", flush=True)


class Film:
    """Chrome screencast frames for one page, saved as numbered JPEGs with their times."""

    def __init__(self, page, shot):
        self.page, self.shot, self.frames, self.cdp = page, shot, [], None
        self.dir = os.path.join(OUT, shot)
        os.makedirs(self.dir, exist_ok=True)

    async def start(self):
        self.cdp = await self.page.context.new_cdp_session(self.page)

        async def on_frame(params):
            name = f"frame-{len(self.frames):05d}.jpg"
            with open(os.path.join(self.dir, name), "wb") as f:
                f.write(base64.b64decode(params["data"]))
            self.frames.append({"file": name, "t": round(time.time() - T0, 3)})
            try:
                await self.cdp.send("Page.screencastFrameAck", {"sessionId": params["sessionId"]})
            except Exception:
                pass

        self.cdp.on("Page.screencastFrame", lambda p: asyncio.ensure_future(on_frame(p)))
        await self.cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": int(W * SCALE), "maxHeight": int(H * SCALE), "everyNthFrame": 1})
        mark(f"{self.shot} start")

    async def stop(self):
        try:
            await self.cdp.send("Page.stopScreencast")
        except Exception:
            pass
        with open(os.path.join(self.dir, "frames.json"), "w") as f:
            json.dump(self.frames, f)
        mark(f"{self.shot} stop ({len(self.frames)} frames)")


async def glide(page, locator):
    """Move the cursor dot smoothly onto an element, then click it."""
    await locator.scroll_into_view_if_needed()
    box = await locator.bounding_box()
    await page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=18)
    await page.wait_for_timeout(250)
    await locator.click()


async def scroll_to(page, selector, offset=70):
    await page.evaluate("([s, o]) => { const e = document.querySelector(s); window.scrollTo({top: e.getBoundingClientRect().top + scrollY - o, behavior: 'smooth'}); }", [selector, offset])
    await page.wait_for_timeout(1300)


async def frame_chat(page):
    """Keep the whole chat panel in view: its top at the top of the window."""
    if await page.locator("#agent-app").count():
        await page.evaluate("() => { const e = document.querySelector('#agent-app'); window.scrollTo({top: e.getBoundingClientRect().top + scrollY - 8, behavior: 'smooth'}); }")
        await page.wait_for_timeout(500)


async def typed(page, selector, text, delay=35):
    field = page.locator(selector)
    await glide(page, field)
    await field.fill("")
    await field.press_sequentially(text, delay=delay)


async def chosen(page, selector, value):
    field = page.locator(selector)
    await glide(page, field)
    await field.select_option(value)
    await page.wait_for_timeout(200)


async def allow_cards(page, count, label):
    allowed = 0
    deadline = time.time() + 240
    while allowed < count and time.time() < deadline:
        card = page.locator(".ns-consent:not(.ns-action-window):has([data-d=allow])")
        if await card.count():
            await page.wait_for_timeout(900)
            await glide(page, card.first.locator("[data-d=allow]"))
            await frame_chat(page)
            allowed += 1
            mark(f"{label}: allowed card {allowed}")
        await page.wait_for_timeout(400)
    return allowed


async def wait_answer(page, needle, timeout=240, rows=0):
    """Wait until the turn has ended with an answer containing `needle` (and, if asked, a comparison)."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        busy = await page.locator(".ns-turn-status").count() or await page.locator("#ns-send[disabled]").count()
        last = page.locator("#ns-msgs .ns-msg.bot:not(.ns-consent):not(.ns-turn-status)").last
        text = await last.inner_text() if await last.count() else ""
        enough = await page.locator("#comparison tbody tr").count() >= rows
        if time.time() - getattr(wait_answer, "framed", 0) > 3:
            wait_answer.framed = time.time()
            await frame_chat(page)
        if needle in text and enough and not busy and await page.locator("#ns-msgs .ns-msg.user").count():
            return text
        await page.wait_for_timeout(700)
    return None


async def main():
    os.makedirs(os.path.join(OUT, "stills"), exist_ok=True)
    async with async_playwright() as p:
        chrome = os.environ.get("CHROME") or ("/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
        browser = await p.chromium.launch(executable_path=chrome, args=["--no-sandbox", "--hide-scrollbars"])
        ctx = await browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=SCALE)
        await ctx.add_init_script(CURSOR)
        page = await ctx.new_page()
        await page.goto(DESK)
        await page.wait_for_function("document.querySelector('#assistant-status')?.textContent.includes('connected')", timeout=30000)
        await page.mouse.move(W * 0.7, H * 0.4)
        await page.wait_for_timeout(1000)

        # Shot 1: the home page.
        film = Film(page, "s1-home")
        await film.start()
        await page.wait_for_timeout(3500)
        await scroll_to(page, "#insurers")
        await page.wait_for_timeout(2500)
        await film.stop()
        await page.screenshot(path=f"{OUT}/stills/home.png")

        # Shot 2: profile, ask, consent, comparison.
        film = Film(page, "s2-compare")
        await film.start()
        await scroll_to(page, "#profile")
        for name, value in [("driver_age", "23"), ("years_licensed", "4"), ("car_value", "14000"), ("km_per_month", "600")]:
            await typed(page, f"#profile-form [name={name}]", value, 80)
        for name, value in [("area", "old_town"), ("parking", "street"), ("extra_drivers", "none"), ("car_use", "commuting")]:
            await chosen(page, f"#profile-form [name={name}]", value)
        await glide(page, page.locator('#profile-form input[value="low_excess"]'))
        mark("profile filled")
        await scroll_to(page, "#assistant")
        await typed(page, "#ns-input", "Compare the three insurers on my profile. I care most about a low excess.")
        await glide(page, page.locator("#ns-send"))
        await frame_chat(page)
        mark("compare sent")
        await allow_cards(page, 3, "compare")
        answer = await wait_answer(page, "", rows=3)
        await page.wait_for_timeout(1500)
        answer = await wait_answer(page, "", rows=3)
        mark("compare answered")
        await frame_chat(page)
        await page.wait_for_timeout(3500)
        await page.locator("#assistant").screenshot(path=f"{OUT}/stills/chat-compare.png")
        await scroll_to(page, "#compare")
        await page.wait_for_timeout(4000)
        mark("comparison shown")
        await film.stop()
        await page.locator("#compare").screenshot(path=f"{OUT}/stills/comparison.png")

        # Shot 3: after an accident. Each filing window is its own shot.
        film = Film(page, "s3-accident")
        await film.start()
        await scroll_to(page, "#accident")
        today = date.today().isoformat()
        await page.locator("#incident-form [name=incident_date]").fill(today)
        await glide(page, page.locator("#incident-form [name=incident_time]"))
        await page.locator("#incident-form [name=incident_time]").fill("08:15")
        await chosen(page, "#incident-form [name=area]", "harbourside")
        await typed(page, "#incident-form [name=vehicles_involved]", "2", 90)
        await typed(page, "#incident-form [name=description]", "I was stopped at the lights on Quay Street and the car behind hit the back of mine.", 18)
        for name, value in [("injuries", "no"), ("police_reference_obtained", "yes"), ("drivable", "yes"), ("fault_view", "other_driver"), ("your_insurer", "merrow-vale"), ("other_insurer", "halvane")]:
            await chosen(page, f"#incident-form [name={name}]", value)
        mark("accident notes filled")
        await scroll_to(page, "#assistant")
        await glide(page, page.locator("#ns-newchat"))
        await typed(page, "#ns-input", "I was rear-ended today. Please file my claim and tell the other driver's insurer.")
        await glide(page, page.locator("#ns-send"))
        await frame_chat(page)
        mark("accident sent")
        claim = {"policyNumber": "MV-204517", "fullName": "Thandi Example", "phone": "021 555 0101", "policeReference": "CAS 123/11/2026"}
        notice = {"fullName": "Thandi Example", "phone": "021 555 0101", "yourInsurer": "Merrow & Vale Assurance", "yourReference": "MV-204517", "otherDriver": "Grey hatchback, driver gave name only"}
        filed = 0
        deadline = time.time() + 300
        while filed < 2 and time.time() < deadline:
            card = page.locator(".ns-consent:not(.ns-action-window):has([data-d=allow])")
            if await card.count():
                await page.wait_for_timeout(900)
                await glide(page, card.first.locator("[data-d=allow]"))
                await frame_chat(page)
                mark("accident: allowed a card")
                continue
            opener = page.locator(".ns-action-window [data-d=open]")
            if await opener.count():
                await page.wait_for_timeout(1200)
                async with page.expect_popup() as info:
                    await glide(page, opener.first)
                popup = await info.value
                await film.stop()
                pf = Film(popup, f"s3-window-{filed + 1}")
                await popup.set_viewport_size({"width": W, "height": H})
                await pf.start()
                await popup.wait_for_selector("form", timeout=30000)
                await popup.evaluate(CURSOR)
                await popup.mouse.move(W * 0.6, H * 0.3)
                await popup.wait_for_timeout(2500)
                mark(f"window {filed + 1} open")
                await popup.screenshot(path=f"{OUT}/stills/window-{filed + 1}.png")
                details = claim if await popup.locator("[name=policyNumber]").count() else notice
                for name, value in details.items():
                    field = popup.locator(f"input[name={name}], textarea[name={name}]")
                    if await field.count():
                        await typed(popup, f"[name={name}]", value, 45)
                await popup.wait_for_timeout(800)
                async with popup.expect_event("close", timeout=30000):
                    await glide(popup, popup.locator("button[type=submit]"))
                await pf.stop()
                filed += 1
                mark(f"window {filed} sent")
                film = Film(page, f"s3-after-{filed}")
                await film.start()
                await frame_chat(page)
            await page.wait_for_timeout(400)
        await wait_answer(page, "TPN")
        mark("accident answered")
        await frame_chat(page)
        await page.mouse.move(W * 0.45, H * 0.5, steps=10)
        await page.wait_for_timeout(5000)
        await film.stop()
        await page.locator("#assistant").screenshot(path=f"{OUT}/stills/chat-claims.png")

        # Shot 4: Open Cover and its tester.
        film = Film(page, "s4-open-cover")
        await film.start()
        await page.goto(DESK + "open-cover/")
        await page.mouse.move(W * 0.6, H * 0.5)
        await page.wait_for_timeout(3500)
        await scroll_to(page, "#actions")
        await page.wait_for_timeout(3500)
        await page.goto(DESK + "open-cover/tester.html")
        await page.wait_for_timeout(1500)
        await glide(page, page.locator("[data-example]", has_text="Pebbl"))
        await page.wait_for_selector(".summary.pass, .summary.fail", timeout=60000)
        mark("tester done")
        await page.wait_for_timeout(2000)
        await page.mouse.wheel(0, 500)
        await page.wait_for_timeout(1800)
        await page.mouse.wheel(0, 600)
        await page.wait_for_timeout(2500)
        await film.stop()
        await page.screenshot(path=f"{OUT}/stills/tester.png", full_page=True)

        # Shot 5: back to the comparison for the close.
        film = Film(page, "s5-close")
        await film.start()
        await page.goto(DESK + "#compare")
        await page.wait_for_timeout(5000)
        await film.stop()

        with open(os.path.join(OUT, "marks.json"), "w") as f:
            json.dump(MARKS, f, indent=1)
        with open(os.path.join(OUT, "answers.txt"), "w") as f:
            f.write(answer or "")
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
