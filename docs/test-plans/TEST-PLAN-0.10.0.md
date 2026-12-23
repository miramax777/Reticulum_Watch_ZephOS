# Test plan: voice messages, step 0 — December 21 firmware + Reticulim Watch 0.10.0

Note: the watch app now lives at the repo root, so `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

What we find out:
1. Which audio formats the watch can play.
2. What file the watch voice recorder writes: its size and format.
3. How fast the file travels from the watch to the node.

Based on the results I will choose how the node transcodes voice to Codec2 for Sideband and back.

Only the node and the watch are needed: A7BB, `rnsd` and Sideband are **not needed**.

Windows:
- **window 1**: node console, then the file receiver program;
- **window 3**: build and install.

The working directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

## A. Preparation

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

**A2.** **Only the node** is connected over USB (disconnect A7BB): then the receiver program finds its port by itself.

## B. Firmware

**B1. Window 3.**
```
bash firmware/build-t114.sh
```
Expected: `OK: … app range [0x26000, 0x956…)`. In the sandbox it was 0x95600, 1782 blocks.

**B2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Expected: normal boot.

**B3. Window 1** — manual command check, one line at a time:
```
VOICE BEGIN 3
VOICE 0 MTIz
VOICE END 884863d2
```
Expected:
- after the first: `# VOICE BEGIN 3` and `ACK VOICE BEGIN`;
- after the second: `# VOICE 0 MTIz` and `ACK VOICE 3`;
- after the third: `# VOICE END 3 884863d2 ok` and `ACK VOICE END 3 884863d2`.

## C. Watch: installation

**C1.** If the app is open on the watch in check mode, leave it via «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR into Zepp, install. If Zepp or the watch asks for microphone access, allow it. **Phone:** Bluetooth off.

**C2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Wait for «На связи» (Connected).

## D. What the watch can play

**D1. Watch:** gear → «Голос: проверка» (Voice: test). Scroll to «Что играют часы» (What the watch plays). Press each button in turn and listen to the end:
- `MP3 8 kHz`, `MP3 16 kHz`, `MP3 24 kHz`, `MP3 32 kHz`;
- `Ogg Opus 16 kHz`;
- `Codec2 1200`, `Codec2 700C`, `Codec2 2400`;
- `MP3 16 kHz из памяти` (MP3 16 kHz from memory).

After a press, a line appears under the «Что играют часы» heading: `…: играет` (playing), `…: проиграно` (played) or `…: не играет (…)` (not playing).

For each button note:
- whether you hear the phrase "Reticulim voice test. One, two, three, four.";
- what the line says.

For the three Codec2 buttons, also how intelligible the speech is.

## E. Recording on the watch

**E1. Watch:** at the top of «Голос: проверка» press «Записать (до 10 с)» (Record (up to 10 s)) and speak in a normal voice, for example count to ten in Russian. Expected:
- a line `Запись: N с из 10` (Recording: N s of 10), seconds ticking;
- after 10 s the recording stops by itself: `Записано: … байт, 10.0 с` (Recorded: … bytes, 10.0 s).

If `Ошибка: …` (Error: …) appears, report the text.

**E2.** Press «Послушать запись» (Listen to recording). Expected: you hear your voice, the line `Запись: играет` → `Запись: проиграно` (Recording: playing → played).

## F. Transfer to the node

**F1. Window 1:** leave the node console with **Ctrl+]**. Then in the same window:
```
.venv-rnode/bin/python firmware/host/voice_capture.py
```
Expected: `listening on /dev/cu.usbmodem…; record and send on the watch (Ctrl+C ends)`.

**F2. Watch:** press «Отправить на ноду» (Send to node). Expected:
- **watch:** `Отправка: … из … байт` (Sending: … of … bytes), the numbers grow;
- at the end `Отправлено … байт за … с: … КБ/с, CRC …` (Sent … bytes in … s: … KB/s, CRC …);
- **window 1:**
  - `# VOICE BEGIN …`, then progress lines `… / … bytes`;
  - `node: … bytes crc … ok; here: … bytes crc …`;
  - `OK: saved …/firmware/.build/voice/voice-….bin`;
  - format analysis: lines `size …`, `first bytes …` and then whatever could be determined.

**F3.** Repeat E1 and F2 once more — window 1 will show a second file. **Window 1:** Ctrl+C.

**F4. Window 1:** `bash firmware/t114-console.sh`, then:
```
RNS
RING
```
Expected: `RUNNING`, `flash_errors=0`.

## Wrap-up

**Window 1:** Ctrl+] (exit the node console).

## What to send

- D1: which buttons play and how the three Codec2 variants sound.
- E1: the recording size.
- F2: the watch's send time and speed.
- All window 1 output from F2 and F3 (starting at `listening on`).

You do not need to send the files themselves: they are in `firmware/.build/voice/`, and I will read them from there.
