# Test plan: December 22 (night) firmware + Reticulim Watch 0.11.2

Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` and the `cd ..` steps were dropped.

What we check:
1. **Voice as a single stream.** The watch sends the whole recording back to back, with no acknowledgements along the way. At the end the node checks the CRC of the whole file itself and replies once.
2. **Write queue.** «Проверить Bluetooth» (Check Bluetooth) now also tries sending 2, 4 and 8 writes in a row without waiting for each to be acknowledged. This shows whether the watch accepts that and how much faster it is.
3. **How the watch writes.** The node counts writes with a response (write requests) and without a response (commands).

You need the node and the watch. A7BB, `rnsd` and Sideband are not needed.

Windows:
- **window 1** — node console, then the file receiver program;
- **window 3** — build and install.

Working directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

## A. Firmware

**A1.** Only the node is connected over USB. **Window 3:**
```
bash firmware/build-t114.sh
```
Expected: no `warning`, at the end `OK: … app range [0x26000, …)`. In the sandbox it was 0xB7100; on the Mac usually less.

**A2. Window 1:**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Expected: a line `BOOT ready ble=1 …`. Check the port in the first line `--- Miniterm on /dev/cu.usbmodem…`. Last time it was `/dev/cu.usbmodem11401`; if it is different now, substitute it in step D1.

Leave the console open: in part C the probe lines will appear in it.

## B. Watch: installation

**B1.** If the app is open in check mode, leave it with «Выйти» (Exit).
- **Phone:** Bluetooth on.
- **Window 3:** `npm run preview:app`, QR in Zepp, install.
- **Phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Open Reticulim Watch and wait for «На связи» (Connected).

## C. Queue probe

**C1. Watch:** gear → «Голос: проверка» (Voice: test) → «Проверить Bluetooth» (Check Bluetooth). The probe takes about 10–15 seconds; keep the screen on.

Expected **on the watch**:
- first «Проверка Bluetooth…» (Checking Bluetooth…);
- then the line `MTU 247, интервал 40 мс; 20 ✓ · 60 ✓ · 100 ✓ · 180 ✓ · 244 ✓; дальше по 244 байт` (MTU 247, interval 40 ms; …; from now on 244 bytes each) and «Проверка очереди записей…» (Checking the write queue…);
- at the end a line `Очередь, КБ/с: 1: … ✓ · 2: … · 4: … · 8: …; дальше N` (Queue, KB/s: …; from now on N). N is how many writes in a row the watch will send from now on.

Expected **in window 1**: for each depth tried, a line starting with `# VOICE BLE TEST 4880 bytes in 20 writes over`. At its end the words `write requests` and `commands` appear with numbers. If all depths passed, there are four such lines.

Possible outcomes:
- **Speed grows with depth.** The queue works, N is greater than 1.
- **✗ at 2, 4 or 8.** The watch does not accept that many writes at once. The probe stops there and keeps the last depth that passed. Window 1 then shows a line `# BLE REPLY ERR VOICE …`. After such an error the watch may not respond to commands for up to 10 seconds — that is expected: it is waiting for the acknowledgement of the lost write.
- **The link dropped** («Отключено» (Disconnected)). The watch will reconnect on its own. Note at which depth it happened.

**C2. Watch:** gear → «Журнал» (Log). Find the line `Bluetooth: очередь, 4880 байт: 1 ok … ms … KB/s, …; дальше N` (Bluetooth: queue, 4880 bytes: …; from now on N) and copy it out in full.

## C′. Watch 0.11.3 (full log) — before part D

The node stays as is; no reflashing is needed. 0.11.3 only fixes the watch log.

**C′1. Window 1:** if the node console is open — Ctrl+].

**C′2.** Install, as in B1:
- in the app, «Выйти» (Exit) if it is in check mode;
- **phone:** Bluetooth on;
- **window 3:** `npm run preview:app`, QR in Zepp, install;
- **phone:** Bluetooth off.

**C′3. Watch:** restart (bottom button 5 s → «Перезапуск» (Restart)), open Reticulim Watch, wait for «На связи» (Connected).

**C′4. Watch:** gear → «Голос: проверка» → «Проверить Bluetooth», wait for the line `Очередь, КБ/с: …`. Then gear → «Журнал». Expected: the line `Bluetooth: очередь, 4880 байт: …; дальше 1` is fully visible, without "…", spread over several lines.

## D. Voice as a single stream

**D1. Window 1:** Ctrl+], then (with a space between `--port` and the port):
```
.venv-rnode/bin/python firmware/host/voice_capture.py --port /dev/cu.usbmodem11401
```
Expected: `listening on …`.

**D2. Watch:** «Голос: проверка» → «Записать (до 10 с)» (Record (up to 10 s)). Speak until the recording stops by itself at 10 seconds. Expected: `Записано: … байт, 10.… с` (Recorded: … bytes, 10.… s).

**D3. Watch:** «Отправить на ноду» (Send to node). Expected:
- **watch:** `Отправлено … байт за … с: … КБ/с, CRC … · поток по 244 байт, очередь N` (Sent … bytes in … s: … KB/s, CRC … · stream of 244 bytes, queue N) (N from C1);
- **window 1:** in order
  - `# VOICE BEGIN …`;
  - `OK: saved …`, no `framing:` line in the file analysis;
  - `# VOICE KEPT …`;
  - a line starting with `# BLE REPLY ACK VOICE END`, with the same CRC as on the watch;
  - a line `# VOICE BLE … bytes/s …`, ending with `write requests` and `commands`;
  - `# VOICE READY …`.

For comparison: in 0.11.1 a 26956-byte recording took 20.5 s.

**D4. Watch:** «Отправить на ноду» once more (same recording). Expected: the same as in D3; the time may differ slightly.

**D5. Window 1:** Ctrl+C.

## Wrap-up

**Window 3:**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer|voice_capture" | grep -v grep
```
Expected: empty.

## What to send

- C1: both lines from the watch (`MTU …` and `Очередь, КБ/с: …`) and all `# VOICE BLE TEST …` lines from window 1; if present, the `# BLE REPLY ERR VOICE …` lines and «Отключено» (Disconnected).
- C2: the log line `Bluetooth: очередь, …`.
- D3 and D4: the watch line with the speed, the `# VOICE BLE …` lines and `# VOICE READY …`.

There is no need to send the `.bin` files from `firmware/.build/voice/`; I will read them myself.
