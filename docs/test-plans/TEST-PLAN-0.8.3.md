# Test plan: Reticulim Watch 0.8.3

> Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` (run from the repo root) and the `cd ..` step was dropped.

Only the watch changes; the node firmware stays as of December 19 (no reflashing needed).

Windows:
- **window 1**: node console;
- **window 2**: `rnsd` with A7BB;
- **window 3**: helper commands.

You also need Sideband on the Mac and the watch. The directory is the project root. Stop programs only with **Ctrl+C**.

Sideband address: `bb295188792e7180ab77f94e95d56a60`.

## A. Preparation

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

**A2.** Only the node is connected to the Mac. **Window 1** (console only, no flashing):
```
bash firmware/t114-console.sh
```

**A3.** Connect A7BB. **Window 3:** `ls /dev/cu.usbmodem*`; the new port is A7BB. **Window 2:**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
Wait for `Started rnsd`, start Sideband and press Announce in it.

## B. Installation

**B1. Phone:** Bluetooth on. **Window 3:**
```
npm run preview:app
```
Scan the QR code in Zepp, install, **phone:** Bluetooth off.

Pairing will go through without a code; set the alias `Mac` for Sideband again.

## C. The corner

**C1. Sideband:** send a long text (from F7 of the 0.7.0 plan). **Watch:** chat «Mac».

**C2.** Tap the triangle: the text expands and the arrow points up. Tap again: the **text collapses** and the arrow points down. Repeat 3–4 times.

## D. Panel

**D1.** Pull the panel up from the bottom. If you tap a button right away, less than half a second after the panel settled in place, the tap will not register. This is deliberate, so that the finger that pulled the panel does not trigger anything.

**D2.** Close the panel with a swipe down, starting **from each button in turn**: «Ответить» (Reply), «Карточка контакта» (Contact card), «Назад» (Back), each 2–3 times. Expected: the panel slides away, you stay in the chat, nothing opens.

**D3.** Open the panel and tap each button calmly. Expected:
- «Ответить»: the keyboard;
- «Карточка контакта»: the card;
- «Назад»: the main screen.

Report if any tap does not work on the first try.

**D4.** Scroll a long chat and drag your finger across the «Ранее (N)» (Earlier (N)) buttons and across the corner. Expected: nothing is pressed.

## E. Scheduled check

**E1. Watch:** Settings → «Автономность» (Autonomy) → «Проверка по расписанию» (Scheduled check) → «Проверять каждые: 1 мин» (Check every: 1 min). Check that «Звук при сообщении: вкл» (Sound on message: on) and «Вибрация: вкл» (Vibration: on). Leave to the watch face.

**E2. Sideband:** send `проверка 4`. Expected within 1–2 min:
- **watch:**
  - the gray system launch screen;
  - then the app's main screen;
  - after a few seconds a full-screen card with «Mac» and the text, a vibration and a click;
  - after 10 s, if untouched, the watch face;
- **window 1:** connect, `LIST 1`, `DONE`, disconnect.

**E3.** Wait for the next check with no messages (another minute). Expected: the main screen for 2–4 s, then straight to the watch face, with no card.

**E4. Sideband:** send `проверка 5`. When the card appears, tap «Открыть» (Open). Expected: the chat «Mac» opens, the app **stays** open and does not go to the watch face after 10 s.

**E5. Watch** (in the open app): «Автономность» → «Всегда на связи» (Always connected). This stops the checks.

## F. Regression

**F1. Window 1.**
```
RNS
RADIO
RING
```
Expected: `RUNNING`, `tx_fail=0`, `flash_errors=0`.

## Wrap-up

1. **Sideband:** close it.
2. **Window 2:** Ctrl+C.
3. **Window 1:** Ctrl+] (leave the node console).
4. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
   ```
   Expected: empty.

## What to send back

- The window 1 log.
- For D2: out of all the swipes, how many times something opened.
- For D3: whether the buttons work on the first try.
- For E2–E4: what was on the screen and for how many seconds.
