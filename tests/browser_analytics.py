"""Optional Playwright integration check. All requests are intercepted, including the tag and votes."""
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
import json
import sys
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.render_homepage import ROOT, render

def load(name):
    return json.loads((ROOT / name).read_text("utf-8"), parse_float=Decimal)

html, _ = render((ROOT / "index.html").read_text("utf-8"), load("data/xjack.json"),
                 load("data/settlements.json"), date(2027, 1, 1))
site = "https://bet.xjack.tw"
mock = {"open": {"round": 2, "closes_at": "2027-06-30T05:30:00Z"},
        "rounds": [{"n": 1, "mil": 28, "me": 41}, {"n": 2, "mil": 1, "me": 2}]}


def test(browser, case, width):
    ctx = browser.new_context(viewport={"width": width, "height": 844}, reduced_motion="reduce",
                              java_script_enabled=case != "static", service_workers="block")
    page = ctx.new_page()
    page.set_default_timeout(7000)
    requests, errors = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))

    def intercept(route):
        req = route.request
        u = urlsplit(req.url)
        requests.append((req.method, u.netloc, u.path))
        if u.netloc in ("bet.xjack.tw", "preview.example"):
            if u.path == "/":
                return route.fulfill(body=html, content_type="text/html")
            f = (ROOT / u.path.lstrip("/")).resolve()
            if f.is_relative_to(ROOT) and f.is_file():
                return route.fulfill(path=f)
        if u.netloc == "www.googletagmanager.com":
            return route.fulfill(body="", content_type="application/javascript")
        if u.netloc == "bet-api.xjack.tw" and u.path == "/bets":
            headers = {"Access-Control-Allow-Origin": site}
            if req.method == "POST":
                return route.fulfill(json=dict(mock, status="ok" if case == "blocked" else case, side="mil"), headers=headers,
                                     status=429 if case == "limit" else 200)
            return route.fulfill(json=mock, headers=headers)
        route.abort()

    ctx.route("**/*", intercept)
    page.clock.set_fixed_time(datetime.fromisoformat("2027-01-01T10:00:00+08:00"))
    page.goto((site if case != "preview" else "https://preview.example") +
              "/?utm_source=facebook&utm_medium=social&token=NEVER_REPORT#main")
    if case in ("preview", "static"):
        assert not any("googletagmanager" in r[1] or "bet-api" in r[1] for r in requests)
        assert "2.60" in page.locator("#round-1").inner_text()
        if case == "static":
            assert page.locator(".race-summary").is_visible()
    else:
        page.wait_for_selector(".pick-btn:enabled")
        if case == "blocked":
            page.evaluate("() => { window.gtag=()=>{throw Error('blocked')} }")
        page.click(".pick-me button")
        page.click("#confirm-no")
        page.click(".pick-mil button")
        page.eval_on_selector("#confirm-yes", "b=>{b.click();b.click()}")
        page.wait_for_function("!document.querySelector('#confirm-yes').disabled")
        assert requests.count(("POST", "bet-api.xjack.tw", "/bets")) == 1
        assert page.locator("#ticket").is_visible() == (case != "limit")
        if case == "ok":
            page.select_option("#chart-round", "1")
            page.click("#scoring summary")
            page.click("#theme-switch")
            page.click('button[value="dark"]')
            assert "utm_campaign" in page.locator("#share-line").get_attribute("href")
            page.eval_on_selector("#share-fb", "a=>{a.addEventListener('click',e=>e.preventDefault());a.click()}")
            page.click("#share-copy")
            with page.expect_download():
                page.click("#save-ticket")
        events = page.evaluate("dataLayer.map(e=>Array.from(e))")
        config, = [e for e in events if e[0] == "config"]
        assert config[1] == "G-5XDRZB704V" and config[2]["page_location"] == site + "/?utm_source=facebook&utm_medium=social"
        assert not any(x in json.dumps(events, default=str) for x in ("NEVER_REPORT", "token", '"side"', '"mil"', '"me"'))
        names = [e[1] for e in events if e[0] == "event"]
        if case != "blocked":
            assert names[:5] == ["prediction_view", "prediction_start", "prediction_cancel", "prediction_start", "prediction_submit"], names
            assert names.count("prediction_success") == (case == "ok")
            assert names[5] == {"ok":"prediction_success", "already":"prediction_duplicate", "limit":"prediction_error"}[case]
        if case == "ok":
            assert {"chart_round_change", "theme_change", "faq_open", "share_click", "invitation_copy", "ticket_download"} <= set(names), names
        if case == "blocked":
            assert names == ["prediction_view"]
    assert not errors, errors
    assert page.evaluate("document.documentElement.scrollWidth") <= width
    print("PASS", case, width, flush=True)
    ctx.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome", headless=True)
        for name, w in [("static",320), ("preview",390), ("ok",390), ("already",1366),
                        ("limit",320), ("blocked", 768)]:
            test(b, name, w)
        b.close()
