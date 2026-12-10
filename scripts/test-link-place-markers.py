"""Run against the local Travel dev server with Playwright's Chromium headless shell."""

from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from map_qa_browser import launch_map_browser
from map_qa_intents import edit_open_place, place_results, run_area_search, run_saved_search


def place(id_, name, lat, lng):
    return dict(id=id_, name=name, latitude=lat, longitude=lng, category="coffee",
                expectation="ordinary", visibility="public", address=name, ownerAccountId="qa",
                reviewCount=0, reviews=[], tags=[], photoUrls=[], photoMediaIds=[], externalPhotoUrls=[])


def test_link_registration(same_area=False):
    places = {"seoul": place("seoul", "서울 카페", 37.5665, 126.978),
              "paris": place("paris", "파리 카페", 48.86, 2.35)}
    new = place("tokyo", "도쿄 카페", 35.68, 139.76)
    if same_area:
        places = {
            "seoul": place("seoul", "가고시마 북쪽 카페", 31.66, 130.56),
            "paris": place("paris", "가고시마 남쪽 카페", 31.54, 130.56),
        }
        new = place("tokyo", "가고시마 중앙 카페", 31.60, 130.56)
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
        elif url.path.startswith("/api/places/") and request.method == "PUT":
            id_ = url.path.split("/")[-1]
            data = places[id_] = places[id_] | request.post_data_json
        elif url.path.startswith("/api/places/"):
            data = places[url.path.split("/")[-1]]
        else:
            data = []
        route.fulfill(json=data, headers={"Access-Control-Allow-Origin": origin,
                                          "Access-Control-Allow-Credentials": "true"})

    with sync_playwright() as pw:
        browser = launch_map_browser(pw)
        page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
        page.route("**/api/**", api)
        page.route("https://tiles.openfreemap.org/styles/*", lambda r: r.fulfill(json={
            "version": 8, "sources": {}, "layers": [{"id": "bg", "type": "background"}]}))
        page.route("https://tiles.openfreemap.org/backup_planet", lambda r: r.fulfill(json={
            "tilejson": "3.0.0", "tiles": [origin + "/qa/{z}/{x}/{y}.pbf"]}))
        page.route("**/qa/**/*.pbf", lambda r: r.fulfill(status=204))
        page.goto(origin, wait_until="domcontentloaded")
        markers = page.locator("button.travel-marker-shell")
        expect(markers).to_have_count(0)
        expect(place_results(page)).to_have_count(0)
        run_saved_search(page, "카페")
        expect(markers).to_have_count(2, timeout=20000)
        if same_area:
            page.evaluate("""() => {
              const element = document.querySelector('.travel-map');
              const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
              for (let node = element[fiber]; node; node = node.return) {
                for (let hook = node.memoizedState; hook; hook = hook.next) {
                  const map = hook.memoizedState?.current;
                  if (map?.jumpTo && map?.queryRenderedFeatures) {
                    map.jumpTo({ center: [130.56, 31.60], zoom: 11 });
                    return;
                  }
                }
              }
              throw new Error('Map not available');
            }""")
        run_saved_search(page)
        run_area_search(page)
        expect(markers).to_have_count(2 if same_area else 1)
        if same_area:
            # Opening an editor zooms the camera. Saving must retain the earlier
            # area-search bounds so the other Kagoshima place stays loaded.
            original_area = queries[-1]
            page.get_by_role("button", name="가고시마 북쪽 카페", exact=True).click()
            edit_open_place(page)
            page.get_by_label("장소명", exact=True).fill("가고시마 북쪽 카페 수정")
            page.get_by_role("button", name="수정", exact=True).click()
            expect(place_results(page)).to_have_count(2)
            expect(place_results(page).filter(has_text="가고시마 북쪽 카페 수정")).to_have_count(1)
            expect(markers).to_have_count(2)
            assert queries[-1] == original_area, queries
            page.get_by_role("button", name="장소 상세 닫기").click()
        page.get_by_role("textbox", name="저장한 장소 검색").fill("https://maps.app.goo.gl/qa")
        page.get_by_role("textbox", name="저장한 장소 검색").press("Enter")
        expect(page.get_by_label("장소명", exact=True)).to_have_value(new["name"])
        expect(markers).to_have_count(2)
        page.get_by_role("button", name="저장", exact=True).click()
        expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible()
        expect(markers).to_have_count(3)
        assert queries[-1] == {}, queries
        expect(place_results(page)).to_have_count(3)
        if same_area:
            # Edit again after registering a linked place in the same city.
            edit_open_place(page)
            page.get_by_label("특이사항", exact=True).fill("같은 지역에서 다시 저장")
            page.get_by_role("button", name="수정", exact=True).click()
            expect(markers).to_have_count(3)
            expect(place_results(page)).to_have_count(3)
            assert queries[-1] == {}, queries
        # The camera animates after following the link. Wait for its final viewport.
        page.wait_for_function("""async () => {
          const pin = document.querySelector('button.travel-marker-shell[aria-pressed="true"]');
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
        run_area_search(page)
        expect(markers).to_have_count(1)
        assert "sw_lat" in queries[-1], queries
        browser.close()
        print("Passed: same Kagoshima area edit, linked create, repeat save" if same_area
              else "Passed: linked registration across cities")


if __name__ == "__main__":
    test_link_registration()
    test_link_registration(same_area=True)
