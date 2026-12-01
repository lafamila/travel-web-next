"""Browser regression for the region Todo memo integration.

Run against the local Travel dev server with Playwright and Chrome installed.
All Travel and Todo-facing API calls are fulfilled in-memory by this script.
"""

import re
from base64 import b64decode
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright


ORIGIN = "http://localhost:3043"
INITIAL_REVISION = "a" * 64
RECOMMENDATIONS_FETCHED_AT = (
    datetime.now(timezone.utc).replace(microsecond=0) - timedelta(minutes=10)
).isoformat().replace("+00:00", "Z")
REGISTRATION_KEY = "tmlk_qa_registration_key"
ATTACHMENT_ID = "123e4567-e89b-12d3-a456-426614174000"
ONE_PIXEL_PNG = b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
MOBILE_OPEN_SCREENSHOT = "/tmp/travel-region-memo-mobile-open.png"
MOBILE_DIRTY_SCREENSHOT = "/tmp/travel-region-memo-mobile-dirty.png"
MEMO_ROUTE = re.compile(r"^/api/regions/([^/]+)/todo-memo(?P<suffix>/binding|/images/[^/]+)?$")


@dataclass
class MemoApiFixture:
    connected_by_default: bool = False
    include_image: bool = False
    bindings: set[str] = field(default_factory=set)
    link_ids: dict[str, str] = field(default_factory=dict)
    documents: dict[str, dict] = field(default_factory=dict)
    binding_posts: list[dict] = field(default_factory=list)
    binding_deletes: list[dict] = field(default_factory=list)
    saves: list[dict] = field(default_factory=list)
    memo_requests: list[dict] = field(default_factory=list)
    recommendation_reads: list[dict] = field(default_factory=list)
    next_link_number: int = 1

    def document(self, region_key: str) -> dict:
        content = f"{region_key} 원본 일정"
        if self.include_image:
            content += f"\n![이미지](todo-attachment:{ATTACHMENT_ID})"
        return self.documents.setdefault(region_key, {
            "id": f"memo-{len(self.documents) + 1}",
            "title": f"{region_key} 여행 메모",
            "content": content,
            "revision": INITIAL_REVISION,
        })

    def is_connected(self, region_key: str) -> bool:
        return self.connected_by_default or region_key in self.bindings

    def link_id(self, region_key: str) -> str:
        if region_key not in self.link_ids:
            self.link_ids[region_key] = f"link-{self.next_link_number}"
            self.next_link_number += 1
        return self.link_ids[region_key]

    def handle(self, route: Route, region_key: str, suffix: str) -> None:
        request = route.request
        call = {
            "method": request.method,
            "url": request.url,
            "regionKey": region_key,
            "body": request.post_data_json if request.post_data else None,
        }
        self.memo_requests.append(call)
        assert urlsplit(request.url).netloc == "localhost:3043", call
        query = parse_qs(urlsplit(request.url).query)

        if suffix == "/binding" and request.method == "GET":
            assert query == {}, call
            connected = self.is_connected(region_key)
            route.fulfill(json={"connected": connected, **({"linkId": self.link_id(region_key)} if connected else {})})
            return
        if suffix == "/binding" and request.method == "POST":
            assert query == {}, call
            assert request.headers.get("x-travel-memo") == "1"
            assert call["body"] == {"key": REGISTRATION_KEY}
            self.bindings.add(region_key)
            self.link_ids.pop(region_key, None)
            self.binding_posts.append(call)
            self.document(region_key)
            route.fulfill(json={"connected": True, "linkId": self.link_id(region_key)})
            return
        if suffix == "/binding" and request.method == "DELETE" and self.is_connected(region_key):
            assert query == {"linkId": [self.link_id(region_key)]}, call
            assert request.headers.get("x-travel-memo") == "1"
            self.binding_deletes.append(call)
            self.bindings.discard(region_key)
            self.connected_by_default = False
            self.link_ids.pop(region_key, None)
            route.fulfill(status=204)
            return
        if self.is_connected(region_key):
            assert query == {"linkId": [self.link_id(region_key)]}, call
        if suffix == "" and request.method == "GET" and self.is_connected(region_key):
            route.fulfill(json=self.document(region_key))
            return
        if suffix == "" and request.method == "PUT" and self.is_connected(region_key):
            assert request.headers.get("x-travel-memo") == "1"
            self.saves.append(call)
            document = self.document(region_key)
            document.update(content=call["body"]["content"], revision="b" * 64)
            route.fulfill(json=document)
            return
        if suffix.startswith("/images/") and request.method == "GET" and self.is_connected(region_key):
            route.fulfill(body=ONE_PIXEL_PNG, content_type="image/png")
            return
        route.fulfill(status=404, json={"detail": "not connected"})


def discovered_place(region: str, latitude: float, longitude: float) -> dict:
    return {
        "id": f"qa:{region}",
        "name": f"{region} 추천 장소",
        "primaryType": "food",
        "latitude": latitude,
        "longitude": longitude,
    }


def install_routes(page: Page, fixture: MemoApiFixture) -> None:
    def api(route: Route) -> None:
        request = route.request
        url = urlsplit(request.url)
        memo_match = MEMO_ROUTE.fullmatch(url.path)
        if memo_match:
            fixture.handle(route, unquote(memo_match.group(1)), memo_match.group("suffix") or "")
            return
        if url.path.endswith("/session/me"):
            data = {"id": "qa-personal-account", "name": "QA", "permission": "user"}
        elif url.path.endswith("/region-recommendations/snapshot"):
            assert request.method == "GET"
            query = parse_qs(url.query)
            fixture.recommendation_reads.append(query)
            latitude = float(query["lat"][0])
            longitude = float(query["lng"][0])
            data = {
                "places": [discovered_place("지역", latitude, longitude)],
                "fetchedAt": RECOMMENDATIONS_FETCHED_AT,
                "stale": False,
            }
        elif url.path.endswith("/reverse-address"):
            data = {"address": None}
        else:
            data = []
        route.fulfill(json=data, headers={
            "Access-Control-Allow-Origin": ORIGIN,
            "Access-Control-Allow-Credentials": "true",
        })

    page.route("**/api/**", api)
    page.route("https://tiles.openfreemap.org/styles/*", lambda route: route.fulfill(json={
        "version": 8,
        "sources": {},
        "layers": [{"id": "background", "type": "background"}],
    }))
    page.route("https://tiles.openfreemap.org/backup_planet", lambda route: route.fulfill(json={
        "tilejson": "3.0.0",
        "tiles": [ORIGIN + "/qa/{z}/{x}/{y}.pbf"],
    }))
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))


def jump_map(page: Page, longitude: float, latitude: float) -> None:
    page.evaluate("""([longitude, latitude]) => {
      const element = document.querySelector('.travel-map');
      const fiber = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
      for (let node = element[fiber]; node; node = node.return) {
        for (let hook = node.memoizedState; hook; hook = hook.next) {
          const map = hook.memoizedState?.current;
          if (map?.jumpTo && map?.queryRenderedFeatures) {
            map.jumpTo({center: [longitude, latitude], zoom: 10});
            return;
          }
        }
      }
      throw new Error('Map not available');
    }""", [longitude, latitude])


def select_region(page: Page, longitude: float, latitude: float) -> None:
    jump_map(page, longitude, latitude)
    page.get_by_role("button", name="지도에서 추천 지역 선택").click()
    page.locator(".maplibregl-canvas").press("Enter")
    expect(page.get_by_label("지역 추천 목록")).to_be_visible(timeout=20_000)
    expect(page.locator(".travel-region-heading strong")).not_to_be_empty()
    control = page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기"))
    expect(control).to_be_visible()
    expect(control).to_be_enabled()


def latest_region_key(fixture: MemoApiFixture) -> str:
    binding_call = next(
        call for call in reversed(fixture.memo_requests)
        if call["method"] == "GET" and call["url"].endswith("/binding")
    )
    return binding_call["regionKey"]


def open_editor(page: Page, fixture: MemoApiFixture) -> str:
    page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기")).click()
    expect(page.locator(".linked-memo-view")).to_be_visible(timeout=10_000)
    return latest_region_key(fixture)


def replace_first_line(page: Page, content: str) -> None:
    editor = page.locator(".linked-memo-view")
    editor.locator("[data-line-id]").first.click()
    line = editor.get_by_label("라인 편집").first
    expect(line).to_be_visible()
    line.fill(content)
    expect(editor.get_by_text("저장하지 않은 변경", exact=True)).to_be_visible()


def accept_next_dialog(page: Page, action) -> str:
    messages = []

    def accept(dialog) -> None:
        messages.append(dialog.message)
        dialog.accept()

    page.once("dialog", accept)
    action()
    assert len(messages) == 1
    return messages[0]


def run_browser_test(test, fixture: MemoApiFixture, viewport: dict | None = None) -> None:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            channel="chrome",
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        page = browser.new_page(viewport=viewport or {"width": 1440, "height": 900})
        install_routes(page, fixture)
        page.goto(ORIGIN, wait_until="domcontentloaded")
        expect(page.locator(".maplibregl-canvas")).to_be_visible(timeout=20_000)
        test(page, fixture)
        assert fixture.recommendation_reads, "Region selection did not read the recommendation snapshot"
        browser.close()


def test_bind_form_uses_travel_region_mapping() -> None:
    def verify(page: Page, fixture: MemoApiFixture) -> None:
        select_region(page, 126.9780, 37.5665)
        page.get_by_role("button", name=re.compile(r".+ Todo 메모 열기")).click()
        form = page.locator("form").filter(has=page.get_by_label(re.compile("등록 키")))
        expect(form).to_be_visible(timeout=10_000)
        region_key = latest_region_key(fixture)
        expect(form).to_contain_text("travel")
        form.get_by_label(re.compile("등록 키")).fill(REGISTRATION_KEY)
        form.get_by_role("button", name=re.compile("연결")).click()
        expect(page.locator(".linked-memo-view")).to_be_visible(timeout=10_000)

        assert re.fullmatch(r"KOR:ADM2:[A-Za-z0-9._-]+", region_key), region_key
        assert len(fixture.binding_posts) == 1
        assert fixture.binding_posts[0]["regionKey"] == region_key

    run_browser_test(verify, MemoApiFixture())


def test_shared_editor_saves_body_with_base_revision() -> None:
    def verify(page: Page, fixture: MemoApiFixture) -> None:
        select_region(page, 126.9780, 37.5665)
        region_key = open_editor(page, fixture)
        content_gets_before_save = len([
            call for call in fixture.memo_requests
            if call["method"] == "GET" and "/binding" not in call["url"]
            and "/images/" not in call["url"]
        ])
        revised = "서울 일정 개정본"
        replace_first_line(page, revised)
        page.locator(".linked-memo-view").get_by_role("button", name="저장", exact=True).click()
        expect(page.locator(".linked-memo-view").get_by_text("저장됨", exact=True)).to_be_visible()

        assert len(fixture.saves) == 1
        assert fixture.saves[0]["regionKey"] == region_key
        assert fixture.saves[0]["body"] == {
            "content": revised,
            "baseRevision": INITIAL_REVISION,
        }
        content_gets_after_save = len([
            call for call in fixture.memo_requests
            if call["method"] == "GET" and "/binding" not in call["url"]
            and "/images/" not in call["url"]
        ])
        assert content_gets_after_save == content_gets_before_save, (
            "saving issued a redundant content GET instead of applying the PUT response"
        )

        page.get_by_role("button", name="Todo 메모 닫기", exact=True).click()
        open_editor(page, fixture)
        expect(page.locator(".linked-memo-view")).to_contain_text(revised)
        content_gets_after_reopen = len([
            call for call in fixture.memo_requests
            if call["method"] == "GET" and "/binding" not in call["url"]
            and "/images/" not in call["url"]
        ])
        assert content_gets_after_reopen > content_gets_before_save

    run_browser_test(verify, MemoApiFixture(connected_by_default=True))


def test_detach_and_rebind_rotate_public_link_pin() -> None:
    def verify(page: Page, fixture: MemoApiFixture) -> None:
        select_region(page, 126.9780, 37.5665)
        region_key = open_editor(page, fixture)
        expect(page.locator(f'[data-attachment-id="{ATTACHMENT_ID}"] img')).to_be_visible()
        assert any(f"/images/{ATTACHMENT_ID}" in call["url"] for call in fixture.memo_requests)
        first_link_id = fixture.link_id(region_key)

        accept_next_dialog(
            page,
            lambda: page.get_by_role("button", name="연결 해제", exact=True).click(),
        )
        form = page.locator("form").filter(has=page.get_by_label("등록 키", exact=True))
        expect(form).to_be_visible()
        form.get_by_label("등록 키", exact=True).fill(REGISTRATION_KEY)
        form.get_by_role("button", name="연결", exact=True).click()
        # The editor shell mounts before the rebound document's GET finishes.
        expect(page.locator(f'[data-attachment-id="{ATTACHMENT_ID}"] img')).to_be_visible(timeout=10_000)

        second_link_id = fixture.link_id(region_key)
        assert second_link_id != first_link_id
        assert len(fixture.binding_deletes) == 1
        assert parse_qs(urlsplit(fixture.binding_deletes[0]["url"]).query) == {
            "linkId": [first_link_id],
        }
        content_gets = [
            call for call in fixture.memo_requests
            if call["method"] == "GET" and "/binding" not in call["url"]
            and "/images/" not in call["url"]
        ]
        assert parse_qs(urlsplit(content_gets[-1]["url"]).query) == {
            "linkId": [second_link_id],
        }

    run_browser_test(verify, MemoApiFixture(connected_by_default=True, include_image=True))


def test_region_memos_are_isolated() -> None:
    def verify(page: Page, fixture: MemoApiFixture) -> None:
        select_region(page, 126.9780, 37.5665)
        seoul_key = open_editor(page, fixture)
        expect(page.locator(".linked-memo-view")).to_contain_text(f"{seoul_key} 원본 일정")
        page.get_by_role("button", name=re.compile("Todo 메모.*닫기|메모 닫기")).click()

        select_region(page, 129.0756, 35.1796)
        busan_key = open_editor(page, fixture)
        expect(page.locator(".linked-memo-view")).to_contain_text(f"{busan_key} 원본 일정")
        assert busan_key != seoul_key
        assert set(fixture.documents) == {seoul_key, busan_key}

    run_browser_test(verify, MemoApiFixture(connected_by_default=True))


def test_dirty_dismissal_discards_and_reopens_server_body() -> None:
    def verify(page: Page, fixture: MemoApiFixture) -> None:
        select_region(page, 126.9780, 37.5665)
        region_key = open_editor(page, fixture)
        replace_first_line(page, "저장하지 않을 임시 변경")
        message = accept_next_dialog(
            page,
            lambda: page.get_by_role("button", name="Todo 메모 닫기", exact=True).click(),
        )
        assert "저장하지 않은" in message
        expect(page.locator(".linked-memo-view")).to_be_hidden()

        open_editor(page, fixture)
        expect(page.locator(".linked-memo-view")).to_contain_text(f"{region_key} 원본 일정")
        assert fixture.saves == []

    run_browser_test(verify, MemoApiFixture(connected_by_default=True))


def test_mobile_modal_keeps_save_visible_without_horizontal_overflow() -> None:
    def verify(page: Page, fixture: MemoApiFixture) -> None:
        select_region(page, 126.9780, 37.5665)
        open_editor(page, fixture)
        dialog = page.get_by_role("dialog")
        save = dialog.get_by_role("button", name="저장", exact=True)
        expect(dialog).to_be_visible()
        expect(save).to_be_visible()
        page.screenshot(path=MOBILE_OPEN_SCREENSHOT, full_page=True)

        replace_first_line(page, "모바일에서 저장할 일정")
        expect(save).to_be_visible()
        page.screenshot(path=MOBILE_DIRTY_SCREENSHOT, full_page=True)
        layout = dialog.evaluate("""element => {
          const rect = element.getBoundingClientRect();
          const save = Array.from(element.querySelectorAll('button'))
            .find(button => button.textContent.trim() === '저장');
          const saveRect = save?.getBoundingClientRect();
          return {
            viewportWidth: window.innerWidth,
            documentWidth: document.documentElement.scrollWidth,
            dialogLeft: rect.left,
            dialogRight: rect.right,
            dialogClientWidth: element.clientWidth,
            dialogScrollWidth: element.scrollWidth,
            saveLeft: saveRect?.left,
            saveRight: saveRect?.right,
          };
        }""")
        assert layout["documentWidth"] <= layout["viewportWidth"], layout
        assert layout["dialogScrollWidth"] <= layout["dialogClientWidth"], layout
        assert 0 <= layout["dialogLeft"] < layout["dialogRight"] <= layout["viewportWidth"], layout
        assert 0 <= layout["saveLeft"] < layout["saveRight"] <= layout["viewportWidth"], layout

    run_browser_test(
        verify,
        MemoApiFixture(connected_by_default=True),
        viewport={"width": 390, "height": 844},
    )


if __name__ == "__main__":
    test_bind_form_uses_travel_region_mapping()
    test_shared_editor_saves_body_with_base_revision()
    test_detach_and_rebind_rotate_public_link_pin()
    test_region_memos_are_isolated()
    test_dirty_dismissal_discards_and_reopens_server_body()
    test_mobile_modal_keeps_save_visible_without_horizontal_overflow()
    print("Passed: region memo bind, save CAS, link pins, isolation, dirty reopen, and mobile layout")
