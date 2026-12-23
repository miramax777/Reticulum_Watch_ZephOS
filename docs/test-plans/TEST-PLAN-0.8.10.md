# Test plan: Reticulim Watch 0.8.10

> Note: the watch app now lives at the repo root, so the `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

Only the watch changes; the firmware is untouched. What is checked: a message that arrives just before the watch turns the screen off can be read. The screen stays on for another 15 s instead of going dark right after the card.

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

**A2.** Only the node is connected to the Mac. **Window 1:** `bash firmware/t114-console.sh`.

**A3.** Connect A7BB. **Window 3:** `ls /dev/cu.usbmodem*`: the new port is A7BB. **Window 2:**
```
.venv-rnode/bin/python firmware/host/sideband_rnsd.py --port /dev/cu.usbmodem<A7BB port>
```
Wait for `Started rnsd`, then start Sideband.

## B. Installation

**B1.** If the app is open on the watch in checking mode, leave it with «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR in Zepp, install, **phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the lower button for 5 s → «Перезапуск» (Restart). Open Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Wait for «На связи» (Online).

**B3.** From **Sideband** send the node (`6f447b7c1e8c27fd259e5ed03a848add`) the text `привет` (hello). **Watch:** open this chat and set the alias `Mac`.

## C. Checking mode

**C1. Watch:** gear → «Автономность» (Autonomy):
- «Проверка по расписанию» (Scheduled check);
- «Проверять каждые: 1 мин» (Check every: 1 min);
- «Звук при сообщении: щелчок» (Sound on message: click);
- «Вид окна: на весь экран» (Window style: full screen).

Return to the home screen.

**C2. Find the watch screen timeout.** Touch the screen one last time and, without moving your hand, count the seconds until the screen turns off by itself. Write this number down: it is **T** from here on. The app will then go to the watch face: that is intended.

**C3. Watch:** open Reticulim Watch, wait for «На связи». **Sideband:** type `перед сном` (before bed) but do not send it.

**C4.** Touch the watch screen one last time. After **T − 3** seconds press Send in **Sideband**. Do not move the watch hand. Expected:
- **window 1:** `# LXMF IN … stored`, then `# BLE COMMAND`;
- **watch:** the card `перед сном`, a click, vibration, and the screen does **not** go dark;
- the card stays for 10 s, then the home screen with a badge "1" next to `Mac`;
- the screen turns off by itself no sooner than 15 s after the card appeared;
- then **window 1:** `# BLE DISCONNECTED`, the watch is on the watch face.

Time it and report how many seconds the screen stayed on after the card appeared.

**C5. Palm.** Open the app, wait for «На связи». From **Sideband** send `ладонь` (palm). As soon as the card appears, cover the watch with your palm. Expected:
- the screen turns off immediately;
- **window 1:** `# BLE DISCONNECTED`;
- raise your hand: the watch face, not the app.

**C6. Touches.** Open the app, send `касания` (touches) from **Sideband**. After the card, open the `Mac` chat and scroll it for 30–40 s. Expected: while you touch the screen, it does not go dark. Stop touching: the screen turns off after about **T**, but no sooner than 15 s after the card.

## D. Economy mode

**D1. Watch:** «Автономность» → «Экономный» (Economy). Home screen.

**D2.** Repeat C4 with the text `экономный` (economy). Expected: the same. The card, a click, the screen stays on for at least 15 s after the card. When the screen turns off, **window 1:** `# BLE DISCONNECTED`.

## E. «Всегда на связи» (Always connected)

**E1. Watch:** open the app, «Автономность» → «Всегда на связи». From **Sideband** send `всегда` (always). Expected: as before: the card, the screen does not go dark at all, the connection stays.

## F. Regression

**F1. Window 1.**
```
RNS
RADIO
RING
```
Expected: `RUNNING`, `tx_fail=0`, `flash_errors=0`.

## Wrap-up

1. **Watch:** in «Автономность» pick the mode you will use the app in.
2. **Sideband:** close.
3. **Window 2:** Ctrl+C.
4. **Window 1:** Ctrl+] (exit the node console).
5. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
   ```
   Expected: empty.

## What to send back

- The window 1 log.
- **T** from C2 and how many seconds the screen stayed on after the card in C4 and D2.
- Whether the screen went dark immediately from the palm (C5).
- Whether the screen went dark while you were scrolling the chat (C6).
