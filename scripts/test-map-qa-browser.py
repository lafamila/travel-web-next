"""Check the automated launch policy without opening any browser."""
import unittest
from unittest.mock import Mock, patch

import map_qa_browser as qa


class LaunchPolicy(unittest.TestCase):
    def test_macos_seatbelt_and_debug_mode_never_start_a_browser(self):
        for env in ({"CODEX_SANDBOX": "seatbelt"}, {"PWDEBUG": "1"}):
            with self.subTest(env=env), patch.object(qa.sys, "platform", "darwin"), patch.dict(qa.os.environ, env, clear=True):
                playwright = Mock()
                with self.assertRaises(RuntimeError):
                    qa.launch_map_browser(playwright)
                playwright.chromium.launch.assert_not_called()

    def test_supported_driver_uses_default_shell_without_channel_or_user_profile(self):
        with patch.dict(qa.os.environ, {}, clear=True), patch.object(qa, "version", return_value="1.49.1"):
            playwright = Mock()
            qa.launch_map_browser(playwright)
            args = playwright.chromium.launch.call_args.kwargs
            self.assertIs(args["headless"], True)
            self.assertNotIn("channel", args)
            self.assertNotIn("executable_path", args)


if __name__ == "__main__":
    unittest.main()
