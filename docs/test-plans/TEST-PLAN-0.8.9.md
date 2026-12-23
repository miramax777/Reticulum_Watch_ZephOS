# Test plan: Reticulim Watch 0.8.9

> Note: the watch app now lives at the repo root, so the `cd watch` / `cd ..` steps were dropped; run `npm run preview:app` from the repo root.

Only the watch changes; the firmware is untouched. What is checked: the exit question in every mode. A swipe right on the home screen and the top button no longer throw you out of the app immediately.

Windows:
- **window 1**: node console;
- **window 3**: helper commands.

`rnsd` and Sideband are not needed for this test. The directory is the project root. Stop programs only with **Ctrl+C**.

## A. Preparation

**A1.** The node is connected to the Mac. **Window 1:** `bash firmware/t114-console.sh`.

## B. Installation

**B1.** If the app is open on the watch in checking mode, leave it with «Выйти» (Exit). **Phone:** Bluetooth on. **Window 3:** `npm run preview:app`, QR in Zepp, install, **phone:** Bluetooth off.

**B2. Watch:** fully restart the watch: hold the lower button for 5 s → «Перезапуск» (Restart). Open Reticulim Watch → «Сопряжение» (Pairing) → «Найти» (Find) → «RNode Reticulim». Wait for «На связи» (Online) in the header.

The install wiped the settings, so the mode is now «Всегда на связи» (Always connected). Check: gear → «Автономность» (Autonomy), «• Всегда на связи» is marked. Return to the home screen with a swipe right.

## C. «Всегда на связи»

**C1. Watch:** on the home screen swipe right. Expected:
- the question «Выйти из Reticulim Watch? Сообщения подождут на ноде: часы заберут их при следующем входе.» (Exit Reticulim Watch? Messages will wait on the node: the watch will pick them up on the next login.);
- buttons «Выйти» (Exit) and «Отмена» (Cancel); there is **no** «Оставить в фоне» (Keep in background) button;
- **window 1:** no `# BLE DISCONNECTED`.

**C2.** Tap «Отмена». Expected: the home screen, «На связи».

**C3.** Swipe right again → the question. On the question swipe right once more. Expected: the home screen, the app did not close.

**C4.** Gear → «Настройки» (Settings). Press the watch's top button. Expected: the same question. Press the top button again. Expected: the question stays on screen. Tap «Отмена». Expected: «Настройки» again, not the home screen.

**C5.** In «Настройки» open «Язык: Русский» (Language: Russian) and swipe right. Expected: an ordinary step back to «Настройки», with no question. Another swipe right: the home screen, also with no question.

**C6.** Swipe right → «Выйти». Expected:
- **window 1:** `# BLE DISCONNECTED`;
- **watch:** the watch face.

Open the app again. Expected: «Подключение к ноде...» (Connecting to node...) → «На связи».

## D. «Экономный» (Economy)

**D1. Watch:** gear → «Автономность» → «Экономный». Return to the home screen, swipe right. Expected: the same question with «Выйти» / «Отмена», without «Оставить в фоне». Tap «Отмена».

**D2.** Press the top button → the question → «Выйти». Expected: **window 1:** `# BLE DISCONNECTED`, **watch:** the watch face.

## E. «Проверка по расписанию» (Scheduled check)

**E1. Watch:** open the app, «Автономность» → «Проверка по расписанию». Home screen, swipe right. Expected: as in 0.8.8: «Проверки по расписанию остановятся…» (Scheduled checks will stop…), three buttons «Выйти», «Оставить в фоне», «Отмена». Tap «Отмена».

**E2.** Set «Автономность» back to «Всегда на связи».

## Wrap-up

1. **Window 1:** Ctrl+] (exit the node console).

## What to send back

- Whether the app was ever exited without a question (C1–C5, D1).
- Whether «Отмена» returns to where the question was asked (C4).
- The window 1 log for C6 and D2.
