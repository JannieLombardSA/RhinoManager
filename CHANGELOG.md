# Changelog

Versions are numbered major.minor.patch. The first number changes when a register must be converted or the way of working changes; the second when features are added; the third for fixes.

## 1.4.5

- **Who sees which alerts.** Each alert rule now says who sees its alerts under the bell and on the Alerts page: chosen teams, chosen people, or (when nobody is chosen) superusers only. Superusers always see every alert. So the ecologists need not see dehorning alerts, and the Ops Room need not see "no sightings in 14 days". Alerts made by rules from 1.4.4 now show to superusers only until each rule is given its teams or people.
- **Teams.** A new Teams tab under Alerts: Ops Room, Ecology, Security, Management or any others, with their members picked from everyone who has signed in. A rule can also send its email and WhatsApp messages to a team: members listed under People with their EarthRanger user receive them.
- **Sign-ins** (More > Sign-ins, superusers), like the connection list of a router: who is online now (with address, device, when they signed in and their last activity), the log of every sign-in and every refused sign-in (wrong password, wrong PIN, blocked, no rights), and everyone who has ever signed in, online or not, with their teams. A superuser can end another person's session; that is written to the change log.
- **Database** (More > Database, everyone): the layout of the register, drawn as boxes and lines. Each table, what it holds in plain words, how many rows it has, its columns and what each means, and which tables point at which. No records are shown.
- **Phones:** More opens as a full menu below the menu row, with each page's name, instead of a sliver you had to scroll inside. Long pop-ups (the alert rule form, the release notes) and long pages (the manuals) sit on solid panels: phone browsers stop drawing a see-through blurred panel past a certain height, which left their lower part on the bare background. On phones all panels are now solid.

## 1.4.4

- **Ear photos and ear drawings.** Each rhino's page has an Ears card, and the new Ears page shows the rhino's ear photos beside its ear drawing. Photos are uploaded from the PC or phone, or taken over from the pictures on the rhino's reports in EarthRanger. The drawing shows both ears as seen from behind, with notches, holes and tears; the first drawing is made from the notch number and the reserve's ear-notch pattern, and is corrected by clicking on the ears beside the newest photo. Every saved drawing is a new version: older versions are never changed. A drawing that no longer adds up to the notch number, or that is older than the newest photo, is flagged on the rhino's page and listed on the Notching page. Rhino Manager does not read notches from a photo by itself: a person compares the photo with the drawing.
- Before a photo is kept, its hidden information (the camera's position, the phone, comments) is removed; the picture itself is not changed. Each photo is kept encrypted in a photos folder beside the register, with a checksum that is checked every time it is shown, and is copied into the backup folder with every backup. Photos are never removed: a photo taken by mistake is hidden, with a reason.
- **Alerts for the team.** A bell in the header shows new alerts and how many you have not seen. A new Alerts page lists every alert and lets superusers set up rules: rhino not seen for a number of days, seen again after a gap, death recorded, rhino removed, new calf, poor body condition, report held for review (by kind of fault), too many reports to review, due for notching, due for dehorning, ear drawing needs a look, no sightings fetched, no recent backup, and change log broken. Each rule has its own severity, rhinos (by name, sex or age class), people, repeat time, quiet hours, weekdays, and whether critical alerts go out in quiet hours.
- **Email and WhatsApp.** Alerts go by email through a mail server (SMTP) or through Microsoft 365, and by WhatsApp through the WhatsApp Business Cloud API. Several new findings of one rule go out as one message. Messages never carry positions, and carry place names only when this is switched on. Passwords and tokens are kept in the encrypted register and are never shown again. Each person can be sent a test message.
- **Work in the background.** Closing the progress window now really leaves the work running: you can go to another page, or reload the page, and the work goes on. A small bar in the header shows what runs and how far it is, and a click on it opens the progress window again. Before, a fetch started from To review drew To review again when it ended, even if you had gone to another page, and a form waited for the fetch to end before it closed. Fetched reports are stored in batches, so other pages are answered while a long fetch is stored.
- **The same period filter on every page with dates:** Sightings, Map, Statistics, Report quality, Change log and Alerts all have the quick choices (last 7, 30 and 90 days, last 12 months, this year, all time) and a From and To date. Each page remembers its choice while the tab is open. Sightings now opens on the last 90 days.
- **Looks and phones.** The name, rights and EarthRanger light in the header are now one tidy button with a menu (name, account, rights, connection, Sign out). Buttons, fields and dropdowns are all one height, so rows of them line up. On a phone, tables become a list of cards with each value named, forms open as a full page with their buttons always in reach, and the header, menus and progress bar fit the screen. Words placed straight on the rhino skin are readable.
- The first fetch after this update reads every report once more, to note the pictures attached to each.
- Fixed: "1 values" in the change log; the `npm run setup` line in package.json, which pointed at a file that does not exist.
- The programmer's manual was shortened to what a contributor needs.

## 1.4.3

- **The ID in the register is now the value in EarthRanger.** A calf's ID is written without separators: `133C2026`, not `133-C-2026`. New calves get their ID in this form, and an ID typed by hand may hold letters, numbers and underscores only.
- **Existing registers are converted by themselves** the first time 1.4.3 starts. Every ID with a separator is rewritten (`365-C-2026` becomes `365C2026`), with its EarthRanger label. Nothing else changes: each rhino, its sightings and every link made on the To review page stay as they were. Each change is in the change log. An ID whose new form another rhino already has is left alone and named in the program log.
- After the conversion, the next fetch reads every report once more, so that held reports that now name a rhino are released.
- An ID written the old way (`133-C-2026`) is still found by the search and still matched when a report or spreadsheet carries it.
- The calf ID pattern in Settings no longer takes dashes; the standard pattern is `{mother}C{year}`.

## 1.4.2

- **IDs go to EarthRanger in the form it accepts.** EarthRanger only takes letters, numbers and underscores in the value of a dropdown choice, so an ID with hyphens was refused. Rhino Manager now sends the value without them: `133-C-2026` is sent as `133C2026`. The label field staff see is unchanged (`133-C-2026 Mokabe`), and so is the ID in the register. This holds for the rhino ID list and for the sighting form builder.
- A report that comes back from EarthRanger with `133C2026` is matched to the rhino whose ID is `133-C-2026`.
- A new ID is refused when it would read the same in EarthRanger as an ID already in the register.
- A value EarthRanger would refuse is stopped before it is sent, with a message that says why.

## 1.4.1

- **EarthRanger page.** The "ER list" page is now "EarthRanger" and holds everything that touches EarthRanger: the rhino ID list and the sighting form builder, which is no longer under Settings. The page says in plain words what Rhino Manager reads, the two things it can change, and that it always asks first. Each line of the ID list comparison says why it is there.
- Before the ID list is changed, the confirmation names every value that will be added, renamed or switched off. Buttons that change EarthRanger carry the mark "Changes EarthRanger". The warning on register changes now says what happens to that rhino's ID.
- New setting: update the rhino ID list in EarthRanger with every register change (as before), or only from the EarthRanger page.
- **To review: old IDs that EarthRanger still knows.** Where held reports record an ID no rhino has, and EarthRanger's ID list names one rhino for it, the page suggests keeping it as that rhino's old ID. The reports are then checked again and released.
- A position of 0, 0 is held as "no GPS fix" instead of going into the register.
- A held report that is accepted or linked keeps the condition score it recorded.
- Notching by hand checks the number against the reserve's ear-notch pattern; a number outside it needs "Outside the notch pattern" selected.
- **Change log:** each line shows what changed, value by value, before and after; find by person, action or value, and by date.
- **Download any list as CSV** (superusers). Each download is written to the change log.
- The menu stays on one row: Report quality, Change log, EarthRanger, Settings and Help are under "More".
- The map is no longer shrunk into a corner by one report with a wrong position when no reserve boundary is loaded.
- A person who may review but is not a superuser no longer lands on an error after signing in.
- Versions now go up by 0.0.1 per release.

## 1.4.0

- **Ear-notch patterns:** the sample from the 2007 guide *Monitoring Botswana Rhino* is added as "Botswana, 2007 guide (1-3-5)", next to the Botswana pattern of the WWF handbook (1-1-2-4).
- **Blends for introductions between South Africa and Botswana:** "Botswana, with rhinos brought in from South Africa" and the three South African patterns "with rhinos brought in from Botswana". Numbers of either country are accepted; new numbers are given out under the reserve's own pattern only.
- The user manual lists the values of each pattern and where the two Botswana sources differ.
- The **sighting form for EarthRanger** (the form builder) now has a button at the top of the ER list page. It was only reachable from a button in the Updates card under Settings.

## 1.3.0

- **Accounts several people use ask who is signing in.** An account with PIN profiles in EarthRanger (an operations room, a gate) is asked for the person's own name and PIN after the password, as in EarthRanger. The session and the change log then stand in the name of the person, not of the account. It works for any reserve without setting anything. Such an account cannot sign in while EarthRanger is unreachable.
- **A third level of rights: review.** An account that may view, add and change rhino reports in EarthRanger may now press **Check all again** and link, accept or set aside held reports. Before, only superusers could. Changing rhinos, settings and EarthRanger stays with superusers.
- **Created by** on the To review page: who made the report in EarthRanger, from the report's history there, in bold when it is not the person named as the reporter.
- New page **Report quality** (superusers): each person's reports, how many had a fault of capture (no rhino, no usable position, time in the future, no observer, a rhino twice, an unreadable condition score), a score, and the list of those reports. A fault stays on record after the report is corrected, with who corrected it. Faulty reports can be noted as taken up with the person, and the list can be downloaded.
- The first fetch after this update reads every report once, to learn who created each one.
- The register gains a table for report quality. Registers made by earlier versions open as they are; nothing needs converting.

## 1.2.1

- A fetch or **Check all again** no longer ends in "Rhino Manager answered 502" when the app is reached through a gateway. A gateway gives up on a request that takes long, while the program works on; the page now follows the program's own progress to the end and shows the real outcome.

## 1.2.0

- **Statistics** rebuilt. Choose a period with one click and see it in pictures: how often each rhino was seen (those not seen in red), reports per month, the time of day, who recorded, the places named most often and why reports are held, with the period summed up in a few sentences at the top. The full tables are still there, folded away at the bottom.
- **Long lists come in pages** of 50, with Previous and Next and a choice of rows per page: Sightings (which drew up to 1 000 lines at once), To review, the statistics tables and the ER list. Sorting, filtering and printing cover all pages.
- **To review** is easier to work through: the buttons at the top are now the kinds of fault (not the wording of single lines) and can be switched on and off, and **Select all that match** selects every line that fits the filter, on all pages.
- Text that sits on the dark background outside a card is now light, so it can be read: the lines under headings on Statistics, Sightings, To review and the method note under the map.
- Times of the last fetch and in the change log are shown at the reserve's own time, not in UTC.
- The search box on the Animals page is wide enough for its hint.

## 1.1.0

- New page **Notch & dehorn**.
- **To notch**: every living rhino without a notch number, those due now at the top and the oldest first, with its mother, its present ID and where it was last seen; and the next notch numbers still free under your ear-notch pattern.
- **Dehorning**: a record of every dehorning with the horn removed (front, rear, shavings), the stumps left, the horn's microchip or serial numbers, where it is kept, the permit, the DNA sample, the vet and the drugs. Each dehorning also shows under the rhino's immobilisations. Set the months between dehornings under Settings to get the list of rhinos due.
- **Family tree** redrawn: one card per mother line, laid out side by side, the largest families first.
- To review: a held report can be **accepted as recorded**, singly or many at once. It goes into the register with every rhino it names, in spite of the reason it was held for (for example no GPS position). Before, a report naming several rhinos could only be linked to one.
- To review: the page says how many reports and lines there are to review, with a button per reason that shows only its lines; the number on the tab is kept up to date.
- To review: **Select all shown** now works when the register checks below the list have findings (it stopped half-way, so the two buttons stayed switched off). The page says "select" where it said "tick", and a switched-off button no longer shows a busy cursor.
- The register gains a table for dehornings. Registers made by earlier versions open as they are; nothing needs converting.

## 1.0.3

- Reports held for review are checked again against the register as it is now: a **Check all again** button on the To review page, and by itself straight after an import. Reports held only because their rhino was not yet in the register go in by themselves. Before, a held report stayed held until it was changed in EarthRanger.
- When linking held reports to a rhino you can select **Remember this ID for this rhino**. The ID the field recorded (such as 237B) is kept as an old ID of that rhino, and every other report that records it finds the rhino by itself.
- The fetch result now says how many reports were released from review.

## 1.0.2

- Import finds the sheet that holds the list of rhinos in a workbook with several sheets, and you can choose another. A summary or a table of totals is no longer taken for a list; a file without a list of rhinos is refused with the reason.
- The row of headings may be a few rows down the sheet; row numbers are those of your spreadsheet.
- The import page now says first whether the file can be loaded, then what to check, in order: the totals, what was decided for you (by kind, each opening to its rhinos), how your columns were read, and the first rhinos as they will be loaded.
- A column with the date of birth as it was written down ("May/Jun 2005", "2006/07") gives how sure the date is, and stands in when the date column holds something that is not a date.
- "Died" with "presumed" in the notes is loaded as presumed dead; a status such as "Orphan (in care)" is loaded as alive, an orphan and in care; a dash in a cell is read as empty.

## 1.0.1

- Import analyses the spreadsheet before it reads it. Each column is recognised by its heading or, failing that, by what its cells hold, and the page shows what every column was taken for and how each of its values was read.
- Import now understands yes/no status columns ("in the population", "presumed dead"), a column that says how sure the date of birth is, and the species. Where the columns say a rhino is gone but give no date, the notes are read for it ("Died 23 Jul 2026; cause pending").
- Imported rhinos that are dead or presumed dead get a proper mortality record, and their IDs are closed on the day they died. Orphans are recognised from the notes.
- An ID in the file that is not a notch number (such as 365-A) is kept as an old ID, so earlier records still find the rhino, and the rhino gets its calf ID.
- What the import worked out for itself is listed for you to read before you load.
- Ear-notch patterns from the WWF Rhino Monitoring Handbook (Botswana, Kruger, KwaZulu-Natal, Eastern Cape, Kenya, Namibia, Zimbabwe). Choose yours under Settings; the import names the patterns your notch numbers fit and points out a number that cannot be cut.
- Wording: the program now says "notch number" and "ID" where it said "code". Search accepts notch:237.

## 1.0.0

First release.

- The register: every rhino with its notch number and IDs, mother and calves, sightings, immobilisations, mortality or removal, in one encrypted file with a nightly backup and a log of every change.
- Works with EarthRanger: people sign in with their own EarthRanger account, sightings are fetched from the sighting forms, and the rhino ID list for field forms is kept in step with the register.
- Data integrity: a report with any fault is held back with the reason and enters the register only when corrected; only new and corrected reports are added; register checks list contradictions.
- Import a whole register from a spreadsheet, after every row is checked.
- Search, family tree, statistics by observer, month, rhino and kind of fault.
- Map: sightings, heat map, home ranges, range overlap, associations and space use, by published methods.
- The standard sighting form can be previewed and created in EarthRanger beside the existing forms.
- Works without EarthRanger for viewing; a light shows whether EarthRanger can be reached.
- Can be shown inside a dashboard page, when a superuser allows that dashboard.
- Updates: looks for new releases, checks that they are signed by the publisher, and installs them when a superuser asks.
- Tutorial, user manual, programmer's manual and release notes inside the program.
- Plug-ins, with the first one: BREPP site (black rhino), still in development.
- Free software under the GNU General Public License, version 3 or later.
