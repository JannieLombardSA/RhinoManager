'use strict';
/**
 * Rhino Manager: loading rhinos from a reserve's own spreadsheet.
 *
 * The spreadsheet may be laid out any way, one rhino per row with headings in the first
 * row. The columns are matched to the register's fields by their headings (the person can
 * change the match), every row is checked, and nothing is written until the whole file is
 * clean: a register is not the place for a half-loaded list.
 *
 * What is understood: name, sex, date of birth (a full date, month and year, or a year),
 * mother (by name or by notch), notch or ID code, status, date and cause of death, origin
 * and notes. Calves with a mother and a date of birth but no notch get their calf code.
 * Mothers are found among the rows of the file and the rhinos already in the register.
 *
 * Importing changes nothing in EarthRanger. The ER list page does that afterwards, with
 * its own confirmation.
 *
 * @module import
 */
const { db, cfg } = require('./context.js');
const { need, isDate, str } = require('./check.js');
const { calfCode, ownerOf } = require('./codes.js');
const { readTable } = require('./sheet.js');
const { nowText, today } = require('./db.js');
const text = require('./text.js');

/** The register's fields and the headings that usually mean them, most specific first. */
const FIELDS = [
    { key: 'mother', words: ['mother', 'dam', 'cow', 'moeder'] },
    { key: 'death_date', words: ['date of death', 'death', 'died', 'mortality'] },
    { key: 'death_cause', words: ['cause'] },
    { key: 'dob', words: ['date of birth', 'dob', 'birth', 'born'] },
    { key: 'code', words: ['notch', 'ear', 'code', 'id number', 'id no', 'tag'] },
    { key: 'sex', words: ['sex', 'gender'] },
    { key: 'status', words: ['status', 'alive'] },
    { key: 'origin', words: ['origin', 'source', 'introduced'] },
    { key: 'notes', words: ['note', 'comment', 'remark'] },
    { key: 'name', words: ['name', 'rhino', 'animal'] }
];
const SEX = { m: 'M', male: 'M', bull: 'M', f: 'F', female: 'F', cow: 'F' };
const DEAD = ['dead', 'deceased', 'died', 'mortality'];
const REMOVED = ['removed', 'sold', 'translocated', 'moved'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MAX_PROBLEMS = 200;
const FIRST_YEAR = 1950;

/**
 * Guess which column holds which field, from the headings.
 *
 * @param {string[]} headings The file's headings.
 * @returns {Object<string, number>} Column number per field; fields not found are left out.
 */
function guessMapping(headings) {
    const mapping = {};
    const taken = new Set();
    FIELDS.forEach(field => {
        const at = headings.findIndex((heading, i) => {
            const words = heading.toLowerCase();
            return !taken.has(i) && field.words.some(word => words.indexOf(word) >= 0);
        });
        if (at >= 0) {
            mapping[field.key] = at;
            taken.add(at);
        }
    });
    return mapping;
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
    const cell = String(value || '')
        .trim()
        .toLowerCase();
    if (!cell || ['unknown', 'unk', '?', 'n/a', '-'].indexOf(cell) >= 0) {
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
 * A rhino's status from the file.
 *
 * @param {boolean} dead True when a date of death or a word for dead was given.
 * @param {string} status The status cell, in small letters.
 * @returns {string} "dead", "removed" or "alive".
 */
function statusOf(dead, status) {
    if (dead) {
        return 'dead';
    }
    return REMOVED.some(word => status.indexOf(word) >= 0) ? 'removed' : 'alive';
}

/**
 * One row of the file as a rhino, with what is wrong with it.
 *
 * @param {string[]} row The cells.
 * @param {Object<string, number>} mapping Column number per field.
 * @returns {Object} The rhino's fields and a list of problems (language keys with values).
 */
function readRow(row, mapping) {
    const cell = key => (mapping[key] === undefined ? '' : String(row[mapping[key]] || '').trim());
    const problems = [];
    const dob = readDate(cell('dob'));
    const death = readDate(cell('death_date'));
    const status = cell('status').toLowerCase();
    const sexWord = cell('sex').toLowerCase();
    if (dob === undefined) {
        problems.push(['import.bad.dob', { value: cell('dob') }]);
    }
    if (death === undefined) {
        problems.push(['import.bad.death', { value: cell('death_date') }]);
    }
    if (sexWord && !SEX[sexWord] && ['u', 'unknown', '?'].indexOf(sexWord) < 0) {
        problems.push(['import.bad.sex', { value: cell('sex') }]);
    }
    const dead = Boolean(death) || DEAD.some(word => status.indexOf(word) >= 0);
    const rhino = {
        name: str(cell('name'), 80),
        sex: SEX[sexWord] || 'U',
        dob: dob ? dob.date : null,
        dob_precision: dob ? dob.precision : 'day',
        dob_text: cell('dob') || null,
        mother: cell('mother'),
        code: cell('code').replace(/\s+/g, ''),
        status: statusOf(dead, status),
        death: death || null,
        death_cause: str(cell('death_cause'), 200),
        origin_text: str(cell('origin'), 200),
        notes: str(cell('notes'), 1000)
    };
    if (!rhino.name) {
        problems.push(['import.bad.noName', {}]);
    }
    if (rhino.dob && rhino.dob > today()) {
        problems.push(['import.bad.dobFuture', { value: rhino.dob }]);
    }
    if (rhino.death && rhino.dob && rhino.death.date < rhino.dob) {
        problems.push(['import.bad.deathBeforeBirth', {}]);
    }
    return { rhino, problems };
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
        byName.set(r.rhino.name.toLowerCase(), r.rhino);
        if (r.rhino.code) {
            byCode.set(r.rhino.code.toLowerCase(), r.rhino);
        }
    });
    read.forEach(r => {
        const wanted = r.rhino.mother.toLowerCase();
        if (!wanted || ['unknown', '?', 'n/a', '-'].indexOf(wanted) >= 0) {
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
        }
        const mother = inFile || known;
        if (mother && mother.sex === 'M') {
            r.problems.push(['import.bad.motherMale', { mother: mother.name }]);
        }
    });
}

/**
 * Checks that need the whole file: a name or code twice, or already in the register.
 *
 * @param {Object[]} read Rows from readRow().
 * @returns {void}
 */
function checkAcrossRows(read) {
    const names = new Map();
    const codes = new Map();
    read.forEach((r, i) => {
        const name = r.rhino.name.toLowerCase();
        const code = r.rhino.code.toLowerCase();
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
 * Read and check an uploaded spreadsheet without writing anything.
 *
 * @param {Object} body file ({ name, data }) and, optionally, mapping (column per field).
 * @returns {Object} Headings, the mapping used, the rhinos as they would be loaded, and
 *     every problem with its row number as in the spreadsheet.
 */
function preview(body) {
    const table = readTable(body.file);
    const mapping = body.mapping || guessMapping(table.headings);
    need(mapping.name !== undefined, 'import.err.noNameColumn');
    const read = table.rows.map(row => readRow(row, mapping));
    linkMothers(read);
    checkAcrossRows(read);
    const problems = [];
    read.forEach((r, i) => {
        r.problems.forEach(p => {
            problems.push({ row: i + 2, name: r.rhino.name, text: text.t(p[0], p[1]) });
        });
    });
    return {
        headings: table.headings,
        fields: FIELDS.map(f => f.key),
        mapping,
        rows: read.length,
        problems: problems.slice(0, MAX_PROBLEMS),
        problem_count: problems.length,
        sample: read.slice(0, 8).map(r => ({
            name: r.rhino.name,
            sex: r.rhino.sex,
            dob: r.rhino.dob,
            mother: r.rhino.mother,
            code: r.rhino.code,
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
        'INSERT INTO rhino (name, sex, dob, dob_precision, dob_text, mother_external, origin, ' +
            'origin_text, status, notes, created_at, updated_at) ' +
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        rhino.name,
        rhino.sex,
        rhino.dob,
        rhino.dob_precision,
        rhino.dob_text,
        rhino.motherOutside || null,
        rhino.mother ? 'born' : 'unknown',
        rhino.origin_text || null,
        rhino.status,
        rhino.notes || null,
        now,
        now
    );
    return Number(made.lastInsertRowid);
}

/**
 * Give a newly loaded rhino its code: its notch when it has one, otherwise its calf code
 * when its mother's notch and its date of birth are known.
 *
 * @param {Object} rhino From readRow(), with its number and its mother's.
 * @returns {void}
 */
function insertCode(rhino) {
    const motherNotch = rhino.motherRow ? rhino.motherRow.code : null;
    const calf = !rhino.code && motherNotch && rhino.dob ? calfCode(motherNotch, rhino.dob) : null;
    const code = rhino.code || calf;
    if (code && !ownerOf(code)) {
        db().run(
            'INSERT INTO rhino_code (rhino_id, code, kind, valid_from) VALUES (?, ?, ?, ?)',
            rhino.id,
            code,
            rhino.code ? 'notch' : 'calf',
            rhino.dob
        );
    }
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
            if (motherId) {
                db().run('UPDATE rhino SET mother_id = ? WHERE id = ?', motherId, rhino.id);
            }
            insertCode(rhino);
            if (rhino.status === 'dead') {
                db().run(
                    'INSERT INTO mortality (rhino_id, presumed, date_of_death, date_precision, ' +
                        'cause, cause_category) VALUES (?, 0, ?, ?, ?, ?)',
                    rhino.id,
                    rhino.death ? rhino.death.date : today(),
                    rhino.death ? rhino.death.precision : 'estimate',
                    rhino.death_cause || null,
                    'unknown'
                );
                counts.deaths += 1;
            }
        });
        counts.codes = db().get(
            'SELECT COUNT(*) AS n FROM rhino_code WHERE rhino_id IN (' +
                rhinos.map(() => '?').join(',') +
                ')',
            ...rhinos.map(r => r.id)
        ).n;
        db().audit({
            who,
            action: 'import rhinos from a spreadsheet',
            after: Object.assign({ file: String(body.file.name).slice(0, 120) }, counts),
            reason: str(body.reason, 300) || null
        });
    });
    return { data: Object.assign(counts, { pattern: cfg('CALF_CODE_PATTERN') }) };
}

module.exports = { preview, load, guessMapping, readDate };
