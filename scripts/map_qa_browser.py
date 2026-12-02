"""Launch Travel map QA in Playwright's headless shell, never desktop Chrome."""
import os
import sys
from importlib.metadata import version


def launch_map_browser(playwright):
    if sys.platform == "darwin" and os.environ.get("CODEX_SANDBOX") == "seatbelt":
        raise RuntimeError("Browser QA requires approved execution outside the macOS Codex sandbox.")
    if os.environ.get("PWDEBUG") not in (None, "", "0"):
        raise RuntimeError("Headed/debug browsers are not used for unattended map QA.")
    if tuple(int(part) for part in version("playwright").split(".")[:2]) < (1, 49):
        raise RuntimeError("Install Playwright >=1.49 with its matching Chromium headless shell.")
    # No branded channel or executable override. The driver selects its matching
    # headless-shell revision and fails if missing, without falling back to a GUI app.
    return playwright.chromium.launch(
        headless=True,
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    )
