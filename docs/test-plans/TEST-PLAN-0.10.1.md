# Test plan: Reticulim Watch 0.10.1 — voice recording (step 0 continued)

Note: the watch app now lives at the repo root, so `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

Step D of `TEST-PLAN-0.10.0.md` is done. 0.10.1 fixes recording: it adds the microphone permission `device:os.mic`, which Zepp does not document anywhere. The recording error is now shown in detail.

Only the node and the watch are needed: A7BB, `rnsd` and Sideband are **not needed**.

Windows:
- **window 1**: node console, then the file receiver program;
- **window 3**: build and install.

The working directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

## A. Firmware

**A1.** If you have not yet installed the firmware from `TEST-PLAN-0.10.0.md`, do steps A1–B3 there: build, flash, manual `VOICE` check. If it is already installed, skip this.

## B. Watch: installation

**B1.** If the app is open on the watch in check mode, leave it via «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR into Zepp, install. If Zepp or the watch asks for microphone access, allow it. **Phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Wait for «На связи» (Connected).

## C. Recording

**C1. Watch:** gear → «Голос: проверка» (Voice: test) → «Записать (до 10 с)» (Record (up to 10 s)). If the watch asks for microphone permission, allow it and press «Записать» again. Speak in a normal voice, for example count to ten in Russian. Expected:
- a line `Запись: N с из 10` (Recording: N s of 10), seconds ticking;
- after 10 s the recording stops by itself: `Записано: … байт, 10.0 с` (Recorded: … bytes, 10.0 s).

If you get `Ошибка: …` (Error: …) instead, send the full text; it is now detailed.

**C2.** «Послушать запись» (Listen to recording). Expected: you hear your voice, `Запись: играет` → `Запись: проиграно` (Recording: playing → played).

## D. Transfer to the node

**D1. Window 1:** leave the node console with **Ctrl+]**. Then in the same window:
```
.venv-rnode/bin/python firmware/host/voice_capture.py
```
Expected: `listening on /dev/cu.usbmodem…; record and send on the watch (Ctrl+C ends)`.

**D2. Watch:** «Отправить на ноду» (Send to node). Expected:
- **watch:** `Отправка: … из … байт` (Sending: … of … bytes), at the end `Отправлено … байт за … с: … КБ/с, CRC …` (Sent … bytes in … s: … KB/s, CRC …);
- **window 1:**
  - `node: … ok; here: …` and `OK: saved …/firmware/.build/voice/voice-….bin`;
  - `Zepp recording (opus_demo framing …): N packets …`, lines `frames: …` and `duration … s, … kbit/s`;
  - `Ogg Opus to listen to: ….ogg`.

  If the Mac has ffmpeg, also `WAV: …` and three lines `through Codec2 …`; otherwise a hint that I will make them.

**D3.** Repeat C1 and D2 once more, with a different phrase. **Window 1:** Ctrl+C.

**D4. Window 1:** `bash firmware/t114-console.sh`, then:
```
RNS
RING
```
Expected: `RUNNING`, `flash_errors=0`. Ctrl+] to exit.

## What to send

- C1: the recording size or the error text.
- D2: the send time and speed, and all window 1 output starting at `listening on`.
- You do not need to send the files: from `firmware/.build/voice/` I will make `.wav` files and versions through Codec2 2400, 1200 and 700C, so you can hear your voice the way Sideband will receive it.
