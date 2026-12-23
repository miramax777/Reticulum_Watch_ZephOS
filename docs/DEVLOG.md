# Reticulim Watch: development journal

The version-by-version journal of the watch app, newest at the end: what was built, why, how it was tested and what was found. Translated from Russian on 23 Dec 2026. References to `firmware/...` point to the [node firmware repository](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114); `watch/...` paths are the root of this repository (until 23 Dec 2026 both lived in one folder).

## Reticulim 0.4.0 user app (24 Nov 2026)

The `watch` directory holds two apps. **Reticulim** (appId 1198683, `page/index.js`; the diagnostic Reticulum Client 0.2.3 used to live here) is the app for the user. **Reticulum Client GATT** (appId 1198684, `gatt/`) stays unchanged as a diagnostic tool for testing the firmware and stability. Installing from the Mac, in the `watch` directory: `npm run preview:app`, then the QR code via Zepp developer mode. The diagnostic app is installed as before, with `npm run preview:gatt`.

All screens live on a single page, so the Bluetooth connection survives moving between the main screen and the menu. Going back is a swipe right, the «Назад» (Back) button or the Back key; on the main screen a swipe right exits the app.

- **Main screen.** The Reticulim title, the gear in the top right corner (opens the settings) and the node status line: not paired, offline, connecting…, secured. Below it, a console of the last six lines: app events, connection events and node messages, with the time. Records are stored as a key plus arguments and, when the language changes, are shown in the new language. The bottom button: «Сопряжение» (Pair) if there is no node; «Подключить» (Connect), «Отмена» (Cancel) or «Отключить» (Disconnect) if a node is saved. On start the app connects to the saved node by itself: it scans for its address for up to 15 s and connects without `mstPair`.
- **Settings → Language.** Русский, українська, English, Deutsch. After a choice the menu returns to the settings, already in the chosen language. The app language does not depend on the watch language; the default is Russian.
- **Settings → Device pairing.** The hint «Перед первым сопряжением полностью перезагрузите часы» (Fully restart the watch before the first pairing) (a Bip 6 requirement, see `firmware/README.md`), the saved node, the «Найти» (Search) and «Забыть ноду» (Forget node) buttons. The search shows nodes (name starting with «RNode» or the NUS UUID) with RSSI and address, three per page. Tapping a node: connect; for a new node, `mstPair` and the code comparison screen. The user compares the code on the watch with the code in the node console, confirms on the watch, presses USER on the node and then «Готово» (Done). After that the NUS profile is built and the TX subscription is enabled. The subscription requires level 4 on the node, so its success is what confirms the pairing: the SMP result is not available to the app. Then the node is saved and the KISS DETECT link check is sent; the DETECT_RESP reply gives «Нода ответила: связь работает» (Node answered: link works). If no code appeared and the node is already paired, «Готово» also leads to the subscription.
- **Settings → Skins.** Green (as in the diagnostic app), red and yellow. The gear is drawn from circles, without an image, and changes color together with the skin.

The settings (language, skin, saved node) are stored in `reticulim-settings.json` via `@zos/fs`. Corrupted fields are replaced with defaults one by one. As in the diagnostic app, the screen does not go off while the app is open, so that the connection does not close; this drains the battery and will be revisited.

Code: `lib/app-page.js` — screens; `lib/link.mjs` — `NodeLink`, a state machine (idle, scanning, found, connecting, confirm, securing, online, failed) on top of the proven `NusProbe`; `lib/i18n.mjs` — strings in four languages; `lib/settings.mjs` — skins and settings parsing. `NusProbe` gained `onData(payload)` for received notifications and `send(bytes)` for writes to RX (`writeDetect` now calls it; the diagnostic app's behavior is unchanged). Tests: `npm test` (31 checks, including `test/app-page.test.mjs`: the gear, language and skin change, the back gesture, pairing, saving the node and auto-connect on the next start). In the agent sandbox `zeus build` does not run (no `sharp` module for linux-arm64); building and installing happen on the Mac. Node messages other than the DETECT reply are shown in the console as ASCII text or hex.

**Protocol v0 (25 Nov 2026).** Over NUS the node executes the same commands as in the USB console (`firmware/README.md`, section "Protocol v0"). `NodeLink.request(line)` splits the line into 20-byte writes and sends them one after another, each after the previous write is confirmed. Replies are assembled from notifications up to `\n` and arrive as `evData` events. The `INFO` reply is parsed separately: an `evInfo` event and a `link.info` field with the identity and delivery addresses. After connecting, the app sends DETECT and `INFO` by itself; the node's LXMF address is visible on the pairing screen and in the console. There are no buttons for other commands yet.

**Reticulim 0.5.0 (25 Nov 2026, step 3c).** After `INFO` the app sends two more commands.
- **`TIME <секунды Unix>`.** This is the watch time (`Date.now()`): the node has no clock of its own, but Reticulum and LXMF timestamps need one. The `TIME OK …` reply gives the line «Часы ноды выставлены» (Node clock set).
- **`INBOX`.** The reply is «Сообщений на ноде: N» (Messages on the node: N). If N > 0, the app requests `READ` and shows the oldest message: «Сообщение от <первые 8 знаков адреса отправителя>: <текст>» (Message from <first 8 characters of the sender address>: <text>).

The text arrives in hex: the protocol is ASCII lines, while messages are UTF-8. It is decoded by `utf8()` in `link.mjs`. Deletion (`DONE`) and a message list are not there yet; that is step 3d. Tests: `npm test`, 32 checks.

**Reticulim 0.5.1 (14 Dec 2026).** The newest message is shown instead of the oldest. In 0.5.0 the watch asked for `READ` without an id, and for that the node returns the oldest one (the inbox is kept until `DONE`), so in the 14 Dec check, after the second message the watch showed the first one again. Now with N > 1 the app asks for `LIST <N−1>` (the node lists ids in order of arrival; skipping N−1 leaves the last one) and then `READ <id>`. With a single message it is still `READ`. If a message was deleted between `INBOX` and `LIST` and the list came back empty, the app asks `LIST` again with a smaller skip. The watch does not learn about a new message by itself while the connection is open, only on the next connection; that and the message list go into the watch menu. Tests: `npm test`, 32 checks (`link.test.mjs` gained three messages and an empty list).

Verified on the watch on 14 Dec: `INBOX 2` → `LIST 1` → `READ <id последнего>`, the message «последнее сообщение» was shown. After installing 0.5.1 the app did not remember the node, and it had to be chosen again via «Сопряжение» (Pair). There was no code on either the watch or the node: the node console has no `# BLE COMPARE` line, straight `SEC_UPDATE level=4`. That is how it should be. The saved node lives in the app settings file (`reticulim-settings.json`), while the Bluetooth bond (the L4 keys) lives in the watch system and in the node flash. Installing via `preview:app` apparently erases the app file but leaves the bond alone, so the connection restored encryption with the old key, without Numeric Comparison. A new code will appear only with a new bond: after deleting the bond on the watch or on the node (and then a full restart of the watch is needed before pairing).

**Reticulim 0.6.0 (14 Dec 2026): settings menu, remote node, contacts, custom keyboard.** Not yet verified on the watch.
- **Settings is a scrolling list.** Remote node, Contacts, Language, Device pairing, Skins, Back. Screens with rows (`settings`, `node`, `pick`, `apply`, `contacts`, `contact`) are drawn past the bottom edge of the screen, and the page itself scrolls (Zepp OS scrolls the page if widgets extend beyond the screen). On switching to a screen: `scrollTo({ y: 0 })` from `@zos/page`.
- **Remote node** (`lib/nodeconfig.mjs`). On entry the watch asks for `CONFIG` and `NAME`. Rows:
  - name — keyboard;
  - frequency (the usual EU868 channels with the sub-band rule), bandwidth, SF, CR — picked from a list;
  - TX power (−9…22 dBm), airtime limit (0.1…100 %, in steps), LED brightness (0…100 %, step 5) — horizontal sliders: tap or drag along the track, and −/+ buttons;
  - silent mode and GPS — switches;
  - the EU rule for the selected channel and the node battery.
  Changed values are marked «•». A value above the sub-band rule is red. While a slider is being dragged, the page does not scroll (`setScrollLock`) and a swipe right does not go back.
- **Apply.** A screen with a "before → after" list, warnings (outside the EU band, airtime or power above the rule, changing frequency/bandwidth/SF/CR breaks the LoRa link with peers that have other settings) and a «Отправить» (Send) button. A single `SET` command goes out with the changed keys, then `NAME hex:<UTF-8>` if the name changed. The `CONFIG`/`NAME` reply becomes the new state; a refusal from the node is shown in its own words.
- **Command replies.** `NodeLink.request(line, onReply)`: the node answers each line with exactly one line and in order, so replies are handed out in the order of sending. If the link drops, the waiting callers get `null`. No reply for 10 s gives «нет ответа» (no answer).
- **Contacts** (`lib/contacts.mjs`). Aliases are stored on the watch (`settings.contacts`, up to 64, up to 32 characters). The node hands out its contacts with the `CONTACTS` and `CONTACT <hash>` commands (the first 13). The list: first the contacts with aliases, alphabetically, then the node's other contacts. The card: alias, name from the announce, address on two lines, when the node heard it. «Задать псевдоним» (Set alias), «Удалить псевдоним» (Delete alias). «Добавить» (Add): the address with the HEX keyboard (32 characters), then the alias. Note: installing a new version via `preview:app` erases the settings file together with the aliases.
- **Keyboard** (`lib/keyboard.mjs`). Like on a push-button phone: 12 large keys (110×56); pressing the same key again within 1 s changes the letter, another key or a pause commits it. A hint row shows the key's cycle (`м [н] о п 5`). Layouts РУС (`2 абвг`, `3 деёжз` … `9 ьэюя`, `1 .,!?-:`, `0` — space), ENG, 123; the shift key: lowercase → one capital → all caps; `←` deletes. For the address, 16 keys `0`–`f`. The text limit is in UTF-8 bytes (node name 32 bytes, as on the node). A swipe right cancels.
- **Why a custom keyboard.** The Zepp system keyboard (`createKeyboard`, API 4.0) on the Bip 6 only knows Latin script (EN/FR/DE/IT/PT/ES); voice input works only in some regions, in the Zepp Flow languages (English, French, German, Italian, Spanish, Japanese, Korean, Portuguese) and with the phone connected.
- Tests: `npm test`, 44 checks; new `test/keyboard.test.mjs`, `test/nodeconfig.test.mjs`, `test/contacts.test.mjs`, `test/app-menu.test.mjs` (the whole path on the simulated watch: settings → node → slider, list, switch → «Применить» (Apply) → `SET sf=9 txp=15 silent=1` → the name «Нода» typed with multi-tap → `NAME hex:d09dd0bed0b4d0b0` → node contacts → alias → new contact by address → deletion → no link).

**Reticulim 0.7.0 (15 Dec 2026): feed, chats, GPS, telemetry, journal.** Needs the firmware of 15 Dec (commands `EVENTS`, `HEARD`, `TEL`). Not yet verified on the watch.
- **The node is only a receive buffer.** After connecting, the watch sends `INFO`, `TIME`, `EVENTS ON`, then takes everything from the node's inbox: `LIST` → `READ <id>` (a long message is read to the end with `PART`) → stores it in the chat on the watch → `DONE <id>` (the node erases the record) → `LIST` again, until the list is empty. The same happens on a `!MSG` event while the link is open. Module `lib/sync.mjs` (`NodeSync`), store `lib/chats.mjs` (`ChatStore`).
- **Where the chats are kept.** App files: `reticulim-chats.json` (unread counts, the last message of each chat, sends awaiting delivery) and one `chat-<адрес>.json` per chat, up to 200 messages (old ones drop out), up to 4096 characters per message. Reinstalling via `preview:app` erases them together with the settings. Later: a copy on the node's external flash and export to the phone.
- **Node events.** Lines starting with `!` answer no command: `!MSG <id> <отправитель>`, `!HEARD <адрес>`, `!DLV <id>`, `!GPS off|search|fix`. The node sends them only over a link that asked for `EVENTS ON` (old versions would have taken them for answers). `NodeLink` passes them to `onNodeEvent`; they do not touch the answer queue.
- **Main screen.** The title, an orange dot if there are unread messages from trusted contacts, a "person" icon (contacts) and the gear. Below: the node status line, the «Рядом» (Nearby) feed and the connect button. The feed shows first those who wrote and are unread (dot: orange for trusted, grey for unknown), then the announces the node heard (`HEARD`), newest on top: name, «N мин назад · хопов: K» (N min ago · hops: K). A tap opens the chat. The console moved to «Настройки → Журнал» (Settings → Journal).
- **Trusted** means a contact with an alias on the watch. An unknown contact's card has «Задать псевдоним» (Set alias): after that the contact is trusted.
- **Chat.** Messages as bubbles (own ones on the right in the skin colour, with the time and the state: queued → delivered / not delivered), newest at the bottom, the page opens at the end. The last 30 are shown, «Ранее (N)» (Earlier (N)) shows more. A long message is cut at 12 lines in its bubble; a tap on the last line «Показать всё…» (Show all…) expands it in full. Buttons «Ответить» (Reply) (keyboard, up to 192 bytes UTF-8 → `PUT <id> <адрес> <hex>`), «Карточка контакта» (Contact card), «Назад» (Back). A tap on the title also opens the card. `!DLV` marks the delivery; at the next connection the open sends are checked with `GET <id>`.
- **GPS icon in a trusted contact's chat** (top right): grey: off, blue: searching for satellites, green: has a position. A tap opens the GPS menu. If the GPS is off, a warning comes first: a draw of ~30 mA (almost three times as much), a search of up to 10 minutes, the position is personal data. «Включить GPS» (Switch GPS on) → `SET gps=1`; a swipe right or «Отмена» (Cancel): nothing changes. In the menu: the state, visible satellites and signal, satellites in the solution (while the menu is open, the watch asks `GPS` every 5 s), «Отправить позицию» (Send position) (only with a fix) → confirmation → `SENDLOC <адрес>`, «Выключить GPS» (Switch GPS off). The same warning appears when switching the GPS on in «Удалённая нода» (Remote node) (there only the draft changes until «Применить» (Apply)).
- **Settings → Telemetry** (kept on the node, command `TEL`). Position precision (exact / ~100 m / ~1 km), altitude, speed, course, battery, board temperature, signal (the RSSI/SNR with which the node hears the recipient), status (text up to 32 bytes), node state (memory, ring). Each tap is one `TEL ключ=значение`, the node's answer is the new state; a refusal is shown in the node's words.
- **Settings → Journal**: the former console of the main screen, the last 40 entries.
- **Contacts** open both from the gear and from the icon on the main screen (a swipe returns to where you came from). A tap on a contact opens the chat; the card is opened with a button in the chat. The list now also contains chats with those who are neither among the aliases nor among the node's contacts.
- Tests: `npm test`, 52 checks; new `test/sync.test.mjs`, `test/chats.test.mjs`, `test/app-chat.test.mjs` (the whole path on the watch simulation against a node script: connect → two messages from the inbox → feed with orange and grey dots → chat → reply «Да» → `!DLV` → GPS: warning, cancel by swipe, switch on, search, fix, send position, `ERR NOFIX`, switch off → `!HEARD` → long message via `PART` → unknown contact: «Ранее (5)» (Earlier (5)), alias → contacts → telemetry → journal → GPS in the node settings → restart without the node, chats from files).

**Verified on the watch on 15 Dec** (test plan `TEST-PLAN-0.7.0.md`): fetching the inbox, the dots, reply and delivery, GPS from the chat, one-time position, telemetry, offline inbox, restart. The user's remarks went into 0.8.0.

**Reticulim Watch 0.8.0 (16 Dec 2026).** Needs the firmware of 16 Dec for the beacon (`BEACON`) and the position text (`SENDLOC … hex:`); with older firmware the beacon is simply not shown. Not yet verified on the watch.
- **The header stays put.** The rows of a screen scroll inside a `VIEW_CONTAINER` (API 2.0) under the header, and the page itself no longer scrolls. The peer's name and the GPS icon in the chat are always visible. This also removed the bug of 15 Dec: after a sloppy swipe back, the content of the main screen stayed shifted up, and only leaving the app helped.
- **Main screen** (decision of 15 Dec): title «Reticulim Watch». Without a link the letter R is red, while connecting it is yellow, when connected the whole caption is green in any skin. The orange dot for unread messages from trusted contacts sits on the contacts icon. Below is the list of trusted contacts: first those with unread messages, then by the last message («5 мин назад · Вы: да» (5 min ago · You: да)), an orange dot means unread. Under them, unknown contacts who wrote and are not read yet (grey dot). The main screen no longer has a connect button.
- **The node link is in the settings:** the first row is the state, below it «Подключить» (Connect), «Отмена» (Cancel) or «Отключить» (Disconnect). In «Сопряжение устройств» (Device pairing), after pairing, the button is «Назад» (Back) (to the settings) instead of «На главный» (Main screen).
- **Contacts:** at the end, a «Рядом» (Nearby) section: the announces the node heard (the former feed of the main screen).
- **Chat:** a long message expands with «Показать всё…» (Show all…) and collapses with «Свернуть» (Collapse). A new message in an open chat scrolls it down.
- **GPS menu in a trusted contact's chat:** «Разовая передача телеметрии» (Send telemetry once) (formerly «Отправить позицию» (Send position)). It goes out with the text «📍 Позиция» (📍 Position): Sideband shows it as a normal message, not only as a point on the map. A button «Активировать GPS маяк» (Start GPS beacon) / «Остановить маяк» (Stop beacon) for this peer and «GPS маяк · Настройки» (GPS beacon · Settings).
- **Settings → GPS beacon:** recipients (a tap removes one), interval (a list with the number of recipients the airtime allows at each interval; the node may refuse: «Эфира хватит только на N получателей» (The airtime allows only N recipients)), «Не слать, пока стою» (Pause while not moving), the last pulse, the time to the next one, the airtime of one send, «Отправить сейчас» (Send now), «Выключить маяк для всех» (Stop the beacon for all); while the screen is open, the state refreshes every 5 s. The beacon runs on the node: the position goes out even when the app is closed.
- **Settings → Interface size:** normal, large (×1.25), extra large (×1.5). The height of rows and buttons, the font and the keyboard keys grow; lists and the keyboard scroll. The header and the pairing screen do not change. With a large font, long button captions are cut off.
- **Settings → Battery mode:**
  - «Всегда на связи» (Always online) (as before): the screen does not go off;
  - «Экономный» (Economy): the screen goes off as usual, and after 10 s the system closes the app; «Открывать снова после сна» (Reopen after sleep) (`setWakeUpRelaunch`) can be switched on;
  - «Проверка по расписанию» (Scheduled check) (experiment): the system alarm `@zos/alarm` opens the app every 1/5/10/15/30 min. It turns the screen off, takes the inbox from the node within ≤9 s, shows a system notification (`@zos/notification`) on new messages and exits.

  Real background work is impossible: the Zepp OS background service (App Service) cannot call the `mst*` functions that carry the link to the node, and has no timers.
- **New message while the app is open:** vibration (`Vibrator`, notification scene) and a popup over the header for 5 s: the name and the start of the text, a tap opens the chat. Both are switched on and off in «Автономность» (Battery mode).
- «Температура платы» (Board temperature) in the telemetry is now «Температура ноды» (Node temperature). In `app.json` the name is «Reticulim Watch», version 0.8.0 (code 11), permissions `device:os.alarm` and `device:os.notification`.
- **Not verified on the device:**
  - the direction of `pos_y` of a `VIEW_CONTAINER` when the chat scrolls down;
  - the width of the letter R (`getTextLayout`);
  - sliders in a scrolling container (the container's scrolling cannot be locked);
  - launch by the alarm while the screen is off.
- Tests: `npm test`, 52 checks; `test/app-chat.test.mjs` rewritten for 0.8.0 (main screen, vibration and popup, beacon with an airtime refusal, battery modes with the alarm, size, scheduled check with a notification and exit). The watch simulation has a `VIEW_CONTAINER`.

**Verified on the watch 16 Dec** (`TEST-PLAN-0.8.0.md`): fixed header, new main screen, one-off position with text, beacon from the chat and from settings, Economy mode and the scheduled check (the app opened once a minute and fetched the messages). The user's remarks went into 0.8.1.

**Reticulim Watch 0.8.1 (16 Dec 2026).** Not yet verified on the watch.
- **Chat: the «Ответить» (Reply) strip at the bottom** (skin colour, full width, 46 px). A tap opens the reply keyboard right away. Three dots on the right of the strip or dragging the strip up open the «Ответить / Карточка контакта / Назад» (Reply / Contact card / Back) panel; it is a separate `VIEW_CONTAINER` layer, `z_index` 2. A swipe right closes the panel first. The message list ends above the strip; there are no more buttons at the end of the conversation. Offline, the strip shows «Нет связи» (Not connected); the panel opens anyway.
- **The name in the chat header is no longer tappable:** before, scrolling with a finger often landed in the contact card. The GPS icon works as before.
- **Long message:** instead of the «Показать всё…» (Show all…) / «Свернуть» (Collapse) lines, a green corner at the bottom right of the bubble. Tap area 84×56; a tap expands and collapses. A collapsed message ends with an ellipsis on the twelfth line.
- **GPS menu in the chat:** only «Разовая передача телеметрии» (Send telemetry once), «Активировать / Остановить маяк» (Start / Stop beacon) and «Выключить GPS» (Switch GPS off). Beacon settings are only in the general settings.
- **Beacon in settings:**
  - a line «Маяк занимает N % лимита эфира» (The beacon takes N % of the airtime limit);
  - colour: normal up to 3/4 of its half of the airtime, orange «почти предел» (near the limit), red if there are more recipients than the airtime allows («каждый раз уходит N, по очереди» (N of them each time, in turn));
  - in the interval list, the intervals at which the already added recipients will not fit are marked red.
- **«Удалённая нода» (Remote node) → «Применить» (Apply):** if the new SF, bandwidth, CR or `air` cannot fit the beacon recipients, a warning appears. The watch computes it the same way as the node (`nodeconfig.mjs`, checked against the node's replies: 469 ms, `caps=1,3,8,…` at 3 %).
- **New message:** the popup is now a large card on top of everything (its own layer): name 28 px, up to three lines of text 24 px, «Нажмите, чтобы открыть» (Tap to open), 6 s; a swipe closes it. Added to «Автономности» (Battery mode):
  - «Вид окна: крупное / системное» (Popup style: large / system). System is the watch notification (`@zos/notification`, the permission is requested when it is chosen); our own vibration is then not switched on, the system vibrates;
  - «Звук при сообщении» (Sound on a message): a 45 ms click (`assets/bip6/click.mp3`, `@zos/media`), played as a test when switched on.
- **Long button captions** at the large and extra-large size scroll slowly (`text_style.NONE` on TEXT) instead of being cut off.
- **Scheduled check:**
  - the screen is black during the check (almost no drain on AMOLED) and is switched off immediately, after 0.4 and after 1.5 s;
  - after the check the watch goes to the watch face (`home()`), not to the app list;
  - the new-message notification is posted by a separate one-shot App Service (`app-service/notify.js`) a second later, already on the watch face, so that the system shows it as a normal popup;
  - in the first version (0.8.0) the notification was created while the app was on screen, and the user did not see it.
- `app.json`: version 0.8.1 (code 12), `app-service/notify` in the modules.
- Tests: `npm test`, 52 checks. `app-chat.test.mjs`:
  - the strip, the panel and the drag;
  - the long-message corner;
  - beacon colours and the warning on «Применить» (Apply);
  - sound, the system popup with its permission;
  - the check with a black screen, the notification via the service and `home()`.

**Verified on the watch 19 Dec** (`TEST-PLAN-0.8.1.md`).

Works:
- the strip and the panel in the chat;
- the long-message corner;
- the beacon in settings and the warning on «Применить» (Apply);
- the system popup;
- the scheduled check (the notification arrived on the watch face).

Remarks:
- the UI is slow, up to a second per transition;
- the panel slides in with a delay, and a swipe down on it throws you out to the main screen;
- the corner is thin and hard to hit;
- our own click is silent;
- the system notification while the app is open is only an icon (the app icon was a console «>_»);
- after a check interrupted during connecting, the next launch did not connect by itself.

**Reticulim Watch 0.8.2 (19 Dec 2026).** Not yet verified on the watch.
- **Faster:**
  - after going to another screen there is no second redraw any more (before, the tap handler drew once more after `go()`);
  - moved and recoloured widgets, TEXT included, are changed in place (`setProperty(MORE)`) instead of being deleted and created again: when a long message expands, the rows below just shift;
  - a message is one TEXT with wrapping (`text_style.WRAP`, height from `getTextLayout`) instead of a widget per line;
  - line wraps are cached;
  - the chat shows the last 20 messages at once (was 30);
  - chat row keys are by message id.
- **The «Ответить» (Reply) strip** has no three dots, the label is centred. The panel opens with an upward drag (offline, also with a tap), is drawn separately without redrawing the chat, and slides in in 4 steps of 16 ms. A swipe down on the panel (from anywhere, buttons included) or a swipe right closes it.
- **Tap versus drag:** a button fires only if the finger moved no more than 18 px. A drag over a button is not a tap; that is what happened with «Назад» (Back) on a swipe down the panel.
- **The long-message corner** is a filled 52 px triangle with an arrow (down = expand, up = collapse). Images `corner-<скин>-<in|out>-<down|up>.png`, tap area 110×84.
- **New message: a full-screen card under the system header:**
  - «Reticulim Watch · только что» (Reticulim Watch · just now), name 32 px, up to five lines of text 28 px, buttons «Открыть» (Open) and «Закрыть» (Close);
  - stays for 10 s, a swipe closes it.

  «Вид окна: на весь экран / системное» (Popup style: full screen / system). System now has an «Открыть» (Open) button, which opens the chat itself (`page/index` with the parameter `chat:<адрес>`). While the app is open, the watch shows the system notification only as an icon at the bottom: that is how its system shows the notifications of an open app. With the system style our own click does not play: the system gives the sound.
- **New app icon:** a white cloud with «R» on green (instead of the console «>_»).
- **Click:** `click.mp3` is now MPEG-1 44.1 kHz 128 kbit/s, 0.18 s; the 0.8.1 file was MPEG-2 16 kHz, which the watch probably does not play. A player error is written to «Журнал» (Journal) («Звук не проигран: prepare / play / …» (Sound not played: prepare / play / …)); the test on switching on writes «Звук: громкость N» (Sound: volume N).
- **The link restores itself.** A lost or failed connection is retried after 2, 5, 10, 30 s, then once a minute. «Отключить» (Disconnect) (and «Отмена» (Cancel) while connecting) sets `manualOffline`: then the app does not connect by itself, neither now nor on later launches, until «Подключить» (Connect) is tapped. Scheduled checks do not connect under `manualOffline` either; there is a line about this in «Автономности» (Battery mode).
- **Scheduled check:**
  - **one-shot alarms, in a chain.** The next check is set by every check (at the very start, so that an interrupted check does not break the chain) and by leaving the app. While the app is open there is no alarm: a check cannot replace an open page. 0.8.0–0.8.1 had a repeating alarm;
  - the screen is switched off at 0, 0.3, 0.8, 1.5 and 2.5 s;
  - the «Открыть» (Open) button in the notification leads to the chat.
- **Assets** are built by `tools/make_assets.py` (Pillow, ffmpeg).
- **Tests:** `npm test`, 52 checks. Added:
  - drag and swipe down on the panel, drag over a button;
  - the lines of a single TEXT;
  - the full-screen card;
  - the «Открыть» (Open) button in notifications;
  - the alarm chain and a launch with `chat:<адрес>`;
  - a manual disconnect that survives a restart, and a retry 2 s after a drop.

**Verified on the watch 20 Dec** (`TEST-PLAN-0.8.2.md`).

Works:
- speed: "it's excellent now";
- the corner expands;
- the panel slides in fast;
- after a node Reset the link comes back by itself (red → yellow → green).

Does not work:
- the corner does not collapse the text;
- a swipe down on the panel almost always taps one of the buttons;
- scheduled check: a grey launch screen, the watch face after 2 s, the screen goes off, and only then the notification sound and vibration. The user wants the app's main screen with the card and the sound.

**Reticulim Watch 0.8.3 (20 Dec 2026).** Watch only, same firmware. Not yet verified on the watch.
- **The corner collapses.** On expanding, the corner image was created anew and lay on top of the tap zone, which was only moved in place. Now the tap zone also changes together with the state and is created after the image, i.e. it lies above it.
- **A tap is a press and a release on the same widget**, with the finger barely moving. A swipe down over the panel ended on a button that had not received the press, and its release fired. Now:
  - a release without a press on that widget does not count (once the watch has sent at least one press in that place of the screen — page, list, panel, card; if there are none there, everything works as before);
  - the finger leaving the button (`MOVE_OUT`) or a release more than 18 px from the press is not a tap; a release 36 px lower on the panel closes it;
  - the panel accepts taps only when it stands open: not while it slides in or out, and not for 350 ms after opening, while the finger that pulled it out is still on the screen;
  - a swipe down anywhere while the panel is open (the `GESTURE_DOWN` gesture) closes it.
- **Scheduled check — the way the user wanted.** The app opens with the main screen and keeps it on for a few seconds while it fetches messages. A new message is shown as a full-screen card, with vibration and a click; with several — the newest one and «ещё N новых» (N more new). After 10 s, if the watch has not been touched, the app returns to the watch face. With no new messages it returns at once. Any touch turns the check into a normal session: «Открыть» (Open) opens the chat, and the app stays. System notifications are no longer created during the check; the background service `app-service/notify` has been removed. The grey screen with the name and time at the start is the system's own launch screen; it cannot be removed.
- `app.json`: 0.8.3 (code 14), without `app-service`. Tests: `npm test`, 52 checks. Added:
  - the order of the corner widgets;
  - a release without a press and a press right after the panel opens do not count;
  - check: main screen, card, watch face after 10 s; without messages — at once; a touch keeps the app.

**Verified on the watch 21 Dec** (`TEST-PLAN-0.8.3.md`): the corner collapses, the panel is "almost perfect".

Remarks:
- the corner needs to be bigger;
- when scrolling the chat, the finger catches «Ответить» (Reply), and the keyboard opens;
- the click on our own card is silent, although it is enabled;
- after leaving the app with the button, the watch still woke up every minute, opened the app and returned to the watch face a second later — a vicious circle.

**Reticulim Watch 0.8.4 (21 Dec 2026).** Watch only, same firmware. Not yet verified on the watch.
- **Bigger corner:** a 76 px triangle instead of 52 (`tools/make_assets.py`), tap zone 160×120 — the whole lower right corner of the bubble. 26 px were added under the text of a long message so that the corner does not cover the last lines.
- **Scrolling the chat does not press «Ответить» (Reply).** The row container reports scrolling (`scroll_frame_func`, `scroll_complete_func`). During scrolling and for 450 ms after it, taps do not fire, neither on the strip nor on the buttons. The strip now also requires the press on itself: a scroll that ended on the strip is not a tap.
- **Sound: «выкл / щелчок / звук часов» (off / click / watch sound)** (instead of «вкл/выкл» (on/off)):
  - «звук часов» (watch sound), together with the card, posts a watch notification, and the sound and vibration come from the system (it always sounds, unlike our click);
  - «щелчок» (click) has a «Проверить щелчок» (Test the click) button and a status line right on the screen: «подготовка…» (preparing…), «играет, громкость N» (playing, volume N), «проигран» (played) or «не проигран: prepare / play / start / …» (not played: prepare / play / start / …);
  - the player is created anew for each click;
  - the old `sound: true` is read as «щелчок» (click).
- **Scheduled check and exit** (following the user's scenario):
  - having opened the app in this mode, you leave it, letting the screen go off by itself or covering the watch with your palm. The system closes the app 10 s after the screen went off, and this schedules the next check;
  - the check opens the main screen, fetches messages, shows a card if there are new ones, and **stays** on the main screen until the screen goes off by itself (0.8.3 went to the watch face after a second);
  - exiting of your own will — no more checks. A swipe back on the main screen, the Back or Home button ask: «Выйти» (Exit) (checks will stop), «Оставить в фоне» (Keep in background) (to the watch face, checks go on), «Отмена» (Cancel);
  - if the app closed while the screen is on and the question was not shown (the system intercepted the button), that is an exit too; checks stop;
  - the distinction is made by the screen sensor `Screen` from `@zos/sensor` (`getStatus`, `onChange`): closed with the screen off or within the first 30 s after it went off — that is the system;
  - in other modes the exit is as before, without the question.
- `app.json`: 0.8.4 (code 15). Tests: `npm test`, 52 checks. Added:
  - taps during and right after scrolling;
  - a release on the strip without a press;
  - the size of the corner zone;
  - three sound modes and the click test;
  - the check stays on the main screen;
  - the exit question («Отмена» (Cancel), «Выйти» (Exit), «Оставить в фоне» (Keep in background));
  - closing with the screen on does not schedule a check, with the screen off it does.

**Verified on the watch 22 Dec** (`TEST-PLAN-0.8.4.md`): all good except the scheduled check and the click.
- **Scheduled check.** The screen went off on the main screen. A message that arrived right after that sounded with the screen off — the app was alive and online. Then the watch did not wake up for a long time: the system did not close the app, so the next check was not scheduled. After a touch the app was in place, and then the checks went on, but with our card, although «системное окно» (system popup) was selected.
- **Click.** «Проверить щелчок» (Test the click): «проигран» (played), but silence; the second press — «не проигран: cannot read property 'addEventListener' of undefined» (not played: cannot read property 'addEventListener' of undefined). The second `create(PLAYER)` returned `undefined`: the watch has a single player.

**Reticulim Watch 0.8.5 (22 Dec 2026).** Watch only.
- **Sleep in the checks mode.** 4 s after the screen went off (by itself or under the palm), the app itself schedules the next check and goes to the watch face (the journal entry «Экран погас: сон до проверки через N мин» (Screen off: sleep until the check in N min)). The system is no longer needed for this. If the screen was turned on again within these 4 s, nothing happens. It works by the screen sensor; without it, the old path through closing by the system remains.
- **The check follows the popup settings, like a normal session.** With the «системном» (system) popup — a watch notification, without our card. If the screen is dark during the check (the watch woke up without turning it on), also a watch notification: it will be shown when someone looks at the watch. Nobody would have seen the card in the dark.
- **Click.**
  - one player for the whole session, reused;
  - the file now has 0.4 s of silence before the click (0.6 s in total): if the speaker amplifier turns on with a delay, the 0.8.4 click ended earlier;
  - the «проигран» (played) line shows the volume reported by the player.
- `app.json`: 0.8.5 (code 16). Tests: `npm test`, 52 checks. Added:
  - sleep 4 s after the screen went off, and cancellation if the screen was turned on;
  - the check with the «системном» (system) popup and with a dark screen;
  - a repeated click with the same player.

**20 Dec, after installing 0.8.5: the watch does not connect.**
- **Node:** `# BLE CONNECTED` / `# BLE DISCONNECTED hci_reason=0x13` in a loop.
- **Watch journal:** `mstBuildProfile -> false`. «Забыть ноду» (Forget node) and a new pairing did not help.
- **Probable cause:** the 0.8.4 instance lived in the background with the screen off and an open BLE profile. The installation killed it without `onDestroy`, the profile stayed in the watch's Bluetooth, and `mstBuildProfile` for the same address answers `false` until the watch is restarted.
- **Behavior before the fix:** the app retried every few seconds without end.

**Reticulim Watch 0.8.6 (20 Dec 2026).**
- **The profile handle is saved** in the settings (`bleProfile`) after `mstOnPrepare` and erased on a normal cleanup. If a run ended without cleanup, the next one, before `mstBuildProfile`, first calls `mstDestroyProfileInstance` for the old handle (`NusProbe.stale`). Installing via `preview:app` erases the settings too, so after an install this does not help: what remains is a watch restart.
- **After two `mstBuildProfile -> false` in a row** the automatic attempts stop. The log shows «Bluetooth часов не даёт профиль: нужен перезапуск часов» (The watch Bluetooth gives no profile: restart the watch), and «Настройках» (Settings) show a red hint under the connection state. «Подключить» (Connect) tries again.
- **Exit releases BLE.** «Выйти» (Exit), «Оставить в фоне» (Keep in background) and the sleep 4 s after the screen went off first disconnect from the node (the profile is destroyed) and make no more connection attempts, and only leave after 0.3 s. This way the background instance does not hold the profile.
- `app.json`: 0.8.6 (code 17). Tests: `npm test`, 52 checks. Added: the old handle is removed before the profile is built; the handle is saved and erased; after two `false` there is no third attempt, and the settings show a hint.

**Verified on the watch (0.8.6):**
- after a watch restart the connection works, the click is heard;
- the scheduled check works on the whole;
- but in the 4 s after the screen went off the app was still reading messages from the node: a click or a notification sounded with the screen dark. With the «системном» (system) popup style the watch then stayed in the app with the screen off and no longer woke up;
- besides, the countdown ran from the start of each check, not from the moment the screen went off.

**Reticulim Watch 0.8.7.** The user's model: the screen went off means work with the app is over.
- **Scheduled-check mode.** The moment the screen goes off (the `Screen` sensor), the app at once:
  - disconnects from the node (messages stay on the node, no sound, no notification);
  - sets the next check after the chosen time, counted from this moment;
  - goes to the watch face after 0.3 s.

  The 4 s delay is gone. While the app is open there is no alarm at all, including during a check: in 0.8.2–0.8.6 a check set the next one at its start, so the watch woke up once a minute whatever happened to the screen. A check that the watch started with the screen dark first finishes (a watch notification about new messages), then goes to sleep at once.
- **Economy mode:** when the screen goes off, the app also disconnects from the node at once; the system closes it. If the page is still alive, it connects again when the screen comes on.
- **Cycle:** alarm → check (main screen, messages, our card with a click or a watch notification) → the user deals with them → the screen goes off → countdown. Leaving with the button («Выйти» (Exit)) ends the session, with no checks.
- The mode descriptions in «Автономности» (Battery mode) are updated. `app.json`: 0.8.7 (code 18). Tests: `npm test`, 52 checks. Added:
  - screen off → the connection is closed at once, the alarm counts from this moment, watch face; a message after that neither sounds nor is read;
  - economy mode: disconnect when the screen goes off and connect when it comes on;
  - during a check no alarm is set.

**Verified on the watch (0.8.7):** the screen went off — disconnect and countdown from that moment; the click works.

**Reticulim Watch 0.8.8.** Requests after testing 0.8.7.
- **The title is the connection state** instead of «Reticulim Watch» with a letter that changes colour:
  - «Подключение к ноде» (Connecting to node) (yellow) and «Чтение данных» (Reading data) (green): dots appear one at a time every 0.4 s (`.`, `..`, `...`, then no dots again);
  - «Чтение данных» (Reading data) — while the inbox is syncing or we are waiting for the node's reply (no longer than 5 s after a request), and for no less than 0.9 s;
  - «На связи» (Online) (green), «Нет связи» (Offline) and «Нет ноды» (No node) (red) — without dots.

  Font size 20; if the text with three dots does not fit into 226 px, 18 or 17 (chosen once per text via `getTextLayout`).
- **Unread counters in chats.** A chat with unread messages has, instead of a dot, an oval badge with the number (up to 99, beyond that «99+»):
  - orange — for a trusted contact;
  - grey — for a stranger;
  - the same in «Контактах» (Contacts).

  The orange dot by the person icon in the title stayed as it was.
- **Vibration:** when «Вибрации» (Vibration) is switched on in «Уведомлениях» (Notifications), the watch vibrates briefly.
- **The click test is removed** from the settings (the button and the status line): the click works.
- `app.json`: 0.8.8 (code 19). Tests: `npm test`, 52 checks. Added:
  - title: «Нет ноды» (No node) → «Подключение к ноде» (Connecting to node) with dots → «Чтение данных» (Reading data) → «На связи» (Online);
  - numbers in the badges (1, then no badge after reading), «99+» and a wider badge;
  - vibration when switched on.

**Verified on the watch (0.8.8):** the changes are in place. But in «Экономном» (Economy) and «Всегда на связи» (Always online) a careless swipe right on the main screen or a press of the top button threw you out of the app at once: the exit question existed only in the scheduled-check mode.

**Reticulim Watch 0.8.9.** The exit question in all modes.
- A swipe right (or «Назад» (Back)) on the main screen and the top button on any screen open the question.
- **In «Экономном» (Economy) and «Всегда на связи» (Always online):** «Выйти из Reticulim Watch? Сообщения подождут на ноде: часы заберут их при следующем входе.» (Leave Reticulim Watch? Messages wait on the node: the watch fetches them next time you open the app.) Buttons «Выйти» (Exit) / «Отмена» (Cancel); there is no «Оставить в фоне» (Keep in background): in these modes nothing works in the background.
- **In the scheduled-check mode** — as before: «Выйти» (Exit) / «Оставить в фоне» (Keep in background) / «Отмена» (Cancel).
- A swipe right on the question and «Отмена» (Cancel) return to the screen where the question was asked; pressing the top button again keeps the question on the screen.
- `app.json`: 0.8.9 (code 20). Tests: `npm test`, 52 checks. Added: the question in «Всегда на связи» (Always online) mode (swipe and top button, without «Оставить в фоне» (Keep in background)), «Отмена» (Cancel) returns to the settings, «Выйти» (Exit) closes the app.

**Verified on the watch (0.8.9):** the exit question works. A case was found: a message arrived an instant before the watch turns the screen off on timeout. The card and the click were there, and the screen went off right away (in the scheduled-check mode the app left as well). The user is holding the watch and has just been using it: such a message must be given time to be read.

**Reticulim Watch 0.8.10.** The screen does not go off right after a new message.
- In «Экономном» (Economy) and «Проверке по расписанию» (Scheduled check), with the screen on, the watch keeps it on for 15 s (`READ_HOLD_MS`):
  - from the moment the node reported the message (`!MSG`) — the screen does not go off while it is being read;
  - and again from the moment the card is shown; each further message extends it.

  Implementation — `setPageBrightTime` at the maximum, then `resetPageBrightTime`: after that the watch's own timeout applies again, counted from this moment or from the last touch (how exactly the watch system counts is to be checked on the watch).
- A palm and a lowered wrist still turn the screen off at once, and then everything is as before: the connection is closed, in the scheduled-check mode — countdown and watch face.
- «Всегда на связи» (Always online) does not change (the screen does not go off there anyway). The scheduled check does not change (it has its own card for 10 s).
- `app.json`: 0.8.10 (code 21). Tests: `npm test`, 52 checks. Added: hold from `!MSG` and from the card, after 15 s the watch timeout again; a palm during that time means sleep, as before; in «Экономном» (Economy) the same; in «Всегда на связи» (Always online) no extra calls.

**Verified on the watch (0.8.10), found:**
- in the scheduled-check mode, after the screen went off (palm or timeout), when the screen came on, the app's main screen was visible for an instant, then the watch face;
- once the watch woke up with «Нет связи» (Offline) and no connection attempts (on the node `BLE DISCONNECTED hci_reason=0x13`); a minute later it all went away.

Probable common cause: `router.home()` with the screen dark only took effect on wake-up, while all that time the page lived on "asleep", with the connection closed in `leave()`.

**Reticulim Watch 0.9.0.** The user's model: the screen went off means a pause, not the end of work; the end is only «Выйти» (Exit).
- **The screen went off** (palm, timeout) in «Экономном» (Economy) and «Проверке по расписанию» (Scheduled check) → `pause()`:
  - the connection to the node is closed, messages wait on the node;
  - in the scheduled-check mode — the next check after the chosen time from this moment;
  - the screen the user was on is remembered (`settings.resume`: a chat, «Где» (Where), «Радар» (Radar));
  - **no going to the watch face.**
- **The screen came on:**
  - the page is alive → `resume()`: connect and read, the alarm is cancelled;
  - the watch closed the app → `setWakeUpRelaunch(true)`, now always in «Экономном» (Economy) and «Проверке» (Scheduled check); the «Открывать снова после сна» (Reopen after sleep) switch is removed. The watch opens the app again, and it returns to that chat or to «Где» (Where);
  - a touch on a "sleeping" page shown without a screen event also continues the session (`touched()`).
- **«Выйти» (Exit)** ends the session: `setWakeUpRelaunch(false)`, the checks are cancelled, the remembered screen is erased.
- **Page paused, alarm did not fire:** if the watch keeps the page but the alarm did not wake it, the page checks the node by itself 30 s after the due time (`pausedCheck`), with the screen dark — via a watch notification. Then pause again.
- **Peers' positions** (needs firmware with `LOC`):
  - on connect `LOC` and `LOC <i>`, on `!LOC <hash>` — `LOC <hash>`;
  - stored on the watch in `reticulim-positions.json` (`lib/positions.mjs`, up to 64, a newer one replaces an older one);
  - distance and direction — `lib/geo.mjs` (haversine, initial bearing, 8 compass points);
  - a position does not vibrate or pop up, as in Sideband.
- **Where the position is shown:**
  - main screen: for a trusted contact, instead of the last message if the position is newer: «только что · ◎ 1,2 км СВ» (just now · ◎ 1.2 km NE);
  - in the chat, at the bottom, a button «◎ 1,2 км СВ · 3 мин назад» (◎ 1.2 km NE · 3 min ago) → «Где» (Where);
  - in the chat's GPS menu — «Где собеседник» (Where they are).
- **«Где» (Where):**
  - distance and compass point in large type; an arrow (`assets/bip6/arrow-<skin>.png`, grey if the position is older than 15 min) in a circle with the «С» (N) mark;
  - without a calibrated compass north is up (a hint); with a compass (`Compass`, turns from 4°) the arrow shows where to go, and the «С» (N) moves around the circle;
  - below: accuracy and age of the position, the height difference and the peer's speed, where our own position comes from;
  - buttons «Запросить позицию» (Ask for the position) (`ASKLOC`, the answer comes as `!LOC` if Sideband allows requests), «Радар» (Radar), «Моя позиция» (My position) (if there is no own position), «Назад» (Back).
- **«Радар» (Radar)** (from «Где» (Where) and «Контактов» (Contacts)):
  - three circles, you in the centre, peers as dots by distance and direction: orange — trusted, grey — older than 15 min;
  - with a compass the top is where the watch is facing, without it — north;
  - the scale of the outer circle is chosen automatically (50 m … 20,000 km), with a caption under the circle;
  - below, a list with distance and time; a dot or a row → «Где» (Where).
- **«Моя позиция» (My position)** in «Настройках» (Settings), a "smart" choice:
  - «GPS ноды» (Node GPS) is offered only if the node is connected, GPS is on and the fix is fresh (not older than 2 min), otherwise the reason is shown;
  - «GPS часов» (Watch GPS) — with a battery warning. The watch GPS (`Geolocation`) is switched on only on «Где» (Where) and «Радаре» (Radar) and switched off when leaving them and on pause;
  - the node GPS is polled every 5 s on these screens.
- `app.json`: 0.9.0 (code 22), permissions `device:os.geolocation` and `device:os.compass`. Tests: `npm test`, 55 checks. Added:
  - pause and resume, return to the chat and to «Где» (Where) after closing, `relaunch` on/off, a touch wakes, self-check on pause with a notification;
  - position from `!LOC` on the main screen, in the chat and on «Где» (Where): 1,2 км СВ (1.2 km NE), arrow 45° and 315° with a compass, height and speed;
  - `ASKLOC`, radar (a dot left of and above the centre at heading 90°), source choice with a refusal for the node GPS without a fix, watch GPS only on «Где» (Where);
  - `geo.test.mjs`: distances and bearings (checked against Python), compass points, scale, distance text, the position store, `LOC` and `GPS` replies.

**Reticulim Watch 0.9.1.** The user's questions after 0.9.0.
- **Watch GPS.** There is no need to switch GPS on separately in the watch settings: the app switches it on itself through the system position sensor (`Geolocation`, permission `device:os.geolocation`), only on «Где» (Where) and «Радаре» (Radar) when the source is «GPS часов» (Watch GPS), and switches it off when you leave these screens or the screen goes off.
  - These screens now have a «Выключить GPS часов» (Switch off the watch GPS) / «Включить GPS часов» (Switch on the watch GPS) button. The choice is saved (`settings.watchGps`): a switched-off watch GPS will not switch itself on until it is switched on again; there is then no own position — «GPS часов выключен» (the watch GPS is off).
  - The text in «Моя позиция» (My position) explains this.
- **A long press on a chat on the main screen** (0.6 s, finger held still; `listenTap`: `slot.hold`, a move of more than 18 px or scrolling cancels it) opens the question «Очистить историю переписки с Mac?» (Clear the chat history with Mac?):
  - it says how many messages are on the watch;
  - «Очистить» (Clear) erases the copy on the watch (`ChatStore.remove`), «Отмена» (Cancel) and a swipe right go back;
  - the contact, the alias and the position stay;
  - the node has no read messages anyway; messages that were sent but not yet delivered will still be sent by the node, only the watch no longer tracks their delivery;
  - a short light vibration, if the watch has such a scene (`VIBRATOR_SCENE_SHORT_LIGHT`).
- `app.json`: 0.9.1 (code 23). Tests: `npm test`, 55 checks. Added: switching the watch GPS off and on on «Где» (Where) and «Радаре» (Radar), with saving; long press (a moved finger gives neither a tap nor a long press), «Отмена» (Cancel), swipe, «Очистить» (Clear) — the chat is empty, the contact and the position are in place.

**Verified on the watch (0.9.1):** "on the whole everything is fine". All three modes are kept: the user finds it convenient to choose (21 Dec).

**Reticulim Watch 0.10.0 — voice messages, step 0 (the lab).** A voice message is no longer than 10 s (the user's decision: less load on the air; several short ones are better than one long one).
- **«Настройки» (Settings) → «Голос: проверка» (Voice: test)** (`voiceLab`):
  - «Записать (до 10 с)» (Record (up to 10 s)): `@zos/media` Recorder, `codec.OPUS` into `data://voice-test.opus`; it stops by itself after 10 s, «Стоп» (Stop) stops it earlier. While recording and sending are in progress, the screen is kept on;
  - the file size and duration;
  - «Послушать запись» (Play the recording);
  - «Отправить на ноду» (Send to the node): `VOICE BEGIN` / chunks of 330 bytes in base64, one at a time, we wait for an `ACK` for each / `VOICE END <crc32>` (`lib/voice.mjs`). Shows the progress, and at the end the time, the speed (KB/s) and the CRC;
  - «Что играют часы» (What the watch plays): one phrase in different formats (`assets/bip6/voice-*`, from `tools/make_assets.py`, the flite voice from ffmpeg): MP3 8, 16, 24, 32 kHz, Ogg Opus 16 kHz and the same phrase through Codec2 1200, 700C and 2400 back into MP3. This way you can hear how Codec2 sounds on the watch speaker;
  - «MP3 16 kHz из памяти» (MP3 16 kHz from memory): the file is first copied from the resources into the data directory (`openAssetsSync` → `writeFileSync`) and plays from there — this is how files arriving from the node will play.
- **One player** per app (`mediaPlayer()`, `playFile(file, report)`); the click goes through it as well, and each playback has its own report. Previously the player listeners remembered the settings of only the very first click.
- The screen goes off during a recording — the recording stops (pause).
- `app.json`: 0.10.0 (code 24). Tests: `npm test`, 57 checks. Added: `voice.test.mjs` (base64 as in Node, CRC32 as in zlib, chunks one at a time, errors stop the transfer); the lab in `app-chat` (the recording stops by itself at 10 s, the chunks and the CRC are compared with the expected ones, playback of the recording, of the MP3 and of the copy from memory).

**Verified on the watch (0.10.0, step D):**

| Sound | Result |
|---|---|
| MP3 8, 16, 24, 32 kHz | heard in full |
| MP3 16 kHz from the data directory | heard in full |
| Ogg Opus 16 kHz | «проиграно» (played), but silence: the player understands only Opus in the watch's own format |
| Codec2 2400 | the best of the Codec2 modes |
| Codec2 1200 | medium quality |
| Codec2 700C | some words cannot be made out |

Recording (step E): «Ошибка: no recorder» (Error: no recorder).

**Reticulim Watch 0.10.1.** Recording.
- **The `device:os.mic` permission** in `app.json`. Zepp does not document it anywhere. Without it recording fails with `Permission Denied device:os.mic` — that is how other developers found it (the PigeonDrop project on Zepp OS 4). Before recording, the app asks for it through `queryPermission` / `requestPermission`.
- **The recording error is now detailed:** the exception text or what is missing (`no id.RECORDER`, `create(RECORDER) gave nothing` …), not just «no recorder».
- **The watch recording format** (Zepp FAQ "Watch recorded opus audio file format conversion"; PigeonDrop saw the same): not Ogg, but packets one after another in the `opus_demo` format — length (4 bytes, big-endian), the encoder's "final range" (4 bytes), the Opus packet; 16 kHz, mono. According to PigeonDrop's observations — SILK WB, 20 ms per packet. That is why Ogg Opus is silent on the watch player.
- `app.json`: 0.10.1 (code 25). Tests: `npm test`, 57 checks, plus a check that the permission error is visible on the screen.

**Verified on the watch (0.10.1):** recording, playback and transfer to the node work; the file is intact (the CRC matched), the format is confirmed — 364 packets of SILK WB 20 ms, 18.3 kbit/s. But there are 7.3 s of sound with a 10 s timer. The transfer speed was not noted down. The user's decision: Codec2 2400 with amplification.

**Reticulim Watch 0.10.2.**
- **The 10 s countdown** runs from the recorder's START event, not from the press. The screen shows the real sound length by packets (`recordingLength`, `lib/voice.mjs`) and how many seconds after the press the recording started.
- **Results in the journal:** recording (size, length, start delay) and sending (size, time, KB/s, CRC) — «Настройки» (Settings) → «Журнал» (Journal).
- `app.json`: 0.10.2 (code 26). Tests: `npm test`, 58 checks (recording length by packets: 364 × 20 ms = 7.28 s, 40 ms frames, two frames per packet, a foreign format).

**Reticulim Watch 0.11.0 (22 Dec 2026): faster over Bluetooth.**
- **Binary voice transfer** (`sendFileBinary`, `lib/voice.mjs`): `VOICE BIN <размер>`, then the file bytes as they are, in windows of 4096 bytes (the node gives the window size), for each window the node answers `ACK VOICE <принято>`, and at the end `VOICE END <crc>`. No base64 (a third less data) and one answer per window instead of an answer for every 330 bytes. A node without `VOICE BIN` (old firmware) answers `ERR INVALID` — then as text, as in 0.10.
- **While a file is in progress, other commands wait** (`beginRaw`/`endRaw`, `lib/link.mjs`). Sync, events and the rest go out after the last window: during this time the node counts every byte as part of the file.
- **«Голос: проверка» (Voice: test) → «Проверить Bluetooth» (Test Bluetooth)** (`probeWrites`): first `BLE` (the MTU and interval of this connection), then `BLETEST` lines of 20, 60, 100, 180, 244 bytes — each in a single write, and the node answers with the length. The largest size that arrived intact is saved (`settings.bleWrite`) and used from then on for all writes.
- **Every connection starts with 20 bytes.** After connecting, the app asks `BLE` and takes the smaller of the saved size and MTU − 3. If a write failed (status ≠ 0), back to 20 (`evWriteSmall` in the journal).
- In the journal: `Bluetooth: MTU …, интервал … мс; …; запись по … байт`, `Голос: передача двоичная, по … байт` or `текстом (base64)`.
- `app.json`: 0.11.0 (code 27). Tests: `npm test`, 60 checks (windows, delayed commands, old node, `ERR VOICE LOST`, size probe with MTU 104 and 247, fallback to 20).

**Verified 22 Dec (0.11.0):**
- the watch accepted MTU 247 and link-layer packets of 251 bytes;
- «Проверить Bluetooth» (Test Bluetooth): all sizes passed, up to 244;
- a 27912-byte voice recording went out in binary, 244 bytes per write, in 25.7 s (1.06 KB/s) — about 220 ms per write;
- the watch accepted the 15 ms interval and immediately set back its own 40 ms.

**Reticulim Watch 0.11.1:** before recording, the old file is deleted (`rmSync`).

The recorder writes over the old file and does not truncate it. So a shorter recording ended with the tail of the previous, longer one. Proof:
- two recordings of 22 Dec — both 27912 bytes;
- their last bytes (at least 192) match the recording of 21 Dec 20:09, the longest one before that.

Hence both the "packet without a header" (21 Dec) and the "35 bytes skipped" (22 Dec): this is the boundary between the new recording and the old one, not a loss on the watch. The tail of an old recording could have ended up in an unrelated voice message.

- `app.json`: 0.11.1 (code 28). Test: the old file is deleted before the recorder starts.

**Verified 22 Dec (0.11.1):** a 5 s recording — 13451 bytes, no tail. Writes go out every 182–186 ms, ~1.3 KB/s.

**Reticulim Watch 0.11.2 (22 Dec 2026): voice in a single stream, a write queue.**
- **No acknowledgements along the way** (`sendFileStream`, `lib/voice.mjs`; the user's wish): `VOICE BIN <размер> <crc>`, then all the bytes in a row. The node answers once, after the last byte. If the answer is an error (`ERR VOICE CRC`, `LOST`, `TIMEOUT`), a message is shown on the screen, and the recording can be sent again or re-recorded. A node without streaming (`ERR INVALID`) gets the file as text, as in 0.10. The 0.11.0 windows (`sendFileBinary`) are removed.
- **Write queue** (`lib/link.mjs`, `lib/probe.mjs`): the file bytes go out `depth` writes at a time, without waiting for the previous ones to be confirmed. Confirmations are counted in order; the 10 s timeout applies to the oldest one. Commands still go one write at a time. If a write in the queue failed, the queue is switched off (one at a time again, `evQueueOff` in the journal); the write size stays. The watch waits for the node's answer to the file itself even after such an error, and other commands are held until it arrives.
- **«Проверить Bluetooth» (Test Bluetooth)**, after the sizes, tests the queue (`probeQueue`): 4 trial `TEST` streams of 20 writes (4880 bytes at 244) with 1, 2, 4 and 8 writes in flight. The smallest depth that is not more than 10 % slower than the fastest one is saved (`settings.bleDepth`). The first error stops the probe. While the probe is running, there is no «Отправить на ноду» (Send to the node) button.
- Every connection starts with a queue of 1; after connecting, the saved depth is taken.
- In the journal: `Bluetooth: очередь, … байт: …; дальше …`, `Голос: передача поток по … байт, очередь …`, `Голос: не отправлено: …`.
- `app.json`: 0.11.2 (code 29). Tests: `npm test`, 62 checks (stream, error answers, queue probe and depth choice, 1/2/4/8 writes in flight, rejection and timeout of a queued write, failure of the `BIN` line).

**Queue probe, 22 Dec (0.11.2):** queue 1 — 0.81 KB/s; queue 2 — `ERR VOICE TIMEOUT 4636`. The node received 19 writes out of 20, still one every 191 ms. Zepp OS silently drops a write issued while the previous one is not yet acknowledged: no error, no response. All writes were with response (`write requests 20, commands 0`). A queue of writes with response does not work on the watch; depth 1 is kept.

**Reticulim Watch 0.11.3: the log in full.** A log record is one text that the watch wraps by itself (`paraRow`), with the height from `getTextLayout`. Previously a record was cut into lines of 32 characters, and at the large text size each line was cut again to 27 with «…», so the middle of a long record was lost. `app.json`: 0.11.3 (code 30); test: a long record at the large text size is shown in full.

**Reticulim Watch 0.11.4: write without response (Write Command).** It is not in the Zepp documentation, but the `@silver-zepp/easy-ble` library calls `mstWriteCharacteristicWithoutResponse(profile, uuid, buffer, length)`. The same library's permission table explains our `permission: 32`: it is `WRITE_ENCRYPTED`.
- **Ways of writing the file bytes** (`link.fast`, `lib/link.mjs`; `bleFast` in the settings):
  - `''` — Write Requests one at a time, as before;
  - `c<n>` — Write Commands that the watch acknowledges, up to n at once;
  - `b<k>` — k − 1 Write Commands in a row, then a Write Request: its response means that all writes before it have gone out. The last write of a file is always a request; a command that the watch refused to accept is sent as a request.
  Command lines still go as one write with response each. The request queue from 0.11.2 is gone.
- **`probe.mjs`:** one acknowledgement listener per connection. Acknowledgements that nobody is waiting for are counted (`strays`). The return value of the write-without-response call is remembered (`commandReplies`). `forgetWrites()` is called when the node has given up.
- **«Проверить Bluetooth»** (Test Bluetooth) after the write sizes (`probeFast`, `lib/voice.mjs`):
  1. a trial stream of Write Requests one at a time: the speed to beat;
  2. if the call exists, one `BLETEST` line as a Write Command: whether it arrived, whether the watch acknowledged it, what the call returned;
  3. if acknowledged, streams `c1`, `c2`, `c4`, `c8`; if not acknowledged, `b2`, `b4`, `b8`, `b20`. The first error stops the list.
  
  The fastest way is chosen, and among those close to it (within 10 %), the first one tried. Its speed must be at least 10 % above the plain write, otherwise `''` stays.
- **Fallback.** A write error in a fast transfer switches the fast way off (`evFastOff`); the write size stays. After `ERR VOICE TIMEOUT` or `LOST` the writes "in flight" are dropped (`dropFlying`), and commands go immediately, without the 10 s wait.
- Found by a test: `NodeLink` already had `forget()` (forget the saved node), so the new method is called `forgetReply()`.
- `app.json`: 0.11.4 (code 31). Tests: `npm test`, 62 checks (both kinds of write without response, call refusal, timeout, `dropFlying`, probe with acknowledgements, without acknowledgements, without the call, with no gain).

**Verified 22 Dec (0.11.4):** the call exists, the watch acknowledges writes without response, but not two at once. «без ответа ×1» (without response ×1) was chosen: 26 KB of voice in 16 s instead of 20.5.

**Reticulim Watch 0.12.0 (22 Dec 2026): voice messages in chats.** The user's decisions: recording by holding «Ответить» (Reply), a review screen, «Повторить» (Retry) for an undelivered one.
- **Recording** (`lib/chat-voice.js`, page methods): «Ответить» (Reply) held still for 0.5 s (`stripTouch` with `onHold`/`onHoldEnd`) records while the finger stays down, up to 10 s. The strip is red: «● Включаю микрофон…» (● Starting the microphone…), after the recorder's START a vibration and «● Запись N с — отпустите» (● Recording N s — let go). Released before START or after less than 0.6 s: «Слишком коротко…» (Too short…), no message. A short tap opens the keyboard, as before. The recording file is `voice-rec.opus`; it is deleted before recording.
- **Review screen** `voiceReview`: length and size, «Прослушать» (Listen)/«Остановить» (Stop), «Отправить» (Send), «Перезаписать» (Record again) (recording with a «Стоп» (Stop) button), «Отмена» (Cancel) (and a swipe back).
- **Sending** (`lib/voicemsg.mjs`, `VoiceOutbox`): the recording is copied to `voice-<id>.opus`; the conversation gets a `kind: 'voice'` message (`seconds`, `size`, text `Голосовое N с` (Voice N s) for lists). One at a time per node: `VOICE BIN … TO <контакт> <id>` (`sendFileStream`, parameter `to`). `ERR VOICE BUSY`: again after 15 s; connection lost: waits for the next connection; node error: `failed`. `!NDLV <id>`: `failed`; `!DLV`: as for texts. On connecting, `VOICESTATE` for the sent ones (`UNKNOWN` means that the node has rebooted: `failed`). Voice messages do not go into `GET` (they are not in the node's queue).
- **Bubble**: `▶ Голосовое N с` (Voice N s) (`■` while playing), a tap plays the recording; below it `передача N %` (uploading N %), `в очереди` (queued), `отправлено` (sent), `доставлено` (delivered), `не доставлено` (not delivered). An undelivered one has a «Повторить голосовое» (Retry voice message) button. The watch keeps the last 20 recordings (`VOICE_KEEP`); clearing a conversation deletes its recordings.
- **One recorder per app**: START/STOP events go to whoever started it (`recSession`: the voice lab or a chat).
- **Speed without the test** (`bleChoice`, `settings.mjs`): until «Проверить Bluetooth» (Test Bluetooth) has been run (`bleWrite` 0, `bleFast` null), the watch uses writes of MTU − 3 (244) bytes and write without response if the call exists. The settings are wiped on every reinstall, and a voice message in 20-byte writes with response would take minutes. On an error the fallback happens by itself (`link.mjs`).
- `app.json`: 0.12.0 (code 32). Tests: `npm test`, 66 checks (voice queue, `BUSY`, errors, `!NDLV`, `VOICESTATE`, «Повторить» (Retry), keeping 20 recordings, hold, review screen, playback, too short, automatic Bluetooth settings).

- **Verified 22 Dec (0.12.0):** "on the whole everything works". The user's two remarks below are handled in 0.12.1.

**Reticulim Watch 0.12.1:**
- **Short hold.** A hold of about a second left an empty file, and a red «Ошибка: empty file» (Error: empty file) was shown, in English. Now an empty file is read once more after 400 ms and then treated as too short: the strip shows «Слишком коротко — держите дольше» (Too short — hold longer) in the app's language. The threshold is 1 s (was 0.6). The known failure causes are translated (`recStartFail`, `recLost`).
- **Quiet playback on the watch.** The watch plays the microphone recording as it is, and it is quiet. Latest recording (22 Dec): speech averages −32 dBFS. What Sideband receives is normalised and compressed by the node (chain E): −20.8 dBFS, about 11 dB louder. The Zepp recorder and player have no gain (`setVolume` is the system volume, already at 100 %), and re-encoding the Opus on the watch is not possible. It will get louder when the watch starts playing the version processed by the node. That needs a return path node → watch (Codec2 → MP3 on the node), the same one as for incoming voice messages. For now the volume reported by the watch is written to the log (`evVoiceVolume`).
- `app.json`: 0.12.1 (code 33). Test plan: `TEST-PLAN-0.12.1.md`.

## Connection log on the watch · GATT 0.3.3

Install the app with `npm run preview:gatt` from the `watch` directory. For one test with the T114 r2 firmware, choose **«RNode Z → Подключить → Проверки → A · Без пары → Подписка TX»** (RNode Z → Connect → Tests → A · No bond → TX subscription). After the result, open the first page of **«Отчёт → Журнал»** (Report → Log). The log opens at the latest events. The **«< Пред.»** (< Prev.) button shows earlier steps.

The millisecond count starts at the connection attempt. Logged are BLE API calls and returns, connection state changes, profile preparation, the response to the TX descriptor write, the first notification, timeouts and the profile release. An explicit `mstPair` request is visible in mode C. In mode A, system pairing can start at the descriptor write. To match against the USB log, use `callback connected=0` on the watch and `CONNECTED status=0x00` on the board. Times in these two logs are counted from different events.

The last 64 events of one attempt are kept, including after the app is reopened. A new press of **«Подключить»** (Connect) starts the next log. Photograph the pages from `Вызов mstWriteDescriptor` (Call mstWriteDescriptor) up to the response or the disconnect, before the next connection. The write result is delivered by the `mstOnDescWriteComplete` handler. SMP packets and the tap on the checkmark in the system dialog are not available through the mini app's public BLE API.

On the Bip 6 in mode A with T114 r2, the 0.3.3 report showed `prepare=0`, `TX CCCD · status=-1` and 0 TX notifications. The app received the write-complete callback for the right descriptor, 0x2902. In the summary, the last connection event remained `connected=0, id=0`. In the USB log, the board registered a disconnect 35.558 s after connecting, with no incoming DHKey Check. The time of the callback with status −1 relative to the disconnect cannot be determined from these photos.

In the next attempt we repeated the same scenario A. In the watch log: profile ready (+3241 ms), `mstWriteDescriptor` call (+4543 ms), return `true` (+4585 ms), then disconnect (`connected=2`, +35405 ms). In the 30.862 s after the write started, the app registered no TX CCCD response and no TX notification. The handlers were removed and the profile was released only after the disconnect. The times in this log do not relate to the previous USB log; status −1 from the earlier summary is not an event of this attempt either.

To check pairing without a pending CCCD write on the same Zephyr r2, choose **RNode Z → «Подключить» (Connect) → «Проверки» (Checks) → «C · Сначала Pair» (C · Pair first)**. If the numbers match, confirm them on both devices. Leave **«Профиль NUS» (NUS profile)** untouched until `SEC_UPDATE level=4 key_bytes=16 security_err=0` appears in the USB terminal. If level 4 is reached, on the same connection choose **«Профиль NUS» → «Подписка TX» (Subscribe TX)**. If a disconnect occurs, it is enough to save the USB excerpt from `CONNECTED` to `DISCONNECTED`: whether `SMP RX op=0x0d` is present and what level the connection reached. If the disconnect recurs before the profile is started, the pending CCCD write is not a necessary condition for the failure.

## Write from the watch to NUS RX · 0.3.2

On the Bip 6 in mode A with the RNode CMP JW test rig, single-session LE Secure Connections encryption and reception of a test notification were verified. To check the reverse direction, keep the same image on the T114. Install GATT version 0.3.2 with `npm run preview:gatt` from the `watch` directory, then turn off the phone's Bluetooth.

Choose **RNode CMP → «Подключить» (Connect) → «Проверки» (Checks) → «D · Проверить RX» (D · Check RX) → «Подписка TX» (Subscribe TX)**. After a successful subscription, press **«Записать в RX» (Write to RX)**. The watch will write a four-byte KISS DETECT request to the RX characteristic. «Запись RX подтверждена» (RX write confirmed) means that Zepp OS received a successful write completion. The rig firmware sends a test byte on subscription and does not implement a DETECT handler. No additional notification or USB message is expected on the write.

On the Bip 6 with app 0.2.1 the user confirmed discovery of the T114 with RNode 1.86 and a stable direct BLE connection. After the Pair request the watch got `connected=2`. During manual Nordic UART preparation the watch rebooted. Version 0.2.2 keeps scanning and connecting, and shows the Pair result and the disconnect separately. Seeing NUS in the advertisement and exchanging data over GATT are different stages; exchange from the watch is not confirmed yet.

## Explicit pairing with RNode CMP before subscribing · 0.3.1

Installing the test version on the watch from the `watch/` directory: `npm run preview:gatt`. On the spare board keep RNode CMP trace 2 and open the USB terminal. Connect from the watch to RNode CMP, then **«Проверки» (Checks) → «C · Сначала Pair» (C · Pair first)**. The mode calls mstPair once. GATT writes and the subscription are started with separate buttons. The value `mstPair → true` only shows the result of sending the request.

Compare the numbers when the dialog appears and confirm on both devices. Wait for `SEC_UPDATE mode=1 level=4 key_bytes=16` on the board (on a new pairing also look at `AUTH_STATUS`). On the same connection press **«Профиль NUS» (NUS profile)**, then **«Подписка TX» (Subscribe TX)**. If security did not turn on or a disconnect happened, save the board log and the Pair result before reconnecting. Modes A and B remain available for comparison.

## Direct TX subscription from the watch · experiment 0.3.0

**Reticulum Client GATT** has a separate appId 1198684 and is installed alongside 0.2.2. From the `watch/` directory run `npm run preview:gatt` and scan the QR with the Zepp scanner. To build the ZAB, `npm run build:gatt` is used.

1. End the Mac's BLE connection to A7BB. In a separate terminal, from the project root, run `.venv-rnode/bin/rnodeconf --bluetooth-pair /dev/cu.usbmodem11101` and keep the window open until the attempt is over.
2. Open **Reticulum Client GATT**, choose **RNode A7BB → «Подключить» (Connect) → «Проверки» (Checks) → «A · Без пары» (A · No bond)**. Note at which step the system PIN prompt appears, and when prompted enter the code of the current session.
3. When **«Профиль готов» (Profile ready)** appears, press **«Подписка TX» (Subscribe TX)**. **«TX подписан» (TX subscribed)** means that the watch received a successful acknowledgement of the CCCD write. The notification count shows how many non-empty TX messages the watch actually received. Zero is possible as long as the node has not transmitted anything.
4. If mode A ended with an error, a disconnect or a timeout, photograph **«Проверки» (Checks)** and **«Отчёт» (Report)** before a new connection. For mode **«B · С парой» (B · With bond)** start a new connection and a new RNode pairing session. This variant sets the `pair=true` flag when building the same profile. If the watch rebooted, immediately open the same app and **«Отчёт» → «Последний шаг BLE» (Last BLE step)** before scanning or connecting. Save that line and stop the test.
5. The profile contains only NUS TX and descriptor 2902. The prepare registration and the profile build are separated by a 50 ms pause, as in the Easy BLE 1.7.8-e generator. The format is compared with the generator in the tests. On the watch, native Zepp OS methods are used. Writing 01 00 to the CCCD requests notifications. Receiving Reticulum packets is not checked in this experiment.

On the Bip 6 with firmware 4.6.0.3, mode A (`pair=false`) was tested in version 0.3.0. The watch reported `prepare=0`. After «Подписка TX» (Subscribe TX) was pressed, the system Bluetooth screen reported a pairing error with `c4:95:5a:c3:62:56`. The app kept running, the watch did not reboot. The report still showed «Ожидание TX CCCD» (Waiting for TX CCCD), TX notifications: 0. The app registered no acknowledgement of the CCCD write. The saved `mstDestroyProfileInstance` call relates to releasing the profile at the end of the session. In mode B (`pair=true`) the profile was also prepared (`prepare=0`). After «Подписка TX» Zepp OS showed the same pairing rejection. The report still showed «Ожидание TX CCCD», 0 notifications and `connected=2, id=0`. During the check rnodeconf printed the PIN of the current session. The disconnect reason code is absent from this data.

### Subscription control from the Bip 6 to the Mac

In the installed version 0.3.0 the same subscription path can be checked with the Mac in the BLE peripheral role. From the project root run `bash watch/tools/check-macos-nus.sh --tx-control`. The Mac publishes a test service with a NUS TX characteristic that does not require pairing. When the terminal reports «Mac объявляет RNode T» (Mac is advertising RNode T), choose on the watch **«Устройства» (Devices) → RNode T → «Подключить» (Connect) → «Проверки» (Checks) → «A · Без пары» (A · No bond) → «Подписка TX» (Subscribe TX)**. If RNode A7BB is connected, end that connection first. The test service has no link to the node or the radio.

On subscription the Mac prints «Подписка TX принята на Mac» (TX subscription accepted on the Mac) and queues one test byte. Write down whether this line appeared, what the watch showed in the «Подписка TX» (Subscribe TX) field and whether the notification counter went up. These are three separate observations. Stop the utility with Ctrl+C.

On the Bip 6 the control without an encryption requirement was confirmed: the Mac accepted the subscription and queued one byte, the watch showed «TX подписан» (TX subscribed) and «Уведомлений TX: 1» (TX notifications: 1).

For comparison, disconnect from the Mac on the watch, stop the utility with Ctrl+C and run `bash watch/tools/check-macos-nus.sh --tx-control --encrypted`. Wait for «TX требует шифрования» (TX requires encryption) and «Mac объявляет RNode T» (Mac is advertising RNode T). Start a new scan and repeat the same mode A with RNode T. CoreBluetooth adds the `notifyEncryptionRequired` property to the same TX. Note the dialogs on both devices, the subscription confirmation on the Mac and the counter on the watch. The pairing method is chosen by the operating systems. Success here does not confirm PIN entry support for the T114.

In the first run with `--encrypted` the watch showed «TX подписан» (TX subscribed) without a dialog. The Mac log that was sent shows advertising being started. The counter for this session and the subscription callback on the Mac are not known yet. Checking the processes in the same terminal revealed a suspended instance of the open test. For a clean comparison stop both utilities: Ctrl+C for the current one, then `jobs -l`, `fg %N` for the suspended `--tx-control` job, and Ctrl+C. The new versions of both modes hold a shared lock while running.

In the repeated test with `--encrypted` the Bip 6 showed a number and offered to compare it with the Mac. After confirmation on both devices the watch showed «TX подписан» (TX subscribed). On reconnecting, the subscription went through immediately. This is consistent with the keys being reused. The notification counter value in the secured session and key retention after a reboot have not been checked separately.

For the T114, the local 1.86 distribution from the rnodeconf cache was checked: the PIN-setting function matched the machine code of Bluefruit `BLESecurity::setPIN` from the installed Heltec SDK (except for relocatable call addresses); two direct calls were found in the image. The function selects Legacy Pairing, Display Only and MITM protection. This is consistent with the PIN entry prompt when the Mac connects to A7BB. The parameters negotiated specifically by the watch and A7BB are absent from the report.

To test Numeric Comparison on a separate T114, a bench image and instructions have been prepared in the [firmware directory](https://github.com/miramax777/Reticulum_Watch_Node_Mesh_Node_T114/tree/main/firmware) (its README, section on checking Numeric Comparison on the spare T114).

## Building and installing 0.2.2

From the `watch/` directory on a computer with Node.js and npm, run:

```sh
npm ci
npm test
npm run build
npm run preview -- --local --target bip6
```

The build produces a `dist/*.zab` file. The repository pins Zeus 1.10.0 and @zeppos/device-types 4.0.0. Verified with Node.js 26.8.1. Internet access is needed for the initial dependency install and for updating Zeus's built-in device catalog. In the catalog, the Amazfit Bip 6 (A2435) has three deviceSource values — 9765120, 9765121 and 10158337. All three are in the manifest; screen 390×450, minimum API Level 3.0. For the local build, appId 1198683 was chosen.

1. Connect the Bip 6 to Zepp. On the phone, open the settings of Zepp itself → «О приложении» (About). Tap the Zepp logo several times in a row until a message appears saying that developer mode is enabled. Then go back to the card of the already connected Amazfit Bip 6. Find «Режим разработчика» (Developer Mode) at the bottom. If you see a **+** button, tap it and choose **Scan** or «Сканировать». In some versions, the mode first opens a mini-app testing screen (Mini Program). Check the button layout of your Zepp version on the phone.
2. The `preview` command prints a QR code. If Zeus asks you to log in, use the standard login to your Zepp account. The phone and the computer must be on the same local network, with the phone able to reach the computer. If Zeus picked a VPN network interface, add `--host <LAN-IPv4-компьютера>` to the command.
3. Scan the QR code with the Zepp scanner, confirm the installation and wait for **Reticulum Client** to appear in the watch menu. After installation, stop `preview` with Ctrl+C. For a standalone test you can turn off Bluetooth on the phone. Scanning, GATT and displaying the results are done by the watch page.

If **Bridge** or **Bridge Debugging** is available in developer mode, you can install the app without a QR code. Enable Bridge in Zepp, keep the phone connected to the watch and use the same Zepp account on the Mac. In the `watch/` directory, run `npx zeus bridge`. At the `bridge$` prompt that appears, type `connect`, choose the app client on the phone, then type `install --target bip6 --device "Amazfit Bip 6"`. The installed Zeus 1.10.0 supports these commands. For this method, the phone must appear in the client list after `connect`.

## Desk test

1. Write down the Bip 6 firmware version. Enable BLE on one T114 running RNode 1.86. On the Mac, close the active GATT connection to this node; switch the second T114 off for now. The radio frequency, BW, SF and CR do not need to be changed for the BLE test.
2. Tap **«Начать поиск»** (Start search). Over 15 seconds the watch counts packets, unique addresses in the list and candidates. Repeated packets from the same address only increase the packet counter. A candidate appears when the RNode name or the NUS UUID in the advertisement matches. Separately, **«Отчёт»** (Report) shows the number of packets without a usable address.
3. Open **«Устройства»** (Devices). It shows the name (or «Без имени» (No name)), the address, the last RSSI and the packet count. Candidates are marked with > and come first. Tap a row to see why it was selected. The **«Реклама»** (Advertising) button opens the received UUIDs and service data. To save memory, the list is limited to 40 unrelated addresses and 24 candidates. If the limit is reached, the main counter is labelled «В списке» (In list).
4. On the main screen, **«Подключить»** (Connect) connects to the current candidate. To choose another T114, tap its row in **«Устройства»** (Devices), check the address and tap **«Подключить»** in its card. NUS is found on other devices too.
5. Open **«Проверки → Запрос pair»** (Checks → Pair request). This screen keeps the value returned by `mstPair` and the last connection callback. If the watch received `connected=2`, it shows the approximate time in milliseconds from the tap to the event. The request can be sent once per connection. Take a photo of the result before reconnecting.
6. In 0.2.2, GATT profile preparation and reading the TX CCCD are excluded from the Bip 6 build. The UUIDs and service data in the device card are taken directly from the advertisement. If **«Отчёт → Последний шаг BLE»** (Report → Last BLE step) still holds a mark from an older version right after a restart, write it down together with the Bip 6 firmware version before reconnecting.

### Testing Pair with RNode in pairing mode

Connect one T114 to the Mac with a USB data cable. Quit any programs holding its serial port. From the project root, list the ports:

```sh
ls /dev/cu.*
```

Find out which port appears when the T114 is plugged in. In the next command, replace the example `/dev/cu.usbmodemXXXX` with its actual port:

```sh
.venv-rnode/bin/rnodeconf --bluetooth-pair /dev/cu.usbmodemXXXX
```

Wait for the utility to prompt you to press Enter to leave pairing mode. Keep it open. Connect to this node from the watch and tap **«Проверки → Запрос pair»** (Checks → Pair request). Note the mstPair result, the connection status, whether a PIN appears on the node or in the terminal, and whether a system dialog appears on the watch. After the test, press Enter on the Mac. The utility prints a six-digit code when it receives a message from the firmware. There is no need to send this code for diagnostics. USB is used here only to put the RNode into pairing mode.

### Result on Bip 6 with firmware 4.6.0.3 and T114 with RNode 1.86

The user read the watch firmware version 4.6.0.3 on the Bip 6. The Reticulum Client version in the pairing test is 0.2.2. In the local `@zeppos/device-types` 4.0.0 types, `mstPair` has a single argument, `connectId`; no public handler for a passkey request or method for passing a PIN was found in the BLE module. Whether this particular firmware supports the Passkey Entry system dialog in the BLE central role remains an open question.

When the T114 with RNode 1.86 was put into pairing mode over USB, the utility received a six-digit PIN from the node. On the watch, `mstPair` returned `true`. 1420 ms after the start of the request, the watch registered `connected=2, id=0`. The time was measured on the watch. The cause of the disconnect and whether the bond was saved are unknown. The user tried both orders of pressing Enter. The disconnect also reproduced while rnodeconf was waiting for Enter. The user did not see a PIN entry window on the watch. Pressing Enter ends the utility's session normally.

### If the watch does not find RNode CMP

On the main screen, tap «Начать поиск» (Start search) or «Новый поиск» (New search), wait for the 15-second scan to finish and open «Устройства» (Devices). This list shows the results of the last search. In trace 2, the name RNode CMP is sent in the scan response. In trace 3, the full name is in the main advertising packet, and the Nordic UART UUID is in the scan response. A candidate matched by the UUID alone may be shown as «Без имени» (No name).

For an independent check from the Mac with Bluetooth on, run `bash watch/tools/check-macos-nus.sh --scan-only 'RNode CMP'` from the project root. The command listens to advertisements for up to 20 seconds and ends the search without connecting. If there is no entry, look at the last connection event in the board's USB terminal. For a normal restart of the bench T114, briefly press Reset once.

### Cross-check from the Mac via CoreBluetooth

The same T114 is used for comparison. End the watch's connection to the node. In the first terminal, enable pairing mode over USB as described above and leave the utility at the Enter prompt. In the second terminal, from the project root, run:

```sh
bash watch/tools/check-macos-nus.sh A7BB
```

The command selects RNode A7BB. The argument can be a four-digit ID (including the spelling «А7ВВ») or the full device name. System Bluetooth and Apple's developer tools are required. The utility connects over BLE, looks for Nordic UART, requests a TX subscription and closes the connection. It does not send data to RX. If macOS shows a PIN prompt, enter the code of the current session. After the subscription result or an error, press Enter in the first terminal.

`NUS TX isNotifying=true` confirms that GATT notifications were enabled on the Mac. Separately, note whether macOS asked for the code and whether it could be entered. A successful subscription without a dialog may be due to an already saved pairing or to this operation being available without authentication. A denied system Bluetooth permission concerns the Mac. On its own, the result of this test does not determine the cause of the disconnect on the watch.

The Mac discovered RNode A7BB at RSSI −52 dBm, connected and found the Nordic UART service and the TX characteristic. During this test macOS showed the system pairing dialog. The user entered the current session's PIN from rnodeconf, after which CoreBluetooth confirmed the subscription: `NUS TX isNotifying=true`. On the Bip 6, with an explicit mstPair call, no dialog appeared and the connection closed. These are different sequences of operations. The cause of the disconnect on the watch remains unknown. Receiving a payload and keeping the bond on reconnection were not tested.

## How to read the results

| Field | What the watch confirms |
| --- | --- |
| Advertising | The name, address, last available RSSI, advertised UUIDs and service data come from mstStartScan. A missing field stays empty. The advertising data refer to the selected address. |
| Connection | `observed · connected=0` with a connect_id confirms a successful connect callback. 1 means an error, 2 a disconnect. The field holds the last callback. The current state is shown at the top of the main screen. |
| NUS profile and TX CCCD | In 0.3.0, prepare and the confirmation of the CCCD write are shown separately. In 0.2.2 the check is disabled after the Bip 6 rebooted at the profile preparation stage. The exact cause of the failure remains unknown. |
| Pairing / bond | mstPair returns the result of the call. The SDK does not report the pairing status, a saved bond, the cause of a disconnect or who initiated it. |
| Error or timeout | `unavailable` indicates a missing entry point, a denied permission or an unavailable kind of information. On an exception or a refused call, the operation name or the OS text is shown. A timeout means that the expected callback did not arrive within the allotted time. The value `false` by itself does not establish the reason for the failure. |

The Nordic UART UUID in the advertisement is `6E400001-B5A3-F393-E0A9-E50E24DCCA9E`.

## What is verified locally

The tests process synthetic events, including a disconnect during and after the mstPair call. The 0.3.0 tests compare the profile structure with the Easy BLE generator and check both callback formats on the computer. Whether pairing with a particular T114 succeeds is verified on the watch using the procedure above.
