# Test plan: December 20 firmware + Reticulim Watch 0.9.0

Note: the watch app now lives at the repo root, so `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

What we test:
1. Screen off is a pause, not an exit: when the screen turns on, the app is still there.
2. The node accepts positions from Sideband (`LOC`, `!LOC`, `ASKLOC`).
3. Positions are visible on the watch: main screen, chat, the «Где» (Where) screen with an arrow and compass, «Радар» (Radar).
4. Settings have a «Моя позиция» (My position) choice.

Windows:
- **window 1**: node console;
- **window 2**: `rnsd` with A7BB;
- **window 3**: auxiliary commands.

You also need Sideband on the Mac and the watch. The working directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

The addresses are real; paste them as they are:
- **Sideband (Mac):** `bb295188792e7180ab77f94e95d56a60`;
- **node:** `6f447b7c1e8c27fd259e5ed03a848add`.

## A. Preparation

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

**A2.** Only the node is connected over USB. Put it by the window (it needs a GPS fix).

## B. Firmware

**B1. Window 3.**
```
bash firmware/build-t114.sh
```
Expected: `OK: … app range [0x26000, 0x951…)`. In the sandbox it was 0x95100, 1777 blocks.

**B2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Expected: normal boot.

**B3. Window 1.**
```
LOC
GPS
```
Expected:
- `LOC 0` — no foreign positions yet;
- `GPS on …` — wait for `fix=1` (repeat `GPS`). The line with `fix=1` contains `lat=…` and `lon=…`: this is the node's position, you will need it in D1.

**B4.** Connect A7BB. **Window 3:** `ls /dev/cu.usbmodem*` — the new port is A7BB. **Window 2:**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
Wait for `Started rnsd`, then start Sideband.

## C. Watch: installation

**C1.** If the app is open on the watch in check mode, leave it via «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR into Zepp, install. If Zepp or the watch asks for location or compass access, allow it. **Phone:** Bluetooth off.

**C2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Open Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Wait for «На связи» (Connected).

**C3.** From **Sideband** send `привет` to the node. **Watch:** open this chat, set the alias `Mac`, go back to the main screen.

## D. Position from Sideband

**D1. Sideband → Telemetry** (left menu):
- «Enable telemetry» — on;
- in the sensors, «Location» — on;
- «Fixed Location» — on;
- «Latitude, longitude» — the node's latitude from B3 **plus 0.009** and the same longitude, comma-separated: this is a point about 1 km north of the node;
- «Telemetry Collector LXMF Address» — `6f447b7c1e8c27fd259e5ed03a848add`.

**D2. Sideband:** in the same section tap «Send Now». Expected:
- **window 1:**
  - `# LXMF IN from=bb295188… … telemetry only, no inbox record, proof sent position lat=… lon=…`;
  - then `# BLE EVENT !LOC bb295188792e7180ab77f94e95d56a60`;
- **watch:** no vibration, no card. The `Mac` row on the main screen shows `… · ◎ 1 км С` (1 km N);
- **window 1:** `LOC` → `LOC 1`; `LOC 0` → a line with `bb295188…` and coordinates.

The distance may drift slightly with the node's fix: `990 м С` or `1 км С` is normal; the rest of the plan says "1 km".

If Sideband says nothing new was sent (telemetry unchanged), change the latitude slightly and tap «Send Now» again.

**D3. Watch:** open the `Mac` chat. Expected: at the bottom a button `◎ 1 км С · …`. There is **no** message with just telemetry in the chat.

## E. The «Где» (Where) screen

**E1. Watch:** tap the button `◎ 1 км С · …`. Expected:
- the title `Mac`;
- large `1 км С`;
- an arrow in a circle, and the letter «С» (N) next to the circle;
- below, accuracy and the position's time;
- a line `Моя позиция: GPS ноды, … назад` (My position: node GPS, … ago);
- if the compass is not calibrated: `Компас не откалиброван: север вверху` (Compass not calibrated: north is up), and the arrow points up.

**E2. Compass.** Calibrate the watch compass (system «Компас» app, figure-eight motions). Return to Reticulim Watch, on «Где». Slowly turn around with the watch in front of you. Expected:
- the arrow always points to real north: the point was set north of the node;
- the letter «С» moves around the circle together with the arrow;
- no compass hint.

Report how smoothly the arrow turns and whether there is a noticeable delay.

**E3. «Радар» (Radar).** On «Где» tap «Радар». Expected:
- three circles, a dot in the center (you), an orange `Mac` dot toward the north;
- under the circle `Внешний круг: 2 км` (Outer circle: 2 km) (or `1 км` if the distance is slightly under 1 km);
- below, a `Mac` row with `1 км С · …`.

Turn around: the `Mac` dot must stay on the side of real north. Tap the dot or the row: «Где» opens. Swipe right to go back.

## F. Position request

**F1. Sideband:** open the conversation with the node (`6f447b7c…`), enable «Allow Requests» in the conversation menu. In «Telemetry», change the latitude in «Fixed Location» to the node's latitude **plus 0.018** (about 2 km north).

**F2. Watch:** «Где» for `Mac` → «Запросить позицию» (Request position). Expected:
- **watch:** `Запрос ушёл. Ответит, если в Sideband собеседника…` (Request sent. They will reply if, in the peer's Sideband…);
- **window 1:** `# LXMF OUT … a telemetry request`, then Sideband's reply: `# LXMF IN from=bb295188… … telemetry only, no inbox record …` and `!LOC`;
- **watch:** on «Где», `2 км С`.

Report how many seconds passed from the tap to `2 км С`.

## G. My position

**G1. Watch:** gear → «Моя позиция: GPS ноды» (My position: node GPS). Expected:
- an explanation;
- a button `• GPS ноды` (node GPS) — the node has a fresh fix;
- a button `GPS часов` (watch GPS) and an orange battery warning.

**G2. Window 1:** `SET gps=0`. **Watch:** leave «Моя позиция» and enter again. Expected: there is no «GPS ноды» button; instead `GPS ноды сейчас недоступен: GPS на ноде выключен.` (Node GPS is currently unavailable: GPS is off on the node.)

**G3. Watch:** tap «GPS часов». Open the `Mac` chat → the position button. Expected:
- first `Нет своей позиции: GPS часов ищет спутники` (No own position: watch GPS is searching for satellites);
- near a window or outdoors, after some time, a distance and arrow, `Моя позиция: GPS часов, …`.

Report how long you waited for the fix.

**G4.** Restore: **window 1:** `SET gps=1`; **watch:** «Моя позиция» → wait for «GPS ноды» → select it.

## H. Screen off is a pause

**H1. Watch:** «Автономность» (Autonomy) → «Проверка по расписанию» (Scheduled check), «Проверять каждые: 1 мин» (Check every: 1 min). Go back to the main screen.

**H2.** Cover the watch with your palm. Expected: **window 1:** `# BLE DISCONNECTED`. After 5 s raise your wrist or touch the screen. Expected:
- the Reticulim Watch main screen **stays**, no watch face;
- the header `Подключение к ноде…` (Connecting to node…) → `На связи` (Connected).

**H3.** Open the `Mac` chat, cover the watch with your palm and wait 30 s (the watch has time to close the app). Turn the screen on. Expected: Reticulim Watch opened, directly in the `Mac` chat, not on the watch face.

**H4.** Main screen, let the screen turn off by itself. After 1 min the watch wakes up for a check, then the screen goes off again. Turn the screen on. Expected: Reticulim Watch on the main screen, `На связи`. It must never show «Нет связи» (No connection) without trying to connect.

**H5. «Экономный» (Economy).** «Автономность» → «Экономный». Repeat H2 and H3. Expected: the same.

**H6. Exit.** Swipe right on the main screen → «Выйти» (Exit). Wait 2 min, turn the screen on. Expected: the watch face; no checks.

**H7.** Open the app, set «Автономность» → «Всегда на связи» (Always connected) again.

## I. Regression

**I1. Window 1.**
```
RNS
RADIO
RING
```
Expected: `RUNNING`, `tx_fail=0`, `flash_errors=0`.

**I2.** From **Sideband** send a normal message `проверка`. Expected: it appears in the `Mac` chat with a card, as before.

## Wrap-up

1. **Sideband:** in «Telemetry» you may turn off «Fixed Location» and «Enable telemetry»; close Sideband.
2. **Window 2:** Ctrl+C.
3. **Window 1:** Ctrl+] (exit the node console).
4. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
   ```
   Expected: empty.

## What to send

- The window 1 log.
- What the watch showed in D2, E1, E3, F2: distance and compass direction.
- Whether the arrow turns with the compass and points north (E2).
- The position request response time (F2) and the watch GPS fix time (G3).
- H2–H5: whether the watch face ever appeared instead of the app, or «Нет связи» without connection attempts.
- A photo of «Где» and «Радар», if anything looks off.
