# Rhino Manager: user manual

For everyone who uses Rhino Manager. It follows the version shown at the bottom of every page and is kept up to date with each release. The same text is under **Help and support** in the program.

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
- **The menu** on the left lists every page, grouped as Register, Field, Analysis and Team, with Settings and Help and support at the bottom. The pin at its top keeps it open; without the pin it folds to a row of icons (point at an icon for its name) and opens over the page with the menu button or the **[** key. Each person's choice is kept in the browser for the next sign-in.
- **Your initials** at the bottom of the menu carry a green dot when EarthRanger can be reached and a red one when it cannot. Click them for your name, account and rights, the connection, the keyboard shortcuts and **Sign out**.
- **The page's own bar** at the top holds its title and its buttons. At its right are the **bell** (alerts, see 11f) and, while work runs in the background, a small progress bar (see 9).
- **The status bar** at the bottom shows on every page whether EarthRanger can be reached, when sightings were last fetched and when the last backup was made.
- **Explanations** sit behind a small (i) beside a word: point at it, or tap it on a phone.
- **Right-click a rhino** in any list for a short menu: open it, its ears, its family tree, its sightings, or copy its name or notch number.
- **Keys:** **Ctrl K** or **/** searches; **g** then a letter opens a page (o overview, a animals, f family tree, s sightings, r to review, n notch and dehorn, m map, t statistics, l change log, h help); **[** folds or opens the menu; **?** lists the keys; **Esc** closes a menu or window.
- **Light and dark.** Rhino Manager follows the light or dark setting of the PC or phone.
- **On a phone** the menu opens with the menu button at the top left and closes when a page is chosen. Tables become a list of cards with each value named, and forms open as a full page with Save and Cancel at the bottom. How phones reach Rhino Manager is in section 3a.
- After signing in, a red band names any part of the EarthRanger connection that does not work. See section 12.

## 3a. Phones and other computers

Rhino Manager runs on one PC. Phones and laptops open it from that PC through **Tailscale**, a private network between the reserve's own devices. Nothing is opened to the internet, there is no dashboard or gateway to set up, and it works the same on the reserve's Wi-Fi and away from it. A phone keeps no copy of the register: every page is read from the PC and every change is saved there at once, so there is nothing to keep in step.

A superuser sets it up once, **on the PC that runs Rhino Manager** (**Settings > Phones and other computers**):

1. Install Tailscale on the PC from tailscale.com and sign in with the reserve's account. The card shows the PC's name and the account once this is done.
2. If asked, allow HTTPS certificates for the Tailscale network (one click on the Tailscale page that opens).
3. Select **Let phones in**. The card shows the address phones open, for example `https://ops-pc.tail1234.ts.net`, with **Copy** beside it.
4. On each phone or laptop: install the Tailscale app, sign in with the same account, open the address and add it to the home screen. Rhino Manager then opens like an app.

People sign in on the phone with their own EarthRanger name and password, as on the PC, and have the same rights. The **Sign-ins** page shows them as "Tailscale: name". **Stop phone access** closes the door again. Phone access can be switched on and off only on the PC itself, never from a phone.

When the PC is switched off or asleep, the phone shows a page saying that Rhino Manager cannot be reached, and nothing else; no rhino record is kept on the phone. Tailscale's free Personal plan covers up to six people for non-commercial use; a reserve run as a business may need a paid plan (see tailscale.com/pricing).

## 4. First use

The first time a browser opens Rhino Manager, a short **tutorial** walks through the pages. Open it again at any time under **Help and support**. After an update, a **New in this version** note is shown once.

**Help and support** also holds:

- **Questions:** short answers to the questions people ask most, with a box to find one.
- **Report or suggest:** report a problem, raise a concern or suggest a feature. Point at the part of Rhino Manager it is about (open another page from the menu first if needed) and click it, or choose **The whole page**. Say what happened and what should have happened, and give an email address if you want an answer. The whole message is shown before it goes: rhino names, notch numbers, IDs and positions are taken out, but leave out anything else the reserve keeps private. When email is set up under **Alerts > Sending**, **Send** sends it to the maker of Rhino Manager (jan.louis.lombard@gmail.com); otherwise copy it, or open it in an email program, and send it from there. At most five reports an hour are sent per person.
- the user manual, the programmer's manual and the release notes.

## 5. Overview

The population today, in one row of figures: rhinos alive, by sex, orphans in care, deaths this year, reports waiting for review and the rhinos not seen lately. The (i) beside a figure says what it counts. Below are the age classes A to F and the rhinos longest not seen. **Fetch new sightings** asks EarthRanger at once; **Print** gives a printable page.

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

**Animals** lists every rhino; the buttons at the top filter by status. Click a rhino for its record: details, notch number, current and earlier IDs, mother, father and calves, sightings, immobilisations, introductions, DNA samples, and its mortality or removal.

Superusers have these buttons on a record:

| Button | Use it when |
|---|---|
| Edit | A detail is wrong or was unknown (sex, date of birth, mother, father, notes) |
| Notch | A calf has been notched: the calf ID is closed and the notch takes over |
| Immobilisation | The rhino was darted (date, reason, vet, what was done) |
| Record introduction | The rhino was brought onto the reserve: where from, its number or name there, the day it arrived, the permit and who moved it |
| Record DNA sample | A sample was taken for DNA (blood, tissue, hair, horn or dung): its sample or kit number, the laboratory, when it was sent and the result |
| Mortality | The rhino died or is presumed dead |
| Removal | The rhino left the reserve (translocation, sale) |
| Reinstate | A death or removal was recorded by mistake |
| Change ID | A notch number or ID was recorded wrongly |

Every change asks for a reason where it matters, and is written to the change log.

**Father.** A father can be chosen under Edit when it is known, for example from DNA results. Only a bull or a rhino of unknown sex can be chosen. The father is shown on the record and on the identikit.

**Introductions** do not change the rhino's origin by themselves: edit the rhino and set **Origin** to Introduced as well. An introduction recorded by mistake can be deleted by a superuser, with a reason, like any other record.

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

The page has three parts:

- **Mother lines** on the left: every line that starts with a cow (or a rhino with calves) whose own mother is not in the register, the largest first, with its notch number, its generations and how many rhinos it holds. **Find a rhino or line** narrows the list to the lines holding that name. Rhinos with no mother and no calves recorded are under **Others** at the end.
- **The tree** in the middle: the chosen line from left to right, the line mother first, then her calves, grand-calves and great-grand-calves. Each card shows the rhino's photo (a photo of the whole rhino, otherwise its newest ear photo, otherwise its ears from its ear drawing or notch number, otherwise an outline), its name, notch number, age class and year of birth. The coloured edge is the sex: rust for female, teal for male, grey for not yet sexed. Dashed cards died or left the reserve. **Everyone** or **Alive only** (alive only keeps a dead mother when calves of hers are alive); **−**, **+** and **Fit** zoom.
- **Details** on the right: the selected rhino's age class, birth, mother, status, when it was last seen and its calves, with **Open**, **Sightings** and **Ears**. Double-click a card to open the rhino.

To put a photo on a card, add a photo on the rhino's Ears page and choose **the whole rhino** where it asks which ear it shows. Such a photo is never compared with the ear drawing.

## 8a. Notching and dehorning

**To notch** lists every living rhino without a notch number, so you can plan who to notch next:

- **Notch now**: the rhino has reached the class from which your reserve notches (Settings). The oldest are at the top.
- **In about n mo**: it reaches that class in so many months.
- **Age unknown: check**: it has no date of birth, so the program cannot tell.

Each line shows the mother, the ID the rhino carries now, and where and when it was last seen, which is where to start looking. Above the list are the next notch numbers still free under your ear-notch pattern; choose the pattern under Settings to see them. Notching itself is recorded on the rhino's own page with **Notch**.

**Dehorning** keeps the record of every dehorning. A superuser presses **Record a dehorning** and gives the rhino and the date and, as far as they are known: the horn removed (front, rear and shavings, in grams), the stumps left (in millimetres), the microchip or serial numbers of the horn, where the horn is kept, the permit number, whether a DNA sample was taken and its number, the vet, the drugs and the outcome. The dehorning is also listed under the rhino's immobilisations. The page totals the horn removed.

If you set the months between dehornings and the class from which rhinos are dehorned (Settings), the page also lists the rhinos **due for dehorning**: those never dehorned and those whose last dehorning is longer ago than the interval, the most overdue first. Leave the interval at 0 if your reserve does not dehorn on a schedule.

Horn records are sensitive. They are in the encrypted register like everything else, and are seen only by people who may view rhino records in EarthRanger.

**Ear drawings to check** lists the rhinos whose ear drawing needs a look: it no longer adds up to the notch number, a newer ear photo waits to be compared with it, or there is a photo but no drawing yet. Click a name to open its Ears page.

## 8b. Ears: photos and the ear drawing

Each rhino's page has an **Ears** card with its latest ear drawing and whether it still fits. **Open ears** opens the Ears page: the photos on the left, the drawing on the right (one under the other on a phone).

**The drawing** shows the rhino's head from the front, as the rhino faces you, the same way as the ear-notching pages of the Botswana 2007 monitoring guide. By default the ears are named by the rhino's own sides, so its **right ear is on the left of the picture**; a superuser can name them by the viewer's sides instead (**Settings > Ear drawings**). Notches are V-shaped cuts in the edge, holes are circles inside the ear, tears are zigzags and freehand lines show any other shape. Each cut notch and hole carries its value in gold; the pattern's positions that are not cut are shown faintly with their values, so the drawing reads like the guide's ear chart. Tears and freehand lines count for nothing. Under the drawing it says what the marks add up to, and whether that is the notch number.

**Whole head**, **Right ear** and **Left ear** above the picture switch between the whole head and one ear close up; clicking an ear (with **Select**, and nothing selected) does the same. **Esc** goes back to the whole head.

If the notch number cannot be drawn, a yellow note says why in plain words: no pattern is chosen under Settings, the number is not a plain number, or no combination of the pattern's positions adds up to it (for example 7 under a pattern of 1, 3, 5 and 100). Check the notch number, or the pattern.

Until a drawing is saved, Rhino Manager makes one from the notch number and the reserve's ear-notch pattern (Settings): the fewest positions whose values add up to the number, placed in the pattern's order along each ear's edge, with the hundreds as holes. This is a starting point, not the reserve's exact positions: move each mark to where the photo shows it. With no pattern chosen under Settings, start from an empty drawing.

To correct the drawing (superusers):

1. Choose **Notch**, **Hole** or **Tear** and click on the ear: on the edge for a notch or tear, inside for a hole.
2. For a tear, a piece missing or any shape that no tool covers, choose **Draw** and draw it on the ear with the mouse, a finger or a pen. Close up is easier.
3. Click a mark to select it (it turns gold). Give it its value, or **Remove this mark** (or press **Delete**). With **Select**, click elsewhere to move the selected mark there.
4. **Undo** (↶, or **Ctrl Z**) takes back the last change, as many times as needed. **Start again from the notch number** throws all changes away.
5. **Save as a new version**: say which photo it was drawn from and what changed or was checked. To confirm that the drawing still matches a new photo, save it again unchanged; that clears the "new photo to compare" flag.

**Cut-off pieces.** A freehand line drawn from the ear's edge back to the edge cuts the piece between the line and the edge away, so the ear shows its real shape, as on a printout or in the family tree. A line that ends inside the ear, such as a slit from the edge to a hole, stays a line.

**What changed since the original.** Under the drawing, the original is shown beside the drawing now: added marks are red, removed marks are dashed blue, and the changes are listed in words. The original is the first version kept. When a drawing made from the notch number is first saved with changes, the drawing from the notch number is kept as version 1, marked as the original, and the changed drawing becomes version 2.

Every saved version is kept and shown under **Earlier versions**, with who drew it, when, and the notch number at the time. A version is never changed afterwards.

**Photos.** **Add a photo** takes a JPEG, PNG or WebP photo of up to 15 MB from the PC or the phone (on a phone this can open the camera). Give the date it was taken and which ear it shows, or **the whole rhino** for a photo for the family tree. **Photos from EarthRanger.** Each fetch of sightings takes in, by itself, the pictures attached to reports that name a single rhino (up to 40 per fetch; the rest follow at the next fetch). They are kept as that rhino's photos, marked "From EarthRanger" with the report number, and the rhino is listed under **Ear drawings to check** so the drawing is compared with them. The reporter does not say which ear a picture shows, so a superuser selects the photo and presses **Change what it shows** to say left ear, right ear, both, or the whole rhino. A picture on a report that names several rhinos cannot be put with the right rhino without a person: **From EarthRanger** lists it on each rhino's Ears page, where **Look** shows it and **Keep as ear photo** keeps it. Pictures on reports linked from the To review page are listed too. Nothing in EarthRanger is changed. If a picture you expect is not listed, **Look in EarthRanger again** reads the rhino's recent reports once more; it runs in the background.

Before a photo is kept, its hidden information is removed: the position where it was taken, the phone, the time and any comments. The picture itself is not changed. Each photo is kept encrypted in the folder `data\photos` beside the register, with a checksum checked every time it is shown, and is copied into the backup folder (in `photos`) with every backup. Use **Zoom** and **Turn** to look closely. A photo is never removed: **Hide this photo** hides one taken by mistake, with a reason, and it can be shown again.

Rhino Manager does not read notches from a photo by itself. The person who reviews compares the photo with the drawing and corrects the drawing.

## 8c. Printouts

**Printouts** makes three printouts. Choose one, press **Show**, check it on the screen, then press **Print**. To keep a copy, choose *Save as PDF* as the printer in the print window. The pages are always black on white, whatever the screen's colours, and are laid out for A4.

- **Identikits:** one page per rhino with its name, notch number, photo, sex and age class, date of birth and age, mother, father, origin (with the latest introduction), calves, when it was last notched and last seen, its DNA sample numbers and notes, and its ears. Select rhinos in the list, or select none for every living rhino (at most 200 at a time). The photo is the newest photo of the whole rhino, otherwise its newest ear photo.
- **Notch sheet:** every living rhino's ears with its notch number, sex, age class and mother, three to a row and in order of notch number, for the Ops Room wall or the vet. Calves that are not yet notched are listed too, without ears.
- **Population summary:** for a year you choose, the population today (alive, by sex, by age class and sex, orphans in care, seen in the last 30 days), the births, deaths, introductions and removals of that year, the rhinos not seen in the last 14 days, and how many sightings were recorded.

The ears on a printout come from the rhino's latest ear drawing. A rhino with no drawing yet is drawn from its notch number, and the printout says so. The ears are seen from the front, so the rhino's left ear is on the right.

Anyone who may view rhino records may make printouts. Printouts carry the line *Confidential: rhino records*; keep them where the rhino records are kept.

## 8d. Places

**Places** (menu, Field) keeps the standard place names: a **landmark** (Marula pan, Kudu Hill) and a **direction** from it (at, north of, north-east of, east of, south-east of, south of, south-west of, west of, north-west of). Field staff pick both on the sighting form instead of typing the place, so the same place is always written the same way.

The page shows three steps at the top, with the one to do now marked: **1** sort out the names typed in reports, **2** send the landmark list to EarthRanger (at the bottom of the page), **3** update the sighting form (EarthRanger page, section 2).

**Names to sort out.** Each card is one place, with every spelling the field staff typed for it, the place with most reports first. Rhino Manager puts names spelt nearly alike on one card and suggests the place's name and the direction of each spelling (for example "West of kudu hil" and "South of Kudu hill" on the Kudu Hill card). For each card:

1. Check the name in **Place** at the top. Pick an existing landmark from the list that opens as you type, or type a new name. Beside it, the card says whether it is a landmark already in the list or a new one that is added when you save.
2. Check the direction of each spelling. The green text shows what each one becomes, for example "→ West of Kudu Hill".
3. If a spelling does not belong to this place, clear the box in front of it. It is struck through and stays for later.
4. Press **Save this place**. If the names are not a place at all, press **Not a place**.

Each name is sorted out once; every sighting with that name, earlier and later, then shows the standard name. What was typed is kept with each sighting and is never lost. Check the cards: two names spelt alike are not always one place (Marula pan and Marla pan, for example). The search box shows only the cards with a spelling that contains what you type. The page shows 20 cards at a time; **Show more places** adds more.

**Held reports.** From the day 1.4.8 is installed, a report with a place that is not standard is held on the To review page. Sorting the name out starts a fresh check, and the report goes in by itself. Older reports are never held for their place; their names are simply sorted out here.

**Landmarks.** Rename a landmark, take it out of use (it is no longer offered on the form, but sightings keep it), use it again, or **Join into…** another landmark when two turn out to be one place.

**Place lists in EarthRanger.** **Check the lists in EarthRanger** compares the two dropdowns in EarthRanger with the landmarks and directions here, and lists every change. **Bring the lists up to date** makes them after you confirm. A landmark taken out of use is switched off in EarthRanger, never deleted, so older reports keep their wording.

Anyone who may view rhino records sees the Places page; only superusers sort names out, change landmarks or change EarthRanger.

## 9. Sightings

Sightings come only from EarthRanger. They are fetched by themselves while someone is signed in, and at once with **Fetch new sightings**. Choose a rhino and a period (see *Periods* below); the page opens on the last 90 days.

**Work in the background.** The progress window shows the step and the percentage. Close it, or press **Work on; show progress in the bar**, and carry on with anything else: the work runs on in Rhino Manager, even if you go to another page or reload it. A small bar at the top of the page shows what runs and how far it is; click it to open the progress window again. When the work ends, a message says how it went, and the page that started it is drawn again only if you are still on it. On a phone the bar sits at the bottom of the screen.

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
| The place is not a standard place yet (reports made from the day 1.4.8 was installed) | Sort the name out on the Places page; the report then goes in by itself |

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

## Periods

Every page that filters by date has the same period filter: **Last 7 days**, **Last 30 days**, **Last 90 days**, **Last 12 months**, **This year** and **All time**, or your own **From** and **To** dates with **Show**. Days are reserve days. Each page remembers its choice until the browser tab is closed. The pages are Sightings, Map, Statistics, Report quality, Change log and Alerts.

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

What was recorded in a period (see *Periods*).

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
| EarthRanger page, part 2, Update the form | Changes the fields of Rhino Manager's own sighting form, and adds missing choices. Only while no report has been made on that form |
| Places page, Bring the lists up to date | Adds, renames or switches off values in the place and direction dropdowns |

Buttons that change EarthRanger carry the mark **Changes EarthRanger**. Before any of these, a pop-up says what will change: for the ID list it names every value that will be added, renamed or switched off. **Cancel** leaves both the register and EarthRanger as they were. Reports already captured are never changed.

## 11d. The EarthRanger page (superusers)

**EarthRanger** (menu, Team) holds everything that touches EarthRanger, in two parts. The top of the page says what Rhino Manager reads and the two things it can change.

**1. Rhino ID list.** The dropdown field staff pick the rhino from on the sighting form. The page compares the list in EarthRanger with the register and gives a line for each difference, with the reason:

| Line | Meaning |
|---|---|
| Add | A living rhino's ID is missing from the list in EarthRanger |
| Correct | The name shown next to an ID differs from the register |
| Switch off | No living rhino has this ID, so it should no longer be picked |

Press the button to make the changes; the pop-up names every value first. If the list matches, the page says so and there is nothing to press.

**2. Sighting form.** The form builder, described next.

### The standard sighting form

**EarthRanger > 2. Sighting form** creates a new form in EarthRanger that fits the register. Use it when you want field staff to pick rhino IDs from the register's list instead of typing them.

1. Make the rhino ID list first, in part 1 of the page.
2. Choose the form's name and the category it goes under, and untick the optional fields you do not want (place, activity, body condition).
3. Look at the preview in phone and web size. The fields work, so you can try adding rhinos; nothing is saved.
4. Read "What will be added to EarthRanger", then **Create in EarthRanger** and confirm.

The form is added beside your existing forms and is switched off. Open it in EarthRanger, check it, and switch it on there when you are ready. Your existing forms keep working, and Rhino Manager reads old and new forms together, so you can move field staff over in your own time. Nothing that exists in EarthRanger is changed, and no report already captured is touched.

**Updating the form.** Once the form is in EarthRanger, the same page offers **See what an update would change**. It lists every field that would be added or removed and every choice that would be added; **Update the form** makes those changes after you confirm. This is allowed only while no report has been made on the form. From the first report on, Rhino Manager refuses to change the form's fields, so every report on it means the same. The place lists can still be kept up to date on the Places page.

**Place on the form.** The form asks for the place in two dropdowns: **Place** (the landmark) and **Where from it** (at, north of, north-east of, and so on), from the lists on the Places page. When the place is not in the list, field staff choose **Other (type it below)** and type it under **Other place**; the report is then held until the name is sorted out on the Places page.

On the form, the observer is EarthRanger's own Reported by, and the time and position are EarthRanger's own fields.

## 11e. Change log (superusers)

**Change log** (menu, Team) lists every change to the register, newest first: when, who, what, which record and the reason. **What changed** opens the values of that change, each as before and after. Type in the box to find a person, an action or a value, and set the dates to narrow the period. The line at the top says whether the log checks out: lines can be added, never altered or removed.

## 11f. Alerts

The **bell** at the top of every page shows the latest alerts; the number on it is how many you have not seen (red when one of them is critical). Click an alert to go to the rhino or page it is about, or **Mark all as seen**. **All alerts** (or **Alerts** in the menu) lists every alert in a period, with what was sent and to whom. Each person sees only the alerts of the rules shown to them (see *Shown to* below); superusers see every alert. Each person's "seen" is their own.

Superusers set the alerts up on four more tabs.

**Rules.** **Add a rule**, choose what it watches, then its settings:

| Watches | Alerts when |
|---|---|
| Rhino not seen | a living rhino (not in care) has not been seen for the days given |
| Rhino seen again after a gap | a rhino is seen after not being seen for the days given |
| Death recorded | a death or presumed death is recorded |
| Rhino removed | a rhino is recorded as removed |
| New calf added | a calf is added to the register |
| Poor body condition | a sighting records a rhino at or below the condition given |
| Report held for review | a new report is held, optionally only for some kinds of fault (for example position outside) |
| Too many reports to review | the reports waiting reach the number given |
| Due for notching, due for dehorning | a rhino becomes due (Settings decide when) |
| Ear drawing needs a look | a drawing no longer fits, or a newer photo waits |
| No sightings fetched | no fetch worked for the hours given |
| No recent backup | no backup was written for the days given |
| Change log does not check out | the register file was changed outside Rhino Manager |

Rules about rhinos can be limited to chosen rhinos, sexes or age classes; leave them all unselected for every rhino. Each rule also has:

- **Shown to these teams** and **Shown to these people**: who sees the rule's alerts under the bell and on the Alerts page. With nobody chosen, only superusers see them. For example, show dehorning alerts to Management only, and "no sightings fetched" to Ecology but not to the Ops Room.
- **Severity**: information, warning or critical.
- **Send by**, **Send to** and **Send to these teams as well**: email and WhatsApp to the people chosen, and to the members of the teams chosen who are listed under People with their EarthRanger user.
- **Alert again after (hours)**: 0 alerts a finding once only; 24 repeats it daily while it lasts.
- **Quiet hours** and **Days messages go out**: in quiet hours, and on days not selected, email and WhatsApp wait; the bell shows the alert at once. **Critical alerts go out in quiet hours as well** lets critical ones through.
- **The rule is on**: switch a rule off without removing it.

Rules are checked after every fetch of sightings, after every change to the register, and every ten minutes. **Check the rules now** checks them at once. A rule finds at most 60 new things at a time. Several new findings of one rule go out as one message.

**Teams.** Groups of people, for example Ops Room, Ecology, Security and Management. Members are chosen from everyone who has signed in to Rhino Manager at least once (● means online now; see *Sign-ins*). Someone who has never signed in cannot be chosen yet. A person may be in several teams. A shared account with PIN profiles (the Ops Room) appears as each person who signed in with their own PIN, and as the account itself when someone signed in without choosing a profile.

**People.** The people who receive alerts by email, Telegram and WhatsApp, with their email address, Telegram chat and WhatsApp number (with the country code, for example +267 71 234 567). They need no EarthRanger account; when they have one, choose it as their **EarthRanger user**, so that sending to their team reaches them too. **Test email**, **Test Telegram** and **Test WhatsApp** send them a test message. Add only people who work with the rhinos and agreed to receive alerts, and remove them when they leave.

**Sending.** How messages go out. Each way has its own card with numbered steps.

*Email.* Choose what the reserve sends from:

- **Gmail:** the server settings are filled in. Switch on 2-Step Verification on the Google account, create an *app password* at myaccount.google.com/apppasswords, and enter the Gmail address and that app password (not the normal password).
- **Microsoft 365:** an app registered in the reserve's Microsoft 365 (Entra ID) with the *Mail.Send* application permission, given by an administrator; the tenant, the app's client ID and secret, and the mailbox it sends from. Ask the administrator to limit the app to that mailbox. Microsoft switches plain password sign-in for mail programs off by default from the end of December 2026, so this is the way for Microsoft 365.
- **Outlook.com or Hotmail:** these addresses can no longer send for programs (Microsoft switched it off in September 2024). Use another way.
- **Another mail server (SMTP):** the server, port, encryption (STARTTLS on 587 or TLS on 465), user name, password and sender address, as given by the reserve's internet or mail provider.

**Send a test** sends a test email to any address typed beside it and says what the mail server answered. If the server accepted it but it does not arrive, look in the receiver's spam folder.

Rhino Manager does not run a mail server of its own. Mail sent straight from a PC on an ordinary internet line is refused or put in spam by Gmail, Outlook and most others, so it would not reach people; a mail account the reserve already has is the dependable way.

*Telegram* costs nothing and needs no business account:

1. In Telegram, open **@BotFather**, send `/newbot`, give the bot a name and a username ending in "bot". BotFather answers with a **token**.
2. Paste the token and select **Find chats**. Rhino Manager shows the bot's name, so you know the token works.
3. Ask each person to open the bot in Telegram and press **Start** (or add the bot to a group, such as the Ops Room's group). Select **Find chats** again: the chats that wrote to the bot are listed with their numbers.
4. Put each person's chat number under **People > Telegram chat**, and choose Telegram under a rule's **Send by**.

*WhatsApp* needs a WhatsApp Business account with Meta. **How to set up WhatsApp, step by step** on the card walks through it: a Meta business portfolio, an app with WhatsApp in Meta's developer pages, a phone number that is not used in the WhatsApp app (or the reserve's existing WhatsApp Business app number, joined through a Meta partner), its *phone number ID*, a permanent access token from a system user, and an approved *utility* message template with one variable (`{{1}}`) that carries the alert. Plain text messages reach only people who wrote to that number in the last 24 hours, so use the template. Since 1 July 2025 Meta charges for each template message delivered, at the rate for the receiver's country; each person must agree to receive messages from that number.

Passwords, secrets and tokens are kept in the encrypted register. Once saved they are never shown again: leave the field empty to keep them, or **Remove the passwords and tokens**. Every change here, and every test message, is in the change log; the secrets never are.

**What a message holds.** The reserve, the rule and each new finding (for example "Mokabe (133C2026) not seen for 14 days or more: last seen 2 Dec 2026"). Messages never hold positions. **Name places in messages** adds the place written in the report; leave it off unless everyone receiving alerts may know where rhinos are. Give **Address of Rhino Manager for the team** to put a link in each message. Phones get lost: tell people not to forward rhino alerts.

Fetches, and so alerts about sightings, happen while someone uses Rhino Manager. Alerts about the register (deaths, backups, the change log) are checked every ten minutes regardless.

## 11g. Sign-ins (superusers)

**Sign-ins** (menu, Team) shows, much like the connection list of a router:

- **Online now**: everyone signed in at this moment, with their rights, the address they came from, the device (for example "Chrome on Android"), when they signed in and when they last did something (active, or idle after 5 minutes). It refreshes itself every 15 seconds. **End this session** signs a person out at once; this is written to the change log. Behind a gateway, the address is the one the gateway passes on, or "this PC" when it passes none.
- **Sign-in log**: every sign-in and every refused one (wrong password, wrong PIN, blocked after too many tries, no rhino rights in EarthRanger, EarthRanger unreachable), with the period filter, a search, and when and why each session ended (signed out, idle too long, time limit, ended by a superuser, Rhino Manager restarted). The last 20,000 lines are kept.
- **People**: everyone who has ever signed in, online or not, with their teams, rights, first and last sign-in and how often they signed in. Put them in teams under **Alerts > Teams**.

## 11h. Database layout

**Database** (menu, Team) shows how the register is built, for anyone who wants to understand it or analyse it. It shows no records, only how many rows each table has.

**One table and its links** (the first view) shows the chosen table in the middle with all its columns, the tables it points to on the left and the tables that point to it on the right, each with the columns that make the link and what the table holds. Click any table to put it in the middle, or choose one at the top. Dashed boxes are links Rhino Manager keeps by matching values; the others the database itself guards.

**Everything** shows every table at once:

- Each **box** is a table, grouped by subject: rhinos, field work and ears, sightings, alerts, people and sign-ins, and the program itself. The number in its corner is how many rows it has.
- **◆** marks the key: the number that names each row. **→** marks a column that points at a row in another table.
- **Solid lines** are links the database itself guards: it refuses a number that does not exist. **Dashed lines** are links Rhino Manager keeps by matching values, such as a username or an EarthRanger report number.
- **Click a box** (or choose a table at the top) to see what the table holds in plain words, every column with its kind of value, whether it must have a value and what it means, and the tables it points to and is pointed to by. The tables linked to the chosen one stay bright.
- **How to read this** at the top explains tables, rows, columns, keys and links from the start.

On a phone the diagram scrolls sideways inside its frame.

## 12. Settings (superusers)

- **Reserve:** name, hours ahead of UTC, language.
- **EarthRanger:** which forms hold rhino sightings, the form for deaths, the dropdown for rhino IDs, how often to fetch.
- **Data checks, IDs and field work:** the fastest a rhino can move, the reserve's ear-notch pattern, the class from which rhinos are notched, the calf ID pattern, the class from which rhinos are dehorned and the months between dehornings.
- **Backup:** folder, hour and number of backups kept. Any folder works: another disk, a USB disk, a network share, or a folder that OneDrive, Google Drive or Dropbox synchronises.
- **Observers:** the accounts that capture for other people, and the word that names who else was present.
- **Plug-ins:** BREPP site (black rhino). Switching it on adds the Black rhino page; that part is still in development.
- **Ear drawings:** whether the ear drawing names the ears by the rhino's own left and right (the default, as in the Botswana 2007 guide) or by the viewer's.
- **Phones and other computers:** let phones in through Tailscale (section 3a). Shown and changed only on the PC that runs Rhino Manager.
- **Show inside a dashboard:** the addresses of dashboards that may show Rhino Manager in one of their pages. Leave it empty if you have no dashboard. People still sign in to Rhino Manager inside the dashboard.
- **Updates:** the update address, **Check for updates**, and installing a release (section 14).
- **Connection and backup:** **Test the EarthRanger connection** lists each part with a tick or a cross; **Back up now** writes a backup at once.
- **Reserve boundary:** load a shapefile (zipped, or its `.shp` and `.prj` together) or a Google Earth KMZ/KML. It is shown with last year's sightings so you can see that it fits.

Changes apply at once and are logged.

## 13. Backups and the key

- Every night an encrypted copy of the register is written to the backup folder, and the ear photos are copied into its `photos` folder (each photo once; photos never change).
- The register and every backup open only with the **register key**, shown once at setup. Keep it on paper or a USB stick in a safe, never in the backup folder. Without it the register cannot be recovered by anyone.
- To put a backup back, see the programmer's manual, section "Commands".

## 14. Updates

When the publisher releases a new version and an update address is set, superusers see a note after signing in.

1. **Settings > Check for updates.**
2. **Download and check**: the release is downloaded and refused unless it is signed by the publisher.
3. **Restart now**: Rhino Manager stops, puts the new version in place and starts again. If the new version does not start, the earlier one is put back by itself. Everyone stays signed in over the restart; the usual idle and time limits still apply.

The register is never part of an update and is not changed by one.

Version numbers have three parts, major.minor.fix (1.4.7). A correction to a release may carry a fourth number (1.4.7.1); from version 1.4.7 on, Rhino Manager offers such corrections like any other update. Versions before 1.4.7 do not recognise a fourth number, so they must first be updated to 1.4.7.

## 15. Trying it with invented data

The folder `demo` holds an invented register (`demo-register.json`) and an invented reserve boundary (`demo-boundary.kml`). At setup, choose them as the first register and the boundary. Nothing in them is real. Some reports are faulty on purpose, to show the To review page.

## 16. When something goes wrong

| What you see | What to do |
|---|---|
| An ear photo is "damaged or changed" or "missing" | Copy the file of the same name from the backup folder's `photos` folder into `data\photos` |
| Alerts by email or WhatsApp do not arrive | Alerts > People > Test email or Test WhatsApp; the message shown says what the mail server, Microsoft 365 or WhatsApp answered. Check the history for "waiting for the quiet hours to end" |
| The page does not open | Start Rhino Manager again. If it still fails, run `app\run-with-window.cmd` to see its messages |
| "Could not reach EarthRanger" with a reason | Check the internet connection; then Settings > Test the EarthRanger connection |
| "That PIN is not right" | Use your own EarthRanger PIN, the one you use in EarthRanger itself. After five wrong tries wait 15 minutes |
| "EarthRanger does not let Rhino Manager check the PIN" | EarthRanger did not give the profile's PIN. Tell the person who looks after EarthRanger |
| A form is marked as missing | Settings > EarthRanger: choose the forms that hold sightings |
| "Rhino Manager answered 502" (or 504) | A gateway between you and the program gave up waiting. From 1.2.1 a fetch carries on and shows its outcome all the same. If it appears elsewhere, try again; if it keeps appearing, the program or the gateway is not running |
| Sightings all go to review | The register is empty or the notch numbers in the reports do not match it: see the reasons on the To review page. If the rhinos were added after the reports were fetched, press Check all again there |
| Signed out unexpectedly | You were idle longer than the limit under Settings |
