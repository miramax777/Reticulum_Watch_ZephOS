"""Image and sound assets of Reticulim Watch (0.8.2, 19 Dec 2026), made reproducibly.

    python3 watch/tools/make_assets.py [font.ttf]

Writes into watch/assets/bip6/:
- icon.png: the app icon (124 x 124), a white speech bubble with an "R" on green. The
  0.8.1 icon was a console prompt ">_", which the watch showed next to our notifications.
- corner-<skin>-<in|out>-<down|up>.png: the filled corner of a long message (76 x 76 since
  0.8.4, 52 before), in
  the accent colour on incoming bubbles and the dark colour on own (accent) bubbles, with a
  chevron cut out: down to unfold, up to fold. Colours as SKINS in lib/settings.mjs.
- arrow-<skin>.png, arrow-grey.png (0.9.0): the arrow of the "Where" screen (120 x 120),
  pointing up, in the accent colour; grey for a position older than 15 minutes. The watch
  turns it (IMG angle about its centre).
- voice-*.mp3, voice-ogg-16k.opus (voice step 0, 21 Dec 2026): one English phrase
  (ffmpeg's flite voice) in the formats the voice lab plays to learn what the watch can play:
  MP3 at 8, 16, 24, 32 kHz; Ogg Opus 16 kHz; and the phrase through Codec2 1200, 700C and
  2400 (as Sideband would send it), back to MP3 at 44.1 kHz, to hear Codec2 on the watch.
  Needs ffmpeg with flite, libmp3lame, libopus and libcodec2 (the agent's sandbox has them).
- click.mp3: a short click for a new message, MPEG-1 Layer III 44.1 kHz mono 128 kbps
  (needs ffmpeg). The 0.8.1 file was MPEG-2 at 16 kHz and stayed silent on the watch.
Needs Pillow; the font only for the icon's letter (DejaVu Sans Bold by default).
"""
import math
import os
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import wave

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets", "bip6")
FONT = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SS = 8  # supersampling

SKINS = {  # accent, onAccent (lib/settings.mjs)
    "green": (0x69FF76, 0x071A09),
    "red": (0xFF5C5C, 0x1A0707),
    "yellow": (0xFFD84A, 0x1A1607),
}


def rgb(c):
    return (c >> 16 & 255, c >> 8 & 255, c & 255)


def corner(fill, size=76, radius=10, up=False):
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # the triangle: right angle at the bottom right, that corner rounded as the bubble
    d.polygon([(s, 0), (s, s), (0, s)], fill=rgb(fill) + (255,))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([-s, -s, s - 1, s - 1], radius=radius * SS, fill=255)
    img.putalpha(Image.composite(img.getchannel("A"), Image.new("L", (s, s), 0), mask))
    # the chevron, cut out (transparent: the bubble shows through)
    cx, cy, w, h, t = 0.70 * s, 0.70 * s, 0.30 * s, 0.13 * s, 0.075 * s
    if up:
        pts = [(cx - w / 2, cy + h / 2), (cx, cy - h / 2), (cx + w / 2, cy + h / 2)]
    else:
        pts = [(cx - w / 2, cy - h / 2), (cx, cy + h / 2), (cx + w / 2, cy - h / 2)]
    cut = Image.new("L", (s, s), 0)
    ImageDraw.Draw(cut).line(pts, fill=255, width=int(t), joint="curve")
    for p in (pts[0], pts[2]):
        ImageDraw.Draw(cut).ellipse([p[0] - t / 2, p[1] - t / 2, p[0] + t / 2, p[1] + t / 2], fill=255)
    alpha = Image.composite(Image.new("L", (s, s), 0), img.getchannel("A"), cut)
    img.putalpha(alpha)
    return img.resize((size, size), Image.LANCZOS)


def icon(size=124):
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    green = (0x1E, 0x9E, 0x4F, 255)
    d.ellipse([0, 0, s - 1, s - 1], fill=green)
    # the bubble with its tail at the bottom left
    l, t, r, b = 0.20 * s, 0.24 * s, 0.80 * s, 0.68 * s
    d.rounded_rectangle([l, t, r, b], radius=0.12 * s, fill=(255, 255, 255, 255))
    d.polygon([(0.30 * s, b - 0.02 * s), (0.26 * s, 0.82 * s), (0.46 * s, b - 0.02 * s)], fill=(255, 255, 255, 255))
    font = ImageFont.truetype(FONT, int(0.36 * s))
    box = d.textbbox((0, 0), "R", font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    d.text(((l + r) / 2 - tw / 2 - box[0], (t + b) / 2 - th / 2 - box[1]), "R", font=font, fill=green)
    return img.resize((size, size), Image.LANCZOS)


def click(path):
    # a 3.2 kHz resonance with a fast decay and a burst of noise at the start, like a phone's
    # key click; 0.4 s of silence before it (0.8.5: the speaker amplifier needs time to come
    # on: the 0.8.4 file with 25 ms played and nothing was heard), 0.55 s in all
    rate = 44100
    random.seed(7)
    lead, n = int(0.4 * rate), int(0.15 * rate)
    samples = [0.0] * lead
    for i in range(n):
        t = i / rate
        env = math.exp(-t / 0.006)
        tone = math.sin(2 * math.pi * 3200 * t) * 0.75 + math.sin(2 * math.pi * 1600 * t) * 0.35
        noise = (random.random() * 2 - 1) * math.exp(-t / 0.0015) * 0.7
        samples.append(max(-1.0, min(1.0, (tone * env + noise) * 0.98)))
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "click.wav")
        with wave.open(wav, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(rate)
            w.writeframes(b"".join(struct.pack("<h", int(v * 32000)) for v in samples))
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", wav, "-ar", "44100", "-ac", "1",
                        "-codec:a", "libmp3lame", "-b:a", "128k", path], check=True)


def arrow(fill, size=120):
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # a navigation arrow: the tip at the top, a notch at the back; centred so that it turns
    # about the middle of the image
    pts = [(0.50 * s, 0.06 * s), (0.84 * s, 0.88 * s), (0.50 * s, 0.70 * s), (0.16 * s, 0.88 * s)]
    d.polygon(pts, fill=rgb(fill) + (255,))
    return img.resize((size, size), Image.LANCZOS)


PHRASE = "Reticulim voice test. One, two, three, four."


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def voice_tests():
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "phrase.wav")
        # 0.4 s of silence first, as in click.mp3: the speaker's amplifier wakes up meanwhile
        ffmpeg("-f", "lavfi", "-i", f"flite=text='{PHRASE}':voice=slt", "-af", "adelay=400,aresample=16000",
               "-ac", "1", wav)
        for rate, kbps in ((8000, 16), (16000, 24), (24000, 32), (32000, 32)):
            ffmpeg("-i", wav, "-ar", str(rate), "-ac", "1", "-c:a", "libmp3lame", "-b:a", f"{kbps}k",
                   os.path.join(OUT, f"voice-mp3-{rate // 1000}k.mp3"))
        ffmpeg("-i", wav, "-ar", "16000", "-ac", "1", "-c:a", "libopus", "-b:a", "16k",
               os.path.join(OUT, "voice-ogg-16k.opus"))
        for mode in ("1200", "700C", "2400"):
            c2 = os.path.join(tmp, f"phrase-{mode}.c2")
            ffmpeg("-i", wav, "-ar", "8000", "-ac", "1", "-c:a", "libcodec2", "-mode", mode, c2)
            ffmpeg("-i", c2, "-ar", "44100", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "32k",
                   os.path.join(OUT, f"voice-c2-{mode.lower()}.mp3"))


def main():
    os.makedirs(OUT, exist_ok=True)
    icon().save(os.path.join(OUT, "icon.png"))
    for skin, (accent, _) in SKINS.items():
        arrow(accent).save(os.path.join(OUT, f"arrow-{skin}.png"))
    arrow(0x8A8A8A).save(os.path.join(OUT, "arrow-grey.png"))
    for skin, (accent, on_accent) in SKINS.items():
        for side, colour in (("in", accent), ("out", on_accent)):
            for way in ("down", "up"):
                corner(colour, up=way == "up").save(os.path.join(OUT, f"corner-{skin}-{side}-{way}.png"))
    if shutil.which("ffmpeg"):
        click(os.path.join(OUT, "click.mp3"))
        try:
            voice_tests()
        except subprocess.CalledProcessError:
            print("ffmpeg without flite, libopus or libcodec2: voice test files left as they are")
    else:
        print("ffmpeg not found: click.mp3 left as it is")
    print("assets written to", os.path.normpath(OUT))


if __name__ == "__main__":
    main()
