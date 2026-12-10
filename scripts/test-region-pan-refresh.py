"""Region recommendation snapshot and refresh browser regressions."""

import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from map_qa_browser import launch_map_browser
from map_qa_intents import enter_region_search, place_results


ORIGIN = "http://localhost:3043"
TEST_NOW = datetime.now(timezone.utc).replace(microsecond=0)
SNAPSHOT_FETCHED_AT = (TEST_NOW - timedelta(minutes=10)).isoformat().replace("+00:00", "Z")
REFRESHED_AT = TEST_NOW.isoformat().replace("+00:00", "Z")


@dataclass
class RecommendationFixture:
    fail_initial: bool = False
    stale_refresh: bool = False
    snapshot_reads: list[dict] = field(default_factory=list)
    refreshes: list[dict] = field(default_factory=list)

    @staticmethod
    def anchors(query: dict) -> list[tuple[float, float]]:
        result = [(float(query["lat"][0]), float(query["lng"][0]))]
        result.extend(tuple(map(float, value.split(","))) for value in query.get("point", []))
        return result

    @staticmethod
    def places(anchors: list[tuple[float, float]], prefix: str) -> list[dict]:
        return [
            dict(id=f"qa:{prefix}:{index}", name=f"{prefix} 후보 {index}", primaryType="food",
                 latitude=latitude, longitude=longitude)
            for index, (latitude, longitude) in enumerate(anchors)
        ]

    def handle(self, route) -> None:
        request = route.request
        url = urlsplit(request.url)
        headers = {
            "Access-Control-Allow-Origin": ORIGIN,
            "Access-Control-Allow-Credentials": "true",
        }
        if url.path.endswith("/session/me"):
            route.fulfill(json={"id": "qa", "name": "QA", "permission": "user"}, headers=headers)
            return
        if url.path.endswith("/region-recommendations/snapshot"):
            assert request.method == "GET"
            query = parse_qs(url.query)
            anchors = self.anchors(query)
            self.snapshot_reads.append({"query": query, "anchors": anchors})
            if self.fail_initial:
                route.fulfill(status=503, json={"detail": "QA snapshot failed"}, headers=headers)
                return
            route.fulfill(json={
                "places": self.places(anchors, "기존"),
                "fetchedAt": SNAPSHOT_FETCHED_AT,
                "stale": False,
            }, headers=headers)
            return
        if url.path.endswith("/region-recommendations/refresh"):
            assert request.method == "POST"
            assert request.headers.get("x-travel-recommendations") == "1"
            query = parse_qs(url.query)
            anchors = self.anchors(query)
            self.refreshes.append({"query": query, "anchors": anchors})
            route.fulfill(json={
                "places": self.places(anchors, "기존" if self.stale_refresh else "갱신"),
                "fetchedAt": SNAPSHOT_FETCHED_AT if self.stale_refresh else REFRESHED_AT,
                "stale": self.stale_refresh,
            }, headers=headers)
            return
        if url.path.endswith("/region-recommendations"):
            raise AssertionError("Browser bypassed the recommendation snapshot API")
        if url.path.endswith("/reverse-address"):
            route.fulfill(json={"address": None}, headers=headers)
            return
        route.fulfill(json=[], headers=headers)


def install_routes(page, fixture: RecommendationFixture) -> None:
    page.route("**/api/**", fixture.handle)
    page.route("https://tiles.openfreemap.org/styles/*", lambda route: route.fulfill(json={
        "version": 8, "sources": {}, "layers": [{"id": "background", "type": "background"}]}))
    page.route("https://tiles.openfreemap.org/backup_planet", lambda route: route.fulfill(json={
        "tilejson": "3.0.0", "tiles": [ORIGIN + "/qa/{z}/{x}/{y}.pbf"]}))
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))


def open_region(page):
    canvas = page.locator(".maplibregl-canvas")
    expect(canvas).to_be_visible(timeout=20_000)
    enter_region_search(page)
    rows = place_results(page)
    expect(rows.first).to_be_visible(timeout=20_000)
    return canvas, rows


def run_browser_test(test, fixture: RecommendationFixture) -> None:
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        page = browser.new_page(viewport={"width": 1320, "height": 840})
        install_routes(page, fixture)
        page.goto(ORIGIN, wait_until="domcontentloaded")
        test(page, fixture)
        browser.close()


def test_region_pan_preserves_snapshot_scope() -> None:
    def verify(page, fixture):
        canvas, rows = open_region(page)
        assert len(fixture.snapshot_reads) == 1
        assert 2 <= len(fixture.snapshot_reads[0]["anchors"]) <= 5
        box = canvas.bounding_box()
        x = box["x"] + box["width"] * 0.24
        # Keep the gesture clear of the bottom search dock in the map-first UI.
        y = box["y"] + box["height"] * 0.35

        def pan(fraction):
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + box["width"] * fraction, y, steps=10)
            page.wait_for_timeout(200)  # Release without inertial movement.
            page.mouse.up()
            page.wait_for_timeout(800)  # Let moveend and its debounce settle.

        pan(0.12)
        pan(0.16)
        assert len(fixture.snapshot_reads) == 1
        # The map now owns the full viewport; cross the 40% refresh threshold
        # decisively after the two sub-threshold moves.
        pan(0.35)
        assert len(fixture.snapshot_reads) == 2
        assert fixture.snapshot_reads[0]["anchors"] != fixture.snapshot_reads[1]["anchors"]
        expect(rows.first).to_be_visible()
        rows.first.click()
        expect(page.get_by_label("장소명", exact=True)).to_be_visible()
        page.wait_for_timeout(1300)
        assert len(fixture.snapshot_reads) == 2, "Editor camera movement triggered a snapshot read"
        page.get_by_role("button", name="장소 상세 닫기").click()
        page.get_by_role("button", name="지역 선택 해제").click()
        pan(0.55)
        assert len(fixture.snapshot_reads) == 2, "Panning with recommendations closed read a snapshot"
        assert fixture.refreshes == []

    run_browser_test(verify, RecommendationFixture())


def test_forced_refresh_updates_results_and_timestamp_once() -> None:
    def verify(page, fixture):
        _, rows = open_region(page)
        expect(rows.first).to_contain_text("기존 후보")
        expect(page.locator(f'time[datetime="{SNAPSHOT_FETCHED_AT}"]')).to_be_visible()

        page.get_by_role("button", name="추천 목록 새로고침", exact=True).click()

        expect(rows.first).to_contain_text("갱신 후보")
        refreshed_time = page.locator(f'time[datetime="{REFRESHED_AT}"]')
        expect(refreshed_time).to_be_visible()
        expect(refreshed_time).not_to_be_empty()
        assert len(fixture.refreshes) == 1
        assert fixture.refreshes[0]["query"] == fixture.snapshot_reads[-1]["query"]

    run_browser_test(verify, RecommendationFixture())


def test_stale_refresh_keeps_snapshot_results_and_timestamp() -> None:
    def verify(page, fixture):
        _, rows = open_region(page)
        original_names = rows.locator("strong").all_text_contents()
        expect(page.locator(f'time[datetime="{SNAPSHOT_FETCHED_AT}"]')).to_be_visible()

        page.get_by_role("button", name="추천 목록 새로고침", exact=True).click()

        expect(page.get_by_role("status").filter(has_text="저장된 추천 목록입니다")).to_be_visible()
        expect(rows.first).to_be_visible()
        assert rows.locator("strong").all_text_contents() == original_names
        expect(page.locator(f'time[datetime="{SNAPSHOT_FETCHED_AT}"]')).to_be_visible()
        assert len(fixture.refreshes) == 1
        assert fixture.refreshes[0]["query"] == fixture.snapshot_reads[-1]["query"]

    run_browser_test(verify, RecommendationFixture(stale_refresh=True))


def test_initial_snapshot_failure_recovers_with_one_forced_refresh() -> None:
    def verify(page, fixture):
        canvas = page.locator(".maplibregl-canvas")
        expect(canvas).to_be_visible(timeout=20_000)
        enter_region_search(page)

        expect(page.get_by_role("alert").filter(has_text="지역 추천을 불러오지 못했습니다")).to_be_visible(timeout=20_000)
        expect(page.get_by_role("button", name="다시 시도", exact=True)).to_be_visible()
        memo = page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기$"))
        expect(memo).to_be_visible()
        expect(memo).to_be_enabled()
        assert len(fixture.snapshot_reads) == 1
        assert fixture.refreshes == []

        page.get_by_role("button", name="추천 목록 새로고침", exact=True).click()

        rows = place_results(page)
        expect(rows.first).to_contain_text("갱신 후보")
        refreshed_time = page.locator(f'time[datetime="{REFRESHED_AT}"]')
        expect(refreshed_time).to_be_visible()
        expect(refreshed_time).not_to_be_empty()
        assert len(fixture.refreshes) == 1
        assert fixture.refreshes[0]["query"] == fixture.snapshot_reads[0]["query"]

    run_browser_test(verify, RecommendationFixture(fail_initial=True))


if __name__ == "__main__":
    test_region_pan_preserves_snapshot_scope()
    test_forced_refresh_updates_results_and_timestamp_once()
    test_stale_refresh_keeps_snapshot_results_and_timestamp()
    test_initial_snapshot_failure_recovers_with_one_forced_refresh()
    print("Passed: snapshot pan scope, one-shot refresh, stale retention, and initial failure actions")
