"""Renders the schematic menu GIFs of README.en.md into docs/img.

    python3 -I tools/docs/make_mockups.py      (needs Pillow and the DejaVu Sans fonts)

The pictures are redrawn from the app's own layout constants and English strings; they are
mock-ups, not photographs. Real screenshots go to docs/img/screens/ (see README.en.md).
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image, ImageDraw  # noqa: E402

import mock_kit as k  # noqa: E402
from mock_kit import SKIN, ORANGE, GREY, GREEN, WARN, T_RED, T_YELLOW, T_GREEN  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "docs", "img")


class Film:
    def __init__(self, name):
        self.name, self.items = name, []

    def add(self, img, caption, ms=1100):
        self.items.append((img, caption, ms))

    def save(self):
        n = len(self.items)
        frames = [(k.compose(img, cap, i + 1, n), ms) for i, (img, cap, ms) in enumerate(self.items)]
        path = os.path.join(OUT, self.name + ".gif")
        k.save_gif(frames, path)
        print(self.name, n, "frames", os.path.getsize(path) // 1024, "KB")


# ---- shared content -------------------------------------------------------------------------------
def main_rows(unread=True):
    return [
        dict(kind="feed", label="Anna", sub="3 min ago · Hi, are you there?", dot=ORANGE if unread else None, count=2 if unread else 0),
        dict(kind="feed", label="Base camp", sub="12 min ago · ◎ 1.2 km NE", dot=None),
        dict(kind="feed", label="9f3a1c20", sub="wrote: 1 · 5 min ago", dot=GREY, count=1),
    ]


def main_screen(title="Online", color=T_GREEN, rows=None, dots=0, touch_at=None, size=20):
    def extras(d):
        k.people(d, ORANGE)
        k.gear(d)
    img, _, _ = k.screen(rows or main_rows(), title + "." * dots, title_color=color, title_size=size, extras=(extras,))
    return k.touch(img, *touch_at) if touch_at else img


SETTINGS = [
    dict(kind="info", text="Node: RNode Reticulim · secured", color=T_GREEN),
    dict(kind="button", label="Disconnect"),
    dict(kind="gap"),
    dict(kind="button", label="Remote node"),
    dict(kind="button", label="Contacts"),
    dict(kind="button", label="Telemetry"),
    dict(kind="button", label="GPS beacon"),
    dict(kind="button", label="My position: Node GPS"),
    dict(kind="button", label="Battery mode: Always online"),
    dict(kind="button", label="Interface size: Normal"),
    dict(kind="button", label="Journal"),
    dict(kind="button", label="Voice: test"),
    dict(kind="button", label="Language: English"),
    dict(kind="button", label="Device pairing"),
    dict(kind="button", label="Skins: Green"),
    dict(kind="button", label="Back"),
]


def settings_screen(scroll=0, touch_at=None, rows=None, title="Settings"):
    img, _, _ = k.screen(rows or SETTINGS, title, scroll=scroll)
    return k.touch(img, *touch_at) if touch_at else img


# ---- 1. navigation ------------------------------------------------------------------------------
def nav():
    f = Film("menu-navigation")
    f.add(main_screen(), "Main screen. The title is the link state; orange = trusted contacts (alias on the watch), grey = strangers who wrote. People icon = contacts, gear = settings.", 2200)
    f.add(main_screen(touch_at=(342, 117)), "Tap the gear.", 900)
    f.add(settings_screen(), "Settings (rows scroll under a fixed header). Connection status and Connect / Disconnect come first.", 1700)
    f.add(settings_screen(scroll=265), "Scroll down: beacon, position source, battery mode, interface size, journal, voice lab, language, pairing, skins.", 1700)
    f.add(settings_screen(scroll=265, touch_at=(195, 290)), "Tap 'Battery mode'.", 900)
    modes = ["Always online", "Economy", "Scheduled check"]

    def autonomy(sel, extra=()):
        rows = [dict(kind="button", label=("• " if i == sel else "") + m, primary=(i == sel)) for i, m in enumerate(modes)]
        desc = {
            0: "The screen stays on while the app is open: messages arrive at once. Uses more of the watch battery.",
            1: "When the screen goes off the app leaves the node and waits: when the screen comes on it is back where it was, connects and takes the new messages.",
            2: "When the screen goes off the app leaves the node and waits; after the chosen time it checks the node by itself and shows new messages.",
        }[sel]
        for i, ln in enumerate(k.wrap(desc, 18, k.W)[:4]):
            rows.append(dict(kind="info", text=ln, color=SKIN["dim"]))
        rows.extend(extra)
        img, _, _ = k.screen(rows, "Battery mode")
        return img

    f.add(autonomy(0), "Three modes. 'Always online' keeps the screen on while the app is open.", 1700)
    f.add(k.touch(autonomy(0), 195, 158 + 55 + 24), "Tap 'Economy'.", 800)
    f.add(autonomy(1), "'Economy': screen off = pause. The BLE link is closed, messages wait on the node.", 2000)
    f.add(autonomy(2, [dict(kind="button", label="Check every: 5 min")]), "'Scheduled check': an alarm wakes the app every 1 / 5 / 10 / 15 / 30 min to fetch new messages.", 2200)
    f.add(k.swipe(autonomy(2), 90, 300, 300), "Swipe right = back (also the Back button or the back key).", 1400)
    f.save()


# ---- 2. header states ---------------------------------------------------------------------------
def states():
    f = Film("link-states")
    nonode = [dict(kind="info", text="No node paired: pair it", color=SKIN["text"]),
              dict(kind="info", text="with the button below or in", color=SKIN["text"]),
              dict(kind="info", text="the settings.", color=SKIN["text"]),
              dict(kind="button", label="Pair", primary=True)]
    f.add(main_screen("No node", T_RED, nonode), "Title red: no node paired yet.", 1500)
    f.add(main_screen("Offline", T_RED, main_rows()), "Title red 'Offline': a node is saved, the link is closed (screen off, out of range, or disconnected by hand).", 1800)
    for i in range(4):
        f.add(main_screen("Connecting to node", T_YELLOW, main_rows(), dots=i, size=17), "Yellow 'Connecting to node...': the dots step every 0.4 s; retries after 2 / 5 / 10 / 30 / 60 s.", 450)
    for i in range(4):
        f.add(main_screen("Reading data", T_GREEN, main_rows(), dots=i, size=20), "Green 'Reading data...': inbox sync (LIST / READ / DONE), announces, GPS, beacon, positions.", 450)
    f.add(main_screen("Online", T_GREEN, main_rows()), "Green 'Online': secured link (LE Secure Connections, level 4). Badges show unread counts.", 2000)
    f.save()


# ---- 3. chat + keyboard ------------------------------------------------------------------------
CHAT = [
    dict(dir="in", text="Hi, are you there?", meta="3 min ago"),
    dict(dir="out", text="yes, on my way", meta="2 min ago · delivered"),
    dict(dir="in", text="Please send your position", meta="1 min ago"),
]


def chat(msgs=None, strip_label="Reply", touch_at=None, gps=GREY):
    img = k.chat_screen("Anna", msgs or CHAT, strip_label, gps=gps)
    return k.touch(img, *touch_at) if touch_at else img


def chatting():
    f = Film("chat-and-keyboard")
    f.add(main_screen(touch_at=(120, 188)), "Tap a chat on the main screen.", 1000)
    f.add(chat(), "Chat: bubbles (own = filled), a fixed header, a GPS icon in trusted chats, the 'Reply' strip at the bottom.", 2200)
    f.add(chat(touch_at=(195, 427)), "Tap the strip = write text. (Hold = voice message, pull up = panel.)", 1000)
    for typed, lit, cap in [("", None, "The own keyboard: multi-tap RU / ENG / 123 / HEX, big keys (the Bip 6 system keyboard is Latin only)."),
                            ("O", 5, "Press a key again within 1 s to step through its letters: 6 = m, n, o, 6."),
                            ("Ok", 4, "Another key or a pause commits the letter."),
                            ("Ok, see you", 10, "The text is UTF-8 (up to 192 bytes); the node stores it and sends it over LoRa.")]:
        f.add(k.keyboard_screen(typed, "ENG", lit), cap, 1300)
    f.add(k.touch(k.keyboard_screen("Ok, see you", "ENG"), 316, 164 + 3 * 66 + 29), "Tap Send: PUT <id> <dest> <hex> goes to the node over BLE.", 1000)
    sent = CHAT + [dict(dir="out", text="Ok, see you", meta="now · queued")]
    f.add(chat(sent), "Bubble state 'queued': the node confirmed ACK STORED.", 1400)
    sent[-1] = dict(dir="out", text="Ok, see you", meta="now · delivered")
    f.add(chat(sent), "'delivered': the receiver's proof came back over LoRa (event !DLV).", 2000)
    f.save()


# ---- 4. voice -------------------------------------------------------------------------------------
def voice():
    f = Film("voice-message")
    f.add(k.touch(chat(), 195, 427, hold=0.25), "Hold 'Reply' for 0.5 s ...", 800)
    short = k.chat_screen("Anna", CHAT, "Too short - hold longer", gps=GREY)
    f.add(short, "Released under 1 s: 'Too short' (in the app's language) and nothing is sent.", 1700)
    for s, hold in [(1.0, 1.0), (3.0, 1.0), (4.0, 1.0)]:
        img = k.chat_screen("Anna", CHAT, "● Recording %.0f s - let go" % s, strip_color=WARN, strip_fg=(0, 0, 0), gps=GREY)
        f.add(k.touch(img, 340, 427, hold), "Push-to-talk: the strip turns red while the finger is down (up to 10 s, Opus 16 kHz).", 900)
    rows = [dict(kind="info", text="Voice for Anna: 4.2 s, 14 KB", color=SKIN["text"]),
            dict(kind="button", label="Listen"), dict(kind="button", label="Send", primary=True),
            dict(kind="button", label="Record again"), dict(kind="button", label="Cancel")]
    img, _, _ = k.screen(rows, "Voice message")
    f.add(img, "Review screen: Listen (plays the raw recording), Send, Record again, Cancel.", 2200)
    f.add(k.touch(img, 195, 266), "Tap Send.", 800)
    for pct, cap in [(15, "The file goes to the node: VOICE BIN <size> <crc> TO <dest> <id>, 244-byte writes, CRC checked at the end."),
                     (60, "About 26 KB in ~15 s; the bubble shows the upload progress."),
                     (100, "Upload done ('ACK VOICE END'): the node transcodes and sends it; the watch may sleep now.")]:
        msgs = CHAT + [dict(dir="out", text="▶ Voice 4,2 s", meta="uploading %d %%" % pct)]
        f.add(chat(msgs), cap, 1100)
    msgs = CHAT + [dict(dir="out", text="▶ Voice 4,2 s", meta="now · delivered")]
    f.add(chat(msgs), "'delivered' after the Resource reaches Sideband. No path for 10 min: 'not delivered' + 'Retry voice message'.", 2200)
    f.save()


# ---- 5. where / radar ---------------------------------------------------------------------------
def arrow(d, cx, cy, deg, color, length=88):
    a = math.radians(deg - 90)
    tip = (cx + length * math.cos(a), cy + length * math.sin(a))
    left = (cx + 30 * math.cos(a + 2.5), cy + 30 * math.sin(a + 2.5))
    right = (cx + 30 * math.cos(a - 2.5), cy + 30 * math.sin(a - 2.5))
    back = (cx - 20 * math.cos(a), cy - 20 * math.sin(a))
    d.polygon([tip, left, back, right], fill=color)


def where(deg, caption_only=False):
    img = Image.new("RGB", (390, 450), k.BLACK)
    d = ImageDraw.Draw(img)
    k.sysbar(d)
    k.header(d, "Anna")
    d.ellipse((95, 180, 295, 380), outline=SKIN["line"], width=2)
    arrow(d, 195, 280, deg, SKIN["accent"])
    k.text(d, 195, 400, "◎ 1.2 km NE · 3 min ago", 20, SKIN["text"], "mm")
    k.text(d, 195, 424, "compass: heading-up", 14, SKIN["dim"], "mm")
    return img


def radar(blink):
    img = Image.new("RGB", (390, 450), k.BLACK)
    d = ImageDraw.Draw(img)
    k.sysbar(d)
    k.header(d, "Radar")
    cx, cy = 195, 290
    for r in (50, 100, 140):
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=SKIN["line"], width=2)
    d.line((cx, cy - 140, cx, cy + 140), fill=SKIN["line"])
    d.line((cx - 140, cy, cx + 140, cy), fill=SKIN["line"])
    d.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=SKIN["text"])
    for (dx, dy, name, col) in [(52, -64, "Anna", ORANGE), (-70, 40, "Base camp", SKIN["accent"]), (20, 100, "9f3a", GREY)]:
        if blink or name != "Anna":
            d.ellipse((cx + dx - 7, cy + dy - 7, cx + dx + 7, cy + dy + 7), fill=col)
        k.text(d, cx + dx + 10, cy + dy - 9, name, 14, col)
    k.text(d, 195, 450 - 18, "Outer ring: 2 km", 14, SKIN["dim"], "mm")
    return img


def wheremap():
    f = Film("position-where-radar")
    f.add(chat(touch_at=(342, 117)), "In a trusted chat tap the GPS icon (grey / blue = searching / green = fix).", 1300)
    rows = [dict(kind="info", text="GPS: position found", color=GREEN),
            dict(kind="info", text="Satellites seen: 17 (34 dB-Hz)", color=SKIN["text"]),
            dict(kind="info", text="Satellites in use: 8", color=SKIN["text"]),
            dict(kind="gap"),
            dict(kind="button", label="Where they are"),
            dict(kind="button", label="Send telemetry once", primary=True),
            dict(kind="button", label="Start GPS beacon", primary=True),
            dict(kind="button", label="Switch GPS off"), dict(kind="button", label="Back")]
    img, _, _ = k.screen(rows, "GPS")
    f.add(img, "GPS menu of the node (turning it on shows a battery / privacy warning: about +30 mA). One-off telemetry or a node-side beacon to this contact.", 2600)
    f.add(k.touch(img, 195, 158 + 90 + 14 + 24), "Tap 'Where they are'.", 800)
    for deg, cap in [(20, "Arrow to the contact: distance, bearing (NE) and the age of the last position. Grey if older than 15 min."),
                     (48, "The arrow turns with the compass when it is calibrated (otherwise north is up)."),
                     (40, "'Ask for the position' sends ASKLOC (max 3 tries): Sideband answers only if it allows requests.")]:
        f.add(where(deg), cap, 1500)
    f.add(radar(True), "Radar: every contact with a position, ring scale adapts (here 2 km).", 1100)
    f.add(radar(False), "The watch GPS is switched on by the app only here and on 'Where', and off on leaving.", 1100)
    f.add(radar(True), "My position comes from the node GPS or the watch GPS (Settings -> My position).", 1800)
    f.save()


# ---- 6. remote node -----------------------------------------------------------------------------
def node_rows(txp, changed=False):
    mark = "• " if changed else ""
    frac = (txp - 2) / 20.0
    return [
        dict(kind="button", label="Name: Reticulim T114"),
        dict(kind="button", label="Frequency: 868.300 MHz"),
        dict(kind="button", label="Bandwidth: 125 kHz"),
        dict(kind="button", label="SF: 7"),
        dict(kind="button", label="CR: 4/5"),
        dict(kind="slider", label=mark + "TX power", value="%d dBm" % txp, frac=frac, color=WARN if txp > 14 else SKIN["accent"]),
        dict(kind="slider", label="Airtime limit", value="1.0 %", frac=0.2),
    ]


def remote():
    f = Film("remote-node-settings")
    f.add(settings_screen(touch_at=(195, 281)), "Settings -> Remote node: the watch edits the node over BLE (CONFIG / SET / NAME).", 1300)
    f.add(k.screen(node_rows(14), "Remote node")[0], "Values are read from the node. Pickers for frequency, bandwidth, SF, CR; sliders for power, airtime limit, LED.", 2200)
    for txp in (15, 17):
        img, _, _ = k.screen(node_rows(txp, True), "Remote node", scroll=110)
        f.add(img, "Drag or step the slider. '•' marks what differs from the node; red = above the EU sub-band rule (14 dBm).", 1100)
    img, _, _ = k.screen(node_rows(17, True) + [dict(kind="gap"), dict(kind="button", label="Apply (1)", primary=True),
                                                    dict(kind="button", label="Discard changes")], "Remote node", scroll=200)
    f.add(img, "Changes are not sent until 'Apply (n)'.", 1500)
    rows = [dict(kind="info", text="TX power: 14 → 17 dBm", color=SKIN["text"]),
            dict(kind="info", text="TX power above the rule (14 dBm)", color=WARN),
            dict(kind="gap"), dict(kind="button", label="Send", primary=True), dict(kind="button", label="Cancel")]
    img, _, _ = k.screen(rows, "Apply?")
    f.add(img, "Confirm screen: the list of changes and the warnings (EU band, airtime, radio mismatch with peers).", 2200)
    rows = [dict(kind="info", text="Settings applied", color=T_GREEN), dict(kind="button", label="Back")]
    img, _, _ = k.screen(rows, "Remote node")
    f.add(img, "One SET line is sent; the node applies it without a reboot and stores it in its flash ring.", 2000)
    f.save()


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    nav()
    states()
    chatting()
    voice()
    wheremap()
    remote()
