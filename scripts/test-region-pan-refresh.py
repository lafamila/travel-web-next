"""Run with Playwright and Chrome against the local Travel dev server."""

from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright


def test_region_pan():
    origin = "http://localhost:3043"
    searches = []

    def api(route):
        url = urlsplit(route.request.url)
        if url.path.endswith("/session/me"):
            data = {"id": "qa", "name": "QA", "permission": "user"}
        elif url.path.endswith("/region-recommendations"):
            query = parse_qs(url.query)
            anchors = [(float(query["lat"][0]), float(query["lng"][0]))]
            anchors.extend(tuple(map(float, value.split(","))) for value in query.get("point", []))
            searches.append(anchors)
            data = [
                dict(id=f"qa:{i}", name=f"후보 {i}", primaryType="food", latitude=lat, longitude=lng)
                for i, (lat, lng) in enumerate(anchors)
            ]
        elif url.path.endswith("/reverse-address"):
            data = {"address": None}
        else:
            data = []
        route.fulfill(json=data, headers={"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true"})

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = browser.new_page(viewport={"width": 1320, "height": 840})
        page.route("**/api/**", api)
        page.route("https://tiles.openfreemap.org/styles/*", lambda r: r.fulfill(json={
            "version": 8, "sources": {}, "layers": [{"id": "background", "type": "background"}]}))
        page.route("https://tiles.openfreemap.org/backup_planet", lambda r: r.fulfill(json={
            "tilejson": "3.0.0", "tiles": [origin + "/qa/{z}/{x}/{y}.pbf"]}))
        page.route("**/qa/**/*.pbf", lambda r: r.fulfill(status=204))
        page.goto(origin, wait_until="domcontentloaded")
        canvas = page.locator(".maplibregl-canvas")
        canvas.wait_for()
        page.get_by_role("button", name="지도에서 추천 지역 선택").click()
        canvas.press("Enter")
        rows = page.get_by_label("지역 추천 목록").locator(".travel-place-row")
        expect(rows.first).to_be_visible()
        assert len(searches) == 1 and 2 <= len(searches[0]) <= 5
        box = canvas.bounding_box()
        x = box["x"] + box["width"] * 0.24
        y = box["y"] + box["height"] * 0.7

        def pan(fraction):
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + box["width"] * fraction, y, steps=10)
            page.wait_for_timeout(200)  # Release without inertial movement.
            page.mouse.up()
            page.wait_for_timeout(800)  # Let moveend and its debounce settle.

        pan(0.12)
        pan(0.16)
        assert len(searches) == 1
        pan(0.23)
        assert len(searches) == 2 and searches[0] != searches[1], searches
        expect(rows.first).to_be_visible()
        rows.first.click()
        expect(page.get_by_label("장소명", exact=True)).to_be_visible()
        page.wait_for_timeout(1300)
        assert len(searches) == 2, "Editor camera movement triggered a region search"
        page.get_by_role("button", name="장소 상세 닫기").click()
        page.get_by_role("button", name="지역 선택 해제").click()
        pan(0.55)
        assert len(searches) == 2, "Panning with recommendations closed triggered a region search"
        browser.close()


if __name__ == "__main__":
    test_region_pan()
