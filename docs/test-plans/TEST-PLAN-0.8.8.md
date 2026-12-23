# Test plan: Reticulim Watch 0.8.8

Note: the watch app now lives at the repo root, so `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

Only the watch changes; the firmware is untouched. Tested:
- the header with the connection state and animated dots;
- unread counters on chats;
- vibration when switched on;
- the click test is gone.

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

**B2. Watch:** fully restart the watch: hold the bottom button for 5 s → «Перезапуск» (Restart).

## C. Header

**C1. Watch:** open Reticulim Watch. Expected: at the top, instead of "Reticulim Watch", a red label **«Нет ноды»** (No node) without dots. The person icon and the gear are in place.

**C2. Watch:** «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». If the watch shows a code, confirm as usual: on the watch and with the USER button on the node. Go back to the main screen. Expected:
- while connecting, a yellow label **«Подключение к ноде»** (Connecting to node), with dots appearing one at a time: `.` → `..` → `...` → none, in a loop;
- then, for a second, a green **«Чтение данных»** (Reading data) with the same dots;
- then a green **«На связи»** (Connected) without dots.

If C2 went by too fast to notice the labels, C4 will check it.

**C3. Watch:** gear → «Отключить» (Disconnect), go back to the main screen. Expected: a red **«Нет связи»** (No connection) without dots. **Window 1:** `# BLE DISCONNECTED`.

**C4. Watch:** gear → «Подключить» (Connect), go back to the main screen immediately. Expected: the same sequence as in C2: «Подключение к ноде» (yellow, dots) → «Чтение данных» (green, dots) → «На связи».

**C5.** Check whether «Подключение к ноде...» with three dots fits entirely and whether the label overlaps the person icon.

## D. Unread counters

Sideband currently has no alias: the install wiped the watch settings, so Sideband is still a stranger.

**D1.** Watch on the main screen. From **Sideband** send two messages to the node (`6f447b7c1e8c27fd259e5ed03a848add`), one after another: `счёт 1`, `счёт 2`. Expected:
- **window 1:** for each, `# LXMF IN … stored`, then `# BLE COMMAND`;
- **watch:** for each, a momentary «Чтение данных...» (Reading data...), a message card;
- **watch**, after the cards: on the Sideband row (`bb295188…` or the name from its announce) a **gray** oval badge **«2»** instead of a dot.

The person icon has **no** orange dot: the messages are from a stranger.

**D2. Watch:** open this chat and set the alias `Mac`. Go back to the main screen (swipe right). Expected: the `Mac` row has no badge: everything is read.

**D3.** From **Sideband** send three messages: `раз`, `два`, `три`. Expected on the main screen:
- the `Mac` row gets an **orange** badge with a number: "1" → "2" → "3";
- the person icon has an orange dot, as before.

**D4. Watch:** person icon → «Контакты» (Contacts). Expected: `Mac` has the same orange badge "3". Go back.

**D5. Watch:** open the `Mac` chat, go back to the main screen. Expected: no badge on `Mac`, no orange dot on the person icon.

The "99+" badge (more than 99 unread) was verified by a computer test; we do not check it on the watch.

## E. Notification settings

**E1. Watch:** gear → «Автономность» (Autonomy). Tap «Вибрация при сообщении: вкл» (Vibration on message: on). Expected: it becomes «выкл» (off), **no** vibration.

**E2.** Tap again. Expected: it becomes «вкл» (on), and the watch **vibrates briefly**.

**E3.** Scroll down. Expected: there is no «Проверить щелчок» (Test click) button and no result line for it. «Звук при сообщении» (Message sound), «Всплывающее окно» (Popup window) and «Вид окна» (Window type) are in place.

**E4.** «Звук при сообщении: щелчок» (Message sound: click). Go back to the main screen and send `щелчок` from **Sideband**. Expected: a card, vibration and a click, and a badge "1" on `Mac`.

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
- Whether the animated dots are visible in C2 and C4, and whether the label fits (C5).
- The numbers in the badges (D1, D3, D4) and whether the badge disappears after reading (D2, D5).
- Whether vibration happened only when switched on (E1, E2).
- A photo of the main screen with a badge, if anything looks off.
