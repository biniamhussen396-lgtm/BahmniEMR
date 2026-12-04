"""Playwright check for the EMR-eAPTs dashboard.

Loads /eapts/#/dashboard, logs every HTTP >= 400 and console error,
checks the Angular view rendered, and saves a screenshot.

Usage:  python verify_eapts_dashboard.py [host]
        host defaults to 196.189.94.149 (use "localhost" for a local stack)
"""
import asyncio
import sys
import urllib3
import requests
from playwright.async_api import async_playwright

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

HOST = sys.argv[1] if len(sys.argv) > 1 else "196.189.94.149"
USER = "admin"
PW = "Admin123"
BASE = f"https://{HOST}"


async def main():
    # Direct probe of the URLs that were returning 500
    print("== Direct probe ==")
    for path in ["/eapts/", "/eapts/app.js", "/eapts/views/dashboard.html",
                 "/favicon.ico", "/eapts/config-state", "/eapts/logs?limit=1"]:
        try:
            r = requests.get(BASE + path, verify=False, timeout=20)
            print(f"  {r.status_code}  {path}")
        except Exception as e:
            print(f"  ERR  {path}  {e}")

    # Bahmni session cookie (the /home link and some proxies expect it)
    s = requests.Session()
    s.auth = (USER, PW)
    session_id = None
    try:
        s.get(f"{BASE}/openmrs/ws/rest/v1/session", verify=False, timeout=20)
        session_id = s.cookies.get("JSESSIONID")
    except Exception as e:
        print("OpenMRS session failed (continuing without it):", e)

    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors"])
        context = await browser.new_context(ignore_https_errors=True,
                                            viewport={"width": 1440, "height": 950})
        if session_id:
            await context.add_cookies([
                {"name": "JSESSIONID", "value": session_id, "domain": HOST, "path": "/"},
                {"name": "bahmni.user", "value": USER, "domain": HOST, "path": "/"},
            ])
        page = await context.new_page()

        def on_response(res):
            if res.status >= 400:
                errors.append(f"HTTP {res.status} {res.url}")
        page.on("response", on_response)
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}")
                if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))

        print("\n== Browser load ==")
        resp = await page.goto(f"{BASE}/eapts/#/dashboard",
                               wait_until="networkidle", timeout=60000)
        print("  Main document status:", resp.status if resp else None)
        await page.wait_for_timeout(3000)

        title = await page.title()
        brand = await page.locator(".navbar-brand").count()
        view_html = await page.locator("[ui-view]").inner_html() if await page.locator("[ui-view]").count() else ""
        print("  Title:", title)
        print("  Navbar rendered:", brand > 0)
        print("  Dashboard view rendered:", len(view_html.strip()) > 0)
        await page.screenshot(path="eapts_dashboard_check.png", full_page=True)
        print("  Screenshot: eapts_dashboard_check.png")

        await browser.close()

    print("\n== Errors ==")
    if errors:
        for e in errors:
            print("  " + e)
    else:
        print("  none")
    sys.exit(1 if any(e.startswith("HTTP 5") for e in errors) else 0)


if __name__ == "__main__":
    asyncio.run(main())
