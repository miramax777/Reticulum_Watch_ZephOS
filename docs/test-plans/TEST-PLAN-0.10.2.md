# Test plan: December 21 (evening) firmware + Reticulim Watch 0.10.2

Note: the watch app now lives at the repo root, so `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

What we test:
1. Firmware: a position request makes at most three attempts. The old request from the 0.9.0 test that is still in the queue will cancel itself.
2. Watch: the recording lasts 10 s of audio, not 7.3. The screen shows how long after the press the recording started. The recording and send speed are saved in the log.

Only the node and the watch are needed: A7BB, `rnsd` and Sideband are **not needed**.

Windows:
- **window 1**: node console, then the file receiver program;
- **window 3**: build and install.

The working directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

## A. Firmware

**A1.** Only the node is connected over USB. **Window 3:**
```
bash firmware/build-t114.sh
```
Expected: `OK: … app range [0x26000, 0x957…)`. In the sandbox it was 0x95700, 1783 blocks.

**A2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Expected: normal boot.

## B. Watch: installation

**B1.** If the app is open on the watch in check mode, leave it via «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR into Zepp, install. **Phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Wait for «На связи» (Connected).

## C. Old position request

**C1. Window 1:** the watch has connected and sent the time. Watch the console for a few minutes. Expected:
- if the old request `07d3090e…` is still in the queue, up to three lines `# LXMF OUT sent id=07d3090e… … a telemetry request`;
- then the line `# LXMF OUT no proof for id=07d3090e… (try 3): a telemetry request, given up, cancelled in the queue`.

Between attempts the node waits 30 s, 60 s, 120 s, so it all takes about 4 minutes. Carry on meanwhile.

**C2. Window 1** (after the `given up` line):
```
GET 07d3090e29100c32414d453d59109688
```
Expected: `CANCELLED 07d3090e…`. If the request was no longer in the queue, `ERR UNKNOWN_ID`, which is also fine.

## D. Recording on the watch

**D1. Watch:** gear → «Голос: проверка» (Voice: test) → «Записать (до 10 с)» (Record (up to 10 s)). Start speaking right after the press and keep speaking until the recording stops by itself. Expected: at the end `Записано: … байт, 10.0 с звука; запись началась через … с` (Recorded: … bytes, 10.0 s of audio; recording started after … s). Note that number of seconds.

**D2.** «Послушать запись» (Listen to recording). Expected: you hear everything, including the very beginning of the phrase.

## E. Transfer to the node

**E1. Window 1:** Ctrl+], then:
```
.venv-rnode/bin/python firmware/host/voice_capture.py
```
Expected: `listening on …`.

**E2. Watch:** «Отправить на ноду» (Send to node). Expected:
- **watch:** `Отправлено … байт за … с: … КБ/с, CRC …` (Sent … bytes in … s: … KB/s, CRC …);
- **window 1:** `OK: saved …`, `Zepp recording …`, `duration` about **10 s**, `Ogg Opus to listen to: …`, `WAV: …`. The Codec2 line is `(this ffmpeg has no Codec2: …)`, with no ffmpeg errors.

**E3. Window 1:** Ctrl+C.

**E4. Watch:** gear → «Журнал» (Log). Expected: lines `Голос: записано …` (Voice: recorded …) and `Голос: отправлено … байт за … с, … КБ/с, CRC …` (Voice: sent … bytes in … s, … KB/s, CRC …).

## F. Wrap-up

**F1. Window 1:** `bash firmware/t114-console.sh`, then `RNS` and `RING`. Expected: `RUNNING`, `flash_errors=0`. Ctrl+] to exit.

## What to send

- C1–C2: the `given up` line and the `GET` reply.
- D1: how many seconds after the press the recording started.
- E2 or E4: the send time and speed.
- The window 1 output from E2 (from `listening on`).
