"""Responsive regression checks using the existing isolated Supabase fixture.

Start the fixture-configured Vite server as documented in STAGING_CHECKLIST.md.
Chromium emulates iPhone CSS viewport sizes and touch; no hosted data is used.
"""
import importlib.util
import os
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

spec = importlib.util.spec_from_file_location("smoke_fixture", Path(__file__).with_name("test-browser-smoke.py"))
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)

def bounds(locator):
    return locator.bounding_box()

def check_inside(locator, width):
    box = bounds(locator)
    assert box and box["x"] >= -1 and box["x"] + box["width"] <= width + 1, (locator, box, width)
    return box

def check_no_overlap(a, b):
    assert a["x"] + a["width"] <= b["x"] + 1 or b["x"] + b["width"] <= a["x"] + 1 or a["y"] + a["height"] <= b["y"] + 1 or b["y"] + b["height"] <= a["y"] + 1, (a, b)

def check_date_range(page, width, mobile=True):
    start = page.get_by_label("Start date", exact=True)
    end = page.get_by_label("End date", exact=True)
    expect(start).to_be_visible()
    expect(end).to_be_visible()
    a, b = check_inside(start, width), check_inside(end, width)
    row = bounds(start.locator(".."))
    card = bounds(page.locator("main section").first)
    for box in (a, b):
        assert box["x"] >= row["x"] - 1 and box["x"] + box["width"] <= row["x"] + row["width"] + 1, (box, row)
        assert box["x"] >= card["x"] and box["x"] + box["width"] <= card["x"] + card["width"], (box, card)
    check_no_overlap(a, b)
    assert abs(a["y"] - b["y"]) <= 1 and a["x"] + a["width"] + 4 <= b["x"], (a, b)
    if mobile:
        assert abs(a["width"] - b["width"]) <= 1, (a, b)
        assert abs(a["x"] - row["x"]) <= 1 and abs(b["x"] + b["width"] - row["x"] - row["width"]) <= 1, (a, b, row)
        assert page.evaluate("document.documentElement.scrollWidth") <= width + 1
        for field in (start, end):
            assert field.evaluate("(el) => getComputedStyle(el).appearance") == "none"
    start.fill("2026-12-01")
    end.fill("2026-12-31")
    expect(start).to_have_value("2026-12-01")
    expect(end).to_have_value("2026-12-31")
    expect(page.get_by_role("button", name="Custom", exact=True)).to_be_visible()
    page.get_by_role("button", name="Reset all").click()

def main():
    fixture.USER["email_confirmed_at"] = fixture.NOW
    fixture.AUTH["password"] = "Smoke-only-2026!"
    fixture.TABLES["subscriptions"][0]["plan"] = "free"
    server = fixture.ThreadingHTTPServer(("127.0.0.1", 54329), fixture.Fixture)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            options = {"headless": True}
            if os.getenv("CHROMIUM_PATH"):
                options["executable_path"] = os.environ["CHROMIUM_PATH"]
            engine = os.getenv("MOBILE_BROWSER", "chromium")
            if engine == "webkit":
                options.pop("executable_path", None)
            browser = getattr(p, engine).launch(**options)
            context = browser.new_context(locale="fr-FR", viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3, timezone_id="UTC")
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith((fixture.APP+"/", fixture.BACKEND+"/")) else route.abort())
            context.add_init_script("localStorage.setItem('omni_agenda_notif_prompted','1')")
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(fixture.APP + "/auth")
            page.get_by_label("Email", exact=True).fill(fixture.USER["email"])
            page.get_by_label("Password", exact=True).fill(fixture.AUTH["password"])
            page.get_by_role("button", name="Sign in", exact=True).click()
            expect(page.get_by_role("heading", name="Overview", exact=True)).to_be_visible(timeout=60000)
            for width, height in [(320, 568), (375, 667), (390, 844), (430, 932)]:
                page.set_viewport_size({"width": width, "height": height})
                if engine == "webkit":
                    page.goto(fixture.APP + "/analytics")
                    check_date_range(page, width)
                    print(f"PASS WebKit date range {width}x{height}", flush=True)
                    continue
                page.goto(fixture.APP + "/app")
                overview = page.get_by_role("heading", name="Overview", exact=True)
                expect(overview).to_be_visible(timeout=60000)
                title = page.locator("main h2").filter(has_not_text="Overview").first
                expect(title).to_be_visible()
                prev = page.get_by_role("button", name="Previous period")
                next_ = page.get_by_role("button", name="Next period")
                for button in (prev, next_, page.get_by_role("button", name="Today", exact=True)):
                    check_no_overlap(check_inside(title, width), check_inside(button, width))
                title_before = title.inner_text()
                next_.click()
                assert title.inner_text() != title_before
                prev.click()
                assert title.inner_text() == title_before
                tabs = page.get_by_role("tablist").last
                tab_boxes = [check_inside(tabs.get_by_role("tab", name=name, exact=True), width) for name in ("Month", "Week", "Day", "List")]
                assert len({round(b["y"]) for b in tab_boxes}) == 1
                assert tab_boxes[0]["y"] > bounds(title)["y"] + bounds(title)["height"]
                for a,b in zip(tab_boxes, tab_boxes[1:]): check_no_overlap(a,b)
                density = check_inside(page.get_by_label("Toggle compact density"), width)
                check_no_overlap(tab_boxes[-1], density)
                # Overview controls and five metric icons remain inside their cards.
                ranges = page.get_by_role("tablist").first
                check_no_overlap(check_inside(overview,width), check_inside(ranges,width))
                check_inside(page.get_by_role("main").get_by_role("link",name="Analytics & Reports").locator("svg"),width)
                for label in ("Revenues","Expenses","Net balance","Upcoming","Overdue"):
                    card = page.locator("main").get_by_text(label,exact=True).first.locator("../..")
                    icon = card.locator("svg").first
                    ib = check_inside(icon,width)
                    cb = bounds(card)
                    assert ib["width"] >= 15 and ib["x"] + ib["width"] <= cb["x"] + cb["width"] + 1, (label, ib, cb)
                for name in ("Week","Day","List","Month"):
                    tabs.get_by_role("tab", name=name, exact=True).click()
                    expect(tabs.get_by_role("tab", name=name, exact=True)).to_have_attribute("data-state","active")
                if width == 390:
                    page.screenshot(path="/tmp/omni-mobile-calendar.png")
                page.goto(fixture.APP + "/analytics")
                header=page.locator("header")
                title=header.get_by_text("Analytics & Reports",exact=True)
                export=header.get_by_role("button",name="Export",exact=True)
                expect(export).to_be_visible(timeout=60000)
                check_date_range(page, width)
                check_no_overlap(check_inside(title,width),check_inside(export,width))
                # Check actual rendered text, not just its potentially clipped parent box.
                text_box=title.evaluate("(el) => { const r=document.createRange();r.selectNodeContents(el);const b=r.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};}")
                check_no_overlap(text_box,bounds(export))
                assert text_box["x"]+text_box["width"] <= width
                assert page.evaluate("document.documentElement.scrollWidth") <= width+1, page.evaluate("""(width) => [...document.querySelectorAll('body *')].map(e => ({tag:e.tagName,cls:e.getAttribute('class'),right:e.getBoundingClientRect().right})).filter(e=>e.right>width+1).slice(0,20)""",width)
                for label in ("CSV","Excel","PDF Report"):
                    expect(header.get_by_role("button",name=label,exact=True)).to_have_count(0)
                export.click()
                for label in ("CSV","Excel","PDF Report"):
                    expect(page.get_by_role("menuitem",name=label,exact=True)).to_be_visible()
                if width == 390:
                    page.screenshot(path="/tmp/omni-mobile-analytics.png")
                page.get_by_role("menuitem",name="CSV",exact=True).click()
                expect(page.get_by_role("dialog")).to_be_visible()
                expect(page.get_by_role("button",name="Not now")).to_be_visible()
                page.get_by_role("button",name="Not now").click()
                expect(page.get_by_role("dialog")).to_have_count(0)
                print(f"PASS mobile {width}x{height}: calendar geometry/navigation, overview icons, export menu and Free gate",flush=True)
            page.set_viewport_size({"width":1440,"height":900})
            page.goto(fixture.APP + "/app")
            expect(page.get_by_role("heading",name="Overview")).to_be_visible()
            expect(page.get_by_role("button",name="Previous period")).to_have_count(0)
            expect(page.get_by_role("button",name="Next period")).to_have_count(0)
            expect(page.get_by_role("tablist").last.get_by_role("tab",name="Month")).to_be_visible()
            page.goto(fixture.APP + "/analytics")
            header=page.locator("header")
            check_date_range(page, 1440, mobile=False)
            for label in ("CSV","Excel","PDF Report"):
                expect(header.get_by_role("button",name=label,exact=True)).to_be_visible()
            expect(header.get_by_role("button",name="Export",exact=True)).to_have_count(0)
            print("PASS desktop 1440x900: original toolbar controls",flush=True)
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__ == "__main__":
    main()
