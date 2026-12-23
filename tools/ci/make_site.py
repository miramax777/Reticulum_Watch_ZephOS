#!/usr/bin/env python3
"""Builds the public install site of Reticulim Watch (GitHub Pages) from built .zab packages.

    python3 -I tools/ci/make_site.py --out _site \
        --base-url https://miramax777.github.io/Reticulum_Watch_ZephOS/ \
        --repo miramax777/Reticulum_Watch_ZephOS \
        --channel stable build/stable v0.12.1 <commit sha> \
        --channel dev build/dev main <commit sha>

Each channel directory holds exactly one .zab built in Zeus's preview mode (tools/ci/build-preview.cjs;
the Zepp app refuses a `zeus build` package from a QR code). For every channel the site
gets the watch package (the .zpk inside the .zab, served as a .zip like `zeus preview --local`
does), the .zab itself, a QR code with a `zpkd1://` link to the package, and channel.json.
The Zepp app (Developer Mode -> Scan) turns `zpkd1://` into `https://`, downloads the package
and installs it on the watch. The workflow .github/workflows/build-and-publish.yml runs this.

Needs Python 3.9+ and segno (QR codes, pure Python): pip install -r tools/ci/requirements.txt
"""
import argparse
import datetime
import html
import io
import json
import os
import sys
import zipfile

PACKAGE = "reticulim-watch.zip"
CHANNELS = {
    "stable": ("Stable", "The latest release (the newest v* tag). Recommended."),
    "dev": ("Development", "The newest commit on the main branch. May be unfinished or broken."),
}
FIRMWARE_URL = "https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114"


class SiteError(Exception):
    pass


# ---- reading a package ----------------------------------------------------------------------
def find_zab(folder):
    zabs = sorted(f for f in os.listdir(folder) if f.endswith(".zab"))
    if len(zabs) != 1:
        raise SiteError(f"{folder}: expected exactly one .zab, found {len(zabs)}: {zabs}")
    return os.path.join(folder, zabs[0])


def read_package(zab_path):
    """The facts of one .zab: version, appId, the package stamp and the .zpk bytes."""
    with zipfile.ZipFile(zab_path) as zab:
        zpks = [n for n in zab.namelist() if n.endswith(".zpk")]
        if len(zpks) != 1:
            raise SiteError(f"{zab_path}: expected one .zpk (one device target), found {len(zpks)}")
        zpk = zab.read(zpks[0])
    with zipfile.ZipFile(io.BytesIO(zpk)) as inner:
        if "device.zip" not in inner.namelist():
            raise SiteError(f"{zab_path}: the .zpk has no device.zip")
        device = inner.read("device.zip")
    with zipfile.ZipFile(io.BytesIO(device)) as dev:
        names = [n for n in dev.namelist() if n.endswith("app.json")]
        if not names:
            raise SiteError(f"{zab_path}: device.zip has no app.json")
        app_json = json.loads(dev.read(sorted(names, key=len)[0]))
    app = app_json.get("app", {})
    info = app_json.get("packageInfo", {})
    version = app.get("version", {})
    return {
        "app_id": app.get("appId"),
        "app_name": app.get("appName", ""),
        "version_name": str(version.get("name", "")),
        "version_code": version.get("code"),
        "stamp": info.get("timeStamp"),
        "expires_after_s": info.get("expiredTime"),
        "mode": info.get("mode", ""),
        "zpk": zpk,
        "zab_name": os.path.basename(zab_path),
    }


def check_mode(zab_name, mode):
    """The Zepp app installs a directly linked package only if it was built in preview mode."""
    if mode != "preview":
        raise SiteError(f"{zab_name}: built in mode {mode!r}; the Zepp app refuses such a package from a QR code "
                        f"(\"Only preview packages are supported\"). Build it with tools/ci/build-preview.cjs")


def check_ref(channel, ref, version_name):
    """A stable build must come from the tag v<version name of app.json>."""
    if channel != "stable":
        return
    if ref != "v" + version_name:
        raise SiteError(f"stable channel: tag {ref!r} does not match app.json version {version_name!r} "
                        f"(expected tag v{version_name})")


# ---- links ----------------------------------------------------------------------------------
def normalise_base(base_url):
    base = base_url.strip()
    if not base.startswith("https://"):
        raise SiteError(f"base URL must be https:// (the Zepp app downloads over https): {base_url!r}")
    return base.rstrip("/") + "/"


def links(base_url, channel):
    """(https URL of the package, zpkd1:// URL for the QR code)."""
    https = normalise_base(base_url) + f"install/{channel}/{PACKAGE}"
    return https, "zpkd1://" + https[len("https://"):]


def utc(stamp):
    if not isinstance(stamp, (int, float)):
        return "unknown"
    return datetime.datetime.fromtimestamp(stamp, datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


# ---- writing --------------------------------------------------------------------------------
def write_channel(out, base_url, repo, channel, folder, ref, sha):
    import segno  # only needed when writing

    pkg = read_package(find_zab(folder))
    check_mode(pkg["zab_name"], pkg["mode"])
    check_ref(channel, ref, pkg["version_name"])
    https, zpkd1 = links(base_url, channel)
    target = os.path.join(out, "install", channel)
    os.makedirs(target, exist_ok=True)
    with open(os.path.join(target, PACKAGE), "wb") as f:
        f.write(pkg["zpk"])
    zab_name = f"reticulim-watch-{pkg['version_name']}.zab"
    with open(os.path.join(target, zab_name), "wb") as f, open(find_zab(folder), "rb") as src:
        f.write(src.read())
    qr = segno.make(zpkd1, error="m", micro=False)
    qr.save(os.path.join(target, "qr.svg"), scale=8, border=4, dark="#000000", light="#ffffff")
    qr.save(os.path.join(target, "qr.png"), scale=8, border=4, dark="#000000", light="#ffffff")
    meta = {
        "channel": channel,
        "version": pkg["version_name"],
        "version_code": pkg["version_code"],
        "app_id": pkg["app_id"],
        "ref": ref,
        "commit": sha,
        "commit_url": f"https://github.com/{repo}/commit/{sha}" if repo and sha else "",
        "package_mode": pkg["mode"],
        "package_stamp": pkg["stamp"],
        "package_stamp_utc": utc(pkg["stamp"]),
        "package_expires_after_s": pkg["expires_after_s"],
        "package_url": https,
        "zpkd1": zpkd1,
        "zab": zab_name,
        "built_from": pkg["zab_name"],
    }
    with open(os.path.join(target, "channel.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    # omitsize: a viewBox instead of a fixed width/height, so the page's CSS scales the code as a whole
    # (with a fixed 294 px size inside a 260 px box the right and bottom edges were cut off, 23 Dec 2026)
    meta["qr_svg"] = qr.svg_inline(scale=6, border=4, dark="#000000", light="#ffffff", omitsize=True)
    return meta


def channel_card(meta):
    title, note = CHANNELS[meta["channel"]]
    e = html.escape
    commit = meta["commit"][:7] if meta["commit"] else "?"
    commit_html = f'<a href="{e(meta["commit_url"])}">{e(commit)}</a>' if meta["commit_url"] else e(commit)
    return f"""
    <section class="card" id="{e(meta['channel'])}">
      <h2>{e(title)} · {e(meta['version'])}</h2>
      <p class="dim">{e(note)}</p>
      <div class="qr">{meta['qr_svg']}</div>
      <p class="mono">{e(meta['zpkd1'])}</p>
      <table>
        <tr><th>Version</th><td>{e(meta['version'])} (code {e(str(meta['version_code']))})</td></tr>
        <tr><th>Built from</th><td>{e(meta['ref'])} · commit {commit_html}</td></tr>
        <tr><th>Package stamp</th><td>{e(meta['package_stamp_utc'])}</td></tr>
      </table>
      <p class="dl">Files: <a href="install/{e(meta['channel'])}/{PACKAGE}">package for the QR ({PACKAGE})</a> ·
        <a href="install/{e(meta['channel'])}/{e(meta['zab'])}">{e(meta['zab'])}</a> ·
        <a href="install/{e(meta['channel'])}/qr.png">QR as PNG</a> ·
        <a href="install/{e(meta['channel'])}/channel.json">channel.json</a></p>
    </section>"""


def page(metas, repo, generated):
    e = html.escape
    by = {m["channel"]: m for m in metas}
    repo_url = f"https://github.com/{repo}" if repo else ""
    cards = "".join(channel_card(by[c]) for c in ("stable", "dev") if c in by)
    no_stable = "" if "stable" in by else """
    <section class="card warn"><h2>No stable release yet</h2>
      <p>There is no release tag yet, so only the development build is offered.</p></section>"""
    readme = f'<a href="{e(repo_url)}#readme">README</a>' if repo_url else "README"
    releases = f'<a href="{e(repo_url)}/releases">releases</a>' if repo_url else "releases"
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reticulim Watch · install on Amazfit Bip 6</title>
<style>
  body {{ background:#0a120d; color:#d4ffd8; font-family: -apple-system, "Segoe UI", Roboto, "DejaVu Sans", sans-serif;
         margin:0; padding:24px; line-height:1.5; }}
  main {{ max-width: 920px; margin: 0 auto; }}
  h1 {{ color:#69ff76; margin-top:0; }}
  h2 {{ color:#69ff76; font-size:1.2em; margin:0 0 6px 0; }}
  a {{ color:#69ff76; }}
  .dim {{ color:#8fc89b; }}
  .cards {{ display:flex; flex-wrap:wrap; gap:18px; }}
  .card {{ background:#101c14; border:1px solid #2f6b3b; border-radius:12px; padding:18px; flex:1 1 380px; }}
  .warn {{ border-color:#ff9a2e; }}
  .warn h2 {{ color:#ff9a2e; }}
  .qr {{ background:#fff; width:280px; max-width:100%; margin:14px auto; padding:0; border-radius:10px;
         overflow:hidden; line-height:0; }}
  .qr svg {{ display:block; width:100%; height:auto; aspect-ratio:1 / 1; }}
  .mono {{ font-family: ui-monospace, Menlo, Consolas, monospace; font-size:0.85em; word-break:break-all; color:#8fc89b; }}
  .card .mono {{ text-align:center; }}
  table {{ border-collapse:collapse; margin:8px 0; }}
  th {{ text-align:left; color:#8fc89b; font-weight:normal; padding:2px 12px 2px 0; }}
  ol li, ul li {{ margin:4px 0; }}
  .dl {{ font-size:0.9em; }}
  footer {{ color:#8fc89b; font-size:0.85em; margin-top:28px; }}
</style>
</head>
<body>
<main>
  <h1>Reticulim Watch · install on Amazfit Bip 6</h1>
  <p>A Reticulum / LXMF messenger client for the watch. It talks over Bluetooth to a
     <b>Heltec Mesh Node T114 V2</b> running the
     <a href="{FIRMWARE_URL}">companion node firmware</a>. <b>Without that node the app can do nothing.</b></p>

  <section class="card warn">
    <h2>Before you scan</h2>
    <ul>
      <li>You need: an <b>Amazfit Bip 6</b> bound to the <b>Zepp app</b> on your phone, and a T114 with the
          <a href="{FIRMWARE_URL}">companion firmware</a>.</li>
      <li>This is <b>not</b> the Zepp app store: the app is installed through the Zepp app's <b>Developer Mode</b>.
          It is an unofficial channel; Zepp can change how it works.</li>
      <li>When it downloads a package from a QR code, the Zepp app sends <b>your Zepp account token</b> to the
          server that hosts the file (here GitHub Pages, <span class="mono">github.io</span>). Only scan QR codes
          from sources you trust.</li>
      <li>Installing a new build <b>replaces</b> the app and <b>wipes its data</b> on the watch (chats, aliases,
          positions, settings). The Bluetooth pairing with the node stays.</li>
      <li>Packages carry a time stamp and the Zepp app may refuse old ones, so this page is rebuilt every day.
          If an install fails, reload the page and scan again.</li>
      <li>Tested with the Zepp app on Android. iPhone is not tested yet.</li>
    </ul>
  </section>

  <h2 style="margin-top:22px">Install in four steps</h2>
  <ol>
    <li>Zepp app: <b>Profile → Settings → About</b>, tap the Zepp logo 7 times until Developer Mode is switched on.</li>
    <li>Zepp app: <b>Profile → your Bip 6 → Developer Mode</b> (at the bottom of the device page) → <b>+</b> / menu → <b>Scan</b>.</li>
    <li>Open this page on <b>another screen</b> (computer, tablet) and scan one of the QR codes below with the phone.
        Keep the phone's Bluetooth on until the watch shows the app as installed.</li>
    <li>Fully restart the watch (hold the button 5 s → Restart). Open <b>Reticulim Watch</b> →
        Settings → Device pairing. For the very first pairing the watch must be freshly restarted
        (details in the {readme}).</li>
  </ol>

  <div class="cards">{no_stable}{cards}
  </div>

  <footer>
    <p>Generated {e(generated)} by the GitHub Actions workflow of {f'<a href="{e(repo_url)}">{e(repo)}</a>' if repo_url else 'this repository'}.
       Older versions and the raw .zab packages: {releases}. License: MIT.</p>
  </footer>
</main>
</body>
</html>
"""


def build_site(out, base_url, repo, channels, now=None):
    if not channels:
        raise SiteError("no channel given")
    seen = set()
    os.makedirs(out, exist_ok=True)
    metas = []
    for name, folder, ref, sha in channels:
        if name not in CHANNELS:
            raise SiteError(f"unknown channel {name!r} (use: {', '.join(CHANNELS)})")
        if name in seen:
            raise SiteError(f"channel {name!r} given twice")
        seen.add(name)
        metas.append(write_channel(out, base_url, repo, name, folder, ref, sha))
    generated = utc((now or datetime.datetime.now(datetime.timezone.utc)).timestamp())
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8") as f:
        f.write(page(metas, repo, generated))
    summary = {m["channel"]: {k: v for k, v in m.items() if k != "qr_svg"} for m in metas}
    with open(os.path.join(out, "channels.json"), "w", encoding="utf-8") as f:
        json.dump({"generated": generated, "channels": summary}, f, indent=2)
    open(os.path.join(out, ".nojekyll"), "w").close()  # serve files as they are
    return summary


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", required=True, help="output folder (the Pages artifact)")
    ap.add_argument("--base-url", required=True, help="public https URL of the site")
    ap.add_argument("--repo", default="", help="owner/name for links")
    ap.add_argument("--channel", nargs=4, action="append", metavar=("NAME", "DIR", "REF", "SHA"),
                    help="a built channel: stable|dev, folder with one .zab, git ref, commit sha")
    args = ap.parse_args(argv)
    try:
        summary = build_site(args.out, args.base_url, args.repo, args.channel or [])
    except SiteError as err:
        print(f"make_site: {err}", file=sys.stderr)
        return 1
    for name, meta in summary.items():
        print(f"{name}: {meta['version']} ({meta['ref']}) -> {meta['zpkd1']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
