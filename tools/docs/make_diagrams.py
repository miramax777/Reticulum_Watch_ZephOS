"""Draws the SVG diagrams of README.en.md into docs/img.

    python3 tools/docs/make_diagrams.py

Pure Python 3, no packages. The numbers in the diagrams come from HANDOFF.md, docs/PROTOCOL.md
and the test plans (see README.en.md, section "Where the numbers come from").
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from svg_kit import (Svg, ACCENT, TEXT, DIM, LINE, ORANGE, BLUE, RED, YELLOW, PANEL)  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "docs", "img")


def architecture():
    s = Svg(1120, 700, "Architecture: Reticulum network, node, watch")
    s.text(560, 34, "Reticulim: system architecture", 20, ACCENT, "middle", "bold")
    s.text(560, 56, "node firmware: github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114  ·  "
           "the phone only installs the app", 12, DIM, "middle")

    # network
    s.rect(20, 80, 290, 570, "#0d1a12", LINE, r=12)
    s.text(165, 104, "Reticulum network", 15, ACCENT, "middle", "bold")
    s.box(40, 124, 250, 100, "Sideband (Mac/Android/Linux)",
          ["LXMF client, shows the map point", "from our telemetry, plays our", "Codec2 voice (pycodec2)"])
    s.box(40, 240, 250, 84, "Other Reticulum nodes",
          ["RNode / rnsd transport instances,", "NomadNet, MeshChat ..."])
    s.box(40, 340, 250, 120, "A7BB RNode (test bench)",
          ["Stock RNode 1.86 + rnsd on the Mac:", "the radio gateway between Sideband", "and the LoRa air (868.3 MHz,", "BW 125 kHz, SF7, CR 4/5)"], stroke=DIM)
    s.rect(40, 480, 250, 150, PANEL, LINE, dash="5 4")
    s.text(52, 502, "What travels", 13, ACCENT, weight="bold")
    s.lines(52, 522, ["announces (lxmf.delivery, name)", "LXMF text, opportunistic packet", "LXMF over a link (DIRECT):", "   packet or Resource (<= 4 KB)", "FIELD_TELEMETRY (position, battery)", "FIELD_AUDIO (Codec2 2400)"], 11.5)

    # node
    s.rect(400, 80, 340, 570, "#0d1a12", LINE, r=12)
    s.text(570, 104, "Node: Heltec Mesh Node T114 V2", 15, ACCENT, "middle", "bold")
    s.text(570, 122, "nRF52840 + SX1262 · custom companion firmware", 11.5, DIM, "middle")
    s.box(420, 136, 300, 66, "microReticulum + LXMF",
          ["identity, announces, links, Resources,", "proofs, blocklist (full silence)"])
    s.box(420, 212, 300, 66, "Storage in internal flash",
          ["ring log 52 KB (inbox, contacts, config),", "outbox queue of 16, identity"])
    s.box(420, 288, 300, 66, "Voice transcoder (task of the RNS)",
          ["Opus 16 kHz -> filters -> Codec2 2400", "heap ~40 KB while it works"])
    s.box(420, 364, 300, 66, "GPS L76K (optional, off by default)",
          ["position as Sideband telemetry, beacon,", "sets the clock; about +30 mA"])
    s.box(420, 440, 300, 66, "LoRa radio task (SX1262)",
          ["RNode framing, 1 % airtime budget,", "settings applied without reboot"])
    s.box(420, 516, 300, 66, "BLE server: Nordic UART (NUS)",
          ["SoftDevice S140, LE Secure Connections", "level 4, MTU 247, TFT + USER button"], stroke=ORANGE, tcolor=ORANGE)
    s.text(570, 612, "text commands over NUS = USB console commands", 11, DIM, "middle", italic=True)

    # watch
    s.rect(830, 80, 270, 570, "#0d1a12", LINE, r=12)
    s.text(965, 104, "Watch: Amazfit Bip 6", 15, ACCENT, "middle", "bold")
    s.text(965, 122, "Zepp OS 4.6, mini app API 3.0, 390x450", 11.5, DIM, "middle")
    s.box(848, 136, 234, 62, "UI (lib/app-page.js)", ["one page, all screens inside it,", "VIEW_CONTAINER rows"])
    s.box(848, 206, 234, 62, "NodeLink / NusProbe", ["state machine, @zos/ble mst*,", "write queue = one write at a time"], stroke=ORANGE, tcolor=ORANGE)
    s.box(848, 276, 234, 62, "NodeSync", ["LIST/READ/PART/DONE, HEARD, GPS,", "LOC, BEACON, PUT, SENDLOC"])
    s.box(848, 346, 234, 62, "ChatStore + settings (data://)", ["200 messages per chat, aliases,", "positions: on the watch only"])
    s.box(848, 416, 234, 62, "Voice", ["Recorder (Opus), Player (MP3),", "VoiceOutbox, hold-to-record"])
    s.box(848, 486, 234, 62, "Sensors and system", ["GPS, compass, alarm, vibration,", "notifications, screen events"])
    s.box(848, 556, 234, 62, "Tests (npm test, 66 checks)", ["page runs against a mocked @zos/*", "and a scripted node"], stroke=DIM, tcolor=DIM)

    # arrows
    s.line(310, 250, 400, 250, ACCENT, tail=True)
    s.text(355, 240, "LoRa", 12, ACCENT, "middle", "bold")
    s.text(355, 268, "868 MHz", 11, DIM, "middle")
    s.line(740, 549, 830, 549, ORANGE, tail=True)
    s.text(785, 536, "BLE", 12, ORANGE, "middle", "bold")
    s.text(785, 566, "NUS, L4", 11, DIM, "middle")

    # phone (install only)
    s.rect(830, 650, 270, 40, "#0d1a12", DIM, dash="5 4", r=8)
    s.text(965, 675, "Phone + Zepp app: install only (QR)", 12, DIM, "middle")
    s.save(os.path.join(OUT, "architecture.svg"))


def sequence():
    s = Svg(1120, 900, "Message exchange: watch, node, Reticulum peer")
    s.text(560, 32, "Exchange between watch, node and a Reticulum peer (for example Sideband)", 18, ACCENT, "middle", "bold")
    xs = {"W": 150, "N": 560, "P": 970}
    names = {"W": "Watch (Bip 6)", "N": "Node (T114)", "P": "Peer (Sideband)"}
    for k, x in xs.items():
        s.rect(x - 90, 48, 180, 32, PANEL, LINE)
        s.text(x, 69, names[k], 13, ACCENT, "middle", "bold")

    y = [104]

    def band(title, color=YELLOW):
        s.rect(20, y[0] - 16, 1080, 24, "#14261a", LINE, r=6)
        s.text(34, y[0], title, 12.5, color, weight="bold")
        y[0] += 30

    def msg(a, b, label, sub=None, color=ACCENT, dash=None):
        x1, x2 = xs[a], xs[b]
        d = 1 if x2 > x1 else -1
        s.line(x1, y[0], x2 - 6 * d, y[0], color, 1.8, dash=dash)
        mid = (x1 + x2) / 2
        s.text(mid, y[0] - 6, label, 12, TEXT, "middle")
        if sub:
            s.text(mid, y[0] + 14, sub, 10.5, DIM, "middle", italic=True)
            y[0] += 14
        y[0] += 26

    band("0. When the watch connects (protocol v0: ASCII lines, one answer line per command)")
    msg("W", "N", "BLE connect, pairing restored (L4 without a code)", "first pairing: Numeric Comparison, only as the first after a full watch reboot", ORANGE)
    msg("W", "N", "DETECT (KISS, 4 bytes)  /  INFO  /  TIME <unix>  /  EVENTS ON", None)
    msg("N", "W", "C0 08 46 C0  /  IDENTITY .. DELIVERY ..  /  TIME OK  /  EVENTS ON", None, DIM, "5 3")
    msg("W", "N", "BLE (MTU, interval)  /  LIST  /  HEARD  /  GPS  /  BEACON  /  LOC", None)

    band("1. Outgoing text")
    msg("W", "N", "PUT <id> <dest> <utf8 hex>", "the watch picks the id; body <= 192 bytes")
    msg("N", "W", "ACK STORED <id>", "state 'queued' in the chat", DIM, "5 3")
    msg("N", "P", "LXMF over LoRa (opportunistic packet, or link when known)", "retries 30 s .. 15 min, same message hash; path requests with back-off", BLUE)
    msg("P", "N", "delivery proof", None, BLUE, "5 3")
    msg("N", "W", "!DLV <id>", "event (EVENTS ON): 'delivered'; GET <id> after a reconnect", DIM, "5 3")

    band("2. Incoming text (the node is only a receive buffer; the history lives on the watch)")
    msg("P", "N", "LXMF message (packet, link packet or Resource <= 4 KB)", "signature checked against the announce of the sender", BLUE)
    msg("N", "P", "proof, only after the message is stored in the ring", "blocked sender: nothing, even no proof", BLUE, "5 3")
    msg("N", "W", "!MSG <id> <sender>", "event; also at connect via LIST", DIM, "5 3")
    msg("W", "N", "LIST [skip]  ->  READ <id>  (-> PART <id> <offset> for long texts)", "first 187 bytes in READ, rest in PART")
    msg("N", "W", "LIST .. <ids>  /  MSG <id> <from> <time> <flags> <hex>", None, DIM, "5 3")
    msg("W", "N", "DONE <id>", "the node frees the record (marked read)")

    band("3. Position (GPS) and beacon")
    msg("W", "N", "SENDLOC <hash> hex:<text>", "node builds Sideband telemetry (FIELD_TELEMETRY) from its own GPS")
    msg("N", "P", "LXMF with location + battery + status line", "Sideband shows a point on its map", BLUE)
    msg("P", "N", "telemetry from the peer, or answer to ASKLOC", None, BLUE, "5 3")
    msg("N", "W", "!LOC <hash>", "watch: LOC <hash> -> lat/lon -> 'Where' arrow and 'Radar'", DIM, "5 3")
    msg("W", "N", "BEACON ADD <hash> / SET interval=.. still=1", "runs on the node, also while the app is closed", ORANGE)

    band("4. Voice message in a chat (details: voice-pipeline.svg)")
    msg("W", "N", "VOICE BIN <size> <crc> TO <dest> <id>   then raw bytes (Opus file)", "244-byte Write Commands, one at a time; CRC only at the end")
    msg("N", "W", "ACK VOICE BIN 0   ...   ACK VOICE END <size> <crc>", "the watch may sleep now", DIM, "5 3")
    msg("N", "P", "link + Resource: FIELD_AUDIO [0x08 Codec2 2400, bytes]", "after Opus -> Codec2 transcoding on the node", BLUE)
    msg("N", "W", "!DLV <id>  or  !NDLV <id> after 10 min", "VOICESTATE <id> after a reconnect", DIM, "5 3")
    end = y[0] + 10
    s.h = end
    life = "".join(
        f'<line x1="{x}" y1="80" x2="{x}" y2="{end - 12}" stroke="{LINE}" stroke-width="1.2" stroke-dasharray="4 5"/>'
        for x in xs.values())
    s.parts.insert(0, life)
    s.save(os.path.join(OUT, "sequence-messaging.svg"))


def voice():
    s = Svg(1120, 700, "Voice message pipeline")
    s.text(560, 32, "Voice message: from the finger to Sideband", 19, ACCENT, "middle", "bold")
    # watch row
    s.rect(20, 56, 1080, 150, "#0d1a12", LINE, r=12)
    s.text(36, 80, "WATCH", 12, ORANGE, weight="bold")
    steps = [
        ("Hold 'Reply'", ["0.5 s hold = push-to-talk", "release = stop; < 1 s:", "'Too short'"]),
        ("Recorder", ["Opus WB 16 kHz, SILK 20 ms", "<= 10 s, ~26 KB", "device:os.mic needed", "old file removed first"]),
        ("Review screen", ["Listen / Send /", "Record again / Cancel", "(plays the RAW take)"]),
        ("VoiceOutbox", ["queue, retry after BUSY", "15 s, VOICESTATE after", "reconnect, keeps 20 files"]),
        ("BLE upload", ["VOICE BIN <size> <crc>", "TO <dest> <id>", "244 B Write Commands,", "140 ms each, ~1.7 KB/s"]),
    ]
    x = 36
    for i, (t, body) in enumerate(steps):
        s.box(x, 96, 188, 96, t, body, size=11, stroke=ORANGE if i == 4 else LINE, tcolor=ORANGE if i == 4 else ACCENT)
        if i < len(steps) - 1:
            s.line(x + 188, 144, x + 208, 144, ACCENT)
        x += 208
    s.text(560, 226, "26 KB in ~15 s over BLE (measured 22 Dec 2026, version 0.11.4); a failed CRC is only known at the end: ERR VOICE CRC", 11.5, DIM, "middle", italic=True)

    # node row
    s.rect(20, 244, 1080, 262, "#0d1a12", LINE, r=12)
    s.text(36, 268, "NODE (T114)", 12, ORANGE, weight="bold")
    nsteps = [
        ("RX ring 8 KB", ["bytes land as they come,", "CRC32 of the whole file", "checked at the end"]),
        ("Opus decode", ["libopus fixed-point,", "framing resync, final-", "range check per packet", "~2.5 s per 10 s clip"]),
        ("Filter chain E", ["300-3000 Hz band, +7 dB", "at 2.5 kHz, -3 dB at 500 Hz,", "gate, compressor,", "normaliser, limiter", "~2.8 s"]),
        ("16 -> 8 kHz", ["63-tap half-band", "decimation; limiter", "after decimation"]),
        ("Codec2 2400", ["1 Opus packet = 1 frame", "= 6 bytes; ~4.3 s;", "FFT from CMSIS-DSP"]),
        ("LXMF + link", ["FIELD_AUDIO", "[0x08, bytes] ~3.2 KB", "link + Resource,", "~1.1 s + air"]),
    ]
    x = 36
    for i, (t, body) in enumerate(nsteps):
        s.box(x, 284, 168, 110, t, body, size=11)
        if i < len(nsteps) - 1:
            s.line(x + 168, 339, x + 176, 339, ACCENT)
        x += 176
    s.text(560, 420, "Measured 22 Dec 2026 on the board: a 10.16 s recording is transcoded in 10.7 s (Opus 2.5 + filters 2.8 + Codec2 4.3 + Reticulum 1.1);", 11.5, TEXT, "middle")
    s.text(560, 438, "VOICESEND to Sideband delivered in 8.1 s; user verdict: 'very intelligible' (clarity is preferred over naturalness).", 11.5, TEXT, "middle")
    s.text(560, 462, "Node refuses a new upload while one is armed or transcoding: ERR VOICE BUSY (watch retries after 15 s); no memory: ERR VOICE MEMORY.", 11.5, DIM, "middle", italic=True)
    s.text(560, 482, "No delivery path for 10 minutes: !NDLV, the bubble says 'not delivered' and offers 'Retry voice message' (the watch uploads the kept file again).", 11.5, DIM, "middle", italic=True)

    # peer + memory
    s.rect(20, 524, 530, 150, "#0d1a12", LINE, r=12)
    s.text(36, 548, "PEER", 12, BLUE, weight="bold")
    s.lines(36, 570, ["Sideband decodes Codec2 (pycodec2 / libcodec2) and plays it.",
                      "Codec2 2400 sounds 'robot, but clear' - this is final, do not tune it.",
                      "Not yet: voice FROM Sideband to the watch (the node does not store",
                      "text-less messages; Codec2 -> MP3 and a file path to the watch are planned)."], 11.5)
    s.rect(570, 524, 530, 150, "#0d1a12", LINE, r=12)
    s.text(586, 548, "NODE MEMORY WHILE TRANSCODING", 12, ORANGE, weight="bold")
    rows = [("Opus decoder", "18.5 KB"), ("Codec2 2400 (CMSIS FFT)", "12.1 KB (was 31.5)"), ("transcoder buffers", "7.1 KB"),
            ("file in heap (when it fits)", "<= 48 KB"), ("RNS task stack", "24 KB, 11.6 KB free at minimum"),
            ("heap free at minimum", "~33-40 KB of ~176 KB"), ("flash for both codecs", "+112 KB")]
    for i, (a, b) in enumerate(rows):
        s.text(586, 572 + i * 16, a, 11.5, TEXT)
        s.text(1084, 572 + i * 16, b, 11.5, ACCENT, "end")
    s.save(os.path.join(OUT, "voice-pipeline.svg"))


def autonomy():
    s = Svg(1120, 640, "Autonomy: how the app lives and sleeps")
    s.text(560, 32, "Autonomy and power: the model", 19, ACCENT, "middle", "bold")
    s.text(560, 54, "rule of the product: screen off = PAUSE (BLE link closed); only 'Exit' ends the work", 12.5, DIM, "middle")

    s.box(60, 90, 300, 150, "ACTIVE (screen on)",
          ["BLE link up (L4), events on,", "inbox synced, GPS/sensors only on", "the screens that need them.", "'Always online': the app keeps the", "screen on while it is open."],
          stroke=GREEN if False else ACCENT)
    s.box(440, 90, 300, 150, "PAUSED (screen off)",
          ["link CLOSED first (disconnect, 300 ms),", "no timers, no GPS, no sensors.", "The page may live on or be closed by", "the system: setWakeUpRelaunch(true)", "brings it back to the same place."], stroke=BLUE, tcolor=BLUE)
    s.box(820, 90, 260, 150, "CHECK (scheduled mode only)",
          ["alarm (@zos/alarm) opens the page,", "screen on, connect, LIST/READ,", "new message: big card + vibration +", "click, held 10 s; nothing new:", "straight back to pause."], stroke=ORANGE, tcolor=ORANGE)
    s.line(360, 130, 440, 130, ACCENT)
    s.text(400, 122, "screen off", 11.5, ACCENT, "middle")
    s.line(440, 190, 360, 190, BLUE)
    s.text(400, 182, "screen on", 11.5, BLUE, "middle")
    s.text(400, 208, "reconnect + sync", 10.5, DIM, "middle")
    s.line(740, 130, 820, 130, ORANGE)
    s.text(780, 122, "after N min", 11.5, ORANGE, "middle")
    s.text(780, 150, "(1/5/10/15/30)", 10.5, DIM, "middle")
    s.line(820, 200, 740, 200, DIM, dash="5 3")
    s.text(780, 192, "no news /", 11, DIM, "middle")
    s.text(780, 218, "10 s elapsed", 11, DIM, "middle")
    s.path("M 950 240 C 950 300, 260 300, 230 244", ORANGE, 1.6, "5 3", head=True)
    s.text(590, 304, "touch during a check = normal session (ACTIVE)", 11.5, ORANGE, "middle")

    # mode table
    s.rect(40, 330, 1040, 190, "#0d1a12", LINE, r=12)
    s.text(60, 356, "The three modes (Settings -> Battery mode)", 14, ACCENT, weight="bold")
    cols = [60, 250, 590, 850]
    heads = ["Mode", "Screen off means", "Messages while the screen is off", "Cost"]
    for c, h in zip(cols, heads):
        s.text(c, 382, h, 12, ORANGE, weight="bold")
    rowsd = [
        ("Always online", "app keeps the screen on while open", "arrive at once (event !MSG)", "highest: screen + BLE all the time"),
        ("Economy", "pause: link closed, page may be closed", "wait on the node (it is the buffer);", "lowest: nothing runs"),
        ("", "", "fetched when the screen comes on", ""),
        ("Scheduled check", "pause + alarm in N min", "checked every N min with the screen", "one short wake every N min"),
        ("", "(1, 5, 10, 15 or 30)", "on, card + vibration + click", "(experimental, needs notifications)"),
    ]
    for i, r in enumerate(rowsd):
        for c, v in zip(cols, r):
            s.text(c, 406 + i * 22, v, 11.5, TEXT)
    s.text(60, 520 - 8, "Exit: the question 'Leave Reticulim Watch?' appears in every mode (swipe back on main, KEY_BACK, KEY_HOME) so a careless swipe does not end the work.", 11, DIM)

    s.rect(40, 540, 1040, 80, "#0d1a12", LINE, r=12)
    s.text(60, 564, "What the app does to save power", 13, ACCENT, weight="bold")
    s.lines(60, 584, ["No background BLE exists in Zepp OS (App Service cannot use mst*, has no timers), so a scheduled check is a page launch by an alarm.",
                      "Watch GPS is switched on by the app only on 'Where' / 'Radar' and off on leaving; node GPS is off by default and warns about +30 mA.",
                      "Reading time on message arrival: the screen is held 15 s so a message that arrives just before the system timeout can be read."], 11)
    s.save(os.path.join(OUT, "autonomy.svg"))


GREEN = "#34c759"


def menu_map():
    tree = ("Main screen  [title = link state, people icon, gear]", [
        ("Chat  (tap a row)", [
            ("Strip 'Reply': tap -> keyboard (RU/EN/123/HEX) -> PUT", []),
            ("Strip 'Reply': HOLD 0.5 s -> record voice", [("Review: Listen / Send / Record again / Cancel", [])]),
            ("Strip: pull up -> panel: Reply / Contact card / Back", [("Contact card (alias, address, heard)", [])]),
            ("GPS icon (trusted chat) -> warning -> GPS menu", [
                ("Send position once", []), ("Start / stop GPS beacon for this contact", []),
                ("Switch node GPS on / off", [])]),
            ("Where (arrow, distance, compass)", [("Radar", []), ("Ask for position (ASKLOC)", []), ("Watch GPS on / off", [])]),
        ]),
        ("Contacts  (people icon)", [
            ("Trusted contacts (alias on the watch, <= 64)", [("Add by address / set alias", [])]),
            ("Nearby (announces the node heard)", []),
        ]),
        ("Settings  (gear)", [
            ("Connect / Disconnect, status", []),
            ("Remote node", [("Name, frequency, bandwidth, SF, CR (pickers)", []), ("TX power, airtime limit, LED (sliders)", []),
                             ("Silent mode, GPS (toggles) -> Apply -> confirm", [])]),
            ("Telemetry (what the position carries)", []),
            ("GPS beacon (interval, still, recipients)", []),
            ("My position (node GPS / watch GPS)", []),
            ("Battery mode (3 modes, vibration, sound, popup)", []),
            ("Interface size (x1 / x1.25 / x1.5)", []),
            ("Journal", []), ("Voice: test (lab, Bluetooth test)", []),
            ("Language (ru / uk / en / de)", []), ("Device pairing (search, pair, forget)", []),
            ("Skins (green / red / yellow)", []),
        ]),
        ("Long press on a chat row", [("Clear chat history (watch copy only)", [])]),
        ("Back-swipe / top key on main", [("'Leave Reticulim Watch?' Exit / Cancel", [])]),
    ])

    leaves = [0]
    pos = {}

    def layout(node, depth):
        title, kids = node
        if not kids:
            y = leaves[0]
            leaves[0] += 1
            pos[id(node)] = (depth, y)
            return y
        ys = [layout(k, depth + 1) for k in kids]
        y = (ys[0] + ys[-1]) / 2
        pos[id(node)] = (depth, y)
        return y

    layout(tree, 0)
    n = leaves[0]
    rowh = 27
    colw = [300, 330, 345, 330]
    xs = [20]
    for w in colw[:-1]:
        xs.append(xs[-1] + w + 38)
    W = xs[-1] + colw[-1] + 20
    H = 70 + n * rowh + 20
    s = Svg(W, H, "Menu and screen map")
    s.text(W / 2, 32, "Menu and screen map of Reticulim Watch", 19, ACCENT, "middle", "bold")
    s.text(W / 2, 52, "every screen lives inside one page, so the Bluetooth link survives navigation; swipe right = back", 12, DIM, "middle")

    def draw(node, parent_xy=None):
        title, kids = node
        depth, y = pos[id(node)]
        x = xs[depth]
        cy = 70 + y * rowh + rowh / 2
        w = colw[depth]
        colors = [ACCENT, ORANGE, BLUE, DIM]
        c = colors[min(depth, 3)] if depth else ACCENT
        s.rect(x, cy - 12, w, 24, PANEL, c, r=6, sw=1.4)
        s.text(x + 8, cy + 4, title if len(title) < 58 else title[:57] + "...", 11, TEXT)
        if parent_xy:
            px, py = parent_xy
            mx = px + 19
            s.path(f"M {px} {py} L {mx} {py} L {mx} {cy} L {x} {cy}", LINE, 1.3)
        for k in kids:
            draw(k, (x + w, cy))

    draw(tree)
    s.save(os.path.join(OUT, "menu-map.svg"))


def pipeline():
    s = Svg(1120, 600, "Build pipeline and install by QR code")
    s.text(560, 32, "From a commit to the watch: GitHub Actions, GitHub Pages, Zepp app", 19, ACCENT, "middle", "bold")
    s.text(560, 54, ".github/workflows/build-and-publish.yml  ·  free GitHub-hosted runner  ·  no secrets", 12, DIM, "middle")

    # triggers
    s.rect(20, 76, 230, 300, "#0d1a12", LINE, r=12)
    s.text(135, 100, "Triggers", 14, ACCENT, "middle", "bold")
    s.box(36, 114, 198, 54, "push to main", ["dev = that commit"], size=11)
    s.box(36, 176, 198, 54, "daily 04:23 UTC", ["fresh package stamps (48 h)"], size=11)
    s.box(36, 238, 198, 54, "Run workflow (manual)", ["same as a push"], size=11)
    s.box(36, 300, 198, 62, "push tag vX.Y.Z", ["tag = app.json version", "-> release job"], size=11, stroke=ORANGE, tcolor=ORANGE)

    # build job
    s.rect(290, 76, 370, 300, "#0d1a12", LINE, r=12)
    s.text(475, 100, "Job build (ubuntu-latest)", 14, ACCENT, "middle", "bold")
    s.box(306, 114, 166, 92, "dev channel", ["checkout main", "npm ci", "npm test (66 checks)", "preview build -> .zab"], size=11)
    s.box(480, 114, 166, 92, "stable channel", ["newest v* tag", "(git worktree)", "npm ci, npm test,", "preview build -> .zab"], size=11)
    s.box(306, 216, 340, 72, "tools/ci/make_site.py", ["each .zab -> its .zpk -> install/<ch>/reticulim-watch.zip",
                                                       "QR: zpkd1://<owner>.github.io/<repo>/install/<ch>/…",
                                                       "index.html, channels.json"], size=11)
    s.box(306, 298, 340, 62, "upload", ["Pages artifact (_site)", "run artifact: the .zab files (14 days)"], size=11)
    s.line(250, 210, 290, 210, ACCENT)

    # deploy + release
    s.box(700, 114, 190, 92, "Job deploy", ["GitHub Pages", "<owner>.github.io/", "<repo>/"], size=11.5, stroke=BLUE, tcolor=BLUE)
    s.line(660, 160, 700, 160, ACCENT)
    s.box(700, 230, 190, 130, "Job release (tags)", ["build the tag twice", "GitHub Release: store .zab", "+ preview .zpk", "then starts a run on main", "-> stable on the site"],
          size=11.5, stroke=ORANGE, tcolor=ORANGE)
    s.path("M 234 331 C 450 400, 600 380, 700 330", ORANGE, 1.6, "5 3", head=True)

    # site
    s.rect(920, 76, 180, 300, "#0d1a12", LINE, r=12)
    s.text(1010, 100, "Install page", 14, BLUE, "middle", "bold")
    s.lines(934, 124, ["index.html:", "  steps, warnings", "  QR stable / dev", "install/stable/", "install/dev/",
                       "  reticulim-watch.zip", "  *.zab, qr.svg/png", "channels.json"], 11.5)
    s.line(890, 160, 920, 160, BLUE)

    # install path
    s.rect(20, 400, 1080, 180, "#0d1a12", LINE, r=12)
    s.text(36, 424, "INSTALL (the user)", 12, ORANGE, weight="bold")
    steps = [("Screen", ["install page open on", "a computer or tablet"]),
             ("Phone: Zepp app", ["Developer Mode -> + -> Scan", "reads zpkd1://...zip"]),
             ("Zepp app", ["zpkd1 -> https, GET the", "package (sends the", "account token to the host)"]),
             ("Watch (Bluetooth)", ["Zepp app installs", "Reticulim Watch;", "restart the watch"]),
             ("Node (BLE, L4)", ["pair once (code on the", "node screen), then the", "app works with the T114"])]
    x = 36
    for i, (t, body) in enumerate(steps):
        s.box(x, 440, 190, 92, t, body, size=11, stroke=ORANGE if i == 2 else LINE, tcolor=ORANGE if i == 2 else ACCENT)
        if i < len(steps) - 1:
            s.line(x + 190, 486, x + 214, 486, ACCENT)
        x += 214
    s.text(560, 556, "Same mechanism as `zeus preview --local`: a zpkd1:// QR to a preview-mode .zpk (a production package is refused); "
           "unofficial channel.", 11.5, DIM, "middle", italic=True)
    s.save(os.path.join(OUT, "ci-pipeline.svg"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    pipeline()
    architecture()
    sequence()
    voice()
    autonomy()
    menu_map()
    print("written to", os.path.abspath(OUT))
