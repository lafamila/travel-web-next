"""Mocked browser regression for the place detail drawer and media workflow."""

from copy import deepcopy
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from map_qa_browser import launch_map_browser


ORIGIN = "http://localhost:3043"
SCREENSHOT_DIR = Path("/tmp/travel-place-drawer-qa")


def place(place_id, name, *, owner="qa", editable=True, photos=True):
    media_urls = [f"{ORIGIN}/qa/{place_id}-media.svg"] if photos else []
    external_urls = [f"{ORIGIN}/qa/{place_id}-external.svg"] if photos else []
    return {
        "id": place_id,
        "name": name,
        "latitude": 37.5665 if place_id == "owner-place" else 37.568,
        "longitude": 126.978 if place_id == "owner-place" else 126.981,
        "category": "coffee",
        "expectation": "confident",
        "visibility": "public",
        "address": "서울시 테스트로 1",
        "description": "서버 원본 설명",
        "openingHours": "매일 09:00-18:00",
        "specialNotes": "창가 좌석 추천",
        "ownerAccountId": owner,
        "ownerName": "장소 주인",
        "isOwner": editable,
        "canEdit": editable,
        "coverMediaId": "media-1" if photos else None,
        "coverImageUrl": media_urls[0] if photos else None,
        "externalCoverImageUrl": None,
        "photoMediaIds": ["media-1"] if photos else [],
        "photoUrls": media_urls,
        "externalPhotoUrls": external_urls,
        "tags": ["quiet", "view"],
        "reviewCount": 0,
        "reviews": [],
        "deletedAt": None,
        "createdAt": "2026-01-01T00:00:00Z",
        "updatedAt": "2026-01-01T00:00:00Z",
    }


class ApiFixture:
    def __init__(self, user_id="qa"):
        self.user_id = user_id
        self.places = {
            "owner-place": place(
                "owner-place", "Owner Place", owner="qa", editable=user_id == "qa"
            ),
            "empty-place": place(
                "empty-place", "Empty Place", owner="qa", editable=user_id == "qa", photos=False
            ),
        }
        self.upload_count = 0
        self.update_payloads = []
        self.create_payloads = []
        self.review_payloads = []
        self.fail_next_update = False
        self.fail_next_detail = False

    @staticmethod
    def _headers():
        return {
            "Access-Control-Allow-Origin": ORIGIN,
            "Access-Control-Allow-Credentials": "true",
        }

    def _response_place(self, current, payload):
        media_ids = payload.get("photoMediaIds", current["photoMediaIds"])
        external_urls = payload.get("photoUrls", current["externalPhotoUrls"])
        media_urls = [f"{ORIGIN}/qa/{media_id}.svg" for media_id in media_ids]
        cover_media_id = payload.get("coverMediaId", current.get("coverMediaId"))
        result = current | payload
        result.update(
            photoMediaIds=media_ids,
            photoUrls=media_urls,
            externalPhotoUrls=external_urls,
            coverMediaId=cover_media_id,
            coverImageUrl=(
                f"{ORIGIN}/qa/{cover_media_id}.svg" if cover_media_id else payload.get("coverImageUrl")
            ),
            externalCoverImageUrl=payload.get(
                "coverImageUrl", current.get("externalCoverImageUrl")
            ),
            updatedAt="2026-01-02T00:00:00Z",
        )
        return result

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        path = url.path

        if request.method == "OPTIONS":
            route.fulfill(status=204, headers=self._headers())
            return
        if path == "/api/session/me":
            data = {"id": self.user_id, "name": "QA", "permission": "user"}
        elif path == "/api/places/reverse-address":
            data = {"address": "좌표로 찾은 주소"}
        elif path == "/api/uploads" and request.method == "POST":
            self.upload_count += 1
            upload_id = f"upload-{self.upload_count}"
            data = [{
                "id": upload_id,
                "key": f"places/{upload_id}.png",
                "url": f"{ORIGIN}/qa/{upload_id}.svg",
                "contentType": "image/png",
                "filename": f"{upload_id}.png",
            }]
        elif path == "/api/places" and request.method == "POST":
            payload = request.post_data_json
            self.create_payloads.append(payload)
            created = place("created-place", payload["name"], photos=False)
            created.update(payload)
            self.places[created["id"]] = created
            data = created
        elif path == "/api/places":
            data = list(self.places.values())
        elif path.endswith("/reviews") and request.method == "POST":
            place_id = path.split("/")[-2]
            payload = request.post_data_json
            self.review_payloads.append(payload)
            review = {
                "id": f"review-{len(self.review_payloads)}",
                "placeId": place_id,
                **payload,
                "photoUrls": [],
                "externalPhotoUrls": [],
                "authorAccountId": self.user_id,
                "authorName": "QA",
                "createdAt": "2026-01-02T00:00:00Z",
                "updatedAt": "2026-01-02T00:00:00Z",
            }
            self.places[place_id]["reviews"].append(review)
            self.places[place_id]["reviewCount"] += 1
            data = review
        elif path.startswith("/api/places/") and request.method == "PUT":
            place_id = path.split("/")[-1]
            payload = request.post_data_json
            self.update_payloads.append(payload)
            if self.fail_next_update:
                self.fail_next_update = False
                route.fulfill(
                    status=500,
                    json={"detail": "forced save failure"},
                    headers=self._headers(),
                )
                return
            self.places[place_id] = self._response_place(self.places[place_id], payload)
            data = self.places[place_id]
        elif path.startswith("/api/places/"):
            if self.fail_next_detail:
                self.fail_next_detail = False
                route.fulfill(
                    status=503,
                    json={"detail": "forced detail failure"},
                    headers=self._headers(),
                )
                return
            data = self.places[path.split("/")[-1]]
        else:
            data = []

        route.fulfill(json=deepcopy(data), headers=self._headers())


def install_routes(page, fixture):
    page.route("**/api/**", fixture.route)
    page.route(
        "https://tiles.openfreemap.org/styles/*",
        lambda route: route.fulfill(json={
            "version": 8,
            "sources": {},
            "layers": [{"id": "bg", "type": "background"}],
        }),
    )
    page.route(
        "https://tiles.openfreemap.org/backup_planet",
        lambda route: route.fulfill(json={
            "tilejson": "3.0.0",
            "tiles": [f"{ORIGIN}/qa/{{z}}/{{x}}/{{y}}.pbf"],
        }),
    )
    page.route("**/qa/**/*.pbf", lambda route: route.fulfill(status=204))
    page.route(
        "**/qa/*.svg",
        lambda route: route.fulfill(
            content_type="image/svg+xml",
            body=(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">'
                '<rect width="640" height="400" fill="#343639"/>'
                '<circle cx="320" cy="200" r="110" fill="#777a7e"/>'
                '</svg>'
            ),
        ),
    )


def capture_console_errors(page):
    errors = []
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    page.on("pageerror", lambda error: errors.append(str(error)))
    return errors


def assert_no_unexpected_console_errors(errors, expected_http_failures=0):
    resource_failures = [error for error in errors if error.startswith("Failed to load resource:")]
    unexpected = [error for error in errors if not error.startswith("Failed to load resource:")]
    assert len(resource_failures) == expected_http_failures, errors
    assert not unexpected, unexpected


def dispatch_image_paste(page, filename="pasted.png"):
    page.evaluate(
        """filename => {
          const transfer = new DataTransfer();
          transfer.items.add(new File(['image'], filename, { type: 'image/png' }));
          document.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: transfer,
            bubbles: true,
            cancelable: true,
          }));
        }""",
        filename,
    )


def dispatch_image_drop(page, gallery_label, filename="dropped.png"):
    page.get_by_label(gallery_label, exact=True).evaluate(
        """(gallery, filename) => {
          const transfer = new DataTransfer();
          transfer.items.add(new File(['image'], filename, { type: 'image/png' }));
          gallery.dispatchEvent(new DragEvent('drop', {
            dataTransfer: transfer,
            bubbles: true,
            cancelable: true,
          }));
        }""",
        filename,
    )


def test_owner_workflow(browser):
    fixture = ApiFixture("qa")
    page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    console_errors = capture_console_errors(page)
    install_routes(page, fixture)
    page.goto(ORIGIN, wait_until="domcontentloaded")
    expect(page.locator("button.travel-marker-shell")).to_have_count(2, timeout=20_000)

    page.get_by_role("button", name="Empty Place", exact=True).click()
    empty_gallery = page.get_by_label("Empty Place 사진", exact=True)
    expect(empty_gallery.locator('img[src$="/place-placeholder.svg"]')).to_have_count(1)
    expect(empty_gallery.get_by_role("button", name="장소 사진 추가", exact=True)).to_be_visible()

    fixture.fail_next_detail = True
    page.get_by_role("button", name="Owner Place", exact=True).click()
    expect(page.get_by_role("button", name="다시 시도", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_have_count(0)
    expect(page.get_by_role("button", name="장소 사진 추가", exact=True)).to_have_count(0)
    page.get_by_role("button", name="다시 시도", exact=True).click()
    expect(page.get_by_role("complementary", name="장소 상세")).to_be_visible()
    expect(page.get_by_role("heading", name="Owner Place", exact=True)).to_be_visible()
    expect(page.get_by_label("장소명", exact=True)).to_have_count(0)
    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible()
    expect(page.get_by_label("북마크됨", exact=True)).to_be_visible()
    expect(page.get_by_label("사진 선택", exact=True)).to_be_visible()
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=SCREENSHOT_DIR / "owner-read-desktop.png", full_page=True)

    page.get_by_role("button", name="Owner Place 사진 1 크게 보기", exact=True).click()
    viewer = page.get_by_role("dialog", name="Owner Place 사진 보기")
    expect(viewer).to_be_visible()
    viewer_box = viewer.locator(".place-photo-viewer").bounding_box()
    assert viewer_box and 0.60 <= viewer_box["width"] / 1440 <= 0.75, viewer_box
    expect(viewer.get_by_role("button", name="이전 사진")).to_have_count(0)
    expect(viewer.get_by_role("button", name="다음 사진")).to_be_visible()
    page.keyboard.press("ArrowRight")
    expect(viewer.get_by_text("2 / 2", exact=True)).to_be_visible()
    expect(viewer.get_by_role("button", name="다음 사진")).to_have_count(0)
    expect(viewer.get_by_role("button", name="이전 사진")).to_be_visible()
    viewer.get_by_role("button", name="사진 보기 닫기").click()

    page.get_by_role("button", name="장소 수정", exact=True).click()
    bookmark = page.get_by_role("button", name="북마크", exact=True)
    expect(bookmark).to_have_attribute("aria-pressed", "true")
    bookmark.click()
    expect(bookmark).to_have_attribute("aria-pressed", "false")
    page.get_by_label("설명", exact=True).fill("저장하면 안 되는 초안")
    page.get_by_role("button", name="취소", exact=True).click()
    expect(page.get_by_text("서버 원본 설명", exact=True)).to_be_visible()
    assert not fixture.update_payloads

    dispatch_image_drop(page, "Owner Place 사진")
    expect(page.get_by_role("button", name="Owner Place 사진 3 삭제", exact=True)).to_be_visible()
    page.get_by_role("button", name="취소", exact=True).click()

    read_gallery = page.get_by_label("Owner Place 사진", exact=True)
    read_gallery.get_by_role("button", name="2번째 사진", exact=True).click()
    add_at_end = read_gallery.get_by_role("button", name="장소 사진 추가", exact=True)
    expect(add_at_end).to_be_visible()
    with page.expect_file_chooser() as chooser:
        add_at_end.click()
    chooser.value.set_files({"name": "last-plus.png", "mimeType": "image/png", "buffer": b"image"})
    expect(page.get_by_role("button", name="Owner Place 사진 3 삭제", exact=True)).to_be_visible()
    page.get_by_role("button", name="취소", exact=True).click()

    dispatch_image_paste(page)
    paste_dialog = page.get_by_role("dialog", name="사진을 추가할까요?")
    expect(paste_dialog).to_be_visible()
    paste_dialog.get_by_role("button", name="취소", exact=True).click()
    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible()

    dispatch_image_paste(page)
    paste_dialog.get_by_role("button", name="사진 추가", exact=True).click()
    expect(page.get_by_label("장소명", exact=True)).to_be_visible()
    fixture.fail_next_update = True
    page.get_by_role("button", name="수정", exact=True).click()
    expect(page.locator(".travel-map-error")).to_contain_text("forced save failure")
    expect(page.locator('section[aria-label="Owner Place 사진"] img[src*="upload-1.svg"]')).to_be_visible()
    expect(page.locator('section[aria-label="Owner Place 사진"] img[src*="external.svg"]')).to_be_visible()
    assert fixture.upload_count == 1

    page.get_by_role("button", name="수정", exact=True).click()
    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible()
    assert fixture.upload_count == 1
    assert fixture.update_payloads[-1]["photoMediaIds"] == ["media-1", "upload-1"]

    page.get_by_role("button", name="장소 수정", exact=True).click()
    page.get_by_role("button", name="Owner Place 사진 2 삭제", exact=True).click()
    expect(page.locator('section[aria-label="Owner Place 사진"] img[src*="external.svg"]')).to_be_visible()
    page.get_by_role("button", name="취소", exact=True).click()

    page.get_by_role("button", name="지도에서 위치 선택", exact=True).click()
    page.locator(".maplibregl-canvas").click(position={"x": 700, "y": 380})
    expect(page.get_by_role("complementary", name="새 장소")).to_be_visible()
    expect(page.get_by_role("button", name="저장", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="북마크", exact=True)).to_have_attribute("aria-pressed", "false")
    page.get_by_label("장소명", exact=True).fill("취소할 새 장소")
    page.get_by_role("button", name="취소", exact=True).click()
    expect(page.get_by_role("complementary", name="새 장소")).to_have_count(0)
    assert not fixture.create_payloads

    page.get_by_role("button", name="지도에서 위치 선택", exact=True).click()
    page.locator(".maplibregl-canvas").click(position={"x": 720, "y": 390})
    page.get_by_label("장소명", exact=True).fill("저장한 새 장소")
    page.get_by_role("button", name="저장", exact=True).click()
    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_be_visible()
    assert fixture.create_payloads[-1]["name"] == "저장한 새 장소"

    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=SCREENSHOT_DIR / "owner-desktop.png", full_page=True)
    assert_no_unexpected_console_errors(console_errors, expected_http_failures=2)
    page.close()


def test_friend_read_and_review(browser):
    fixture = ApiFixture("friend")
    page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    console_errors = capture_console_errors(page)
    install_routes(page, fixture)
    page.goto(ORIGIN, wait_until="domcontentloaded")
    expect(page.locator("button.travel-marker-shell")).to_have_count(2, timeout=20_000)
    page.get_by_role("button", name="Owner Place", exact=True).click()

    expect(page.get_by_role("button", name="장소 수정", exact=True)).to_have_count(0)
    expect(page.get_by_label("북마크됨", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="장소 사진 추가", exact=True)).to_have_count(0)
    expect(page.get_by_label("장소명", exact=True)).to_have_count(0)
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=SCREENSHOT_DIR / "friend-read-mobile.png", full_page=True)
    dispatch_image_paste(page, "friend.png")
    expect(page.get_by_role("dialog", name="사진을 추가할까요?")).to_have_count(0)

    page.get_by_role("button", name="후기 추가", exact=True).click()
    page.get_by_label("한줄 요약", exact=True).fill("친구 후기")
    page.get_by_label("후기 내용", exact=True).fill("읽기 전용 장소에도 후기는 남길 수 있습니다.")
    page.get_by_role("button", name="후기 저장", exact=True).click()
    expect(page.get_by_text("친구 후기", exact=True)).to_be_visible()
    assert len(fixture.review_payloads) == 1
    assert not fixture.update_payloads

    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=SCREENSHOT_DIR / "friend-mobile.png", full_page=True)
    page.get_by_role("button", name="장소 상세 뒤로", exact=True).click()
    expect(page.get_by_role("complementary", name="장소 상세")).to_have_count(0)
    assert_no_unexpected_console_errors(console_errors)
    page.close()


def test_lightbox_long_album(browser):
    fixture = ApiFixture()
    album = [f"{ORIGIN}/qa/album-{i}.svg" for i in range(20)]
    fixture.places["owner-place"].update(photoUrls=album, coverImageUrl=album[0],
                                         externalPhotoUrls=[], photoMediaIds=[f"album-{i}" for i in range(20)])
    page = browser.new_page(viewport={"width": 1280, "height": 800}, reduced_motion="no-preference")
    install_routes(page, fixture)
    page.goto(ORIGIN, wait_until="domcontentloaded")
    page.get_by_role("button", name="Owner Place", exact=True).click()
    page.get_by_role("button", name="Owner Place 사진 14 크게 보기", exact=True).click()
    viewer = page.get_by_role("dialog", name="Owner Place 사진 보기")
    expect(viewer).to_be_visible()
    expect(viewer.locator('button[aria-current="true"]')).to_have_attribute("aria-label", "14번째 사진")
    page.keyboard.press("ArrowRight")
    expect(viewer.locator('button[aria-current="true"]')).to_have_attribute("aria-label", "15번째 사진")
    # Wait through actual scroll settling, not just the initial button handler.
    page.wait_for_function("""() => {
      const track = document.querySelector('dialog .place-photo-viewer__viewport');
      const item = track?.querySelector('[data-viewer-index="14"]');
      if (!item) return false;
      const a = track.getBoundingClientRect(), b = item.getBoundingClientRect();
      return Math.abs((a.left + a.width / 2) - (b.left + b.width / 2)) < 3;
    }""")
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Tab")
    assert viewer.evaluate("node => node.matches(':modal') && node.contains(document.activeElement)")
    page.keyboard.press("Escape")
    expect(viewer).to_have_count(0)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = launch_map_browser(playwright)
        test_owner_workflow(browser)
        test_friend_read_and_review(browser)
        test_lightbox_long_album(browser)
        browser.close()
    print("Passed: place drawer read/edit/media/review workflows")
