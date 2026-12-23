# Test plan: December 16 firmware (beacon) + Reticulim Watch 0.8.0

> Note: the watch app now lives at the repo root, so `cd watch && npm run preview:app` became `npm run preview:app` (run from the repo root) and the `cd ..` steps were dropped.

The windows are the same as in `TEST-PLAN-0.7.0.md`:

| Window | What it holds |
|---|---|
| **Window 1** | Node console |
| **Window 2** | `rnsd` with A7BB |
| **Window 3** | Helper commands |

You will also need Sideband on the Mac and the watch. The working directory in every terminal is the project root. Stop programs only with **Ctrl+C** (not Ctrl+Z); leave the node console with **Ctrl+]**.

Wherever the plan needs the Sideband address, it shows **SB**. This is not an example: substitute your own address, which step C3 will show.

---

## A. Preparation

**A1. Window 3.**
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty. If anything is left over, press Ctrl+C in its window or run `kill -9 <PID>`.

**A2.** Only the node is connected over USB; A7BB is not connected yet.

## B. Firmware

**B1. Window 3.**
```
bash firmware/build-t114.sh
```
Expected at the end: `OK: … UF2 blocks, app range [0x26000, 0x93…)`. In the sandbox it was 1754 blocks, up to 0x93A00.

**B2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
When prompted, press Reset twice. Expected: a normal boot without `BOOT SAFE MODE`.

**B3. Fault checks skipped on December 15. Window 1.**
```
FAULT THROW
```
The node will reboot. **Window 1:** `bash firmware/t114-console.sh`. Expected in the report: `(uncaught exception)`, `BOOT last_fault task=loop type=St13runtime_error what=FAULT THROW test`, `BOOT SAFE MODE`. Then **node:** press Reset once, **window 1:** start the console again; a normal boot. Do the same with `FAULT HARD`: expected `(HardFault)`.

## C. Radio and Sideband

**C1.** Connect A7BB. **Window 3:** `ls /dev/cu.usbmodem*`; the new port is A7BB. **Window 2:**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
Wait for `Started rnsd`.

**C2.** Start Sideband. Put the node by a window and wait for a fix: in **window 1**, `GPS` should show `GPS on fix=1 …`. The fix sets the node's clock by itself; there is no need to enter `TIME`.

**C3. Sideband:** Announce. **Window 1:**
```
HEARD 0
```
Expected: `HEARD 0 1 <address> …`. This address is **SB**.

## D. Beacon from the console

**D1. Window 1.**
```
BEACON
```
Expected: `BEACON n=0 interval=600 still=1 max=… caps=…,…,… msg_ms=… next=- gps=fix pulses=0 sent=0 proved=0 last=0/0`. Write down `caps` (how many recipients the airtime allows at 1, 2, 5, 10, 15, 30, 60 min) and `msg_ms` (airtime of one send, expected 450–650).

**D2. Window 1.**
```
BEACON ADD SB
```
Expected:
- the reply `BEACON n=1 … SB`;
- `# BEACON pulse (new recipient): 1 recipient(s), telemetry … bytes`;
- `# LXMF OUT beacon sent to SB (1 of 1), … bytes`;
- after 1–3 s, `# LXMF OUT beacon proved by SB after … ms`.

**Sideband:** no new message and no notification, but the node's point on the map has been updated. Check: the "route with a pin" icon in the chat with the node shows a fresh time.

**D3. "Don't send while standing still". Window 1.**
```
BEACON SET interval=60
```
If the first number in `caps` is 0, expect `ERR AIRTIME 0`; in that case use `interval=120` or `300`. Otherwise expect `BEACON … interval=60`. The node is standing still, so from now on every interval prints `# BEACON pulse skipped: not moving`. On the sixth one `# BEACON pulse (interval)` goes out: it is the "I'm alive" sign.

**D4. Window 1.**
```
BEACON SET still=0
```
From the next interval on, every pulse goes out (`# BEACON pulse (interval)`, `beacon sent`, `beacon proved`). Then return to the quiet mode:
```
BEACON SET interval=600 still=1
```

**D5. Persistence. Node:** Reset, **window 1:** start the console again.
```
BEACON
```
Expected: `n=1 interval=600 still=1 … SB`; the list was saved.

**D6. Window 1.**
```
BEACON DEL SB
BEACON
```
Expected: `n=0`.

## E. Installing watch 0.8.0

**E1. Phone:** turn Bluetooth on. **Window 3:**
```
npm run preview:app
```
Scan the QR code in Zepp and wait for the installation, then **phone:** turn Bluetooth off. The app list on the watch now shows «Reticulim Watch». Installing wipes the settings, aliases and chats. The app "Reticulum Client GATT" can be removed from the watch.

**E2. Watch:** open the app. Expected: the title «Reticulim Watch» with a **red R**, below it «Нода не сопряжена…» (Node not paired…) and the button «Сопряжение» (Pairing).

**E3. Watch:** «Сопряжение» → «Найти» (Find) → «RNode Reticulim». There will be no code. Expected: «Сопряжено: …» (Paired: …), and **at the bottom left the button «Назад» (Back)** (not «На главный» (To main)). «Назад» leads to settings. The first line there is «RNode Reticulim · защищено» (protected), and under it «Отключить» (Disconnect). Swipe right: on the main screen **the whole caption is green**.

## F. Main screen, contacts, chat

**F1. Watch on the main screen. Sideband:** send the node `тест 5`. Expected:
- the **watch** vibrates;
- at the top, for 5 s, a popup with the name from the Sideband announce and the text «тест 5»;
- in the list, a row with that name with a **gray** dot and «написал: 1 · только что» (wrote: 1 · just now).

Tap the popup (or the row): the chat opens.

**F2. Watch:** «Карточка контакта» (Contact card) → «Задать псевдоним» (Set alias) → `Mac` → «Готово» (Done) → swipe (chat) → swipe (main). Expected: «Mac» in the list, under it «… назад · тест 5» (… ago · тест 5), no dot.

**F3. Watch:** the "person" icon. Expected: «Mac» in the list, and at the bottom a section «Рядом» (Nearby) with announces (Sideband with «… · хопов: 1» (… · hops: 1)). Swipe right: back to the main screen.

**F4. The header does not scroll away. Sideband:** send 6–8 short messages in a row. **Watch:** open «Mac». Expected:
- the chat opens **at the bottom**, and the last message is visible;
- when scrolling up, **«Mac» and the GPS icon stay in place**.

If the chat opened at the top or far past the end, report it: the container scroll direction on the watch has not been verified.

**F5. Sideband:** the long text from step F7 of the previous plan. **Watch** (chat open): the new message appeared at the bottom, with no popup over it. Tap «Показать всё…» (Show all…): the full text, with «Свернуть» (Collapse) at the end. Tap «Свернуть»: back to 11 lines.

**F6. Sloppy swipe.** In the chat, swipe right quickly and carelessly several times, including diagonally. Expected: the main screen is fine and nothing has shifted upward. In 0.7.0 this froze the app.

## G. GPS menu and beacon from the watch

**G1. Watch:** chat «Mac» → GPS icon. If GPS is off, a warning appears → «Включить GPS» (Turn on GPS) → wait for «GPS: координаты есть» (GPS: coordinates available). Then «Разовая передача телеметрии» (One-time telemetry transfer) → «Отправить» (Send). Expected:
- **window 1:** `# BLE COMMAND SENDLOC SB hex:f09f938d20d09fd0bed0b7d0b8d186d0b8d18f`, then `ACK STORED`, `!DLV`;
- **Sideband:** a **visible message «📍 Позиция»** (Position) with a notification, and a point on the map;
- **watch:** «◎ Позиция отправлена · доставлено» (◎ Position sent · delivered).

**G2. Watch:** GPS icon → «Активировать GPS маяк» (Activate GPS beacon). Expected:
- **window 1:** `# BLE COMMAND BEACON ADD SB`, `# BEACON pulse (new recipient)`, `beacon sent`, `beacon proved`;
- **watch:** «Маяк включён: каждые 10 мин» (Beacon on: every 10 min) and «Остановить маяк» (Stop beacon);
- **Sideband:** no new message.

**G3. Watch:** «GPS маяк · Настройки» (GPS beacon · Settings). Expected:
- «Получателей: 1 (можно до N)» (Recipients: 1 (up to N allowed)), a row «Mac» («нажмите, чтобы убрать» (tap to remove));
- «Интервал: 10 мин» (Interval: 10 min), «Не слать, пока стою: вкл» (Don't send while standing: on), «Следующий через …» (Next in …), «Одна отправка ≈ … мс эфира» (One send ≈ … ms of airtime), «Отправить сейчас» (Send now), «Выключить маяк для всех» (Turn off beacon for everyone).

Tap «Интервал: 10 мин»: a list «1 мин · до …» (1 min · up to …) … «60 мин · до …»; the numbers match `caps` from D1. Pick an interval that shows «до 0» (up to 0), if there is one: expected «Эфира хватит только на 0 …» (Airtime is enough for only 0 …). Then pick «10 мин».

**G4. Watch:** «Отправить сейчас». **Window 1:** `# BEACON pulse (now)`, `beacon sent`, `beacon proved`. **Watch:** the beacon screen refreshes every 5 s; after 5–10 s expect «Последний раз: 1 из 1 дошли» (Last time: 1 of 1 delivered).

**G5. Beacon without the watch. Watch:** leave the app (swipe right on the main screen). Wait 10–12 min. **Window 1:** `# BEACON pulse (interval)` or `# BEACON pulse skipped: not moving`. The node works on its own, with the watch app closed.

**G6. Watch:** open the app → settings → «GPS маяк» → «Выключить маяк для всех». Expected «Получателей: 0». **Window 1:** `BEACON` → `n=0`.

## H. Interface size and captions

**H1. Watch:** Settings → «Размер интерфейса: Обычный» (Interface size: Normal) → «Крупный» (Large). Look at settings, the main screen, a chat and the keyboard («Ответить» (Reply)): everything is larger, keys are taller, the keyboard scrolls. Then do the same with «Очень крупный» (Very large). Long button captions will be cut off with an ellipsis; this is expected. Go back to whichever size is more comfortable.

**H2. Watch:** Settings → «Телеметрия» (Telemetry). Expected: a row «Температура ноды: …» (Node temperature: …).

## I. Autonomy

**I1. Economy.** Watch: Settings → «Автономность» (Autonomy) → «Экономный» (Economy). Lower your arm and wait for the screen to go dark. After 10 s, **window 1:** `# BLE DISCONNECTED`. **Sideband:** send `пока часы спят`. **Window 1:** `INBOX` → `INBOX 1`. Open the app manually. Expected: it connects, the message appears in the chat «Mac», and `INBOX` → `INBOX 0`.

**I2.** «Открывать снова после сна: вкл» (Reopen after sleep: on). Let the screen go dark, wait 15 s, raise your arm. Expected: Reticulim Watch opens, not the watch face.

**I3. Scheduled check (experiment).** «Проверка по расписанию» (Scheduled check) → «Проверять каждые: 5 мин» (Check every: 5 min) → tap until it reads «1 мин». Leave the app to the watch face. **Sideband:** send `проверка расписания`. Within 1–2 min:
- **window 1:** `# BLE CONNECTED` … `LIST` … `DONE` … `# BLE DISCONNECTED`;
- **watch:** a system notification «Новое сообщение» (New message) with the text «Mac: проверка расписания» and a vibration.

Note whether the screen lit up during the check and whether another app open at that moment was interrupted. After that, go back to «Всегда на связи» (Always connected): this stops the alarm.

**I4.** «Вибрация при сообщении: выкл» (Vibration on message: off), «Всплывающее окно: выкл» (Popup: off). **Sideband:** a message. Expected: no vibration and no popup, only an orange dot. Then turn them back on.

## J. Regression

**J1. Watch:** Settings → «Удалённая нода» (Remote node). Drag the power slider with a finger. Expected: the slider moves and the list does not scroll. If the list moves away, report it: the container scroll cannot be locked, so the sliders will have to be redesigned. Then «Сбросить изменения» (Discard changes).

**J2. Window 1.**
```
RNS
RADIO
RING
```
Expected: `RUNNING`, `tx_fail=0`, `flash_errors=0`.

## Wrap-up

1. **Sideband:** close it.
2. **Window 2:** Ctrl+C.
3. **Window 1:** Ctrl+].
4. **Window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
   ```
   Expected: empty.

## What to send back

- The full window 1 log (as last time).
- For F4, G3, H1, I3: photos of the watch if anything looks wrong. Nobody has seen these parts on the watch yet: container scrolling, the large sizes, alarm-triggered launch.
- Answers to the questions in I3: whether the screen lit up, whether another app was interrupted, whether the notification arrived.
