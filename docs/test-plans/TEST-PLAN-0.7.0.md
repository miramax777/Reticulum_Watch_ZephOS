# Big test plan: firmware of 15 December + watch 0.7.0

> Note: the watch app now lives at the repo root, so the `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

The test runs in blocks A–K. Each block builds on the previous one, so it is best not to change the order. If a step fails, write down the step number, copy the relevant part of window 1 and photograph the watch. You can then move on to the next block if it does not depend on the broken one.

## Windows and devices

| Where | What is there |
|---|---|
| **Window 1** | Terminal on the Mac: node console (spare T114, `t114-console.sh`). All node commands are typed here. |
| **Window 2** | Terminal on the Mac: `rnsd` with A7BB (`sideband_rnsd.py`). No commands are typed here. |
| **Window 3** | Terminal on the Mac for helper commands (`ps`, `ls`, `date`, build, install on the watch). |
| **Sideband** | App on the Mac, a client of the `rnsd` from window 2. |
| **Watch** | Bip 6, Reticulim app. |
| **Phone** | Bluetooth **off** the whole time, except while installing the app on the watch (step E1). |

In all three terminals the current directory is the project root: `cd ~/Documents/ChatGPT/Reticulim`.

Stop programs only with **Ctrl+C**, never Ctrl+Z (Ctrl+Z only suspends the program, and it keeps holding the ports). Exit the node console (miniterm) with **Ctrl+]**.

---

## A. Preparation

**A1. Window 3.** Check that no old programs are left:
```
ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
```
Expected: empty output. If anything is listed, stop the program with Ctrl+C in its window. If the window no longer exists or the STAT column shows `T`, run `kill -9 <PID>`.

**A2.** Connect **only the spare T114 (the node)** to the Mac by USB. Leave A7BB unplugged for now: with two boards `t114-console.sh` does not know which port to pick.

---

## B. Building and flashing the node

**B1. Window 3.**
```
bash firmware/build-t114.sh
```
Expected at the end: `OK: … UF2 blocks, app range [0x26000, 0x90…)`. In the sandbox it was 1707 blocks and end 0x90b00. On the Mac the image can be about 1 KB larger because of file paths; that is normal.

**B2. Window 1.**
```
bash firmware/t114-console.sh firmware/.build/t114/t114.ino.uf2
```
When the script asks, double-tap Reset on the node quickly. If `cp: … Input/output error` appears, it is harmless. Expected: the console opens by itself, and the first boot line contains
`RETICULIM T114 / queue + BLE NUS L4 + RNS LoRa + LXMF + ring log + contacts + screen + GPS + events`.
There must be no `BOOT SAFE MODE` line. Below it comes `# RNS RUNNING identity=…`.

---

## C. Node alone (USB console only, no radio or watch needed)

### C1. Uncaught exception

**Window 1.**
```
FAULT THROW
```
Expected: the line `FAULT THROW: an exception nobody catches, the terminate handler resets`, then the node reboots and miniterm closes with a port error.

**Window 1** (console again):
```
bash firmware/t114-console.sh
```
Expected:
```
… previous_stage=… (uncaught exception)
BOOT last_fault terminate: an exception nobody caught, lr=0x… stage=0x…
BOOT last_fault task=loop type=St13runtime_error what=FAULT THROW test
BOOT SAFE MODE: previous boot stopped at … by uncaught exception. …
```
**Node:** press Reset once. **Window 1:** `bash firmware/t114-console.sh` again. Expected: a normal boot without `SAFE MODE`.

### C2. HardFault

Same as above with the command `FAULT HARD`. Expected: the line `FAULT HARD: an undefined instruction, the HardFault handler resets`. After the reboot the report must say `(HardFault)` instead of `(uncaught exception)`, and `BOOT SAFE MODE` appears. Then Reset and the console again: a normal boot.

### C3. GPS and the on-screen icon

**Window 1.**
```
GPS
```
Expected: `GPS on …`. On your node `gps=1` has been saved since 14 December; the new default (off) applies only to a clean node.

**Window 1.**
```
SET gps=0
GPS
```
Expected: a `CONFIG … gps=0 …` line, then `GPS off`.

**Node:** short-press USER. Expected: the settings screen for 10 s, **no GPS icon at the top right**.

**Window 1.**
```
SET gps=1
```
**Node:** short-press USER. Expected: the text "GPS" at the top right and a yellow marker (searching for satellites).

Put the node by a window. After a fix the marker turns green: in ~20 s if there was a recent fix, or up to ~10 min on a cold start. `GPS` in window 1 will show `GPS on fix=1 lat=… lon=…`. **Do not turn GPS off afterwards**: you need the fix in blocks G and H.

### C4. Telemetry settings `TEL`

**Window 1**, one command at a time:
```
TEL
```
Expected: `TEL prec=0 alt=1 spd=1 crs=1 bat=1 temp=0 sig=0 status=0 node=0 text=`
```
TEL prec=1 temp=1 sig=1 status=1 node=1 text=d09dd0b020d181d0b2d18fd0b7d0b8
```
Expected: `TEL prec=1 alt=1 spd=1 crs=1 bat=1 temp=1 sig=1 status=1 node=1 text=d09dd0b020d181d0b2d18fd0b7d0b8`. This is the hex of the text "На связи" (Online).
```
TEL foo=1
```
Expected: `ERR INVALID foo=1`
```
TEL prec=3
```
Expected: `ERR INVALID prec=3`

**Node:** press Reset once. **Window 1:** `bash firmware/t114-console.sh`, then `TEL`. Expected: the same line as after the second command: the settings are stored in the ring.

### C5. Announce feed before the radio

**Window 1.**
```
HEARD
```
Expected: `HEARD 0`. After a reboot the list is empty; it lives in RAM.

### C6. Events in the USB console

**Window 1.**
```
EVENTS ON
```
Expected: `EVENTS ON`.
```
SET gps=0
```
Expected: `CONFIG …`, and half a second later the line `!GPS off`.
```
SET gps=1
```
Expected: `CONFIG …`, then `!GPS search`, and after a fix `!GPS fix`.

Leave `EVENTS` on. After a Reset you have to turn them on again.

---

## D. Radio and Sideband

**D1. Window 3.**
```
ls /dev/cu.usbmodem*
```
Note the port (this is the node). Connect A7BB by USB and run `ls /dev/cu.usbmodem*` again. The new port is A7BB. Do not touch window 1: the node console is already open on its port. If you need to reopen it, use `PORT=/dev/cu.usbmodem<node port> bash firmware/t114-console.sh`.

**D2. Window 2.**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
Wait for the line `Started rnsd`. If the script refuses to start and prints a PID, go back to A1.

**D3. Sideband:** start it the same way as on 14 December (only after `Started rnsd`).

**D4.** If GPS already has a fix (window 1 showed the line `# GPS time set the clock`), skip this step: the node's clock is already accurate. Otherwise, **window 3:**
```
echo "TIME $(date +%s)"
```
Copy the printed line in full and paste it into **window 1**. Expected: `TIME OK …`, then `# RNS ANNOUNCE sent (…)`.

**D5. Sideband:** press Announce. **Window 1**, expected:
```
# RNS ANNOUNCE heard dest=<Sideband address> aspect=lxmf.delivery hops=1 rssi=… snr=… name="<Sideband name>"
!HEARD <Sideband address>
```
From here on this address is called **SB**. Copy it into a note; you need it in SEND and SENDLOC.

**D6. Window 1.**
```
HEARD
HEARD 0
```
Expected: `HEARD 1`, then `HEARD 0 1 <SB> <Unix time> 1 <RSSI> <SNR×4> <name hex>`. The time is not 0, RSSI is around −30…−60.

**D7. Window 1.** Clear the inbox so the watch does not pick up old messages:
```
DONE ALL
INBOX
```
Expected: `ACK DONE ALL <N>`, then `INBOX 0`.

**D8. Window 1.** Check the delivery event `!DLV`:
```
SEND <SB> events test
```
Expected: `ACK STORED <id>`. A few seconds later window 1 shows `# LXMF OUT …` and `!DLV <id>`, and the message arrives in Sideband.

**D9. Sideband → node:** send the node ("Reticulim T114") two messages, `тест 1` and `тест 2` (test 1, test 2). **Window 1**, expected for each: `# LXMF IN …` and `!MSG <id> <SB>`. Then:
```
INBOX
```
Expected: `INBOX 2`. **Do not delete them**: the watch will pick them up.

---

## E. Installing watch 0.7.0 and connecting

**E1. Phone:** turn Bluetooth on. **Window 3:**
```
npm run preview:app
```
Scan the QR in the Zepp app (developer mode) and wait for the install on the watch. **Phone:** turn Bluetooth off.

The install wipes the app's files: the saved node, aliases and chats. The Bluetooth bond stays.

**E2. Watch:** open Reticulim. Expected: "Reticulim" at the top, a "person" icon and a gear. Below, «Нода не сопряжена» (Node not paired) and the button «Сопряжение» (Pairing).

**E3. Watch:** «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Expected: no code (the bond was kept), straight to «Сопряжено: RNode Reticulim» (Paired: RNode Reticulim). If a code does appear, compare it with the `# BLE COMPARE` line in window 1, confirm on the watch, hold USER for 2 s and press «Готово» (Done).

**Window 1**, expected is roughly this sequence:
```
# BLE SEC_UPDATE level=4 …
# BLE COMMAND INFO
# BLE COMMAND TIME …
# BLE COMMAND EVENTS ON
# BLE REPLY EVENTS ON
# BLE COMMAND LIST
# BLE REPLY LIST 2 0 <id1> <id2>
# BLE COMMAND HEARD
# BLE COMMAND GPS
# BLE COMMAND READ <id1>
# BLE COMMAND DONE <id1>
# BLE REPLY ACK DONE <id1>
… same for id2 …
# BLE REPLY LIST 0 0
```

**E4. Window 1.**
```
INBOX
```
Expected: `INBOX 0`. The watch took both messages and the node deleted them.

**E5. Watch:** «На главный» (To home). Expected:
- the line «RNode Reticulim · защищено» (RNode Reticulim · secured);
- the heading «Рядом» (Nearby);
- a row «<Sideband name>» with the caption «написал: 2 · N мин назад» (wrote: 2 · N min ago) and a **grey** dot on the right (unknown contact);
- **no orange dot** in the header.

At the bottom (scroll) the button «Отключить» (Disconnect).

---

## F. Chats

**F1. Watch:** tap «<Sideband name>». Expected:
- a chat with the bubbles "тест 1" and "тест 2" on the left, with the time under each;
- **no** GPS icon at the top right;
- buttons «Ответить» (Reply), «Карточка контакта» (Contact card), «Назад» (Back).

**F2. Watch:** «Карточка контакта». Expected: «Имя в анонсе: …» (Name in announce: …), the address on two lines (matches SB), «Задать псевдоним» (Set alias). Tap «Задать псевдоним», erase the name with the ← arrow and type, for example, `Mac` (the mode key switches РУС/ENG/123). Then «Готово». Expected: the card shows «Псевдоним: Mac» (Alias: Mac).

**F3. Watch:** swipe right → the chat. Expected: the heading «Mac», and a round GPS icon at the top right. Colour: blue if GPS is searching; green if there is a fix; grey if it is off. Swipe right → home screen: «Mac» without a dot.

**F4. Watch on the home screen. Sideband:** send `тест 3`. Expected within ~5 s:
- **Window 1:** `# LXMF IN …`, `# BLE EVENT !MSG <id> <SB>`, then `# BLE COMMAND LIST` … `READ` … `DONE`;
- **Watch:** an orange dot in the header and an orange dot next to «Mac», the caption «написал: 1» (wrote: 1).

**F5. Watch:** tap «Mac». Expected: "тест 3" at the bottom, the page opened at the end. Swipe right: the dots are gone.

**F6. Reply.** **Watch:** «Mac» → «Ответить». Keyboard on РУС. Type `Да` (Yes): «абв» (capital), «3 ДЕЁЖЗ» once, pause, «2 абвг» once. Then «Готово». Expected: a bubble «Да» on the right and under it «чч:мм · в очереди» (hh:mm · queued).
- **Window 1:** `# BLE COMMAND PUT <id> <SB> d094d0b0`, `# BLE REPLY ACK STORED <id>`, then `# LXMF OUT …` and `# BLE EVENT !DLV <id>`.
- **Watch:** «· доставлено» (· delivered).
- **Sideband:** "Да" arrived.

**F7. Long message.** **Sideband:** send the text below (Cmd+V paste works only with the English keyboard layout). **Watch** (Mac chat open): an 11-line bubble and the line «Показать всё…» (Show all…). Tap it: the whole text up to the word "конец" (end). **Window 1:** several `# BLE COMMAND PART <id> <offset>`.
```
Строка 01: проверка длинного сообщения на часах. Строка 02: проверка длинного сообщения на часах. Строка 03: проверка длинного сообщения на часах. Строка 04: проверка длинного сообщения на часах. Строка 05: проверка длинного сообщения на часах. Строка 06: проверка длинного сообщения на часах. Строка 07: проверка длинного сообщения на часах. Строка 08: проверка длинного сообщения на часах. Строка 09: проверка длинного сообщения на часах. Строка 10: проверка длинного сообщения на часах. конец
```

**F8. No connection.** **Watch:** home screen → «Отключить». Open «Mac». Expected: instead of «Ответить», the line «Нода не подключена: ответить нельзя» (Node not connected: cannot reply).

**F9. A message while the watch is disconnected. Sideband:** send `тест 4`. **Window 1:** `# LXMF IN …`, and no `# BLE EVENT`. Check:
```
INBOX
```
Expected: `INBOX 1`. **Watch:** home screen → «Подключить» (Connect). After ~10 s «Mac» has an orange dot and «написал: 1». **Window 1:** `INBOX` → `INBOX 0`.

**F10. App restart.** **Watch:** swipe right on the home screen (exit), then open Reticulim again. Expected: «подключение…» (connecting…) → «защищено». In the «Mac» chat all messages are in place, «Да · доставлено», the alias Mac is kept.

**F11. Contacts.** **Watch:** the "person" icon on the home screen. Expected: «Контакты» (Contacts), with «Mac» as the first row and the caption «… · на ноде» (… · on node). Tap «Mac»: the chat opens. Two swipes right return to the **home screen** (not to settings).

**F12. Feed.** **Watch** on the home screen. **Sideband:** Announce. Expected: **window 1** `# BLE EVENT !HEARD <SB>`; on the **watch**, «Mac» shows the time «только что» (just now).

---

## G. GPS from the watch

**G1. Window 1.**
```
SET gps=0
```
**Watch** (Mac chat open): the GPS icon turns **grey** within ~1 s (the `!GPS off` event). **Node:** USER: no GPS icon.

**G2. Watch:** tap the GPS icon. Expected: the warning «Включить GPS? Нода будет потреблять примерно на 30 мА больше…» (Turn GPS on? The node will draw about 30 mA more…) and the buttons «Включить GPS» (Turn GPS on) and «Отмена» (Cancel). Tap «Отмена»: back to the chat. **Window 1:** only `# BLE COMMAND GPS`, no `SET` command.

**G3. Watch:** the icon again → warning → **swipe right**. Expected: the chat, nothing was turned on.

**G4. Watch:** icon → «Включить GPS». Expected:
- **Watch:** the menu «GPS ищет спутники…» (GPS is searching for satellites…) in blue, after 5–10 s the line «Видно спутников: N (S дБГц)» (Satellites in view: N (S dBHz)), updated every 5 s; buttons «Выключить GPS» (Turn GPS off) and «Назад».
- **Window 1:** `# BLE COMMAND SET gps=1`, `# BLE REPLY CONFIG … gps=1 …`, `# BLE EVENT !GPS search`, then `# BLE COMMAND GPS` every 5 s.
- **Node:** USER: a yellow GPS marker.

**G5.** Wait for a fix, node by the window. Expected:
- **Watch:** «GPS: координаты есть» (GPS: coordinates available) in green, «В решении спутников: N» (Satellites in solution: N), the button «Отправить позицию» (Send position);
- **Window 1:** `# BLE EVENT !GPS fix`;
- **Node:** a green marker.

Swipe right: the icon in the chat is **green**.

**G6. Sending the position. Watch:** icon → «Отправить позицию». Expected: the question «Отправить позицию контакту Mac?» (Send position to contact Mac?) with a warning. Tap «Отправить» (Send). Expected:
- **Watch:** on the right a bubble «◎ Позиция отправлена · в очереди» (◎ Position sent · queued), then «доставлено».
- **Window 1:** `# BLE COMMAND SENDLOC <SB>`, `# BLE REPLY ACK STORED <id>`, `# BLE EVENT !DLV <id>`.
- **Sideband:** a message with the location and a point on the map. Accuracy about 100 m: `prec=1` from step C4.

**G7. Watch:** icon → «Выключить GPS». Expected: «GPS выключен» (GPS is off) and the button «Включить GPS»; the icon in the chat is grey; on the node (USER) there is no icon. Then turn GPS on again from this menu (through the warning) and wait for a fix: you need it in block H.

---

## H. Telemetry in Sideband

Needed: GPS with a fix (G7) and the `TEL` settings from C4.

**H1. Window 1.**
```
TEL
SENDLOC <SB> Я здесь
```
Expected: the C4 line, then `ACK STORED <id>` and `!DLV <id>`. Compare with `GPS` in window 1.

**Sideband:** the message "Я здесь" (I am here) arrived, with a point on the map. Open it (details or the "Reticulim T114" telemetry). Item names in Sideband may differ slightly. Expected:
- coordinates with three decimal places (window 1 `GPS`: `lat=39.477873` → about 39.478);
- battery in percent with a **charging** flag (USB connected);
- temperature: this is the nRF52 die temperature, usually a few degrees above room temperature;
- text (information): "На связи · RSSI −xx dBm SNR yy.y dB";
- memory: RAM (node heap) and NVM (ring).

**H2. Window 1.**
```
TEL prec=2
SENDLOC <SB> Точность 1 км
```
(The text means "Accuracy 1 km".) **Sideband:** the new point has coordinates with two decimal places, accuracy about 650 m.

**H3. Window 1.**
```
TEL defaults
SENDLOC <SB> Как раньше
```
(The text means "As before".) Expected: `TEL prec=0 alt=1 spd=1 crs=1 bat=1 temp=0 sig=0 status=0 node=0 text=`. **Sideband:** exact coordinates, battery present, and no temperature, status text or memory.

**H4. Telemetry from the watch. Watch:** gear → «Телеметрия» (Telemetry). Expected: «Точность: точно» (Precision: exact), «Высота: вкл» (Altitude: on), «Скорость: вкл» (Speed: on), «Курс: вкл» (Course: on), «Батарея: вкл» (Battery: on), «Температура платы: выкл» (Board temperature: off), «Сигнал: выкл» (Signal: off), «Статус: выкл» (Status: off), «Состояние ноды: выкл» (Node state: off), «Текст статуса: —» (Status text: —).

Tap in turn:
1. «Точность: точно» → «Точность: ~100 м». **Window 1:** `# BLE COMMAND TEL prec=1`, `# BLE REPLY TEL prec=1 …`.
2. «Температура платы: выкл» → «вкл».
3. «Статус: выкл» → «вкл».
4. «Текст статуса: —» → keyboard → `Ок` («абв», «5 МНОП» three times, pause, «4 ийкл» three times) → «Готово» → «Текст статуса: Ок». **Window 1:** `TEL text=d09ed0ba`.

**Window 1:**
```
TEL
```
Expected: `TEL prec=1 alt=1 spd=1 crs=1 bat=1 temp=1 sig=0 status=1 node=0 text=d09ed0ba`.

**H5. Watch:** Mac chat → GPS icon (green) → «Отправить позицию» → «Отправить». **Sideband:** the new point is accurate to about 100 m, with temperature and the text "Ок".

---

## I. GPS in the node settings on the watch

**I1. Watch:** Mac chat → icon → «Выключить GPS». Gear → «Удалённая нода» (Remote node). Expected after loading: «GPS: выкл».

**I2. Watch:** tap «GPS: выкл». Expected: the same warning. Tap «Отмена»: back to «GPS: выкл», without "•".

**I3. Watch:** «GPS: выкл» → «Включить GPS». Expected: «• GPS: вкл» and «Применить (1)» (Apply (1)). **Window 1:** no commands; only the draft changes.

**I4. Watch:** «Применить (1)» → «GPS: выкл → вкл» → «Отправить». Expected: «Настройки применены» (Settings applied). **Window 1:** `# BLE COMMAND SET gps=1`. In the Mac chat the icon is blue.

**I5. Watch:** in «Удалённая нода» tap «GPS: вкл». Expected: immediately «• GPS: выкл» (no warning), then «Сбросить изменения» (Discard changes).

---

## J. Journal

**J1. Watch:** gear → «Журнал» (Journal). Expected: a list with times: «Приложение запущено» (App started), «Канал защищён, подписка TX» (Channel secured, TX subscription), «Нода ответила: связь работает» (Node replied: link works), «Часы ноды выставлены» (Node clock set), and so on. Swipe right: settings.

---

## K. Checking that old features still work

**K1. Window 1.**
```
RNS
RADIO
RING
```
Expected:
- `RNS`: `RUNNING`, `heap_used` of the same order as at the start;
- `RADIO`: `tx_fail=0`;
- `RING`: `flash_errors=0`.

**K2. Node:** USER. Expected: the settings screen, the node name and the GPS icon in the correct state.

**K3. Watch:** gear → «Удалённая нода» → «Обновить» (Refresh). Expected: frequency, SF, power and battery as before.

---

## Wrap-up

1. **Sideband:** close.
2. **Window 2:** Ctrl+C. Expected: `rnsd` exited.
3. **Window 1:** Ctrl+] (exit miniterm).
4. **Window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
   ```
   Expected: empty.

## What to send back

- The numbers of steps that failed, the part of window 1 around them and a photo of the watch.
- The output of `RNS`, `RADIO`, `RING` from K1.
- How Sideband displayed the telemetry in H1. If it does not show every item, a screenshot is better.
- Anything on the watch that feels awkward (cut-off text, small buttons, long waits), even if the step formally passed.
