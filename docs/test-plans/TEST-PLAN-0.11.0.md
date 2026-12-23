# Test plan: December 22 firmware + Reticulim Watch 0.11.0 — faster Bluetooth

Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` and the `cd ..` steps were dropped.

What we check:
1. The node offers the watch a large packet (MTU 247) and logs what the watch agreed to.
2. Watch: «Проверить Bluetooth» (Check Bluetooth) finds which writes (20…244 bytes) reach the node intact.
3. Voice goes to the node in binary form, noticeably faster than in 0.10.2.
4. Normal operation (chats, sync) is not broken by large writes.

You need the node and the watch. A7BB, `rnsd` and Sideband are not needed.

Windows:
- **window 1** — node console; while sending voice, the file receiver program;
- **window 3** — build and install.

Working directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

## A. Firmware

**A1.** Only the node is connected over USB. **Window 3:**
```
bash firmware/build-t114.sh
```
Expected:
- no `warning`;
- at the end `OK: … app range [0x26000, …)`. In the sandbox it was 0xB6D00, 2317 blocks; on the Mac it is usually a little smaller.

**A2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Expected: a line `BOOT ready ble=1 …`. **If it says `ble=0`** — stop and send that line: the SoftDevice did not have enough memory for the large packet.

Note the port from the first line `--- Miniterm on /dev/cu.usbmodem…`.

## B. Watch: installation

**B1.** If the app is open on the watch in check mode, leave it with «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR in Zepp, install. **Phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Open Reticulim Watch and wait for «На связи» (Connected).

**B3. Window 1:** right after the watch connects. Expected:
- `# BLE CONNECTED interval_x1.25ms=…` — the interval the watch chose (in units of 1.25 ms);
- after `# BLE SEC_UPDATE level=4 …` — `# BLE LINK asked: mtu 247 sent, data length sent`;
- then, if the watch agreed, lines `# BLE LINK mtu answered by the watch=…` and/or `# BLE LINK data_length=…`.

Send all `# BLE` lines from `CONNECTED` to `COMMAND INFO`.

**B4. Window 1:**
```
BLE
```
Expected: the reply to `BLE` contains `connected=1` and `mtu=`. Send the whole reply.

## C. Bluetooth check on the watch

**C1. Watch:** gear → «Голос: проверка» (Voice: test) → scroll down to «Bluetooth» → «Проверить Bluetooth» (Check Bluetooth).

Expected: after a few seconds a line `MTU …, интервал … мс; 20 ✓ · 60 ✓ · …; дальше по … байт` (MTU …, interval … ms; 20 ✓ · 60 ✓ · …; from now on … bytes each).
- If the MTU is 23, only `20 ✓` appears, and writes continue at 20 bytes. That is also a result.
- ✗ at some size means a write of that size did not arrive intact.

Copy this line out.

**C2. Window 1:** during the check you see lines `# BLE COMMAND BLETEST xxxx…` — each one on a single line.

## D. Voice in binary form

**D1. Window 1:** Ctrl+], then (port from A2, with a space between `--port` and the port):
```
.venv-rnode/bin/python firmware/host/voice_capture.py --port /dev/cu.usbmodem<node port>
```
Expected: `listening on …`.

**D2. Watch:** «Записать (до 10 с)» (Record (up to 10 s)), 8–10 seconds of speech → «Отправить на ноду» (Send to node).

Expected:
- **watch:** `Отправлено … байт за … с: … КБ/с, CRC … · двоичная, по … байт` (Sent … bytes in … s: … KB/s, CRC … · binary, … bytes each);
- **window 1:** `# VOICE BEGIN …`, then `OK: saved …`, `# VOICE KEPT …`, `# VOICE READY …`, `OK: the node's Codec2 2400 saved …`.

Send the watch line (time and KB/s) and the `# VOICE READY` line. For comparison: in 0.10.2 a similar recording took about a minute.

**D3. Window 1:** Ctrl+C.

## E. Normal operation

**E1. Window 1:**
```
bash firmware/t114-console.sh
```

**E2. Watch:** go to the app's main screen and open any chat. Expected: the chat opens, the console shows ordinary `# BLE COMMAND …` lines without `ERR`.

**E3. Watch:** gear → «Журнал» (Log). Expected: lines `Bluetooth: MTU …`, `Bluetooth: запись по … байт (MTU …)` (Bluetooth: write of … bytes (MTU …)), `Голос: передача двоичная, по … байт` (Voice: binary transfer, … bytes each). There must be no `Bluetooth: запись не прошла` (Bluetooth: write failed) lines.

**E4. Window 1:**
```
RNS
RING
```
Expected:
- the reply to `RNS` contains the word RUNNING;
- the reply to `RING` contains `flash_errors=0`.

## Wrap-up

1. **Window 1:** Ctrl+] (leave the node console).
2. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer|voice_capture" | grep -v grep
   ```
   Expected: empty.

## What to send

- B3 and B4: the `# BLE` lines and the `BLE` reply.
- C1: the Bluetooth check result line.
- D2: the watch line with the speed and the `# VOICE READY` line.
- If something went wrong — the `ERR` lines from window 1 and the watch log.
