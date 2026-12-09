# Rhino Manager: programmer's manual

For whoever maintains or extends Rhino Manager. Kept up to date with each release. Read `docs/CODING-STANDARD.md` first: it is the rule book this code is checked against.

## 1. Shape of the program

Rhino Manager is a Node.js program (22.13 or newer; tested on the Node.js it is shipped with) with no outside packages. The package for first installs carries Node.js for Windows in `runtime/` (node.exe and its licence, unchanged from nodejs.org); the `.cmd` files use it when it is there and the PC's own Node.js otherwise, and every restart, shortcut and helper process uses the Node.js the program was started with (`process.execPath`). It serves a few browser pages to the PC it runs on and talks to EarthRanger's web interface.

```
browser pages  <-->  server.js  -->  core.js  -->  register, sightings, ...  -->  db.js (encrypted file)
                                        |
                                        +-->  er.js  -->  EarthRanger
```

- Nothing is stored in the browser except the session number of the tab, a note that the tutorial and release notes were shown, and whether the person keeps the menu pinned. The service worker keeps only the page that says the PC cannot be reached.
- Rights come from EarthRanger for the person signed in; changes in EarthRanger are made with that person's own token.
- Every visible word is in `app/lang/<language>.json`.

## 2. Files

| File | What it does |
|---|---|
| `app/server.js` | The web server: pages, sign-in, sessions, setup mode, `/api/<action>` |
| `app/core.js` | `api(action, body, auth)`: checks rights, runs the action, timers, start and stop |
| `app/context.js` | Settings with their defaults, and the shared state (register, log, boundary) |
| `app/db.js` | The register: SQLite in memory, saved as one encrypted file; change log; backup |
| `app/er.js` | EarthRanger: sign-in, account, forms, reports (paged), dropdown values |
| `app/ercheck.js` | The connection test, part by part |
| `app/register.js` | Rhinos: list, record, add, change, notch, mortality, removal, introductions (table `introduction`) and DNA samples (table `dna_sample`) |
| `app/places.js`, `app/erplaces.js`, `app/public/places-page.js` | Standard places: landmarks (`place`) and names typed in reports sorted out once (`place_alias`); matching, suggestions and grouping; the two choice lists in EarthRanger (`rm_place`, `rm_place_direction`) |
| `app/printouts.js`, `app/public/print-page.js` | The data and the pages of the three printouts: identikits, the notch sheet and the population summary (action `printout`, open to viewers) |
| `app/codes.js` | Notch numbers, calf IDs and old IDs (the `rhino_code` table) |
| `app/fieldwork.js`, `app/public/fieldwork-page.js` | The lists of rhinos to notch and to dehorn, and the dehorning records (table `dehorning`, each tied to its `immobilisation`) |
| `app/notch.js` | Ear-notch patterns by range state, which numbers each can cut, and blends (`BLENDS`: a home pattern for new numbers and the patterns of rhinos brought in) |
| `app/sightings.js` | Fetching reports, the intake checks, the review list |
| `app/quality.js`, `app/public/quality-page.js` | The faults of each ER report against the person who created it (table `report_quality`), the scores and the notes |
| `app/integrity.js` | Checks of the register against itself |
| `app/erlist.js` | Keeping EarthRanger's rhino dropdown in step, with a confirmed plan |
| `app/spatial.js` | Map analyses (methods and references in its header) |
| `app/boundary.js` | Reading shapefile, KML and KMZ; point-in-boundary; zip reading |
| `app/search.js` | The search |
| `app/settings.js` | Reading and changing settings from the Settings page |
| `app/help.js` | Release notes and manuals for the Help page |
| `app/import.js`, `app/sheet.js` | Loading rhinos from a spreadsheet: choice of sheet and row of headings, analysis of the columns, reading and transforming each row, notes and problems; reading .xlsx and CSV |
| `app/stats.js` | Counts for the Statistics page |
| `app/erform.js` | The standard sighting form: one definition for EarthRanger and for the preview |
| `app/offline.js` | Viewing while EarthRanger cannot be reached |
| `app/update.js`, `app/apply-update.js`, `app/zip.js` | Updates (section 8) |
| `app/setupweb.js`, `app/shortcuts.js` | The setup page's work; desktop shortcuts |
| `app/launch.js` | Start in the background, stop, restart, open the browser |
| `app/cli.js` | Commands with Rhino Manager stopped |
| `app/seed.js` | Loading a first register |
| `app/jobs.js` | Background work: started once per kind, followed by the pages with the `jobs` action |
| `app/alerts.js`, `app/public/alerts-page.js` | Alert rules, people and delivery settings; finding, sending, the bell and the history |
| `app/deliver.js` | Sending: SMTP (STARTTLS or TLS), Microsoft 365 (Graph `sendMail`), the Telegram Bot API and the WhatsApp Business Cloud API |
| `app/reach.js`, `app/public/reach-card.js` | Phone access through Tailscale Serve: finding the `tailscale` command, its state, switching Serve on and off for this PC only |
| `app/support.js`, `app/public/support.js` | Support reports: pointing at a part, removing rhino records, the preview, sending to the maker through the reserve's email settings |
| `app/public/shell.js` | The frame: sidebar (pinned or folded, kept per person), status bar, explanations behind (i), right-click menus, keyboard shortcuts |
| `app/public/family-page.js` | The family tree: mother lines, the tree from left to right with photos (or the ears, from `register.family()`'s `ears`, when there is no photo), details |
| `app/public/sw.js`, `app/public/manifest.webmanifest` | The installable page for phones and the "cannot be reached" page (`/offline.html`, made by `server.js` from the language file) |
| `app/ears.js`, `app/public/ears-page.js` | Ear photos (cleaned, encrypted files in `data/photos`) and versioned ear drawings |
| `app/signins.js`, `app/public/signins-page.js` | Sign-in log (`signin_log`), everyone who signed in (`person`), who is online (in memory, fed by `server.js`), teams (`team`, `team_member`) |
| `app/layout.js`, `app/public/database-page.js` | The register's layout for the Database page: tables, columns, keys, links (foreign keys plus `VALUE_LINKS`), row counts; never rows |
| `app/check.js`, `app/text.js`, `app/log.js` | Input checks, words, log |
| `app/public/` | The pages: `app.js` (most pages, forms, the progress window and the background-work bar), `period-filter.js` (the period filter every page with dates uses), `map-page.js`, `help-page.js`, `boundary-view.js`, `setup.js` |
| `tools/` | Checks and release tools |
| `tests/` | `run.js` against a pretend EarthRanger (`fake-er.js`) |
| `demo/` | Invented register and boundary |

## 3. The register file

- `data/rhino.db`: the SQLite database serialised, compressed and encrypted with AES-256-GCM. The key is `data/rhino.key`.
- Writes are atomic (written beside, then renamed).
- The change log is append-only and hash-chained: each line carries the hash of the one before, and `verifyChain()` shows any line altered afterwards.
- Ear photos are files in `data/photos/` (`<random>.rmp`: `RHINOPHO01`, IV, tag, then the picture encrypted with the same key). The register holds each photo's SHA-256, checked on every read. Photos are copied into the backup folder's `photos` folder once each.
- `data/settings.json`, `data/boundary.json`, `data/logs/` and `data/update/` sit beside it. Nothing in `data/` belongs in the repository or in a release.

## 4. Actions

Every request is `POST /api/<action>` with a JSON body and the session in `X-Session` (or `Authorization: Bearer <EarthRanger token>` from a program on the same PC).

- Read actions are in `READ` in `core.js`; anyone who may view rhino reports may use them.
- Review actions are in `REVIEW`; for people who may view, add and change reports of the rhino category (`reviewRhino` from `ER.me()`). A full fetch (`sync` with `full: true`) needs the same right.
- Change actions are in `WRITE`; superusers only. Reads meant for superusers (the change log, report quality) are there too.

Sign-in has two steps for an account with PIN profiles. `/api/signin` checks the password with EarthRanger, reads `/api/v1.0/user/me/profiles` and, when there are profiles, answers `{ choose, pending, profiles }` without a session. `/api/signin_pin` takes `{ pending, profile, pin }`, compares the PIN with the one EarthRanger gave (never sent to the browser), and opens a session that carries the profile id. Every ER call of that session sends the profile in the `USER-PROFILE` header (`PROFILE_HEADER`), so EarthRanger answers and records as that person. When EarthRanger lists no permissions for the profile itself, those of the account count.

To add one: write the function in the module it belongs to, validate every input with `check.js`, write a change-log line with `db().audit(...)` inside `db().tx(...)` when it changes anything, add it to `READ` or `WRITE`, add its words to the language file, and add a test.

## 5. How the main parts work

### Intake checks

`sightings.js`, `inspect()`: every reason a report cannot be trusted is collected (no rhino, no or impossible position, a time in the future, no observer, an ID not in the register, a rhino twice, an unreadable condition, impossible movement), and `storeEvent()` holds the whole report when there is any. A report corrected in EarthRanger clears its own review lines at the next fetch; a decision already made on a report stands. New checks go in `inspect()`, with their words under `review.` in the language file and a kind in `KIND`.

A report already stored and unchanged in EarthRanger (same `updated_at`) is left alone.

### Report quality

`quality.record()` keeps each report's faults against the person who created it in EarthRanger, taken from the report's history (`include_updates=true`). Only faults of capture count towards a score (`COUNTED` in `quality.js`); the first faults seen are kept even after the report is corrected.

### IDs

The ID in `rhino_code.code` is exactly the value of EarthRanger's dropdown: letters, digits and underscores only (`codes.CODE_PATTERN`, `codes.erValue()`). An ID is never reused. `codes.ownerOf()` also finds an ID written the old way with dashes. `codes.toErForm()` converts older registers at start-up.

### The EarthRanger dropdown

`erlist.js` compares the dropdown with the register and shows a plan; it is carried out only with the plan's token, so nothing changes that the person did not see. Values are added, renamed or switched off, never deleted. Afterwards register changes are mirrored one by one (`applyOps()`), unless the setting `ER_LIST_WITH_CHANGES` is off.

### Offline

`offline.js` keeps a salted scrypt hash of each person's password inside the encrypted register. While EarthRanger cannot be reached, a matching sign-in younger than `OFFLINE_DAYS` gets view-only rights; nothing can be changed.

### Background work

`jobs.start({ kind, label, work })` runs one job per kind; a second start of the same kind returns the running one. `work(report)` reports progress with `report(percent, step)`. The pages read `jobs` (every 1.2 s while something runs, every 20 s otherwise), draw the bar, and tell whoever waits for a kind (`waitForJob`) when it ends. A page is drawn again after background work only when the person is still on it with no form open (`refreshWhenDone`). Long storing gives way to requests with `jobs.breathe()` between batches.

### Alerts

`alerts.check()` runs each active rule's `findings()`. A finding has a `key`; it becomes an `alert_event` unless the same rule made one with the same key less than `repeat_hours` ago. Events of rules that send by email or WhatsApp are `pending` until `sendPending()` sends them, one message per rule, outside quiet hours. A new kind of rule needs: an entry in `KINDS`, a case in `findings()`, its words (`alert.kind.`, `ui.alerts.kind.`, `ui.alerts.kindHelp.`) and its name in `ALERT_KINDS` in `tools/check-text.js`. Messages never carry coordinates. Secrets are meta keys `alert_secret.*`, never returned by any action and never written to the change log.

### Who sees which alert

`alert_rule.audience` is `{teams, people}`. `alerts.rulesSeenBy(c)` gives the rule ids a person sees (all for a superuser); `inbox`, `markSeen` and `history` filter on it. Nobody chosen means superusers only. `recipient_teams` sends messages to team members whose `alert_recipient.username` matches.

### Sign-ins

`server.js` reports each session to `signins.js`: `started` (writes `signin_log` and upserts `person`), `touched`, `ended(sid, reason)`; refused sign-ins go to `refused`. The address is the socket's, or the first `X-Forwarded-For` when the request comes from this PC (the gateway). Sessions are never sent to the pages: `whoIsOnline()` gives a hashed reference, and `signins_end` ends a session through the function `server.js` registers with `setEnder`. Sessions are kept over a restart: `shutDown()` hands them to `core.stop()`, which writes them with the online entries to `data/sessions.rmk`, encrypted with the register key (`RhinoDB.keepBeside`). At the next start `core.start()` reads and deletes that file (`takeBeside`), `closeLeftOpen()` closes the log lines of the last run except those of kept sessions, and `server.js` takes the sessions back through `core.keptSessions()`, ending at once any that ran past the idle or time limit while stopped. A crash leaves no file, so after one everyone signs in again.

### The Database page

`layout.js` reads `PRAGMA table_info`, `foreign_key_list` and `index_list` for each of `TABLES`, and the comments in `SCHEMA`: a `--` comment line above a table or column is its explanation, so keep them up to date. Links the database does not enforce are listed in `VALUE_LINKS`; add one when a new table matches another by value. A new table also needs its group in `GROUPS` and its words `ui.dbview.t.<table>`.

### Ears

`ears.cleanPicture()` checks the type by its first bytes and removes hidden data without decoding the picture: JPEG APP1 to APP15 and comments, PNG text, time and EXIF chunks, WebP EXIF and XMP. The EXIF orientation is read first and kept in the register, so the page can turn the photo. `marksFromNumber()` draws a number under a pattern: the pattern's values split in half (left ear, then right), values of 100 and up as holes. `ear_sketch` rows are never updated (a trigger stops it); each save is a new version.

### Phones through Tailscale

`reach.js` drives the `tailscale` command (`RHINO_TAILSCALE_BIN`, else the PATH, else the usual install places). `reach_start` runs `tailscale serve --bg --https=443 http://127.0.0.1:<port>` and keeps `REACH` and `PHONE_ADDRESS` in the settings; `reach_stop` runs `tailscale serve --https=443 off`. Both are refused unless the request comes from this PC itself (`auth.local`). Tailscale Serve forwards from 127.0.0.1 and adds `Tailscale-User-Login` and `Tailscale-User-Name`; `server.js` therefore never counts a request with those headers as local, and switches off bearer-token trust while `REACH` is `tailscale`. People still sign in with EarthRanger on the phone. `tests/fake-tailscale.js` stands in for the command in the tests (`FAKE_TS_STATE`, `FAKE_TS_NEED_HTTPS`).

### Telegram and the email wizard

`deliver.telegramCall()` posts to `https://api.telegram.org/bot<token>/<method>` (`RHINO_TEST_TELEGRAM_URL` in the tests); the token is checked against its shape before use and kept as the secret `telegram_token`. `alert_telegram` returns the bot and the chats from `getUpdates`, so a superuser picks chat numbers instead of looking them up. The email card's providers (`PROVIDERS` in `alerts-page.js`) only fill in the existing SMTP or Graph settings; `alert_test` with `to` sends a test to a typed address. A part left out of `alert_delivery_save` keeps its saved value.

### Support reports

`support.build()` makes the message and `scrub()` replaces every rhino name (three letters or more), every ID in `rhino_code` and anything shaped like a GPS position before the person sees the preview. `support_send` sends through `alerts.sendPlainEmail()`, at most five an hour per person, and logs it. The address is `SUPPORT_ADDRESS`.

### The ear drawing

The head is `app/public/ear-head.png` (1408 by 1408), seen from the front. Marks stay per ear as the rhino's own `L` and `R`, so the rhino's left ear is on the right of the picture; `EAR_SIDES` changes only the names shown. A notch or tear sits at `at` (0 at the base next to the head, 120 at the tip, 160 along the top edge past the tip) along `RIM` in `ears-page.js`; a hole at `x`, `y` and a freehand line at `points` are hundredths of the ear's `BOX`. Freehand points may run 30 outside the box. `ears.positions()` lays out the pattern's positions (the first half of the values on `L`), `misfitOf()` says why a number cannot be drawn. A photo with side `portrait` is the whole rhino: it goes on the family tree card and is never compared with the drawing.

### Places

A sighting keeps what was typed or picked in `location_raw`; `location` holds the standard name once the place is known (`places.label`), with `place_id` and `place_dir`. `places.fromReport(details)` reads the new form's `place_landmark` (a choice value), `place_direction` and `place_other`, or the typed place of older forms, and `places.lookup()` matches a typed name through `place_alias` (by `keyOf`, lower case without punctuation) or, when it is written exactly as a landmark with or without a direction, through `place` itself. `inspect()` holds a report with an unknown place, but only for reports from `places_check_from` (set the first time the places are prepared), so a full fetch never holds old reports for their place. `sortNames()` writes aliases and applies them to every sighting with that name. Suggestions split off a leading direction (`splitDirection`) and match a landmark within two letters (Levenshtein); `groupNewNames()` puts names that need a new landmark and are spelt nearly alike under the spelling used most.

The form update (`erform.updatePlan`/`update`) reads the form with `GET /api/v2.0/activity/eventtypes/<value>` and refuses when `has_events_assigned` is true; otherwise it adds missing choices and sends the new `schema` with `PATCH` to the same address, with a token that confirms exactly the plan shown. `erplaces.syncPlaces` keeps both place lists as `erlist.syncList` keeps the ID list.

### Printouts

`printouts.printout({kind})` returns plain data; `print-page.js` draws it as A4 pages (`.po-page`, always black on white) and the browser prints them. The ears come from `ears.marksToPrint()`: the latest drawing, else marks made from the notch number by `marksFromNumber()`, with `source` saying which. `earsSvg(marks, {print: true})` draws the ears only, with values and without the faint empty positions. A pattern may place its marks with `notch.PLACES`: a notch as a position along the rim (0 to 160, where 120 is the tip and 160 lies along the top edge past it), a hole as `{x, y}` in hundredths of the ear's box. A pattern left out of `PLACES` has its notches spaced evenly from the base to the tip and its holes down the middle of the ear.

### Known design limits

The whole register is rewritten on every save, so large binary data (photos) is kept in files beside it, not in the database. A rhino's status is stored and also implied by its mortality or removal record. Removing or renaming a column needs a conversion step; adding one does not, because tables are restored by column name.

## 5a. The look, checked against the GUI guides

The 1.4.6 look was checked against two GUI guides: Antcheva, Brun and Rademakers, *Guidelines for developing a good GUI* (CERN), and the *UI/UX design guide* (Henderson). What each asks, and where Rhino Manager stands:

| Guideline | Source | Rhino Manager |
|---|---|---|
| Show the basic functions; advanced ones only when needed | CERN, Simplicity | Explanations behind (i); the Database page opens on one table; the full diagram is a second view |
| The same things work the same way | CERN, Consistency; Henderson, heuristic 4 | Every page's heading is its toolbar; one button shape; one segmented control for every either-or choice |
| Immediate feedback; inform for anything over 5 seconds | CERN, Direct manipulation; Henderson, heuristic 1 | Progress window and bar for background work; status bar with the link, last fetch and backup on every page |
| Undo, and an emergency exit | CERN, Direct manipulation; Henderson, heuristic 3 | Undo on the ear drawing; Esc closes menus, windows, point mode and close-ups; every change to the register asks first and is logged |
| Same state when the user returns | CERN, Freedom | The menu's pinned or folded state is kept per person |
| Keyboard support and accelerators for power users | CERN, Responsiveness | Ctrl K and / search, g then a letter for pages, [ for the menu, ? for the list, Delete and Ctrl Z on the ear drawing |
| At most three fonts | CERN, typography | Aptos Display for headings, Aptos for text, a monospaced face for numbers and IDs (with system fallbacks) |
| At most three font sizes | CERN, typography | **Not met strictly:** six sizes (`--fs-xs` to `--fs-fig`), down from about twenty-five. Tables, headings, figures and small print need more than three on this many pages |
| No text in capitals | CERN, typography | No `text-transform: uppercase` anywhere; headings in sentence case |
| Text fields left, numbers right | CERN, typography | Numeric table columns are right-aligned (`.num`) |
| At most seven colours, each with one meaning | CERN, colour | Ink, gold (choice and attention), teal and rust (male and female), green, amber and red (good, warning, fault). Greys and surfaces are not counted |
| No blue for text and small objects | CERN, colour | Blue is no longer used; male is teal |
| Context menus at most ten entries; toolbars at most fifteen buttons | CERN, Table 1 | The rhino menu has six entries; no page toolbar has more than five buttons |
| Clear, specific error messages that say what to do | Henderson, microcopy and heuristic 9 | Error words in the language file name the problem and the next step (for example the notch number that cannot be cut, with the pattern's values) |
| Tooltips for help; progressive disclosure | Henderson, cognitive load | (i) explanations; manuals and questions under Help and support |
| Responsive on phones | Henderson, usability friction | Below 760 px the menu opens over the page, tables become cards and forms take the whole screen |
| Contrast, and colour not the only signal | Henderson, accessibility | Light and dark schemes follow the system; sexes are told apart by colour and by word; dead or moved rhinos by a dashed card as well as grey |

## 6. Language

`text.t(key, vars)` on the server; `T(key, vars)` and `data-t` attributes in the pages, which receive the keys starting with `ui.`. `tools/check-text.js` fails when a key is used but missing, or defined but unused; keys built at run time are listed in its `BUILT_KEYS`.

To translate: copy `app/lang/en-GB.json`, translate the right-hand side and set the language under Settings.

## 7. Checks and tests

```
npm run check                      lint, a comment on every function, language keys
node tests/run.js                  every test, against a pretend EarthRanger
```

Run both before every release. To try a change by hand, set up a copy with the invented data in `demo/`. A change without a test is not finished.

## 8. Releases and updates

### Once: the release key

```
node tools/release-key.js
```

This writes the **private key** outside the program folder (`../rhino-manager-release.key`) and the **public key** to `app/release-key.pub`, which ships with the program. Whoever holds the private key can publish updates that every installed copy accepts. Keep it offline, keep a second copy, never commit it. If it is lost, installed copies can no longer be updated by themselves and must be reinstalled with a new key.

### Each release

1. Set the version in `app/core.js` (`MANAGER_VERSION`), `app/db.js`, `package.json` and `README.md`. Versions are major.minor.fix: raise the last number for fixes, the middle one when features are added, the first when a register must be converted or the way of working changes. A correction to a published release may add a fourth number (1.4.7.1); `update.VERSION_FORM` and `compareVersions()` accept it from 1.4.7 on. Copies older than 1.4.7 refuse a four-part number as a damaged release description, so never publish one while such copies must still be reached.
2. Write the release notes at the top of `CHANGELOG.md`. They are shown in the program after the update, so write them for users.
3. Update the tutorial steps (`app/public/help-page.js` and `ui.tour.*`) and both manuals where the program changed.
4. Run the checks and tests.
5. Build:

```
node tools/make-release.js ../rhino-manager-release.key release --node node-vX.Y.Z-win-x64.zip
```

With `--node` and the official Node.js zip for Windows (latest LTS, from nodejs.org/dist; check its SHA-256 against `SHASUMS256.txt` there first), a third file is made: `RhinoManager-<version>-with-Node.zip`, the same program with `runtime/node.exe` and Node's licence. Run the tests on the same Node.js version before shipping it.

6. Commit the two files in `release/` (`RhinoManager-<version>.zip` and `release.json`) together with the source and push to the `main` branch. Installed copies read `release/release.json` from the repository's raw address (the default of the setting `UPDATE_URL`), so pushing is publishing. Older zips may be removed from `release/`; only the one `release.json` names is needed.

### What an installed copy does

- `update.check()` fetches `release.json` from the setting `UPDATE_URL`, and refuses it unless its signature fits `app/release-key.pub`.
- `update.stage()` downloads the zip, compares its SHA-256 with the signed one and unpacks it into `data/update/files`.
- At the next start `launch.js` calls `applyStaged()`, which keeps the replaced files in `data/update/previous` and copies the new ones in. If the program then fails to answer, `rollBack()` puts the earlier files back.
- `data/` is never read from a release and never replaced, and neither is `runtime/`: the node.exe there is in use while an update is put in place, and Windows does not let a running program be replaced. A new Node.js reaches a PC only with the package with Node.js, unpacked over the folder while Rhino Manager is stopped.
7. Attach `RhinoManager-<version>-with-Node.zip` to a GitHub release of the same version (it is too large for the repository's upload page, and it does not belong in `release/`: installed copies never download it).

## 8a. Behind a gateway and inside a dashboard

A reserve without a dashboard uses Tailscale for phones instead (section 5, *Phones through Tailscale*, and the user manual, section 3a).


Rhino Manager listens only on the PC it runs on (`127.0.0.1`, port 8790 unless changed). To reach it from elsewhere, a gateway on the same PC passes requests through.

- **Pass-through route.** Choose a path on the gateway, for example `/rhino/`. Forward every request under it to `http://127.0.0.1:8790/` with the path prefix removed, the method, headers and body unchanged, and the response returned unchanged (status, headers, body). Allow request bodies up to 50 MB (spreadsheet and boundary uploads). Do not cache. Do not add or remove sign-in headers: Rhino Manager signs people in itself.
- **The trailing slash matters.** The pages ask for `api/...` and their files by relative address, so the page must be opened at `.../rhino/` and not `.../rhino`. Redirect the latter to the former.
- **Inside a dashboard.** Show `.../rhino/` in an `<iframe>`. When the dashboard is served from the same address as the route, nothing more is needed. When it is served from another address, list that address under Settings > Show inside a dashboard (`EMBED_ORIGINS`); the pages then send `frame-ancestors` for it and for nothing else.
- **Sign-in.** The frame shows Rhino Manager's own sign-in. The session lives in the frame's `sessionStorage` and ends when the tab closes or the person is idle.
- **Idle sign-out.** When the dashboard signs a person out, it posts the text `rhino-manager:sign-out` to the frame (`frame.contentWindow.postMessage('rhino-manager:sign-out', '*')`); Rhino Manager then signs the person out too. Only a message from the page that frames it is obeyed.
- **Reading data instead of showing pages.** A program on the same PC may call `POST /api/<action>` with `Authorization: Bearer <the person's EarthRanger token>` (setting `TRUST_LOCAL_TOKENS`); rights are checked with EarthRanger for that token.

## 9. Commands (with Rhino Manager stopped)

```
node app/cli.js status             what is in the register; does the change log check out
node app/cli.js import <file>      load a first register into an empty one
node app/cli.js export-key         show the register key
node app/cli.js restore <file>     put a backup back (the current register is kept beside it)
node app/launch.js stop | restart  stop, or stop and start again
```

## 10. What must never be published

- anything in `data/`;
- a real reserve's register, seed file, boundary or reserve-specific tests;
- the private release key.

`.gitignore` and `tools/make-release.js` leave these out; check `git status` before the first push all the same.
