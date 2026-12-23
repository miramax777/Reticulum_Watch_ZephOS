# Reticulim Watch — context handoff (23 Dec 2026)

This document is for a new chat that handles **only the watch app**. The node firmware lives in a separate repository `~/IdeaProjects/Reticulum_Watch_Node_Mesh_Node_T114` and in a separate chat. Until 23 Dec both projects lived in one folder `~/Documents/ChatGPT/Reticulim` (`watch/` and `firmware/`). The detailed journal of all versions and experiments is `docs/DEVLOG.md` (the version-by-version development journal, newest at the end; until 23 Dec it was `README.md`). `README.md` is now the public documentation in English, with diagrams (`docs/img`, generators in `tools/docs`) and a link to the node firmware https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114.

Talk to the user **in Russian**.

## 1. What this is

**Reticulim Watch** is a Reticulum/LXMF client on the **Amazfit Bip 6** watch (Zepp OS, a mini app in JS).
- appId **1198683**, name «Reticulim Watch», `app.json`: API_LEVEL 3.0 (compatible/target/min).
- Bip 6 platforms: Pamir / PamirW / PamirW64, width 390.
- Permissions: `device:os.ble`, `alarm`, `notification`, `geolocation`, `compass`, `mic`. `device:os.mic` is not documented anywhere, but without it the recorder does not work.

How it works: the watch ⟷ BLE (NUS, level 4) ⟷ the **Heltec T114** node (our own firmware: microReticulum + LoRa + LXMF) ⟷ LoRa ⟷ the Reticulum network (Sideband etc.). The phone takes no part in the working setup: its Bluetooth is off and is switched on only to install the app.

**The watch ↔ node protocol is `docs/PROTOCOL.md`.** It is a shared contract with the node chat; a copy lives in their repository. Changes only by the rule at the top of that file.

There is also a second app, the **diagnostic client** `gatt/` (appId 1198684, «Reticulum Client GATT»). It was used to test pairing in November and is no longer needed. Do not touch it.

## 2. Status

- **0.12.0 — verified 22 Dec** together with the firmware: voice messages in chats work ("on the whole everything went fine and everything works").
- **0.12.1 (code 33) — coded, not verified.** Test plan: `docs/test-plans/TEST-PLAN-0.12.1.md`. It addresses two of the user's remarks on 0.12.0:
  1. Holding «Ответить» (Reply) for about a second gave a red screen «Ошибка: empty file» (Error: empty file), in English. Now an empty file is read once more after 400 ms; after that it is «Слишком коротко — держите дольше» (Too short — hold longer) on the strip and in the app's language; the threshold is 1 s.
  2. Your own voice message sounds very quiet on the watch at a system volume of 100 %. Cause: the watch plays the raw microphone recording (speech averages −32 dBFS). The recipient hears the version that the node levelled and compressed (−20.8 dBFS, 11 dB louder). The recorder has no gain, `Player.setVolume` is the system volume, and Opus cannot be re-encoded in JS. 0.12.1 only writes the watch volume to the log (`evVoiceVolume`). The real fix is to play the version from the node (section 9).
- Tests: `npm test` — 66 checks, all pass (22 Dec).

Verified stages (all on the user's watch): chats and inbox sync (0.7.0), the main screen, autonomy, the beacon (0.8.x), positions, «Где» (Where), the radar, the compass (0.9.x), the voice lab (0.10.x), Bluetooth speed (0.11.x), voice messages in chats (0.12.0).

## 3. Code layout

One page `page/index.js` = `Page({ ...appPage })`; all screens are internal so that the BLE link does not break on transitions. `app.js` keeps the launch parameter (`check` — a check started by the alarm, `chat:<hash>` — from a notification).

| File | What it does |
| --- | --- |
| `lib/app-page.js` (~3800 lines) | All screens, rendering, taps, lifecycle, autonomy, notifications, the voice lab. At the end `Object.assign(appPage, chatVoice)`. |
| `lib/chat-voice.js` | Voice messages in chats (page methods): hold-to-record, the review screen `voiceReview`, playback, the bubble. |
| `lib/voicemsg.mjs` | `VoiceOutbox`: the outbox of voice messages to the node, `ERR VOICE BUSY` → retry after 15 s, `VOICESTATE` on connect, `!NDLV`, «Повторить» (Retry), keeping the last 20 recordings. |
| `lib/voice.mjs` | Formats and transfer: `recordingLength` (length from packets), `crc32`, `sendFile` (as text, 0.10), `sendFileStream` (`VOICE BIN`, incl. `TO`), probes `probeWrites`, `probeFast`. |
| `lib/link.mjs` | `NodeLink`: link states, pairing and reconnecting, lines and replies in order, `!` events, the write queue, `chunk` (write size), `fast` (Write Command), `beginRaw`/`endRaw`. |
| `lib/probe.mjs` | `NusProbe`: a thin layer over `@zos/ble` (`mst*`): scan, connect, profile, TX subscription, RX write, a single confirmation listener. |
| `lib/sync.mjs` | `NodeSync`: inbox (`LIST`/`READ`/`PART`/`DONE`), announces, GPS, beacon, positions, sending text (`PUT`) and position (`SENDLOC`), reply parsing. |
| `lib/chats.mjs` | `ChatStore`: history on the watch (index + one file per chat, 200 messages), states of outgoing messages. |
| `lib/settings.mjs` | Settings: language, skin, node, aliases, size, autonomy, sound, Bluetooth (`bleChoice`). |
| `lib/i18n.mjs` | ru / uk / en / de; the app language does not depend on the watch language. Missing key: English, then the key itself. |
| `lib/keyboard.mjs` | Our own button keyboard RU / EN / 123 / HEX (the system one on Bip 6 is Latin only). |
| `lib/nodeconfig.mjs` | Node settings (`CONFIG`/`SET`/`NAME`/`TEL`), EU sub-band rules, beacon airtime estimate. |
| `lib/contacts.mjs`, `positions.mjs`, `geo.mjs` | Contacts, the last positions of contacts, distances and bearings. |
| `lib/probe-page.js`, `ble-journal.mjs` | Diagnostic leftovers; the log of a connection attempt. |
| `test/*.test.mjs` | `node --test`. `app-chat`, `app-menu`, `app-page` run the whole page on substituted `@zos/*` modules (`registerHooks`) against a "scripted node". |
| `tools/make_assets.py` | Corner and arrow PNGs, `click.mp3`. `tools/check-macos-nus.sh` + swift — a check of the node screen from the Mac. |
| `assets/bip6/` | The icon, arrows and corners for the skins, `click.mp3`, the lab sounds. |

**Screens:** main (trusted contacts in orange, unknown senders in grey), contacts and «Рядом» (Nearby; announces), conversation, keyboard, settings, remote node (value pickers, sliders, «Применить» (Apply)), contact, telemetry, log, language, skin, size, autonomy, beacon, «Моя позиция» (My position), GPS and one-off sending, «Где» (Where; arrow, compass), radar, the exit question, clearing a conversation, «Голос: проверка» (Voice: test; the lab), the voice review screen.

**Rendering:** rows (`rows`) in a `VIEW_CONTAINER` under a fixed title. `put(key, …)` reuses widgets by key and updates them in place via `setProperty(MORE)`. The conversation panel and the pop-up card are separate layers.

**Taps** (`listenTap`) are strict: press and release on the same widget, no movement over 18 px, not during scrolling and not right after it. A 0.6 s hold on the main screen clears a conversation. `stripTouch` is the «Ответить» (Reply) strip: tap — keyboard, pull up — panel, 0.5 s hold — voice recording.

**Watch files** (`data://`, everything is wiped on every reinstall via `zeus preview`):
- `reticulim-settings.json`, `reticulim-chats.json`, `chat-<hash>.json`, `reticulim-positions.json`;
- `voice-<id>.opus` (sent), `voice-rec.opus` (under review), `voice-test.opus` (the lab).

The BLE bond is stored in the watch system and survives a reinstall.

## 4. Zepp OS / Bip 6 pitfalls (found by experiment, not in the documentation)

**BLE**
- A fresh pairing with Numeric Comparison succeeds **only as the first one after a full restart of the watch**. Restoring from the bond always works.
- After installing a new version, `mstBuildProfile → false`, and the node sees a connect and a 0x13 disconnect in a loop: the watch holds the profile of the killed previous instance. Only a watch restart cures it. The app stores the profile handle (`settings.bleProfile`) and deletes the old one before building. After two failures in a row it stops trying by itself and shows a hint.
- `mstWriteCharacteristic` is a Write Request. `mstWriteCharacteristicWithoutResponse` exists (the `@silver-zepp/easy-ble` library calls it), returns `true`, and the `mstOnCharaWriteComplete` confirmation arrives for it too.
- **A second write issued before the first one is confirmed is silently dropped by Zepp.** This applies to writes of any kind: write queues do not work.
- The watch accepts MTU 247; writes of up to 244 bytes go through. The watch keeps the interval at 40 ms.
- The Bluetooth settings are automatic by default (`bleChoice`): 244 bytes per the MTU and write without response if the call exists. Without this, after every reinstall voice would go 20 bytes at a time, for minutes. The «Проверить Bluetooth» (Test Bluetooth) test in the lab saves what it found.

**Sound**
- Recorder: only `codec.OPUS` into `data://`; the format is opus_demo framing (see `PROTOCOL.md`).
- The recorder **writes over the old file without truncating it**: a short recording ended with the tail of an old long one. The file is deleted before recording (`rmSync`).
- START arrives with a delay (up to ~2.7 s): the 10 s countdown runs from START, the length is taken from packets. If stopped at about one second, the file may stay empty.
- **One player and one recorder per app:** a second `create()` returns `undefined`. The player is `mediaPlayer()`; its events go to `playReport`. Recorder events go to whoever started it (`recSession`: the lab or a chat).
- The player plays MP3 (8–32 kHz) and Opus from the recorder; Ogg Opus stays silent. The click is audible only with 0.4 s of silence at the start of the file: the amplifier is waking up.

**Lifecycle**
- With the screen off the page **keeps living**, although the documentation promises an exit after 10 s. The user's model: screen off = pause; work ends only with the «Выйти» (Exit) button.
- `setWakeUpRelaunch`, restoring the screen (`settings.resume`) after a relaunch.
- App Service cannot use `mst*` BLE and has no timers. That is why the scheduled check is the page being launched by an `@zos/alarm` alarm.

**Rendering**
- Layer order = creation order: a widget created anew lies on top of a neighbour updated in place.
- An IMG's `src` cannot be changed via MORE, so the widget key includes `src`.
- Text height via `getTextLayout`. Long labels at a large size become a scrolling marquee (`text_style.NONE`). Whole paragraphs: `paraRow` (0.11.3: the log was cut off with «…»).
- `Page({...appPage})` copies the object: getters are evaluated at copy time, so methods only.

**Other**
- The Bip 6 system keyboard is Latin only. There is no offline voice input in Russian.
- `zeus build` works in the agent's sandbox after a fresh `npm ci` in a copy under `/tmp` (verified 23 Dec 2026, 24 s, no login); the repository's own `node_modules` was installed on the Mac and lacks the Linux `sharp` binary. Installing on the watch is still done by the user (`npm run preview:app` on the Mac, or the QR install page, section 11).
- In tests, Node mock timers fire a timer set inside a timer only on the next `tick`: ticks go in 10 ms steps.
- `NodeLink` has `forget()`: forget the saved node and disconnect. A method with the same name silently overrides it: 0.11.4 almost forgot the node. Check the name before adding a method.

## 5. The user's decisions (product)

- **Main screen:** trusted contacts (those with an alias on the watch) in orange, and unknown ones who wrote, in grey. Announces are in «Контакты → Рядом» (Contacts → Nearby). Connecting is in the settings.
- **The title is the link state:** «Нет ноды» (No node) / «Нет связи» (Offline) in red, «Подключение к ноде» (Connecting to node) in yellow with dots, «Чтение данных» (Reading data), «На связи» (Online) in green. Unread counters on the rows.
- **Autonomy — all three modes are needed:** «Всегда на связи» (Always online), «Экономный» (Economy), «Проверка по расписанию» (Scheduled check; 1/5/10/15/30 min). The «Выйти?» (Exit?) question is in every mode.
- **Aliases and chat history** are stored only on the watch; the node is only a receive buffer. Later: a copy on the node's external flash and export via Side Service.
- Our own keyboard with large keys; node settings are changed via the «Применить» (Apply) screen.
- Before GPS is switched on, a warning about battery drain. The beacon is silent telemetry without text; a one-off send carries the text «📍 Позиция» (📍 Position).
- A voice message is ≤ 10 s. Recording is **holding «Ответить» (Reply)** (as in messengers). Then the review screen: «Прослушать» (Listen), «Отправить» (Send), «Перезаписать» (Record again), «Отмена» (Cancel). Not delivered within 10 minutes: «не доставлено» (not delivered) and «Повторить голосовое» (Retry voice message).
- Voice sound: **intelligibility over naturalness** (processing E on the node, "robotic, but clear"). Do not change the sound.
- **All messages in the app's language and meaningful** (not «empty file»).
- Interface: functional, dense, a "Matrix console" in the green skin. Skins green/red/yellow, three interface sizes, four languages.

## 6. How to work with the user

- The user installs the app himself and tests it on the watch, sends logs and photos of the screen. He is not a BLE or embedded specialist: exact steps are needed.
- **Every version gets a test plan** `docs/test-plans/TEST-PLAN-<version>.md` (model: 0.12.1). **The user's decision of 23 Dec:**
  - plans are **in English**; Russian UI labels go in «» with the English translation in parentheses: «Ответить» (Reply);
  - the plan is delivered **as a file** (a file card), not as text in the chat; the reply has one line on the gist.
  - All earlier plans are already translated in `docs/test-plans/`. Chat with the user is still in Russian.
  
  Plan structure:
  - at the start: what we test and what must be running;
  - numbered steps: first where ("Watch", "Window 3", "Phone"), then the exact command in a code block, then "Expected: …";
  - at the end, "What to send".
- Everything written into the repository (docs, code comments, test plans, commit messages) is in English; Cyrillic only as literal data (i18n `ru` table, test strings, Russian UI labels quoted in «» with the English label).
- **No example values** where a real one is needed: the user pastes examples as they are. The real values:
  - Sideband on the Mac: `bb295188792e7180ab77f94e95d56a60`;
  - node, lxmf.delivery: `6f447b7c1e8c27fd259e5ed03a848add`;
  - node, identity: `9877cd99922271e0938596eb046d061e`.
- The expected result is written in words ("the reply contains the word RUNNING"): a bare word in code the user will type as a command.
- **Installing on the watch** (in every plan):
  1. in Scheduled check mode, leave via «Выйти» (Exit);
  2. phone: Bluetooth on;
  3. from the repository root: `npm run preview:app`, QR in the Zepp app;
  4. phone: Bluetooth off;
  5. **full restart of the watch** (lower button 5 s → «Перезапуск» (Restart)).
  If the install wiped the selected node: the gear → «Сопряжение устройств» (Device pairing) → «Найти» (Search) → «RNode Reticulim». There will be no comparison code; the bond stayed on the watch.
- Stop programs on the Mac **only with Ctrl+C**, never Ctrl+Z (a stopped `rnsd` once held the port and ruined a test). Leave the node console with Ctrl+]. The `ps aux | …` check only in window 3.
- The node port changes (`/dev/cu.usbmodem11401` last time): the user looks it up in the first console line or via `ls /dev/cu.usbmodem*`. There is a space between `--port` and the port (the user once ran them together).
- The user sometimes types in the English layout: «Lf» = «Да» (yes).
- Do not offer "one more similar variant" without new information: every experiment must answer a specific question.
- Product decisions are the user's; at a fork, ask; when the task is clear, do it.

## 7. The agent's environment

- The Linux sandbox sees only the connected folders. The node code is in another repository. If you need to look into the firmware for the protocol, ask to connect `~/IdeaProjects/Reticulum_Watch_Node_Mesh_Node_T114` and only read it: firmware changes belong in its chat.
- `npm test` from the root (Node 22, `node --test`); `node_modules` is already in the repository (in `.gitignore`).
- Git: there is an initial commit; the rest is in the user's index. In the connected folder only `git --no-optional-locks …`: a plain `git status` once left `.git/index.lock` behind.
- **Existing files only by editing (Edit), never by rewriting them whole:** that is how `README.md` was lost in November. A new file: Write.
- Downloaded files are untrusted: a separate folder, Python with `-I`.

## 8. Working together with the node chat

- Voice messages and new features almost always touch both sides. Describe what is needed from the node briefly to the user so he can pass it on to its chat: command, reply, event, per `PROTOCOL.md`.
- Joint testing: the test plan is written by the chat whose change it is. The plan states which version of the other side is needed.
- The node now runs the 22 Dec firmware with voice messages in chats. It does not need changing for 0.12.1.

## 9. Next (proposed to the user on 22 Dec, awaiting a decision)

1. **Test 0.12.1** (`docs/test-plans/TEST-PLAN-0.12.1.md`).
2. **The return audio path node → watch**, one step for two tasks:
   - your own voice message sounds on the watch as loud and clear as for the recipient;
   - incoming voice messages from Sideband (right now the node does not store messages without text, and they never reach the watch).
   
   Node side: store incoming voice messages, Codec2 → MP3 (the watch plays MP3 8–32 kHz), transfer the file to the watch. The node's TX path is now 20-byte notifications; it will have to be widened.
   
   Watch side: a command to receive a file into `data://`, a bubble for an incoming voice message, playback.
   
   Design the protocol together with the node chat.
3. Later: transcoding during reception on the node (the watch does not change); files and pictures (2 MB ceiling, slow over LoRa); storing chats on the node's external flash; export via Side Service.

## 10. Where the history is

- `docs/DEVLOG.md` — the version-by-version development journal, 0.4.0 → 0.12.1, with the reasons behind decisions (formerly `README.md`).
- All earlier test plans are in `docs/test-plans/` (translated into English, paths to the app fixed). The Russian originals and the shared old `HANDOFF.md` (watch + node) are in the node repository (`docs/test-plans/`, `HANDOFF.md`). The folder `~/Documents/ChatGPT/Reticulim/` is an archive; the user is going to delete it.

## 11. CI and the QR install page (added 23 Dec 2026)

- `.github/workflows/build-and-publish.yml`: on push to `main`, daily at 04:23 UTC and on manual runs it builds two channels, **dev** (`main`) and **stable** (newest `v*` tag), each `npm ci` → `npm test` → a build in Zeus's preview mode (`tools/ci/build-channel.sh` → `tools/ci/build-preview.cjs`), then `tools/ci/make_site.py` makes the GitHub Pages site: per channel `install/<ch>/reticulim-watch.zip` (the `.zpk` from the `.zab`, the same file `zeus preview --local` serves), the `.zab`, a QR code `zpkd1://miramax777.github.io/Reticulum_Watch_ZephOS/install/<ch>/reticulim-watch.zip`, `channel.json`; plus `index.html` and `channels.json`. A pushed tag `vX.Y.Z` (must equal `app.json` `version.name`) gets a GitHub Release with the production `.zab` (`zeus build`, for the Zepp store) + the preview `.zpk`, then the release job starts a run on `main` (tags cannot deploy to the `github-pages` environment). No secrets.
- Facts behind it: Zeus asks for a login only for `preview`/`bridge` (`utils/pre-check.js`); `preview --local` serves the `.zpk` as `.zip` and prints `zpkd1://<ip>:<port>/…`; the Zepp app turns `zpkd1` into `https` and sends the user's `Apptoken` to that host (zepplin wiki). Package `packageInfo` has `timeStamp` + `expiredTime` 172800 (48 h): unknown whether enforced for direct links, hence the daily rebuild. GitHub disables scheduled workflows in public repos after 60 days without activity.
- **Preview mode is required** (found 23 Dec 2026, round 1 of TEST-PLAN-ci-install): for a `zeus build` package (`packageInfo.mode` `production`) the Zepp app says "Only preview packages are supported" and installs nothing. `zeus preview` builds in preview mode but always forces a login (also with `--local`), so `tools/ci/build-preview.cjs` calls Zeus's own `chooseBuildPackages` + `modules.buildSupportV3Config(root, BuildMode.PREVIEW, …)` (after `initVariable` for `build` and `fetchDevices`, via `module-alias` like `bin/main.js`) — internals of zeus-cli 1.10.0. Preview `.zab` = one `.zpk` (~240 KB), no `.ip-package`. `make_site.py` refuses non-preview packages.
- **Round 2 verified 23 Dec 2026:** the preview build from the page installed on the Bip 6 from the Zepp app on Android (run #2, commit 9959adb). No tag pushed yet, so no release and no Stable channel; on non-tag runs the job "GitHub Release for the pushed tag" shows as skipped (0 s).
- Open (TEST-PLAN-ci-install.md): parts E (tag v0.12.1 → release + Stable) and F; whether a package older than 48 h is refused and whether an installed preview app keeps working after 48 h; iOS.
- When the build changes (new files the app needs, other targets in `app.json`), check `tools/ci/` still works: `python3 -I tools/ci/test_make_site.py` and the README section 11.9 recipe. `make_site.py` refuses a `.zab` with more than one `.zpk` (one target only, like `preview --local`).
- All text in this repository is English (the user's rule of 23 Dec 2026). HANDOFF.md, CLAUDE.md and docs/DEVLOG.md were translated from Russian on 23 Dec 2026.
