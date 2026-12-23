"""Tiny SVG helpers for the diagrams in docs/img (see make_diagrams.py)."""
from html import escape

BG = "#0a120d"
PANEL = "#101c14"
LINE = "#2f6b3b"
ACCENT = "#69ff76"
TEXT = "#d4ffd8"
DIM = "#8fc89b"
ORANGE = "#ff9a2e"
BLUE = "#4aa3ff"
RED = "#ff6b5c"
YELLOW = "#ffd84a"
FONT = "font-family=\"DejaVu Sans, Verdana, Arial, sans-serif\""


class Svg:
    def __init__(self, w, h, title):
        self.w, self.h, self.title = w, h, title
        self.parts = []

    def raw(self, s):
        self.parts.append(s)

    def rect(self, x, y, w, h, fill=PANEL, stroke=LINE, r=8, sw=1.5, dash=None, op=None):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        o = f' fill-opacity="{op}"' if op is not None else ""
        self.raw(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" '
                 f'stroke-width="{sw}"{d}{o}/>')

    def text(self, x, y, s, size=13, fill=TEXT, anchor="start", weight="normal", italic=False):
        st = ' font-style="italic"' if italic else ""
        self.raw(f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" '
                 f'font-weight="{weight}"{st} {FONT}>{escape(s)}</text>')

    def lines(self, x, y, items, size=12, fill=TEXT, gap=None, anchor="start"):
        gap = gap or size + 4
        for i, s in enumerate(items):
            self.text(x, y + i * gap, s, size, fill, anchor)

    def box(self, x, y, w, h, title, body=(), stroke=LINE, fill=PANEL, tcolor=ACCENT, size=12, dash=None):
        self.rect(x, y, w, h, fill, stroke, dash=dash)
        self.text(x + 10, y + 19, title, 13, tcolor, weight="bold")
        self.lines(x + 10, y + 38, body, size, TEXT)

    def line(self, x1, y1, x2, y2, color=ACCENT, sw=1.8, dash=None, head=True, tail=False):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        m = ' marker-end="url(#ah)"' if head else ""
        t = ' marker-start="url(#at)"' if tail else ""
        self.raw(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{sw}"{d}{m}{t}/>')

    def path(self, d, color=ACCENT, sw=1.6, dash=None, head=False):
        ds = f' stroke-dasharray="{dash}"' if dash else ""
        m = ' marker-end="url(#ah)"' if head else ""
        self.raw(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{sw}"{ds}{m}/>')

    def render(self):
        defs = ('<defs>'
                f'<marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" '
                f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{DIM}"/></marker>'
                f'<marker id="at" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8" markerHeight="8" '
                f'orient="auto-start-reverse"><path d="M10,0 L0,5 L10,10 z" fill="{DIM}"/></marker>'
                '</defs>')
        head = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
                f'viewBox="0 0 {self.w} {self.h}" role="img" aria-label="{escape(self.title)}">'
                f'<title>{escape(self.title)}</title>{defs}'
                f'<rect width="{self.w}" height="{self.h}" fill="{BG}" rx="14"/>')
        return head + "".join(self.parts) + "</svg>\n"

    def save(self, path):
        with open(path, "w", encoding="utf-8") as f:
            f.write(self.render())
