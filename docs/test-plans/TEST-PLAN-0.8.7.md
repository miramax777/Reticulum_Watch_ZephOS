# Test plan: Reticulim Watch 0.8.7

Note: the watch app now lives at the repo root, so `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

Only the watch changes; the firmware is untouched. Tested: the scheduled check, with the rule "screen off means the app session is over".

Windows:
- **window 1**: node console;
- **window 2**: `rnsd` with A7BB;
- **window 3**: auxiliary commands.

You also need Sideband on the Mac and the watch. The working directory is the project root. Stop programs only with **Ctrl+C**.

## A. Preparation

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

**A2.** Only the node is connected to the Mac. **Window 1:** `bash firmware/t114-console.sh`.

**A3.** Connect A7BB. **Window 3:** `ls /dev/cu.usbmodem*` — the new port is A7BB. **Window 2:**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
Wait for `Started rnsd`, then start Sideband.

## B. Installation

**B1.** If the app is open on the watch in check mode, leave it via «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR into Zepp, install, **phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart). Open Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Set the alias `Mac` again.

## C. Screen off ends the session

**C1. Watch:** «Автономность» (Autonomy):
- «Проверка по расписанию» (Scheduled check);
- «Проверять каждые: 1 мин» (Check every: 1 min);
- «Вид окна: на весь экран» (Window type: full screen), «Звук: щелчок» (Sound: click).

Go back to the main screen.

**C2.** Note the time and cover the watch with your palm (or let the screen turn off). Expected:
- **window 1:** `# BLE DISCONNECTED` immediately, without the 4 s pause;
- **the watch** goes to the watch face: if you raise your wrist right away, you see the watch face, not the app.

**C3.** Right after C2, send `после экрана` from **Sideband**. Expected:
- **window 1:** `# LXMF IN … stored`, but **no** `# BLE COMMAND`;
- **watch:** no click, no sound, screen dark.

**C4.** Exactly 1 min after C2 the watch wakes up: main screen, connection, a card «после экрана» with click and vibration. Report how many seconds passed from C2 to the wake-up.

**C5.** Do not touch the watch. The card goes away after 10 s and the screen turns off by itself. Expected: `# BLE DISCONNECTED` immediately, and a new check 1 min **after the screen went off**.

**C6.** During a check, tap the card's «Открыть» (Open) button and stay in the chat for 2–3 minutes without letting the screen turn off (touch it). Expected: the whole time the watch does **not** restart the app. Then let the screen turn off: a check follows after 1 min.

## D. System window

**D1.** «Вид окна: системное» (Window type: system), «Звук: звук часов» (Sound: watch sound). Main screen, cover the watch with your palm, and immediately send `системное` from **Sideband**. Expected: nothing sounds while the screen is dark. After 1 min, a check: a watch notification with sound and vibration. After that, checks again every minute after the screen goes off — the watch does not get stuck in the app.

## E. Exit and economy mode

**E1.** In the app: swipe right on the main screen → «Выйти» (Exit). Wait 2–3 minutes: the watch does not wake up.

**E2.** Open the app, «Автономность» (Autonomy) → «Экономный» (Economy). Main screen, let the screen turn off. Expected: `# BLE DISCONNECTED` immediately. Raise your wrist and open the app: it connects and fetches messages.

**E3.** Switch back to «Всегда на связи» (Always connected).

## F. Regression

**F1. Window 1.**
```
RNS
RADIO
RING
```
Expected: `RUNNING`, `tx_fail=0`, `flash_errors=0`.

## Wrap-up

1. **Sideband:** close.
2. **Window 2:** Ctrl+C.
3. **Window 1:** Ctrl+] (exit the node console).
4. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
   ```
   Expected: empty.

## What to send

- The window 1 log.
- The time from screen-off to wake-up (C4, C5).
- Whether anything was audible while the screen was dark (C3, D1).
- Whether the watch woke up while you were working in the app (C6) and after «Выйти» (Exit) (E1).
