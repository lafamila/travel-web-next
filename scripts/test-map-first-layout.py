"""Screen-layout regressions for the map-first Travel workspace.

All API and map-style traffic is fulfilled in memory. The checks intentionally
use viewport geometry and accessible commands instead of screenshot pixels.
"""

from dataclasses import dataclass, field
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright

from map_qa_browser import launch_map_browser
from map_qa_intents import edit_open_place, enter_region_search, place_results, result_carousel, run_saved_search


ORIGIN = "http://localhost:3043"
VIEWPORT = {"width": 1440, "height": 900}
MOBILE_VIEWPORT = {"width": 390, "height": 844}
MOBILE_LOCATION = {"latitude": 35.1796, "longitude": 129.0756}
MEMO_BINDING = re.compile(r"^/api/regions/([^/]+)/todo-memo/binding$")
MAP_BOARD_SOURCE = (Path(__file__).parents[1] / "src/app/_components/TravelMapBoard.tsx").read_text()
assert "standard: 'https://tiles.openfreemap.org/styles/dark'" in MAP_BOARD_SOURCE


def place(index: int) -> dict:
    return {
        "id": f"layout-{index}", "name": f"레이아웃 장소 {index}",
        "category": "coffee", "expectation": "confident" if index == 1 else "ordinary",
        "latitude": 37.5665 + index * 0.001, "longitude": 126.978 + index * 0.001,
        "address": "서울", "description": "", "openingHours": "", "specialNotes": "",
        "visibility": "public", "ownerAccountId": "qa", "isOwner": True, "canEdit": True,
        "photoMediaIds": [], "photoUrls": [], "externalPhotoUrls": [], "tags": [],
        "reviews": [], "reviewCount": 0, "deletedAt": None,
        "createdAt": "2026-12-11T00:00:00Z", "updatedAt": "2026-12-11T00:00:00Z",
    }


PLACES = [place(index) for index in range(1, 7)]
DISCOVERED_PLACES = [{
    "id": f"unregistered-{index}", "name": f"미등록 검색 장소 {index}",
    "primaryType": "coffee", "areaName": "부산", "address": "부산 중구 테스트로",
    "openingHours": "매일 09:00-18:00",
    "coverImageUrl": f"https://images.example.test/unregistered-{index}.jpg",
    "latitude": 35.1796 + index * 0.001, "longitude": 129.0756 + index * 0.001,
} for index in range(1, 7)]


@dataclass
class LayoutFixture:
    style_reads: list[str] = field(default_factory=list)
    memo_regions: list[str] = field(default_factory=list)
    place_writes: list[dict] = field(default_factory=list)
    created_places: list[dict] = field(default_factory=list)
    held_create_routes: list[Route] = field(default_factory=list)
    hold_next_create: bool = False
    fail_next_create: bool = False

    def hold_create(self) -> None:
        self.hold_next_create = True

    def fail_create(self) -> None:
        self.fail_next_create = True

    def created_place(self, payload: dict) -> dict:
        created = {
            **place(90 + len(self.created_places)),
            **payload,
            "id": f"saved-mobile-{len(self.created_places) + 1}",
            "ownerAccountId": "qa", "isOwner": True, "canEdit": True,
        }
        self.created_places.append(created)
        return created

    def release_create(self) -> None:
        assert len(self.held_create_routes) == 1
        route = self.held_create_routes.pop()
        route.fulfill(json=self.created_place(route.request.post_data_json), headers=self.headers())

    @staticmethod
    def headers() -> dict[str, str]:
        return {"Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Credentials": "true"}

    def api(self, route: Route) -> None:
        request = route.request
        url = urlsplit(request.url)
        headers = self.headers()
        if url.path.startswith("/api/places") and request.method != "GET":
            write = {
                "method": request.method,
                "path": url.path,
                "body": request.post_data_json if request.post_data else None,
            }
            self.place_writes.append(write)
            if url.path == "/api/places" and request.method == "POST":
                if self.fail_next_create:
                    self.fail_next_create = False
                    route.fulfill(status=500, json={"message": "fixture create failed"}, headers=headers)
                    return
                if self.hold_next_create:
                    self.hold_next_create = False
                    self.held_create_routes.append(route)
                    return
                route.fulfill(json=self.created_place(write["body"]), headers=headers)
                return
            route.fulfill(json=place(99), headers=headers)
            return
        memo_match = MEMO_BINDING.fullmatch(url.path)
        if memo_match:
            self.memo_regions.append(unquote(memo_match.group(1)))
            route.fulfill(json={"connected": False}, headers=headers)
        elif url.path.endswith("/session/me"):
            route.fulfill(json={"id": "qa", "name": "QA", "permission": "superadmin"}, headers=headers)
        elif url.path.endswith("/places/region-recommendations/snapshot"):
            route.fulfill(json={
                "places": [{
                    "id": "layout-recommendation", "name": "지역 추천 장소", "primaryType": "coffee",
                    "latitude": 37.5665, "longitude": 126.978,
                }],
                "fetchedAt": "2026-12-11T00:00:00Z", "stale": False,
            }, headers=headers)
        elif url.path.endswith("/places/discover"):
            route.fulfill(json=DISCOVERED_PLACES, headers=headers)
        elif url.path == "/api/places":
            assert request.method == "GET", self.place_writes
            route.fulfill(json=[*PLACES, *self.created_places], headers=headers)
        elif url.path.endswith("/reverse-address"):
            route.fulfill(json={"address": None}, headers=headers)
        elif url.path.startswith("/api/places/"):
            place_id = url.path.rsplit("/", 1)[-1]
            route.fulfill(json=next(
                item for item in [*PLACES, *self.created_places] if item["id"] == place_id
            ), headers=headers)
        else:
            route.fulfill(json=[], headers=headers)

    def style(self, route: Route) -> None:
        self.style_reads.append(route.request.url)
        route.fulfill(json={
            "version": 8, "sources": {}, "layers": [{"id": "background", "type": "background"}],
        })


def open_page(page: Page, fixture: LayoutFixture, path: str = "/") -> None:
    page.route("**/api/**", fixture.api)
    page.route("https://tiles.openfreemap.org/styles/*", fixture.style)
    page.route("https://tiles.openfreemap.org/backup_planet", lambda route: route.fulfill(json={
        "tilejson": "3.0.0", "tiles": [ORIGIN + "/qa/{z}/{x}/{y}.pbf"],
    }))
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))
    page.goto(ORIGIN + path, wait_until="domcontentloaded")


def run_browser(test) -> None:
    fixture = LayoutFixture()
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        page = browser.new_page(viewport=VIEWPORT, reduced_motion="reduce")
        open_page(page, fixture)
        test(page, fixture)
        browser.close()


def run_mobile_browser(test) -> None:
    fixture = LayoutFixture()
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        context = browser.new_context(
            viewport=MOBILE_VIEWPORT,
            geolocation=MOBILE_LOCATION,
            permissions=["geolocation"],
            reduced_motion="reduce",
        )
        page = context.new_page()
        open_page(page, fixture)
        test(page, fixture)
        browser.close()


def map_view(page: Page) -> dict:
    return page.evaluate("""() => {
      const element = document.querySelector('.travel-map');
      const canvas = document.querySelector('.maplibregl-canvas');
      const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
      for (let node = element[fiber]; node; node = node.return) {
        for (let hook = node.memoizedState; hook; hook = hook.next) {
          const map = hook.memoizedState?.current;
          if (map?.getCenter && map.getCanvas() === canvas) {
            const center = map.getCenter();
            return {latitude: center.lat, longitude: center.lng, zoom: map.getZoom()};
          }
        }
      }
      throw new Error('Map not available');
    }""")


def open_first_mobile_candidate(page: Page) -> None:
    page.get_by_role("button", name="새 장소 찾기").click()
    field = page.get_by_role("textbox", name="지도 장소 검색")
    field.focus()
    field.fill("미등록")
    field.press("Enter")
    expect(place_results(page)).to_have_count(len(DISCOVERED_PLACES), timeout=20_000)
    place_results(page).first.click()
    expect(page.get_by_role("complementary", name="장소 상세", exact=True)).to_be_visible()


def test_map_fills_viewport_and_remote_owns_top_left() -> None:
    def verify(page: Page, fixture: LayoutFixture) -> None:
        map_pane = page.get_by_label("여행 지도")
        remote = page.get_by_role("navigation", name="지도 리모컨")
        expect(map_pane).to_be_visible(timeout=20_000)
        expect(remote).to_be_visible()
        map_box = map_pane.bounding_box()
        remote_box = remote.bounding_box()
        assert map_box["x"] <= 1 and map_box["y"] <= 1
        assert abs(map_box["width"] - VIEWPORT["width"]) <= 2
        assert abs(map_box["height"] - VIEWPORT["height"]) <= 2
        assert remote_box["x"] < 32 and remote_box["y"] < 32
        for name in ("현재 위치", "지도 확대", "지도 축소", "지도에서 위치 선택",
                     "지도에서 추천 지역 선택", "친구 열기", "지도 옵션"):
            expect(remote.get_by_role("button", name=name)).to_be_visible()

    run_browser(verify)


def test_map_options_expose_secondary_commands() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        page.get_by_role("button", name="지도 옵션").click()
        options = page.get_by_role("group", name="지도 옵션")
        for name in ("이 지역 검색", "행정 경계", "공항 표시", "장소 마커 종류 표시",
                     "대체 지도", "삭제된 장소", "로그아웃"):
            expect(options.get_by_role("button", name=name)).to_be_visible()

    run_browser(verify)


def test_saved_results_wait_for_explicit_search_and_use_horizontal_carousel() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        expect(place_results(page)).to_have_count(0)
        expect(page.locator("button.travel-marker-shell")).to_have_count(0)
        run_saved_search(page)
        carousel = result_carousel(page)
        expect(carousel).to_be_visible(timeout=20_000)
        expect(place_results(page)).to_have_count(len(PLACES))
        orientation = carousel.evaluate("""element => ({
          overflowX: getComputedStyle(element).overflowX,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          tops: [...element.querySelectorAll('[data-place-result], .travel-result-card')]
            .map(item => Math.round(item.getBoundingClientRect().top)),
        })""")
        assert orientation["overflowX"] in ("auto", "scroll")
        assert len(set(orientation["tops"])) == 1, orientation

    run_browser(verify)


def test_search_and_carousel_center_in_space_left_of_place_drawer() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        run_saved_search(page)
        expect(place_results(page)).to_have_count(len(PLACES), timeout=20_000)
        # This case measures the post-selection layout; dispatch directly so an
        # asynchronous geolocation camera update cannot invalidate pointer hit-testing.
        place_results(page).first.evaluate("element => element.click()")
        drawer = page.get_by_role("complementary", name="장소 상세", exact=True)
        expect(drawer).to_be_visible()
        expect(page.get_by_role("button", name=re.compile(r"^(?:장소 )?수정$"))).to_be_visible()
        drawer_box = drawer.bounding_box()
        remote_box = page.get_by_role("navigation", name="지도 리모컨").bounding_box()
        workspace_state = page.locator(".travel-workspace").evaluate("""element => ({
          className: element.className,
          freeEnd: getComputedStyle(element).getPropertyValue('--travel-free-end'),
        })""")
        available_start = remote_box["x"] + remote_box["width"]
        available_center = (available_start + drawer_box["x"]) / 2
        for surface in (page.locator(".travel-search-dock"), result_carousel(page)):
            expect(surface).to_be_visible()
            box = surface.bounding_box()
            assert box["x"] >= available_start and box["x"] + box["width"] <= drawer_box["x"] + 1, (
                surface.get_attribute("class"), box, remote_box, drawer_box, workspace_state,
            )
            assert abs(box["x"] + box["width"] / 2 - available_center) <= 18, (box, drawer_box)
        edit_open_place(page)
        expect(page.get_by_label("장소명", exact=True)).to_have_value(PLACES[0]["name"])

    run_browser(verify)


def test_desktop_bookmark_filter_is_icon_only_and_filters_saved_places() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        run_saved_search(page, "레이아웃")
        expect(place_results(page)).to_have_count(len(PLACES), timeout=20_000)
        expect(page.get_by_label("기대도 필터")).to_have_count(0)
        bookmark = page.get_by_role("button", name="북마크만 보기")
        expect(bookmark).to_be_visible()
        expect(bookmark).to_have_attribute("aria-pressed", "false")
        assert bookmark.inner_text().strip() == ""
        bookmark.click()
        bookmark = page.get_by_role("button", name="북마크 필터 해제")
        expect(bookmark).to_have_attribute("aria-pressed", "true")
        expect(place_results(page)).to_have_count(1)
        expect(place_results(page).first).to_contain_text(PLACES[0]["name"])

    run_browser(verify)


def test_desktop_place_bookmark_control_replaces_expectation_labels() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        run_saved_search(page, "레이아웃")
        place_results(page).first.click()
        edit_open_place(page)
        bookmark = page.get_by_role("button", name="북마크", exact=True)
        expect(bookmark).to_be_visible()
        expect(bookmark).to_have_attribute("aria-pressed", "true")
        assert bookmark.inner_text().strip() == ""
        expect(page.get_by_text("평범", exact=True)).to_have_count(0)
        expect(page.get_by_text("확신", exact=True)).to_have_count(0)
        bookmark.click()
        expect(bookmark).to_have_attribute("aria-pressed", "false")

    run_browser(verify)


def test_mobile_location_updates_preserve_zoom_until_explicit_locate() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        expect(page.locator(".maplibregl-canvas")).to_be_visible(timeout=20_000)
        page.wait_for_function("""([latitude, longitude]) => {
          const element = document.querySelector('.travel-map');
          const canvas = document.querySelector('.maplibregl-canvas');
          if (!element || !canvas) return false;
          const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
          for (let node = element[fiber]; node; node = node.return) {
            for (let hook = node.memoizedState; hook; hook = hook.next) {
              const map = hook.memoizedState?.current;
              if (map?.getCenter && map.getCanvas() === canvas) {
                const center = map.getCenter();
                return Math.abs(map.getZoom() - 14) < 0.2
                  && Math.abs(center.lat - latitude) < 0.01
                  && Math.abs(center.lng - longitude) < 0.01;
              }
            }
          }
          return false;
        }""", arg=[MOBILE_LOCATION["latitude"], MOBILE_LOCATION["longitude"]], timeout=20_000)
        expect(page.locator(".maplibregl-user-location-dot")).to_be_visible()

        page.get_by_role("button", name="지도 확대").click()
        page.wait_for_timeout(300)
        manual_zoom = map_view(page)["zoom"]
        assert abs(manual_zoom - 15) < 0.2, manual_zoom

        locations = [
            {"latitude": 35.1812, "longitude": 129.0781},
            {"latitude": 35.1834, "longitude": 129.0817},
        ]
        for location in locations:
            page.context.set_geolocation(location)
            page.wait_for_function("""([latitude, longitude, zoom]) => {
              const element = document.querySelector('.travel-map');
              const canvas = document.querySelector('.maplibregl-canvas');
              const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
              for (let node = element[fiber]; node; node = node.return) {
                for (let hook = node.memoizedState; hook; hook = hook.next) {
                  const map = hook.memoizedState?.current;
                  if (map?.getCenter && map.getCanvas() === canvas) {
                    const center = map.getCenter();
                    return Math.abs(map.getZoom() - zoom) < 0.2
                      && Math.abs(center.lat - latitude) < 0.01
                      && Math.abs(center.lng - longitude) < 0.01;
                  }
                }
              }
              return false;
            }""", arg=[location["latitude"], location["longitude"], manual_zoom], timeout=20_000)

        page.get_by_role("button", name="현재 위치").click()
        page.wait_for_function("""() => {
          const element = document.querySelector('.travel-map');
          const canvas = document.querySelector('.maplibregl-canvas');
          const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
          for (let node = element[fiber]; node; node = node.return) {
            for (let hook = node.memoizedState; hook; hook = hook.next) {
              const map = hook.memoizedState?.current;
              if (map?.getZoom && map.getCanvas() === canvas) return Math.abs(map.getZoom() - 14) < 0.2;
            }
          }
          return false;
        }""", timeout=20_000)
        view = map_view(page)
        assert abs(view["latitude"] - locations[-1]["latitude"]) < 0.01, view
        assert abs(view["longitude"] - locations[-1]["longitude"]) < 0.01, view
        expect(page.locator(".maplibregl-user-location-dot")).to_be_visible()

        post_locate = {"latitude": 35.1851, "longitude": 129.0842}
        page.context.set_geolocation(post_locate)
        page.wait_for_function("""([latitude, longitude]) => {
          const element = document.querySelector('.travel-map');
          const canvas = document.querySelector('.maplibregl-canvas');
          const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
          for (let node = element[fiber]; node; node = node.return) {
            for (let hook = node.memoizedState; hook; hook = hook.next) {
              const map = hook.memoizedState?.current;
              if (map?.getCenter && map.getCanvas() === canvas) {
                const center = map.getCenter();
                return Math.abs(map.getZoom() - 14) < 0.2
                  && Math.abs(center.lat - latitude) < 0.01
                  && Math.abs(center.lng - longitude) < 0.01;
              }
            }
          }
          return false;
        }""", arg=[post_locate["latitude"], post_locate["longitude"]], timeout=20_000)
        expect(page.locator(".maplibregl-user-location-dot")).to_be_visible()

    run_mobile_browser(verify)


def test_mobile_search_focus_uses_bottom_half_vertical_results() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        field = page.get_by_role("textbox", name="저장한 장소 검색")
        field.focus()
        expect(field).to_be_focused()
        page.keyboard.type("레이아웃")
        field.press("Enter")
        expect(place_results(page)).to_have_count(len(PLACES), timeout=20_000)
        dock = page.get_by_label("장소 검색", exact=True)
        track = result_carousel(page)
        dock_box = dock.bounding_box()
        field_box = field.bounding_box()
        track_box = track.bounding_box()
        assert abs(dock_box["y"] - MOBILE_VIEWPORT["height"] / 2) <= 32, dock_box
        assert dock_box["y"] + dock_box["height"] <= MOBILE_VIEWPORT["height"] + 1
        assert field_box["y"] < track_box["y"]
        cards = place_results(page).evaluate_all("""items => items.map(item => {
          const box = item.getBoundingClientRect();
          return {x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width)};
        })""")
        assert len({card["x"] for card in cards}) == 1, cards
        assert cards == sorted(cards, key=lambda card: card["y"]), cards
        assert all(card["width"] >= track_box["width"] - 4 for card in cards), cards

    run_mobile_browser(verify)


def test_mobile_place_back_restores_query_and_result_scroll() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        field = page.get_by_role("textbox", name="저장한 장소 검색")
        field.focus()
        field.fill("레이아웃")
        field.press("Enter")
        expect(place_results(page)).to_have_count(len(PLACES), timeout=20_000)
        track = result_carousel(page)
        track.evaluate("element => { element.scrollTop = 96; }")
        scroll_before = track.evaluate("element => element.scrollTop")
        assert scroll_before > 0
        place_results(page).nth(3).click()
        drawer = page.get_by_role("complementary", name="장소 상세", exact=True)
        expect(drawer).to_be_visible()
        drawer_box = drawer.bounding_box()
        assert abs(drawer_box["y"] - MOBILE_VIEWPORT["height"] / 2) <= 32, drawer_box
        expect(page.get_by_label("장소 검색", exact=True)).not_to_be_visible()
        page.get_by_role("button", name="장소 상세 뒤로").click()
        expect(drawer).to_have_count(0)
        expect(field).to_have_value("레이아웃")
        expect(result_carousel(page)).to_be_visible()
        assert result_carousel(page).evaluate("element => element.scrollTop") >= scroll_before - 2

    run_mobile_browser(verify)


def test_mobile_unregistered_discovery_requires_explicit_save_and_posts_once() -> None:
    def verify(page: Page, fixture: LayoutFixture) -> None:
        open_first_mobile_candidate(page)
        expect(page.get_by_role("complementary", name="새 장소", exact=True)).to_have_count(0)
        expect(page.get_by_label("장소명", exact=True)).to_have_count(0)
        assert fixture.place_writes == []
        expect(page.get_by_role("button", name="지도에서 위치 선택")).to_have_count(0)

        visibility = page.get_by_role("button", name="친구에게 공개")
        expect(visibility).to_have_attribute("aria-pressed", "true")
        visibility.click()
        expect(visibility).to_have_attribute("aria-pressed", "false")
        expect(visibility).to_contain_text("비공개")

        fixture.hold_create()
        save = page.get_by_role("button", name="장소 저장", exact=True)
        expect(save).to_be_visible()
        save.evaluate("element => { element.click(); element.click(); }")
        expect(save).to_be_disabled()
        assert len(fixture.held_create_routes) == 1
        assert len(fixture.place_writes) == 1
        write = fixture.place_writes[0]
        expected = DISCOVERED_PLACES[0]
        assert write["method"] == "POST" and write["path"] == "/api/places"
        payload = write["body"]
        assert payload["name"] == expected["name"]
        assert payload["category"] == "coffee"
        assert payload["expectation"] == "ordinary"
        assert payload["visibility"] == "private"
        assert payload["address"] == expected["address"]
        assert payload["openingHours"] == expected["openingHours"]
        assert abs(payload["latitude"] - expected["latitude"]) < 1e-9
        assert abs(payload["longitude"] - expected["longitude"]) < 1e-9
        assert payload["coverImageUrl"] == expected["coverImageUrl"]
        assert expected["coverImageUrl"] in payload["photoUrls"]

        fixture.release_create()
        expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible(timeout=20_000)
        expect(page.get_by_role("button", name="장소 저장", exact=True)).to_have_count(0)
        expect(page.get_by_role("heading", name=expected["name"], exact=True)).to_be_visible()
        assert len(fixture.place_writes) == 1

        page.get_by_role("button", name="장소 상세 뒤로").click()
        expect(place_results(page)).to_have_count(len(DISCOVERED_PLACES))
        place_results(page).first.click()
        expect(page.get_by_role("heading", name=expected["name"], exact=True)).to_be_visible(timeout=20_000)
        expect(page.get_by_role("button", name="장소 저장", exact=True)).to_have_count(0)
        expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible()
        assert len(fixture.place_writes) == 1

    run_mobile_browser(verify)


def test_mobile_candidate_save_failure_can_retry_once() -> None:
    def verify(page: Page, fixture: LayoutFixture) -> None:
        fixture.fail_create()
        open_first_mobile_candidate(page)
        save = page.get_by_role("button", name="장소 저장", exact=True)
        save.click()
        expect(page.get_by_role("alert")).to_be_visible()
        expect(save).to_be_enabled()
        assert len(fixture.place_writes) == 1

        save.click()
        expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible(timeout=20_000)
        assert len(fixture.place_writes) == 2

    run_mobile_browser(verify)


def test_region_remote_shows_only_name_clear_and_memo_commands() -> None:
    def verify(page: Page, fixture: LayoutFixture) -> None:
        enter_region_search(page)
        region = page.locator(".map-region-name")
        expect(region).to_be_visible(timeout=20_000)
        expect(region.locator("strong")).not_to_be_empty()
        assert "지역 추천" not in region.inner_text()
        assert "저장한 장소" not in region.inner_text()
        expect(region.get_by_role("button", name="지역 선택 해제")).to_be_visible()
        memo = page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))
        expect(memo).to_be_visible()
        memo.click()
        expect(page.get_by_role("dialog")).to_be_visible()
        assert fixture.memo_regions

    run_browser(verify)


def test_friends_open_as_centered_modal() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        page.get_by_role("button", name="친구 열기").click()
        dialog = page.get_by_role("dialog", name="친구 관리")
        expect(dialog).to_be_visible()
        box = dialog.bounding_box()
        assert box["x"] > 40 and box["y"] > 40
        assert box["x"] + box["width"] < VIEWPORT["width"] - 40
        assert box["y"] + box["height"] < VIEWPORT["height"] - 40

    run_browser(verify)


def test_photo_imports_are_hidden_from_navigation_but_direct_route_remains() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        expect(page.get_by_role("link", name="사진 가져오기")).to_have_count(0)
        page.goto(ORIGIN + "/imports", wait_until="domcontentloaded")
        expect(page).to_have_url(ORIGIN + "/imports")
        expect(page.get_by_text(re.compile(r"사진 가져오기|가져오기 워크스페이스"))).to_be_visible(timeout=20_000)

    run_browser(verify)


def test_favicon_is_declared_and_served_as_png() -> None:
    def verify(page: Page, _fixture: LayoutFixture) -> None:
        icon = page.locator('link[rel~="icon"][href="/favicon.png"]')
        assert icon.count() >= 1
        response = page.request.get(ORIGIN + "/favicon.png")
        assert response.ok
        assert response.headers["content-type"].startswith("image/png")

    run_browser(verify)


if __name__ == "__main__":
    test_map_fills_viewport_and_remote_owns_top_left()
    test_map_options_expose_secondary_commands()
    test_saved_results_wait_for_explicit_search_and_use_horizontal_carousel()
    test_search_and_carousel_center_in_space_left_of_place_drawer()
    test_desktop_bookmark_filter_is_icon_only_and_filters_saved_places()
    test_desktop_place_bookmark_control_replaces_expectation_labels()
    test_mobile_location_updates_preserve_zoom_until_explicit_locate()
    test_mobile_search_focus_uses_bottom_half_vertical_results()
    test_mobile_place_back_restores_query_and_result_scroll()
    test_mobile_unregistered_discovery_requires_explicit_save_and_posts_once()
    test_mobile_candidate_save_failure_can_retry_once()
    test_region_remote_shows_only_name_clear_and_memo_commands()
    test_friends_open_as_centered_modal()
    test_photo_imports_are_hidden_from_navigation_but_direct_route_remains()
    test_favicon_is_declared_and_served_as_png()
    print("Passed: map-first viewport, controls, dock, modal, imports route, and favicon")
