'use strict';
/**
 * Rhino Manager: loading rhinos from a reserve's own spreadsheet.
 *
 * The spreadsheet may be laid out any way, one rhino per row with headings in the first
 * row. The file is analysed before anything is read from it: each column is recognised by
 * its heading and, failing that, by what its cells hold. Every cell is then turned into the
 * register's own form, and the person is shown what was made of each column and each value
 * before anything is written. Nothing is written until the whole file is clean: a register
 * is not the place for a half-loaded list.
 *
 * What is understood: name, species, sex, date of birth and how sure it is, mother (by name
 * or by notch number), notch number, status (also as yes/no columns such as "in the
 * population" and "presumed dead"), date and cause of death, origin and notes. Where the
 * columns say a rhino is gone but give no date, the notes are read for one ("Died 23 Jul
 * 2026; cause pending"). A rhino with a notch number gets it as its ID; one without gets
 * its calf ID from its mother's notch number and its year of birth, and an ID of another
 * form in the file is kept as an old ID so that earlier records still find the rhino.
 *
 * Importing changes nothing in EarthRanger. The ER list page does that afterwards, with
 * its own confirmation.
 *
 * @module import
 */
const { db, cfg } = require('./context.js');
const { need, isDate, str } = require('./check.js');
const { calfCode, ownerOf, notchOf } = require('./codes.js');
const { readTable } = require('./sheet.js');
const { nowText, today } = require('./db.js');
const notch = require('./notch.js');
const text = require('./text.js');

/** The register's fields and the headings that usually mean them, most specific first. */
const FIELDS = [
    { key: 'presumed', words: ['presumed', 'missing'] },
    { key: 'in_population', words: ['in population', 'on reserve', 'in reserve'] },
    { key: 'dob_accuracy', words: ['accuracy', 'precision', 'certainty', 'confidence'] },
    { key: 'mother', words: ['mother', 'dam', 'cow', 'moeder'] },
    { key: 'death_cause', words: ['cause'] },
    { key: 'death_date', words: ['date of death', 'death', 'died', 'mortality'] },
    { key: 'dob', words: ['date of birth', 'dob', 'birth', 'born'] },
    { key: 'code', words: ['notch', 'ear', 'id number', 'id no', 'code', 'tag'] },
    { key: 'species', words: ['species', 'type', 'kind'] },
    { key: 'sex', words: ['sex', 'gender'] },
    { key: 'status', words: ['status', 'alive'] },
    { key: 'origin', words: ['origin', 'source', 'introduced'] },
    { key: 'notes', words: ['note', 'comment', 'remark'] },
    { key: 'name', words: ['name', 'rhino', 'animal'] }
];
const SEX = { m: 'M', male: 'M', bull: 'M', f: 'F', female: 'F', cow: 'F' };
const SEX_UNKNOWN = ['u', 'unknown', 'unk', '?', 'unsexed'];
const YES = ['yes', 'y', 'true', '1', 'ja', 'x'];
const NO = ['no', 'n', 'false', '0', 'nee'];
const BLANK = ['', 'unknown', 'unk', '?', 'n/a', 'na', '-', 'none', 'tbc', 'to confirm'];
const DEAD = ['dead', 'deceased', 'died', 'mortality', 'killed', 'poached'];
const REMOVED = ['removed', 'sold', 'translocated', 'moved', 'exported'];
const PRESUMED = ['presumed', 'missing'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Words in a "how sure is the date" cell, in the order they are tried. */
const ACCURACY = [
    { precision: 'day', words: ['exact', 'day', 'known', 'certain'] },
    { precision: 'month', words: ['month'] },
    { precision: 'year', words: ['year'] },
    { precision: 'estimate', words: ['est', 'approx', 'guess', 'circa', 'about'] }
];
/** Words that give a cause of death its category, in the order they are tried. */
const CAUSES = [
    { category: 'pending', words: ['pending', 'outstanding', 'awaiting'] },
    { category: 'poaching', words: ['poach', 'snare', 'shot'] },
    { category: 'fighting', words: ['fight', 'fought', 'gored'] },
    { category: 'disease', words: ['disease', 'anthrax', 'illness', 'infection', 'sick'] },
    { category: 'accident', words: ['accident', 'drown', 'stuck', 'fell', 'lightning'] },
    { category: 'management', words: ['euthan', 'immobilis', 'capture', 'management'] },
    { category: 'natural', words: ['natural', 'old age', 'calving'] }
];
const ORPHAN_WORDS = ['orphan', 'hand-rear', 'hand rear', 'handrear'];
const CARE_WORDS = ['hand-rear', 'hand rear', 'handrear', 'in care', 'boma'];
/** A death in running text: the word, then what follows it up to the next full stop. */
const DEATH_IN_NOTES = /(presumed\s+)?\b(died|dead|death|killed|poached)\b([^.;]{0,40})/gi;
/** The word before "died" when it is another animal's death that is told. */
const OTHER_ANIMAL = /(mother|dam|cow|calf|sire|bull|sibling)('s)?\s+(presumed\s+)?$/i;
const DAY_RANGE = /(\d{1,2})\s*[/&-]\s*\d{1,2}\s+([a-z]{3,9})\s+(\d{4})/i;
const DATE_PIECES = [
    /\d{4}-\d{1,2}-\d{1,2}/,
    /\d{1,2}[/.\- ]\d{1,2}[/.\- ]\d{4}/,
    /\d{1,2}[/.\- ][a-z]{3,9}[/.\- ]\d{4}/i,
    /[a-z]{3,9}[/.\- ]\d{4}/i,
    /\d{4}/
];
const MAX_LISTED = 200;
const MAX_VALUES_SHOWN = 8;
const FIRST_YEAR = 1950;
/** Share of a column's cells that must fit before the column is recognised by its cells. */
const CONTENT_SHARE = 0.7;

/**
 * A heading as its words in small letters: "MothersName" gives mothers, name.
 *
 * @param {string} heading The heading.
 * @returns {string[]} Its words.
 */
function wordsOf(heading) {
    return String(heading)
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
}

/**
 * True when a heading says a field: every word of one of the field's phrases begins a
 * word of the heading.
 *
 * @param {string[]} heading The heading's words.
 * @param {Object} field One of FIELDS.
 * @returns {boolean} True on a match.
 */
function headingSays(heading, field) {
    return field.words.some(phrase => {
        return phrase.split(' ').every(word => heading.some(h => h.indexOf(word) === 0));
    });
}

/**
 * A cell in small letters with the spaces around it gone.
 *
 * @param {*} value The cell.
 * @returns {string} The text.
 */
function low(value) {
    return String(value === undefined || value === null ? '' : value)
        .trim()
        .toLowerCase();
}

/**
 * A date as written in a spreadsheet, as yyyy-mm-dd with how precise it is.
 * Understood: 2019-03-07, 07/03/2019 and 7.3.2019 (day first), March 2019, 03/2019, 2019.
 *
 * @param {string} value The cell.
 * @returns {{date: string, precision: string}|null|undefined} The date; null for an empty
 *     cell; undefined when it cannot be read.
 */
function readDate(value) {
    const cell = low(value);
    if (BLANK.indexOf(cell) >= 0) {
        return null;
    }
    const pad = n => String(n).padStart(2, '0');
    const made = (ymd, precision) => {
        const date = ymd[0] + '-' + pad(ymd[1]) + '-' + pad(ymd[2]);
        // Date.parse lets 31 February through as 2 March; a real date survives the round trip
        const real =
            isDate(date) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date;
        return real && Number(ymd[0]) >= FIRST_YEAR ? { date, precision } : undefined;
    };
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(cell);
    if (m) {
        return made([m[1], m[2], m[3]], 'day');
    }
    m = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/.exec(cell);
    if (m) {
        return made([m[3], m[2], m[1]], 'day');
    }
    m = /^(\d{1,2})[/.\- ]([a-z]{3})[a-z]*[/.\- ](\d{4})$/.exec(cell);
    if (m && MONTHS.indexOf(m[2]) >= 0) {
        return made([m[3], MONTHS.indexOf(m[2]) + 1, m[1]], 'day');
    }
    m = /^([a-z]{3})[a-z]*[/.\- ](\d{4})$/.exec(cell);
    if (m && MONTHS.indexOf(m[1]) >= 0) {
        return made([m[2], MONTHS.indexOf(m[1]) + 1, 1], 'month');
    }
    m = /^(\d{1,2})[/.\-](\d{4})$/.exec(cell);
    if (m) {
        return made([m[2], m[1], 1], 'month');
    }
    m = /^(\d{4})$/.exec(cell);
    return m ? made([m[1], 7, 1], 'year') : undefined;
}

/**
 * A yes/no cell.
 *
 * @param {string} value The cell.
 * @returns {boolean|null|undefined} True, false, null for an empty cell, undefined when it
 *     is neither.
 */
function readYesNo(value) {
    const cell = low(value);
    if (YES.indexOf(cell) >= 0) {
        return true;
    }
    if (NO.indexOf(cell) >= 0) {
        return false;
    }
    return cell ? undefined : null;
}

/**
 * The first entry of a word list whose words occur in a text.
 *
 * @param {Object[]} list Entries with a words array, such as ACCURACY or CAUSES.
 * @param {string} cell The text, in small letters.
 * @returns {Object|undefined} The entry.
 */
function firstWith(list, cell) {
    return list.find(entry => entry.words.some(word => cell.indexOf(word) >= 0));
}

/**
 * The sex in a cell.
 *
 * @param {string} value The cell.
 * @returns {string|undefined} M, F or U; undefined when not understood.
 */
function readSex(value) {
    const cell = low(value);
    if (!cell || SEX_UNKNOWN.indexOf(cell) >= 0) {
        return 'U';
    }
    return SEX[cell];
}

/**
 * The species in a cell.
 *
 * @param {string} value The cell.
 * @returns {string|null|undefined} white or black; null for an empty cell; undefined when
 *     not understood.
 */
function readSpecies(value) {
    const cell = low(value);
    if (!cell) {
        return null;
    }
    if (cell.indexOf('black') >= 0 || cell.indexOf('diceros') >= 0) {
        return 'black';
    }
    return cell.indexOf('white') >= 0 || cell.indexOf('ceratotherium') >= 0 ? 'white' : undefined;
}

/**
 * A date somewhere in a piece of running text.
 *
 * @param {string} piece The text after the word that announced it.
 * @returns {{date: string, precision: string}|null} The date, or null when there is none.
 */
function dateIn(piece) {
    const range = DAY_RANGE.exec(piece);
    if (range) {
        // "23/24 Jul 2026": the first of the days, known to within a day or two
        const first = readDate(range[1] + ' ' + range[2] + ' ' + range[3]);
        return first ? { date: first.date, precision: 'estimate' } : null;
    }
    let found = null;
    DATE_PIECES.some(pattern => {
        const m = pattern.exec(piece);
        found = m ? readDate(m[0]) || null : null;
        return Boolean(found);
    });
    return found;
}

/**
 * What a rhino's notes say of its own death.
 *
 * @param {string} notes The notes.
 * @returns {{presumed: boolean, when: Object|null}|null} Null when the notes do not tell it.
 */
function deathInNotes(notes) {
    const told = String(notes || '');
    const own = Array.from(told.matchAll(DEATH_IN_NOTES)).find(m => {
        return !OTHER_ANIMAL.test(told.slice(0, m.index));
    });
    return own ? { presumed: Boolean(own[1]), when: dateIn(own[3]) } : null;
}

/**
 * Which column holds which field: by the headings first, then by what the cells hold.
 *
 * @param {string[]} headings The file's headings.
 * @param {string[][]} [rows] The rows under them, for the columns no heading explains.
 * @returns {Object<string, number>} Column number per field; fields not found are left out.
 */
function guessMapping(headings, rows) {
    const mapping = {};
    const taken = new Set();
    const words = headings.map(wordsOf);
    FIELDS.forEach(field => {
        const at = words.findIndex((heading, i) => !taken.has(i) && headingSays(heading, field));
        if (at >= 0) {
            mapping[field.key] = at;
            taken.add(at);
        }
    });
    const share = (i, fits) => {
        const cells = (rows || []).map(row => low(row[i])).filter(Boolean);
        return cells.length ? cells.filter(fits).length / cells.length : 0;
    };
    const byCells = (key, fits) => {
        const at = headings.findIndex((h, i) => !taken.has(i) && share(i, fits) >= CONTENT_SHARE);
        if (mapping[key] === undefined && at >= 0) {
            mapping[key] = at;
            taken.add(at);
        }
    };
    byCells('sex', cell => Boolean(SEX[cell]));
    byCells('dob', cell => Boolean(readDate(cell)));
    byCells('code', cell => /^\d{1,4}([-_ ]?[a-z][\w-]*)?$/.test(cell));
    byCells('name', cell => /[a-z]/.test(cell) && readYesNo(cell) === undefined);
    return mapping;
}

/**
 * A rhino's status from the file's columns and, where they say it is gone, its notes.
 *
 * @param {Object} said What the row says.
 * @param {Object|null|undefined} said.death The date-of-death cell, read.
 * @param {string} said.status The status cell, in small letters.
 * @param {boolean|null|undefined} said.presumed The presumed-dead cell, read.
 * @param {boolean|null|undefined} said.inPopulation The in-the-population cell, read.
 * @param {Object|null} said.fromNotes What the notes say of the death.
 * @returns {{status: string, death: Object|null, usedNotes: boolean}} The outcome.
 */
function statusOf(said) {
    const has = list => list.some(word => said.status.indexOf(word) >= 0);
    const saidPresumed = said.presumed === true || has(PRESUMED);
    const saidGone = said.inPopulation === false || has(REMOVED);
    if (said.death || has(DEAD)) {
        const status = has(PRESUMED) ? 'presumed_dead' : 'dead';
        return { status, death: said.death || null, usedNotes: false };
    }
    if (!saidPresumed && !saidGone) {
        return { status: 'alive', death: null, usedNotes: false };
    }
    const notes = said.fromNotes;
    if (notes) {
        const status = notes.presumed ? 'presumed_dead' : 'dead';
        return { status, death: notes.when, usedNotes: true };
    }
    return { status: saidPresumed ? 'presumed_dead' : 'removed', death: null, usedNotes: false };
}

/**
 * Where a rhino came from.
 *
 * @param {string} originCell The origin cell.
 * @param {string} motherCell The mother cell.
 * @returns {string} born, introduced or unknown.
 */
function originOf(originCell, motherCell) {
    const cell = low(originCell);
    if (/\bborn\b|birth/.test(cell)) {
        return 'born';
    }
    if (cell && BLANK.indexOf(cell) < 0) {
        return 'introduced';
    }
    return motherCell ? 'born' : 'unknown';
}

/**
 * How precise a date of birth is: the file's own word for it when it has one, otherwise
 * how the date was written.
 *
 * @param {string} accuracyCell The cell that says how sure the date is.
 * @param {Object|null|undefined} dob The date, read.
 * @returns {string} day, month, year or estimate.
 */
function precisionOf(accuracyCell, dob) {
    const said = firstWith(ACCURACY, low(accuracyCell));
    if (said) {
        return said.precision;
    }
    return dob ? dob.precision : 'day';
}

/**
 * The death-related fields of a row.
 *
 * @param {Function} cell Gives a field's cell.
 * @param {Object[]} problems Where what is wrong is added.
 * @param {Object[]} notes Where what was worked out is added.
 * @returns {Object} status, death, presumed, death_cause and cause_category.
 */
function readFate(cell, problems, notes) {
    const death = readDate(cell('death_date'));
    const presumed = readYesNo(cell('presumed'));
    const inPopulation = readYesNo(cell('in_population'));
    if (death === undefined) {
        problems.push(['import.bad.death', { value: cell('death_date') }]);
    }
    if (presumed === undefined) {
        problems.push(['import.bad.yesNo', { value: cell('presumed') }]);
    }
    if (inPopulation === undefined) {
        problems.push(['import.bad.yesNo', { value: cell('in_population') }]);
    }
    const fate = statusOf({
        death,
        status: low(cell('status')),
        presumed,
        inPopulation,
        fromNotes: deathInNotes(cell('notes'))
    });
    const gone = fate.status === 'dead' || fate.status === 'presumed_dead';
    const causeText = low(cell('death_cause') + ' ' + (gone ? cell('notes') : ''));
    const cause = firstWith(CAUSES, causeText);
    if (fate.usedNotes) {
        const key = fate.death ? 'import.note.deathFromNotes' : 'import.note.deadFromNotes';
        notes.push([
            key,
            { status: text.t('status.' + fate.status), date: (fate.death || {}).date }
        ]);
    }
    if (gone && !fate.death) {
        notes.push(['import.note.noDeathDate', {}]);
    }
    return {
        status: fate.status,
        death: fate.death,
        death_cause: str(cell('death_cause'), 200),
        cause_category: cause ? cause.category : 'unknown'
    };
}

/**
 * One row of the file as a rhino, with what is wrong with it and what was worked out.
 *
 * @param {string[]} row The cells.
 * @param {Object<string, number>} mapping Column number per field.
 * @returns {Object} The rhino's fields, a list of problems and a list of notes (language
 *     keys with values).
 */
function readRow(row, mapping) {
    const cell = key => (mapping[key] === undefined ? '' : String(row[mapping[key]] || '').trim());
    const problems = [];
    const notes = [];
    const dob = readDate(cell('dob'));
    const sex = readSex(cell('sex'));
    const species = readSpecies(cell('species'));
    const noteText = low(cell('notes'));
    const mother = BLANK.indexOf(low(cell('mother'))) >= 0 ? '' : cell('mother');
    if (dob === undefined) {
        problems.push(['import.bad.dob', { value: cell('dob') }]);
    }
    if (sex === undefined) {
        problems.push(['import.bad.sex', { value: cell('sex') }]);
    }
    if (species === undefined) {
        problems.push(['import.bad.species', { value: cell('species') }]);
    }
    const rhino = Object.assign(
        {
            name: str(cell('name'), 80),
            species: species || 'white',
            sex: sex || 'U',
            dob: dob ? dob.date : null,
            dob_precision: precisionOf(cell('dob_accuracy'), dob),
            dob_text: cell('dob') || null,
            mother,
            code: cell('code').replace(/\s+/g, ''),
            origin: originOf(cell('origin'), mother),
            origin_text: str(cell('origin'), 200),
            orphan: ORPHAN_WORDS.some(word => noteText.indexOf(word) >= 0) ? 1 : 0,
            in_care: CARE_WORDS.some(word => noteText.indexOf(word) >= 0) ? 1 : 0,
            notes: str(cell('notes'), 1000),
            codes: []
        },
        readFate(cell, problems, notes)
    );
    if (rhino.origin === 'born') {
        rhino.origin_text = null;
    }
    if (rhino.orphan) {
        notes.push(['import.note.orphan', {}]);
    }
    if (!rhino.name) {
        problems.push(['import.bad.noName', {}]);
    }
    if (rhino.dob && rhino.dob > today()) {
        problems.push(['import.bad.dobFuture', { value: rhino.dob }]);
    }
    if (rhino.death && rhino.dob && rhino.death.date < rhino.dob) {
        problems.push(['import.bad.deathBeforeBirth', {}]);
    }
    return { rhino, problems, notes };
}

/**
 * Find each rhino's mother, among the file's rows and the register, by name or by notch.
 *
 * @param {Object[]} read Rows from readRow().
 * @returns {void}
 */
function linkMothers(read) {
    const byName = new Map();
    const byCode = new Map();
    read.forEach(r => {
        byName.set(low(r.rhino.name), r.rhino);
        if (r.rhino.code) {
            byCode.set(low(r.rhino.code), r.rhino);
        }
    });
    read.forEach(r => {
        const wanted = low(r.rhino.mother);
        if (!wanted) {
            return;
        }
        const inFile = byName.get(wanted) || byCode.get(wanted.replace(/\s+/g, ''));
        const known =
            db().get('SELECT id, name, sex FROM rhino WHERE name = ?', r.rhino.mother) ||
            ownerOf(r.rhino.mother.replace(/\s+/g, ''));
        if (inFile === r.rhino) {
            r.problems.push(['import.bad.ownMother', {}]);
        } else if (inFile) {
            r.rhino.motherRow = inFile;
        } else if (known) {
            r.rhino.motherId = known.id;
        } else {
            // a mother who is not in the register is kept by name, as a mother from outside
            r.rhino.motherOutside = r.rhino.mother;
            r.notes.push(['import.note.motherOutside', { mother: r.rhino.mother }]);
        }
        const mother = inFile || known;
        if (mother && mother.sex === 'M') {
            r.problems.push(['import.bad.motherMale', { mother: mother.name }]);
        }
    });
}

/**
 * The notch number of a rhino's mother, from the file or the register.
 *
 * @param {Object} rhino From readRow(), after linkMothers().
 * @returns {string|null} The notch number.
 */
function motherNotch(rhino) {
    if (rhino.motherRow) {
        return notch.isNumber(rhino.motherRow.code) ? rhino.motherRow.code : null;
    }
    return rhino.motherId ? notchOf(rhino.motherId) : null;
}

/**
 * Decide each rhino's IDs: its notch number when it has one; otherwise its calf ID, with
 * an ID of another form in the file kept as an old ID.
 *
 * @param {Object[]} read Rows from readRow(), after linkMothers().
 * @returns {void}
 */
function planCodes(read) {
    const planned = new Set();
    const pattern = cfg('NOTCH_PATTERN');
    read.forEach(r => {
        const rhino = r.rhino;
        if (notch.isNumber(rhino.code)) {
            rhino.codes.push({ code: rhino.code, kind: 'notch' });
            planned.add(low(rhino.code));
            if (!notch.fits(pattern, rhino.code)) {
                r.notes.push(['import.note.notchMisfit', { notch: rhino.code }]);
            }
        }
    });
    read.forEach(r => {
        const rhino = r.rhino;
        if (rhino.codes.length) {
            return;
        }
        const ofMother = motherNotch(rhino);
        const made = ofMother && rhino.dob ? calfCode(ofMother, rhino.dob) : null;
        const free = made && !planned.has(low(made)) && !ownerOf(made);
        if (free && low(made) !== low(rhino.code)) {
            rhino.codes.push({ code: made, kind: 'calf' });
            planned.add(low(made));
        }
        if (rhino.code) {
            rhino.codes.push({ code: rhino.code, kind: free ? 'legacy' : 'calf' });
            r.notes.push([
                free ? 'import.note.oldId' : 'import.note.ownId',
                { id: rhino.code, made }
            ]);
        } else if (made && !free) {
            r.notes.push(['import.note.calfIdTaken', { id: made }]);
        } else if (!made && rhino.status === 'alive') {
            r.notes.push(['import.note.noId', {}]);
        }
    });
}

/**
 * Checks that need the whole file: a name or ID twice, or already in the register.
 *
 * @param {Object[]} read Rows from readRow().
 * @returns {void}
 */
function checkAcrossRows(read) {
    const names = new Map();
    const codes = new Map();
    read.forEach((r, i) => {
        const name = low(r.rhino.name);
        const code = low(r.rhino.code);
        if (name && names.has(name)) {
            r.problems.push(['import.bad.nameTwice', { row: names.get(name) + 2 }]);
        }
        if (name && db().get('SELECT 1 FROM rhino WHERE name = ?', r.rhino.name)) {
            r.problems.push(['import.bad.nameExists', {}]);
        }
        if (code && codes.has(code)) {
            r.problems.push(['import.bad.codeTwice', { row: codes.get(code) + 2 }]);
        }
        if (code && ownerOf(r.rhino.code)) {
            r.problems.push(['import.bad.codeExists', { code: r.rhino.code }]);
        }
        names.set(name, i);
        if (code) {
            codes.set(code, i);
        }
    });
}

/**
 * How one field's cells were read, for the fields with a small set of values.
 *
 * @param {string} key The field.
 * @param {Object} rhino The row as read.
 * @returns {string|null} The meaning given to the cell, in words; null for other fields.
 */
function meaningOf(key, rhino) {
    const meanings = {
        sex: () => text.t('ui.sex.' + rhino.sex),
        species: () => text.t('ui.species.' + rhino.species),
        dob_accuracy: () => text.t('ui.precision.' + rhino.dob_precision),
        presumed: () => text.t('ui.status.' + rhino.status),
        in_population: () => text.t('ui.status.' + rhino.status),
        status: () => text.t('ui.status.' + rhino.status),
        origin: () => text.t('ui.origin.' + rhino.origin)
    };
    return meanings[key] ? meanings[key]() : null;
}

/**
 * What was made of each column: the field it was taken for and how its values were read.
 *
 * @param {Object} table Headings and rows.
 * @param {Object<string, number>} mapping Column number per field.
 * @param {Object[]} read Rows from readRow().
 * @returns {Object[]} One entry per column: heading, field (or null when not used) and,
 *     for fields with few values, each value with its count and the meaning given to it.
 */
function columnsRead(table, mapping, read) {
    const fieldAt = {};
    Object.keys(mapping).forEach(key => {
        fieldAt[mapping[key]] = key;
    });
    return table.headings.map((heading, i) => {
        const field = fieldAt[i] || null;
        const seen = new Map();
        table.rows.forEach((row, at) => {
            const meaning = field ? meaningOf(field, read[at].rhino) : null;
            if (meaning === null) {
                return;
            }
            const label = String(row[i] || '').trim() + '\u0000' + meaning;
            seen.set(label, (seen.get(label) || 0) + 1);
        });
        const values = Array.from(seen.entries())
            .map(entry => {
                const parts = entry[0].split('\u0000');
                return { value: parts[0], meaning: parts[1], n: entry[1] };
            })
            .sort((a, b) => b.n - a.n)
            .slice(0, MAX_VALUES_SHOWN);
        return { heading, field, values };
    });
}

/**
 * The file as a whole, in numbers.
 *
 * @param {Object[]} read Rows from readRow(), after planCodes().
 * @returns {Object} Counts by status, sex and precision of the date of birth, of IDs by
 *     kind and of mothers by where they were found, and the notch patterns that fit.
 */
function summaryOf(read) {
    const count = pick => {
        const counts = {};
        read.forEach(r => {
            const key = pick(r.rhino);
            if (key) {
                counts[key] = (counts[key] || 0) + 1;
            }
        });
        return counts;
    };
    const ids = { notch: 0, calf: 0, legacy: 0 };
    read.forEach(r => {
        r.rhino.codes.forEach(code => {
            ids[code.kind] += 1;
        });
    });
    const numbers = read.filter(r => notch.isNumber(r.rhino.code)).map(r => r.rhino.code);
    const motherKind = rhino => {
        if (rhino.motherRow || rhino.motherId) {
            return 'known';
        }
        return rhino.motherOutside ? 'outside' : null;
    };
    return {
        status: count(rhino => rhino.status),
        sex: count(rhino => rhino.sex),
        precision: count(rhino => (rhino.dob ? rhino.dob_precision : 'none')),
        species: count(rhino => rhino.species),
        mothers: count(motherKind),
        orphans: read.filter(r => r.rhino.orphan).length,
        ids,
        notch_pattern: cfg('NOTCH_PATTERN') || null,
        notch_fits: numbers.length ? notch.patternsFitting(numbers) : []
    };
}

/**
 * The entries of every row's list, with the row number as in the spreadsheet.
 *
 * @param {Object[]} read Rows from readRow().
 * @param {string} list "problems" or "notes".
 * @returns {Object[]} Row, name and the text.
 */
function listed(read, list) {
    const out = [];
    read.forEach((r, i) => {
        r[list].forEach(p => {
            out.push({ row: i + 2, name: r.rhino.name, text: text.t(p[0], p[1]) });
        });
    });
    return out;
}

/**
 * Read and check an uploaded spreadsheet without writing anything.
 *
 * @param {Object} body file ({ name, data }) and, optionally, mapping (column per field).
 * @returns {Object} Headings, the mapping used, what was made of each column, the file in
 *     numbers, the rhinos as they would be loaded, every problem and every note with its
 *     row number as in the spreadsheet.
 */
function preview(body) {
    const table = readTable(body.file);
    const mapping = body.mapping || guessMapping(table.headings, table.rows);
    need(mapping.name !== undefined, 'import.err.noNameColumn');
    const read = table.rows.map(row => readRow(row, mapping));
    linkMothers(read);
    checkAcrossRows(read);
    planCodes(read);
    const problems = listed(read, 'problems');
    const notes = listed(read, 'notes');
    return {
        headings: table.headings,
        fields: FIELDS.map(f => f.key),
        mapping,
        columns: columnsRead(table, mapping, read),
        summary: summaryOf(read),
        rows: read.length,
        problems: problems.slice(0, MAX_LISTED),
        problem_count: problems.length,
        notes: notes.slice(0, MAX_LISTED),
        note_count: notes.length,
        sample: read.slice(0, MAX_VALUES_SHOWN).map(r => ({
            name: r.rhino.name,
            sex: r.rhino.sex,
            dob: r.rhino.dob,
            dob_precision: r.rhino.dob_precision,
            mother: r.rhino.mother,
            ids: r.rhino.codes.map(code => code.code),
            status: r.rhino.status
        })),
        read
    };
}

/**
 * Write one rhino of a clean file.
 *
 * @param {Object} rhino From readRow().
 * @param {string} now The time, for the record.
 * @returns {number} The new rhino's number.
 */
function insertRhino(rhino, now) {
    const made = db().run(
        'INSERT INTO rhino (name, species, sex, dob, dob_precision, dob_text, ' +
            'mother_external, origin, origin_text, status, orphan, in_care, notes, ' +
            'created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        rhino.name,
        rhino.species,
        rhino.sex,
        rhino.dob,
        rhino.dob_precision,
        rhino.dob_text,
        rhino.motherOutside || null,
        rhino.origin,
        rhino.origin_text || null,
        rhino.status,
        rhino.orphan,
        rhino.status === 'alive' ? rhino.in_care : 0,
        rhino.notes || null,
        now,
        now
    );
    return Number(made.lastInsertRowid);
}

/**
 * Write a newly loaded rhino's IDs. Those of a rhino that is gone are closed on the day
 * it went.
 *
 * @param {Object} rhino From readRow(), with its number.
 * @param {string|null} until Last day the IDs were in use; null while the rhino is here.
 * @returns {void}
 */
function insertCodes(rhino, until) {
    rhino.codes.forEach(code => {
        db().run(
            'INSERT INTO rhino_code (rhino_id, code, kind, valid_from, valid_to, note) ' +
                'VALUES (?, ?, ?, ?, ?, ?)',
            rhino.id,
            code.code,
            code.kind,
            code.kind === 'legacy' ? null : rhino.dob,
            code.kind === 'legacy' ? null : until,
            code.kind === 'legacy' ? text.t('import.oldIdNote') : null
        );
    });
}

/**
 * Write the mortality record of a rhino loaded as dead or presumed dead.
 *
 * @param {Object} rhino From readRow(), with its number.
 * @returns {string} The date of death recorded.
 */
function insertMortality(rhino) {
    const date = rhino.death ? rhino.death.date : today();
    db().run(
        'INSERT INTO mortality (rhino_id, presumed, date_of_death, date_precision, ' +
            'cause, cause_category) VALUES (?, ?, ?, ?, ?, ?)',
        rhino.id,
        rhino.status === 'presumed_dead' ? 1 : 0,
        date,
        rhino.death ? rhino.death.precision : 'estimate',
        rhino.death_cause || null,
        rhino.cause_category
    );
    return date;
}

/**
 * Load a spreadsheet into the register. Refused as a whole while any row has a problem.
 *
 * @param {{user: string, name: string}} who The superuser loading it.
 * @param {Object} body file ({ name, data }) and mapping (column per field).
 * @returns {{data: {rhinos: number, codes: number, deaths: number}}} What was loaded.
 */
function load(who, body) {
    const checked = preview(body);
    need(checked.problem_count === 0, 'import.err.notClean', { n: checked.problem_count });
    const now = nowText();
    const counts = { rhinos: 0, codes: 0, deaths: 0 };
    db().tx(() => {
        const rhinos = checked.read.map(r => r.rhino);
        rhinos.forEach(rhino => {
            rhino.id = insertRhino(rhino, now);
            counts.rhinos += 1;
        });
        rhinos.forEach(rhino => {
            const motherId = rhino.motherRow ? rhino.motherRow.id : rhino.motherId;
            const dead = rhino.status === 'dead' || rhino.status === 'presumed_dead';
            let until = rhino.status === 'removed' ? today() : null;
            if (motherId) {
                db().run('UPDATE rhino SET mother_id = ? WHERE id = ?', motherId, rhino.id);
            }
            if (dead) {
                until = insertMortality(rhino);
                counts.deaths += 1;
            }
            insertCodes(rhino, until);
            counts.codes += rhino.codes.length;
        });
        db().audit({
            who,
            action: 'import rhinos from a spreadsheet',
            after: Object.assign({ file: String(body.file.name).slice(0, 120) }, counts),
            reason: str(body.reason, 300) || null
        });
    });
    return { data: Object.assign(counts, { pattern: cfg('CALF_CODE_PATTERN') }) };
}

module.exports = { preview, load, guessMapping, readDate, deathInNotes };
