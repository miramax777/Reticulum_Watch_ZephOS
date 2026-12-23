# Test plan: CI build and the QR install page

> **Round 2 (23 Dec 2026).** Round 1 got through 0–C, then D3 failed: the Zepp app said *"Only preview packages are supported"*
> and did not install. Cause: the pipeline built with `zeus build` (production mode); the Zepp app installs linked packages
> only in preview mode. Fixed: the pipeline now builds in preview mode (`tools/ci/build-preview.cjs`).
> **For round 2:** do A1 and A3 (commit and push the fix; A2 too if you have not done it yet), then B1–B2, then C1 with one
> more check, then D from D1. Step 0 is done already.

What we check:
1. **The workflow runs on GitHub**: it builds the app with `npm ci` + `npm test` + a preview-mode build on a free runner and deploys the install page to GitHub Pages.
2. **Install by QR code from the page** works on the phone: the Zepp app (Developer Mode → Scan) downloads the package from `github.io` and installs it on the watch, and the installed app works with the node.
3. **The 48-hour question** (optional, takes 3 days): whether the Zepp app refuses a package whose build time stamp is older than 48 hours.
4. **The release path**: a tag `v0.12.1` gives a GitHub Release and the *Stable* channel on the page.

The app code does not change (version 0.12.1). The node keeps the firmware from `TEST-PLAN-0.12.0.md`.

What must be ready:
- The Mac with this repository (`~/IdeaProjects/Reticulum_Watch_ZephOS`), Git access to `github.com/miramax777/Reticulum_Watch_ZephOS`.
- A browser logged in to GitHub as `miramax777`.
- The phone with the Zepp app, Developer Mode already on (you use it for `npm run preview:app`).
- The watch, the node switched on (for part D).
- A second screen for the QR code: the Mac's screen is fine.

## 0. Switch Pages to GitHub Actions (once, before the push)

**0. Browser:** open `https://github.com/miramax777/Reticulum_Watch_ZephOS/settings/pages`.
Under **Build and deployment → Source** choose **GitHub Actions**.
Expected: the page says the site is built with GitHub Actions (no branch selector).

## A. Commit and push

**A1. Window 3 (Mac terminal):**
```bash
cd ~/IdeaProjects/Reticulum_Watch_ZephOS
git status --short
```
Expected: among the lines are `.github/`, `tools/ci/`, `docs/img/ci-pipeline.svg`, `docs/test-plans/TEST-PLAN-ci-install.md` and modified `README.md`, `HANDOFF.md`, `CLAUDE.md`, `.gitignore`, `tools/docs/make_diagrams.py`.

**A2. Window 3** (optional but recommended: `dist/` and `.idea/` are committed although `.gitignore` lists them; this removes them from Git, not from the disk):
```bash
git rm -r --cached dist .idea
```
Expected: lines starting with `rm 'dist/…` and `rm '.idea/…`.

**A3. Window 3:**
```bash
git add -A
git commit -m "CI: build on GitHub Actions and publish a QR install page"
git push origin main
```
Expected: the push ends with `main -> main`.

## B. The first run

**B1. Browser:** open `https://github.com/miramax777/Reticulum_Watch_ZephOS/actions`.
Expected: a run **Build and publish** for your push. If it failed in the step *Configure Pages* (step 0 was not done before the push), do step 0 now, then open the workflow **Build and publish** on the left and press **Run workflow → Run workflow** (branch `main`).

**B2. Browser:** wait until the run is green (about 3–5 minutes). Open the run.
Expected:
- jobs **Build both channels and the install site** and **Publish to GitHub Pages** are green;
- the run summary has a section *Install site* with the address `https://miramax777.github.io/Reticulum_Watch_ZephOS/` and a JSON block with a `dev` channel, version `0.12.1`;
- there is no `stable` channel yet (no tag exists).

## C. The install page

**C1. Browser (Mac):** open `https://miramax777.github.io/Reticulum_Watch_ZephOS/`.
Expected:
- title *Reticulim Watch · install on Amazfit Bip 6*;
- an orange box *Before you scan* with the notes (Developer Mode, account token, data wiped, time stamp);
- an orange box *No stable release yet*;
- a card *Development · 0.12.1* with a QR code, below it the text `zpkd1://miramax777.github.io/Reticulum_Watch_ZephOS/install/dev/reticulim-watch.zip`, *Built from main · commit …* and a *Package stamp* of today.

**C2. Browser:** click the link *package for the QR (reticulim-watch.zip)*.
Expected: a file `reticulim-watch.zip` of about 240 KB downloads.

**C3. Browser:** open `https://miramax777.github.io/Reticulum_Watch_ZephOS/install/dev/channel.json`.
Expected: the line `"package_mode": "preview"` (round 1 had no such line: its package was a production build).

## D. Install from the page

**D1. Watch:** if Reticulim Watch is open in the *Scheduled check* mode («Проверка по расписанию»), leave it with «Выйти» (Exit).

**D2. Phone:** Bluetooth on. Zepp app → *Profile* → the Bip 6 → **Developer Mode** → **+** → **Scan**.

**D3. Phone:** scan the QR code of the *Development* card on the Mac's screen.
Expected: the Zepp app downloads and installs the app; the watch shows the installation. No *"Only preview packages are supported"* any more. Write down any message the Zepp app shows (exact text), also if it fails.

**D4. Phone:** Bluetooth off. **Watch:** full restart (bottom button 5 s → «Перезапуск», Restart).

**D5. Watch:** open Reticulim Watch.
Expected: it starts. The installation wiped the app's data, so the main screen says «Нет ноды» (No node).

**D6. Watch:** gear → «Сопряжение устройств» (Device pairing) → «Найти» (Search) → «RNode Reticulim».
Expected: connects without a code (the pairing is still on the watch), the title becomes «На связи» (Online).

**D7. Watch:** open any chat via «Контакты» (Contacts) or wait for a message; send a short text to Sideband if it is running.
Expected: the app behaves like the 0.12.1 you installed with `npm run preview:app` (it is the same code).

## E. Release and the Stable channel

**E1. Window 3:**
```bash
cd ~/IdeaProjects/Reticulum_Watch_ZephOS
git tag v0.12.1
git push origin v0.12.1
```
Expected: the push ends with `* [new tag]  v0.12.1 -> v0.12.1`.

**E2. Browser:** `https://github.com/miramax777/Reticulum_Watch_ZephOS/actions`.
Expected: a run for the tag `v0.12.1` with one job, **GitHub Release for the pushed tag**, green after 2–3 minutes; right after it a second run **Build and publish** on `main` starts by itself (event `workflow_dispatch`) and turns green.

**E3. Browser:** `https://github.com/miramax777/Reticulum_Watch_ZephOS/releases`.
Expected: release *Reticulim Watch 0.12.1* with the files `reticulim-watch-0.12.1.zab` and `reticulim-watch-0.12.1.zpk` and notes that point to the install page.

**E4. Browser:** reload the install page.
Expected: the box *No stable release yet* is gone; a card *Stable · 0.12.1* (built from `v0.12.1`) comes first, then *Development · 0.12.1*.

## F. The 48-hour question (optional, 3 days)

**F1. Browser:** `https://github.com/miramax777/Reticulum_Watch_ZephOS/actions/workflows/build-and-publish.yml` → **⋯** (top right) → **Disable workflow**. Write down the *Package stamp* shown for *Stable* on the install page.

**F2.** Wait 3 days. While the workflow is disabled nothing rebuilds the page, pushes included.

**F2a. Watch, 3 days later, before F3:** open Reticulim Watch (the copy installed in D).
Expected: it still opens and connects. (A preview package carries the 48-hour stamp; this shows whether an *installed*
preview app keeps working after it. Write down if the watch says the app expired or refuses to start it.)

**F3. Phone, 3 days later (more than 48 h after the stamp of F1):** scan the *Stable* QR code as in D2–D3.
Expected: one of two outcomes, both are useful:
- it installs → the 48-hour stamp is not enforced for direct links (the daily rebuild is then only a precaution);
- the Zepp app refuses with a message → the daily rebuild is necessary. Write down the exact message.

**F4. Browser:** same page → **Enable workflow**, then **Run workflow** once, so the page gets fresh packages.

## What to send

- B2: green or not; if not, the name of the failed step and its last lines of log.
- C1: whether the page looks as described (a photo or screenshot is welcome).
- D3: what the Zepp app showed (exact text), whether the watch installed the app.
- D5–D7: whether the app started and connected to the node.
- E2–E4: whether the release and the *Stable* card appeared.
- F2a and F3 (when done): whether the installed app still starts after 3 days; whether the old package installed or was refused, with the exact message.
