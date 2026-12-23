# Test plan: December 19 firmware + Reticulim Watch 0.8.2

> Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` (run from the repo root) and the `cd ..` step was dropped.

Shorter than the previous ones: it only checks the fixes made from your December 19 notes.

Windows:
- **window 1**: node console;
- **window 2**: `rnsd` with A7BB;
- **window 3**: helper commands.

You also need Sideband on the Mac and the watch. The directory is the project root. Stop programs only with **Ctrl+C**.

Sideband address: `bb295188792e7180ab77f94e95d56a60`.

## A. Firmware and radio

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

**A2.** Only the node is connected to the Mac. **Window 3:**
```
ls /dev/cu.usbmodem*
```
Remember the node's port. On December 19 it was `/dev/cu.usbmodem1101`.

**A3. Window 3:** `bash firmware/build-t114.sh`. Expected: `OK: … app range [0x26000, 0x93…)`.

**A4. Window 1:** `bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2`, then a double Reset. Expected: a normal boot.

**A5.** Connect A7BB. **Window 3:** `ls /dev/cu.usbmodem*`; the new port is A7BB. **Window 2:**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
Wait for `Started rnsd`, start Sideband and press Announce in it.

**A6. Announce time.** While the watch is not connected and GPS has no fix, **window 1** should show the line `# RNS ANNOUNCE heard dest=bb295188…`. Then connect the watch (section B) and afterwards enter in **window 1:**
```
HEARD 0
```
Expected: the fourth number is the real time (around `1797…`), not `0` as on December 16.

## B. Watch 0.8.2

**B1. Phone:** Bluetooth on. **Window 3:**
```
npm run preview:app
```
Scan the QR code in Zepp, install, **phone:** Bluetooth off.

Installing wipes the settings and chats again: set up pairing (no code) and the alias `Mac` for Sideband again. In the app list the icon is now a white cloud with an "R" on green.

## C. Speed and chat

**C1. Sideband:** send 8–10 short messages and one long one (the text from F7 of the 0.7.0 plan). **Watch:** open the chat «Mac». Transitions and scrolling should be noticeably faster than in 0.8.1. Compare by eye: settings → chat → back.

**C2.** At the bottom is the strip «Ответить» (Reply), caption centered, no three dots. Tapping it opens the reply keyboard; swiping right goes back.

**C3. Panel.**
1. Drag the strip up: the panel «Ответить / Карточка контакта / Назад» (Reply / Contact card / Back) slides up quickly from the bottom.
2. Drag it down, starting from the «Назад» button: the panel closes and you **stay in the chat**.
3. Open the panel again and close it with a right swipe.

**C4. Long message.** At the bottom right is a filled green triangle with a down arrow. Tap it: the text expands quickly and the arrow points up. Tap again: the text collapses. The «Ответить» strip stays in place the whole time.

**C5.** Scroll the chat, starting the movement from the name in the header or from the buttons: nothing should open by itself.

## D. New message

**D1. Watch:** Settings → «Автономность» (Autonomy). Check that «Вид окна: на весь экран» (Popup style: full screen), «Звук при сообщении: вкл» (Sound on message: on), «Вибрация: вкл» (Vibration: on). If sound was on, turn it off and on again; a click should play.

Then Settings → «Журнал» (Log). Expected last line: «Звук: громкость N» (Sound: volume N). If it says «Звук не проигран: …» (Sound not played: …) instead, copy the text after the colon.

**D2. Watch on the main screen. Sideband:** send `карточка 0.8.2`. Expected:
- a vibration and a click;
- a card filling all the space under the time: «Reticulim Watch · только что» (just now), a large name, large text, and the buttons «Открыть» (Open) and «Закрыть» (Close).

Check three variants, each time sending a new message from Sideband:
1. «Открыть»: the chat opens;
2. «Закрыть»: it closes, you are on the main screen;
3. swipe right: same as «Закрыть».

**D3. «Вид окна: системное» (Popup style: system).** Send a message with the main screen open: an icon appears at the bottom, now with a cloud and "R". Tap the icon, then «Открыть» in the notification; the chat «Mac» should open. Set it back to «на весь экран» (full screen).

## E. The link restores itself

**E1. Watch:** the app is open and connected. **Node:** press Reset. Expected: the R turns red. The node boots, and after 5–20 s the watch reconnects on its own and the whole caption is green again. In **window 1**, reopen the console after Reset: `PORT=/dev/cu.usbmodem<node port> bash firmware/t114-console.sh`.

**E2. Watch:** Settings → «Отключить» (Disconnect). Wait a minute: the link is **not** restored. Leave the app and enter it again: R is red, the app does not connect. Tap Settings → «Подключить» (Connect): it connects.

## F. Scheduled check

**F1. Watch:** «Автономность» → «Проверка по расписанию» (Scheduled check) → «Проверять каждые: 1 мин» (Check every: 1 min). Leave to the watch face. The alarm is set only now: while the app is open there are no checks.

**F2. Sideband:** send `проверка 3`. Expected within 1–2 min:
- **window 1:** connect, `LIST 1`, `DONE`, disconnect;
- **watch:** the screen lights up briefly (it used to be about 3 s), then on the watch face a notification with vibration and sound.

Tap the notification; it has a button **«Открыть»**. It should open the chat «Mac» in the app. Report how many seconds the screen stayed on.

**F3. Watch** (in the app opened through «Открыть»): Settings → «Автономность» → «Всегда на связи» (Always connected).

## G. Regression

**G1. Window 1.**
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
- How much faster it got (C1), what happened with the click (D1, the log line), whether «Открыть» opened the chat (D3, F2), how long the screen stayed on during the check (F2).
- Photos if the card, the corner or the panel look wrong.
