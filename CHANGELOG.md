# Changelog

All notable changes to Rhino Manager are recorded in this file. The layout follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions are numbered major.minor.fix: the first number changes when a register must be converted or the way of working changes, the second when features are added, and the third for fixes. A correction to a release may carry a fourth number.

## [1.4.8.2] - 2026-12-09

### Added

- **Package with Node.js.** For first installs, a package that carries Node.js 26.15.0 LTS for Windows in a runtime folder, so a PC without Node.js needs nothing installed. It is on the GitHub release page.

### Changed

- Rhino Manager, Stop Rhino Manager and the start with messages on screen use the Node.js in the runtime folder when it is there, and the PC's own Node.js otherwise.
- Updates never replace the runtime folder.
- Tested on Node.js 26.15.0.

## [1.4.8.1] - 2026-12-09

### Added

- **Photos from EarthRanger taken in by each fetch.** Pictures attached to reports that name a single rhino are kept as that rhino's photos without anyone asking. Pictures on reports that name several rhinos are listed on each rhino's Ears page as before.
- **Which ear a photo shows** can be changed after it is kept (Change what it shows), with the change in the change log.
- **Cut-off pieces in the ear drawing.** A freehand line drawn from the ear's edge back to the edge cuts that piece of the ear away in the drawing, printouts and the family tree.
- **The original ear drawing is kept.** When a drawing made from the notch number is first saved with changes, the drawing from the notch number is kept as version 1. The Ears page shows the original beside the drawing now, with added and removed marks.

### Changed

- **Places page.** Names to sort out are shown as one card per place: the place's name is given once, each spelling's direction is checked, and Save this place sorts the card out. Steps 1 to 3 at the top show what to do next.

### Fixed

- Pictures attached to reports held for review were not noted, and were lost when the report was linked from the To review page. Every report is read once more for its pictures at the first fetch after the update.
- A picture added to a report after it was first fetched was not noted.
- Pictures are fetched from the address EarthRanger gives with the report, and a file description returned by EarthRanger is followed to the picture.
- The account menu at the bottom of the side menu was cut off on a computer and did not open on a phone.
- The background job message at the top of a page covered the page's buttons on a computer.

## [1.4.8] - 2026-12-07

### Added

- **Places page.** Standard place names made of a landmark and a direction from it (at, north of, north-east of and so on).
  - Place names typed in reports are sorted out once into a landmark and direction, a new landmark, or no place. Suggestions read the direction from the name and group spellings of the same landmark under the spelling used most often.
  - Every sighting with a sorted-out name shows the standard name. What was typed is kept with the sighting.
  - Landmarks can be renamed, taken out of use, used again, or joined into another landmark.
  - The landmark and direction lists are sent to EarthRanger as choice lists, after the changes are shown and confirmed. Landmarks taken out of use are switched off in EarthRanger, never deleted.
- **Place on the sighting form.** The standard sighting form asks for the place in two dropdowns, landmark and direction, with a text field for a place not in the list.
- **Reports held for an unknown place.** From installation of this version, a report whose place is not standard is held for review until the name is sorted out on the Places page. Older reports are not held for their place.
- **Updating the sighting form.** The EarthRanger page shows what an update of the standard sighting form would change and makes the change after confirmation. This is allowed only while no report has been made on the form; once reports exist, its fields are not changed.
- A tutorial step for the Places page.

### Fixed

- The activity recorded on the standard sighting form is read into the register.

## [1.4.7.3] - 2026-12-07

### Changed

- **Signed in over restarts.** People stay signed in when Rhino Manager restarts, for example to finish an update. Sign-ins are kept encrypted beside the register while it is stopped, and the usual idle and time limits still apply. After an unexpected stop, such as a power cut, everyone signs in again.

## [1.4.7.2] - 2026-12-07

### Fixed

- **Rhino page heading.** The notch number in the tile beside the rhino's name fits the tile and is readable in dark mode. A calf ID shows the mother's notch number with the rest of the ID beneath it.

## [1.4.7.1] - 2026-12-07

### Fixed

- **Notch drawing bug fix.** Ear notches drawn from a notch number are placed correctly on the ear.

### Changed

- **Family tree.** A rhino with no photo shows its ears on its card, from its ear drawing or, when there is none, from its notch number.

## [1.4.7] - 2026-12-06

### Added

- **Printouts page.** Three printouts, shown on screen first and then printed or saved as a PDF from the browser's print window. Pages are laid out for A4 and are always printed black on white.
  - **Identikits:** one page per rhino with its name, notch number, photo, sex, age class, date of birth and age, mother, father, origin, calves, last notching, last sighting, DNA sample numbers, notes and ear drawing. Identikits can be made for selected rhinos or for every living rhino.
  - **Notch sheet:** every living rhino's ears with its notch number, sex, age class and mother, in order of notch number.
  - **Population summary:** for a chosen year, the population by sex and age class, orphans in care, rhinos seen in the last 30 days, births, deaths, introductions, removals, rhinos not seen in the last 14 days and the number of sightings recorded.
- **Introductions.** Each time a rhino is brought onto the reserve can be recorded: where it came from, its number or name there, the date of arrival, the permit and who moved it.
- **DNA samples.** Samples taken for DNA (blood, tissue, hair, horn or dung) can be recorded with the sample or kit number, the laboratory, the date sent and the result.
- **Father.** A rhino's father can be recorded when known. It is shown on the rhino's record and on its identikit.
- A tutorial step for the Printouts page, and the keyboard shortcut g then p.

### Changed

- The update check accepts a fourth version number for corrections to a release (for example 1.4.7.1). Copies older than 1.4.7 do not recognise such numbers and must first be updated to 1.4.7.
- The Database page lists the two new tables, `introduction` and `dna_sample`. Registers saved by earlier versions open unchanged.

### Fixed

- **Menu bar.** The menu, background-work marker and alert bell stay at the top of the screen while a page scrolls; previously they scrolled away with the page. This applies on phones and on wider screens.
- **Page headings on phones.** A page's heading and description scroll with the page instead of staying fixed, so long descriptions no longer cover most of the screen.
- **Background-work marker on phones.** The marker no longer stretches into an empty box over the page title.

## [1.4.6] - 2026-12-06

### Added

- **Phone and laptop access without a dashboard or gateway.** Rhino Manager can now be opened from phones and other computers through Tailscale Serve. A superuser switches it on under Settings > Phones and other computers, on the PC that runs Rhino Manager only; the card lists the steps and shows the address to open. Nothing is opened to the internet, the same address works on and off the reserve's Wi-Fi, and no copy of the register is kept on the device. Sign-in remains with EarthRanger, and the Sign-ins page shows such sessions as "Tailscale: name".
- **Installable page for phones.** Rhino Manager can be added to the home screen of a phone and opens as an app. When the PC cannot be reached, a plain page says so instead of a browser error; no rhino record is stored on the device.
- **Telegram alerts.** Alerts can be sent through a Telegram bot at no cost. The Sending tab guides the set-up with BotFather, confirms the bot token, and lists the chats that have written to the bot so that chat numbers need not be looked up. A Telegram chat can be given for each person, with a test message.
- **Email set-up guide.** The email card offers Gmail (server settings filled in, app password required), Microsoft 365, another mail server, and an explanation for Outlook.com and Hotmail addresses, which can no longer send for programs. Each choice has numbered steps. A test email can be sent to any address and reports the mail server's answer.
- **WhatsApp set-up guide.** A step-by-step guide to the WhatsApp Business Platform, including the message template, Meta's per-message pricing since 1 July 2025, and how an existing WhatsApp Business app number can be joined through a Meta partner.
- **Report or suggest.** Under Help and support, a person can point at any part of Rhino Manager and report a problem, raise a concern or suggest a feature. Rhino names, notch numbers, IDs and positions are removed, and the complete message is shown before it is sent. The report is sent to the maker through the reserve's email settings, or can be copied or opened in an email program. At most five reports per hour are sent per person.
- **Questions.** Help and support includes searchable answers to common questions, covering phone access, rights, held reports, notch numbers, ear drawings, alerts, costs, data leaving the PC, recovery, updates and new users.
- **Ear drawing on the front-facing head.** The ear drawing now shows the head as the rhino faces the observer, in line with the Botswana 2007 monitoring guide. Notches are placed along the rim of each ear in the order of the reserve's pattern; positions not cut are shown faintly with their values, cut ones in gold.
- **Freehand marks on the ear drawing.** Tears, missing pieces and shapes that no tool covers can be drawn by hand with a mouse, finger or pen. Freehand lines are kept with the version and do not count towards the notch number.
- **Ear close-ups, undo and keys.** Each ear can be shown close up, from the buttons above the drawing or by clicking the ear. Changes can be undone one by one (also with Ctrl Z); Delete removes the selected mark and Esc returns to the whole head.
- **Plain explanation when a notch number cannot be drawn.** The Ears page states whether no pattern is chosen, the number is not a plain number, or no combination of the pattern's positions adds up to it.
- **Setting for ear sides.** Settings > Ear drawings selects whether the ears are named by the rhino's own left and right (default) or by the viewer's.
- **Whole-rhino photos.** A photo can be marked as showing the whole rhino. It is used on the family tree and is never compared with the ear drawing.
- **Keyboard shortcuts.** Ctrl K or / for search, g followed by a letter for the main pages, [ to fold or open the menu, ? for the list of keys and Esc to close menus and windows.
- **Right-click menu for rhinos.** In any list, a right click on a rhino offers its record, ears, family tree and sightings, and copying its name or notch number.

### Changed

- **New layout.** A sidebar menu, grouped as Register, Field, Analysis and Team, replaces the menu row and its More menu. The sidebar can be pinned open or folded to icons; the choice is kept per person. Each page's heading serves as its toolbar, and a status bar shows the EarthRanger connection, the last fetch and the last backup on every page.
- **Light and dark appearance.** Rhino Manager follows the light or dark setting of the device.
- **Typography and colour.** Headings use Aptos Display and text uses Aptos, with Segoe UI, San Francisco, Ubuntu and Noto as fallbacks. Text sizes were reduced from about twenty-five to six, capitals were removed from headings and table headers, and panels are solid instead of translucent. Male and female are shown in teal and rust instead of blue and magenta.
- **Explanations behind (i).** Help text under form fields, settings and overview figures moved into explanations shown on pointing at or tapping the (i) beside each label.
- **Family tree.** The page now has three panes: the mother lines with a search, the chosen line as a tree from left to right with zoom and fit, and the details of the selected rhino. Each card shows the rhino's photo, its newest ear photo, or an outline. The tree shows everyone or the living only.
- **Database page.** The page opens on a single table with the tables it points to and those that point to it. The full diagram remains available under Everything.
- **Alerts.** The Email and WhatsApp tab is now called Sending. A delivery setting left out of a save keeps its saved value.
- **Release notes** now follow the Keep a Changelog layout, grouped by kind of change and dated.
- The user manual, the programmer's manual and the tutorial were updated. The programmer's manual includes a checklist of the layout against the GUI guidelines of CERN (Antcheva, Brun and Rademakers) and the UI/UX design guide used for this release.

### Security

- Requests forwarded by Tailscale are never treated as coming from the PC itself, and trust in local EarthRanger tokens is switched off while phone access is on.

## [1.4.5] - 2026-12-05

### Added

- **Audience for each alert rule.** Each rule states who sees its alerts under the bell and on the Alerts page: chosen teams, chosen people, or superusers only when nobody is chosen. Superusers always see every alert.
- **Teams.** A Teams tab under Alerts groups people (for example Ops Room, Ecology, Security, Management) from everyone who has signed in. A rule can also send its email and WhatsApp messages to the members of a team who are listed under People with their EarthRanger user.
- **Sign-ins page** for superusers: who is online now (address, device, sign-in time and last activity), the log of every sign-in and every refused sign-in, and everyone who has ever signed in, with their teams. A superuser can end another person's session; this is recorded in the change log.
- **Database page** for everyone: the layout of the register as tables and links, what each table holds in plain words, its row count and its columns. No records are shown.

### Changed

- Alerts made by rules from 1.4.4 are shown to superusers only until each rule is given its teams or people.
- On phones, the More menu opens as a full menu below the menu row with each page's name.

### Fixed

- On phones, long pop-ups and long pages were partly drawn without their panel, because phone browsers stop drawing translucent blurred panels past a certain height. All panels on phones are now solid.

## [1.4.4] - 2026-12-05

### Added

- **Ear photos and ear drawings.** Each rhino's page has an Ears card, and a new Ears page shows the rhino's ear photos beside its ear drawing. Photos are uploaded from a PC or phone, or taken over from pictures attached to the rhino's reports in EarthRanger. The first drawing is made from the notch number and the reserve's ear-notch pattern and is then corrected against the newest photo. Every saved drawing is a new version; earlier versions are never changed. A drawing that no longer adds up to the notch number, or that is older than the newest photo, is flagged on the rhino's page and on the Notching page. Notches are not read from photos automatically.
- **Photo privacy and storage.** Hidden information (camera position, device, comments) is removed before a photo is kept; the picture itself is unchanged. Photos are kept encrypted beside the register with a checksum verified on every view, copied with every backup, and never deleted: a photo taken by mistake is hidden with a reason.
- **Alerts.** A bell in the header shows new alerts and the number not yet seen. The Alerts page lists every alert and lets superusers define rules: rhino not seen, seen again after a gap, death, removal, new calf, poor body condition, report held for review, too many reports to review, due for notching or dehorning, ear drawing needs a look, no sightings fetched, no recent backup and change log broken. Each rule has its own severity, rhinos, recipients, repeat interval, quiet hours, weekdays and handling of critical alerts.
- **Email and WhatsApp delivery** through a mail server (SMTP), Microsoft 365 or the WhatsApp Business Cloud API. Several findings of one rule go out as one message. Messages never carry positions and carry place names only when this is switched on. Passwords and tokens are kept in the encrypted register and are never shown again. Test messages can be sent to each person.
- **Common period filter** on every page with dates (Sightings, Map, Statistics, Report quality, Change log, Alerts): last 7, 30 and 90 days, last 12 months, this year, all time, or a date range. Each page keeps its choice while the tab is open; Sightings opens on the last 90 days.

### Changed

- **Background work** continues when the progress window is closed, when another page is opened or when the page is reloaded. A small bar in the header shows its progress and reopens the window. Fetched reports are stored in batches so that other pages remain responsive.
- The name, rights and EarthRanger light in the header form one button with a menu. Buttons, fields and dropdowns share one height. On phones, tables become cards, forms open as a full page with their buttons in reach, and the header, menus and progress bar fit the screen.
- The first fetch after this update reads every report once more to record attached pictures.
- The programmer's manual was shortened to what a contributor needs.

### Fixed

- A fetch started from To review redrew that page on completion even after another page had been opened, and forms waited for the fetch to end before closing.
- "1 values" in the change log.
- The `npm run setup` script referred to a file that does not exist.

## [1.4.3] - 2026-12-05

### Changed

- **Register IDs match the values in EarthRanger.** Calf IDs are written without separators (`133C2026` rather than `133-C-2026`), and IDs entered by hand may contain letters, digits and underscores only. The standard calf ID pattern is `{mother}C{year}`.
- **Automatic conversion.** On first start, every ID with a separator is rewritten together with its EarthRanger label. Rhinos, sightings and links made on the To review page are unchanged, and each change is recorded in the change log. An ID whose new form already belongs to another rhino is left unchanged and named in the program log.
- After the conversion, the next fetch reads every report again so that held reports that now name a rhino are released.
- IDs in the old form are still found by the search and still matched in reports and spreadsheets.

## [1.4.2] - 2026-12-05

### Fixed

- **IDs sent to EarthRanger in an accepted form.** EarthRanger accepts only letters, digits and underscores in dropdown values, so IDs with hyphens were refused. Values are now sent without them (`133-C-2026` as `133C2026`); the label shown to field staff and the ID in the register are unchanged. This applies to the rhino ID list and to the sighting form builder.
- Reports that return from EarthRanger with the value form are matched to the rhino with the hyphenated ID.
- A new ID is refused when it would read the same in EarthRanger as an existing ID.
- A value that EarthRanger would refuse is stopped before it is sent, with the reason.

## [1.4.1] - 2026-12-05

### Added

- **EarthRanger page.** The former ER list page holds everything that touches EarthRanger: the rhino ID list and the sighting form builder (moved from Settings). It states what Rhino Manager reads, the two things it can change, and that it always asks first. Each line of the ID list comparison gives its reason.
- **Confirmation before ID list changes,** naming every value to be added, renamed or switched off. Buttons that change EarthRanger are marked accordingly.
- **Setting** to update the rhino ID list in EarthRanger with every register change, or only from the EarthRanger page.
- **Old IDs still known to EarthRanger.** Where held reports record an ID that no rhino has and EarthRanger's ID list names one rhino for it, To review suggests keeping it as that rhino's old ID; the reports are then checked again.
- **Change log** shows each change value by value, before and after, with search by person, action, value and date.
- **CSV download** of any list for superusers, recorded in the change log.

### Changed

- A position of 0, 0 is held as "no GPS fix".
- Accepted or linked held reports keep their recorded condition score.
- Manual notching checks the number against the reserve's pattern; a number outside it requires explicit confirmation.
- The menu stays on one row, with Report quality, Change log, EarthRanger, Settings and Help under More.
- Versions now increase by 0.0.1 per release.

### Fixed

- One report with a wrong position no longer shrinks the map into a corner when no reserve boundary is loaded.
- A reviewer who is not a superuser no longer lands on an error after signing in.

## [1.4.0] - 2026-12-04

### Added

- **Botswana 2007 pattern.** The sample from the 2007 guide *Monitoring Botswana Rhino* is available as "Botswana, 2007 guide (1-3-5)", beside the Botswana pattern of the WWF handbook (1-1-2-4).
- **Pattern blends for introductions** between South Africa and Botswana. Numbers of either country are accepted; new numbers follow the reserve's own pattern only.
- The user manual lists the values of each pattern and where the two Botswana sources differ.

### Changed

- The sighting form builder is reached from a button at the top of the ER list page instead of the Updates card under Settings.

## [1.3.0] - 2026-12-04

### Added

- **Shared accounts with PIN profiles.** An account with PIN profiles in EarthRanger (an operations room, a gate) asks for the person's name and PIN after the password, so that sessions and the change log name the person rather than the account. Such accounts cannot sign in while EarthRanger is unreachable.
- **Review rights.** Accounts that may view, add and change rhino reports in EarthRanger may run Check all again and link, accept or set aside held reports. Changes to rhinos, settings and EarthRanger remain with superusers.
- **Created by** on To review, taken from the report's history in EarthRanger and highlighted when it differs from the reporter.
- **Report quality page** for superusers: each person's reports, the share with a fault of capture, a score and the list of affected reports. Faults remain on record after correction, with the person who corrected them. Reports can be noted as discussed with the person, and the list can be downloaded.
- A table for report quality. Earlier registers open without conversion.

### Changed

- The first fetch after this update reads every report once to record who created it.

## [1.2.1] - 2026-12-04

### Fixed

- A fetch or Check all again no longer ends in "Rhino Manager answered 502" behind a gateway that gives up on long requests; the page follows the program's progress to the end and shows the outcome.

## [1.2.0] - 2026-12-04

### Changed

- **Statistics** rebuilt with one-click periods and charts: sightings per rhino (rhinos not seen in red), reports per month, time of day, observers, the places named most often and the reasons reports are held, summarised in a few sentences at the top. The full tables remain, folded at the bottom.
- **Long lists in pages** of 50 with a choice of rows per page on Sightings, To review, the statistics tables and the ER list. Sorting, filtering and printing cover all pages.
- **To review** filter buttons are the kinds of fault and can be combined; Select all that match selects every matching line on all pages.
- Times of the last fetch and in the change log are shown in the reserve's time instead of UTC.

### Fixed

- Text placed directly on the dark background was hard to read on Statistics, Sightings, To review and under the map.
- The search box on the Animals page was too narrow for its hint.

## [1.1.0] - 2026-12-04

### Added

- **Notch and dehorn page.** To notch lists every living rhino without a notch number, those due first, with its mother, present ID and last sighting, and the next free notch numbers under the reserve's pattern.
- **Dehorning records:** horn removed (front, rear, shavings), stumps, microchip or serial numbers, storage, permit, DNA sample, vet and drugs, also shown under the rhino's immobilisations. With an interval set under Settings, the page lists the rhinos due.
- **Accept as recorded** on To review, singly or for many reports: the report enters the register with every rhino it names despite the reason it was held.
- A table for dehornings. Earlier registers open without conversion.

### Changed

- The family tree shows one card per mother line, side by side, largest families first.
- To review shows the number of reports and lines to review, with a button per reason; the count on the tab stays current.
- The page says "select" where it said "tick".

### Fixed

- Select all shown stopped half-way when the register checks below the list had findings, leaving the buttons switched off.
- A switched-off button no longer shows a busy cursor.

## [1.0.3] - 2026-12-04

### Added

- **Check all again** on To review re-examines held reports against the register as it stands, and runs automatically after an import. Reports held only because their rhino was missing are released.
- **Remember this ID for this rhino** when linking held reports keeps the recorded ID as an old ID of the rhino, so that other reports with it find the rhino.

### Changed

- The fetch result states how many reports were released from review.

## [1.0.2] - 2026-12-04

### Changed

- Import finds the sheet holding the list of rhinos in a workbook with several sheets and allows another to be chosen. Summaries and tables of totals are not taken for lists; a file without a list is refused with the reason.
- The row of headings may be a few rows down; row numbers are those of the spreadsheet.
- The import page shows first whether the file can be loaded, then the totals, the decisions taken, how each column was read and the first rhinos as they will be loaded.
- A column with the date of birth as written ("May/Jun 2005", "2006/07") sets how certain the date is, and is used when the date column holds no date.
- "Died" with "presumed" in the notes loads as presumed dead; "Orphan (in care)" loads as alive, orphan and in care; a dash is read as empty.

## [1.0.1] - 2026-12-04

### Added

- Import analyses the spreadsheet before reading it, recognising each column by its heading or its contents, and shows how every column and value was read.
- Import understands yes/no status columns, the certainty of the date of birth and the species. Where a rhino is gone without a date, the notes are read for one.
- Dead and presumed dead rhinos get a mortality record, and their IDs close on the day they died. Orphans are recognised from the notes.
- IDs that are not notch numbers are kept as old IDs, and the rhino gets its calf ID.
- Ear-notch patterns from the WWF Rhino Monitoring Handbook (Botswana, Kruger, KwaZulu-Natal, Eastern Cape, Kenya, Namibia, Zimbabwe), chosen under Settings. Import names the patterns the notch numbers fit and flags numbers that cannot be cut.

### Changed

- "Notch number" and "ID" replace "code" throughout. Search accepts `notch:237`.

## [1.0.0] - 2026-12-04

### Added

- The register: every rhino with its notch number and IDs, mother and calves, sightings, immobilisations, mortality or removal, in one encrypted file with a nightly backup and a log of every change.
- EarthRanger integration: sign-in with each person's own account, sightings fetched from the sighting forms, and the rhino ID list for field forms kept in step with the register.
- Data integrity: reports with any fault are held with the reason until corrected; only new and corrected reports are added; register checks list contradictions.
- Import of a whole register from a spreadsheet after every row is checked.
- Search, family tree, and statistics by observer, month, rhino and kind of fault.
- Map: sightings, heat map, home ranges, range overlap, associations and space use, by published methods.
- The standard sighting form, previewed and created in EarthRanger beside the existing forms.
- Viewing without EarthRanger, with a light showing whether it can be reached.
- Display inside a dashboard page that a superuser allows.
- Updates checked against the publisher's signature and installed when a superuser asks.
- Tutorial, user manual, programmer's manual and release notes inside the program.
- Plug-ins, starting with the BREPP site (black rhino), still in development.
- Licensed under the GNU General Public License, version 3 or later.
