# Test plan: Reticulim Watch 0.9.1 (supplement to 0.9.0)

> Note: the watch app now lives at the repo root, so the `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

Only the watch changes; the firmware is the same as in `TEST-PLAN-0.9.0.md`.
- **If 0.9.0 has not been tested yet:** install 0.9.1 right away (step A1), go through `TEST-PLAN-0.9.0.md` from step C2, then this plan from step B.
- **If 0.9.0 has already been tested:** this plan alone is enough.

What must be running:
- **window 1**: node console (`bash firmware/t114-console.sh`);
- **window 2**: `rnsd` with A7BB;
- Sideband on the Mac with "Fixed Location", as in D1 of the 0.9.0 plan;
- **window 3**: for the installation.

## A. Installation

**A1.** If the app is open on the watch in checking mode, leave it with «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR in Zepp, install. **Phone:** Bluetooth off.

**A2. Watch:** fully restart the watch: hold the lower button for 5 s → «Перезапуск» (Restart). Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Wait for «На связи» (Online).

**A3.** From **Sideband** send `привет` (hello). **Watch:** open the chat, set the alias `Mac`. **Sideband:** "Telemetry" → "Send Now": `Mac` gets a position.

## B. Watch GPS switch

**B1. Watch:** gear → «Моя позиция» (My position) → «GPS часов» (Watch GPS). Expected: the warning says the app turns the watch GPS on by itself only on «Где» (Where) and «Радар» (Radar).

**B2. Watch:** `Mac` chat → the position button (`◎ …`). Expected:
- `Нет своей позиции: GPS часов ищет спутники` (No own position: the watch GPS is searching for satellites), or already a distance if there is a fix;
- the button «Выключить GPS часов» (Turn watch GPS off).

**B3.** Tap «Выключить GPS часов». Expected:
- `Нет своей позиции: GPS часов выключен` (No own position: the watch GPS is off);
- the button «Включить GPS часов» (Turn watch GPS on).

**B4.** «Радар», swipe back, leave the chat and enter «Где» again. Expected: the watch GPS is still off, the button «Включить GPS часов».

**B5.** Tap «Включить GPS часов». Expected: satellite search again, then the distance and the arrow.

**B6.** Restore the source: «Моя позиция» → «GPS ноды» (Node GPS) (when the node has a fix).

## C. Long press on a chat

**C1. Watch:** on the home screen press the `Mac` row and hold your finger still for about a second. Expected:
- the question `Очистить историю переписки с Mac?` (Clear the chat history with Mac?) opened;
- below it `Сообщений на часах: N. Они удалятся только с часов; …` (Messages on the watch: N. They will be deleted from the watch only; …);
- buttons «Очистить» (Clear) and «Отмена» (Cancel).

**C2.** Tap «Отмена». Expected: the home screen, the `Mac` chat with its previous messages.

**C3.** Swipe your finger across the `Mac` row, scrolling the list. Expected: the question does not appear, the chat does not open.

**C4.** An ordinary short tap on `Mac`. Expected: the chat opens, as before. Go back.

**C5.** Long press on `Mac` again → «Очистить». Expected:
- the home screen, `Mac` is in place, without the last message;
- in the chat `Сообщений пока нет` (No messages yet);
- the position button in the chat is still there.

**C6.** From **Sideband** send `после очистки` (after clearing). Expected: the message arrives in the empty `Mac` chat with a card, as usual.

## Wrap-up

1. **Sideband:** close.
2. **Window 2:** Ctrl+C.
3. **Window 1:** Ctrl+] (exit the node console).
4. **Only after that, window 3:**
   ```
   ps aux | grep -E "rnsd|[Ss]ideband|lora_peer" | grep -v grep
   ```
   Expected: empty.

## What to send back

- Whether the long-press duration (about 0.6 s) is comfortable and whether there was a light vibration with it.
- Whether the question ever fired while scrolling (C3).
- B3–B5: whether the watch GPS turns off and stays off.
