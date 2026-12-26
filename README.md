# Session Browser

A desktop browser where **tabs are websites** and a **sidebar lists separate logins** for the selected site.
Open Gmail once, stay signed in as Personal and Work at the same time, and switch with one click.

Built with Electron (Chromium). Every login session gets its own persistent Chromium storage partition,
so cookies, localStorage, IndexedDB, cache and service workers are never shared between sessions.

## Run it

Requires Node.js 20 or newer.

```
npm install
npm start
```

Linux: if Electron reports a sandbox error, run `npx electron . --no-sandbox`, or fix the SUID sandbox helper.

## Build a Windows app

Double-click `build-exe.bat` (it sits next to `package.json`). It installs dependencies and packages
`dist\SessionBrowser-win32-x64\SessionBrowser.exe` and launches it when the build finishes. Keep that whole folder together. Windows SmartScreen may warn
because the app is unsigned. The script is excluded from the packaged app.

## Using it

The tabs sit in the window's title bar, like Chrome's, with the system minimise/maximise/close buttons at the right. There is
no menu bar: the **three-dot menu** at the right of the toolbar holds Settings, Use a saved login…, Open in system browser, Developer console
and Exit, each with a flat line icon (the same icon set as the right-click menu). The **Accounts** button at the left of the toolbar
shows or hides the left panel (it remembers your choice).

1. Press **+** (Ctrl/Cmd+T) and enter a site such as `mail.google.com`. Each website is a Chrome-style tab with its own icon.
2. The **Unassigned session** at the top of the sidebar is a signed-out page for that website. Sign in on the website's own
   page. Nothing else to press. Clicking **Unassigned session** only ever shows that signed-out page. It never turns into
   something else and never adds another entry.
3. When sign-in is detected, the session moves into **Accounts** and is selected, and a fresh Unassigned session is ready
   for the next login. If you signed in with Google it is named after that Google account's email. Otherwise it is named
   after an email in the page title, or "Account 1", "Account 2". Use **Rename** any time.
4. Click any account to switch. Click **Unassigned session** again to sign in to another one.
5. Right-click an account for **Rename**, **Log in / Log out**, **Open** and **Remove account…**. **×** on the Unassigned session starts
   over with a fresh signed-out one. The ring round an account's picture shows what its page is doing (blue spinning: working,
   green: idle, amber pulsing: waiting, grey dashed: not open), the dot shows signed in, and a blue bar slides along the bottom
   of the row while the page loads.

Closing a website tab keeps its accounts (and their saved logins). Add the same website again, or type its address in a blank tab, and
the tab returns with them. A tab with no account is simply removed. Your online accounts are never deleted.
If detection misses a site, **Name it manually** appears under the Unassigned session as a fallback.

### Downloads

The download button in the toolbar (or **Ctrl/Cmd+J**) opens a Downloads panel docked on the right of the page (not an overlay): progress, speed and time left,
**Pause / Resume / Cancel**, **Open**, **Show in folder**, search, and **Clear all**. Files save straight to your Downloads folder
without overwriting anything. Finished downloads are remembered; a file that was moved or deleted is marked. Programs and
scripts (for example `.exe`) are shown in their folder instead of being run from the browser. Removing an entry never deletes the file.

### Side panels (Downloads, Passwords, Saved sessions)

Three icons at the top right each open and close their own panel on the right: **Downloads**, **Passwords** (the key) and
**Saved sessions** (the two people). Pressing another icon switches the panel, and pressing the same one closes it. The
Passwords panel lists saved logins (site and username, with Remove), an **Auto sign-in** switch per site and a **Fill** button for the logins of the page you have
open. The Saved sessions panel lists saved sign-ins and lets you add, refresh, rename and remove them.

### Auto sign-in (opt-in per site)

Off by default. Turn it on for a site from the Passwords panel, or press **Always sign in here** in the bottom-left suggestion. When that site's
sign-in page opens, the saved login is filled **and submitted** by itself, but only when one login clearly applies (it is the only
one, or it is the account's own), only on that exact site, and never into a form that posts to another site. If a sign-in fails it is
not retried for 90 seconds, so a wrong password cannot lock you out by looping.

### Password manager

When you sign in to a site, a small box appears at the **bottom left** (it never takes focus and can be dismissed with ×):
**Save / Not now / Never**. It appears only **after the sign-in has worked** (a wrong password is never offered). Each saved login is tied to a site
**and a username**, so two accounts on one site stay separate. For Google the username is read from Google itself. Saved logins
are encrypted with your computer's secure storage (Windows DPAPI). When a sign-in form appears for a site you have a login for,
the same box offers **Use a saved login?**. Nothing is ever filled until you press a button, and only on the exact site it was
saved for. The Passwords panel (key icon) also has a Fill button for the open page. If secure storage is unavailable nothing is saved. See `SECURITY.md`.

### How sign-in detection works

It uses login-looking cookie *names* (for example `sessionid`, `SID`, `auth_token`) appearing or changing after the page
first loaded, and the page moving off a login-looking address. Cookie values are only hashed in memory to notice a
refreshed session id. Sign-in detection never reads page content. Only the password manager reads the login form, and only when you submit it. It is a heuristic. Some sites will not
trigger it, and rarely a refreshed session cookie may convert a session early. Nothing is lost by that, because it is the
same session.

### Saved sessions (Google, Microsoft, Apple, Facebook, GitHub)

- A **saved session** keeps one sign-in so any website that asks you to "Continue with" that provider can use it without
  signing in again. Google sessions are saved **automatically** when you sign in to any Google site (and named after the email).
  For the other providers use **Saved sessions → Add session**, sign in in the window that opens, and give it a name with Rename.
- Whenever a session reaches a provider's sign-in page (for example after pressing "Continue with Google"), a **Choose an
  account** dialog lists **all** saved sessions of that provider, including ones whose account is Closed. Tick one, several, or
  **Select all**. **Use another account** continues to the provider's own sign-in (as a modal window when it was a popup).
  A session already tied to a saved session of that provider keeps it and is not offered the chooser.
- "Sign in with" popups and OAuth windows open as a modal window over the app, sharing the page's session, never as a new tab.
- Only Google offers an account lookup, so only Google sessions are checked against an email when they are used.

To learn the email, the app asks Google (`accounts.google.com/ListAccounts`, the call Chromium itself makes) using that
session's own cookies, and keeps only the email address. This is the one place the app reads an identity from a signed-in
session. If the lookup fails the account is saved as "Google account N" and renamed when the lookup works.

Only **Google and YouTube cookies** are copied into the session you pick. Local storage, IndexedDB and other site data are
never copied, and sessions you do not pick are untouched.
Shortcuts: Ctrl/Cmd+L address bar, Ctrl/Cmd+T add website, Ctrl/Cmd+R reload.

## Accounts list

Right-click an account for **Rename, Log in, Log out, Open, Remove**. The Unassigned entry has no menu. It becomes an account by
itself when a sign-in is detected, and its × starts it over.

- **Log out** ends the login of *that website* for the account (its cookies and storage) and keeps the account listed as signed
  out. A saved Google/Apple/... session in the tab is left alone, so logging back in is quick. On a provider's own site
  (mail.google.com, github.com) the site's cookies are the provider login, so those go too.
- **Log in** goes to the website's own sign-in page (remembered from the last time you saw it) and the bottom-left box offers
  the saved login for that account first. If the account uses a saved session it is restored first, then press
  **Continue with Google** (or the provider's button). If the saved session has expired a sign-in window opens and the account
  carries on by itself afterwards.
- The **×** on an open account logs it out and closes it. On a closed account it removes it. Drag an account to reorder it.

## Address bar

Each tab has a default address, fixed once the tab exists. While you are on it, the bar shows it read-only. After you navigate
away the bar splits: the default address (click to return to it) beside the real address.

## Signed-in indicator

Each account shows a dot: **green** signed in, **red** signed out (its login has expired or was ended), **grey ring** if the app has
not detected a sign-in for it. It is worked out from the site's login cookies (names only, values are never read) and updates
live, including for closed accounts.

## Search and Settings

**Search** (Ctrl+K or the magnifier icon) is a floating panel that finds accounts, websites, saved sessions, saved passwords (site and
username only) and commands. Arrow keys move, Enter opens, Esc closes. Results are ranked: exact title, title starts with, title
contains, then secondary text. Every state is explained (no results, nothing typed yet, passwords could not be searched).

**Settings** has a category rail (General, Appearance, About). Changes apply and save immediately.
- **Appearance:** Light / Dark / System mode (System uses your chosen light and dark themes), a gallery of **100 themes** with search,
  category filters and recently used, a 24-colour accent palette plus a custom colour, density, corner style, text size and motion,
  and a **custom theme builder** (four colours, live preview, contrast check, save, update, duplicate, delete). Every theme is
  contrast-checked by the tests. Websites that follow the system appearance (auto) follow the app's theme.
- **General:** default home page for new tabs and the **download folder**. The default is a folder named after the application
  inside your Downloads folder.

## Right-click menus

Spelling: right-click a misspelled word in a text field for **Spelling** (all the corrections in one submenu) and Add to dictionary. Links, images, media, text fields,
selected text and plain page areas each get their own items (see `src/contextmenu.js` and its tests). A password field never offers Cut or Copy.

## Tabs and their addresses

A tab's address is **free until an account is signed in**. In a new tab you can type any address, and if you go to a different site
(by typing, a redirect or a link) the tab's default address and name follow you. **Once the tab has an account it is locked** to its
site: the default address becomes read-only, the bar splits into the default (click to return) and the real address when you
navigate away, and links or typed addresses for other sites open in tabs of their own. Remove the last account and the tab is free again.

## Recent pages

Pages you open in an account are remembered with that account (address and title, never the part after `?` or `#`) and show up in
Search under Recent pages. Opening one switches to its account, reopening it if it was closed. They go when the account is removed.
Settings → General can turn this off or clear it.

## Notes, history search, spinner

- **Account notes:** right-click an account, Add note. The note shows at the bottom of the account's entry. Hovering an account shows its full name, state and note.
- **Search is a history search.** Ctrl+K lists the pages you visited (newest first, grouped by day) and typing filters them. The Everything scope adds accounts, websites, saved sessions, passwords and commands.
- **Loading spinner:** shown while a page has nothing on it yet (before it starts, or while it is blank), and gone as soon as there is content.
- **Download panel footer:** shows the combined download speed while anything is downloading.

## Windows Hello for saved passwords

Settings → General → Saved passwords and Windows Hello. When on (Windows only), saved logins can be listed, filled, auto-used or changed only after Windows
verifies you (PIN, fingerprint or face), and lock again after 1, 5, 15 or 60 minutes. Saving a new login never asks. Turning it on needs a successful
verification first, so a PC where it does not work cannot lock you out. See `SECURITY.md` for what this does and does not protect against.

## Skill: how multi-account sign-in works

`skills/multi-account-login/SKILL.md` describes the whole design (accounts, saved sessions and the Google chooser, Log in / Log out, the
password vault, suggestions, auto-fill, auto sign-in, Windows Hello), its invariants, a code map and a manual test script.
`tests/skill.test.js` fails if the skill names a function, file or channel that no longer exists.

## Staying on one website

Every session belongs to one website and cannot wander to another domain. Sign-in trips (Google, Microsoft, Apple, OAuth,
SSO, popups) are allowed **temporarily**. They never become the session's saved address, so closing, reopening or restarting
always returns to the site. A link or typed address that leads to a **different** site opens as its own website tab and the
account stays put. A blank tab takes the site you type, not wherever a sign-in redirect lands. Related domains count as one
site (for example Google and YouTube, or claude.ai and anthropic.com).

## Build stamp

The footer of the accounts panel (and Settings) shows `Build YYYY-MM-DD HH:MM:SS`. It lives only in `src/ui/build.js` and is set
on every code change, last. Timezone: Australia/Melbourne. If no clock is available it shows `Build unknown · vN` instead.

## Tests

```
npm test                    # Windows, macOS, desktop Linux
xvfb-run -a npm test        # headless Linux
```

Tests run the real app against a local server with test-only credentials and check: cookie, localStorage and
IndexedDB isolation between two sessions on one origin; clearing one session leaves the other intact; sessions,
selected site and selected account survive a restart; deleted profile storage and corrupt metadata are
handled; no cookie values or query strings reach the metadata file; the single Unassigned session (reused, replaced after sign-in); automatic Google account saving and naming; closing sessions;
the download manager (progress, pause, cancel, safe names, history, no URLs stored).

## Known limitations

- **Google sign-in may be refused.** Google and some other providers block embedded browsers. This app does not
  disguise itself to get around that. **Open in system browser** in the toolbar opens the page in your normal
  browser, but that browser does not share this app's sessions.
- **No extensions** (no Chrome Web Store, uBlock, or password-manager extensions).
- **No Widevine DRM**, so Netflix, Spotify web and similar services will usually not play.
- **No Chrome sync or bookmarks.** The password manager fills on click only, has no master password, and cannot import or export.
- **Sign-in detection is a heuristic** (see above), with the manual button as the fallback. Account names come from an
  email address in the page title, so sites that do not show one get a placeholder.
- **Google handling is untested against real Google.** It is tested with a stand-in server. The email lookup uses an
  undocumented Google endpoint that may change. Google may refuse its sign-in window in an embedded browser, may expire
  copied logins, and signing out of Google in one copy can end the others. Use **Refresh** if a saved account stops working.
- **No password "show" (eye) button.** That button is a feature of Edge and Chrome's own browser layer, which Electron does
  not include. Sites that draw their own eye button still show it.
- **Memory:** each open session runs its own renderer. Sessions load lazily, but memory grows as you open more.
- **Security updates** track the bundled Electron version. Update it regularly.
- Website permissions (camera, microphone, location, notifications) are denied. Downloads go to the Downloads folder with no save dialog.
- QUIC/HTTP3 is switched off. It opens UDP sockets, which is what makes Windows Firewall ask whether to allow the app.
- On macOS the standard application menu is kept (the system needs it for Cmd+C/V). Windows and Linux have no menu bar.
- Tabs can be reordered by dragging. Dragging a tab out into its own window is not built.
- Not yet built: duplicate session, import/export, themes toggle, installers (only the unsigned portable folder from `build-exe.bat`).
- Only tested here on Linux under a virtual display. Windows and macOS are untested.

See `SECURITY.md`.


## Added in this version

- **Closing a tab** only warns when it holds real accounts (or a waiting session that looks signed in). An empty tab closes at once.
- **Sign-in detection** re-reads cookies and retries for about 40 s while a page is still loading or still on a sign-in-looking address. A completed login form also names a waiting session, for sites whose login cookies are not recognisable.
- **Downloads** show the date and time. Right-click a row for Open, Show in folder, **Copy download link**, and Remove/Pause/Cancel. The full link is kept in memory only; after a restart the copied link has no `?` or `#` part.
- **Settings > General**: **Search engine** (ten built in, or your own address with `%s`; used by the address bar and "Search the web for") and **Fastest download speed recorded** (smoothed, with date and file, resettable).
- **Passwords > View** shows one password for 15 seconds after Windows Hello (or Touch ID) verifies you, fresh every time. Other systems refuse.
- **Logo**: `assets/icon.png` and `assets/icon.ico` (window, taskbar and the packaged exe via `build-exe.bat`); `src/ui/logo.png` inside the app.
- **Download balloons**: a balloon when a download starts (**Open when complete**) and when it ends (**Open**, **Show in folder**). Right-click a running download for the same Open when complete switch. Programs are shown in their folder, never run.
- **Signed-in detection** also reads the page's own storage (a token under a name like token, jwt, auth or session) and remembers a sign-in completed in a form, so sites that do not use recognisable cookies show as Signed in at start-up. Only a yes or no leaves the page.
- **History** lists every page opened in any tab, with or without an account (up to 1000), each with its date and time, and the date is searchable too. Removing an account removes its pages; visits from tabs without an account are kept.
- **Sign-in on load**: a waiting session kept from an earlier run that already holds a live login (or a stored token) is named as an account at start-up, instead of waiting for a cookie to change.
- Back, forward, reload, add-tab and close icons are drawn as SVG so they are centred in their circles.
- **Spelling language** (Settings > General): Australian English (en-AU) until you choose another; applies to red underlines and the right-click Spelling menu in every tab.
- **Zip downloads**: **Open extracted** (panel row, right-click menu, completion balloon, or "Open extracted when complete" at the start). It extracts next to the zip into a folder named after it (a single top-level folder is used as it is), never overwrites, and skips links. Afterwards **Delete zip** moves the zip to the Recycle Bin / Trash. Extraction refuses paths outside the folder and stops at 8 GB or 50,000 files. This adds one dependency, `yauzl` (run `npm install`).
- The domain pill beside the address bar has the same corners as the address field.
- **New tab** always starts with an empty, editable address bar (the cursor is in it), even when the address bar had focus; the previous tab's address no longer stays behind.

## Added in v17

- **Notes**: hover an account (or right-click > Notes…) to open a notes panel above the page, to the right of the accounts panel. A list of notes per account: click a note to edit it (Enter saves, Esc cancels), drag the ⋮⋮ handle (or press the up and down arrow keys on it) to reorder, × deletes (with Undo), and the box at the bottom adds a note. An account's earlier single note became the first note of its list. The first note also shows under the account's name.
- **Activity** chip beside each account name: **Working** (loading, playing sound, or busy), **Waiting** (it finished something, or its title changed, while you were elsewhere; clears when you open it), **Idle** and **Inactive** (not open). It is a heuristic read once a second (see `src/activity.js`).
- **Ctrl+F** finds text in the page: Enter and Shift+Enter step through matches, Aa matches case, Esc closes.
- **Rename** a finished download from its balloon (Rename), the Downloads panel or its right-click menu. It renames the file in its folder and never overwrites another file. If the name is taken, the file gets a number (`name (1).ext`), its row shows **File exists** in red next to the size, and **Rename existing?** takes the place of the date and time. Both go 6 seconds after the pointer leaves the row (they wait while it is over the row; coming back restarts the count). Clicking **Rename existing?** gives this file the name you typed and moves the file that had it to `name (1).ext`; if that other file is also in the list its entry follows it, otherwise it is renamed on disk only. If the other file cannot be renamed (for example another program has it open) nothing changes.

## Added in v18

- **Notes panel** is plainer: just the list and an "Add a note" line (Enter adds). It grows with its notes and only scrolls once it reaches the height of the accounts panel. Floating boxes (notes, find bar) are see-through around their shadow, so no dark square corners.
- **Accounts / All notes tabs**: the header of the accounts panel has two icon tabs, **Accounts** and **All notes**. All notes replaces the list of accounts with the notes of every account, grouped under the account's name, with a search box (the note or the account name). Clicking a note selects its account and switches back to the Accounts tab (a note with a link also opens it). Arrow keys move between the tabs.
- **Back and Forward** (right of the tabs): step through the accounts you selected, like a browser's history. Each website tab has its own trail, kept in memory only (empty when the app opens). Selecting a new account after going back drops what was ahead. A closed account opens again when you step to it; a removed one is skipped. Logic in `src/trail.js`.
- **Downloads**: **Open extracted** is a split button (the arrow offers **Open & delete zip**). **Delete** moves a finished file to the Recycle Bin / Trash and removes its row. A finished file can be **dragged out of the panel onto a page's upload area** (uses a real file drag, like dragging from Explorer).
- **New windows on the same website**: a balloon asks Open here (this account) or New tab. Settings > General can make either the standing choice. Other websites still open in a new tab.

## Added in v19

- **Accounts panel**: only the list scrolls (the tab icons, the All notes search box and the build line stay put). The Unassigned session is the first row of the Accounts tab, and the build line sits flush at the bottom with no gap.
- **Downloads panel**: actions are flat icons with tooltips (show in folder, rename, remove from list, delete; pause, resume, cancel while downloading); the header's open-folder and clear-all are icons too. There is no Open button: click the file name to open it. Programs and scripts (.exe, .bat, .ps1 and similar) are never run from the browser, so clicking their name shows them in their folder.

## Roadmap (not built yet; also listed in Settings > About > Planned)

- **A different VPN for each account**: Private Internet Access (PIA) integration so each account session can use its own VPN. A future idea.


### Saved logins, console and links
- Click a username or password box and the saved logins for that exact site are offered. **Ctrl+Shift+L** (or the menu, or right-click in a
  box, **Use a saved login…**) offers them on request on any https page. After choosing one on a username-only step, its password is
  filled on the next step of the same site.
- **F12** or **Ctrl+Shift+I** (menu: **Developer console**) opens Chromium's developer tools for the page in front. Its Console tab runs
  JavaScript on that page, as that account.
- Right-click a link for **Open link in system browser**.
- Zips are extracted into a folder named after the zip.
- Skills for Claude live in `skills/` (multi-account-login, chat-handover, work-in-bulk, single-file-build-pipeline, universal-search-ui, settings-ui).

### Sizes, resources and sign-in
- Drag the right edge of the accounts list, the left edge of the docked panel (Downloads, Saved passwords, Saved sessions), to resize them. Arrow keys work on a focused edge. Sizes are remembered.
- Click **CPU / RAM** beside the address bar to open **Settings, Resources**: this computer's memory (used by the system and other
  programs, used by this app, free), the app's total, then each tab. Click a tab to see each of its accounts.
- A sign-in is recognised from the site's login cookies and storage, and also from the page itself showing an account menu or a Log out
  link. An account is shown as Working while its page is loading, playing sound, busy, or says it is working (for example a chat that is
  streaming a reply or showing a Stop button).
- Right-click a selected word (or a misspelled one) for **Synonyms**, and for **Define** (its definition in a small popup, with a Copy button).
  **Define is left out only for a word that is spelled wrong**: the app asks the page's own spell checker (Chromium's, with the words you
  added), so a misspelled word gets Spelling and Synonyms but no Define. If the spell checker does not answer (0.8 s), Define is still offered. Define does not depend on the Synonyms setting.
  Settings, General, **Dictionary** picks the source for both: **Datamuse** (default), **Free Dictionary API**, **Wiktionary** (its English
  entry for definitions, its "Synonyms" lists for synonyms) or the **Built-in offline dictionary** (about 83,000 words with definitions, from
  Princeton WordNet 3.0 in `src/data/definitions.json.gz`, and 27,000 with synonyms from the MIT `synonyms` package; nothing is sent).
  Online sources are sent the one word only, never a page address or account. A definition is fetched only when Define is clicked.
  Turn both off with **Definitions and synonyms** in the same place. `tools/build-dictionary.js` rebuilds the offline file from WordNet's files.
- The right-click menu has flat line icons (`src/menuicons.js`; PNGs for a light and a dark menu in `assets/menu-icons/`, made by
  `tools/build-icons.js`). **Add to dictionary** is at the bottom of the **Spelling** submenu, below a divider.
- **Search settings**: the box in the header of the Settings window finds a setting by name, by what it does ("night" finds Mode) or by its
  choices, and by theme name. Results are grouped by category, the rail shows a count for each category, Up/Down and Enter choose, **/** focuses
  the box, the first Esc clears it and the next closes Settings. Choosing a result opens its page, scrolls to the setting and highlights it for
  about 2 s; it never changes the setting (a theme result fills the gallery's search and does not apply the theme). The list of settings is
  `src/ui/settingsindex.js`; `tests/settings-index.test.js` fails if a row on the page (`data-sid`) and an entry in the list disagree.
- **Use a saved login…** in the right-click menu of a text box appears only on an https site that has a saved login (Ctrl+Shift+L and the main
  menu work anywhere).
- **Settings, Status guide** explains the rings, dots and bars on the account rows. **Settings, Diagnostics** shows why a sign-in is or is not
  detected (cookie names and flags and what the page shows, never values) with a Copy report button.
- **Settings, Resources, Free memory** (per account, per tab, or for everything not in view) unloads pages to give their memory back. Accounts stay
  signed in and load again when opened; the page in view is reloaded instead; nothing is freed while a download is running.
- If a download balloon does not appear, `startup-error.log` in the app's data folder says why.

## Added in v26
- **Settings, Appearance (and every other Settings page)**: a radio button now shows your choice on the first click. The page used to redraw before the app had sent its new state, so it drew the old value until the next click. It now asks for the current state first.
- **Downloads panel**: a **Copy download link** icon on every item that has a link (also while it downloads, and after the file is gone). A link kept from an earlier run has lost its part after the `?`; the panel says so.
- **Heat colour behind CPU and RAM** beside the address bar. Clear while the computer has room, a pale yellow from 30% load, then orange, then solid red at 100%. The numbers are still this app's own use; the colour is the whole computer's (CPU busy, memory in use). Point at it for both. The text colour is picked so it stays readable on any theme.
- **Settings, Resources, Free memory automatically** (off by default). When the computer's memory use is above the limit (50 to 98% in half-percent steps, default 85; it is checked every second once use is at or above 90%, otherwise every 3 seconds), the account used longest ago is unloaded first, one at a time, with a pause between so memory can settle, until use drops below the limit. Never unloaded: the page in view, a page that is loading, playing sound or working (a chat writing a reply), an account with nothing saved to come back to, or one used in the last 2 minutes. Nothing is unloaded while a download runs. One notice sums up each spell of freeing.
- **Settings, Resources**: each account shows **when it was last used** ("In view now", "Last used 12 min ago"). The time is when the account was last in view in the focused window, saved when you switch away and once a minute while in view.
- Tests added: `tests/heat.test.js` (colour ramp, readable text, time-ago wording), `tests/autofree.test.js` (order, what is skipped, limits, saved settings), and a download-link check in `tests/downloads.test.js`.

## Freezing, restoring and the RAM figure (v31)
- **Freeze accounts you are not using** (Settings, Resources; off by default). After the chosen time (2 minutes to 1 hour) since an account was last viewed, its page is frozen: it keeps everything but stops running, so it uses no processor time and Windows can move its memory to the page file. Optionally ("Let go of spare memory first", on by default) the page first runs a garbage collection (`HeapProfiler.collectGarbage`; tested in Electron: a 350 MB test page returned to about 100 MB). It thaws as soon as the account is selected. Never for the account in view, or one that is loading, playing sound, working or has a sign-in popup. Resources shows "Frozen (was 412 MB)" on the account. It uses the page's debugging protocol (`Page.setWebLifecycleState`) in `freezeSession` in `src/main.js`. `Memory.forciblyPurgeJavaScriptMemory` is deliberately **not** used: tested in Electron, it stops the page for good. In the same test a page that was still shown was **not** frozen by `Page.setWebLifecycleState`, so after asking, the app pings the page; if it answers, Resources shows "Could not freeze (the page kept running)" and the page is left alone. Whether a hidden page freezes on Windows is unverified (the test machine had no real window visibility). Notifications from a frozen account do not arrive until it is opened.
- **Keep where you were** (Settings, Resources; off by default). When memory is freed by unloading an account, the page's scroll position and the text of ordinary text boxes are kept in memory (never on disk) and put back after it loads again, only into boxes that are still empty after 2 seconds, never into password/card/code-like boxes or rich editors, and not at all once you have clicked, typed or scrolled. Pages that scroll inside a panel rather than the whole page are not restored.
- The **RAM** figure beside the address bar reads like `13% of 63%`: this app's share, then the whole computer's memory in use. A thin bar under it shows the same: the coloured part is this app (green to red as the computer fills), grey is every other program, empty is free. The tooltip has the sizes and the breakdown.
- **Start-up test** (`tests/startup.test.js`): loads `src/main.js` against a fake `electron` and fails on any start-up error, including two IPC handlers with the same name (which stops the real app opening). `tests/ipc-channels.test.js` also checks `call()` channels and duplicate handlers.

## Added in v35
- **Header CPU and RAM checkboxes** (Settings, Resources, Header). *Show CPU use in the header* is off by default, *Show RAM use in the header* is on. With both unticked the whole readout is hidden. CPU now reads like RAM: this app, then the whole computer (`5% of 22%`). Stored as `showCpu` (true only when ticked) and `showRam` (false only when unticked), so an older settings file behaves as before except that CPU is hidden.
- **Alarm and colour for an account** (right-click an account > *Alarm & highlight…*; named "Alarm and colour" in v35). Every part is optional: **In (minutes)** or **At (time)** (typing in one empties the other; a time that has passed today means tomorrow), a **background colour** (8 presets, any colour, or none), and **Play a sound when the time is reached** (needs a time). Rules:
  - Colour only (no time): the colour stays until cleared (*Clear* in the overlay, or *Clear alarm & highlight* in the menu).
  - With a time: the colour shows until the time, then it is removed. The row pulses, the taskbar button flashes and, if asked, two soft tones repeat every 2 seconds, until the alarm is switched off.
  - Switching off: any touch of the account row (pointer move or hover, press, focus, right-click). If that account is the one showing, the row does not count; a real touch of its page does (pointer move, press, key, wheel, touch; never an event made by a script). Touches in the first 1.2 seconds are ignored so movement already under way does not stop it. After it is switched off nothing is kept.
  - **Countdown**: the soonest waiting alarm of any account is shown in minutes (`Next alarm in 12 min · Work`) above the build time with a divider; a ringing one shows `Ringing: Work` instead.
  - Saved with the account, so alarms survive a restart. One that came due while the app was closed rings as soon as the app starts. Text colour on a coloured row is black or white, whichever has more contrast.
  - Code: `src/ui/alarm.js` (pure rules), `alarmTick`/`ackAlarm` in `src/main.js`, `alarmDialog` and the sound in `src/ui/ui.js`, the touch reporter in `src/sitepreload.js`.
- **Fixed: account text went blank on hover.** A leftover rule (`.item:hover .text{padding-right:48px}`) reserved room for hover buttons that no longer exist, so the name was cut short on hover (measured 153 px to 105 px).
- **Less space above the Accounts and All notes buttons** (22 px to 4 px).
- Tests: `tests/alarm.test.js`.

## Added in v36
- **Alarm & highlight overlay, redone.** The name changed (it was "Alarm and colour"). A segmented choice: **No time** (only the highlight colour, kept until cleared), **In** (minutes from now: 5, 10, 15, 30 min, 1 h, 2 h buttons or any number) and **At** (a time of day: large hour and minute pickers, with AM/PM in 12-hour locales, and a line saying whether it rings today or tomorrow). Highlight colour and Play a sound as before (a sound needs a time).
- **Alarms are saved and shown as a time.** An existing alarm opens on its clock time, not on minutes left, and says "Set for 3:30 pm (today, in 12 min)". The countdown above the build time is unchanged (minutes).
- **Reuse an alarm**: chips for the alarms already set on other accounts and the ones used lately (kept as `recentAlarms`, six at most, no repeats). Choosing one fills the form (time, colour, sound); nothing is set until Set is pressed.
- **Load all accounts** (the round-arrow button left of Back, in the Accounts panel header). Opens, one at a time (a second apart), every account of the website tab that is not loaded (Closed ones, including those unloaded to free memory). Accounts already open are left alone (reloading could lose typed text); the account in view stays in view. Each loaded account counts as just used for Free memory and Freeze, so those do not undo it at once. A notice at the end says how many loaded and which could not. The button spins while it runs. Code: `loadAllAccounts` in `src/main.js`.
- **Extract and delete leaves a folder, not a dead zip.** After *Extract, open the folder, then delete the zip* (or *Delete the zip* later), the zip's entry in Downloads becomes the extracted folder in the same place: folder icon, the folder's name, "Folder · size · from name.zip", the original date and source. Open and Show in folder act on the folder, Rename renames it (a dot in a folder name is not an extension) and Delete sends it to the Recycle Bin / Trash. A folder cannot be dragged out of the panel. A zip that was never extracted still shows "File was moved or deleted" after its zip is deleted. Stored as `isDir` and `extractedFrom` in the download record.
- Tests: `tests/v36.test.js`; `tests/downloads.test.js` updated for the folder entry.

## Added in v37
- **Open closed accounts** (the button left of Back in the Accounts panel; called *Load all accounts* in v36). Tooltip: "Open closed accounts". It opens every account of the website tab that is not open (Closed ones, including those unloaded to free memory), **15 at a time** with a one-second pause between batches. Accounts already open are left alone (reloading could lose typed text). The icon is now a window with a plus (it was a round arrow, which looked like Reload), the button is greyed out when nothing is closed, and it pulses while it works. The messages say "opened". Code: `loadAllAccounts` and `LOAD_BATCH` in `src/main.js`; the channel is still `tab:loadall`.
- **Fixed: a gap before "highlight" in the account right-click menu.** On Windows a single `&` in a menu label marks a keyboard shortcut and is hidden, which left a double space. The labels are now `Alarm && highlight…` and `Clear alarm && highlight` (a real & is written `&&` in any native menu label).
- **Spelling suggestions on hover** (Settings, General, *Spelling suggestions on hover*; on by default). Rest the pointer on a misspelled word in a text box, text area or editable page area (about 0.45 s) and a small list of suggested spellings (six at most) appears under it, with *Add to dictionary*. Click a suggestion to replace the word (inserted like typing, so Undo works). It closes when you move away, press a key, scroll or press Escape. Not offered for: acronyms, camelCase names, words touching digits, addresses and paths, password boxes, boxes with spellcheck off, or text boxes that are scaled or very long (over 20,000 characters).
  - How: `src/sitepreload.js` (end of file). The page's own spell checker is asked about the one word under the pointer (`webFrame.isWordMisspelled`, `getWordSuggestions`). A text box cannot say which word a point is over, so its text is laid out again in an off-screen copy and the pointer is looked up there. The list is drawn in a closed shadow root with constructed styles. Only the main frame of an account answers (`spell:hover-on`, `spell:add` in `src/main.js`).
  - **Untested in the real Electron app and on Windows** (checked in headless Chromium with a stubbed spell checker: text area including wrapped lines, single-line box, rich editable area, replace, Add to dictionary, closing).
- Tests: `tests/v37.test.js` (the word rules are run straight from `sitepreload.js` between the `SPELLHOVER-PURE` markers); `alarm.test.js` and `v36.test.js` updated for the `&&` labels.

## Added in v38
- **Timed actions** (account right-click menu → "Timed actions…"): per account, a list of steps (click, type text, press a key, wait, wait for something, go to an address on the same site, scroll) run at a chosen time (daily, chosen days, or once). Build the steps by hand or press **Record** and use the page normally; passwords, one-time codes and card boxes are never recorded.
- Input is real mouse/keyboard input from the app, not injected page scripts. Elements are found again by label/text/name each run; a step that can't find its element stops the run with a message.
- Run log (last 20), **Run now / Test**, **Stop**, 5-minute-style safety limits (max 60 steps, overall time cap).
- Settings → Timed actions: show/hide the account while running, notifications (failures/always/never), open closed accounts automatically, pause if missed, catch-up window (default 10 min), keep the computer awake.
- Limits: `<select>` dropdowns and iframes are not supported; a form with no submit button won't submit on Enter; a hidden account may miss a leading key press before any click.

## Added in v39
- **Fix:** the Resources page in Settings (and the RAM/CPU readout button that opens it) did nothing in v38, because a shared helper had been moved out of its reach. Fixed, and a test now draws every Settings page.
- **Alarm & highlight** now starts on "No time".
- **Settings → Appearance → Selected account:** choose how the viewed account is marked: fill + edge bar + bold (as before), fill only, edge bar only, outline, or bold name only.
- **Account list:** rows keep their size and the list scrolls when there are many accounts, instead of squashing them.

## Added in v40
- **Selected account** (Settings → Appearance) is now a set of tick boxes: filled background, bar on the left or right edge, outline, bold name, name in the accent colour, underlined name, dot or arrow before the name, ring around the picture. Tick any mix. The default is the old look (fill, left bar, bold).
- **Timed actions, "If the app was not running at the time"** has a new choice, "Just run it, however late".
- **Schedule:** no tick box. "Add a schedule" then Save turns it on; "Delete the schedule" takes it off (the steps stay). A small clock at the top left of an account's picture shows a timed action is on; it pulses while running.
- **Recording** now lists the last steps live in the bar at the top of the accounts panel.
- **Pick steps…** records without the website getting any input: your clicks are caught by the app and become steps. "Add text" and "Add key" in the bar add typing and key presses. (Mouse movement and scrolling still reach the page.)
- The dialog explains the "While it runs" choices.

## Added in v41 (and v42, which only fixes an out-of-date test)
- **Alarm & highlight:** a "Recent colours" row under the standard colours holds the non-standard colours you used lately (newest first, up to 8).
- **Timed actions dialog:** opens on Schedule "Once" (set a time to turn it on; "No schedule" takes it away). One **Record steps…** button, with a tick box "Do not send my clicks and typing to the website while recording" that is ticked by default.
- Recording only changes a draft: when you press Stop the dialog comes back with your schedule as you left it and the new steps added. **Save** sets everything; **Cancel** (or Discard in the recording bar) sets nothing. (Run now and Test still save first, because they run what is saved.)
- Removed the separate "Pick steps" button (it is now the tick box).

## Added in v43
- **Once:** a "Once" timed action loses its time after it runs (or is missed), which removes the clock icon. The steps and the account's recent runs stay. Run now / Test do not remove it.
- **Record** closes the dialog immediately ("Starting the recording…"); if it can't start, the dialog comes back with your draft.
- **Recording without input to the website:** clicks, typed text and keys (Enter, Tab, arrows) are all recorded, and the website receives none of them, so text never appears in the box. Typing into a password-type box is not recorded.
- **Pasting a time** into the Timed actions window (when the cursor is not in a text box) sets the time ("9:15 pm", "at 9am", "21:30").
- **Settings → Timed actions → Timed action log:** what ran since the app started (scheduled, run now, test, missed). Memory only; cleared when the app closes; "Clear log" button.
- **Selected account:** two new styles: filled on the left half or the right half only, split by a 45° divider through the middle of the row.
- Several actions set for the same time run one after another (in account order), not together.

## Added in v44
- **Spelling** (page right-click menu on a misspelt word) is now the last item, below a divider.
- **Timed actions run at the same time** for different accounts (up to 4 together; more wait their turn). Runs that are *shown* (account on screen while it runs) take turns, because only one account can be on screen.
- **Settings → Timed actions → Start delay** (default 30 seconds): scheduled runs wait this long after their time. Run now / Test start at once.
- **Timed actions window:** a **Clear time** button (Save then removes the schedule and keeps the steps), a **Today** button beside the date, and **Copy steps from…** another account's timed action (added to the end of this list; Save keeps them).

## Added in v45
- **If a timed action fails** (Settings → Timed actions): *Refresh and try again once* is the default; also *Do not try again* or *twice*. A retry loads the page address saved with the action (or reloads the page if none) and runs the steps again from the start. The run log notes it. "Only try again if nothing has been sent yet" (on by default) skips the retry when the failed run had already pressed Enter or clicked after typing.
- **Page address:** the Timed actions window saves the page the account is on when it is opened (shown with "Use this page" and "Clear"). Recording does not change it.
- **Pasting an AM time** for today when that time has already passed sets the date to tomorrow.
- **Half-filled selected row:** one side is the accent colour (stronger), the other side is the account's own highlight colour (or the pale accent if it has none).

## Added in v46
- **Settings reorganised into eight pages:** General (new tabs, search engine, tabs and windows, downloads), Spelling and words, Timed actions, Privacy and sign-in (history, saved passwords, the sign-in check), Appearance (mode, theme, accent, custom themes, reset), Layout and accounts (density, selected-account styles, corners, text size, motion), Memory and speed (was Resources) and Help (about, planned, status guide). Settings search finds each setting on its new page. The old names (About, Status guide, Diagnostics) still open the right page.
- **Accent side of the two-halves row** is selectable (Layout and accounts): swatches, a custom colour, or "Use the app accent".

## Added in v47
- **The saved page is loaded before a timed action runs.** No setting. If the account is on a different page from the one saved with the action (the `#` part and a trailing `/` don't count; path and query do), the saved page is loaded once, the run waits for it, pauses about 1.5 s, and the run message says "Loaded the saved page first". If it can't load, the run stops with a clear message. This applies to scheduled runs, Run now and Test, and only to the account's own website.
- **Fix: the saved page address was not being kept when you pressed Save**, so "refresh and try again" had nothing to load. It is kept now.
- **Failure diagnosis.** When the Timed actions window opens, a small survey of the dialogs on the page is saved (names, up to 160 characters of text, up to 8 button names; never the page's HTML). When a run fails, the page is surveyed again and the message says what is new, what covered the target and the dialog's buttons, e.g. "New: dialog ‘Upgrade to keep chatting’ (‘You hit your 5-hour message limit…’). It was covering ‘Write your prompt’. Buttons: Upgrade, Close." Shown in the run log and the account's recent runs.
- **Skip this step if it isn't there** on Click, Wait for and Type (with a box named). Waits 3 s (or the step's own time), then carries on if the element is missing or covered. Stop still stops.
- **Close any dialog** step: up to 3 passes; clicks a Close / Dismiss / No thanks / Not now / Maybe later / Got it / × button of a dialog, or presses Escape if it has none. Never fails.
- **Usage limits**: if the page shows a limit message, the failure says "Limit reached: …" and the run is not retried (trying again can't help). Nothing is rescheduled.

## Added in v48
- **Screenshots of a failed timed action.** Settings > Timed actions > "Keep screenshots of a timed action that fails" (on by default). The run takes a small picture of the page at the start and after every step, including the step that failed. If the run works they are thrown away; if it fails they are kept, in memory only (never saved), for the last 10 failed runs. A hidden account is woken for a moment for each picture (a hidden page's picture would otherwise be an old one). Open them with the **Screenshots** button beside a failed run, in Settings > Timed actions > log or in the account's Recent runs. Previous / Next (or the arrow keys), and **Save all as a web page** writes one .html file with every picture and the failure message inside.
- **Double-click to correct a word.** Double-click a misspelled word in a text box and it becomes the first suggestion. Words spelled right, or with no suggestion, are left alone. Ctrl+Z undoes it, and a short message names the change. Settings > Spelling and words > "Double-click to correct a word" (on by default).
- **Spelling corrections log.** Every word you correct with the right-click menu, the hover list or a double-click is recorded: date and time, the misspelt word, what it became, how, and the account. Kept on this computer (up to 1,000). Settings > Spelling and words > Spelling corrections: **Export as CSV** (opens in Excel; cells starting with = + - @ are made safe) and **Clear log**.
- The failure message now says "It was covering ‘<the thing the step wanted>’" (v47 named the dialog by mistake), and a limit dialog's text is not repeated.
- The Recent runs message limit went from 300 to 600 characters so the diagnosis fits.

## Added in v49
- **Recent runs now sits under the Clear / Test / Run now / Cancel / Save buttons** in the Timed actions window.
- **Page address warning.** Under the Page address the window says plainly when the saved page is not the page the account is on now: a different page ("it will load the saved page first"), a different website ("it will not be loaded, the run will use the page the account is on"), nothing saved, or a quiet "Matches". It is checked when the window opens and every 2 seconds while it is open, and Use this page clears it.

## Added in v50
- **The clock icon on an account is now a button.** Click it (or press Enter / Space on it) to select the account and go to the page its timed action runs on. Nothing is loaded if the account is already on that page (the `#` part and a trailing `/` don't count), or if the saved page is on a different website from the one the account is on; a short message says which.

## Added in v51
- **Alarm and Highlight are now two entries and two windows** in an account's right-click menu. **Alarm…** has the time (No time / In / At), the sound and Reuse; **Clear alarm** removes only the time. **Highlight…** has the colour, the recent colours and a tick box **Remove the highlight when the alarm goes off** (on, as before); **Clear highlight** removes only the colour. Each window leaves the other half as it is. Unticked, the highlight stays after the alarm has been dealt with, until you clear it. With no alarm time the highlight always stays until cleared (the tick box is greyed).
- Setting a colour that is already on the account no longer moves it in Recent colours.
- **Open closed accounts** (the button left of Back) now opens an account that has a timed action on the page that action was saved on, instead of its last page. Only for that button, and only when the saved page is on the same website the account would have opened on.

## Added in v83
- **Highlight** in an account's menu (and for several picked accounts) is now a submenu: **Clear highlight** (greyed when there is nothing to clear) and **Colour picker…**.
- **Colour picker** (the column panel): the first column is **Recent**, the last 8 colours you used from any column or from Other colour…, newest first. The old row of recent swatches and the Clear button are gone from the panel.
- A new **Neon** column with 14 colours.

## Added in v82

- **Unzip and Zip follow "rename the existing file automatically".** On: the new folder or zip takes the plain name and the existing one is numbered, with Revert. Off: the new one is numbered and the row offers "Rename existing?". Unzipped folders are now numbered from (1), as downloads are.
- **Something is open:** when a rename is refused, the row says it may be open in another program and offers **Retry** and **Keep as is** until the app closes. A program that does not lock its file cannot be detected.

## Added in v81

- **Same file, downloaded again:** when a finished download is byte for byte the same as a file in the download folder or the list, the new copy is deleted, the existing file keeps its name, and the new list entry points to it ("already had this file"). Empty files, folders, and files the app makes itself are left as before. Renaming moves every entry of the file; deleting removes only that entry while another still uses the file.
- **Highlight…** opens a panel with three columns: Standard, Pastel and More, with Clear highlight, recent colours and Other colour….

## Added in v80

- **Capture site** now saves AudioWorklet modules and shared worker scripts. The browser does not let the app read these, so they are downloaded again at Finish.
- `README.txt` in the zip lists every file the capture saw the page ask for and did not save, with the reason, and every file downloaded again. Files that a shared worker loads for itself are not seen.
- **Taskbar icon (Windows):** pointing at a draggable file no longer removes it, and the 6-second safety timer can no longer be cancelled for good.
- **Settings** shows the build number (v80) as the version.

## Added in v79

**Capture site.** One menu entry replaces "Save this site's files", "Record and save while I use the page" and "Record site traffic…". It reloads the page and records while you use it. **Finish capture** writes one zip to Downloads, `capture <website> <date time>.zip`, holding `README.txt`, `traffic.md` (blanked) and `site/` (pages and files, **not** blanked).

- Every page you visit and every frame, including frames from other websites, is saved. Each different screen is copied to `site/screens/`, numbered, up to 30. A screen that differs only in its text or in what is drawn on a canvas is not counted as different, and canvas drawings are blank in the saved pages.
- Closing the tab during a capture writes the zip with what had arrived. Closing the app does not.
- Audio and video that arrived in pieces are fetched again in full.

The Site traffic tab is gone, with its request list, timeline and editable export. Its "Remove the website's address" box is now in Settings (General, Capture site).

**Zip a folder** in Downloads: the zip takes the folder's place and the folder goes to the Recycle Bin / Trash.

## Added in v78

**Web Workers.** What a page loads and sends from inside a Web Worker (and from workers it starts) is now saved by both save entries and recorded by the traffic recorder, with the same size limits and blanking. The worker scripts are saved too. Shared workers belong to the browser rather than the tab and are still not seen.

**Remove the website's address.** A box on the Site traffic tab, ticked by default, for the export and the timeline: the website's domain becomes `site.example` (subdomains keep their first part), its name on its own becomes `site`, and the file is `site-traffic.md`. Other companies' domains are left, and so is the saved site folder.

**Timed actions.** Hovering the clock shows the time and the page name.

**Closing** the app (window close or Exit) asks first, and says what would be interrupted.

## Added in v77

**One capture.** The menu entry is now **Record and save while I use the page**. It reloads the page, records the site traffic from the first request while saving the site's files, and keeps going while you use the page. Press **Finish** and you get two things in Downloads: the saved site folder, and a traffic export (`site-traffic <website>.md`). Cancel writes neither. The export has text and ids blanked as before; the saved folder is **not** blanked, so do not share it if the page showed private things. Record on the Site traffic tab and **Save this site's files** still work on their own.

**Several accounts at once.** Ctrl+click (Cmd+click on a Mac) accounts to pick them; the one already showing is included. Shift+click picks a run. Right-click a picked account for Highlight, Open, Close, Log out and Remove for all of them. A plain click or Esc clears the picks. In the collapsed column, Ctrl+click the card that appears on hover.

**Unzipping** no longer opens Windows File Explorer (or the Mac / Linux file manager). The button is now **Extract and delete zip**, and **Open the extracted folder** opens it in the app's own explorer.

## Added in v76
- Clicking an account's **avatar** shows the account on the tab's starting address. Clicking the rest of the row works as before. In the collapsed column, click the avatar for the address and the name that slides out to just show the account.

## Added in v75
- **Zip folder** in the file explorer now replaces the folder with the zip. The folder goes to the Recycle Bin / Trash. A folder holding links is kept.
- **Delete** in the file explorer (right-click, or the Delete key), for one item or a selection. Asks first; items go to the bin.
- A saved site has `clicked.html` (the page as you left it, including what you typed, never passwords) and `refreshed.html` (after a reload), both without scripts, plus `original.html`. `index.html` is gone.
- **Save while I use the page** (main menu): reloads, keeps capturing while you click around, and writes the folder when you press **Finish**. Pop-ups and new tabs are not captured.
- `original.html` opened from the explorer is served like its own website (using `site.json`). Anything needing the real server still does not work.

## Added in v74
- **Save this site's files** now keeps files the page's code fetches (models, textures, sounds, fonts, archives…), recognised by their contents. Data replies (JSON, text) are still left out; a binary data reply can be taken for a file.
- 3D models are also copied to `models/` in the saved folder; a `.gltf` comes with the `.bin` and textures it names.
- Only what the page loads while it is being saved is caught. A model that loads after a click is not.
- **Size limits** are in Settings, General. Defaults: 4 MB per recorded reply, 100 MB per recording, 150 MB per saved file, 200 MB per saved site. You are warned when one is exceeded and can raise them 4x for one recording or one save.

## Added in v73
- **Save this site's files** (main menu). Reloads the page on screen, scrolls it, and saves it with the files it loaded to a new folder in Downloads (`site <address>`). Links to other pages are not followed.
- `index.html` is the page as it looked, with scripts removed. `original.html` is what the server sent, with its scripts; it may not work away from the website. Open either from the file explorer.
- Data requests are not saved. Sign-in, search and sending do not work in a copy. Anything not saved still points to the website. Stops at 2,000 files or 200 MB.
- **Nothing is blanked out.** A page saved while signed in can contain your name, messages or account details.

## Added in v72
- **Zip folder** in the file explorer (button on a folder row, and its right-click menu). Makes `<name>.zip` next to the folder; the folder is kept and nothing is overwritten.
- **Screen changes and your actions** are recorded with site traffic: elements added, removed, shown or hidden, and what you clicked or typed into (not what you typed). **Timeline** shows them with the requests, and the export includes it. Links between a request and a change are by timing only. Closed shadow roots, canvas drawing and other sites' frames are not seen.
- **Site scripts** (main menu, or the button on the Site traffic tab): your own JavaScript for one website. Off until you tick it; editing the code switches it off again. It runs in every account on that exact address (scheme, host, port), once per page load, apart from the page's own scripts. `sb.panel(title)` gives a floating box, `sb.el(tag, attributes, ...children)` builds elements.
- Only add scripts you have read and trust: a script can do anything you can do on that website. Check the website's terms allow automation.

## Added in v71

- **Drag folders onto websites.** Folder rows in the folder explorer and in the Downloads list can be dragged onto a page's drop area, alone or selected together with files. A site that accepts folders gets the whole structure; many upload boxes only take files and will ignore a folder.
- **For sites that only take files:** right-click a folder, **Select all files inside**. A bar appears with "Drag N files", covering subfolders too (the folder structure is lost). **Clear** removes it.
- A folder is refused if it holds a link that leads outside the opened folder, is broken or loops back, and a drag of more than 500 files is refused.

## Added in v70

- **Record and reload** (Site traffic tab): starts recording and then reloads the page, skipping the browser cache and service workers until you press Stop, so the first requests of the load are captured.
- **The page's HTML is now recorded** (each page load in the tab), including redirects. In the app you see the whole HTML (up to 2 MB). In the export the markup and visible text are left out, and only data built into the page as JSON (`<script type="application/json">` blocks and `window.NAME = {...}`) is kept, redacted like other data. Data built in some other way is not picked out.
- Recording stays on across reloads and moves to another website in the same tab.

## Added in v69

- **Site traffic recorder** (three-dot menu, "Record site traffic…"). Press **Record this tab**, use the website, press **Stop**. The side panel lists the page's data requests (fetch / XHR, streamed replies, WebSocket messages), with search and a view of each request and response. A red dot in the toolbar shows while it records. Images, fonts and scripts are not listed.
- **Export for AI** makes one file that groups repeated requests, shows the shape of the data and short samples. You see it first, can edit it, then Save to Downloads or Copy.
- **Redaction.** Cookies and sign-in headers are never stored. In the export, text becomes placeholders (`<text 12 chars>`, `<email>`, `<uuid>`, `<secret>`) unless it is clearly a protocol word (a type, role or status). Field names and the words in addresses are kept, so a name can still appear there: read it before sharing. The list in the app shows the real data.
- The recording is in memory only (1500 requests, 256 KB per body, 24 MB in all) and is gone when you press Clear or close the app. A tab being recorded is not frozen or unloaded to save memory.
- Not captured: service workers, frames from other websites, pop-up windows, and anything from before you pressed Record.
- Site plugins are not part of this version.

## Added in v68

- **Copy contents.** Right-click a text file in the folder explorer (txt, md, csv, log, json, xml, yaml, ini, HTML, CSS, code, or a file with no or an unknown extension that reads as text) to put its text on the clipboard without opening it. Not offered for folders, pictures, PDFs or binary files.
- It copies the whole file. Above 5 MB it says so and copies nothing. The viewer's "Copy all" now follows the same rule (it used to copy only the 256 KB shown).

## Added in v67

- **Unzipping no longer opens anything by itself.** The first extraction of a zip just adds the folder to the Downloads list (with Explore). Pressing the zip's button again once it is extracted still opens the folder, and "Extract, open the folder and delete zip" still opens it, since you asked for that.
- **Clicking a folder's name in Downloads opens the folder explorer.** The old behaviour is in the right-click menu as "Open in the system file manager" (and "Explore here" is there too).
- **Clicking a file's name in the explorer opens it in the system app** (programs and scripts are shown in their folder, never run). The text/picture viewer is now "View here" in the right-click menu.
- **Row buttons in the explorer** (on hover or keyboard focus, at the right end of each row): Open in the system app, Rename, Copy path, Show in folder, and for `.html`/`.htm` files "Open in a new tab".
- **Rename in the explorer:** F2 or the Rename button. The base name is selected. Enter confirms, Esc cancels. A name that is already used is refused (nothing is overwritten), and a name can't contain slashes or leave the folder.
- **HTML in a new tab:** the file opens as a page in a new website tab with its own empty session. The opened folder is served read-only on the loopback address under a random 128-bit path (`src/localsite.js`), so the page's relative pictures, styles and scripts work and it never gets `file://` access. A wrong Host header or token, `..`, and POST requests are refused. The tab is a normal website tab: it stays until you close it, and after a restart it needs closing because the server is gone.
- **Back to where a file came from:** a download now remembers the account (session) and the page address (origin and path only) it started from. Right-click any download, or any file in the explorer (which uses the source of the folder's download), for: From: website · account, Go to that account's tab, Open its page in that account, Copy the page address. Downloads from before v67 say "Source account not recorded".

## Added in v66

- **Folder explorer in the Downloads panel.** A folder row (an extracted zip, say) has an **Explore** button. The panel then shows that folder only: a path bar with an up button, folders first, then files, with size and date. Click a folder to go in. Ctrl/Shift+click selects several files. Esc, Backspace or Alt+Left go back one step. You cannot go above the folder you opened, and a link that leads outside it is shown greyed out and never followed. Big folders load 400 entries at a time ("Show more").
- **Drag into websites.** Drag a file (or the selected files) from the explorer onto a page's upload area. It is the same native file drag the download rows use. Folders cannot be dragged.
- **Viewers.** Click a text file to read it in the panel (monospaced, wrapped, the first 256 KB of a big file, with a note). Click a picture (PNG, JPG, GIF, WebP, SVG, BMP, ICO) to see it fitted to the panel; click it again for actual size. Binary files and pictures over 12 MB offer "Open in app" (programs and scripts are shown in their folder, never run).
- **Copy.** Text: Copy all, Copy selection (or Ctrl+C). Picture: Copy image (as a PNG). Both: Copy path. Right-click a row for Open in the system app, Copy path and Show in folder.
- Reading happens in the main process (`src/explorer.js`), which checks every path against the real opened folder, links followed. The panel only receives names, sizes, dates, text and picture data.
- Not included: copying the file itself to the clipboard (it can't be checked here on Windows).

## Added in v65

- **Rename the existing file automatically (Settings, General, Downloads).** Off by default. When on, a download whose name is taken takes the plain name as soon as it finishes, and the older file becomes `name (1).ext`. Renaming a file by hand to a taken name does the same.
- **Revert replaces "Rename existing?".** With the setting on, the row says "Renamed existing" with a **Revert** button, with the same 6-second timing. Revert puts both names back. It works until the app is closed, since the pairing is kept in memory.
- If the automatic swap cannot be done (the old file is open elsewhere, or the plain name belongs to a download still arriving), the file keeps its numbered name, the row says why, and nothing is lost.

## Added in v64

- **Zip again:** a folder row in Downloads (for example one made by "Extract, open the folder, then delete the zip") has a Zip again button. It writes `<folder>.zip` beside the folder (never overwriting: `name (1).zip` when taken) and adds it to the list as a normal zip download. The folder is kept. The zip holds the folder as its single top-level entry, so extracting it gives the same folder back. Symbolic links are skipped, a file over 4 GiB is refused (plain zip, `src/zipwrite.js`), and the zip is written to a hidden temporary name first, so a failure leaves nothing behind.
- **Recorder box:** while recording or picking steps for a timed action, the steps box is its own window above the page (`src/ui/recorder.*`, `recView`/`placeRec` in `main.js`), no longer a bar in the accounts panel. Drag it by its title bar (or focus the title bar and use the arrow keys; Shift moves further). It remembers where you left it (`recX`/`recY`), opens at the top right of the page the first time, stays inside the window, and is hidden while another account or a dialog is showing. Stop and Discard, the recent steps, and (while picking) Add text and Add key are in the box.

## Added in v63

- **Collapsed accounts column, header:** pointing at the selected tab button makes the other header buttons come out to its right as icons only (their names are tooltips). It replaces the stacked card with names from v61.
- **Scroll wheel over a collapsed avatar** scrolls the accounts list (the hover card is a window above the list and used to swallow the wheel). The card follows to the row now under the pointer.
- **Delete this page's note:** pointing at (or tabbing to) the page-note button (Hide / Unhide states) slides a delete icon out over the address box, to its left. Pressing it deletes the page's note and shows a toast with Undo (7 seconds; the note returns where it was, hidden or not).

## Added in v62

- **Downloads with a name that is already taken:** the file is still saved as "name (1).ext", and when it has finished its row says "File exists" with "Rename existing?", the same as after a rename that clashes. Pressing it gives this file the name the site asked for and renames the old file to "name (1).ext". Nothing is overwritten or deleted. The offer goes away 6 seconds after the pointer leaves the row (or at once when used), and is shown once per download. (The wanted name is kept in memory only.)
- **Highlight submenu:** Clear highlight is the first item (greyed out when the account has no highlight), then the colours.

## Added in v61

- **Accounts button is a three-state toggle:** hidden, then collapsed (avatars), then expanded, then hidden again. The picture shows the state and the tooltip says what a press does. The expanded width is remembered.
- **Collapsed panel header:** only the selected tab shows. Pointing at it (or tabbing to it) draws the whole header above the page with each button named: Accounts, All notes, Open closed accounts, Back, Forward.
- **All notes opens the panel out:** the list cannot be read in the avatar column, so a collapsed panel is drawn expanded while it shows. Choosing Accounts again (or a note, or stepping to an account) puts it back exactly as it was, collapsed or not. Nothing is saved for the temporary width.
- **Timed action badge stays** in the collapsed column and on the grown row (it was hidden when collapsed).
- **An account that opens starts on its first note with a link** (a link still on the website). Other accounts open where they left off.
- **Highlight is a submenu** of the account menu: the standard colours, the colours used lately, Other colour… (the full window) and Clear highlight. Clear highlight is no longer in the main menu. A colour chosen there keeps the alarm's time and sound.
- **Developer console:** the Styles / Computed / Layout rail now sits beside the pane it controls (DevTools forced its pane into a column, so the rail was above it and the content squeezed underneath). The checks that watch the console no longer search the whole DevTools page twice a second (they remember what they found), which is what made a page's HTML slow to appear; they also run every 250 ms (was 500) and never overlap.

## Added in v60

- **The accounts panel collapses to avatars.** Drag its edge narrower than 140 px and it snaps to a 64 px column of avatars (the arrow keys on the edge step between collapsed and the 180 px minimum). The names stay in the page for screen readers. Over 140 px it is the full list again, at least 180 wide.
- **Hover or Tab to an avatar and that row grows to the right** over the page, showing the name and status, like the developer console's icon column. The avatar does not move. Click selects the account, right-click is the account menu, and the notes window opens beside the grown row. It goes away when the pointer leaves the row or the row, checked against the pointer's real place on screen. The grown row is drawn by a window above the page (`ui/minirow.html`), since the page covers the app's own page.
- **The unassigned session's avatar is the same size as the others** (34 px, with the same row spacing).
- **No empty window when the console opens.** DevTools asks for a window of its own for the device toolbar's frame; that request is now refused, so no window is made at all (v57 and v59 hid it instead; that code is gone).

## Added in v59

- **Developer console icon in the toolbar,** after Search. It opens and closes the console like F12 (docked or in its own window, per the setting) and is highlighted while it is open. F12 and Ctrl+Shift+I still work. "Developer console" is removed from the three-dot menu.
- **Error count.** A red number on the icon's corner shows how many errors the page in front has logged since it loaded (failed requests and uncaught exceptions count; 99+ above 99). It starts again at zero on a new page load or reload, and follows you from account to account. The tooltip says the number in words.
- **Fix: the empty window no longer flashes** when the console docks. The stray device-mode window is now made see-through and moved off-screen as soon as it is created, instead of being hidden a moment after it appears.

## Added in v58

- **Fix: the copied time or date offer now appears over the page.** It used to be a card in the app's own page, which sits underneath the account's page, so it only showed when something (like opening Timed actions) hid the page. It is now a small window above the page (the same kind as the download and password boxes), bottom left, for about 20 seconds.
- **Update button for a time as well as a date.** Copy text with a time and, if the account has a timed action, the offer says "Update the timed action for … to run at 7:45 PM on this page?". **Update timed action** sets it and saves the page address in front as its page. A daily or chosen-days action keeps its days and changes its time; a one-off moves to the next time that clock time comes round (today, or tomorrow if it has passed). A date still moves it to that date (once).
- **Edit…** (or **Open Timed actions** when there is no timed action yet) opens Timed actions with the time and date filled in.

## Added in v57

- **Fix: an empty "DevTools" window no longer appears** when the console docks. Chromium makes a second window for its device toolbar; it is now kept hidden while the dock is open.
- **Hover names on the icon column.** Hover (or Tab to) an icon and only that button grows to the right, over the console, to show its name. The icon does not move and the 44 px column does not change. It narrows again just after the pointer leaves. Works for the panels, Select element, Device toolbar, Settings, Undock and Close.
- **Elements sub-tabs as a rail.** In the Elements panel, Styles, Computed, Layout, Event Listeners, DOM breakpoints, Properties and Accessibility become a column of icons down the left of that pane, with the same grow-on-hover names. If DevTools' layout is not recognised, its own tabs stay.
- **New notes go to the top** of the notes list (hover window and All notes). Existing notes keep their order; the notes window scrolls to the top after you add one.

## Added in v56

- **Copy a date, get an offer.** Copy text containing a date (14 Dec, Mon 14th December 2026, 14/12/2026 day first, 2026-12-14, today, tomorrow) in the page and a card appears. If the account already has a timed action, it asks "Update the timed action for … to run then on this page?" **Update** moves it to that date and time (once), keeps its steps and run log, and saves the page in front as its page. **Edit…** opens Timed actions with the date and time filled in. If the copied text has no time, the action's own time is kept. A date that has already passed is not offered. With no timed action, the card offers to open Timed actions with the date filled in.
- A copied time on its own still gets the v53 card.
- **Fix:** the copied-time card never appeared in the real app. Electron 45's `clipboard.readText()` in the main process returns a Promise, so the copied text was never read. It is now awaited. Found with the real-Electron probe `probe/clipdate.js`.
- Opening Timed actions from the card now fills in the copied time even when the account already has a schedule.

## Added in v55

- **Developer console docked beside the page.** F12 or Ctrl+Shift+I now opens Chromium's DevTools in a strip on the right of the page (the same strip the Downloads panel uses, so opening one closes the other). Chromium's row of text tabs is hidden and replaced by a column of icons: Elements, Console, Sources, Network, Performance, Memory, Application, Security, Lighthouse and Recorder, then Select element, Device toolbar and DevTools settings. The open panel is highlighted. Drag the left edge to resize.
- **Undock / Close** are at the bottom of the icon column. Undock opens the console in a window of its own; F12 closes whichever is open, and the next F12 docks it again.
- **Follows the account in front:** switching account moves the console to that account's page (what you had open in the old one is closed). It closes when the account in front has no page.
- **Settings > General > Developer console (F12):** Docked beside the page, with icons (default), or In its own window.
- If a future Chromium changes DevTools so the app cannot take over its tabs, the tabs are left alone and the column offers only Undock and Close.

## Added in v54

- **Change a tab's start address:** right-click a website tab > "Change start address…". A tab that has accounts can only move to an address on the same website (so claude.com can become claude.ai); a tab with no accounts can go anywhere. Its name follows if it was named after the old address.
- **claude.com** is now treated as the same website as claude.ai and anthropic.com. This is why "Save page as a note" refused claude.ai pages in a tab that started on claude.com.

## Added in v53

- **Save page as a note:** a button beside the address bar. It asks for a name and saves a note linked to the page you are on. When that page already has a note, the button becomes Hide note (and Unhide note when it is hidden).
- **Hidden notes:** each note in the hover window has a Hide button; the window says how many are hidden. The Notes tab has an "Include hidden notes" toggle, and hidden notes show dimmed with an Unhide button.
- **State change (right-click an account > State change…):** separate from Timed actions. Watch for an element (words on it, or a selector such as `#banner`) to appear, disappear or change, then run the account's timed action steps, show a message, ring the alarm and/or highlight the account. The page is checked every 2 s while the account is open; what is there when you save is the baseline; it fires at most once a minute and switches itself off unless "Keep watching" is ticked. It never opens closed accounts.
- **Copied time:** copy text with a time in it while the app is in front and a card offers "Open Timed actions" with that time filled in (a time already past today goes to tomorrow). The text is only checked, never kept. Settings > Timed actions can turn it off.
- **Alarm hidden from the account menu** unless Settings > Timed actions > "Show Alarm in the account menu" is on.
- **Timed actions window:** Steps and While it runs are on the right, divided from the schedule by a line.

## Added in v52
- **Hover notes window with many notes.** The window now always lies completely inside the app window (it used to hang a few pixels over the bottom edge when it was tall), the room for its scrollbar is always reserved (so the text no longer re-wraps, and the height jump, when the scrollbar appears or goes), and a position or size that has not changed is not applied again. The tallest it can be is slightly shorter than before.
- **"+" and Ctrl+T always open a fresh tab on the home page.** They no longer bring back a closed tab of the same website first. Typing a site's address (search box, address) still brings a closed tab back with its accounts.
