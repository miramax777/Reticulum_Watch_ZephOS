# Test plan: Reticulim Watch 0.12.1 (fixes after 0.12.0)

Note: the watch app now lives at the repo root (`~/IdeaProjects/Reticulum_Watch_ZephOS`), so `cd watch && npm run preview:app` became `npm run preview:app`.

What we check:
1. **Too short a hold.** Instead of the red «Ошибка: empty file» (Error: empty file), the chat strip shows «Слишком коротко — держите дольше» (Too short — hold longer), in the app's language. A voice message shorter than 1 s is not sent.
2. **The watch volume in the log.** When a recording plays, the log records the volume the watch itself reports.

The node firmware stays as it is: the December 22 firmware (voice messages in chats). You need the node and the watch. A7BB, `rnsd` and Sideband are not needed.

Window 3 — Terminal on the Mac, in the app folder:
```
cd ~/IdeaProjects/Reticulum_Watch_ZephOS
```

## A. Installation

**A1.** If the app is open in scheduled-check mode, leave it with «Выйти» (Exit).
- **Phone:** Bluetooth on.
- **Window 3:** `npm run preview:app`, QR in Zepp, install.
- **Phone:** Bluetooth off.

**A2. Watch:** full restart (hold the lower button 5 s → «Перезапуск» (Restart)), open Reticulim Watch, wait for «На связи» (Online). If the install wiped the node (the main screen says «Нет ноды», No node): gear → «Сопряжение устройств» (Device pairing) → «Найти» (Search) → «RNode Reticulim»; there will be no comparison code, the pairing stayed on the watch.

The install wipes the chats on the watch. If there are none, open a contact via the people icon → «Контакты» (Contacts) and its chat from there.

## B. Too short

**B1. Watch:** in a chat, hold «Ответить» (Reply) for about one second and let go right after the vibration.
Expected: the strip at the bottom shows «Слишком коротко — держите дольше» (Too short — hold longer) for a couple of seconds, then «Ответить» again. No red error screen, no voice message in the chat.

**B2.** Repeat, holding for about one and a half seconds. Expected: the same.

**B3.** Hold and speak for 3–4 seconds. Expected: the voice review screen, as in 0.12.0.

## C. Volume

**C1. Watch:** on the review screen tap «Прослушать» (Listen) and listen to the end.

**C2. Watch:** gear → «Журнал» (Log). Find the entry «Голос: громкость часов N %» (Voice: watch volume N %) and write down the number.

**C3. Watch:** go back and tap «Отмена» (Cancel) on the review screen (or «Отправить» (Send) if you like).

## What to send

- B1–B3: what the strip showed and whether the review screen appeared.
- C2: the number from «Голос: громкость часов N %».
