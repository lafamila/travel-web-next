"""Mobile-only browser regressions for the Travel bottom search sheet."""

import runpy
from pathlib import Path
import re

from playwright.sync_api import Page, expect, sync_playwright

from map_qa_browser import launch_map_browser
from map_qa_intents import place_results, result_carousel, run_area_search, saved_search_input


DOCK_QA = runpy.run_path(str(Path(__file__).with_name("test-search-dock.py")))
DockFixture = DOCK_QA["DockFixture"]
SAVED_PLACES = DOCK_QA["SAVED_PLACES"]
open_page = DOCK_QA["open_page"]
VIEWPORT = {"width": 390, "height": 844}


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


def run_mobile(test) -> None:
    fixture = DockFixture()
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        page = browser.new_page(viewport=VIEWPORT, has_touch=True, is_mobile=True, reduced_motion="reduce")
        open_page(page, fixture)
        test(page, fixture)
        browser.close()


def open_saved_sheet(page: Page) -> None:
    saved_search_input(page).focus()
    expect(page.locator(".travel-workspace")).to_have_class(re.compile(r"\bis-sheet-open\b"))
    expect(page.locator(".travel-search-dock")).to_have_class(re.compile(r"\bis-expanded\b"))
    expect(place_results(page)).to_have_count(8, timeout=20_000)


def wait_for_place_read(page: Page, fixture, count: int) -> None:
    for _ in range(30):
        if len(fixture.place_reads) >= count:
            return
        page.wait_for_timeout(100)
    raise AssertionError(f"Expected {count} place reads, got {len(fixture.place_reads)}")


def test_search_and_saved_detail_preserve_manual_zoom() -> None:
    def verify(page: Page, fixture) -> None:
        expect(place_results(page)).to_have_count(0)
        expect(page.locator("button.travel-marker-shell")).to_have_count(len(SAVED_PLACES), timeout=20_000)
        reads_before = len(fixture.place_reads)

        assert abs(map_zoom(page) - 14) < 0.2
        page.get_by_role("button", name="지도 확대").click()
        page.wait_for_timeout(250)
        manual_zoom = map_zoom(page)
        assert abs(manual_zoom - 15) < 0.2

        open_saved_sheet(page)
        assert abs(map_zoom(page) - manual_zoom) < 0.2, "Search focus changed the chosen zoom"
        assert len(fixture.place_reads) == reads_before, "Focus performed a bounded place fetch"
        search = saved_search_input(page)

        search.press("Enter")
        wait_for_place_read(page, fixture, reads_before + 1)
        assert "sw_lat=" not in fixture.place_reads[-1], "Compact empty submit used the max-zoom viewport"

        search.fill("내 장소")
        search.press("Enter")
        wait_for_place_read(page, fixture, reads_before + 2)
        search.fill("")
        search.press("Enter")
        wait_for_place_read(page, fixture, reads_before + 3)
        assert "sw_lat=" not in fixture.place_reads[-1], "Compact keyword clear used the viewport"

        run_area_search(page)
        wait_for_place_read(page, fixture, reads_before + 4)
        assert "sw_lat=" in fixture.place_reads[-1], "Explicit area search lost its bounded scope"
        assert abs(map_zoom(page) - manual_zoom) < 0.2, "Search submission changed the chosen zoom"

        track = result_carousel(page)
        layout = track.evaluate("""element => ({
          overflowY: getComputedStyle(element).overflowY,
          overflowX: getComputedStyle(element).overflowX,
          tops: [...element.querySelectorAll('.travel-result-card')].map(card => Math.round(card.getBoundingClientRect().top)),
          lefts: [...element.querySelectorAll('.travel-result-card')].map(card => Math.round(card.getBoundingClientRect().left)),
          heights: [...element.querySelectorAll('.travel-result-card')].map(card => card.getBoundingClientRect().height),
        })""")
        assert layout["overflowY"] in ("auto", "scroll")
        assert layout["overflowX"] == "hidden"
        assert len(set(layout["tops"])) == 8
        assert len(set(layout["lefts"])) == 1
        assert min(layout["heights"]) >= 44
        controls = page.locator(".travel-search-dock__controls").bounding_box()
        track_box = track.bounding_box()
        assert controls["y"] + controls["height"] <= track_box["y"] + 1

        page.get_by_role("button", name="검색 결과 접기").click()
        saved_search_input(page).focus()
        page.wait_for_timeout(250)
        assert abs(map_zoom(page) - manual_zoom) < 0.2, "A new sheet session changed the chosen zoom"

        place_results(page).first.click()
        expect(page.get_by_label("장소 상세", exact=True)).to_be_visible(timeout=20_000)
        page.wait_for_timeout(250)
        assert abs(map_zoom(page) - manual_zoom) < 0.2, "Opening a saved detail changed the chosen zoom"
        page.get_by_role("button", name="장소 상세 뒤로").click()
        page.wait_for_timeout(250)
        assert abs(map_zoom(page) - manual_zoom) < 0.2, "Closing a saved detail changed the chosen zoom"

    run_mobile(verify)


def test_two_finger_pinch_persists_across_search() -> None:
    def verify(page: Page, _fixture) -> None:
        expect(page.locator("button.travel-marker-shell").first).to_be_attached()
        session = page.context.new_cdp_session(page)
        initial = map_zoom(page)
        def fingers(radius):
            return [{"x": 180 - radius, "y": 300, "id": 1}, {"x": 180 + radius, "y": 300, "id": 2}]
        def touch(kind, points):
            session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
        touch("touchStart", fingers(25)[:1])
        touch("touchStart", fingers(25))
        for radius in (30, 40, 50, 60, 70):
            touch("touchMove", fingers(radius))
            page.wait_for_timeout(65)
        page.wait_for_timeout(200)
        touch("touchEnd", [])
        page.wait_for_timeout(500)
        chosen = map_zoom(page)
        assert chosen > initial + 0.5, (initial, chosen)
        open_saved_sheet(page)
        page.wait_for_timeout(300)
        assert abs(map_zoom(page) - chosen) < 0.05
    run_mobile(verify)


def test_saved_result_detail_back_preserves_query_results_and_scroll() -> None:
    def verify(page: Page, _fixture) -> None:
        open_saved_sheet(page)
        search = saved_search_input(page)
        search.fill("유지할 검색어")
        track = result_carousel(page)
        track.evaluate("element => { element.scrollTop = 120; }")
        page.wait_for_timeout(100)
        scroll_before_selection = track.evaluate("element => element.scrollTop")
        assert scroll_before_selection > 0
        place_results(page).nth(3).evaluate("element => element.click()")
        expect(page.get_by_label("장소 상세", exact=True)).to_be_visible(timeout=20_000)
        expect(track).to_be_attached()

        page.get_by_role("button", name="장소 상세 뒤로").click()
        expect(page.locator(".travel-workspace")).to_have_class(re.compile(r"\bis-sheet-open\b"))
        expect(search).to_have_value("유지할 검색어")
        expect(place_results(page)).to_have_count(8)
        for _ in range(10):
            if track.evaluate("element => element.scrollTop") == scroll_before_selection:
                break
            page.wait_for_timeout(50)
        assert track.evaluate("element => element.scrollTop") == scroll_before_selection

        page.get_by_role("button", name="다음 페이지").click()
        expect(place_results(page)).to_have_count(4)
        expect(page.get_by_label("장소 목록 페이지")).to_contain_text("2 / 2")

    run_mobile(verify)


def test_mobile_discovery_rows_are_detail_actions() -> None:
    def verify(page: Page, _fixture) -> None:
        page.get_by_role("button", name="지도 축소").click()
        page.wait_for_timeout(250)
        manual_zoom = map_zoom(page)
        page.get_by_role("button", name="새 장소 찾기").click()
        search = page.get_by_role("textbox", name="지도 장소 검색")
        search.focus()
        search.fill("서울")
        search.press("Enter")
        expect(place_results(page)).to_have_count(3, timeout=20_000)
        for name in ("발견 식당", "발견 카페", "발견 숙소"):
            expect(page.get_by_role("button", name=f"{name} 상세")).to_be_visible()
            expect(page.get_by_role("button", name=f"{name} 등록")).to_have_count(0)
        expect(result_carousel(page).locator(".travel-row-end")).to_have_count(0)

        place_results(page).first.click()
        expect(page.get_by_label("장소 상세", exact=True)).to_be_visible(timeout=20_000)
        page.wait_for_timeout(250)
        assert abs(map_zoom(page) - manual_zoom) < 0.2, "Opening a discovery detail changed the chosen zoom"
        page.get_by_role("button", name="검색으로 돌아가기").click()
        page.wait_for_timeout(250)
        assert abs(map_zoom(page) - manual_zoom) < 0.2, "Closing a discovery detail changed the chosen zoom"

    run_mobile(verify)


if __name__ == "__main__":
    test_two_finger_pinch_persists_across_search()
    test_search_and_saved_detail_preserve_manual_zoom()
    test_saved_result_detail_back_preserves_query_results_and_scroll()
    test_mobile_discovery_rows_are_detail_actions()
    print("Passed: mobile zoom preservation, focus sheet, vertical rows, back-state, paging, and discovery detail actions")
