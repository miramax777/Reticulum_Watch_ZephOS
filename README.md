# Reticulim Watch

**A Reticulum / LXMF messenger client that runs on the watch itself.** The app runs on an
Amazfit Bip 6 (Zepp OS) and talks over Bluetooth LE to its own LoRa node, a Heltec Mesh Node
T114 running our **custom node firmware**. The node is the Reticulum peer: it holds the identity, announces, encrypts, routes and stores.
The watch is the screen, keyboard, microphone and compass. The phone is needed only once, to install the app.

```
 Reticulum network  <-- LoRa 868 MHz -->  T114 node  <-- BLE (secure, level 4) -->  Bip 6 watch
 (Sideband, RNodes)                       (custom firmware,                           (this app)
                                           companion repository)
```

> **Works together with the companion node firmware.** This client is one half of a system. The other half is
> the firmware for the Heltec Mesh Node T114:
> **[miramax777/Reticulum_Watch_Node_Mesh_Node_T114](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114)**.
> The watch does not speak Reticulum itself; it drives the node through a command protocol
> ([`docs/PROTOCOL.md`](docs/PROTOCOL.md), kept identical in both repositories). A node with the **stock RNode
> firmware does not work** with this app (see [section 12.2](#122-the-node-hardware-and-firmware)). Flash the companion
> firmware first, then install the app ([section 11](#11-build-and-install-macos-linux-windows)).

> **Install without building.** Ready builds are published on the install page
> **<https://miramax777.github.io/Reticulum_Watch_ZephOS/>**: scan a QR code with the Zepp app
> (*Developer Mode → Scan*) and the app is installed on the watch. It is rebuilt automatically after every change and once a day.
> Read the notes first ([section 11.1](#111-install-a-ready-build-by-qr-code-no-build-needed)): it is an unofficial
> channel, and the Zepp app sends your account token to the host of the file.

> **Status (23 Dec 2026).** Version **0.12.1** (`app.json` code 33). Everything up to **0.12.0** was
> verified on real hardware (Bip 6 + T114 + Sideband on a Mac). 0.12.1 is written and passes
> `npm test` (66 checks) but has **not been checked on the watch yet**
> (see [`docs/test-plans/TEST-PLAN-0.12.1.md`](docs/test-plans/TEST-PLAN-0.12.1.md)).
> This is a working research project and a personal tool, not a finished product. Section
> [Known limitations](#16-known-limitations-and-roadmap) lists what does not work yet.

> **About the pictures.** The diagrams (`*.svg`) are drawn from the code and the test results.
> The animated menu pictures (`*.gif`) are **schematic mock-ups** that are redrawn from the app's own
> layout constants and English strings. They are **not photographs or screen captures** of a watch;
> fonts and small details differ. Real captures can be added to [`docs/img/screens/`](docs/img/screens/)
> (see [section 18](#18-real-screenshots-and-regenerating-the-pictures)).

---

## Contents

1. [What it does](#1-what-it-does)
2. [Architecture](#2-architecture)
3. [How Reticulum traffic flows](#3-how-reticulum-traffic-flows)
4. [Menu and screen structure](#4-menu-and-screen-structure)
5. [Messaging](#5-messaging)
6. [Positions, GPS, beacon, radar](#6-positions-gps-beacon-radar)
7. [Voice messages and transcoding](#7-voice-messages-and-transcoding)
8. [Autonomy and power](#8-autonomy-and-power)
9. [Bluetooth link details](#9-bluetooth-link-details)
10. [Data, storage and security](#10-data-storage-and-security)
11. [Build and install](#11-build-and-install-macos-linux-windows) · [install by QR code](#111-install-a-ready-build-by-qr-code-no-build-needed) · [build pipeline](#119-the-build-pipeline-github-actions-for-maintainers)
12. [Compatibility: watch models and the node](#12-compatibility-watch-models-and-the-node)
13. [Repository layout](#13-repository-layout)
14. [Tests and test plans](#14-tests-and-test-plans)
15. [Version history](#15-version-history)
16. [Known limitations and roadmap](#16-known-limitations-and-roadmap)
17. [Zepp OS findings that are not in the documentation](#17-zepp-os-findings-that-are-not-in-the-documentation)
18. [Real screenshots and regenerating the pictures](#18-real-screenshots-and-regenerating-the-pictures)
19. [Related repositories, sources, license](#19-related-repositories-sources-license)

---

## 1. What it does

### Messaging
- **Text chats** with Reticulum/LXMF peers (Sideband, NomadNet-style clients). Messages go through
  the node: the watch sends `PUT`, the node signs, encrypts and transmits over LoRa, and the delivery
  proof turns the bubble to *delivered*.
- **Trusted contacts and strangers.** A contact is *trusted* when you gave it an alias on the watch (up to 64).
  The main screen lists trusted contacts (orange) and strangers who wrote and are unread (grey),
  with unread-count badges. Announces the node heard are under *Contacts → Nearby*.
- **Own multi-tap keyboard** (RU / ENG / 123 / HEX) with large keys: the Bip 6 system keyboard is Latin only.
- **History on the watch** (200 messages per chat); the node is only a receive buffer.

### Position and telemetry
- **GPS on the node** (optional module, off by default): one-off position to a contact, or a **node-side
  beacon** that keeps sending while the watch app is closed. The position travels as Sideband telemetry and shows up as a map point in Sideband.
- **Where / Radar**: arrow, distance, bearing and age of a contact's last position; compass-aware arrow; radar view of all contacts.
- **Ask for position** (`ASKLOC`) sends a telemetry request to a Sideband contact.

### Voice
- **Hold the Reply strip to talk** (up to 10 s), review (listen / send / record again / cancel), then the
  node transcodes Opus to Codec2 2400 with a clarity-first filter chain and sends it to Sideband.
  See [section 7](#7-voice-messages-and-transcoding).

### Node management from the watch
- Edit the node's **name, frequency, bandwidth, SF, CR, TX power, airtime limit, LED, silent mode, GPS**, with
  EU sub-band warnings, an *Apply* step and a confirmation screen.
- **Telemetry settings** (precision, altitude, speed, course, battery, temperature, signal, status text), **GPS beacon** settings.

### Autonomy
- Three battery modes (*Always online*, *Economy*, *Scheduled check* every 1/5/10/15/30 min),
  notification card or system notification, vibration, optional click sound, screen held 15 s after a message.
  See [section 8](#8-autonomy-and-power).

### Interface
- Four languages (ru, uk, en, de; the app language is independent of the watch language, default ru), three skins
  (green, red, yellow), three interface sizes (×1, ×1.25, ×1.5), a "console Matrix" look: dense and functional.

---

## 2. Architecture

![System architecture](docs/img/architecture.svg)

### 2.1 Three parties

| Party | Hardware / software | Role |
| --- | --- | --- |
| **Watch** (this repository) | Amazfit Bip 6, Zepp OS 4.6, mini app JS, API 3.0, 390 × 450 | UI, chat history, aliases, positions, recorder and player, BLE client. **Holds no Reticulum keys.** |
| **Node** ([companion firmware](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114)) | Heltec Mesh Node T114 V2: nRF52840 + SX1262, Arduino core with SoftDevice S140, microReticulum | Reticulum identity, announces, LXMF, links and resources, flash storage, LoRa, optional GPS, voice transcoder, BLE server (Nordic UART). |
| **Network / peers** | Sideband (Mac/Android/Linux), RNodes, `rnsd`, other nodes | Whoever you talk to. On the test bench a stock RNode (A7BB) with `rnsd` on a Mac is the radio gateway for Sideband. |

The **phone** takes part only in installation: *Zepp app → Developer Mode → scan the QR code from `zeus preview`*.
After that its Bluetooth is switched off in the normal setup.

### 2.2 Watch app modules

| File | Responsibility |
| --- | --- |
| `app.js`, `page/index.js` | App shell. A single `Page({...appPage})`: every screen is an internal screen of one page, so the BLE connection survives navigation. `app.js` keeps the launch parameter (`check` = scheduled check, `chat:<hash>` = from a notification). |
| `lib/app-page.js` (~3800 lines) | All screens, drawing (rows in a `VIEW_CONTAINER` under a fixed header), strict touch handling, life cycle, autonomy, notifications, voice lab. |
| `lib/chat-voice.js` | Voice in chats: hold-to-record, review screen, playback, voice bubble. |
| `lib/link.mjs` | `NodeLink`: link state machine (idle, scanning, found, connecting, confirm, securing, online, failed), pairing, reconnect, line requests and ordered replies, `!` events, write chunking, Write Command mode, raw transfers. |
| `lib/probe.mjs` | `NusProbe`: thin layer over the `@zos/ble` `mst*` API: scan, connect, profile, TX subscription, RX writes, one completion listener. |
| `lib/sync.mjs` | `NodeSync`: inbox (`LIST/READ/PART/DONE`), announces (`HEARD`), GPS, beacon, positions (`LOC`), `PUT`, `SENDLOC`, reply parsing. |
| `lib/voice.mjs`, `lib/voicemsg.mjs` | Recording format tools, CRC32, binary upload, Bluetooth probes; `VoiceOutbox` queue with retries and states. |
| `lib/chats.mjs`, `lib/contacts.mjs`, `lib/positions.mjs`, `lib/geo.mjs` | Chat store, aliases, last positions of contacts, distance and bearing maths. |
| `lib/settings.mjs`, `lib/i18n.mjs`, `lib/keyboard.mjs`, `lib/nodeconfig.mjs` | Settings and skins, four languages, multi-tap keyboard, node configuration rules (EU sub-bands, beacon airtime estimate). |
| `gatt/` | The older diagnostic app *Reticulum Client GATT* (appId 1198684). Used for the pairing research in November 2026; no longer needed, kept as is. |

### 2.3 Protocol between watch and node

ASCII command lines (one per command, one reply line each, `!` lines are events) over the Nordic
UART Service, plus a raw binary mode for voice files. The full contract is
[`docs/PROTOCOL.md`](docs/PROTOCOL.md); it is identical in the
[node firmware repository](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114) and
changes follow a rule: **compatible changes only**, or both sides updated together.

### 2.4 One system, two repositories

| Repository | What it is | Language / toolchain |
| --- | --- | --- |
| **[miramax777/Reticulum_Watch_ZephOS](https://github.com/miramax777/Reticulum_Watch_ZephOS)** (this one) | The watch client (Zepp OS mini app) | JavaScript, Zeus CLI, Node.js |
| **[miramax777/Reticulum_Watch_Node_Mesh_Node_T114](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114)** | The custom firmware for the Heltec Mesh Node T114 V2 | C/C++, Arduino core + SoftDevice S140, microReticulum, RadioLib, Opus, Codec2 |

Almost every feature has a part on each side. The split:

| Feature | On the watch (this repository) | On the node (companion firmware) |
| --- | --- | --- |
| Pairing | search, `mstPair`, code shown on the watch, TX subscription | BLE server, Numeric Comparison, code on the node's screen, USER button confirms, bond in flash |
| Text messages | chat screens, keyboard, history (200 per chat), bubble states | LXMF over LoRa, signatures and encryption, outbox queue, retries, inbox ring, proofs |
| Contacts | aliases (trusted contacts), *Nearby* list | announces heard, contacts restored into Reticulum, blocklist |
| Position | *Where*, *Radar*, compass, watch GPS | GPS module, Sideband telemetry, the beacon (runs without the watch) |
| Voice | hold-to-record, review, upload, voice bubble | Opus → filters → Codec2 2400 transcoding, LXMF audio over a link |
| Node settings | *Remote node* screens, EU rule warnings, *Apply* | radio settings applied without reboot, stored in flash |
| Time | sends `TIME` at connect | keeps Reticulum time, or takes it from GPS |

**Matching versions.** Each watch release needs a firmware that knows its commands. The firmware has no version
numbers yet, so the table names the first firmware build that has them. Use the latest firmware from the companion
repository; the test plan of every watch version says which firmware it was tested with.

| Watch app | Needs node firmware with | First such firmware |
| --- | --- | --- |
| 0.12.0 – 0.12.1 | `VOICE BIN … TO <dest> <id>`, `!NDLV`, `VOICESTATE` (voice in chats) | 22 Dec 2026 |
| 0.11.x | `BLE`, `BLETEST`, `VOICE BIN` (binary upload, MTU 247) | 22 Dec 2026 |
| 0.10.x | `VOICE`, `VOICESEND` (voice lab) | 21 Dec 2026 |
| 0.9.x | `LOC`, `!LOC`, `ASKLOC` | 21 Dec 2026 |
| 0.8.x | `BEACON` | 16 Dec 2026 |
| 0.7.0 | `HEARD`, `EVENTS`, `TEL` | 15 Dec 2026 |

With an older firmware the new commands get `ERR INVALID`; where the app can, it says so on screen
(for example *"The node does not know BEACON: update its firmware."*).

---

## 3. How Reticulum traffic flows

![Message exchange](docs/img/sequence-messaging.svg)

Key points:

- **The node is the Reticulum endpoint.** An outgoing text becomes an LXMF message signed by the node's
  identity. It goes as an opportunistic single packet, or over a link if one is useful. Retries use the same message hash (30 s growing to 15 min), and the node asks for a path when the destination is unknown.
- **Delivery proof** (cryptographic receipt from the peer) turns the bubble into *delivered*, via the
  event `!DLV <id>`. After a reconnect the watch asks `GET <id>`.
- **Incoming messages** are verified against the sender's announce, stored in the node's flash ring, and only
  **then** acknowledged to the sender. The watch fetches them (`LIST → READ/PART → DONE`) on connect and on each `!MSG` event.
- **A blocked sender gets full silence**: no proof, no link acceptance (link packets and resources are dropped).
- **LoRa airtime is the scarce resource**: the node enforces a configurable airtime limit (default 1 % per hour, ≈ 36 s/h).
  A 275-byte position message takes two radio frames (≈ 0.49 s), a proof ≈ 0.17 s.
- **Time**: the node has no clock; at connect the watch sends `TIME <unix>`. The node's GPS also sets the clock.

### 3.1 Pairing (once)

The node must already run the [companion firmware](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114):
it advertises as **RNode Reticulim** and shows the pairing code on its own screen.

1. Fully restart the watch (bottom button 5 s → *Restart*). **This matters:** a Bip 6 completes a fresh
   Numeric-Comparison pairing only as the *first pairing after a full reboot*; a second attempt in the same boot fails without any visible reason (found by experiment, see section 17).
2. Watch: *Settings → Device pairing → Search → RNode Reticulim*.
3. Compare the code on the watch with the one on the node's screen (short press of **USER** shows it),
   confirm on the watch, then **hold USER 2 s** on the node, then tap *Done* on the watch.
4. The app subscribes to the node's TX characteristic; that needs security level 4 on the node, so success of the subscription is the proof that the pairing worked.
5. After that, reconnecting uses the stored bond, with no code (on the test stand level 4 came back in about 0.2 s).

### 3.2 The BLE link

LE Secure Connections with MITM protection (Numeric Comparison), security level 4, 16-byte key. Both the RX write and the TX CCCD require level 4.
ATT MTU 247, writes up to 244 bytes, link interval 40 ms (chosen by the watch).
Details in [section 9](#9-bluetooth-link-details).

---

## 4. Menu and screen structure

![Menu map](docs/img/menu-map.svg)

Every screen lives inside one page. **Swipe right** (or the *Back* button or the back key) goes back. On the main screen
the same gesture, the back key and the top key (*KEY_HOME*) open an *Exit* question in every battery mode, so a careless swipe cannot end the work.
In *Always online* and *Economy* the buttons are *Exit / Cancel*; in *Scheduled check* there is a third one, *Keep in background*, which leaves the app but keeps the checks running (only *Exit* stops them).

### 4.1 Animated walk-throughs (schematic mock-ups)

| | |
| --- | --- |
| ![Menu navigation](docs/img/menu-navigation.gif) | **Navigation.** Main screen → gear → *Settings* (scrolling rows under a fixed header) → *Battery mode* with its three modes. |
| ![Link states](docs/img/link-states.gif) | **Title = link state.** *No node* / *Offline* (red), *Connecting to node…* (yellow, dots step every 0.4 s), *Reading data…* and *Online* (green). |
| ![Chat and keyboard](docs/img/chat-and-keyboard.gif) | **Chat and keyboard.** Bubbles, the *Reply* strip, the multi-tap keyboard, bubble states *queued → delivered*. |
| ![Voice message](docs/img/voice-message.gif) | **Voice message.** Hold *Reply*, record, review screen, upload progress in the bubble, *delivered*. |
| ![Where and radar](docs/img/position-where-radar.gif) | **Position.** GPS icon → GPS menu → *Where* (arrow) → *Radar*. |
| ![Remote node settings](docs/img/remote-node-settings.gif) | **Remote node.** Pickers, sliders, *Apply*, confirmation with warnings. |

### 4.2 Screens

| Screen | What it shows / does |
| --- | --- |
| **Main** | Title = link state (see above). Rows: trusted contacts (orange dot/badge) first, unread first, then by last message; below them strangers who wrote and are unread (grey). Sub-line: last message, or *"3 min ago · ◎ 1.2 km NE"* when a newer position exists. *Tap* opens the chat; *long press* (0.6 s) → *Clear chat history* (watch copy only). Icons: people (contacts; orange dot = unread), gear (settings). |
| **Chat** | Bubbles (own = filled with the skin colour), long messages fold with a corner mark, 20 messages drawn at once (*Earlier…* shows more). Strip at the bottom (node connected): **tap** = keyboard, **pull up** = panel *(Reply / Contact card / Back)*, **hold 0.5 s** = voice. Without a connection the strip says *Not connected* and a tap opens the panel (no *Reply* in it). GPS icon in trusted chats (grey / blue / green). |
| **Keyboard** | Multi-tap RU / ENG / 123 / HEX, press a key again within 1 s to cycle letters, case: lower / once / caps. Text up to 192 UTF-8 bytes. |
| **Voice review** | *Listen / Send / Record again / Cancel* (listen plays the raw take). |
| **Contacts** | Trusted contacts with aliases (add by address, rename, delete), *Nearby* (announces the node heard: name, hops, RSSI), contact card (address, last heard, position). |
| **Where** | Arrow to the contact (north-up, or heading-up when the compass works), distance, bearing, age; grey arrow when older than 15 min; *Ask for the position*; button to switch the watch GPS on/off. |
| **Radar** | All contacts with a position as dots around you, scale adapts. |
| **GPS menu** | State of the node GPS (satellites seen/used), *Where*, *Send telemetry once*, *Start/Stop GPS beacon* (for this contact), *Switch GPS on/off* (warning first: about +30 mA, personal data). |
| **Settings** | Connection status and *Connect/Disconnect*, *Remote node*, *Contacts*, *Telemetry*, *GPS beacon*, *My position*, *Battery mode*, *Interface size*, *Journal*, *Voice: test*, *Language*, *Device pairing*, *Skins*, *Back*. |
| **Remote node** | Name (keyboard), frequency/bandwidth/SF/CR (pickers), TX power, airtime limit, LED brightness (sliders with −/+ and drag), silent mode, GPS; `•` marks differences; *Apply (n)* → confirmation list with warnings (EU sub-band, airtime above the rule, radio parameters that peers must match) → one `SET` line. Battery of the node is shown. |
| **Telemetry** | What a position message carries: precision (exact / ~100 m / ~1 km), altitude, speed, course, battery, node temperature, signal, status text, node state. Stored on the node. |
| **GPS beacon** | Up to 8 recipients, interval, *pause while not moving* (50 m), airtime share bar (normal / near / over the limit), *Send now*, *Stop the beacon for all*. |
| **My position** | Where the watch takes its own position for distances: *Node GPS* (only with a fresh fix ≤ 2 min) or *Watch GPS* (battery warning). |
| **Battery mode** | The three modes + *Check every*, vibration, sound (off / click / watch sound), popup (on/off, style *full screen* / *system*). |
| **Interface size** | Normal / Large / Extra large (buttons, text, keys; lists scroll). |
| **Journal** | Keeps the last 60 events and shows the newest 40, with times (connection, errors, Bluetooth tests, volume). Useful when reporting problems. |
| **Voice: test** | Laboratory: recorder test, playback formats, Bluetooth speed probes (*Test Bluetooth*). |
| **Language / Skins** | ru, uk, en, de / green, red, yellow. |
| **Device pairing** | Search (nodes named `RNode…`), pair, code confirmation, forget node. |
| **Exit question** | *Leave Reticulim Watch? Messages wait on the node: …* → *Exit / Cancel* (plus *Keep in background* in Scheduled check). |

---

## 5. Messaging

### 5.1 Sending
1. Chat → tap the strip → type → *Send*. The watch picks the message id and sends `PUT <id> <dest> <utf8 hex>` (body ≤ 192 bytes).
2. `ACK STORED <id>` → bubble *queued*. The node's queue holds 16 records in flash; when full, the oldest finished record is dropped.
3. LoRa transmission, retries with the same message hash. A proof arrives → `!DLV <id>` → *delivered*.
4. *not delivered* appears when the node gives up; the bubble can be sent again from the chat.

### 5.2 Receiving
- With the link up and `EVENTS ON`, a `!MSG` event makes the watch run `LIST → READ <id>` (`PART` for texts longer than 187 bytes) and `DONE <id>`.
- If the watch was away, the same happens at connect: the node's inbox (a 52 KB flash ring, power-cut safe) is drained.
- **Cyrillic and any UTF-8** are supported end to end (the node has its own Cyrillic screen font).
- Messages without text (telemetry-only, requests) are acknowledged by the node but not placed in the inbox; position data are parsed into the position book.

### 5.3 Notifications (new message)
- A **full-screen card** (default) or a **system notification**, optional vibration and click sound.
  In *Economy* and *Scheduled check* the screen is held **15 s** after a message arrives, so that a message that arrives just before the system screen timeout can still be read (in *Always online* the screen is on anyway); a palm cover or the wrist gesture ends it.
- Notification action *Open* launches the app at that chat (`chat:<hash>`).

### 5.4 Limits (current)
| Item | Limit |
| --- | --- |
| Outgoing text | ≤ 192 bytes (one queue record) |
| Incoming text | stored whole on the node (≤ 4024 bytes), `READ` shows the first 187 bytes, `PART` the rest |
| Incoming LXMF resources | ≤ 4 KB uncompressed; compressed or bigger resources are refused (link closed) |
| Chat history on the watch | 200 messages per chat |
| Aliases (trusted contacts) | 64 on the watch; the node remembers up to 64 contacts |
| Node outbox | 16 records |
| Node inbox ring | 52 KB (13 flash sectors) |

---

## 6. Positions, GPS, beacon, radar

### 6.1 What produces a position
- **Node GPS (L76K module on the T114).** Powered by the VEXT rail, **off by default**
  (`SET gps=1` turns it on; the app warns first: it adds about **+30 mA**, and a position is personal data).
  Cold start to first fix took about 11 minutes at a window; a hot start after a reboot gave a fix in 21 s.
  The first fix also **sets the node's clock** and re-announces.
- **Watch GPS.** Used only when *Settings → My position* is set to *Watch GPS* and the watch-GPS switch is on. The app then switches the watch GPS on itself, and **only on the *Where* and *Radar* screens**; leaving them switches it off.
  *Switch off the watch GPS* is a button on both screens. With the default source (*Node GPS*) those screens poll the node's GPS every 5 s instead.
- **Compass.** Used for the heading-up arrow; if it is not calibrated, north is up (a note says so).

### 6.2 What a position message carries
Sideband telemetry (`FIELD_TELEMETRY`): time, location (lat, lon, altitude, speed, bearing, accuracy), battery, plus an information line (status text, signal, RAM/NVM if enabled).
Settings are under *Settings → Telemetry*: precision (exact, ~100 m, ~1 km), altitude, speed, course, battery (+ charging), node temperature, signal, status, node state. Sideband shows the point on its map (telemetry older than 90 days is ignored by its map).

### 6.3 One-off and beacon
- **Send telemetry once** (`SENDLOC`): text *"📍 Position"* plus telemetry, to one contact.
- **GPS beacon** (`BEACON`): runs **on the node**, also while the watch app is closed. One GPS snapshot per pulse is sent to all recipients (up to 8), one after another with a gap for each proof, silent (no text),
  without retries, and the latest position wins. Options: interval, *pause while not moving* (50 m), a share of the airtime limit.
  The beacon gets **half** of the airtime limit; if there are more recipients than the airtime allows, they are served in turn and the screen says how many per pulse.
- Capacity rule of thumb at the 1 % limit (36 s/h): a position of 275 bytes ≈ 0.49 s, with extras ≈ 0.61 s; recipients × updates per hour ≲ 36 for half of the budget.

### 6.4 Positions of others
`!LOC` events carry the position of a contact (received telemetry or the answer to `ASKLOC`); the watch stores the last position per contact (`reticulim-positions.json`) and shows distance and bearing on the main screen, in the chat, on *Where* and on *Radar*.
*Ask for the position* sends `ASKLOC` (max 3 tries): Sideband answers only if *Allow requests* is enabled for you (or for trusted contacts).

---

## 7. Voice messages and transcoding

![Voice pipeline](docs/img/voice-pipeline.svg)

### 7.1 User experience
1. **Hold** *Reply* for 0.5 s; a vibration confirms. The strip turns red and counts seconds (up to **10 s**).
   Release shorter than 1 s: *"Too short - hold longer"* and nothing is sent.
2. **Review screen**: *Listen* (plays the raw take), *Send*, *Record again*, *Cancel*.
3. **Send**: the bubble shows *uploading n %*. After the upload the watch may sleep: the node owns the message.
4. **Delivered** when Sideband's proof arrives. If no path to the contact appears within **10 minutes**: *not delivered* with *Retry voice message* (the kept file is uploaded again). The watch keeps the last 20 recordings.

### 7.2 What is recorded and sent
- The Zepp **Recorder** produces Opus (**opus_demo framing**: `[length BE32][final range BE32][packet]`, 16 kHz mono, SILK wideband, 20 ms frames), about 26 KB for 10 s. It needs the undocumented permission **`device:os.mic`**.
- The watch uploads the raw file with `VOICE BIN <size> <crc32> TO <dest> <id>`: bytes in **244-byte Write Commands, one at a time**, 140 ms each (≈ 1.7 KB/s, ≈ 15 s for 26 KB). The CRC is checked **only at the end**, by choice: a failure is cheap (a message appears; resend, re-record or type text).

### 7.3 What the node does (transcoding)
| Stage | What happens | Measured (10.16 s clip, 22 Dec 2026) |
| --- | --- | --- |
| Receive | 8 KB RX ring, whole-file CRC32 | — |
| Opus decode | libopus (fixed-point). The framing parser resynchronises on damaged headers; `final range` of every packet is checked | 2.5 s |
| Filter chain **E** | 300–3000 Hz band, +7 dB around 2.5 kHz, −3 dB around 500 Hz, gate, compressor, normaliser, limiter, 63-tap half-band to 8 kHz | 2.8 s |
| Codec2 **2400** | 1 Opus packet (20 ms) = 1 Codec2 frame = 6 bytes; FFT from CMSIS-DSP | 4.3 s |
| LXMF | `FIELD_AUDIO = [0x08 (Codec2 2400), bytes]` (~3.2 KB), link + Resource | 1.1 s + air |
| **Total** | transcoding 10.7 s for 10.16 s of speech; `VOICESEND` reached Sideband in 8.1 s | |

- **Sound design decision: clarity over naturalness.** Chain E sounds "robot, but clear"; the owner's verdict was *"very intelligible"* and the choice is final. In the playback lab Codec2 2400 sounded best, 1200 was medium and 700C partly unintelligible, so only 2400 is used.
- **Playback on the watch** uses the Zepp Player (MP3 8–32 kHz and the Recorder's own Opus; Ogg Opus does not play).
- **Known issue:** the *Listen* button plays the **raw** take, which is about 11 dB quieter (−32 dBFS speech) than what the receiver hears (the node-processed −20.8 dBFS). There is no gain stage in the Recorder and the Player volume is the system volume (already 100 %). Version 0.12.1 only logs the watch volume to the journal. The real fix is a node → watch audio path (Codec2 → MP3 on the node), which is also what incoming voice from Sideband needs.

### 7.4 Memory and resources on the node (while transcoding)
| Item | Size |
| --- | --- |
| Opus decoder | 18.5 KB heap |
| Codec2 2400 with CMSIS FFT | 12.1 KB (31.5 KB before the FFT change) |
| Transcoder buffers | 7.1 KB |
| Whole file kept in heap | ≤ 48 KB, only if it fits with 64 KB to spare (otherwise `ERR VOICE MEMORY`) |
| RNS task stack | 24 KB (≈ 10–11.6 KB free at minimum while transcoding) |
| Heap free at minimum | ≈ 33–40 KB of ≈ 176 KB (RNS idle: ≈ 66 KB used) |
| Flash for both codecs | ≈ +112 KB (the application image ends near 0xB7C00; the 52 KB ring starts at 0xDE000) |
| BLE receive ring | 8 KB (peak seen: 244 bytes, drains at once) |

One transcode runs at a time: a new upload while one is armed or transcoding gets `ERR VOICE BUSY` and the watch retries after 15 s.
These numbers belong to the node firmware repository; they are repeated here because the app's behaviour (retry timers, the 10 s limit, the 2 MB ceiling) is designed around them.

### 7.5 Not done yet
- **Voice from Sideband to the watch.** The node does not store messages without text, and there is no Codec2 → MP3 path nor a fast file transfer node → watch (the TX path is 20-byte notifications).
- Transcoding while receiving (would hide ~10 s). Files other than voice (images; ceiling 2 MB).

---

## 8. Autonomy and power

![Autonomy model](docs/img/autonomy.svg)

### 8.1 The rule
> **Screen off = pause.** Only the *Exit* button ends the work.
> When the screen goes off the app closes the BLE link first and waits. When it comes on again, the app is back where it was, reconnects and takes new messages.
> The node is the buffer, so nothing is lost while the watch sleeps.

### 8.2 The modes (*Settings → Battery mode*)
| Mode | While the screen is on | Screen off | Messages | Cost |
| --- | --- | --- | --- | --- |
| **Always online** | The app keeps the screen on while it is open: it suspends the system screen timeout and the palm / wrist-drop screen-off (and restores them on leaving) | The screen does not go off by itself, so the link stays up | Arrive at once via `!MSG` | Highest (screen + BLE) |
| **Economy** | Normal | Pause: link closed; page may live on or be closed by the system and **relaunched** (`setWakeUpRelaunch`) at the same place | Wait on the node; fetched when the screen comes on | Lowest: nothing runs while asleep |
| **Scheduled check** | Normal | Pause + alarm in N min (1/5/10/15/30) opens the page: main screen, connect, fetch; a new message shows the card with vibration + click for 10 s, otherwise straight back to pause | Latency up to N min | One short wake every N min (experimental) |

Related settings on the same screen: vibration, sound (off / app click / watch sound), popup (card or system notification). *Reopen after sleep* is automatic: it is on in Economy and Scheduled check (the page comes back at the same place after the system closed it) and off in Always online.

### 8.3 What the app does to save power
- **No work while paused:** BLE link closed, no timers, no GPS, no sensors.
- **GPS and compass only where needed:** the watch GPS runs on *Where* / *Radar* only.
- **Node GPS off by default**, with a warning (about +30 mA on the node).
- **No background BLE exists in Zepp OS:** App Service cannot use `mst*` BLE and has no timers. A scheduled check is therefore *a page launched by an alarm* (`@zos/alarm`).
- **Efficient BLE use:** Write Commands, 244-byte writes, no 15 ms interval request (the watch accepts it and returns to 40 ms, stalling the link for no gain).
- **Rendering:** widgets are updated in place (`setProperty(MORE)`), one TEXT per bubble, wrap caches, 20 messages per page: a full repaint is rare.
- Exit question in every mode; a leave first disconnects BLE (300 ms before the page goes) to avoid a stale BLE profile.

### 8.4 Power figures
- **Node (T114)**, approximate figures noted in the development log (not a lab measurement): about 9 mA idle, the TFT adds about 11 mA while lit, the GPS adds about 30 mA (one reading: 20 → 51 mA with the GPS on). Airtime is limited to 1 % per hour by default.
- **Watch:** battery drain has **not been measured** in controlled runs, so this README gives no hours-per-charge claim. The design (above) minimises radio and screen time, but expect Always online to cost the most, and measure on your own watch.

### 8.5 Pitfalls
- After installing a new version the watch may keep the BLE profile of the killed previous instance: the journal shows `mstBuildProfile → false` and the node sees connect/disconnect (0x13) in a loop. **Cure: fully restart the watch.** The app remembers the profile handle and removes the stale one before building; after two failures it stops retrying and shows a hint.
- When testing the scheduled check, leave the app with *Exit* before installing a new version.

---

## 9. Bluetooth link details

| Item | Value | Notes |
| --- | --- | --- |
| Service | Nordic UART `6E400001-B5A3-F393-E0A9-E50E24DCCA9E` | RX `…0002…` (watch writes), TX `…0003…` (node notifies) |
| Advertised name | `RNode Reticulim` | the watch lists names beginning with `RNode` |
| Security | LE Secure Connections, MITM, level 4, 16-byte key | numeric comparison; bond survives watch reboot and re-install |
| ATT MTU | 247 | node requests it after level 4; writes up to 244 B |
| Link interval | 40 ms | chosen by the watch (a 15 ms request is accepted and reverted) |
| Write kinds | Write Request, and the **undocumented** `mstWriteCharacteristicWithoutResponse` (Write Command) | the watch still fires the completion callback for commands |
| In flight | **one write of any kind** | a second write issued before the first is confirmed is silently dropped by Zepp |
| Speeds | requests 244 B ≈ 220–260 ms/write; commands one at a time ≈ 140 ms/write ≈ 1.7 KB/s | measured 22 Dec 2026 |
| Node → watch | notifications, 20 bytes per piece | one reply line per command; slow for files |
| Settings | auto (`bleWrite` 0, `bleFast` null) | 244 B by MTU and `c1` when commands exist; the lab's *Test Bluetooth* can fix other values; a failing write falls back by itself |

---

## 10. Data, storage and security

### 10.1 Where data lives
| Place | What | Survives re-install of the app? |
| --- | --- | --- |
| Watch `data://reticulim-settings.json` | language, skin, saved node, aliases (≤ 64), scale, battery mode, sound, BLE settings | **No** (zeus preview reinstall wipes it) |
| Watch `reticulim-chats.json`, `chat-<hash>.json` | index and ≤ 200 messages per chat | **No** |
| Watch `reticulim-positions.json` | last positions of contacts | **No** |
| Watch `voice-<id>.opus`, `voice-rec.opus` | sent recordings (last 20), take under review | **No** |
| Watch BLE bond | pairing keys | **Yes** (kept by the system); re-select the node under *Device pairing*: it reconnects without a code |
| Node flash | identity, inbox/contacts/config/blocklist ring (52 KB), outbox queue | Yes (independent of the watch) |

The watch is therefore the only place with chat history. Backups/export (via the Zepp Side Service) and a copy on the node's external flash are planned, not built.

### 10.2 Security model
- **BLE:** LE Secure Connections with Numeric Comparison (MITM-protected), level 4, 16-byte key, stored bond. No "Just Works", no home-made application-level cryptography.
- **Reticulum:** end-to-end encryption and signatures are done by the node's identity; the **watch holds no Reticulum private keys**. Losing a watch does not leak the identity, but anyone who can pair with the node over BLE can use it, so keep the pairing window (USER button) under your control.
- **Blocklist** on the node: full silence toward the blocked address.
- **Privacy:** positions are personal data. The app warns before turning GPS on; telemetry precision can be reduced (~100 m, ~1 km); a beacon only goes to recipients you added.
- **Data on the watch is stored unencrypted** in the app's data folder.
- **Installing by QR code** (11.1): the Zepp app sends your Zepp account token to whatever host serves the package of a
  Developer-Mode QR code. The install page is hosted by GitHub Pages; only scan such codes from hosts you trust.
- **Builds come from public CI.** The packages on the install page are built by GitHub Actions from the public sources
  (the commit is shown next to each QR code and in `channels.json`); no secrets are involved.

---

## 11. Build and install (macOS, Linux, Windows)

What gets built here is the **watch mini app**. The node needs its own build: the
[companion firmware](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114) has its own build and flash
instructions. The watch app works with any node that implements [`docs/PROTOCOL.md`](docs/PROTOCOL.md); today that is only this firmware.

There are two ways to get the app onto the watch:

| Way | Who it is for | Needs |
| --- | --- | --- |
| **Ready build by QR code** ([11.1](#111-install-a-ready-build-by-qr-code-no-build-needed)) | anyone | the Zepp app with Developer Mode; nothing on a computer except a screen to show the QR code |
| **Build it yourself** ([11.2](#112-what-you-need-to-build-all-systems)–[11.6](#116-installing-a-self-built-app-step-by-step-all-systems)) | developers, testers of local changes | Node.js 22, a Zepp developer account, `zeus preview` |

How the ready builds are made: [11.9](#119-the-build-pipeline-github-actions-for-maintainers).

### 11.0 First the node

1. Get a **Heltec Mesh Node T114 V2** (nRF52840 + SX1262; the GPS module is optional).
2. Build and flash the firmware from
   **[miramax777/Reticulum_Watch_Node_Mesh_Node_T114](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114)**
   as its README describes (the T114 has a UF2 bootloader: double-press *Reset* and copy the `.uf2` file to the drive that appears).
3. Check that the node is alive: its screen lights up on a short press of *USER*, and it advertises over BLE as **RNode Reticulim**.
4. Set the LoRa parameters to match your Reticulum peers (frequency, bandwidth, SF, CR) on the node's USB console, or later from the watch under *Settings → Remote node*.

Then install the watch app (a ready build, 11.1, or your own, 11.2–11.6) and pair ([section 3.1](#31-pairing-once)).

### 11.1 Install a ready build by QR code (no build needed)

[![Build and publish](https://github.com/miramax777/Reticulum_Watch_ZephOS/actions/workflows/build-and-publish.yml/badge.svg)](https://github.com/miramax777/Reticulum_Watch_ZephOS/actions/workflows/build-and-publish.yml)

A GitHub Actions workflow builds the app after every change and once a day, and publishes it on the **install page**:

> **Install page: <https://miramax777.github.io/Reticulum_Watch_ZephOS/>**

| Channel | Built from | For |
| --- | --- | --- |
| **Stable** | the newest release tag `v*` (for example `v0.12.1`) | everyone; appears after the first release tag |
| **Development** | the newest commit on `main` | trying the newest changes; may be unfinished or broken |

**Steps**

1. **The node first:** a T114 with the companion firmware ([11.0](#110-first-the-node)). Without it the app can do nothing.
2. **Phone:** Zepp app installed, the Bip 6 bound to it, Bluetooth on.
3. **Phone, once:** switch on Developer Mode: *Profile → Settings → About*, tap the Zepp logo 7 times until a pop-up confirms it.
4. **Computer or tablet:** open the install page. (The QR code must be shown on another screen: the phone's camera scans it.)
5. **Phone:** *Profile → your Bip 6 → Developer Mode* (at the bottom of the device page) → **+** → **Scan** → scan the QR code of the channel you want. Keep Bluetooth on until the watch shows the app as installed.
6. **Watch:** fully restart it (bottom button 5 s → *Restart*), open *Reticulim Watch* and pair with the node ([3.1](#31-pairing-once)).
7. **Updating later:** scan again. The new build **replaces** the installed one and **wipes the app's data** (chats, aliases, positions, settings); the Bluetooth pairing stays, so re-selecting the node needs no code.

**What to know before you scan**

- **An unofficial channel.** This is the Zepp app's Developer Mode, not the Zepp app store. It is how `zeus preview` works for developers, and the watch-face community uses the same direct links, but Zepp can change it: Zepp app 10.8.0 refused such links and 10.8.5 accepted them again.
- **Preview packages only.** The Zepp app installs a directly linked package only if it was built in Zeus's *preview* mode; for a normal `zeus build` package it answers *"Only preview packages are supported"* (seen on 23 Dec 2026 with the first version of this pipeline). The page therefore serves preview builds, the same kind `zeus preview` makes.
- **Your Zepp account token goes to the file's host.** When it downloads the package of a QR code, the Zepp app sends the account token (`Apptoken` header) to the server that hosts the file. For this page that server is GitHub Pages (`github.io`): GitHub sees the request, this project does not. Scan Developer-Mode QR codes only from hosts you trust.
- **Packages carry a time stamp.** A build records its time and an `expiredTime` of 48 hours (`packageInfo` in the package). Whether the Zepp app refuses a directly linked package older than that is **not known yet**, so the page is rebuilt every day and a package is never much older than a day. If an install fails, reload the page and scan again.
- **Same app, both channels.** Stable and Development have the same appId (1198683): installing one replaces the other.
- **Tested:** the mechanism is the one `zeus preview --local` uses, which works with the Zepp app on Android. The install page itself is new and waits for its first check ([`TEST-PLAN-ci-install.md`](docs/test-plans/TEST-PLAN-ci-install.md)). **iPhone is not tested**; a community report says self-made `zpkd1://` codes behave differently with the iOS Zepp app.

### 11.2 What you need to build (all systems)

| Need | Version | Why |
| --- | --- | --- |
| **Node.js** | **≥ 22** (the repo pins `@zeppos/zeus-cli` 1.10.0, whose `engines` field says node ≥ 22.0.0, npm ≥ 9) | Zeus CLI, tests |
| **npm** | ≥ 9 (comes with Node) | dependency install |
| **Git** | any recent | clone |
| **A Zepp developer account** | free; <https://console.zepp.com/> | `zeus login`, required by `zeus preview` |
| **Zepp app on a phone** (Android/iOS) with **Developer Mode** | current | scan the QR code to install; path in the app: *Profile → Bound devices → scroll down → Developer Mode* |
| **Amazfit Bip 6** paired to that Zepp account | Zepp OS 4.6 (tested on 4.6.0.3) | target |
| *(optional)* **Python 3 + Pillow**, **ffmpeg** (with libmp3lame; flite/libopus/libcodec2 only for the voice-lab samples) | 3.9+ | regenerate assets (`tools/make_assets.py`) and docs pictures (`tools/docs/*.py`) |
| **Heltec Mesh Node T114 V2** with the [companion firmware](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114) | the build matching your app version ([section 2.4](#24-one-system-two-repositories)) | the app has nothing to talk to without it |

npm dependencies (from `package.json`, installed by `npm install`): `@zeppos/zeus-cli` 1.10.0, `@zeppos/device-types` 4.0.0, `@silver-zepp/easy-ble` 1.7.8-e (reference for the BLE write calls; the app calls `@zos/ble` directly). Zeus pulls in `sharp` (native image library).

### 11.3 macOS (verified: this is the maintainer's setup)
```bash
# Node 22+ (any of: Homebrew, nvm, fnm, the official installer)
brew install node@22 git          # or: brew install nvm && nvm install 22
git clone https://github.com/miramax777/Reticulum_Watch_ZephOS.git && cd Reticulum_Watch_ZephOS
npm install
npm test                           # 66 checks, all must pass (a few seconds)
npx zeus login                     # opens a browser, sign in to the Zepp developer account
npm run preview:app                # = zeus preview --local --target bip6 ; a QR code appears
```
Then on the phone: Zepp app → *Profile → Bound devices* → scroll → **Developer Mode** → scan the QR code → the app installs on the watch. Optional macOS-only helper: `tools/check-macos-nus.sh` (Swift/CoreBluetooth, checks the node's NUS from the Mac; needs Xcode command-line tools).

### 11.4 Linux (the CI builds on Ubuntu; not exercised by the maintainer on a desktop)
```bash
# Debian/Ubuntu example; any distro works if Node >= 22 is installed
sudo apt-get update && sudo apt-get install -y git curl build-essential python3 python3-pip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
# or: nvm install 22
git clone https://github.com/miramax777/Reticulum_Watch_ZephOS.git && cd Reticulum_Watch_ZephOS
npm install
npm test
npx zeus login
npm run preview:app
```
Notes:
- `sharp` ships prebuilt binaries for glibc and musl on x64/arm64, and `package-lock.json` lists them, so a fresh `npm ci` / `npm install` on Linux gets the right one (verified on 23 Dec 2026: Linux arm64, `npm ci` + `npx zeus build` without any login, 24 s). *Could not load the "sharp" module* means a `node_modules` copied from another system (for example a Mac): delete it and run `npm ci` again, or `npm install --include=optional sharp`.
- `zeus build` needs no Zepp login; only `zeus preview` (and `zeus bridge`) ask for one. A preview-mode build without a login: `node tools/ci/build-preview.cjs` (see 11.9).
- No Bluetooth tools are needed on the PC.

### 11.5 Windows (not tested by the maintainer; expected to work with Zeus CLI's supported setup)
```powershell
# PowerShell. Node 22+ via winget, nvm-windows or the official installer
winget install OpenJS.NodeJS      # check: node -v  (must be >= 22)
winget install Git.Git
git clone https://github.com/miramax777/Reticulum_Watch_ZephOS.git
cd Reticulum_Watch_ZephOS
npm install
npm test
npx zeus login
npm run preview:app
```
Notes:
- Use PowerShell or Git Bash. `node --test test/*.test.mjs` expands the glob itself on Node ≥ 21, so `npm test` needs no shell globbing.
- If `npx zeus` is not found, install Zeus globally: `npm i -g @zeppos/zeus-cli`; the Zepp docs have an environment FAQ for Windows path/permission problems.
- The macOS shell script `tools/check-macos-nus.sh` does not apply; the Python helpers need `python -m pip install pillow` and a DejaVu font (see section 18).

### 11.6 Installing a self-built app, step by step (all systems)
1. Phone: **Bluetooth on**, Zepp app open, the Bip 6 connected, Developer Mode on.
2. If the app is open in *Scheduled check* mode on the watch, leave it with *Exit* first.
3. Computer: `npm run preview:app`, choose nothing (the target is preset), wait for the QR code.
4. Phone: Developer Mode → scan. The watch shows the install progress.
5. Phone: **Bluetooth off** again (the app does not use the phone).
6. **Fully restart the watch** (bottom button 5 s → *Restart*). Always, after every install.
7. Open *Reticulim Watch*. If the installation wiped the saved node, the main screen says *No node*: *Settings → Device pairing → Search → RNode Reticulim*. The bond is still on the watch, so there is **no code** this time. Only a brand-new pairing needs the code and the "first pairing after a full reboot" rule.

### 11.7 Other commands
| Command | What it does |
| --- | --- |
| `npm test` | runs all `test/*.test.mjs` with `node --test`; the page tests run the whole UI against mocked `@zos/*` modules and a scripted node |
| `npm run build` | `zeus build` → an installable `.zab` package in `dist/` (the maintainer installs through `preview`) |
| `npm run preview` | plain `zeus preview` (asks for a target interactively) |
| `npm run preview:gatt` / `build:gatt` | the diagnostic app in `gatt/` (appId 1198684): not needed any more |
| `python3 -I tools/make_assets.py` | regenerates icon, corner/arrow PNGs, click and sample audio (needs Pillow and ffmpeg) |
| `python3 -I tools/docs/make_diagrams.py`, `make_mockups.py` | regenerates `docs/img` |
| `bash tools/ci/build-channel.sh . build/dev [preview\|production]` | what the CI does for one channel: `npm ci`, `npm test`, a preview build (default) or `zeus build`, copies the new `.zab` to `build/dev` |
| `node tools/ci/build-preview.cjs` | a build in Zeus's preview mode (what `zeus preview` builds, the only kind the Zepp app installs from a QR link) without a Zepp login → `dist/*.zab` |
| `python3 -I tools/ci/make_site.py …`, `python3 -I tools/ci/test_make_site.py` | makes the install site from built packages / checks the generator (needs `pip install -r tools/ci/requirements.txt`); see 11.9 |

### 11.8 Troubleshooting
| Symptom | Cause / cure |
| --- | --- |
| `zeus` fails with *Could not load "sharp"* | Platform binary for `sharp` missing: `npm install --include=optional sharp` (see Linux notes) |
| QR scan does nothing | Developer Mode not enabled in the Zepp app, or the account differs from the one used for `zeus login` |
| Pairing: the code never appears or the pairing fails silently | **Fully restart the watch** and try again as the first pairing of that boot; make sure the node's USER button is pressed (short = show code, long 2 s = confirm); check the node screen shows the code |
| Connect → disconnect loop; journal says `mstBuildProfile → false` | Stale BLE profile after an install: restart the watch |
| Title says *Offline* and nothing happens in Scheduled mode | The app was left via *Exit* (that stops checks) or the user disconnected by hand (*Connect* again) |
| Voice upload says `ERR VOICE BUSY` | The node is still transcoding the previous message; the watch retries after 15 s |
| Voice upload fails with `ERR VOICE CRC` / `TIMEOUT` | Bytes lost in the air link; *Record again* or *Retry*; run *Voice: test → Test Bluetooth* once |
| Recording says "microphone did not start" | Permission `device:os.mic` missing (must be in `app.json`) or the system dialog was dismissed |
| Everything is gone after an update | Every re-install (`zeus preview` or a QR code from the install page) wipes the app's data folder (see section 10) |
| QR code: the Zepp app says *"Only preview packages are supported"* | The package was built with `zeus build` (production). The install page serves preview builds since 23 Dec 2026; for your own QR codes build with `node tools/ci/build-preview.cjs` or `zeus preview` |
| QR from the install page: the Zepp app reports a download or install error | Reload the page and scan again (the package may be older than the daily rebuild); check that Developer Mode is on and the phone is online; look at the workflow's last run under *Actions* (a failed or disabled run means the page holds old packages) |
| The install page shows *404* | The workflow has not deployed yet, or Pages is not set to *GitHub Actions* (11.9, one-time setup) |

### 11.9 The build pipeline (GitHub Actions, for maintainers)

![Build pipeline](docs/img/ci-pipeline.svg)

The workflow [`.github/workflows/build-and-publish.yml`](.github/workflows/build-and-publish.yml) runs on GitHub-hosted
`ubuntu-latest` runners, which are free for public repositories. It needs **no secrets**.

**Why a preview build.** The Zepp app installs a package from a `zpkd1://` link only if Zeus built it in *preview* mode
(`packageInfo.mode` = `preview` inside the package); a `zeus build` package (`production`) is refused with
*"Only preview packages are supported"*. `zeus preview` builds in preview mode but always asks for a Zepp login, even with
`--local`. [`tools/ci/build-preview.cjs`](tools/ci/build-preview.cjs) calls the same Zeus functions that `zeus preview` uses
for its build (`chooseBuildPackages` and `buildSupportV3Config` with `BuildMode.PREVIEW`) and stops there: no login, no
upload, no local server. It relies on internals of `@zeppos/zeus-cli` 1.10.0 (pinned by `package-lock.json`), so a Zeus
update may need it adjusted; `make_site.py` refuses any package that is not in preview mode, so a broken build cannot
reach the page unnoticed.

| Trigger | What the run does |
| --- | --- |
| push to `main` | builds **dev** (that commit) and **stable** (the newest `v*` tag, if any), each with `npm ci` → `npm test` → preview build; makes the site; deploys it to GitHub Pages |
| every day at 04:23 UTC | the same, so the packages on the site get a fresh time stamp (see the 48-hour note in 11.1) |
| manual: *Actions → Build and publish → Run workflow* | the same |
| push of a tag `vX.Y.Z` | checks that the tag equals `v` + `version.name` in `app.json`; builds the tag twice; creates (or updates) the GitHub Release with `reticulim-watch-X.Y.Z.zab` (production, `zeus build`: the file for the Zepp app store) and `reticulim-watch-X.Y.Z-preview.zpk` (what the install page serves); then starts a run on `main`, which puts the new stable build on the site |

Tag runs do not deploy the site themselves: GitHub's `github-pages` environment accepts only the default branch, hence the follow-up run.

**What the site contains** (made by [`tools/ci/make_site.py`](tools/ci/make_site.py)):

```
https://<owner>.github.io/<repo>/
├── index.html                       the install page: steps, warnings, a QR code per channel
├── channels.json                    version, commit, package time stamp and links of each channel
└── install/<stable|dev>/
    ├── reticulim-watch.zip          the Bip 6 package: the .zpk taken out of the .zab,
    │                                served as .zip exactly like `zeus preview --local` serves it
    ├── reticulim-watch-<ver>.zab    the full preview build output
    ├── qr.svg, qr.png               zpkd1://<owner>.github.io/<repo>/install/<channel>/reticulim-watch.zip
    └── channel.json
```

The Zepp app turns `zpkd1://` into `https://`, downloads the file and installs it, which is the same path `zeus preview --local`
takes (it serves the same `.zip` from the computer and prints a `zpkd1://<LAN IP>:<port>/…` QR code). The QR codes point to
fixed addresses, so they stay valid; what changes behind them is the package.

**One-time setup of the repository**

1. Push the repository, including `.github/workflows/`, to GitHub. The default branch must be `main`.
2. *Settings → Pages → Build and deployment → Source:* **GitHub Actions**.
3. *Actions → Build and publish → Run workflow* (or push a commit). After about 3–5 minutes the page is live at
   `https://<owner>.github.io/<repo>/`; the run summary shows the address and `channels.json`.

**Releasing a version** (after the usual steps: `app.json` version, `docs/DEVLOG.md`, the table in section 15, a test plan):

```bash
git push origin main
git tag v0.12.2            # must equal "v" + app.json version.name
git push origin v0.12.2    # -> GitHub Release, then the site's stable channel updates
```

Only tag finished versions: the newest `v*` tag (by version order) becomes *stable*, pre-release names included.

**Things that can go wrong**

- **The daily run stops after 60 quiet days.** In a public repository GitHub disables scheduled workflows when the repository
  has had no activity for 60 days. The site then keeps the last packages, which get older than 48 hours. Re-enable the
  workflow under *Actions* or push a commit.
- **Zeus fetches its device list from Zepp** at the start of a build. If Zepp's servers are unreachable, the run fails and the
  site keeps the previous packages; run the workflow again later.
- **Zeus internals.** The preview build uses functions of Zeus that are not a public API (see *Why a preview build*). If a
  run fails in *Build the dev channel* right after a Zeus update, look at `tools/ci/build-preview.cjs` first.
- **Zeus's notice about "intermediate products"** (release job only). `zeus build` (production) adds an `.ip-package` to
  the `.zab` and prints that such a package authorises Zepp to repackage it for other devices; that concerns packages
  given to Zepp (the store). The `.ip-package` holds the project's source files, docs included (about 1 MB); the sources
  are public anyway, and `zeus prune --ip` would strip it. Preview builds (the install page) have no `.ip-package`.
- Each run takes about 3–5 minutes (two `npm ci`, two builds). Run artifacts (the `.zab` files) are kept for 14 days; releases keep theirs.

**Run it locally** (Linux or macOS):

```bash
bash tools/ci/build-channel.sh . build/dev
python3 -m venv .venv-ci && .venv-ci/bin/pip install -r tools/ci/requirements.txt
.venv-ci/bin/python -I tools/ci/test_make_site.py
.venv-ci/bin/python -I tools/ci/make_site.py --out _site --base-url https://example.github.io/Reticulum_Watch_ZephOS/ \
    --channel dev build/dev main "$(git rev-parse HEAD)"
open _site/index.html      # or xdg-open
```

The Zepp app store is still the friendlier way for people (no Developer Mode). Submission is manual (the store reviews
every version, 1–5 working days, with a privacy statement and 360 × 360 screenshots), so it is not part of the pipeline;
the release `.zab` is the file to submit.

---

## 12. Compatibility: watch models and the node

### 12.1 Watch models

The app is written for **one screen: 390 × 450 px, square, Zepp OS API level 3.0 or higher**.
The pixel coordinates in `lib/app-page.js` are fixed for that size (design width 390), so other
screen sizes need layout work, not just a new `deviceSource`.

**Legend:** ✅ verified on hardware by the maintainer · 🟡 not tested, no known blocker, a candidate · 🔴 not tested, will need work or is unsupported.

| Watch | Screen | API level (latest, per Zepp docs) | Zepp OS | `deviceSource` | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Amazfit Bip 6** | 390 × 450 square | 4.2 | 5.0 (tested on 4.6.0.3, model A2435) | 9765120, 9765121, 10158337 | ✅ **verified** (all features up to 0.12.0) | The reference device. `app.json` target `bip6`, platforms Pamir / PamirW / PamirW64. |
| Amazfit Active 2 (Square) | 390 × 450 square | 4.2 | 5.0 | 10223872, 10223873, 10223875 | 🟡 | Same resolution and API generation. Needs a target in `app.json`, an assets folder for it, and a hardware check of BLE write commands, recorder (Opus, `device:os.mic`) and GPS/compass. |
| Amazfit Active | 390 × 450 square | 3.6 | 4.0 | 8323328, 8323329 | 🟡 | Same resolution, older API. Check whatever uses API > 3.6 (none known) and the BLE/recorder behaviour. |
| Amazfit GTS 4 | 390 × 450 square | 3.6 | 3.5 | 7995648, 7995649 | 🟡 | Same resolution, older OS. Same checks. |
| Amazfit Cheetah (Square) | 390 × 450 square | 3.6 | 3.5 | 8257793 | 🟡 | Same resolution, older OS. Same checks. |
| Amazfit Bip 5 Unity | 320 × 380 square | 3.0 | 3.0 | 8782081, 8782088, 8782089 | 🔴 | Meets API 3.0, but the layout (390 × 450) must be rescaled. |
| Amazfit Bip 5 | 320 × 380 square | 2.1 | 2.1 | 8454400, 8454401 | 🔴 | API below 3.0 (`app.json` requires 3.0). |
| Amazfit Bip Max | 432 × 514 square | 4.4 | 5.0 | 11206915 | 🔴 | Needs a layout port. |
| Round watches (Balance, Balance 2/3, Active 2 Round, GTR 4, T-Rex 3 …) | 416–480 round | 3.6–4.4 | 3.5–5.0 | see Zepp's device list | 🔴 | Round screens clip the corners; the whole UI needs redesign. |

**Requirements a watch must meet** (use this as a checklist when testing a new model):
1. Zepp OS API ≥ 3.0 and a 390 × 450 display (or a port of the layout constants).
2. BLE **central** role with the `mst*` API: scan, pair (`mstPair`), connect, build a profile, subscribe, write. **Security level 4 pairing with Numeric Comparison** has to be completed by the system.
3. ATT MTU 247 and 244-byte writes; ideally the undocumented `mstWriteCharacteristicWithoutResponse`.
4. **Recorder** (`codec.OPUS` into `data://`) with the undocumented permission `device:os.mic`; **Player** for MP3.
5. Optional: GPS (`device:os.geolocation`), compass (`device:os.compass`), alarm (`device:os.alarm`), notifications.

**How to try another 390 × 450 model:** add a `targets` entry in `app.json` (copy `bip6` and use that model's `deviceSource` values from the [Zepp device list](https://docs.zepp.com/docs/reference/related-resources/device-list/)), copy `assets/bip6` to `assets/<target>`, change `--target bip6` in the `preview:app` script of `package.json` to your target, then work through [`docs/test-plans/`](docs/test-plans/) starting with 0.12.1, and record the result in this table.

### 12.2 The node: hardware and firmware

The watch is only as good as the node behind it. The app needs a node that runs the
[companion firmware](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114).

| Node | Status | Why |
| --- | --- | --- |
| **Heltec Mesh Node T114 V2** with the [companion firmware](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114) | ✅ **verified** (the reference node) | Implements [`docs/PROTOCOL.md`](docs/PROTOCOL.md), Numeric Comparison pairing with a code on its screen, LXMF, storage, GPS, voice transcoding. |
| Any board with the **stock RNode firmware** (RNode 1.86 tested, on a T114) | 🔴 **does not work** | It speaks KISS to a host, not the app's command protocol; it has no LXMF of its own. Its BLE pairing uses a static PIN with MITM and *DisplayOnly*: a watch without a keyboard (*DisplayYesNo*) cannot complete a MITM-protected pairing with it. Stock RNodes are fine as **other nodes** of the Reticulum network (the test bench uses one as the Sideband gateway). |
| Other nRF52840 + SX1262 boards (e.g. RAK4631) | 🔴 not targeted | The firmware is written for the T114 V2 (pins, screen, button, GPS wiring). A port is possible in principle but does not exist. |
| ESP32-based LoRa boards | 🔴 not targeted | Different platform; no port. |

---

## 13. Repository layout

```
.
├── app.js, app.json, page/index.js     the mini app (appId 1198683)
├── lib/                                app code (see section 2.2)
├── assets/bip6/                        icon, arrows, corner images, click.mp3, voice test sounds
├── test/                               node --test suites (66 checks) + PacketLogger summary test
├── .github/workflows/
│   └── build-and-publish.yml           CI: build, tests, install site on GitHub Pages, releases (section 11.9)
├── tools/
│   ├── make_assets.py                  reproducible PNG/MP3 assets
│   ├── check-macos-nus.sh, *.swift     Mac-side checks of the node's BLE link
│   ├── summarize-pairing.py            SMP summary of a PacketLogger capture
│   ├── ci/                             build-channel.sh, build-preview.cjs, make_site.py (+ its test), requirements.txt
│   └── docs/                           generators of the pictures in docs/img
├── gatt/                               old diagnostic app (appId 1198684)
├── docs/
│   ├── PROTOCOL.md                     watch <-> node protocol (same file in the node firmware repository)
│   ├── DEVLOG.md                       the version-by-version development journal
│   ├── test-plans/                     TEST-PLAN-<version>.md, English, 24 plans
│   └── img/                            diagrams (svg) and menu mock-ups (gif); screens/ for real captures
├── HANDOFF.md                          context for the next agent chat
├── README.md                           this file
└── CLAUDE.md                           instructions for the coding agent
```

The node firmware is not a subfolder or submodule of this repository: clone
[miramax777/Reticulum_Watch_Node_Mesh_Node_T114](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114) next to it.

---

## 14. Tests and test plans

- `npm test` runs `test/*.test.mjs` with Node's built-in runner: link state machine, sync, chats, keyboard, settings, i18n, voice tools, node configuration rules and **whole-page tests** (`app-page`, `app-chat`, `app-menu`) that execute the UI against mocked `@zos/*` modules and a "scripted node". All 66 checks pass (22 Dec 2026).
- **The CI runs the same checks on every build** (section 11.9): `npm test` for each channel and `tools/ci/test_make_site.py` for the site generator; a failing check stops the run and the site keeps the previous packages.
- `zeus build` runs on Linux too after a fresh `npm ci` (verified 23 Dec 2026). Installing self-built versions is still done from the Mac with `zeus preview --local`.
- **Test plans** live in [`docs/test-plans/`](docs/test-plans/): one per version, each with the install steps, numbered steps (window/device → exact command → expected result) and a *What to send* list. There are plans for most versions from 0.7.0 to 0.12.1 (not every patch version has one), plus `voice-1a` / `voice-1b` for the node's voice path.

---

## 15. Version history

| Version | What changed | Verified |
| --- | --- | --- |
| 0.4.0 | First user app: console screen, settings (language, pairing, skins), auto-connect | 24–25 Nov 2026 |
| 0.5.0 | `TIME`, `INBOX`/`READ` (showed the oldest message) | 25 Nov |
| 0.5.1 | Shows the newest message (`LIST` → `READ`) | 14 Dec |
| 0.6.0 | Scrolling settings, *Remote node*, contacts + aliases, own keyboard | with 0.7.0 (15 Dec) |
| 0.7.0 | Chats on the watch, main feed, GPS menu, telemetry, journal | 15 Dec |
| 0.8.0–0.8.10 | Fixed header, GPS beacon, interface size, battery modes, popups, link-state title, unread badges, exit question, read-hold | 16–22 Dec (0.8.10 had pause bugs, fixed in 0.9.0) |
| 0.9.0 / 0.9.1 | Screen off = pause, positions, *Where* / *Radar* / compass, *My position*, watch GPS switch, clear chat | 21 Dec |
| 0.10.0–0.10.2 | Voice lab: recorder, formats, upload to the node | 21 Dec |
| 0.11.0–0.11.4 | Bluetooth speed: MTU 247, 244-byte writes, Write Commands; stale-recording-tail fix | 22 Dec |
| 0.12.0 | Voice messages in chats (hold to record, review, upload, states) | 22 Dec |
| **0.12.1** | "Too short" instead of *empty file*, localized errors, watch volume in the journal | **not yet verified** |

The long form (reasons, measurements, dead ends) is in [`docs/DEVLOG.md`](docs/DEVLOG.md) and in the test plans.
The firmware side of each step (and the node's own test plans, such as voice 1a/1b) is in the
[node firmware repository](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114).

---

## 16. Known limitations and roadmap

**Known limitations**
- **Only with the companion node firmware** on a Heltec T114 V2 ([section 12.2](#122-the-node-hardware-and-firmware)); there is no direct mode without a node.
- **Not in the Zepp app store.** Ready builds install through the Zepp app's Developer Mode (11.1), an unofficial channel that Zepp can change; whether directly linked packages expire after 48 hours, and whether it works with the iOS Zepp app, is still open.
- **Quiet own-voice playback** on the watch (raw take ≈ 11 dB quieter than what the receiver hears).
- **No voice or files from Sideband to the watch** yet; the node does not store text-less messages, and the node → watch path is 20-byte notifications.
- **One fresh pairing per watch boot** (a Bip 6 quirk): after any failed pairing, restart the watch.
- **Reinstall wipes** settings, aliases, chats and positions (the BLE bond stays).
- **Chat history exists only on the watch.**
- The watch must be near the node (BLE range); the node keeps messages while the watch is away.
- Scheduled check is experimental and can interrupt another app for a few seconds.
- Only Bip 6 is verified. Only English-language docs here; the app UI has ru/uk/en/de.
- Messages are text ≤ 192 bytes to send; incoming resources ≤ 4 KB.

**Roadmap (proposed, waiting for decisions)**
1. Check 0.12.1 on the watch.
2. **Node → watch audio path** (Codec2 → MP3 on the node, a faster node → watch file transfer, incoming voice bubble, correct loudness for own voice). Needs protocol work in both repositories.
3. Transcode while receiving (hides ~10 s); files/pictures (ceiling 2 MB; LoRa makes this slow); chat storage on the node's external flash (W25Q128 planned); export through the Side Service.
4. Check the QR install page on a phone ([`TEST-PLAN-ci-install.md`](docs/test-plans/TEST-PLAN-ci-install.md)), then consider submitting stable versions to the Zepp app store.

---

## 17. Zepp OS findings that are not in the documentation

Found by experiment on Bip 6 / Zepp OS 4.6.0.3; treat as observations, they can change in other versions.

**BLE**
- A fresh pairing with Numeric Comparison completes **only as the first pairing after a full reboot** of the watch; the phone is irrelevant.
- After installing a new version: `mstBuildProfile → false` until the watch is restarted.
- `mstWriteCharacteristic` is always a Write Request. `mstWriteCharacteristicWithoutResponse` exists (used by `@silver-zepp/easy-ble`), works as Write Command, and the completion callback still fires.
- **A write issued before the previous one is confirmed is silently dropped** (both kinds). So there is no write queue; fastest is Write Commands one at a time (≈ 140 ms each).
- MTU 247 is accepted, writes up to 244 bytes pass. The watch keeps a 40 ms interval (a 15 ms request is taken and reverted).

**Audio**
- Recorder: only `codec.OPUS` into `data://`; it needs the undocumented permission `device:os.mic`; it **overwrites the file without truncating** (old tail remains: the app deletes the file first); the START event may come up to ~2.7 s late (the app measures 10 s from START and takes the real length from the packets).
- One Player and one Recorder per app (a second `create()` returns `undefined`). Player: MP3 8–32 kHz and the Recorder's own Opus; Ogg Opus is silent. A click sound is audible only with 0.4 s of silence in front (the amplifier wakes up).

**Life cycle and drawing**
- With the screen off the page may live on, contrary to the documentation ("exits 10 s after screen off").
- Widget z-order = creation order, so a widget created anew lies above one updated in place. `src` of an IMG cannot change through `MORE`.
- `Page({...appPage})` copies the object: use methods, not getters.
- The system keyboard of the Bip 6 is Latin only; offline voice input exists only for four fixed-command languages, so the app brings its own keyboard.

---

## 18. Real screenshots and regenerating the pictures

**Real screenshots** are not included yet. Put them in [`docs/img/screens/`](docs/img/screens/) (suggested names: `main.png`, `chat.png`, `settings.png`, `voice-review.png`, `where.png`, `radar.png`, `remote-node.png`) and reference them from this README. The Zepp OS simulator can take screenshots of the running app (a simulator limitation: BLE is not available there, so the screens show without a node), or photograph the watch.

**Regenerating the diagrams and GIFs** (pure Python; the GIFs need Pillow and DejaVu Sans):
```bash
python3 -I tools/docs/make_diagrams.py        # docs/img/*.svg  (no packages needed)
python3 -I tools/docs/make_mockups.py         # docs/img/*.gif  (pip install pillow)
# fonts: set RETICULIM_FONT_DIR to the folder with DejaVuSans.ttf and DejaVuSans-Bold.ttf if they are not found
```
The numbers inside the diagrams come from `HANDOFF.md`, `docs/PROTOCOL.md` and the test plans listed in section 14.

---

## 19. Related repositories, sources, license

- **Companion node firmware:** [miramax777/Reticulum_Watch_Node_Mesh_Node_T114](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114) — the custom firmware for the Heltec Mesh Node T114 V2 that this client needs (microReticulum, LoRa, LXMF, ring storage, GPS, voice transcoder, BLE server). It shares [`docs/PROTOCOL.md`](docs/PROTOCOL.md); the two projects are developed in step.
- **This client:** [miramax777/Reticulum_Watch_ZephOS](https://github.com/miramax777/Reticulum_Watch_ZephOS).
- Reticulum: <https://reticulum.network/> · LXMF · Sideband.
- Zepp OS documentation: <https://docs.zepp.com/>
  - [Zeus CLI](https://docs.zepp.com/docs/guides/tools/cli/) (`zeus login`, `zeus preview`, `zeus build`)
  - [Device list (`deviceSource`, API levels)](https://docs.zepp.com/docs/reference/related-resources/device-list/)
- Libraries used on the node (not in this repo): microReticulum, RadioLib, Opus 1.5.2, Codec2 1.2.0.
- **License:** MIT (see [`LICENSE`](LICENSE)). Copyright © 2026 Miramax.

**Provenance of the numbers.** Facts about the watch app were checked against the code in this repository (and `npm test` passes: 66 checks). Facts about the **node firmware** (ring size, limits, timings of the voice transcoder, memory table, GPS start times, power figures, airtime figures) come from the node's development log and test plans of 21–22 Dec 2026 (for example `docs/test-plans/TEST-PLAN-voice-1b.md`) and from `HANDOFF.md`; they cannot be re-derived from this repository and may change with the [node firmware](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114), whose own documentation is authoritative for them. Zepp device data come from the Zepp documentation pages below.

Sources used for the facts in this document:

- Zepp OS developer documentation, [Zeus CLI](https://docs.zepp.com/docs/guides/tools/cli/), checked 23 Dec 2026
- Zepp OS developer documentation, [Device basic information](https://docs.zepp.com/docs/reference/related-resources/device-list/), checked 23 Dec 2026
- Zepp OS developer documentation, [How to submit an App](https://docs.zepp.com/docs/distribute/) and [Zepp App Developer Mode](https://docs.zepp.com/docs/guides/tools/zepp-app/), checked 23 Dec 2026
- How the Zepp app handles `zpkd1://` QR codes (https, the `Apptoken` header): [zepplin wiki, "Zepp App & QR codes"](https://zff.dev/ysfchn/zepplin/wiki/Zepp-App-%26-QR-codes); direct links in Zepp app 10.8.x: [Amazfit Watch faces forum](https://amazfitwatchfaces.com/forum/viewtopic.php?t=3873); iOS behaviour and 7-day `zeus preview` codes: [raetha/zepp-devkit](https://github.com/raetha/zepp-devkit)
- GitHub Docs, [disabling and enabling a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows) (scheduled workflows stop after 60 days without activity)
- The Zeus CLI 1.10.0 sources in `node_modules/@zeppos/zeus-cli` (login only for `preview`/`bridge`; what `preview --local` serves)
- This repository: `HANDOFF.md`, `docs/PROTOCOL.md`, `app.json`, `package.json`, `lib/*`, `docs/test-plans/*`
