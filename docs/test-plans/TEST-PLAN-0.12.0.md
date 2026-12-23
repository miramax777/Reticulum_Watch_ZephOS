# Test plan: voice messages in chats — December 22 firmware + Reticulim Watch 0.12.0

Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` and the `cd ..` steps were dropped.

What we check (your decisions of December 22):
1. **Recording by holding «Ответить» (Reply).** A short tap works as before (keyboard). Holding records for as long as you keep your finger down (up to 10 s).
2. **Review screen:** «Прослушать» (Listen), «Отправить» (Send), «Перезаписать» (Re-record), «Отмена» (Cancel).
3. **Sending.** The watch transfers the recording to the node; the node transcodes it itself and sends it to the contact. After the transfer the watch can be switched off; the node finishes without it.
4. **Voice bubble** in the conversation: tapping it plays your recording; below it is the state — «передача N %» (transfer N %), «отправлено» (sent), «доставлено» (delivered).
5. **Not delivered within 10 minutes** — «не доставлено» (not delivered) and a «Повторить голосовое» (Retry voice message) button.
6. **Speed without «Проверить Bluetooth» (Check Bluetooth).** After reinstalling, the watch picks 244-byte writes without response on its own.

You need the node, the watch, the A7BB and Sideband on the Mac.

Windows:
- **window 1** — node console (the whole test);
- **window 2** — `rnsd` with the A7BB;
- **window 3** — build, install, checks.

Working directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

The addresses are real:
- **Sideband (Mac):** `bb295188792e7180ab77f94e95d56a60`;
- **node:** `6f447b7c1e8c27fd259e5ed03a848add`.

## A. Preparation

**A1. Window 3:**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer|voice_capture" | grep -v grep
```
Expected: empty. If something is left, use `kill` with the process number from the second column.

## B. Firmware

**B1.** Only the node is connected over USB. **Window 3:**
```
bash firmware/build-t114.sh
```
Expected: no `warning`, at the end `OK: … app range [0x26000, …)`. In the sandbox it was 0xB7C00; on the Mac usually less.

**B2. Window 1:**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Expected: a line `BOOT ready ble=1 …`. Leave the console open until the end of the test.

## C. Watch

**C1.** If the app is open in check mode, leave it with «Выйти» (Exit).
- **Phone:** Bluetooth on.
- **Window 3:** `npm run preview:app`, QR in Zepp, install.
- **Phone:** Bluetooth off.

**C2. Watch:** restart (bottom button 5 s → «Перезапуск» (Restart)). If the install erased the selected node (the main screen says «Нет ноды» (No node)): gear → «Сопряжение устройств» (Device pairing) → «Найти» (Find) → «RNode Reticulim»; there will be no comparison code, the pairing remained on the watch. Wait for «На связи» (Connected).

## D. Sideband

**D1.** Connect the A7BB with a second cable. **Window 3:**
```
ls /dev/cu.usbmodem*
```
Expected: two ports. The node's port is from the first line of window 1 (`--- Miniterm on /dev/cu.usbmodem…`, last time 11401), the other is the A7BB (last time 11101).

**D2. Window 2** (with a space between `--port` and the port; if the A7BB is on a different port now, substitute it):
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem11101
```
Wait for `Started rnsd`, then start Sideband.

**D3. Sideband:** open the conversation with the node `6f447b7c1e8c27fd259e5ed03a848add` and send it the text "Привет" (Hello).
Expected:
- **window 1:** a line about a received LXMF message;
- **watch:** a conversation with this sender and the text "Привет" appears on the main screen.

This is how the watch gets a conversation with Sideband: after reinstalling there are no chats on the watch.

## E. Voice message

**E1. Watch:** open this conversation. Press «Ответить» (Reply) and **hold**. After half a second the bar at the bottom turns red: first «● Включаю микрофон…» (● Turning on the microphone…), then a short vibration and «● Запись 0 с — отпустите» (● Recording 0 s — release). After the vibration say a phrase of about five seconds and lift your finger.

Expected: the «Голосовое» (Voice message) screen with the text `Голосовое для …: 5,… с, … КБ` (Voice message for …: 5.… s, … KB) and buttons «Прослушать» (Listen), «Отправить» (Send), «Перезаписать» (Re-record), «Отмена» (Cancel).

**E2.** «Прослушать» — your phrase plays, and the button is now labelled «Остановить» (Stop). Press «Остановить».

**E3.** «Перезаписать» — a new recording starts at once: `… запись N с из 10` (… recording N s of 10) and a «Стоп» (Stop) button. Say a different phrase, press «Стоп». Expected: the review screen again, with the new length.

**E4.** «Отправить». Expected:
- **watch:** the conversation again; at the bottom a bubble `▶ Голосовое N с` (▶ Voice message N s), below it the time and `передача N %` (transfer N %), after 10–15 s `отправлено` (sent), later `доставлено` (delivered);
- **window 1**, in order:
  - `# VOICE BEGIN …`, `# VOICE KEPT …`;
  - a line starting with `# BLE REPLY ACK VOICE END`;
  - a line `# VOICE BLE …`, ending with `write requests 0` and `commands` with a number. This means the watch picked write-without-response itself, without «Проверить Bluetooth»;
  - `# VOICE TO id=…: complete, transcoding, then it goes`;
  - `# VOICE READY …`;
  - `# VOICE TO id=…: on its way`;
  - lines `# LXMF LINK …` and finally `delivered id=…`;
  - `# BLE EVENT !DLV …` with the same id.
- **Sideband:** a new voice message in the conversation. Listen to it: it is the phrase from E3 and sounds as before ("robot, but intelligible").

**E5. Watch:** tap the bubble `▶ Голосовое …`. Expected: your recording plays and the bubble shows `■`. Tap again — the sound stops and `▶` returns.

**E6. The watch finishes without a link.** Record and send one more voice message (E1, then «Отправить»). As soon as `отправлено` appears under the bubble, leave the app: swipe right on the main screen → «Выйти» (Exit). Wait a minute and open the app again.
Expected:
- **window 1:** while the app is gone, the node reaches `delivered id=…` on its own;
- **watch:** after «На связи» the bubble shows `доставлено`. The watch learned this itself, via the `VOICESTATE` command — visible in window 1 as `# BLE COMMAND VOICESTATE …`.

## F. Not delivered and «Повторить» (Retry)

**F1. Sideband:** close the program completely. Do not touch `rnsd` in window 2.

**F2. Watch:** record and send a voice message (E1, then «Отправить»). Expected: `отправлено` under the bubble.

**F3.** Wait 10–15 minutes; the watch screen may turn off.
Expected:
- **window 1:** `# LXMF LINK …` attempts, then a line `# LXMF LINK id=…` containing `given up`. If the watch is connected at that moment — also `# BLE EVENT !NDLV …` with the same id;
- **watch** (after waking, if the screen went off): under the bubble `не доставлено` (not delivered), below it the «Повторить голосовое» (Retry voice message) button. If the event arrived without the watch, it learns this on connecting via `VOICESTATE`.

**F4.** Start Sideband again and wait a minute. **Watch:** «Повторить голосовое».
Expected: `передача N %` → `отправлено` → `доставлено` again; in Sideband — this voice message.

## G. Small things

**G1. Too short.** Hold «Ответить» and release right after the vibration. Expected: the bar shows «Слишком коротко — держите дольше» (Too short — hold longer) for a couple of seconds; no voice message in the conversation.

**G2. Short tap.** Tap «Ответить» and release at once. Expected: the text keyboard, as before. Leave it with a swipe right.

## Wrap-up

1. **Sideband:** close.
2. **Window 2:** Ctrl+C.
3. **Window 1:** Ctrl+].
4. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer|voice_capture" | grep -v grep
   ```
   Expected: empty.

## What to send

- E1–E3: whether recording by holding worked; how the bar behaved; whether the start of the phrase was lost.
- E4: the window 1 lines from `# VOICE BEGIN` to `!DLV`; how the voice message sounds in Sideband.
- E6: whether the watch showed `доставлено` after re-entering.
- F3: how many minutes passed until `не доставлено`, the lines with `given up` and `!NDLV`; F4 — whether it arrived after «Повторить».
- G1, G2: whether it works as described.
- What is inconvenient: hold duration, labels, buttons on the review screen.
