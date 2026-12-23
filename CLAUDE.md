# Reticulim Watch — instructions for the agent

This is the repository of the **app for the Amazfit Bip 6 watch** (Zepp OS, JS, appId 1198683). The T114 node firmware lives in another repository and another chat (`~/IdeaProjects/Reticulum_Watch_Node_Mesh_Node_T114`); it is not edited here.

Read before any work:
1. `HANDOFF.md` — what this is, the state, how the code is organised, Zepp OS pitfalls, the user's decisions, how to work with the user, what is next.
2. `docs/PROTOCOL.md` — the watch ↔ node protocol (a shared contract with the node chat; the rules for changing it are at the top of the file).
3. For the task at hand — the relevant section of `docs/DEVLOG.md` (the journal by version, newest at the end). `README.md` is the public documentation in English (since 23 Dec): update it too when features change.

The essentials:
- Talk to the user in Russian. Everything written into the repository (docs, code comments, test plans, commit messages) is in English; Cyrillic only as literal data (the i18n `ru` table, test strings, Russian UI labels quoted in «» with the English label).
- Existing files — only by editing (Edit), never by overwriting them whole.
- After changes: `npm test` from the root, all checks must pass. A new version — `app.json` (code +1, name), an entry in `docs/DEVLOG.md`, a row in the version table of `README.md` (section 15), a test plan `docs/test-plans/TEST-PLAN-<version>.md` **in English** (Russian UI labels in «» with the translation), handed to the user as a file (see HANDOFF, section 6).
- The user builds and installs: `npm run preview:app` + the QR code in Zepp, or the QR install page. After installing — a full restart of the watch.
- CI (since 23 Dec 2026): `.github/workflows/build-and-publish.yml` + `tools/ci/` build every push to `main` and every `v*` tag in Zeus's preview mode (the only kind the Zepp app installs from a QR link) and publish the QR install page (GitHub Pages). A release = tag `v<app.json version.name>`. Details: HANDOFF section 11, README section 11.9.
- Git in the connected folder — only `git --no-optional-locks …`.
- Anything that changes the protocol — a note to the user for the node chat.
