"""Browser regressions for map-driven administrative-region selection.

All API traffic is fulfilled in-memory. The suite proves that a plain empty-map
click scopes saved places without reading recommendations, while the modifier
shortcut additionally enters discovery. It also exercises double-click gesture
suppression and saved-list loading/error states. No user/production Travel or
Todo data is contacted.
"""

from dataclasses import dataclass, field
import re
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright
from map_qa_browser import launch_map_browser
from map_qa_intents import place_results, result_carousel, run_area_search, run_saved_search


ORIGIN = "http://localhost:3043"
MEMO_ROUTE = re.compile(r"^/api/regions/([^/]+)/todo-memo/binding$")
SAVED_REGION_SCREENSHOT = "/private/tmp/travel-region-saved-selection.png"
SAVED_QUERY = "저장"


def saved_place(index: int, latitude: float, longitude: float) -> dict:
    return {
        "id": f"saved-{index}", "category": "food", "expectation": "ordinary",
        "name": f"서울 저장 {index}", "latitude": latitude, "longitude": longitude,
        "address": "서울", "description": "", "openingHours": "", "specialNotes": "",
        "photoMediaIds": [], "photoUrls": [], "externalPhotoUrls": [], "tags": [],
        "visibility": "private", "ownerAccountId": "qa", "isOwner": True, "canEdit": True,
        "reviews": [], "reviewCount": 0, "deletedAt": None,
        "createdAt": "2026-12-02T00:00:00Z", "updatedAt": "2026-12-02T00:00:00Z",
    }


SAVED_PLACES = [
    # Close to the map centre and within the selected ADM2 boundary, but never
    # exactly at the canvas centre used for the empty-map click.
    *[saved_place(index, 37.5158 + index * 0.00012, 127.0448 + index * 0.0001)
      for index in range(1, 10)],
    {**saved_place(10, 35.1796, 129.0756), "name": "부산 저장 10", "address": "부산"},
]
BOUNDED_SAVED_PLACES = SAVED_PLACES[:2]


@dataclass
class SelectionFixture:
    recommendation_reads: list[dict] = field(default_factory=list)
    place_reads: list[dict] = field(default_factory=list)
    memo_binding_reads: list[str] = field(default_factory=list)
    held_place_routes: list[Route] = field(default_factory=list)
    hold_next_broad_place_read: bool = False
    fail_next_broad_place_read: bool = False

    @staticmethod
    def response_headers() -> dict[str, str]:
        return {"Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Credentials": "true"}

    def hold_next_broad_read(self) -> None:
        self.hold_next_broad_place_read = True

    def fail_next_broad_read(self) -> None:
        self.fail_next_broad_place_read = True

    def release_broad_read(self) -> None:
        assert len(self.held_place_routes) == 1
        self.held_place_routes.pop().fulfill(json=SAVED_PLACES, headers=self.response_headers())

    def handle(self, route: Route) -> None:
        request = route.request
        url = urlsplit(request.url)
        headers = self.response_headers()
        memo_match = MEMO_ROUTE.fullmatch(url.path)
        if memo_match:
            assert request.method == "GET"
            self.memo_binding_reads.append(unquote(memo_match.group(1)))
            route.fulfill(json={"connected": False}, headers=headers)
            return
        if url.path.endswith("/session/me"):
            route.fulfill(json={"id": "qa", "name": "QA", "permission": "user"}, headers=headers)
            return
        if url.path.endswith("/places"):
            assert request.method == "GET"
            query = parse_qs(url.query)
            self.place_reads.append(query)
            bounded = "sw_lat" in query
            if not bounded and self.hold_next_broad_place_read:
                self.hold_next_broad_place_read = False
                self.held_place_routes.append(route)
                return
            if not bounded and self.fail_next_broad_place_read:
                self.fail_next_broad_place_read = False
                route.fulfill(status=500, json={"message": "fixture broad read failed"}, headers=headers)
                return
            route.fulfill(json=BOUNDED_SAVED_PLACES if bounded else SAVED_PLACES, headers=headers)
            return
        if "/places/saved-" in url.path and request.method == "GET":
            place_id = url.path.rsplit("/", 1)[-1]
            route.fulfill(
                json=next(place for place in SAVED_PLACES if place["id"] == place_id),
                headers=headers,
            )
            return
        if url.path.endswith("/region-recommendations/snapshot"):
            assert request.method == "GET"
            query = parse_qs(url.query)
            self.recommendation_reads.append(query)
            route.fulfill(json={
                "places": [{
                    "id": "recommendation-1", "name": "추천 후보 1", "primaryType": "food",
                    "latitude": float(query["lat"][0]), "longitude": float(query["lng"][0]),
                }],
                "fetchedAt": "2026-12-02T00:00:00Z", "stale": False,
            }, headers=headers)
            return
        if url.path.endswith("/reverse-address"):
            route.fulfill(json={"address": None}, headers=headers)
            return
        route.fulfill(json=[], headers=headers)


def install_routes(page: Page, fixture: SelectionFixture) -> None:
    page.route("**/api/**", fixture.handle)
    page.route("https://tiles.openfreemap.org/styles/*", lambda route: route.fulfill(json={
        "version": 8, "sources": {}, "layers": [{"id": "background", "type": "background"}],
    }))
    page.route("https://tiles.openfreemap.org/backup_planet", lambda route: route.fulfill(json={
        "tilejson": "3.0.0", "tiles": [ORIGIN + "/qa/{z}/{x}/{y}.pbf"],
    }))
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))


def jump_to_test_region(page: Page) -> None:
    expect(page.locator(".maplibregl-canvas")).to_be_visible(timeout=20_000)
    expect(page.locator(".travel-map")).to_be_attached(timeout=20_000)
    page.evaluate("""() => {
      const element = document.querySelector('.travel-map');
      const canvas = document.querySelector('.maplibregl-canvas');
      const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
      for (let node = element[fiber]; node; node = node.return) {
        for (let hook = node.memoizedState; hook; hook = hook.next) {
          const map = hook.memoizedState?.current;
          if (map?.jumpTo && map?.queryRenderedFeatures && map.getCanvas() === canvas) {
            map.jumpTo({center: [127.0473, 37.5172], zoom: 13});
            return;
          }
        }
      }
      throw new Error('Map not available');
    }""")
    page.wait_for_timeout(1_200)


def canvas_click(page: Page, *, modifier: str | None = None) -> None:
    canvas = page.locator(".maplibregl-canvas")
    expect(canvas).to_be_visible(timeout=20_000)
    box = canvas.bounding_box()
    if modifier:
        page.keyboard.down(modifier)
    try:
        page.mouse.click(box["x"] + box["width"] / 2 + 100, box["y"] + box["height"] / 2)
    finally:
        if modifier:
            page.keyboard.up(modifier)
    page.wait_for_timeout(600)


def canvas_double_click(page: Page) -> None:
    canvas = page.locator(".maplibregl-canvas")
    expect(canvas).to_be_visible(timeout=20_000)
    box = canvas.bounding_box()
    page.mouse.dblclick(box["x"] + box["width"] / 2 + 100, box["y"] + box["height"] / 2)


def canvas_slow_double_click(page: Page) -> None:
    canvas = page.locator(".maplibregl-canvas")
    expect(canvas).to_be_visible(timeout=20_000)
    box = canvas.bounding_box()
    x = box["x"] + box["width"] / 2 + 100
    y = box["y"] + box["height"] / 2
    page.mouse.click(x, y)
    page.wait_for_timeout(350)
    page.mouse.move(x, y)
    page.mouse.down(click_count=2)
    page.mouse.up(click_count=2)


def map_zoom(page: Page) -> float:
    return page.evaluate("""() => {
      const element = document.querySelector('.travel-map');
      const canvas = document.querySelector('.maplibregl-canvas');
      const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
      for (let node = element[fiber]; node; node = node.return) {
        for (let hook = node.memoizedState; hook; hook = hook.next) {
          const map = hook.memoizedState?.current;
          if (map?.getZoom && map.getCanvas() === canvas) return map.getZoom();
        }
      }
      throw new Error('Map not available');
    }""")


def observe_saved_tab_transitions(page: Page) -> None:
    page.evaluate("""() => {
      const saved = [...document.querySelectorAll('button')]
        .find(element => element.textContent?.includes('저장한 장소'));
      if (!saved) throw new Error('Saved tab not available');
      window.__qaSavedTabTransitions = [];
      new MutationObserver(() => {
        window.__qaSavedTabTransitions.push(saved.getAttribute('aria-pressed'));
      }).observe(saved, {attributes: true, attributeFilter: ['aria-pressed']});
    }""")


def load_bounded_saved_list(page: Page, fixture: SelectionFixture) -> None:
    jump_to_test_region(page)
    run_area_search(page)
    saved_count(page, len(BOUNDED_SAVED_PLACES))
    assert "sw_lat" in fixture.place_reads[-1]


def expect_saved_list_pending_without_results(page: Page) -> None:
    saved_list = result_carousel(page)
    expect(saved_list).to_have_attribute("aria-busy", "true")
    expect(saved_list.get_by_role("status")).to_have_text("저장한 장소를 불러오는 중")
    expect(place_results(page)).to_have_count(0)
    expect(saved_list).not_to_contain_text("저장된 장소가 없습니다.")
    expect(saved_list).not_to_contain_text("이 행정구역에 조건에 맞는 저장 장소가 없습니다.")
    expect(page.get_by_label("장소 목록 페이지")).to_have_text("")


def saved_count(page: Page, count: int) -> None:
    expect(page.get_by_label("장소 목록 페이지")).to_contain_text(f"{count}곳")


def expect_saved_tab(page: Page) -> None:
    expect(page.get_by_role("button", name="저장한 장소")).to_have_attribute("aria-pressed", "true")


def expect_discover_tab(page: Page) -> None:
    expect(page.get_by_role("button", name="새 장소 찾기")).to_have_attribute("aria-pressed", "true")


def run_browser(test) -> None:
    fixture = SelectionFixture()
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        page = browser.new_page(viewport={"width": 1320, "height": 840})
        install_routes(page, fixture)
        page.goto(ORIGIN, wait_until="domcontentloaded")
        expect(page.locator(".maplibregl-canvas")).to_be_visible(timeout=20_000)
        test(page, fixture)
        browser.close()


def test_plain_click_scopes_saved_places_without_recommendations() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        expect_saved_tab(page)
        expect(place_results(page)).to_have_count(0)
        run_saved_search(page, SAVED_QUERY)
        saved_count(page, 10)
        jump_to_test_region(page)
        reads_before_selection = len(fixture.place_reads)
        canvas_click(page)

        expect_saved_tab(page)
        expect(page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))).to_be_visible(timeout=20_000)
        assert len(fixture.place_reads) == reads_before_selection, "Selecting a region ran saved search"
        run_saved_search(page, SAVED_QUERY)
        saved_count(page, 9)
        expect(result_carousel(page)).not_to_contain_text("부산 저장 10")
        assert fixture.recommendation_reads == []
        page.screenshot(path=SAVED_REGION_SCREENSHOT, full_page=True)

        # Filtering still respects normal pagination inside the horizontal carousel.
        expect(page.get_by_label("장소 목록 페이지")).to_contain_text("1 / 2")
        page.get_by_role("button", name="다음 페이지").click()
        expect(result_carousel(page)).to_contain_text("서울 저장 9")

        page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$")).click()
        expect(page.get_by_role("dialog")).to_be_visible()
        assert fixture.memo_binding_reads
        assert len(set(fixture.memo_binding_reads)) == 1
        page.get_by_role("button", name="Todo 메모 닫기").click()

        page.get_by_role("button", name="지역 선택 해제").click()
        saved_count(page, 10)

    run_browser(verify)


def test_tab_switch_fetches_recommendations_but_retains_region() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        run_saved_search(page, SAVED_QUERY)
        jump_to_test_region(page)
        canvas_click(page)
        expect_saved_tab(page)
        assert fixture.recommendation_reads == []

        page.get_by_role("button", name="새 장소 찾기").click()
        expect_discover_tab(page)
        expect(page.get_by_label("지역 추천 목록").get_by_text("추천 후보 1")).to_be_visible(timeout=20_000)
        assert len(fixture.recommendation_reads) == 1
        expect(page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))).to_be_visible()

        page.get_by_role("button", name="저장한 장소").click()
        expect_saved_tab(page)
        run_saved_search(page, SAVED_QUERY)
        saved_count(page, 9)
        expect(page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))).to_be_visible()
        assert len(fixture.recommendation_reads) == 1

    run_browser(verify)


def test_discovery_empty_map_double_click_only_zooms_and_next_plain_click_selects_saved_region() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        run_saved_search(page, SAVED_QUERY)
        jump_to_test_region(page)
        page.get_by_role("button", name="새 장소 찾기").click()
        expect_discover_tab(page)
        expect(page.get_by_label("지도 검색 결과")).to_be_visible()

        observe_saved_tab_transitions(page)
        zoom_before = map_zoom(page)
        place_read_count = len(fixture.place_reads)
        canvas_double_click(page)
        page.wait_for_timeout(700)

        assert map_zoom(page) > zoom_before
        expect_discover_tab(page)
        assert page.evaluate("window.__qaSavedTabTransitions") == []
        assert len(fixture.place_reads) == place_read_count

        zoom_before_slow_press = map_zoom(page)
        canvas_slow_double_click(page)
        page.wait_for_timeout(700)

        assert map_zoom(page) > zoom_before_slow_press
        expect_discover_tab(page)
        expect(page.get_by_label("지도 검색 결과")).to_be_visible()
        assert page.evaluate("window.__qaSavedTabTransitions") == []
        assert len(fixture.place_reads) == place_read_count

        canvas_click(page)
        expect_saved_tab(page)
        expect(page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))).to_be_visible(timeout=20_000)
        assert page.evaluate("window.__qaSavedTabTransitions") == ["true"]

    run_browser(verify)


def test_region_selection_hides_bounded_rows_while_broader_saved_list_is_pending() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        load_bounded_saved_list(page, fixture)
        fixture.hold_next_broad_read()

        canvas_click(page)
        expect_saved_list_pending_without_results(page)
        assert len(fixture.held_place_routes) == 1

        fixture.release_broad_read()
        saved_count(page, 9)
        expect(result_carousel(page)).not_to_contain_text("부산 저장 10")

    run_browser(verify)


def test_failed_broader_saved_list_read_shows_scoped_retry_for_same_scope() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        load_bounded_saved_list(page, fixture)
        fixture.fail_next_broad_read()
        reads_before_selection = len(fixture.place_reads)

        canvas_click(page)
        saved_list = result_carousel(page)
        expect(saved_list).to_have_attribute("aria-busy", "false")
        alert = saved_list.get_by_role("alert")
        expect(alert).to_contain_text("저장한 장소를 불러오지 못했습니다.")
        retry = alert.get_by_role("button", name="다시 시도")
        expect(retry).to_be_visible()
        expect(place_results(page)).to_have_count(0)
        expect(saved_list).not_to_contain_text("저장된 장소가 없습니다.")
        expect(saved_list).not_to_contain_text("이 행정구역에 조건에 맞는 저장 장소가 없습니다.")
        expect(page.get_by_label("장소 목록 페이지")).to_have_text("")
        assert len(fixture.place_reads) == reads_before_selection + 1
        failed_scope = fixture.place_reads[-1]

        retry.click()
        saved_count(page, 9)
        assert fixture.place_reads[-1] == failed_scope
        assert len(fixture.place_reads) == reads_before_selection + 2

    run_browser(verify)


def test_modifier_click_matches_plain_select_then_discover() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        run_saved_search(page, SAVED_QUERY)
        jump_to_test_region(page)
        canvas_click(page)
        page.get_by_role("button", name="새 장소 찾기").click()
        expect(page.get_by_label("지역 추천 목록").get_by_text("추천 후보 1")).to_be_visible(timeout=20_000)
        first_query = fixture.recommendation_reads[0]

        page.get_by_role("button", name="저장한 장소").click()
        page.get_by_role("button", name="지역 선택 해제").click()
        canvas_click(page, modifier="Meta")
        expect_discover_tab(page)
        expect(page.get_by_label("지역 추천 목록").get_by_text("추천 후보 1")).to_be_visible(timeout=20_000)
        assert len(fixture.recommendation_reads) == 2
        assert fixture.recommendation_reads[1] == first_query
        expect(page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))).to_be_visible()

    run_browser(verify)


def test_saved_marker_keeps_original_place_action() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        run_saved_search(page, SAVED_QUERY)
        jump_to_test_region(page)
        marker = page.locator('.travel-marker-shell[aria-label="서울 저장 1"]')
        expect(marker).to_be_visible(timeout=20_000)
        # The fixture deliberately keeps nine markers in one district; dispatch
        # the exact marker button's native event even if another marker overlaps.
        marker.evaluate("element => element.click()")
        expect(page.get_by_role("heading", name="서울 저장 1")).to_be_visible()
        assert fixture.recommendation_reads == []
        expect(page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))).to_have_count(0)

    run_browser(verify)


def test_selected_region_memo_remains_reachable_when_sidebar_is_collapsed() -> None:
    def verify(page: Page, fixture: SelectionFixture) -> None:
        run_saved_search(page, SAVED_QUERY)
        jump_to_test_region(page)
        canvas_click(page)
        memo = page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))
        expect(memo).to_be_visible(timeout=20_000)
        page.get_by_role("button", name="검색 결과 접기").click()

        # A selected administrative region owns its memo independently from the
        # saved/discovery list presentation and sidebar visibility.
        expect(memo).to_be_visible()
        memo.click()
        expect(page.get_by_role("dialog")).to_be_visible()
        assert fixture.memo_binding_reads

    run_browser(verify)


if __name__ == "__main__":
    test_plain_click_scopes_saved_places_without_recommendations()
    test_tab_switch_fetches_recommendations_but_retains_region()
    test_discovery_empty_map_double_click_only_zooms_and_next_plain_click_selects_saved_region()
    test_region_selection_hides_bounded_rows_while_broader_saved_list_is_pending()
    test_failed_broader_saved_list_read_shows_scoped_retry_for_same_scope()
    test_modifier_click_matches_plain_select_then_discover()
    test_saved_marker_keeps_original_place_action()
    test_selected_region_memo_remains_reachable_when_sidebar_is_collapsed()
    print("Passed: selection gestures, saved scope loading and retry, tab transitions, markers, and collapsed memo access")
