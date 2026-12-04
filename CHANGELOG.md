# Changelog

Versions are numbered major.minor.patch. The first number changes when a register must be converted or the way of working changes; the second when features are added; the third for fixes.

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
