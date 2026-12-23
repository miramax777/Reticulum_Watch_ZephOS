"""Checks of tools/ci/make_site.py on synthetic packages (no network, no zeus).

    python3 -I tools/ci/test_make_site.py      (needs segno: pip install -r tools/ci/requirements.txt)
"""
import io
import json
import os
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_site  # noqa: E402


def zip_bytes(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


def fake_zab(folder, version="0.12.1", code=33, zpks=1, mode="preview"):
    app_json = json.dumps({"app": {"appId": 1198683, "appName": "Reticulim Watch",
                                   "version": {"code": code, "name": version}},
                           "packageInfo": {"mode": mode, "timeStamp": 1798025093, "expiredTime": 172800}})
    zpk = zip_bytes({"device.zip": zip_bytes({"app.json": app_json}), "app-side.zip": zip_bytes({"app.json": app_json})})
    files = {f"{i:032x}.zpk": zpk for i in range(zpks)}
    files["manifest.json"] = "{}"
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, f"1198683-Reticulim_Watch-{version}-1.zab"), "wb") as f:
        f.write(zip_bytes(files))
    return zpk


class MakeSiteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def path(self, *parts):
        return os.path.join(self.root, *parts)

    def test_links(self):
        https, zpkd1 = make_site.links("https://miramax777.github.io/Reticulum_Watch_ZephOS", "stable")
        self.assertEqual(https, "https://miramax777.github.io/Reticulum_Watch_ZephOS/install/stable/reticulim-watch.zip")
        self.assertEqual(zpkd1, "zpkd1://miramax777.github.io/Reticulum_Watch_ZephOS/install/stable/reticulim-watch.zip")
        with self.assertRaises(make_site.SiteError):
            make_site.links("http://example.org/", "dev")

    def test_two_channels(self):
        zpk = fake_zab(self.path("stable"))
        fake_zab(self.path("dev"), version="0.12.2", code=34)
        out = self.path("site")
        summary = make_site.build_site(out, "https://example.github.io/repo/", "owner/repo", [
            ("stable", self.path("stable"), "v0.12.1", "a" * 40),
            ("dev", self.path("dev"), "main", "b" * 40)])
        self.assertEqual(summary["stable"]["version"], "0.12.1")
        self.assertEqual(summary["dev"]["version_code"], 34)
        with open(os.path.join(out, "install", "stable", "reticulim-watch.zip"), "rb") as f:
            self.assertEqual(f.read(), zpk)  # the .zpk itself, as `zeus preview --local` serves it
        for name in ("qr.svg", "qr.png", "channel.json", "reticulim-watch-0.12.1.zab"):
            self.assertTrue(os.path.exists(os.path.join(out, "install", "stable", name)), name)
        page = open(os.path.join(out, "index.html"), encoding="utf-8").read()
        self.assertIn("zpkd1://example.github.io/repo/install/dev/reticulim-watch.zip", page)
        self.assertIn("<svg", page)
        # the inline QR code scales with the page (viewBox) instead of being cut to a fixed size
        svg = page[page.index("<svg"):page.index(">", page.index("<svg"))]
        self.assertIn("viewBox", svg)
        self.assertNotIn("width=", svg)
        self.assertNotIn("No stable release yet", page)
        self.assertTrue(os.path.exists(os.path.join(out, ".nojekyll")))

    def test_dev_only(self):
        fake_zab(self.path("dev"))
        out = self.path("site")
        make_site.build_site(out, "https://example.github.io/repo/", "owner/repo",
                             [("dev", self.path("dev"), "main", "c" * 40)])
        self.assertIn("No stable release yet", open(os.path.join(out, "index.html"), encoding="utf-8").read())

    def test_tag_must_match_version(self):
        fake_zab(self.path("stable"), version="0.12.1")
        with self.assertRaisesRegex(make_site.SiteError, "does not match"):
            make_site.build_site(self.path("site"), "https://example.github.io/repo/", "",
                                 [("stable", self.path("stable"), "v0.12.0", "d" * 40)])

    def test_production_package_refused(self):
        # the Zepp app says "Only preview packages are supported" for a `zeus build` package (23 Dec 2026)
        fake_zab(self.path("dev"), mode="production")
        with self.assertRaisesRegex(make_site.SiteError, "Only preview packages"):
            make_site.build_site(self.path("site"), "https://example.github.io/repo/", "",
                                 [("dev", self.path("dev"), "main", "0" * 40)])

    def test_one_device_package_only(self):
        fake_zab(self.path("dev"), zpks=2)
        with self.assertRaisesRegex(make_site.SiteError, "expected one .zpk"):
            make_site.build_site(self.path("site"), "https://example.github.io/repo/", "",
                                 [("dev", self.path("dev"), "main", "e" * 40)])

    def test_cli_reports_errors(self):
        os.makedirs(self.path("empty"))
        code = make_site.main(["--out", self.path("site"), "--base-url", "https://x.github.io/r/",
                               "--channel", "dev", self.path("empty"), "main", "f" * 40])
        self.assertEqual(code, 1)


if __name__ == "__main__":
    unittest.main()
