"""Run against the local Travel dev server with Playwright and Chrome installed."""

from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright


def place(id_, name, lat, lng):
    return dict(id=id_, name=name, latitude=lat, longitude=lng, category="coffee",
                expectation="ordinary", visibility="public", address=name, ownerAccountId="qa",
                reviewCount=0, reviews=[], tags=[], photoUrls=[], photoMediaIds=[], externalPhotoUrls=[])


def test_link_registration():
    places = {"seoul": place("seoul", "서울 카페", 37.5665, 126.978),
              "paris": place("paris", "파리 카페", 48.86, 2.35)}
    new = place("tokyo", "도쿄 카페", 35.68, 139.76)
    queries = []
    origin = "http://localhost:3043"

    def api(route):
        request = route.request
        url = urlsplit(request.url)
        if url.path == "/api/session/me":
            data = {"id": "qa", "name": "QA", "permission": "superadmin"}
        elif url.path.endswith("/resolve-map-link"):
            data = new | {"provider": "google", "resolvedUrl": request.post_data_json["url"]}
        elif url.path == "/api/places" and request.method == "POST":
            data = places["tokyo"] = new | request.post_data_json
        elif url.path == "/api/places":
            query = parse_qs(url.query)
            queries.append(query)
            data = list(places.values())
            if "sw_lat" in query:
                data = [p for p in data if float(query["sw_lat"][0]) <= p["latitude"] <= float(query["ne_lat"][0])
                        and float(query["sw_lng"][0]) <= p["longitude"] <= float(query["ne_lng"][0])]
        elif url.path.startswith("/api/places/"):
            data = places[url.path.split("/")[-1]]
        else:
            data = []
        route.fulfill(json=data, headers={"Access-Control-Allow-Origin": origin,
                                          "Access-Control-Allow-Credentials": "true"})

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.route("**/api/**", api)
        page.route("https://tiles.openfreemap.org/styles/*", lambda r: r.fulfill(json={
            "version": 8, "sources": {}, "layers": [{"id": "bg", "type": "background"}]}))
        page.route("https://tiles.openfreemap.org/backup_planet", lambda r: r.fulfill(json={
            "tilejson": "3.0.0", "tiles": [origin + "/qa/{z}/{x}/{y}.pbf"]}))
        page.route("**/qa/**/*.pbf", lambda r: r.fulfill(status=204))
        page.goto(origin, wait_until="domcontentloaded")
        markers = page.locator("button.travel-marker-shell")
        expect(markers).to_have_count(2, timeout=20000)
        area = page.get_by_role("button", name="이 지역 검색")
        area.click()
        expect(markers).to_have_count(1)
        page.get_by_role("textbox", name="저장한 장소 검색").fill("https://maps.app.goo.gl/qa")
        page.get_by_role("textbox", name="저장한 장소 검색").press("Enter")
        expect(page.get_by_label("장소명", exact=True)).to_have_value(new["name"])
        expect(markers).to_have_count(2)
        page.get_by_role("button", name="장소 등록", exact=True).click()
        expect(page.get_by_role("button", name="장소 저장", exact=True)).to_be_visible()
        expect(markers).to_have_count(3)
        assert queries[-1] == {}, queries
        expect(page.locator(".travel-place-row")).to_have_count(3)
        # The camera animates after following the link. Wait for its final viewport.
        page.wait_for_function("""async () => {
          const pin = document.querySelector('button.travel-marker-shell[aria-label="도쿄 카페"]');
          if (!pin) return false;
          const centered = () => {
            const r = pin.getBoundingClientRect(), m = document.querySelector('.travel-map').getBoundingClientRect();
            return Math.abs(r.x + r.width / 2 - m.x - m.width / 2) < 1
              && Math.abs(r.bottom - m.y - m.height / 2) < 1;
          };
          if (!centered()) return false;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return centered();
        }""")
        area.click()
        expect(markers).to_have_count(1)
        assert "sw_lat" in queries[-1], queries
        browser.close()


if __name__ == "__main__":
    test_link_registration()
