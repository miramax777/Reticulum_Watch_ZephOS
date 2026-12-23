# Test plan: December 22 (evening) firmware + Reticulim Watch 0.11.1

Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` and the `cd ..` steps were dropped.

What we check:
1. **Watch:** the old file is deleted before a new recording. Previously a recording shorter than the previous one ended with the tail of the old one.
2. **Node:** after a voice transfer it reports the gaps between incoming writes. This shows where the time is lost: on the watch or on the node.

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
Expected: no `warning`, at the end `OK: … app range [0x26000, …)`. In the sandbox it was 0xB6E00; on the Mac usually less.

**A2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Expected: a line `BOOT ready ble=1 …`. Note the port from the first line `--- Miniterm on /dev/cu.usbmodem…`.

## B. Watch: installation

**B1.** If the app is open on the watch in check mode, leave it with «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR in Zepp, install. **Phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Open Reticulim Watch and wait for «На связи» (Connected).

**B3. Watch:** gear → «Журнал» (Log). Find the line `Bluetooth: MTU 247, интервал 40 мс; 20 ok … ms, 60 ok … ms, …` (Bluetooth: MTU 247, interval 40 ms; …) from the previous check and copy out the ms numbers. If the line is missing, go to «Голос: проверка» (Voice: test) → «Проверить Bluetooth» (Check Bluetooth) and open «Журнал» again.

## C. Recording and transfer

**C1. Window 1:** Ctrl+], then (with a space between `--port` and the port):
```
.venv-rnode/bin/python firmware/host/voice_capture.py --port /dev/cu.usbmodem<node port>
```
Expected: `listening on …`.

**C2. Watch:** «Голос: проверка» → «Записать (до 10 с)» (Record (up to 10 s)). Speak for **about 5 seconds** and press «Стоп» (Stop). Expected: `Записано: … байт, 5.… с` (Recorded: … bytes, 5.… s). The size must be **noticeably less than 27912** — previously it stayed at that value regardless of length.

**C3. Watch:** «Отправить на ноду» (Send to node). Expected:
- **watch:** `Отправлено … байт за … с: … КБ/с, CRC … · двоичная, по 244 байт` (Sent … bytes in … s: … KB/s, CRC … · binary, 244 bytes each);
- **window 1:** `OK: saved …`, no `framing:` line in the file analysis, then `# VOICE KEPT …`, `# VOICE BLE … one every … ms …` and `# VOICE READY …`. There must be no `# VOICE FRAMING` line.

**C4.** Repeat C2–C3 with a 10-second recording.

**C5. Window 1:** Ctrl+C.

## Wrap-up

1. **Window 1:** Ctrl+] (leave the node console).
2. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer|voice_capture" | grep -v grep
   ```
   Expected: empty.

## What to send

- B3: the log line `Bluetooth: MTU …` with the ms values.
- C2: the size of the 5-second recording.
- C3 and C4: the watch line with the speed, the `# VOICE BLE …` lines and `# VOICE READY`.

There is no need to send the `.bin` files from `firmware/.build/voice/`; I will read them myself.
