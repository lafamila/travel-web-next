"""Intent-level locators shared by Travel map browser regressions."""

import re

from playwright.sync_api import Locator, Page, expect


SAVED_SEARCH_NAME = re.compile(r"^(?:저장한 )?장소 검색$")


def saved_search_input(page: Page) -> Locator:
    """Return the saved-place search field without depending on its layout."""
    field = page.get_by_role("textbox", name=SAVED_SEARCH_NAME)
    expect(field).to_have_count(1)
    return field


def run_saved_search(page: Page, query: str = "") -> None:
    """Explicitly submit saved-place search; initial results must stay hidden."""
    field = saved_search_input(page)
    field.fill(query)
    field.press("Enter")


def run_area_search(page: Page) -> None:
    """Run the visible-map saved search from the remote options palette."""
    command = page.get_by_role("button", name="이 지역 검색")
    if not command.is_visible():
        page.get_by_role("button", name="지도 옵션").click()
    expect(command).to_be_visible()
    command.click()


def place_results(page: Page) -> Locator:
    """Return result items from the horizontal map result carousel."""
    return page.locator("[data-place-result], .travel-result-card")


def result_carousel(page: Page) -> Locator:
    """Return the visible result carousel by its user-facing label."""
    carousel = page.get_by_label(re.compile(r"^(?:저장한 장소|지역 추천|지도 검색) (?:결과|목록)$"))
    expect(carousel).to_have_count(1)
    return carousel


def enter_region_search(page: Page) -> None:
    """Enter region-search mode and select the current map centre."""
    page.get_by_role("button", name=re.compile(r"^(?:지역 검색|지도에서 추천 지역 선택)$")).click()
    page.locator(".maplibregl-canvas").press("Enter")


def edit_open_place(page: Page) -> None:
    """Enter edit mode through the pencil command in the place drawer."""
    page.get_by_role("button", name=re.compile(r"^(?:장소 )?수정$")).click()
