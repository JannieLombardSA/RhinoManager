# Rhino Manager: user manual

For everyone who uses Rhino Manager. It follows the version shown at the bottom of every page and is kept up to date with each release. The same text is under **Help** in the program.

## 1. What Rhino Manager is

Rhino Manager is a reserve's rhino register: every rhino, its notch number and IDs, mother and calves, sightings, immobilisations, deaths and removals, with a log of every change. It runs on one PC of the reserve and works together with EarthRanger:

- People sign in with their own EarthRanger name and password. Rhino Manager keeps no passwords.
- Sightings are fetched from EarthRanger's sighting reports.
- The list of rhino IDs that field staff choose from in EarthRanger is kept in step with the register.

The register is one encrypted file. Nothing about rhinos is sent to any other service.

## 2. Who may do what

| Your EarthRanger account | In Rhino Manager |
|---|---|
| May not view rhino reports | Cannot sign in |
| May view rhino reports | Sees everything; changes nothing |
| May view, add and change rhino reports | As above, and may review: fetch everything again (**Check all again**) and link, accept or set aside the reports held on the To review page. Does not change rhinos, settings or EarthRanger, and does not see Report quality |
| Superuser | Sees and changes everything, including Settings |

The rhino reports are the report category `rhino_monitoring` in EarthRanger. In EarthRanger's administration these rights sit in the permission sets the account belongs to.

### Accounts several people use

An account with PIN profiles in EarthRanger (an operations room or a gate, where each person has a profile and a PIN under one shared account) is asked a second question after the password: **Who is signing in?** Choose your own name and give your own PIN, exactly as in EarthRanger.

- The session, the change log and everything done then stand in the name of the person, not of the account.
- The PINs are read from EarthRanger and compared inside Rhino Manager; they are never sent to the browser and never kept.
- Five wrong PINs for one name block that name for 15 minutes.
- The account itself can be chosen too, with the account's own PIN.
- Such an account cannot sign in while EarthRanger cannot be reached, because the PIN cannot be checked then.
- This happens by itself for every account that has profiles; nothing needs setting.

Rights are asked from EarthRanger again every few minutes, so a change there takes effect without anything being done here.

## 3. Starting and stopping

- **Start:** double-click **Rhino Manager** (desktop or the program folder). It starts in the background and opens in your browser.
- **Stop:** double-click **Stop Rhino Manager**.
- **Sign in** with your EarthRanger name and password. After a while without use you are signed out.
- After signing in, a red band names any part of the EarthRanger connection that does not work. See section 12.

## 4. First use

The first time a browser opens Rhino Manager, a short **tutorial** walks through the pages. Open it again at any time under **Help**. After an update, a **New in this version** note is shown once.

## 5. Overview

The population today: rhinos alive, by sex and by age class A to F, orphans in care, deaths this year, reports waiting for review and the rhinos longest not seen. **Fetch new sightings** asks EarthRanger at once; **Print** gives a printable page.

| Age class | Age |
|---|---|
| A | 0 to 3 months |
| B | 3 to 12 months |
| C | 1 to 2 years |
| D | 2 to 3.5 years |
| E | 3.5 to 7 years |
| F | over 7 years |

## 6. Search

The search box is on every page (Ctrl+K). It finds:

- rhinos by name, also when misspelt, and by any notch number or ID they have had, including old ones;
- rhinos by mother;
- sightings by place, person or EarthRanger number;
- mortalities, reports to review and, for superusers, lines of the change log.

Plain words narrow the search: *females*, *bulls*, *calves*, *class D*, *orphans*, *dead*, *2024*, *not seen 30 days*. For one field only: `notch:237`, `mother:name`, `place:"north pan"`, `er:97590`. The results say how the search was understood.

## 7. Animals and one rhino's record

**Animals** lists every rhino; the buttons at the top filter by status. Click a rhino for its record: details, notch number, current and earlier IDs, mother and calves, sightings, immobilisations, and its mortality or removal.

Superusers have these buttons on a record:

| Button | Use it when |
|---|---|
| Edit | A detail is wrong or was unknown (sex, date of birth, mother, notes) |
| Notch | A calf has been notched: the calf ID is closed and the notch takes over |
| Immobilisation | The rhino was darted (date, reason, vet, what was done) |
| Mortality | The rhino died or is presumed dead |
| Removal | The rhino left the reserve (translocation, sale) |
| Reinstate | A death or removal was recorded by mistake |
| Change ID | A notch number or ID was recorded wrongly |

Every change asks for a reason where it matters, and is written to the change log.

### Notch numbers and IDs

- Rhinos from the notching class up (class D unless changed under Settings) carry their notch number.
- A calf too small to notch gets its mother's notch, C and its year of birth: a calf of cow 365 born in 2026 is `365C2026`. The ID is made by itself when the calf is added with its mother and date of birth. It holds no dashes or spaces because EarthRanger only takes letters, numbers and underscores in a value, and the ID in the register is exactly the value in EarthRanger. A register made before version 1.4.3 had IDs such as `365-C-2026`; these were rewritten by themselves at the first start of 1.4.3, with every sighting and link kept, and the old way of writing is still found by the search.
- A dead or removed rhino is taken off EarthRanger's list of IDs; its record stays in the register.

### Loading many rhinos at once

A superuser can load a whole register from a spreadsheet: **Animals > Import from spreadsheet**.

1. Use one rhino per row, under a row of headings. The layout and the wording of the headings are yours; Excel (.xlsx) and CSV files work. You do not have to change your spreadsheet to suit the program: a workbook may have other sheets (a summary, lookup lists), and the headings may be a few rows down.
2. Drop the file on the page. Rhino Manager finds the sheet that holds the list and tells you, from top to bottom:
   - **Ready to load, or not ready.** The first box says whether the file can be loaded and which sheet was read. If the wrong sheet was read, choose the right one there. A file without a list of rhinos is refused.
   - **To correct in the spreadsheet** (only when not ready): what must be corrected, with the row numbers of your spreadsheet.
   - **1. Do these totals look right?** How many rhinos, alive, dead, presumed dead or removed; sexes; how sure the dates of birth are; the IDs the rhinos will get; the mothers found; and the ear-notch patterns your notch numbers fit.
   - **2. What was decided for you.** Where the sheet did not say something outright, the program decided, and says so here by kind, for example "Death read from the notes (4)". Click a line to see which rhinos.
   - **3. How your columns were read.** Which columns are used and which are not. Open the list to see what each column was taken for and how each of its values was read ("Died (2) → Dead"), and to change a match; the sheet is read again at once.
   - **4. The first rhinos, as they will be loaded.**
3. If something must be corrected, correct it in the spreadsheet and drop it again. **Load** is only available when nothing is left to correct; then all rhinos are loaded together.

What is understood:

| In your file | How it is read |
| --- | --- |
| Name | The rhino's name. Every rhino needs one. |
| Notch number | A plain number (365) is the rhino's notch number. Anything else (365-A) is kept as an old ID so that earlier records still find the rhino; the rhino then gets its calf ID from its mother's notch number and its year of birth. |
| Sex | M, F, male, female, bull, cow; unknown or empty for an unsexed rhino. |
| Species | White or black; white when the file has no such column. |
| Date of birth | A full date (07/03/2019, 2019-03-07, 7 Mar 2019; day first), a month and year (March 2019) or a year (2019). |
| How sure the date is | Words such as exact, month, year or estimate. Without this column, the way the date is written decides. |
| Date of birth as written down | A column such as "Born (as recorded)" with entries like Mar 2024, May/Jun 2005 or 2006/07. It tells how sure the date is, and is used when the date column holds something that is not a date. |
| Mother | Her name or her notch number, in the file or in the register. A mother who is in neither is kept by name as a mother from outside. |
| Status | Words such as alive, died, presumed dead, missing, sold, translocated, orphan (in care); or yes/no columns such as "in the population" and "presumed dead". |
| Date and cause of death | As for dates. The cause gives the category (poaching, fighting, disease, accident, management, natural, pending). |
| Origin | "Born here" and the like, or where the rhino came from. |
| Notes | Kept as they are. Where the columns say a rhino is gone but give no date, the notes are read for it ("Died 23/24 Jul 2026; cause pending"). "Orphan" or "hand-reared" marks the rhino as an orphan. |

A rhino loaded as dead or presumed dead gets a mortality record, and its IDs are closed on the day it died. If no date of death can be found anywhere, today's date is recorded as an estimate and this is pointed out; correct it on the rhino's record. Importing changes nothing in EarthRanger.

### Notch numbers and ear-notch patterns

A notch number is the sum of the values of the notches and holes cut in a rhino's ears. Range states give the positions different values, so the same ears read differently under different patterns. Rhino Manager knows the patterns shown in the WWF Rhino Monitoring Handbook (Botswana, Kruger, KwaZulu-Natal, Eastern Cape, Kenya, Namibia and Zimbabwe) and the sample in the 2007 guide *Monitoring Botswana Rhino*. Choose yours under **Settings > Data checks, IDs and field work > Ear-notch pattern**. The import then points out a notch number that cannot be cut under your pattern; it does not refuse it. When you record a notching by hand, a number outside the pattern is refused unless you select **Outside the notch pattern: use this number anyway**. Leave the setting on "No check" if your reserve numbers its rhinos another way.

| Pattern | Left ear | Right ear | Highest number |
|---|---|---|---|
| Botswana (WWF handbook) | 1, 1, 2, 4, hole 100 | 10, 10, 20, 40, hole 200 | 388 |
| Botswana, 2007 guide | 1, 3, 5, hole 100 | 10, 30, 50, hole 200 | 399 |
| Kruger and KwaZulu-Natal | 1, 2, 4, hole 100 | 10, 20, 40, hole 200 | 377 |
| Eastern Cape | 1, 2, 4, 8, hole 100 | 10, 20, 40, 80, hole 200 | 465 |

The two Botswana sources do not agree. Under the 2007 sample no number can hold a 2 or a 7 (no 20 or 70 either), so a register with numbers such as 123 or 237 was not notched that way. Choose the one your rhinos' numbers fit; the import page says which patterns fit them all.

**Blends, for introductions between South Africa and Botswana.** A reserve that holds rhinos brought in from the other country chooses a blend:

- Botswana, with rhinos brought in from South Africa
- Kruger, KwaZulu-Natal or Eastern Cape, with rhinos brought in from Botswana

With a blend, a notch number that can be cut under either country's pattern is accepted without remark. New notch numbers on the Notch & dehorn page are given out under the reserve's own pattern only, and a number any rhino has ever carried, brought in or not, is never given out again. A rhino brought in keeps the number it came with; a number already in use is refused, as always.

A limit to know: Rhino Manager works with the numbers, not with the cuts. The Kruger and KwaZulu-Natal positions are the same as Botswana's, so those ears read the same in both. Eastern Cape places its notches differently (and has an 8 and an 80), so such a rhino must be read under its own pattern in the field.

A rhino that is not yet notched has no notch number. It is known by its name and by its calf ID, which is made from its mother's notch number and its year of birth.

## 8. Family tree

One card per mother line, the largest families first, calf under mother. A line that starts with a mother from outside the reserve is headed by her name. Rhinos without a known mother and without calves are gathered in the last card. Click a rhino to open its record.

## 8a. Notching and dehorning

**To notch** lists every living rhino without a notch number, so you can plan who to notch next:

- **Notch now**: the rhino has reached the class from which your reserve notches (Settings). The oldest are at the top.
- **In about n mo**: it reaches that class in so many months.
- **Age unknown: check**: it has no date of birth, so the program cannot tell.

Each line shows the mother, the ID the rhino carries now, and where and when it was last seen, which is where to start looking. Above the list are the next notch numbers still free under your ear-notch pattern; choose the pattern under Settings to see them. Notching itself is recorded on the rhino's own page with **Notch**.

**Dehorning** keeps the record of every dehorning. A superuser presses **Record a dehorning** and gives the rhino and the date and, as far as they are known: the horn removed (front, rear and shavings, in grams), the stumps left (in millimetres), the microchip or serial numbers of the horn, where the horn is kept, the permit number, whether a DNA sample was taken and its number, the vet, the drugs and the outcome. The dehorning is also listed under the rhino's immobilisations. The page totals the horn removed.

If you set the months between dehornings and the class from which rhinos are dehorned (Settings), the page also lists the rhinos **due for dehorning**: those never dehorned and those whose last dehorning is longer ago than the interval, the most overdue first. Leave the interval at 0 if your reserve does not dehorn on a schedule.

Horn records are sensitive. They are in the encrypted register like everything else, and are seen only by people who may view rhino records in EarthRanger.

## 9. Sightings

Sightings come only from EarthRanger. They are fetched by themselves while someone is signed in, and at once with **Fetch new sightings**. The pop-up shows the step and the percentage; it can be closed while the work carries on.

A sighting enters the register only when the whole report passes every check. Otherwise it is held under **To review**.

### Only new data is added

A fetch reads what changed in EarthRanger since the last one. A report that is already in the register and unchanged in EarthRanger is left out, by its EarthRanger number. The result says how many reports were new, how many were corrected in EarthRanger and replaced, how many were already there, and how many are held.

### Observers: the standard

- **The observer is the person under Reported by in EarthRanger.** On a phone that is the person signed in with their own PIN. Every person who records sightings therefore needs their own EarthRanger user, also if they never use the web page. Create them in EarthRanger's administration under Users, and give each a PIN profile for the shared devices.
- **When the Ops Room captures a sighting for someone else, choose that person under Reported by.** A report with nobody under Reported by is held. So is a report left in the name of an account listed under Settings as capturing for others.
- **Others who were present are written in the report's notes**, on a line of their own, like this: `Present: A. Ranger; B. Scout`. Names are separated by semicolons. The word before the colon can be changed under Settings.

## 10. To review

### Held reports

A report is held, whole, when any of this is true:

| Reason | What to do |
|---|---|
| No rhino recorded | Add the rhino to the report in EarthRanger |
| No position, or a position outside the reserve | Correct the position in EarthRanger |
| Time in the future | Correct the time in EarthRanger |
| Notch number or ID not in the register | Correct it in EarthRanger, or add the rhino to the register |
| Nobody under Reported by, or an account that captures for others | Choose the real observer under Reported by in EarthRanger |
| Same rhino twice in one report | Remove the double entry in EarthRanger |
| Sighting before birth, or after death or removal | Check the notch number, the date, or the rhino's record |
| Same rhino at the same place within five minutes | Usually a report sent twice: set the copy aside |
| The rhino would have had to move faster than the limit | One of the two sightings has the wrong rhino, place or time |

**Correct the report in EarthRanger.** It is fetched again by itself and leaves the list when it passes.

A superuser may instead **Link** a line to a rhino or **Set aside** a line, with a reason. That is a deliberate decision and is logged.

The box at the top says how many reports there are to review and in how many lines (a report with several faults, or several unknown rhinos, has a line for each). Click a kind of fault there to show only its lines; click it again to show all. The list is shown 50 lines at a time; **Select all that match** selects every line that fits the filter, on all pages.

**Accept.** Takes the report into the register as it was recorded, with every rhino it names, in spite of the reason it was held for. Use it for a report that is right but, for example, has no GPS position: it then counts as a sighting of each rhino, but cannot be shown on the map. A report that names an ID the register does not know cannot be accepted until that ID is linked to its rhino. **Accept selected as recorded** does the same for all selected lines and says how many it had to leave.

**Check all again.** A report is held as it stood when it was fetched. When rhinos are added to the register afterwards (for example by importing a spreadsheet), press **Check all again**: every report is read from EarthRanger once more and checked against the register as it is now, and reports held only because their rhino was not yet in the register go in by themselves. This happens by itself straight after an import.

**IDs the field recorded that the register does not know.** Old forms often hold IDs of their own, such as 237B for a calf. Type the ID in the filter, choose **Select all that match**, press **Link selected to a rhino**, choose the rhino and select **Remember this ID for this rhino**. The ID is kept as an old ID of that rhino, and every other report that records it, now or later, finds the rhino by itself.

### Many at once

1. Type in **Show only lines containing...** to narrow the list, for example to one reason or one person.
2. Select lines, or **Select all that match** (every line that fits the filter, on all pages).
3. Press **Set selected aside** or **Link selected to a rhino** and give one reason for all of them.

Each line is written to the change log with that reason.

### Old IDs that EarthRanger still knows

When held reports record an ID that no rhino in the register has, Rhino Manager looks the ID up in EarthRanger's rhino ID list. Where that list names exactly one rhino of the register for it, the To review page shows the ID above the list with that rhino. Clear the box of any that is wrong and press **Keep the selected as old IDs and check again**: each ID becomes an old ID of its rhino, and the reports that record it are checked again and released. Nothing is changed in EarthRanger.

An ID that EarthRanger's list does not know, or whose label names no rhino or more than one, is not suggested; link those by hand with "Remember this ID".

### Register checks

Below the held reports: records in the register that contradict themselves or white rhino biology, such as a calf of a mother under five years, calves less than 16 months apart, a death without a mortality record, a calf ID that does not fit mother or year, a rhino due for notching, or one not seen for 90 days. Open the rhino and correct it; the finding goes away by itself.

## 10a. Report quality (superusers)

Every rhino report fetched from EarthRanger is checked, and what was wrong with it is kept against **the person who created it**. The creator is read from the report's history in EarthRanger (the entry that added the report). It is the PIN profile when one was used, and is not always the person named as the reporter. The To review page shows it as **Created by**, in bold when it differs from the reporter.

| Counted towards the score | Listed, not counted |
|---|---|
| No rhino recorded | Notch number or ID not in the register, or dates that do not fit it |
| Position missing or outside the reserve | A duplicate or impossible move |
| Time in the future | |
| Observer not recorded (a shared account with no observer chosen) | |
| The same rhino twice in one report | |
| A condition score that cannot be read | |

The second column is not counted because the register may be the one at fault, for example an old calf ID that was valid when the report was made.

- **Score**: the share of a person's reports without a counted fault.
- A fault **stays on the person's record** after the report is corrected in EarthRanger. The page then shows who corrected it and when.
- Click a name for that person's faulty reports. **Only those still wrong** leaves out the corrected ones. **Download this list (CSV)** gives the list for a meeting or a file.
- **Note as taken up** records that the report was discussed with the person, with what was said. The note is written to the change log.
- Choose a period at the top to score a month or a shift cycle.

Limits to know:

- The faults are those the report had when Rhino Manager first saw it. A report corrected in EarthRanger before Rhino Manager ever fetched it shows as clean.
- The first fetch after updating to 1.3.0 reads every report once to fill this page. Until then the page says how many reports have no creator yet.
- Reports made before EarthRanger kept a history have no creator.

## 11. Map

Choose what to show, the rhinos (none chosen means all together) and the period, then **Draw**. **Save picture** saves the map as an image.

| Show | What it is | Read it as |
|---|---|---|
| Sightings | One dot per report | Where rhinos were seen |
| Heat map | Density of sightings | Where sightings concentrate |
| Home ranges | Outer polygon, 95% polygon, kernel range and core, per rhino (up to 8) | The area a rhino was seen in; the table gives hectares |
| Associations | Which rhinos are seen together | Index from 0 (never together) to 1 (always) |
| Space use | Sightings per grid cell | How much of the reserve has sightings |

The methods and their references are stated under each result and in the README.

**Caution.** Sightings show where rhinos were *seen*, which depends on where people looked. Results lean towards roads, waterholes and patrol routes. Fewer than 30 locations for a rhino is flagged as unreliable. Say so, with the number of locations and the period, whenever a figure is reported.

## 11a. Statistics

What was recorded in a period. Choose **Last 30 days**, **Last 90 days**, **Last 12 months**, **This year** or **All time**, or give your own dates.

- **The figures at the top:** how many of the living rhinos were seen, reports accepted, rhino sightings in them, people who recorded, and reports held for review with their share of all reports.
- **In short:** the period in a few sentences: how many rhinos were seen, which were not, who recorded the most, and the most common reason reports are held.
- **How often each rhino was seen:** every living rhino, the least seen first, with the day it was last seen. A rhino not seen at all in the period is red.
- **Reports per month:** accepted (gold) and held (red).
- **Time of day:** when reports are made. It shows when monitoring happens, not when rhinos are active.
- **Who recorded:** the ten people with the most reports, accepted and held. A large red part shows where capture in EarthRanger needs attention; it does not measure effort.
- **Places named most often:** from the place written in the reports.
- **Why reports are held:** held reports by kind of fault, with a link to To review.
- **Show the figures as tables:** the full observer and month tables; click a column heading to sort.

## Long lists and downloads

Superusers see **Download this list (CSV)** under every list. It writes every line, also those on other pages, and each download is written to the change log. A downloaded file is not encrypted: treat one that holds positions as you would the register.


A list of more than 50 lines is shown one page at a time, with **Previous** and **Next** under it and a choice of rows per page. Sorting and filtering work across all pages, and printing prints every line.

## 11b. Working without EarthRanger

The light next to your name is green when EarthRanger can be reached and red when it cannot.

- With a red light you can still view, search, use the map and the statistics, and read the manuals.
- Nothing can be changed and no new sightings arrive until the light is green again.
- An account several people use (one that asks for a name and PIN) cannot sign in while the connection is down.
- If you are not signed in when the connection is down, sign in with the name and password you last used here. That works for a number of days after your last sign-in through EarthRanger (14 unless changed under Settings), and gives viewing only.

## 11c. What changes EarthRanger

Fetching, reviewing, importing, the map, the statistics, settings, backups and updates never change anything in EarthRanger.

| Action | What it changes in EarthRanger |
|---|---|
| EarthRanger page, part 1, the button to make the changes | Adds, renames or switches off values in the rhino ID dropdown |
| Adding a rhino, notching, changing an ID, recording a death or removal, reinstating (once the ID list is in use, and unless Settings says the list is only changed from the EarthRanger page) | The same dropdown, for that rhino |
| Recording a death, when a mortality form is set | Creates one new mortality report |
| EarthRanger page, part 2, Create in EarthRanger | Adds one new form and its new choice lists; changes nothing that exists |

Buttons that change EarthRanger carry the mark **Changes EarthRanger**. Before any of these, a pop-up says what will change: for the ID list it names every value that will be added, renamed or switched off. **Cancel** leaves both the register and EarthRanger as they were. Reports already captured are never changed.

## 11d. The EarthRanger page (superusers)

**More > EarthRanger** holds everything that touches EarthRanger, in two parts. The top of the page says what Rhino Manager reads and the two things it can change.

**1. Rhino ID list.** The dropdown field staff pick the rhino from on the sighting form. The page compares the list in EarthRanger with the register and gives a line for each difference, with the reason:

| Line | Meaning |
|---|---|
| Add | A living rhino's ID is missing from the list in EarthRanger |
| Correct | The name shown next to an ID differs from the register |
| Switch off | No living rhino has this ID, so it should no longer be picked |

Press the button to make the changes; the pop-up names every value first. If the list matches, the page says so and there is nothing to press.

**2. Sighting form.** The form builder, described next.

### The standard sighting form

**More > EarthRanger > 2. Sighting form** creates a new form in EarthRanger that fits the register. Use it when you want field staff to pick rhino IDs from the register's list instead of typing them.

1. Make the rhino ID list first, in part 1 of the page.
2. Choose the form's name and the category it goes under, and untick the optional fields you do not want (place, activity, body condition).
3. Look at the preview in phone and web size. The fields work, so you can try adding rhinos; nothing is saved.
4. Read "What will be added to EarthRanger", then **Create in EarthRanger** and confirm.

The form is added beside your existing forms and is switched off. Open it in EarthRanger, check it, and switch it on there when you are ready. Your existing forms keep working, and Rhino Manager reads old and new forms together, so you can move field staff over in your own time. Nothing that exists in EarthRanger is changed, and no report already captured is touched.

On the form, the observer is EarthRanger's own Reported by, and the time and position are EarthRanger's own fields.

## 11e. Change log (superusers)

**More > Change log** lists every change to the register, newest first: when, who, what, which record and the reason. **What changed** opens the values of that change, each as before and after. Type in the box to find a person, an action or a value, and set the dates to narrow the period. The line at the top says whether the log checks out: lines can be added, never altered or removed.

## 12. Settings (superusers)

- **Reserve:** name, hours ahead of UTC, language.
- **EarthRanger:** which forms hold rhino sightings, the form for deaths, the dropdown for rhino IDs, how often to fetch.
- **Data checks, IDs and field work:** the fastest a rhino can move, the reserve's ear-notch pattern, the class from which rhinos are notched, the calf ID pattern, the class from which rhinos are dehorned and the months between dehornings.
- **Backup:** folder, hour and number of backups kept. Any folder works: another disk, a USB disk, a network share, or a folder that OneDrive, Google Drive or Dropbox synchronises.
- **Observers:** the accounts that capture for other people, and the word that names who else was present.
- **Plug-ins:** BREPP site (black rhino). Switching it on adds the Black rhino page; that part is still in development.
- **Show inside a dashboard:** the addresses of dashboards that may show Rhino Manager in one of their pages. Leave it empty if you have no dashboard. People still sign in to Rhino Manager inside the dashboard.
- **Updates:** the update address, **Check for updates**, and installing a release (section 14).
- **Connection and backup:** **Test the EarthRanger connection** lists each part with a tick or a cross; **Back up now** writes a backup at once.
- **Reserve boundary:** load a shapefile (zipped, or its `.shp` and `.prj` together) or a Google Earth KMZ/KML. It is shown with last year's sightings so you can see that it fits.

Changes apply at once and are logged.

## 13. Backups and the key

- Every night an encrypted copy of the register is written to the backup folder.
- The register and every backup open only with the **register key**, shown once at setup. Keep it on paper or a USB stick in a safe, never in the backup folder. Without it the register cannot be recovered by anyone.
- To put a backup back, see the programmer's manual, section "Commands".

## 14. Updates

When the publisher releases a new version and an update address is set, superusers see a note after signing in.

1. **Settings > Check for updates.**
2. **Download and check**: the release is downloaded and refused unless it is signed by the publisher.
3. **Restart now**: Rhino Manager stops, puts the new version in place and starts again. If the new version does not start, the earlier one is put back by itself.

The register is never part of an update and is not changed by one.

## 15. Trying it with invented data

The folder `demo` holds an invented register (`demo-register.json`) and an invented reserve boundary (`demo-boundary.kml`). At setup, choose them as the first register and the boundary. Nothing in them is real. Some reports are faulty on purpose, to show the To review page.

## 16. When something goes wrong

| What you see | What to do |
|---|---|
| The page does not open | Start Rhino Manager again. If it still fails, run `app\run-with-window.cmd` to see its messages |
| "Could not reach EarthRanger" with a reason | Check the internet connection; then Settings > Test the EarthRanger connection |
| "That PIN is not right" | Use your own EarthRanger PIN, the one you use in EarthRanger itself. After five wrong tries wait 15 minutes |
| "EarthRanger does not let Rhino Manager check the PIN" | EarthRanger did not give the profile's PIN. Tell the person who looks after EarthRanger |
| A form is marked as missing | Settings > EarthRanger: choose the forms that hold sightings |
| "Rhino Manager answered 502" (or 504) | A gateway between you and the program gave up waiting. From 1.2.1 a fetch carries on and shows its outcome all the same. If it appears elsewhere, try again; if it keeps appearing, the program or the gateway is not running |
| Sightings all go to review | The register is empty or the notch numbers in the reports do not match it: see the reasons on the To review page. If the rhinos were added after the reports were fetched, press Check all again there |
| Signed out unexpectedly | You were idle longer than the limit under Settings |
