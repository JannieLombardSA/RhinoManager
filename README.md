# Rhino Manager

A rhino register for a reserve that uses EarthRanger. It keeps each rhino's details, ID codes, family, notching, ear photos and drawings, immobilisations, mortalities and removals in encrypted files, fetches rhino sightings from EarthRanger, and keeps EarthRanger's rhino dropdown in step with the register. It works on its own in a browser and other programs on the same PC can read from it.

Version 1.4.8.2.

## Who may do what

Rights come from each person's own EarthRanger account. There are no separate Rhino Manager accounts.

| EarthRanger account | In Rhino Manager |
|---|---|
| Superuser | Everything: add and change rhinos, record notching, mortalities and removals, update the rhino ID list in EarthRanger, read the change log, make a backup |
| May view rhino reports (rhino_monitoring) | See the register, family tree and sightings, and fetch new sightings |
| May view, add and change rhino reports | As above, and review: check all reports again, and link, accept or set aside held reports |
| Neither | Cannot sign in |

An account several people share (one with PIN profiles in EarthRanger, such as an operations room) is asked for the person's own name and PIN after the password, so that every session and every line of the change log stands in the name of a person.

Every change in EarthRanger is made with the signed-in person's own account, so EarthRanger can still refuse it. Every change to the register is written to a change log that cannot be changed or cleared.

## What it needs

- A Windows PC (64-bit) that stays on.
- Nothing else. The package **with Node.js** (`RhinoManager-<version>-with-Node.zip`, on the GitHub release page) carries the Node.js it runs on in its `runtime` folder, so nothing needs to be installed. The smaller package without it needs Node.js 22.13 or newer on the PC (check with `node --version` in a Command Prompt).

## Setting it up

1. **Download the package with Node.js** from the release page on GitHub and unpack it.
2. **Copy the Rhino Manager folder** to the PC, for example `C:\RhinoManager`. Keep the `runtime` folder in it: Rhino Manager runs on the Node.js there and needs nothing installed. (With the package without Node.js, install the LTS version of Node.js from nodejs.org first; if you do not, Rhino Manager opens the download page for you.)
3. **Double-click `Rhino Manager`** in that folder. Your browser opens on the setup page.
4. **Answer the setup questions:**
   - your EarthRanger address, signing in with a superuser account to show that it works;
   - the reserve's name and time zone;
   - where to put the nightly encrypted copy (any folder: another disk, a network share, or a folder synchronised by OneDrive, Google Drive or Dropbox);
   - optionally, the reserve's boundary, from a shapefile or a Google Earth KMZ/KML (UTM shapefiles are converted by themselves); it is shown on a small map to check;
   - optionally, a first-register file prepared for your reserve (to try Rhino Manager first, use the invented one in `demo\`);
   - whether to put Rhino Manager on the desktop and start it with Windows.
5. **Keep the key.** At the end, setup shows the register key once, with Copy and Save buttons. Keep it on paper or on a USB stick in the safe. Without it, the register and every backup are lost for good.
6. If you loaded a first-register file, **delete that file**: it is not encrypted.
7. As a superuser, open **EarthRanger** in the menu, check the planned changes and press the button to make them. Until then, Rhino Manager does not change EarthRanger's dropdown.

From then on, use the **Rhino Manager** shortcut on the desktop: it starts Rhino Manager if it is not running and opens it in the browser. **Stop Rhino Manager** stops it (also in the Rhino Manager folder). Phones and other computers reach it through Tailscale, which a superuser switches on under **Settings > Phones and other computers** (no dashboard or gateway is needed); see section 3a of the user manual. A reserve that already runs a web gateway on the PC can pass Rhino Manager through it instead (programmer's manual, section 8a).

If something goes wrong, `app\run-with-window.cmd` runs Rhino Manager with its messages on screen. The same messages are kept in `data\logs`.

## Day to day

- **Search** (top of every page, or press Ctrl+K): finds rhinos by name (also misspelt), by any code they have had (also old ER values such as 237B), by mother; sightings by place, person or ER number; mortalities; sightings to review; and, for superusers, the change log. Words such as *females*, *bulls*, *calves*, *class D*, *orphans*, *dead*, *2024* and *not seen 30 days* narrow the search, and the results say how the search was understood. For one field only: `code:237`, `mother:sister`, `place:"piets dam"`, `er:97590`.
- **Overview**: population, age classes A to F by sex, rhinos not seen in 14 days.
- **Animals**: every rhino; click one for its full record and the buttons to change it, including its introductions, DNA samples and, when known, its father.
- **Family tree**: mother lines on the left, the chosen line as a tree with photos, and the chosen rhino's details.
- **Places**: standard place names, a landmark and a direction from it, picked from dropdowns on the sighting form. Names typed in reports are sorted out once, with suggestions that group spellings of the same place; reports with a place that is not standard yet are held for review. The place lists are kept up to date in EarthRanger after confirmation.
- **Printouts**: identikits (one page per rhino, with photo, family and ear drawing), the notch sheet of every living rhino, and the population summary for a year, ready to print or save as PDF.
- **Sightings**: from EarthRanger, fetched by themselves every 10 minutes while someone is using it, or with **Fetch new sightings**.
- **Map**: the sightings on the reserve's outline, with heat map, home ranges, associations and space use (see *Map and analyses* below).
- **To review**: reports that were **held back** from the register because they cannot be trusted, each with the reason: no rhino recorded, no GPS, GPS outside the reserve, a time in the future, a code not in the register, a rhino twice in one report, a sighting before birth or after death or removal, the same rhino at the same place within five minutes (a duplicate), or a rhino that would have had to move faster than the limit under Settings. Nothing of a held report goes into the register. Correct the report in EarthRanger and it clears itself at the next fetch; a superuser, or anyone who may add and change rhino reports in EarthRanger, may instead link it or set it aside, which is logged. Each line shows who created the report in EarthRanger. Below it, **Register checks** lists records that contradict themselves or white rhino biology (calf of a mother under five years, calves less than 16 months apart, dead without a mortality record, calf code that does not match mother or year, due for notching, not seen for 90 days).
- **Ears** (on each rhino's page): ear photos, including pictures taken in from EarthRanger reports, beside the ear drawing on a front-facing head, with notches, holes, tears, freehand lines and cut-off pieces, the original drawing kept and every version kept.
- **Alerts** (the bell, and Alerts in the menu): warnings for the team, also by email, Telegram and WhatsApp when a superuser sets that up.
- **Help and support**: the tutorial, questions and answers, the manuals, and **Report or suggest**, which sends a problem or idea to the maker without rhino records.
- **Change log**: who changed what, when, and what it was before.
- **Report quality** (superusers): the faults of each report against the person who created it in EarthRanger, a score per person, and the list of faulty reports to take up with them.
- **Settings** (superusers): reserve name, time zone, which EarthRanger forms hold sightings and deaths, the rhino dropdown, the fetch interval, the speed limit for the movement check, the notching class and calf code pattern, the backup folder, hour and number kept, the idle sign-out, the reserve boundary, **Back up now** and **Test the EarthRanger connection**.

### The EarthRanger connection

The connection is tested in three places, so a fault shows before you are in the middle of work: at setup (step 1 lists every part: account, forms, each sighting form with its second page, the dropdown), after every sign-in (a red band names what fails), and on demand under Settings. The test only reads.

### Map and analyses

All analyses are worked out on the PC from the sightings in the register; no position is sent to a map service. The methods are the standard published ones, so results can be reported and repeated:

| Analysis | Method |
|---|---|
| Heat map | Kernel density, bivariate normal kernel, reference bandwidth h = sigma x n^(-1/6) (Worton 1989); a share of href may be chosen where it oversmooths (Kie 2013) |
| Home range | Minimum convex polygon 100% and 95% (Mohr 1947; Calenge 2006); kernel 95% range and 50% core (Worton 1989). Fewer than 30 locations is flagged (Seaman et al. 1999) |
| Range overlap | Bhattacharyya's affinity (Fieberg & Kochanny 2005) |
| Associations | Simple ratio index by day (Cairns & Schwager 1987; Ginsberg & Young 1992) |
| Space use | Sightings per grid cell, and the share of the reserve's cells with a sighting |

Sightings are opportunistic: they show where rhinos were **seen**, which depends on where people looked. Ranges and densities are therefore biased towards roads, waterholes and patrol routes. The page says so under every result; say so in any report.

References: Cairns & Schwager (1987) Anim. Behav. 35; Calenge (2006) Ecol. Model. 197; Fieberg & Kochanny (2005) J. Wildl. Manage. 69; Ginsberg & Young (1992) Anim. Behav. 44; Kie (2013) Anim. Biotelemetry 1; Mohr (1947) Am. Midl. Nat. 37; Owen-Smith (1988) Megaherbivores; Seaman et al. (1999) J. Wildl. Manage. 63; Worton (1989) Ecology 70.

### Codes

- Rhinos from age class D up carry their notch number.
- Calves too small to notch get their mother's notch, C and the year of birth: a calf of 365 born in 2026 is `365-C-2026`. This is made automatically when the calf is added with its mother and date of birth.
- When a calf is notched, the calf code is closed and the notch takes over, in the register and in EarthRanger.
- A dead or removed rhino is switched off in EarthRanger's list, and its mortality or removal is recorded.

## Backups

A copy of the register is written every night (after 02:00) to the backup folder and the last 30 are kept. The copies are encrypted with the same key. To put one back: stop Rhino Manager, then run `node app\cli.js restore <backup file>`. The register as it was is kept as `data\rhino.db.before-restore`.

### Importing, statistics and working offline

- **Animals > Import from spreadsheet** loads a whole register from your own Excel or CSV file after checking every row.
- **Statistics** counts reports by observer, month, rhino and kind of fault.
- A green or red light shows whether EarthRanger can be reached. Without it, people who signed in recently can still view, search, map and use the statistics; nothing can be changed.
- Before anything is changed in EarthRanger, a pop-up says what will change, with Cancel.

### Help, tutorial and manuals

**Help** holds the tutorial (also shown on first use), the user manual, the programmer's manual and the release notes. After an update the notes of the new version are shown once. The manuals are `docs\USER-MANUAL.md` and `docs\PROGRAMMER-MANUAL.md`.

### Updates

Rhino Manager looks for new releases in the `release` folder of its public repository (https://github.com/JannieLombardSA/RhinoManager). Under **Settings**, a superuser checks for updates, downloads a release and restarts into it; the address can be changed or emptied there. A release is installed only when it is signed with the publisher's key; the register is never part of an update. If a new version does not start, the earlier one is put back. Publishing a release is described in the programmer's manual.

### Trying it with invented data

`demo\demo-register.json` and `demo\demo-boundary.kml` are an invented register and reserve. Choose them at setup. Make them afresh with `node tools\make-demo-data.js`.

## Files

| File | What it is |
|---|---|
| `data\rhino.db` | The register, encrypted |
| `data\rhino.key` | The key. Never copy it to the backup folder |
| `data\settings.json` | Settings |
| `data\boundary.json` | The reserve boundary, if one was loaded |
| `data\logs\` | One log file per day |
| `app\` | The program |
| `app\lang\` | The words of the pages and messages, one file per language |
| `tests\` | Tests against a pretend EarthRanger: `node tests\run.js` |
| `docs\` | User manual, programmer's manual and the coding standard |
| `demo\` | Invented register and boundary for trying it out |

## Commands (with Rhino Manager stopped)

- `node app\cli.js status`: what is in the register, and whether the change log checks out
- `node app\cli.js export-key`: show the key
- `node app\cli.js restore <file>`: put a backup back

## For other programs on the same PC

Rhino Manager listens only on this PC (127.0.0.1:8790). A program on the same PC may call `POST /api/<action>` with `Authorization: Bearer <the person's ER token>` instead of a Rhino Manager session. EarthRanger's answer for that token decides what it gets.

Read actions: `me`, `summary`, `list`, `rhino`, `sightings`, `family`, `review`, `codes`, `sync`.
Review actions (people who may add and change rhino reports): `review_resolve`, `review_resolve_many`.
Change actions (superusers only): `add`, `update`, `notch`, `immobilisation`, `mortality`, `removal`, `reinstate`, `change_code`, `delete`, `quality`, `quality_issues`, `quality_take_up`, `er_list`, `audit`, `er_changes`, `backup`.

## Language

Every word Rhino Manager shows is in `app\lang\en-GB.json`. To translate it, copy that file (for example to `app\lang\tn-BW.json` for Setswana), translate the text on the right of each line, and set `"LANGUAGE": "tn-BW"` in `data\settings.json`. Anything not yet translated shows in English.

## For developers

The code follows `docs\CODING-STANDARD.md`. Before a release:

```
npm run check
npm test
```

## Still to come

- Reports to Excel and on a schedule.
- Relatedness from DNA results.

## Licence

Copyright (C) 2026 Jan Louis Lombard.

Rhino Manager is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

Rhino Manager is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License in the file `LICENSE` for more details.

In short: you may use, change and share Rhino Manager freely. If you pass a changed version on to others, you must pass on its source code under this same licence.
