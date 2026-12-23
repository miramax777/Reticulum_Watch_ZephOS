# Test plan: Reticulim Watch 0.8.4

> Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` (run from the repo root) and the `cd ..` step was dropped.

Only the watch changes; the node firmware does not need reflashing.

Windows:
- **window 1**: node console;
- **window 2**: `rnsd` with A7BB;
- **window 3**: helper commands.

You also need Sideband on the Mac and the watch. The directory is the project root. Stop programs only with **Ctrl+C**.

## A. Preparation

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

**A2.** Only the node is connected to the Mac. **Window 1:**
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

## C. Chat

**C1. Sideband:** send a long text (from F7 of the 0.7.0 plan) and 8–10 short messages. **Watch:** chat «Mac».

**C2. The corner** is now bigger. Collapse and expand by tapping different spots in the bottom right corner of the bubble.

**C3. Scrolling.** Scroll the chat up and down, starting and ending the movement on the «Ответить» (Reply) strip and near it, several times. Expected: the keyboard does not open. Dragging the strip up still brings out the panel. A calm tap on «Ответить» (without scrolling) opens the keyboard.

## D. Sound

**D1. Watch:** Settings → «Автономность» (Autonomy) → «Звук при сообщении» (Sound on message). Taps cycle «выкл → щелчок → звук часов → выкл» (off → click → watch sound → off). Set «щелчок» (click). Under it is the button «Проверить щелчок» (Test click): tap it. The line under the button will show what happened:
- «играет, громкость N» (playing, volume N) and the click is audible: the sound works;
- «играет, громкость N» but silence: the player thinks it is playing; report the number N;
- «не проигран: …» (not played: …): report what follows the colon.

**D2.** Set «звук часов» (watch sound). Main screen. **Sideband:** a message. Expected: our full-screen card, the watch's notification sound and vibration, and a notification icon at the bottom for a second.

Keep whichever sound is more comfortable.

## E. Scheduled check and exit

**E1. Watch:** «Автономность» → «Проверка по расписанию» (Scheduled check) → «Проверять каждые: 1 мин» (Check every: 1 min). Go back to the app's main screen and **do not exit**: let the screen go dark by itself or cover the watch with your palm.

**E2. Sideband:** send `проверка 6`. Expected within 1–2 min:
- the watch wakes up;
- the app's main screen;
- a card with vibration and sound;
- after 10 s the card goes away and the **main screen stays** until the screen goes dark by itself;
- after that, checks again once a minute.

**E3.** One minute without messages: the watch wakes up on the app's main screen and stays there until the screen goes dark. No kick out to the watch face.

**E4. Exit.** On the app's main screen, swipe right or press the watch button. Expected: the question «Выйти из Reticulim Watch?» (Exit Reticulim Watch?):
- «Отмена» (Cancel): back to the main screen;
- «Выйти» (Exit): the app closes and there are **no more checks**. Wait 2–3 minutes: the watch does not wake up by itself.

**E5. Keep in background.** Open the app, exit → «Оставить в фоне» (Keep in background). Expected: the watch face, and a minute later the watch wakes up again with a check.

**E6.** Open the app, exit → «Выйти». If the question did not appear (the watch button exited right away), wait 2–3 minutes: the watch must not wake up. Report which button and what happened.

**E7.** Set «Всегда на связи» (Always connected) again.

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
- The click status line from D1.
- What happened in E2–E6: whether the watch woke up after «Выйти», whether the question appeared when the button was pressed.
