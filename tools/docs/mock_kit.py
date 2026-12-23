"""Drawing kit for the schematic watch-screen GIFs (docs/img/*.gif), see make_mockups.py.

The screens are redrawn from the layout constants and strings of the app (390 x 450 px, rows
from y = 158, strip 46 px, skins of lib/settings.mjs). They are mock-ups, NOT photographs of a
watch: the real look differs in fonts and small details.
"""
import math
import os

from PIL import Image, ImageDraw, ImageFont

# DejaVu Sans has Cyrillic and the ◎ ▶ ● • glyphs. Set RETICULIM_FONT_DIR to the folder with
# DejaVuSans.ttf and DejaVuSans-Bold.ttf if yours is elsewhere (macOS: a Homebrew/ Fontbook copy,
# Windows: copy the two files next to this script).
FONT_DIRS = [os.environ.get("RETICULIM_FONT_DIR", ""), os.path.dirname(os.path.abspath(__file__)),
             "/usr/share/fonts/truetype/dejavu/", "/usr/share/fonts/dejavu/",
             "/Library/Fonts/", os.path.expanduser("~/Library/Fonts/"), "C:\\Windows\\Fonts\\"]
_fonts = {}


def font(size, bold=False):
    key = (size, bold)
    if key not in _fonts:
        name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
        for folder in FONT_DIRS:
            path = os.path.join(folder, name) if folder else ""
            if path and os.path.exists(path):
                _fonts[key] = ImageFont.truetype(path, size)
                break
        else:
            raise SystemExit("DejaVuSans.ttf not found: set RETICULIM_FONT_DIR to its folder")
    return _fonts[key]


def rgb(v):
    return ((v >> 16) & 255, (v >> 8) & 255, v & 255)


SKIN = dict(accent=rgb(0x69ff76), text=rgb(0xc7ffce), dim=rgb(0x8fc89b), line=rgb(0x32633b),
            button=rgb(0x15341c), onAccent=rgb(0x071a09))
ORANGE, GREY, BLUE, GREEN = rgb(0xff9a2e), rgb(0x8a8a8a), rgb(0x3d8bff), rgb(0x2ecc40)
T_RED, T_YELLOW, T_GREEN = rgb(0xff3b30), rgb(0xffd60a), rgb(0x34c759)
WARN = rgb(0xff6b5c)
BLACK = (0, 0, 0)
X, W = 24, 342
STRIP_H = 46


def text(d, x, y, s, size=18, color=None, anchor="la", bold=False):
    d.text((x, y), s, font=font(size, bold), fill=color or SKIN["text"], anchor=anchor)


def twidth(s, size, bold=False):
    return font(size, bold).getlength(s)


def wrap(s, size, width, bold=False):
    out, line = [], ""
    for word in s.split(" "):
        trial = (line + " " + word).strip()
        if twidth(trial, size, bold) <= width or not line:
            line = trial
        else:
            out.append(line)
            line = word
    if line:
        out.append(line)
    return out


def rrect(d, x, y, w, h, r, fill, outline=None):
    d.rounded_rectangle((x, y, x + w - 1, y + h - 1), radius=r, fill=fill, outline=outline)


def button(d, y, label, primary=False, warn=False, x=X, w=W, h=47, colors=None):
    c = colors or SKIN
    fill = c["accent"] if primary else c["button"]
    fg = c["onAccent"] if primary else c["accent"]
    if warn:
        fg = WARN
    rrect(d, x, y, w, h, 10, fill, None if primary else c["line"])
    text(d, x + w / 2, y + h / 2, label, 20, fg, "mm", bold=False)


# ---- rows -----------------------------------------------------------------------------------
def draw_rows(rows, height=None):
    """Returns an RGB image of the rows (390 wide) and the y of every row."""
    hs = {"button": 55, "slider": 112, "info": 30, "title": 36, "feed": 64, "gap": 14, "para": 0}
    total = sum(r.get("h", hs[r["kind"]]) for r in rows) + 40
    img = Image.new("RGB", (390, max(total, height or 0)), BLACK)
    d = ImageDraw.Draw(img)
    y = 0
    pos = []
    for r in rows:
        k = r["kind"]
        h = r.get("h", hs[k])
        pos.append(y)
        if k == "button":
            button(d, y, r["label"], r.get("primary", False), r.get("warn", False))
        elif k == "info":
            text(d, X, y + 2, r["text"], 18, r.get("color", SKIN["dim"]))
        elif k == "title":
            text(d, X, y, r["text"], 22, r.get("color", SKIN["accent"]))
        elif k == "feed":
            badge = r.get("count") and r.get("dot")
            text(d, X, y, r["label"], 21, SKIN["accent"])
            text(d, X, y + 30, r["sub"][:34], 16, SKIN["dim"])
            if badge:
                bw = 26 + (len(str(r["count"])) - 1) * 9
                rrect(d, X + W - bw, y + 9, bw, 26, 13, r["dot"])
                text(d, X + W - bw / 2, y + 22, str(r["count"]), 16, BLACK, "mm")
            elif r.get("dot"):
                d.ellipse((X + W - 18, y + 14, X + W - 2, y + 30), fill=r["dot"])
            d.rectangle((X, y + 58, X + W, y + 58), fill=SKIN["line"])
        elif k == "slider":
            text(d, X, y + 2, r["label"], 19, SKIN["text"])
            text(d, X + W, y + 2, r["value"], 19, r.get("color", SKIN["accent"]), "ra")
            by = y + 38
            button(d, by, "-", x=X, w=56)
            button(d, by, "+", x=X + W - 56, w=56)
            tx, tw = X + 56 + 20, W - 112 - 40
            mid = by + 23
            frac = r["frac"]
            cx = tx + int(tw * frac)
            col = r.get("color", SKIN["accent"])
            d.rectangle((tx, mid - 3, tx + tw, mid + 3), fill=SKIN["line"])
            d.rectangle((tx, mid - 3, max(tx + 1, cx), mid + 3), fill=col)
            d.ellipse((cx - 14, mid - 14, cx + 14, mid + 14), fill=col)
        y += h
    return img, pos, y


def header(d, title, color=None, size=22, extras=()):
    text(d, X, 100, title, size, color or SKIN["accent"])
    d.rectangle((X, 146, X + W, 147), fill=SKIN["line"])
    for e in extras:
        e(d)


def gear(d, cx=342, cy=117):
    a = SKIN["accent"]
    for i in range(8):
        ang = i * math.pi / 4
        x, y = cx + 15 * math.cos(ang), cy + 15 * math.sin(ang)
        d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=a)
    d.ellipse((cx - 13, cy - 13, cx + 13, cy + 13), fill=a)
    d.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=BLACK)


def people(d, dot=None):
    a = SKIN["accent"]
    d.ellipse((275, 102, 289, 116), fill=a)
    rrect(d, 270, 119, 24, 13, 6, a)
    if dot:
        d.ellipse((290, 97, 304, 111), fill=dot)


def sysbar(d, clock="12:41"):
    text(d, 195, 40, clock, 22, rgb(0xb0b0b0), "mm")


def screen(rows, title, scroll=0, title_color=None, title_size=22, extras=(), bottom=450, bar=True, clock="12:41"):
    img = Image.new("RGB", (390, 450), BLACK)
    d = ImageDraw.Draw(img)
    if bar:
        sysbar(d, clock)
    header(d, title, title_color, title_size, extras)
    content, pos, total = draw_rows(rows, 450)
    view = content.crop((0, scroll, 390, scroll + (bottom - 158)))
    img.paste(view, (0, 158))
    return img, pos, total


# ---- overlays ---------------------------------------------------------------------------------
def touch(img, x, y, hold=0.0):
    ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.ellipse((x - 26, y - 26, x + 26, y + 26), fill=(255, 255, 255, 70), outline=(255, 255, 255, 190), width=3)
    if hold:
        d.arc((x - 36, y - 36, x + 36, y + 36), -90, -90 + 360 * hold, fill=(255, 154, 46, 255), width=5)
    out = img.convert("RGBA")
    out.alpha_composite(ov)
    return out.convert("RGB")


def swipe(img, x1, x2, y, label=None):
    ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.line((x1, y, x2, y), fill=(255, 255, 255, 170), width=6)
    s = 1 if x2 > x1 else -1
    d.polygon([(x2, y), (x2 - 16 * s, y - 12), (x2 - 16 * s, y + 12)], fill=(255, 255, 255, 190))
    d.ellipse((x1 - 14, y - 14, x1 + 14, y + 14), fill=(255, 255, 255, 80))
    out = img.convert("RGBA")
    out.alpha_composite(ov)
    return out.convert("RGB")


def strip(img, label, color=None, fg=None, handle=True):
    d = ImageDraw.Draw(img)
    y = 450 - STRIP_H
    d.rectangle((0, y, 389, 449), fill=color or SKIN["accent"])
    if handle:
        d.rectangle((177, y + 5, 212, y + 8), fill=fg or SKIN["onAccent"])
    text(d, 195, y + 27, label, 20, fg or SKIN["onAccent"], "mm")
    return img


# ---- chat -------------------------------------------------------------------------------------
def bubbles(msgs, scroll_to_end=True, height=450 - 158 - STRIP_H):
    """msgs: dict(dir 'in'|'out', text, meta). Returns an image cropped to the last `height` px."""
    bw = 280
    items = []
    for m in msgs:
        lines = wrap(m["text"], 18, bw - 24)
        h = len(lines) * 24 + 16 + 20
        items.append((m, lines, h))
    total = sum(h + 10 for _, _, h in items) + 10
    img = Image.new("RGB", (390, max(total, height)), BLACK)
    d = ImageDraw.Draw(img)
    y = 6
    for m, lines, h in items:
        own = m["dir"] == "out"
        x = 390 - X - bw if own else X
        fill = SKIN["accent"] if own else SKIN["button"]
        fg = SKIN["onAccent"] if own else SKIN["text"]
        rrect(d, x, y, bw, h, 12, fill, None if own else SKIN["line"])
        for i, ln in enumerate(lines):
            text(d, x + 12, y + 8 + i * 24, ln, 18, fg)
        text(d, x + 12, y + h - 22, m.get("meta", ""), 13, fg if own else SKIN["dim"])
        y += h + 10
    start = max(0, total - height) if scroll_to_end else 0
    return img.crop((0, start, 390, start + height))


def chat_screen(title, msgs, strip_label, strip_color=None, strip_fg=None, gps=None, title_color=None):
    img = Image.new("RGB", (390, 450), BLACK)
    d = ImageDraw.Draw(img)
    sysbar(d)
    header(d, title, title_color)
    if gps:
        cx, cy = 342, 117
        d.ellipse((cx - 12, cy - 15, cx + 12, cy + 9), outline=gps, width=4)
        d.polygon([(cx - 8, cy + 3), (cx + 8, cy + 3), (cx, cy + 19)], fill=gps)
        d.ellipse((cx - 4, cy - 7, cx + 4, cy + 1), fill=gps)
    img.paste(bubbles(msgs), (0, 158))
    strip(img, strip_label, strip_color, strip_fg)
    return img


# ---- multi-tap keyboard -----------------------------------------------------------------------
def keyboard_screen(typed, mode="ENG", lit=None, who="Anna"):
    img = Image.new("RGB", (390, 450), BLACK)
    d = ImageDraw.Draw(img)
    sysbar(d)
    text(d, X, 92, "Reply: " + who, 17, SKIN["dim"])
    rrect(d, X, 112, W, 40, 8, SKIN["button"], SKIN["line"])
    shown = typed[-24:] + "|"
    text(d, X + 10, 132, shown, 19, SKIN["text"], "lm")
    keys = ["1 .,!?", "2 abc", "3 def", "4 ghi", "5 jkl", "6 mno", "7 pqrs", "8 tuv", "9 wxyz", mode, "0 _", "Send"]
    kw, kh, gx, gy = 106, 58, 12, 8
    for i, k in enumerate(keys):
        r, c = divmod(i, 3)
        x, y = X + c * (kw + gx), 164 + r * (kh + gy)
        prim = k == "Send"
        on = lit == i
        fill = SKIN["accent"] if (prim or on) else SKIN["button"]
        fg = SKIN["onAccent"] if (prim or on) else SKIN["accent"]
        rrect(d, x, y, kw, kh, 10, fill, None if (prim or on) else SKIN["line"])
        text(d, x + kw / 2, y + kh / 2, k, 20, fg, "mm")
    return img


# ---- composing the final frame ----------------------------------------------------------------
BEZEL_W, BEZEL_H = 470, 612


def compose(img, caption, step, total, tag="schematic mock-up of the UI, not a photograph"):
    out = Image.new("RGB", (BEZEL_W, BEZEL_H), rgb(0x0a120d))
    d = ImageDraw.Draw(out)
    rrect(d, 20, 14, 430, 490, 64, rgb(0x2a2f2c), rgb(0x4a524d))
    rrect(d, 34, 28, 402, 462, 44, BLACK)
    # the 390 x 450 screen: a small margin inside the bezel
    out.paste(img, (40, 34))
    # side button of the Bip 6
    rrect(d, 452, 140, 8, 70, 3, rgb(0x4a524d))
    lines = wrap(caption, 15, 430)
    for i, ln in enumerate(lines[:3]):
        text(d, 20, 516 + i * 21, ln, 15, SKIN["text"])
    text(d, BEZEL_W - 20, BEZEL_H - 12, f"{step}/{total}", 12, SKIN["dim"], "rs")
    text(d, 20, BEZEL_H - 12, tag, 11, SKIN["line"], "ls")
    return out


def save_gif(frames, path):
    """frames: list of (PIL image, ms)."""
    pal = [f.quantize(colors=128, method=Image.MEDIANCUT, dither=Image.NONE) for f, _ in frames]
    pal[0].save(path, save_all=True, append_images=pal[1:], duration=[ms for _, ms in frames], loop=0,
                optimize=True, disposal=1)
