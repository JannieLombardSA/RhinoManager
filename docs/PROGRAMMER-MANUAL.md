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
| `app/check.js`, `app/text.js`, `app/log.js` | Input checks, words, log |
| `app/public/` | The pages: `app.js` (most pages), `map-page.js`, `help-page.js`, `boundary-view.js`, `setup.js` |
| `tools/` | Checks and release tools |
| `tests/` | `run.js` against a pretend EarthRanger (`fake-er.js`) |
| `demo/` | Invented register and boundary |

## 3. The register file

- `data/rhino.db`: the SQLite database serialised, compressed and encrypted with AES-256-GCM. The key is `data/rhino.key`.
- Writes are atomic (written beside, then renamed).
- The change log is append-only and hash-chained: each line carries the hash of the one before, and `verifyChain()` shows any line altered afterwards.
- `data/settings.json`, `data/boundary.json`, `data/logs/` and `data/update/` sit beside it. Nothing in `data/` belongs in the repository or in a release.

## 4. Actions

Every request is `POST /api/<action>` with a JSON body and the session in `X-Session` (or `Authorization: Bearer <EarthRanger token>` from a program on the same PC).

- Read actions are in `READ` in `core.js`; anyone who may view rhino reports may use them.
- Review actions are in `REVIEW`; for people who may view, add and change reports of the rhino category (`reviewRhino` from `ER.me()`). A full fetch (`sync` with `full: true`) needs the same right.
- Change actions are in `WRITE`; superusers only. Reads meant for superusers (the change log, report quality) are there too.

Sign-in has two steps for an account with PIN profiles. `/api/signin` checks the password with EarthRanger, reads `/api/v1.0/user/me/profiles` and, when there are profiles, answers `{ choose, pending, profiles }` without a session. `/api/signin_pin` takes `{ pending, profile, pin }`, compares the PIN with the one EarthRanger gave (never sent to the browser), and opens a session that carries the profile id. Every ER call of that session sends the profile in the `USER-PROFILE` header (`PROFILE_HEADER`), so EarthRanger answers and records as that person. When EarthRanger lists no permissions for the profile itself, those of the account count.

To add one: write the function in the module it belongs to, validate every input with `check.js`, write a change-log line with `db().audit(...)` inside `db().tx(...)` when it changes anything, add it to `READ` or `WRITE`, add its words to the language file, and add a test.

## 5. Intake checks

`sightings.js`, `inspect()`: every reason a report cannot be trusted is collected, and `storeEvent()` holds the whole report when there is any. A corrected report clears its own review lines at the next fetch; a superuser's earlier decision on a report stands. New checks go in `inspect()` with a word in the language file under `review.`.

### Only new data

`storeEvent()` leaves a report alone when it is already in the register and its `updated_at` from EarthRanger has not changed. A changed report is replaced. The counts `fresh`, `updated`, `already` and `review` go back to the page.

### Observers

`doubtAboutObserver()` holds a report with no "reported by" or one in the name of an account in `RHINO_ONBEHALF_ACCOUNTS`. `presentIn()` reads the line `<RHINO_PRESENT_LABEL>: Name; Name` from the report's notes into the table `sighting_observer`.

### Offline

`offline.js` keeps, in the encrypted register, a salted scrypt hash of the password at each sign-in through EarthRanger. When EarthRanger cannot be reached, `server.js` accepts a sign-in that fits the hash and is younger than `OFFLINE_DAYS`, and `core.js` gives view-only rights (`viewOnly()`); every change action and the actions in `NEEDS_ER` are refused. A wrong password is never a reason to forget the hash; EarthRanger refusing the kept password is.

### Design review against Dawson (2012)

The tables were reviewed against Dawson, *Relational Databases: Design and Use* (2012). Sound: the many-to-many link between sightings and rhinos (`sighting_rhino`), observers in their own table, age class derived from date of birth. Still to restructure, with a migration: a rhino's status is stored and also implied by its mortality or removal record; held reports repeat report-level facts on every line; deleting a rhino cascades to its records and should be refused while records exist.

### Who created a report, and its faults

`er.events()` asks for the report's history (`include_updates=true`). `historyOf()` in `sightings.js` takes the creator from the `add_event` entry (the oldest entry when there is none) and the last editor from the newest later entry. `storeEvent()` calls `quality.record()` for every report, before anything else, with the problems `inspect(facts, seen, true)` finds; the third argument leaves out the check against the rhino's other sightings. `first_kinds` is written once and never changed; `kinds` follows the report. A report whose counted faults are gone gets `corrected_at` and `corrected_by`. The kinds that count are `COUNTED` in `quality.js`.

The meta value `quality_from` is set by the first fetch that read histories; while it is missing, a fetch reads every report.

### Added in 1.4.3

- The code in `rhino_code.code` is the ER value. `codes.calfCode()` returns `erValue()` of the pattern, `codes.addCode()` and the importer store `erValue(code)`, `CODE_PATTERN` allows letters, digits and underscores, and the default `CALF_CODE_PATTERN` is `{mother}C{year}` (the settings check drops dashes from an older pattern).
- `codes.toErForm()` rewrites every code that is not yet in ER form, with its `er_label`, inside one transaction and with an audit line per code ("ID changed"). Sightings and review decisions refer to the rhino's number, not to the text of the code, so nothing else is touched. A code whose new form is taken is left and returned in `left`. `core.start()` calls it after the register opens and `seed.importSeed()` after a first register is loaded; a second run finds nothing.
- When `toErForm()` changed anything it sets meta `recheck_once` to 1. `sightings.fetchAndStore()` then fetches everything once, which re-inspects held reports, and sets it back to 0.
- `codeRow()` still matches a code written the old way, so `ownerOf('365-C-2026')` finds the rhino whose code is now `365C2026`.

### Added in 1.4.2

- `codes.erValue(code)` gives a code as ER accepts it for a choice value (letters, digits and underscores only; anything else is dropped), and `codes.isErValue(value)` tests a value. `erlist.js` and `erform.js` send `erValue(code)` as the value and keep the code in the label.
- `codes.ownerOf(code)` and `codes.codeFree(code)` go through `codeRow(code)`: the code as written first, then the code whose ER value is the same. This is how a report carrying `365C2026` finds the rhino with `365-C-2026`, and why two codes that read the same in ER cannot both exist.
- `ER.addChoice` rejects a value ER would refuse (`err.erValue`) before any call is made. The test ER refuses such a value with HTTP 400, as the real one does.

### Added in 1.4.1

- `sighting_review.conditions` holds the condition scores a held report recorded, as JSON by ID, so that `linkReviewLine()` can keep them when the report is accepted or linked.
- `inspect()` holds a position of exactly 0, 0 as a position fault.
- `oldIdSuggestions()` and `keepOldIds()` in `sightings.js` (actions `review_old_ids`, `review_keep_ids`, in `REVIEW`) match unknown IDs of held reports against the labels of EarthRanger's rhino ID list.
- `ER_LIST_WITH_CHANGES` (default on): when off, `erlist.applyOps()` changes nothing and the list is brought in step only by `erlist.syncList()` from the EarthRanger page.
- `notchRhino()` refuses a number outside `NOTCH_PATTERN` unless `outside_pattern` is true.
- `export_note` (in `WRITE`) writes a CSV download to the change log; the file itself is made in the browser from the table shown (`csvLink()` in `app.js`).
- The EarthRanger page is `pageErList()` with `erHead()`; the form builder (`form-page.js`) is drawn inside it under `#/erform`.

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

1. Set the version in `app/core.js` (`MANAGER_VERSION`), `app/db.js` and `package.json`. Versions are major.minor.patch: raise the last number for fixes, the middle one when features are added, the first when a register must be converted or the way of working changes.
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
