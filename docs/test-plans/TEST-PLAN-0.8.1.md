# Test plan: December 16 firmware (evening) + Reticulim Watch 0.8.1

> Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` (run from the repo root) and the `cd ..` step was dropped.

Same windows: **window 1** is the node console, **window 2** is `rnsd` with A7BB, **window 3** is for helper commands. You also need Sideband on the Mac and the watch. The directory is the project root. Stop programs only with **Ctrl+C**; leave the node console with **Ctrl+]**.

The addresses in the commands are real, taken from your December 16 log:
- **Sideband (Mac):** `bb295188792e7180ab77f94e95d56a60`;
- **node:** `6f447b7c1e8c27fd259e5ed03a848add`.

They can be pasted as is.

## A. Preparation

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

**A2.** Only the node is connected over USB.

## B. Firmware

**B1. Window 3.**
```
bash firmware/build-t114.sh
```
Expected: `OK: … app range [0x26000, 0x93…)`. In the sandbox it was 0x93D00, 1757 blocks.

**B2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
Reset twice. Expected: a normal boot.

**B3. Skipped check. Window 1:**
```
FAULT HARD
```
The node will reboot and the console will close. **Window 1:**
```
PORT=/dev/cu.usbmodem11101 bash firmware/t114-console.sh
```
Expected: `(HardFault)` and `BOOT SAFE MODE`. Then one Reset and the console with the same command: a normal boot.

## C. Radio and Sideband

**C1.** Connect A7BB. **Window 2:**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
The A7BB port is the one that appears in `ls /dev/cu.usbmodem*` after you connect it. Wait for `Started rnsd`, start Sideband and press Announce in it. Put the node by a window: **window 1** `GPS` → `fix=1`.

## D. Beacon in the console

**D1. Window 1.**
```
BEACON
```
Expected: the line now contains `tel=…` (about 53) and `share=0`.

**D2. Window 1.**
```
BEACON ADD bb295188792e7180ab77f94e95d56a60
```
Expected: `n=1 … share=3 …` (with your 3 % and a 10 min interval), a pulse, `beacon sent`, `beacon proved`.

**D3. Not enough airtime. Window 1**, one after the other:
```
BEACON SET interval=60
SET sf=12
```
Expected: `BEACON … interval=60 …`, then a line `CONFIG … sf=12 …`. During this step the link to Sideband will drop: A7BB stays on SF7.

Within a minute, expect in window 1: `# BEACON pulse skipped: the airtime allows no recipient at this interval`. Check:
```
BEACON
```
Expected: `max=0`, `share=` above 50. Restore the settings:
```
SET sf=7
BEACON SET interval=600
```

**D4. Estimate without a fix. Node:** Reset. **Window 1:** `PORT=/dev/cu.usbmodem11101 bash firmware/t114-console.sh`, then **immediately, before the fix**:
```
BEACON
```
Expected: `msg_ms` around 469, the same as with a fix. Before the bug fix it was 401 without a fix.

**D5. Window 1.**
```
BEACON DEL bb295188792e7180ab77f94e95d56a60
```
Expected: `n=0`.

## E. Watch 0.8.1

**E1. Phone:** Bluetooth on. **Window 3:**
```
npm run preview:app
```
Scan the QR code in Zepp, install, **phone:** Bluetooth off. Installing wipes the settings and chats again: set up pairing (no code) and the alias `Mac` for Sideband as in E3 and F2 of the previous plan.

## F. Chat

**F1. Watch:** open the chat «Mac». Expected:
- at the bottom, a full-width strip in the skin color labeled «Ответить» (Reply), with a short line on top and three dots on the right;
- no more buttons at the end of the conversation.

Tap «Ответить»: the reply keyboard opens immediately. Swipe right: back to the chat.

**F2. Watch:** tap the three dots. Expected: a panel slides up from the bottom: «Ответить / Карточка контакта / Назад» (Reply / Contact card / Back). Swipe right: the panel closes and you are in the chat. Now swipe up on the bottom strip: the panel opens that way too. «Карточка контакта» → the card. Swipe → chat, three dots → «Назад» → main screen.

**F3. Watch:** in the chat, tap the name «Mac» in the header. Expected: nothing happens. The GPS icon on the right works.

**F4. Sideband:** send a long text (as in F7 of the previous plan). **Watch:** the message has a green corner at the bottom right, and the last visible line ends with «…». Tap the corner: the full text. Tap again: it collapses. The «Ответить» strip stays in place at the bottom the whole time.

**F5. Watch:** the GPS icon (with a fix). The menu has: «Разовая передача телеметрии» (One-time telemetry transfer), «Активировать GPS маяк» (Activate GPS beacon), «Выключить GPS» (Turn off GPS), «Назад». There is **no** item «GPS маяк · Настройки» (GPS beacon · Settings).

## G. New message notifications

**G1. Watch on the main screen. Sideband:** send `карточка`. Expected: a vibration and a large dark card in the middle of the screen (name in large type, the text, «Нажмите, чтобы открыть» (Tap to open)) for 6 s. Tapping it opens the chat. Send another one and swipe the card right: it closes and the screen stays on the main screen.

**G2. Watch:** Settings → «Автономность» (Autonomy) → «Звук при сообщении: выкл» (Sound on message: off). Expected: an immediate click as a trial, and the row reads «вкл» (on). **Sideband:** a message → a click and a vibration. If there is no click (the watch sound is off or the volume is zero), check the volume in the watch settings.

**G3. Watch:** «Вид окна: крупное» (Popup style: large) → tap, it becomes «системное» (system). The watch may ask for notification permission: allow it. Main screen. **Sideband:** a message. Expected: the watch's system notification instead of our card. Report whether it appeared on top of the open app. Then go back to whichever style you liked more.

## H. Beacon on the watch

**H1. Watch:** chat «Mac» → GPS → «Активировать GPS маяк». Then swipe to the main screen → gear → «GPS маяк». Expected: «Получателей: 1 (можно до 8)» (Recipients: 1 (up to 8 allowed)), «Маяк занимает 3 % лимита эфира» (Beacon uses 3 % of the airtime limit) (in green). «Интервал: 10 мин» (Interval: 10 min) → the list shows «1 мин · до 1» (1 min · up to 1), no red entries.

**H2. Warning on "Apply".** Settings → «Удалённая нода» (Remote node) → «SF: 7» → «SF 12» → «Применить (1)» (Apply (1)). Expected: a red line «Маяк: эфира хватит на 0 получателей из 1…» (Beacon: airtime is enough for 0 recipients out of 1…). Tap **«Отмена»** (Cancel) (not «Отправить» (Send)), then «Сбросить изменения» (Discard changes).

**H3.** «GPS маяк» → «Выключить маяк для всех» (Turn off beacon for everyone).

## I. Large size

**I1. Watch:** Settings → «Размер интерфейса» (Interface size) → «Очень крупный» (Very large). Expected: long captions («Автономность: Всегда на связи» (Autonomy: Always connected), «Открывать снова после сна: …» (Reopen after sleep: …)) are not cut off but scroll slowly. Go back to a comfortable size.

## J. Scheduled check

**J1. Watch:** «Автономность» → «Проверка по расписанию» (Scheduled check) → «Проверять каждые: 1 мин» (Check every: 1 min). Leave to the watch face.

**J2. Sideband:** send `проверка 2`. Within 1–2 min expect:
- **window 1:** `# BLE CONNECTED` … `LIST 1 …` … `DONE` … `# BLE DISCONNECTED`;
- **watch:** the screen stays dark or lights up black for a moment; the watch returns to the **watch face**; about a second later a system notification «Новое сообщение» (New message) pops up with the text «Mac: проверка 2».

Report whether the screen lit up, what was visible, whether the notification arrived and whether it is in the notification center.

**J3.** Go back to «Всегда на связи» (Always connected): this stops the alarm. Otherwise the watch will open the app every minute.

## K. Regression

**K1. Window 1.**
```
RNS
RADIO
RING
```
Expected: `RUNNING`, `tx_fail=0`, `flash_errors=0`.

## Wrap-up

Close Sideband, **window 2** Ctrl+C, **window 1** Ctrl+], **window 3:**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty.

## What to send back

The window 1 log and your answers for G3 and J2: where the notification appeared and whether the screen lit up. For F1–F4 and G1, photos if anything looks wrong. Nobody has seen these parts on the watch yet.
