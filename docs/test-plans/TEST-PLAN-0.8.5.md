# Test plan: Reticulim Watch 0.8.5 / 0.8.6

Note: the watch app now lives at the repo root, so `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

Only the watch changes; the firmware is untouched. Two things are tested: the scheduled check and the click sound.

**December 20:** 0.8.6 is installed directly. It is 0.8.5 plus a fix for the `mstBuildProfile -> false` bug. In step B1, after installing, **fully restart the watch** and only then open the app. The restart clears the Bluetooth profile left over from the previous run.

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

**B1. Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR into Zepp, install, **phone:** Bluetooth off.

**B2. Watch:** fully restart the watch. After the restart, open Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Expected in **window 1**: `# BLE SEC_UPDATE level=4`, then `# BLE COMMAND INFO`. The watch log must not contain `mstBuildProfile -> false`.

Pairing will go through without a code; set the alias `Mac` again.

**B3.** If `mstBuildProfile -> false` still appears after the restart: in «Настройки» (Settings) a red hint appears after two attempts and the attempts stop. Send the watch log and the window 1 log.

## C. Click sound

**C1. Watch:** Settings → «Автономность» (Autonomy) → «Звук при сообщении: щелчок» (Message sound: click) → «Проверить щелчок» (Test click). A click should be audible after half a second. The line under the button: «Щелчок: проигран, громкость N» (Click: played, volume N).

**C2.** Press «Проверить щелчок» 2–3 more times. Expected: the same result every time, never «не проигран» (not played).

Report whether the click is audible and what the number N is.

## D. Scheduled check

**D1. Watch:** «Автономность»:
- «Проверка по расписанию» (Scheduled check);
- «Проверять каждые: 1 мин» (Check every: 1 min);
- «Вид окна: на весь экран» (Window type: full screen);
- «Звук при сообщении» (Message sound): «щелчок» (click) if it was audible in C1, otherwise «звук часов» (watch sound).

Go back to the app's main screen.

**D2.** Let the screen turn off by itself (or cover it with your palm). Expected: after 4 s the app closes itself. This is visible in **window 1**: `# BLE DISCONNECTED`.

**D3. Sideband:** send `проверка 7`. Within 1–2 min, expected:
- the watch wakes up;
- the app's main screen;
- a card with vibration and sound;
- after 10 s, the main screen again;
- the screen turns off, and 4 s later `# BLE DISCONNECTED`.

**D4.** Wait another 2–3 minutes without messages. Every minute: the watch wakes up on the main screen, fetches incoming messages (`LIST 0 0` in window 1), the screen turns off, and 4 s later it disconnects.

**D5. "System" window.** «Вид окна: системное» (Window type: system), main screen, let the screen turn off. **Sideband:** `проверка 8`. Expected: during the check, a watch notification with sound and vibration appears instead of our card. Switch back to «на весь экран» (full screen).

**D6. Exit.** In the app: swipe right on the main screen (or press the watch button) → «Выйти» (Exit). Wait 2–3 minutes: the watch does **not** wake up.

**D7.** Open the app and switch back to «Всегда на связи» (Always connected).

## E. Regression

**E1. Window 1.**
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
- Whether the click is audible and the number N (C1).
- What happened in D2–D6: did the app close after 4 s, did the watch wake up every minute, did it stay asleep after «Выйти» (Exit).
