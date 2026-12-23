# Test plan: December 22 (late) firmware + Reticulim Watch 0.11.4

Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` and the `cd ..` steps were dropped.

What we check:
1. **Write without response (Write Command).** Whether the Bip 6 has an undocumented `mstWriteCharacteristicWithoutResponse` call, whether such a write reaches the node, and whether the watch acknowledges it.
2. **Which method is faster.** «Проверить Bluetooth» (Check Bluetooth) compares a normal write (with response) against a write without response in several variants and remembers the best one. Voice then uses it.
3. **Node:** no longer requests a 15 ms interval (it made the first writes slower). The receive ring is 8 KB; the `# VOICE BLE` line shows how full it got.
4. **Watch log** (from 0.11.3): long entries are fully visible.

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
Expected: no `warning`, at the end `OK: … app range [0x26000, …)`. In the sandbox it was 0xB7200; on the Mac usually less.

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

## C. Write-without-response probe

**C1. Watch:** gear → «Голос: проверка» (Voice: test) → «Проверить Bluetooth» (Check Bluetooth). The probe takes 15 to 40 seconds; keep the screen on.

Expected **on the watch**, in turn:
- «Проверка Bluetooth…» (Checking Bluetooth…);
- the line `MTU 247, интервал 40 мс; 20 ✓ · 60 ✓ · 100 ✓ · 180 ✓ · 244 ✓; дальше по 244 байт` (MTU 247, interval 40 ms; …; from now on 244 bytes each) and «Проверка записи без ответа…» (Checking write without response…);
- at the end two paragraphs:
  - either `Без ответа: одна запись дошла, подтверждение часов: …, вызов вернул: …` (Without response: one write arrived, watch acknowledgement: …, call returned: …), or `Записи без ответа на этих часах нет` (This watch has no write without response);
  - `КБ/с: с ответом … ✓ · …; дальше …` (KB/s: with response … ✓ · …; from now on …). After "дальше" is the method the watch will use to send voice.

Expected **in window 1**:
- for each probe stream, a line starting with `# VOICE BLE TEST 4880 bytes in 20 writes`. At its end the words `write requests`, `commands` and `ring max` appear with numbers. The first such line is the normal write: it has `commands 0`;
- between the first and second such lines — `# BLE COMMAND BLETEST xxx…` and `# BLE REPLY ACK BLETEST 243`, if the write without response arrived;
- there must be no `# BLE LINK asked: interval_x1.25ms=12` lines.

Possible outcomes:
- **«Записи без ответа на этих часах нет».** The Bip 6 has no such call. Voice goes as before, one write with response at a time.
- **«одна запись не дошла» (one write did not arrive).** The call exists, but the write is lost. The normal write is kept in this case too.
- **It arrived, and the «КБ/с» line has variants with ✓ faster than the normal write.** This is what we are after: voice will go that way from now on.
- **✗ at some variant.** The watch loses writes at that pace; the probe stops there and keeps the best of those that passed. Window 1 then shows a line `# BLE REPLY ERR VOICE …`.
- **The link dropped** («Отключено» (Disconnected)). The watch will reconnect on its own. Note at which point it happened.

**C2. Watch:** gear → «Журнал» (Log). Find the entry `Bluetooth: без ответа, 4880 байт: …` (Bluetooth: without response, 4880 bytes: …) and copy it out in full. It must be fully visible, without "…", spread over several lines.

## D. Voice

**D1. Window 1:** Ctrl+], then (with a space between `--port` and the port):
```
.venv-rnode/bin/python firmware/host/voice_capture.py --port /dev/cu.usbmodem11401
```
Expected: `listening on …`.

**D2. Watch:** «Голос: проверка» → «Записать (до 10 с)» (Record (up to 10 s)). Speak until the recording stops by itself at 10 seconds. Expected: `Записано: … байт, 10.… с` (Recorded: … bytes, 10.… s).

**D3. Watch:** «Отправить на ноду» (Send to node). Expected:
- **watch:** `Отправлено … байт за … с: … КБ/с, CRC … · поток по 244 байт, …` (Sent … bytes in … s: … KB/s, CRC … · stream of 244 bytes, …) — at the end the same method as after "дальше" in C1;
- **window 1:** in order
  - `# VOICE BEGIN …`;
  - `OK: saved …`, no `framing:` line in the file analysis;
  - `# VOICE KEPT …`;
  - a line starting with `# BLE REPLY ACK VOICE END`, with the same CRC as on the watch;
  - a line `# VOICE BLE … bytes/s …`, ending with `write requests`, `commands` and `ring max`;
  - `# VOICE READY …`.

For comparison: in 0.11.1 a 26956-byte recording took 20.5 s.

**D4. Watch:** «Отправить на ноду» once more (same recording). Expected: the same as in D3.

**D5. Window 1:** Ctrl+C.

## Wrap-up

**Window 3:**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer|voice_capture" | grep -v grep
```
Expected: empty.

## What to send

- C1: both paragraphs from the watch and all `# VOICE BLE TEST …` lines from window 1; the `BLETEST` and `# BLE REPLY ERR VOICE …` lines, if present; whether «Отключено» (Disconnected) appeared.
- C2: the log entry `Bluetooth: без ответа, …`.
- D3 and D4: the watch line with the speed, the `# VOICE BLE …` lines and `# VOICE READY …`.

There is no need to send the `.bin` files from `firmware/.build/voice/`; I will read them myself.
