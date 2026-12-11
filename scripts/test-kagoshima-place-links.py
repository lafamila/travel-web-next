"""Deterministic browser regression for the two Kagoshima Google place links.

The app runs against in-memory Playwright routes only. No real session,
credentials, API writes, or Google requests are used.
"""

from copy import deepcopy
from dataclasses import dataclass, field
import re
from urllib.parse import urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright

from map_qa_browser import launch_map_browser
from map_qa_intents import saved_search_input


ORIGIN = "http://localhost:3043"
OWNER_ID = "qa-travel-owner"
DESKTOP = {"width": 1440, "height": 900}
COMPACT = {"width": 390, "height": 844}

CAFE_LINK = "https://maps.app.goo.gl/cN6A1q9qfFy4M8Vx6"
HOTEL_LINK = "https://maps.app.goo.gl/p8zJQh84zygY1v6RA"

CAFE_ID = "0x353e60aaa2e55555:0x7c27368c03dcd76c"
HOTEL_ID = "0x353e675531c95753:0x7df28fcee10a23a1"
CAFE_COORDS = (31.5906377, 130.5545533)
HOTEL_COORDS = (31.5901196, 130.5531487)
HOTEL_CAMERA = (31.5900501, 130.5529496)

CAFE_FINAL_URL = (
    "https://www.google.com/maps/place/"
    "%EC%BD%94%EB%A9%94%EB%8B%A4%EC%BB%A4%ED%94%BC+"
    "%EC%B9%B4%EA%B3%A0%EC%8B%9C%EB%A7%88+%ED%85%90%EB%AA%AC%EC%B9%B8%EC%A0%90/"
    "@31.5903737,130.5534864,19.24z/data="
    "!3m1!5s0x353e60aaa2d6a0b9:0x9264263aeb828ca0"
    "!4m7!3m6!1s0x353e60aaa2e55555:0x7c27368c03dcd76c"
    "!8m2!3d31.5906377!4d130.5545533!16s%2Fg%2F11f2wc2hqw"
)
HOTEL_FINAL_URL = (
    "https://www.google.com/maps/place/"
    "%EB%A0%98+%EA%B0%80%EA%B3%A0%EC%8B%9C%EB%A7%88/"
    "@31.5900501,130.5529496,19.24z/data="
    "!4m9!3m8!1s0x353e675531c95753:0x7df28fcee10a23a1"
    "!5m2!4m1!1i2!8m2!3d31.5901196!4d130.5531487"
    "!16s%2Fg%2F1tj1pvhp"
)

RESOLVED_LINKS = {
    CAFE_LINK: {
        "provider": "google",
        "resolvedUrl": CAFE_FINAL_URL,
        "sourcePlaceId": CAFE_ID,
        "name": "코메다커피 카고시마 텐몬칸점",
        "address": "일본 가고시마현 가고시마시 히가시센고쿠초",
        "latitude": CAFE_COORDS[0],
        "longitude": CAFE_COORDS[1],
        "openingHours": "매일 07:00-23:00",
        "primaryType": "카페",
    },
    HOTEL_LINK: {
        "provider": "google",
        "resolvedUrl": HOTEL_FINAL_URL,
        "sourcePlaceId": HOTEL_ID,
        "name": "렘 가고시마",
        "address": "일본 가고시마현 가고시마시 히가시센고쿠초",
        "latitude": HOTEL_COORDS[0],
        "longitude": HOTEL_COORDS[1],
        "openingHours": None,
        "primaryType": "호텔",
    },
}


def saved_place(place_id: str, name: str, latitude: float, longitude: float) -> dict:
    return {
        "id": place_id,
        "name": name,
        "latitude": latitude,
        "longitude": longitude,
        "category": "stay",
        "expectation": "ordinary",
        "visibility": "public",
        "address": "가고시마시 히가시센고쿠초",
        "description": "",
        "openingHours": "",
        "specialNotes": "",
        "ownerAccountId": OWNER_ID,
        "ownerLoginId": OWNER_ID,
        "ownerName": OWNER_ID,
        "isOwner": True,
        "canEdit": True,
        "reviewCount": 0,
        "reviews": [],
        "tags": [],
        "photoUrls": [],
        "photoMediaIds": [],
        "externalPhotoUrls": [],
        "deletedAt": None,
        "createdAt": "2026-01-01T00:00:00Z",
        "updatedAt": "2026-01-01T00:00:00Z",
    }


@dataclass
class KagoshimaFixture:
    places: dict[str, dict] = field(default_factory=lambda: {
        "legacy-hotel": saved_place(
            "legacy-hotel",
            "렘 가고시마",
            31.5901200,
            130.5531490,
        ),
    })
    resolve_requests: list[str] = field(default_factory=list)
    place_posts: list[dict] = field(default_factory=list)
    unexpected_writes: list[tuple[str, str]] = field(default_factory=list)

    @staticmethod
    def headers() -> dict[str, str]:
        return {
            "Access-Control-Allow-Origin": ORIGIN,
            "Access-Control-Allow-Credentials": "true",
        }

    def api(self, route: Route) -> None:
        request = route.request
        path = urlsplit(request.url).path
        headers = self.headers()

        if request.method == "OPTIONS":
            route.fulfill(status=204, headers=headers)
            return
        if path == "/api/session/me":
            data = {
                "id": OWNER_ID,
                "loginId": OWNER_ID,
                "name": OWNER_ID,
                "permission": "superadmin",
            }
        elif path == "/api/places/resolve-map-link" and request.method == "POST":
            source_url = request.post_data_json["url"]
            assert source_url in RESOLVED_LINKS, source_url
            self.resolve_requests.append(source_url)
            data = RESOLVED_LINKS[source_url]
        elif path == "/api/places" and request.method == "POST":
            payload = request.post_data_json
            self.place_posts.append(payload)
            created = saved_place(
                "saved-cafe",
                payload["name"],
                payload["latitude"],
                payload["longitude"],
            ) | payload
            self.places[created["id"]] = created
            data = created
        elif path == "/api/places" and request.method == "GET":
            data = list(self.places.values())
        elif path.startswith("/api/places/") and request.method == "GET":
            place_id = path.rsplit("/", 1)[-1]
            assert place_id in self.places, path
            data = self.places[place_id]
        elif request.method != "GET":
            self.unexpected_writes.append((request.method, path))
            route.fulfill(status=500, json={"detail": "unexpected fixture write"}, headers=headers)
            return
        else:
            data = []

        route.fulfill(json=deepcopy(data), headers=headers)


def install_routes(page: Page, fixture: KagoshimaFixture) -> None:
    page.route("**/api/**", fixture.api)
    page.route(
        "https://tiles.openfreemap.org/styles/*",
        lambda route: route.fulfill(json={
            "version": 8,
            "sources": {},
            "layers": [{"id": "background", "type": "background"}],
        }),
    )
    page.route(
        "https://tiles.openfreemap.org/backup_planet",
        lambda route: route.fulfill(json={
            "tilejson": "3.0.0",
            "tiles": [ORIGIN + "/qa/{z}/{x}/{y}.pbf"],
        }),
    )
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))


def submit_link(page: Page, url: str) -> None:
    search = saved_search_input(page)
    search.fill(url)
    search.press("Enter")


def wait_for_resolve(page: Page, fixture: KagoshimaFixture, count: int) -> None:
    for _ in range(50):
        if len(fixture.resolve_requests) >= count:
            return
        page.wait_for_timeout(100)
    alerts = page.get_by_role("alert").all_inner_texts()
    raise AssertionError(
        f"Expected {count} resolve requests, got {fixture.resolve_requests}; alerts={alerts}"
    )


def assert_target_coordinates(payload: dict) -> None:
    assert abs(payload["latitude"] - CAFE_COORDS[0]) < 0.000001, payload
    assert abs(payload["longitude"] - CAFE_COORDS[1]) < 0.000001, payload
    assert abs(payload["latitude"] - 31.5903737) > 0.0001, payload
    assert abs(payload["longitude"] - 130.5534864) > 0.0001, payload


def test_viewport(browser, viewport: dict[str, int], compact: bool) -> None:
    fixture = KagoshimaFixture()
    page = browser.new_page(viewport=viewport, reduced_motion="reduce")
    dialogs: list[str] = []

    def dismiss_unexpected_dialog(dialog) -> None:
        dialogs.append(dialog.message)
        dialog.dismiss()

    page.on("dialog", dismiss_unexpected_dialog)
    install_routes(page, fixture)
    page.goto(ORIGIN, wait_until="domcontentloaded")
    expect(page.locator("button.travel-marker-shell")).to_have_count(1, timeout=20_000)

    submit_link(page, CAFE_LINK)
    wait_for_resolve(page, fixture, 1)
    expect(page.get_by_role("heading", name="렘 가고시마", exact=True)).to_have_count(0)
    if compact:
        expect(page.get_by_role("heading", name=RESOLVED_LINKS[CAFE_LINK]["name"], exact=True)).to_be_visible(timeout=20_000)
        expect(page.get_by_role("button", name="장소 저장", exact=True)).to_be_visible()
        page.get_by_role("button", name="장소 저장", exact=True).click()
    else:
        expect(page.get_by_role("complementary", name="새 장소", exact=True)).to_be_visible(timeout=20_000)
        expect(page.get_by_label("장소명", exact=True)).to_have_value(RESOLVED_LINKS[CAFE_LINK]["name"])
        expect(page.get_by_role("button", name="장소 수정", exact=True)).to_have_count(0)
        page.get_by_role("button", name="저장", exact=True).click()

    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible(timeout=20_000)
    assert len(fixture.place_posts) == 1, fixture.place_posts
    cafe_payload = fixture.place_posts[0]
    assert cafe_payload["sourceProvider"] == "google", cafe_payload
    assert cafe_payload["sourcePlaceId"] == CAFE_ID, cafe_payload
    assert_target_coordinates(cafe_payload)

    close_name = "장소 상세 뒤로" if compact else "장소 상세 닫기"
    page.get_by_role("button", name=close_name, exact=True).click()
    submit_link(page, HOTEL_LINK)
    wait_for_resolve(page, fixture, 2)

    expect(page.get_by_role("heading", name="렘 가고시마", exact=True)).to_be_visible(timeout=20_000)
    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name=re.compile(r"^(?:장소 )?저장$"))).to_have_count(0)
    assert fixture.resolve_requests == [CAFE_LINK, HOTEL_LINK], fixture.resolve_requests
    assert len(fixture.place_posts) == 1, fixture.place_posts
    assert len(fixture.places) == 2, fixture.places
    assert not fixture.unexpected_writes, fixture.unexpected_writes
    assert not dialogs, dialogs
    assert fixture.places["legacy-hotel"]["latitude"] != HOTEL_CAMERA[0]
    assert fixture.places["legacy-hotel"]["longitude"] != HOTEL_CAMERA[1]
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        test_viewport(browser, DESKTOP, compact=False)
        test_viewport(browser, COMPACT, compact=True)
        browser.close()
    print("Passed: Kagoshima Google cafe create and legacy hotel reuse on desktop and compact layouts")
