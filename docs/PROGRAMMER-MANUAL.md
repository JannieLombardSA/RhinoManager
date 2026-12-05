# Rhino Manager: programmer's manual

For whoever maintains or extends Rhino Manager. Kept up to date with each release. Read `docs/CODING-STANDARD.md` first: it is the rule book this code is checked against.

## 1. Shape of the program

Rhino Manager is a Node.js program (22.13 or newer) with no outside packages. It serves a few browser pages to the PC it runs on and talks to EarthRanger's web interface.

```
browser pages  <-->  server.js  -->  core.js  -->  register, sightings, ...  -->  db.js (encrypted file)
                                        |
                                        +-->  er.js  -->  EarthRanger
```

- Nothing is stored in the browser except the session number of the tab and a note that the tutorial and release notes were shown.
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
| `app/register.js` | Rhinos: list, record, add, change, notch, mortality, removal |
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
| `app/deliver.js` | Sending: SMTP (STARTTLS or TLS), Microsoft 365 (Graph `sendMail`) and the WhatsApp Business Cloud API |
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

`server.js` reports each session to `signins.js`: `started` (writes `signin_log` and upserts `person`), `touched`, `ended(sid, reason)`; refused sign-ins go to `refused`. The address is the socket's, or the first `X-Forwarded-For` when the request comes from this PC (the gateway). Sessions are never sent to the pages: `whoIsOnline()` gives a hashed reference, and `signins_end` ends a session through the function `server.js` registers with `setEnder`. At start-up `closeLeftOpen()` closes log lines of the last run.

### The Database page

`layout.js` reads `PRAGMA table_info`, `foreign_key_list` and `index_list` for each of `TABLES`, and the comments in `SCHEMA`: a `--` comment line above a table or column is its explanation, so keep them up to date. Links the database does not enforce are listed in `VALUE_LINKS`; add one when a new table matches another by value. A new table also needs its group in `GROUPS` and its words `ui.dbview.t.<table>`.

### Ears

`ears.cleanPicture()` checks the type by its first bytes and removes hidden data without decoding the picture: JPEG APP1 to APP15 and comments, PNG text, time and EXIF chunks, WebP EXIF and XMP. The EXIF orientation is read first and kept in the register, so the page can turn the photo. `marksFromNumber()` draws a number under a pattern: the pattern's values split in half (left ear, then right), values of 100 and up as holes. `ear_sketch` rows are never updated (a trigger stops it); each save is a new version.

### Known design limits

The whole register is rewritten on every save, so large binary data (photos) is kept in files beside it, not in the database. A rhino's status is stored and also implied by its mortality or removal record. Removing or renaming a column needs a conversion step; adding one does not, because tables are restored by column name.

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

1. Set the version in `app/core.js` (`MANAGER_VERSION`), `app/db.js`, `package.json` and `README.md`. Versions are major.minor.patch: raise the last number for fixes, the middle one when features are added, the first when a register must be converted or the way of working changes.
2. Write the release notes at the top of `CHANGELOG.md`. They are shown in the program after the update, so write them for users.
3. Update the tutorial steps (`app/public/help-page.js` and `ui.tour.*`) and both manuals where the program changed.
4. Run the checks and tests.
5. Build:

```
node tools/make-release.js ../rhino-manager-release.key
```

6. Commit the two files in `release/` (`RhinoManager-<version>.zip` and `release.json`) together with the source and push to the `main` branch. Installed copies read `release/release.json` from the repository's raw address (the default of the setting `UPDATE_URL`), so pushing is publishing. Older zips may be removed from `release/`; only the one `release.json` names is needed.

### What an installed copy does

- `update.check()` fetches `release.json` from the setting `UPDATE_URL`, and refuses it unless its signature fits `app/release-key.pub`.
- `update.stage()` downloads the zip, compares its SHA-256 with the signed one and unpacks it into `data/update/files`.
- At the next start `launch.js` calls `applyStaged()`, which keeps the replaced files in `data/update/previous` and copies the new ones in. If the program then fails to answer, `rollBack()` puts the earlier files back.
- `data/` is never read from a release and never replaced.

## 8a. Behind a gateway and inside a dashboard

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
