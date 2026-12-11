"""Functional regression for saved/recommended map marker hover and focus states.

The test uses only in-memory API fixtures. It covers thumbnail expansion and
category-pin popups, verifies the fixed map anchor, and never reads user data.
"""

from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Locator, Page, expect, sync_playwright

from map_qa_browser import launch_map_browser


ORIGIN = "http://localhost:3043"
SCREENSHOT = "/private/tmp/travel-marker-hover.png"
ISOLATED_SCREENSHOT = "/private/tmp/travel-marker-hover-isolated.png"
ROOT = Path(__file__).resolve().parents[1]


SAVED_PLACE = {
    "id": "saved-marker", "category": "coffee", "expectation": "confident",
    "name": "저장 카페", "latitude": 37.5172, "longitude": 127.0473,
    "address": "서울 강남구 테헤란로", "description": "", "openingHours": "",
    "specialNotes": "", "photoMediaIds": [], "photoUrls": [],
    "externalPhotoUrls": [], "tags": ["커피"], "visibility": "private",
    "ownerAccountId": "qa", "isOwner": True, "canEdit": True,
    "reviews": [], "reviewCount": 0, "deletedAt": None,
    "createdAt": "2026-12-11T00:00:00Z", "updatedAt": "2026-12-11T00:00:00Z",
}


def recommendation(query: dict[str, list[str]]) -> dict:
    return {
        "id": "recommended-marker", "name": "추천 정원 카페",
        "primaryType": "coffee_shop", "address": "서울 강남구 선릉로",
        "areaName": "강남구", "latitude": float(query["lat"][0]),
        "longitude": float(query["lng"][0]), "rating": 4.6, "reviewCount": 128,
        "thumbnailUrl": None, "coverImageUrl": None,
    }


def install_routes(page: Page) -> None:
    def api(route) -> None:
        request = route.request
        url = urlsplit(request.url)
        if url.path.endswith("/session/me"):
            payload = {"id": "qa", "name": "QA", "permission": "user"}
        elif url.path == "/api/places":
            payload = [SAVED_PLACE]
        elif url.path == "/api/places/saved-marker":
            payload = SAVED_PLACE
        elif url.path.endswith("/region-recommendations/snapshot"):
            payload = {
                "places": [recommendation(parse_qs(url.query))],
                "fetchedAt": "2026-12-11T00:00:00Z", "stale": False,
            }
        elif url.path.endswith("/todo-memo/binding"):
            payload = {"connected": False}
        elif url.path.endswith("/reverse-address"):
            payload = {"address": None}
        else:
            payload = []
        route.fulfill(json=payload, headers={
            "Access-Control-Allow-Origin": ORIGIN,
            "Access-Control-Allow-Credentials": "true",
        })

    page.route("**/api/**", api)
    page.route("https://tiles.openfreemap.org/styles/*", lambda route: route.fulfill(json={
        "version": 8, "sources": {},
        "layers": [{"id": "background", "type": "background"}],
    }))
    page.route("https://tiles.openfreemap.org/backup_planet", lambda route: route.fulfill(json={
        "tilejson": "3.0.0", "tiles": [ORIGIN + "/qa/{z}/{x}/{y}.pbf"],
    }))
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))


def marker_metrics(marker: Locator) -> dict:
    return marker.evaluate("""element => {
      const marker = element.getBoundingClientRect();
      const context = element.querySelector('.travel-marker__context').getBoundingClientRect();
      const map = element.closest('.travel-map').getBoundingClientRect();
      const drawer = element.closest('.travel-workspace')?.querySelector('.travel-editor');
      const drawerBounds = drawer?.getBoundingClientRect();
      const drawerStyle = drawer ? getComputedStyle(drawer) : null;
      const usableRight = drawerBounds && matchMedia('(min-width: 701px)').matches
        && drawerStyle.display !== 'none' && drawerStyle.visibility !== 'hidden'
        && drawerBounds.width > 0 && drawerBounds.left > map.left && drawerBounds.left < map.right
        ? drawerBounds.left
        : map.right;
      return {
        anchorX: marker.left + marker.width / 2,
        anchorY: marker.bottom,
        contextLeft: context.left,
        contextRight: context.right,
        contextTop: context.top,
        contextBottom: context.bottom,
        mapLeft: map.left,
        mapRight: map.right,
        usableRight,
        mapTop: map.top,
        mapBottom: map.bottom,
        zIndex: getComputedStyle(element).zIndex,
      };
    }""")


def wait_for_marker_stability(marker: Locator) -> None:
    marker.evaluate("""async element => {
      let previous = element.getBoundingClientRect();
      let stableFrames = 0;
      for (let attempt = 0; attempt < 30 && stableFrames < 2; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 100));
        const current = element.getBoundingClientRect();
        const stable = Math.abs(current.left - previous.left) < .25
          && Math.abs(current.top - previous.top) < .25;
        stableFrames = stable ? stableFrames + 1 : 0;
        previous = current;
      }
    }""")


def focus_with_keyboard(page: Page, marker: Locator) -> None:
    for _ in range(200):
        if marker.evaluate("element => element === document.activeElement"):
            return
        page.keyboard.press("Tab")
    raise AssertionError("Marker was not reachable through keyboard tab navigation")


def assert_reveal_preserves_anchor(page: Page, marker: Locator, interaction: str) -> None:
    context = marker.locator(".travel-marker__context")
    wait_for_marker_stability(marker)
    before = marker_metrics(marker)
    if interaction == "hover":
        marker.hover()
    else:
        focus_with_keyboard(page, marker)
        expect(marker).to_be_focused()
    expect(context).to_have_css("visibility", "visible")
    expect(context).to_have_css("opacity", "1")
    after = marker_metrics(marker)
    assert abs(after["anchorX"] - before["anchorX"]) < 0.5, (before, after)
    assert abs(after["anchorY"] - before["anchorY"]) < 0.5, (before, after)
    assert after["contextLeft"] >= after["mapLeft"] + 7, after
    assert after["contextRight"] <= after["usableRight"] - 7, after
    assert after["contextTop"] >= after["mapTop"], after
    assert after["contextBottom"] <= after["mapBottom"], after
    assert int(after["zIndex"]) >= 1200, after


def jump_to_test_region(page: Page) -> None:
    expect(page.locator(".maplibregl-canvas")).to_be_visible(timeout=20_000)
    page.evaluate("""() => {
      const element = document.querySelector('.travel-map');
      const canvas = document.querySelector('.maplibregl-canvas');
      const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
      for (let node = element[fiber]; node; node = node.return) {
        for (let hook = node.memoizedState; hook; hook = hook.next) {
          const map = hook.memoizedState?.current;
          if (map?.jumpTo && map.getCanvas() === canvas) {
            map.jumpTo({center: [127.0473, 37.5172], zoom: 13});
            return;
          }
        }
      }
      throw new Error('Map not available');
    }""")
    page.wait_for_timeout(1_000)


def select_region(page: Page) -> None:
    canvas = page.locator(".maplibregl-canvas")
    bounds = canvas.bounding_box()
    page.mouse.click(
        bounds["x"] + bounds["width"] / 2 + 100,
        bounds["y"] + bounds["height"] / 2,
    )
    page.get_by_role("button", name="새 장소 찾기").click()
    expect(page.get_by_label("지역 추천 목록")).to_contain_text("추천 정원 카페", timeout=20_000)


def toggle_marker_mode(page: Page, touch: bool = False) -> None:
    options = page.get_by_role("button", name="지도 옵션", exact=True)
    if options.get_attribute("aria-expanded") == "false":
        options.tap() if touch else options.click()
    toggle = page.get_by_role("button", name="장소 마커 종류 표시")
    toggle.tap() if touch else toggle.click()


def collapse_results(page: Page) -> None:
    collapse = page.get_by_role("button", name="검색 결과 접기")
    if collapse.count() and collapse.is_visible():
        collapse.click()


def run_marker_hover_test() -> None:
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        page = browser.new_page(viewport={"width": 1360, "height": 860})
        install_routes(page)
        page.goto(ORIGIN, wait_until="domcontentloaded")

        saved = page.locator('.travel-marker-shell[aria-label="저장 카페"]')
        expect(saved).to_be_visible(timeout=20_000)
        jump_to_test_region(page)
        expect(saved.locator(".travel-marker--thumbnail")).to_have_count(1)
        expect(saved.locator('.travel-marker__image--thumbnail img')).to_have_attribute(
            "src", "/place-placeholder.svg"
        )
        saved_context = saved.locator(".travel-marker__context")
        expect(saved_context).to_contain_text("카페")
        saved_context_text = saved_context.text_content()
        assert all(label not in saved_context_text for label in ("평범", "확신", "기대"))
        expect(saved.locator(".travel-marker__bookmark")).to_have_count(1)
        expect(saved.locator(".travel-marker__bookmark")).to_have_attribute("aria-hidden", "true")
        expect(saved).to_have_attribute(
            "aria-description", "카페. 북마크됨. 서울 강남구 테헤란로 · 미방문"
        )
        expect(saved.locator(".travel-marker__context")).to_contain_text("서울 강남구 테헤란로 · 미방문")
        assert_reveal_preserves_anchor(page, saved, "hover")
        saved.evaluate("element => element.click()")
        expect(page.get_by_role("heading", name="저장 카페")).to_be_visible()
        page.get_by_role("button", name="장소 상세 닫기").click()

        toggle_marker_mode(page)
        saved = page.locator('.travel-marker-shell[aria-label="저장 카페"]')
        expect(saved.locator(".travel-marker--category")).to_have_count(1)
        saved_preview = saved.locator('.travel-marker__context-preview img')
        assert saved_preview.get_attribute("src") is None
        expect(saved_preview).to_have_attribute(
            "data-src", "/place-placeholder.svg"
        )
        assert_reveal_preserves_anchor(page, saved, "focus")
        expect(saved_preview).to_have_attribute("src", "/place-placeholder.svg")

        jump_to_test_region(page)
        select_region(page)
        collapse_results(page)
        recommended = page.locator('.travel-region-marker[aria-label="1. 추천 정원 카페"]')
        expect(recommended.locator(".travel-marker--category")).to_have_count(1)
        recommended_preview = recommended.locator('.travel-marker__context-preview img')
        assert recommended_preview.get_attribute("src") is None
        expect(recommended_preview).to_have_attribute("data-src", "/place-placeholder.svg")
        expect(recommended.locator(".travel-marker__context")).to_contain_text("카페")
        expect(recommended.locator(".travel-marker__bookmark")).to_have_count(0)
        expect(recommended.locator(".travel-marker__context")).to_contain_text("★ 4.6 (128)")
        assert_reveal_preserves_anchor(page, recommended, "hover")
        expect(recommended_preview).to_have_attribute("src", "/place-placeholder.svg")
        page.screenshot(path=SCREENSHOT, full_page=True)
        recommended.evaluate("element => element.click()")
        expect(page.get_by_label("장소명", exact=True)).to_have_value("추천 정원 카페")
        page.get_by_role("button", name="장소 상세 닫기").click()
        collapse_results(page)

        toggle_marker_mode(page)
        recommended = page.locator('.travel-region-marker[aria-label="1. 추천 정원 카페"]')
        expect(recommended.locator(".travel-marker--thumbnail")).to_have_count(1)
        expect(recommended.locator('.travel-marker__image--thumbnail img')).to_have_attribute(
            "src", "/place-placeholder.svg"
        )
        assert_reveal_preserves_anchor(page, recommended, "focus")

        browser.close()
        print(f"Passed: marker hover/focus modes, fixed anchors, collision bounds, click actions ({SCREENSHOT})")


def assert_touch_marker_is_compact(marker: Locator, mode: str) -> None:
    expected_size = {"thumbnail": (44, 44), "category": (32, 42)}[mode]
    metrics = marker.evaluate("""element => {
      const root = element.getBoundingClientRect();
      const context = element.querySelector('.travel-marker__context');
      const style = getComputedStyle(context);
      return {
        width: root.width,
        height: root.height,
        contextVisibility: style.visibility,
        contextOpacity: style.opacity,
        contextPointerEvents: style.pointerEvents,
      };
    }""")
    assert abs(metrics["width"] - expected_size[0]) < 1, metrics
    assert abs(metrics["height"] - expected_size[1]) < 1, metrics
    assert metrics["contextVisibility"] == "hidden", metrics
    assert metrics["contextOpacity"] == "0", metrics
    assert metrics["contextPointerEvents"] == "none", metrics


def assert_marker_above_sheet(marker: Locator, page: Page) -> None:
    marker.wait_for(state="visible")
    page.wait_for_timeout(250)
    bounds = marker.evaluate("""element => {
      const marker = element.getBoundingClientRect();
      const sheet = element.closest('.travel-workspace').querySelector('.travel-editor').getBoundingClientRect();
      return {markerBottom: marker.bottom, sheetTop: sheet.top};
    }""")
    assert bounds["markerBottom"] <= bounds["sheetTop"] + 1, bounds


def run_mobile_marker_touch_test() -> None:
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        context = browser.new_context(
            viewport={"width": 390, "height": 844},
            reduced_motion="reduce",
            has_touch=True,
            is_mobile=True,
        )
        page = context.new_page()
        install_routes(page)
        page.goto(ORIGIN, wait_until="domcontentloaded")
        assert page.evaluate("matchMedia('(hover: none) and (pointer: coarse)').matches")

        saved = page.locator('.travel-marker-shell[aria-label="저장 카페"]')
        expect(saved).to_be_visible(timeout=20_000)
        jump_to_test_region(page)
        assert_touch_marker_is_compact(saved, "thumbnail")
        saved.tap()
        expect(page.get_by_label("장소 상세", exact=True)).to_be_visible(timeout=20_000)
        expect(saved).to_have_attribute("aria-pressed", "true")
        assert_touch_marker_is_compact(saved, "thumbnail")
        assert_marker_above_sheet(saved, page)
        page.get_by_role("button", name="장소 상세 뒤로").tap()
        expect(saved).to_have_attribute("aria-pressed", "false")
        expect(page.get_by_label("장소 상세", exact=True)).to_have_count(0)

        toggle_marker_mode(page, touch=True)
        expect(page.get_by_role("button", name="장소 마커 종류 표시")).to_have_attribute(
            "aria-pressed", "true"
        )
        expect(saved.locator(".travel-marker--category")).to_have_count(1)
        assert_touch_marker_is_compact(saved, "category")
        saved.tap()
        expect(page.get_by_label("장소 상세", exact=True)).to_be_visible(timeout=20_000)
        expect(saved).to_have_attribute("aria-pressed", "true")
        assert_touch_marker_is_compact(saved, "category")
        assert_marker_above_sheet(saved, page)
        page.get_by_role("button", name="장소 상세 뒤로").tap()
        expect(saved).to_have_attribute("aria-pressed", "false")

        jump_to_test_region(page)
        select_region(page)
        collapse_results(page)
        recommended = page.locator(
            '.travel-region-marker[data-region-place-id="recommended-marker"]'
        )
        expect(recommended).to_be_visible(timeout=20_000)
        expect(recommended.locator(".travel-region-marker__rank")).to_have_text("1")
        expect(recommended.locator(".travel-marker--category")).to_have_count(1)
        assert_touch_marker_is_compact(recommended, "category")
        recommended.tap()
        expect(page.get_by_label("장소 상세", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="검색으로 돌아가기")).to_be_visible()
        expect(recommended).to_have_attribute("aria-pressed", "true")
        expect(recommended.locator(".travel-marker--active")).to_have_count(1)
        expect(recommended.locator(".travel-region-marker__rank")).to_have_text("1")
        assert_touch_marker_is_compact(recommended, "category")
        assert_marker_above_sheet(recommended, page)
        page.get_by_role("button", name="검색으로 돌아가기").tap()
        expect(recommended).to_have_attribute("aria-pressed", "false")
        expect(page.locator(".travel-workspace")).not_to_have_class(re.compile(r"\bhas-editor\b"))

        toggle_marker_mode(page, touch=True)
        expect(page.get_by_role("button", name="장소 마커 종류 표시")).to_have_attribute(
            "aria-pressed", "false"
        )
        expect(recommended.locator(".travel-marker--thumbnail")).to_have_count(1)
        expect(saved.locator(".travel-marker--thumbnail")).to_have_count(1)
        assert_touch_marker_is_compact(recommended, "thumbnail")
        recommended.tap()
        expect(page.get_by_role("button", name="검색으로 돌아가기")).to_be_visible()
        expect(recommended).to_have_attribute("aria-pressed", "true")
        assert_touch_marker_is_compact(recommended, "thumbnail")
        assert_marker_above_sheet(recommended, page)
        page.get_by_role("button", name="검색으로 돌아가기").tap()
        expect(recommended).to_have_attribute("aria-pressed", "false")

        context.close()
        browser.close()
        print("Passed: coarse-pointer saved/recommended marker taps, selected states, modes, sheet bounds, and back actions")


def run_isolated_marker_test() -> None:
    """Exercise the production helper/CSS without compiling the full app shell."""
    with TemporaryDirectory(prefix="travel-marker-test-") as output:
        subprocess.run([
            "npx", "tsc", "--target", "ES2020", "--module", "ES2020",
            "--moduleResolution", "bundler", "--skipLibCheck", "--outDir", output,
            "src/lib/mapPin.ts", "src/lib/mapPlaceMarker.ts",
        ], cwd=ROOT, check=True)
        output_path = Path(output)
        modules = {
            "/mapPlaceMarker.js": (output_path / "mapPlaceMarker.js").read_text(),
            "/mapPin": (output_path / "mapPin.js").read_text(),
        }
        globals_css = "\n".join(
            line for line in (ROOT / "src/app/globals.css").read_text().splitlines()
            if not line.startswith("@import")
        )
        css = "\n".join([
            globals_css,
            (ROOT / "src/app/travel-workspace.css").read_text(),
            (ROOT / "src/app/_components/region-markers.css").read_text(),
            (ROOT / "src/app/_components/map-place-markers.css").read_text(),
            ".travel-map { width: 720px; height: 480px; background: #0e171b; }",
            ".travel-marker-shell { position: absolute; }",
        ])

        with sync_playwright() as playwright:
            browser = launch_map_browser(playwright)
            page = browser.new_page(viewport={"width": 800, "height": 560})
            preview_requests = []

            def assets(route) -> None:
                path = urlsplit(route.request.url).path
                if path == "/":
                    route.fulfill(
                        content_type="text/html",
                        body=(
                            '<link rel="stylesheet" href="/styles.css">'
                            '<div class="travel-workspace" style="position:relative;display:block;width:720px;height:480px">'
                            '<div class="travel-map"></div>'
                            '<aside class="travel-editor" style="position:absolute;z-index:20;top:0;left:560px;width:160px;height:480px"></aside>'
                            '</div>'
                        ),
                    )
                elif path == "/styles.css":
                    route.fulfill(content_type="text/css", body=css)
                elif path in modules:
                    route.fulfill(
                        content_type="application/javascript",
                        body=modules[path],
                        headers={"Access-Control-Allow-Origin": "*"},
                    )
                elif path == "/place-placeholder.svg":
                    route.fulfill(
                        content_type="image/svg+xml",
                        body=(ROOT / "public/place-placeholder.svg").read_text(),
                    )
                elif path == "/qa-preview.svg":
                    preview_requests.append(path)
                    route.fulfill(
                        content_type="image/svg+xml",
                        body=(ROOT / "public/place-placeholder.svg").read_text(),
                    )
                elif path == "/maps/place-category-icons.svg":
                    route.fulfill(
                        content_type="image/svg+xml",
                        body=(ROOT / "public/maps/place-category-icons.svg").read_text(),
                    )
                else:
                    route.fulfill(status=404)

            page.route("http://marker.test/**", assets)
            page.goto("http://marker.test/")
            page.evaluate("""async () => {
              const markerModule = await import('/mapPlaceMarker.js');
              window.createPlaceMarkerElement = markerModule.createPlaceMarkerElement;
              window.mountMarker = (options, position) => {
                const marker = window.createPlaceMarkerElement(options);
                marker.classList.add('maplibregl-marker');
                marker.style.left = `${position.left}px`;
                marker.style.top = `${position.top}px`;
                marker.addEventListener('click', () => marker.dataset.clicked = 'true');
                document.querySelector('.travel-map').append(marker);
                return marker;
              };
            }""")

            page.evaluate("""() => window.mountMarker({
              name: '저장 카페', category: 'coffee', mode: 'thumbnail',
              context: '카페', detail: '서울 강남구 · 미방문', bookmarked: true
            }, {left: 510, top: 330})""")
            saved = page.locator('.travel-marker-shell[aria-label="저장 카페"]')
            expect(saved.locator('.travel-marker__image--thumbnail img')).to_have_attribute(
                "src", "/place-placeholder.svg"
            )
            assert_reveal_preserves_anchor(page, saved, "hover")
            expect(saved.locator(".travel-marker--align-left")).to_have_count(1)
            expect(saved.locator(".travel-marker__bookmark")).to_have_count(1)
            expect(saved).to_have_attribute(
                "aria-description", "카페. 북마크됨. 서울 강남구 · 미방문"
            )
            saved.click()
            expect(saved).to_have_attribute("data-clicked", "true")

            page.evaluate("""() => window.mountMarker({
              name: '일반 카페', category: 'coffee', mode: 'thumbnail',
              context: '카페', detail: '서울 송파구 · 미방문'
            }, {left: 250, top: 330})""")
            ordinary = page.locator('.travel-marker-shell[aria-label="일반 카페"]')
            expect(ordinary.locator(".travel-marker__bookmark")).to_have_count(0)
            expect(ordinary).to_have_attribute(
                "aria-description", "카페. 서울 송파구 · 미방문"
            )

            page.evaluate("""() => window.mountMarker({
              name: '추천 정원 카페', category: 'coffee', mode: 'category', rank: 1,
              imageUrl: '/qa-preview.svg', context: '카페', detail: '서울 강남구 · ★ 4.6 (128)'
            }, {left: 520, top: 4})""")
            recommended = page.locator('.travel-marker-shell[aria-label="1. 추천 정원 카페"]')
            preview = recommended.locator('.travel-marker__context-preview img')
            assert preview.get_attribute("src") is None
            expect(preview).to_have_attribute("data-src", "/qa-preview.svg")
            assert preview_requests == []
            with page.expect_request("**/qa-preview.svg"):
                assert_reveal_preserves_anchor(page, recommended, "focus")
            expect(preview).to_have_attribute("src", "/qa-preview.svg")
            assert preview_requests == ["/qa-preview.svg"]
            expect(recommended.locator(".travel-marker--align-bottom")).to_have_count(1)
            expect(recommended).to_have_attribute(
                "aria-description", "카페. 서울 강남구 · ★ 4.6 (128)"
            )
            page.screenshot(path=ISOLATED_SCREENSHOT)
            browser.close()
            print(
                "Passed: isolated marker helper/CSS hover, focus, anchor, z-index and edge collision behavior "
                f"({ISOLATED_SCREENSHOT})"
            )


if __name__ == "__main__":
    if sys.argv[1:] == ["--isolated"]:
        run_isolated_marker_test()
    else:
        run_marker_hover_test()
        run_mobile_marker_touch_test()
