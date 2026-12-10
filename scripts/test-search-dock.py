"""Focused browser regressions for the Travel search dock and map filters.

All service and tile traffic is fulfilled in memory. The suite covers the
collapsed initial dock, explicit saved/discovery searches, horizontal scroll
navigation, marker/result filtering, regional discoveries, and friend-owned
place selection.
"""

from dataclasses import dataclass, field
import os
from urllib.parse import urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright

from map_qa_browser import launch_map_browser
from map_qa_intents import place_results, result_carousel, run_saved_search


ORIGIN = os.environ.get("TRAVEL_QA_ORIGIN", "http://localhost:3043")
SCREENSHOT_DIR = os.environ.get("TRAVEL_QA_SCREENSHOT_DIR")
VIEWPORT = {"width": 1280, "height": 820}


def saved_place(index: int) -> dict:
    coffee = index > 8
    friend_owned = index % 3 == 0
    return {
        "id": f"dock-{index}",
        "category": "coffee" if coffee else "food",
        "expectation": "confident" if coffee else "ordinary",
        "name": f"{'친구 카페' if friend_owned else '내 장소'} {index}",
        "latitude": 37.5665 + index * 0.0004,
        "longitude": 126.978 + index * 0.0004,
        "address": "서울 중구",
        "description": "",
        "openingHours": "",
        "specialNotes": "",
        "photoMediaIds": [],
        "photoUrls": [],
        "externalPhotoUrls": [],
        "tags": [],
        "visibility": "public",
        "ownerAccountId": "friend-1" if friend_owned else "qa",
        "isOwner": not friend_owned,
        "canEdit": not friend_owned,
        "reviews": ([{"id": f"review-{index}"}] if coffee else []),
        "reviewCount": 1 if coffee else 0,
        "deletedAt": None,
        "createdAt": "2026-12-11T00:00:00Z",
        "updatedAt": "2026-12-11T00:00:00Z",
    }


SAVED_PLACES = [saved_place(index) for index in range(1, 13)]
DISCOVERIES = [
    {"id": "discover-food", "name": "발견 식당", "primaryType": "restaurant", "address": "서울", "latitude": 37.5665, "longitude": 126.978},
    {"id": "discover-coffee", "name": "발견 카페", "primaryType": "cafe", "areaName": "서울", "latitude": 37.5668, "longitude": 126.9783},
    {"id": "discover-stay", "name": "발견 숙소", "primaryType": "hotel", "address": "서울", "latitude": 37.5671, "longitude": 126.9786},
]


@dataclass
class DockFixture:
    place_reads: list[str] = field(default_factory=list)
    discovery_reads: list[str] = field(default_factory=list)

    @staticmethod
    def headers() -> dict[str, str]:
        return {"Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Credentials": "true"}

    def api(self, route: Route) -> None:
        request = route.request
        url = urlsplit(request.url)
        headers = self.headers()
        if url.path.endswith("/session/me"):
            route.fulfill(json={"id": "qa", "name": "QA", "permission": "user"}, headers=headers)
        elif url.path.endswith("/friends/requests/incoming") or url.path.endswith("/friends/requests/outgoing"):
            route.fulfill(json=[], headers=headers)
        elif url.path.endswith("/friends"):
            route.fulfill(json=[{"friend": {"accountId": "friend-1", "loginId": "friend", "displayName": "여행 친구"}}], headers=headers)
        elif url.path.endswith("/places/discover"):
            self.discovery_reads.append(request.url)
            route.fulfill(json=DISCOVERIES, headers=headers)
        elif url.path.endswith("/region-recommendations/snapshot"):
            route.fulfill(json={"places": DISCOVERIES, "fetchedAt": "2026-12-11T00:00:00Z", "stale": False}, headers=headers)
        elif url.path.endswith("/reverse-address"):
            route.fulfill(json={"address": None}, headers=headers)
        elif url.path.endswith("/places"):
            self.place_reads.append(request.url)
            route.fulfill(json=SAVED_PLACES, headers=headers)
        elif "/places/dock-" in url.path:
            place_id = url.path.rsplit("/", 1)[-1]
            route.fulfill(json=next(place for place in SAVED_PLACES if place["id"] == place_id), headers=headers)
        else:
            route.fulfill(json=[], headers=headers)


def open_page(page: Page, fixture: DockFixture) -> None:
    page.route("**/api/**", fixture.api)
    page.route("https://tiles.openfreemap.org/styles/*", lambda route: route.fulfill(json={
        "version": 8, "sources": {}, "layers": [{"id": "background", "type": "background"}],
    }))
    page.route("https://tiles.openfreemap.org/backup_planet", lambda route: route.fulfill(json={
        "tilejson": "3.0.0", "tiles": [ORIGIN + "/qa/{z}/{x}/{y}.pbf"],
    }))
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))
    page.goto(ORIGIN, wait_until="domcontentloaded")
    expect(page.locator(".maplibregl-canvas")).to_be_visible(timeout=20_000)


def run_browser(test) -> None:
    fixture = DockFixture()
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        page = browser.new_page(viewport=VIEWPORT, reduced_motion="reduce")
        open_page(page, fixture)
        test(page, fixture)
        browser.close()


def open_filters(page: Page) -> None:
    expect(page.get_by_label("지도 장소 필터")).to_be_visible()


def test_saved_search_opens_scrollable_results_only_on_submit() -> None:
    def verify(page: Page, fixture: DockFixture) -> None:
        expect(page.get_by_label("장소 검색", exact=True)).to_be_visible()
        expect(place_results(page)).to_have_count(0)
        expect(page.locator("button.travel-marker-shell")).to_have_count(len(SAVED_PLACES), timeout=20_000)
        if SCREENSHOT_DIR:
            os.makedirs(SCREENSHOT_DIR, exist_ok=True)
            page.screenshot(path=f"{SCREENSHOT_DIR}/dock-initial-1280.png", full_page=True)

        run_saved_search(page)
        carousel = result_carousel(page)
        expect(carousel).to_be_visible(timeout=20_000)
        expect(place_results(page)).to_have_count(8)
        assert len(fixture.place_reads) >= 2
        assert "sw_lat=" in fixture.place_reads[-1]

        next_button = page.get_by_role("button", name="다음 장소 보기")
        expect(next_button).to_be_enabled()
        before = carousel.evaluate("element => element.scrollLeft")
        next_button.click()
        for _ in range(20):
            if carousel.evaluate("element => element.scrollLeft") > before:
                break
            page.wait_for_timeout(100)
        assert carousel.evaluate("element => element.scrollLeft") > before
        if SCREENSHOT_DIR:
            page.screenshot(path=f"{SCREENSHOT_DIR}/dock-results-1280.png", full_page=True)

    run_browser(verify)


def test_saved_filters_narrow_carousel_and_map_markers() -> None:
    def verify(page: Page, _fixture: DockFixture) -> None:
        run_saved_search(page)
        expect(place_results(page)).to_have_count(8, timeout=20_000)
        open_filters(page)
        page.get_by_label("카테고리 필터").select_option("coffee")
        expect(place_results(page)).to_have_count(4)
        expect(page.locator("button.travel-marker-shell")).to_have_count(4)

        bookmark = page.locator(".travel-map-filter-toggle")
        expect(bookmark).to_have_attribute("aria-label", "북마크만 보기")
        bookmark.click()
        page.get_by_label("방문 여부 필터").select_option("visited")
        expect(place_results(page)).to_have_count(4)
        expect(page.get_by_label("카테고리 필터")).to_have_value("coffee")
        expect(bookmark).to_have_attribute("aria-pressed", "true")
        expect(bookmark).to_have_attribute("aria-label", "북마크 필터 해제")
        expect(page.get_by_label("방문 여부 필터")).to_have_value("visited")
        expect(page.get_by_role("button", name="필터 초기화")).to_be_visible()

        page.get_by_role("button", name="필터 초기화").click()
        expect(place_results(page)).to_have_count(8)
        expect(page.locator("button.travel-marker-shell")).to_have_count(len(SAVED_PLACES))

    run_browser(verify)


def test_discovery_and_region_filters_share_category_behavior() -> None:
    def verify(page: Page, fixture: DockFixture) -> None:
        page.get_by_role("button", name="북마크만 보기").click()
        page.get_by_label("방문 여부 필터").select_option("visited")
        expect(page.locator("button.travel-marker-shell")).to_have_count(4)
        page.get_by_role("button", name="새 장소 찾기").click()
        expect(page.locator(".travel-map-filter-toggle")).to_have_count(0)
        expect(page.get_by_label("방문 여부 필터")).to_have_count(0)
        expect(page.locator("button.travel-marker-shell")).to_have_count(len(SAVED_PLACES))
        search = page.get_by_role("textbox", name="지도 장소 검색")
        search.fill("서울")
        search.press("Enter")
        expect(place_results(page)).to_have_count(len(DISCOVERIES), timeout=20_000)
        assert len(fixture.discovery_reads) == 1

        open_filters(page)
        page.get_by_label("카테고리 필터").select_option("coffee")
        expect(place_results(page)).to_have_count(1)
        expect(result_carousel(page)).to_contain_text("발견 카페")
        expect(result_carousel(page)).not_to_contain_text("발견 식당")

        page.get_by_role("button", name="지도에서 추천 지역 선택").click()
        page.locator(".maplibregl-canvas").press("Enter")
        expect(page.locator("button.travel-region-marker")).to_have_count(1, timeout=20_000)
        expect(result_carousel(page)).to_contain_text("발견 카페")

    run_browser(verify)


def test_friend_place_selection_opens_owner_filtered_carousel() -> None:
    def verify(page: Page, _fixture: DockFixture) -> None:
        page.get_by_role("button", name="친구 열기").click()
        dialog = page.get_by_role("dialog", name="친구 관리")
        expect(dialog).to_be_visible()
        dialog.get_by_role("button", name="여행 친구의 장소").click()

        carousel = result_carousel(page)
        expect(carousel).to_be_visible(timeout=20_000)
        expected = [place for place in SAVED_PLACES if place["ownerAccountId"] == "friend-1"]
        expect(place_results(page)).to_have_count(len(expected))
        expect(page.get_by_role("button", name="친구 필터 해제")).to_contain_text("여행 친구")
        expect(page.locator("button.travel-marker-shell")).to_have_count(len(expected))

    run_browser(verify)


def test_mobile_filter_and_dock_surfaces_fit_at_390px() -> None:
    fixture = DockFixture()
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
        open_page(page, fixture)
        reads_before = len(fixture.place_reads)
        page.get_by_role("textbox", name="저장한 장소 검색").focus()
        expect(place_results(page)).to_have_count(8, timeout=20_000)
        assert len(fixture.place_reads) == reads_before
        for surface in (page.get_by_label("지도 장소 필터"), page.locator(".travel-search-dock__surface")):
            box = surface.bounding_box()
            assert box["x"] >= 0
            assert box["x"] + box["width"] <= 391, box
        expect(page.get_by_label("카테고리 필터")).to_be_visible()
        expect(page.get_by_role("button", name="북마크만 보기")).to_be_visible()
        expect(page.get_by_label("방문 여부 필터")).to_be_visible()
        track = result_carousel(page)
        orientation = track.evaluate("""element => ({
          overflowY: getComputedStyle(element).overflowY,
          tops: [...element.querySelectorAll('.travel-result-card')].map(card => Math.round(card.getBoundingClientRect().top)),
        })""")
        assert orientation["overflowY"] in ("auto", "scroll")
        assert len(set(orientation["tops"])) == 8
        if SCREENSHOT_DIR:
            os.makedirs(SCREENSHOT_DIR, exist_ok=True)
            page.screenshot(path=f"{SCREENSHOT_DIR}/dock-results-390.png", full_page=True)
        browser.close()


if __name__ == "__main__":
    test_saved_search_opens_scrollable_results_only_on_submit()
    test_saved_filters_narrow_carousel_and_map_markers()
    test_discovery_and_region_filters_share_category_behavior()
    test_friend_place_selection_opens_owner_filtered_carousel()
    test_mobile_filter_and_dock_surfaces_fit_at_390px()
    print("Passed: search dock, horizontal navigation, map filters, discoveries, owner carousel, and 390px fit")
