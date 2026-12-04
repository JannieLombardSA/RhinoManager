'use strict';
/**
 * Rhino Manager: the quality of the reports people capture in EarthRanger.
 *
 * Every rhino report fetched from EarthRanger is checked, and what was wrong with it is kept
 * here against the person who created it in EarthRanger (from the report's history there),
 * which is not always the person named as having reported it. The faults a report had when
 * Rhino Manager first saw it stay on record after the report is corrected, with who corrected
 * it and when, so that each one can be taken up with the person responsible.
 *
 * Only faults of capture count towards a person's score: a report without a rhino, without
 * a usable position, with a time in the future, without the real observer, with a rhino
 * twice or with a condition score that cannot be read. A notch number that does not fit the
 * register and a doubtful move are listed, never counted: the register may be the one at fault.
 *
 * @module quality
 */
const { db } = require('./context.js');
const { need, isDate, str, plain } = require('./check.js');
const { nowText } = require('./db.js');

/** The faults that count towards the score of the person who created the report. */
const COUNTED = ['no_rhino', 'position', 'time', 'observer', 'twice', 'condition'];
/** The faults listed without counting. */
const LISTED = ['code', 'movement'];
const MAX_ISSUES = 5000;
const MAX_NOTE = 300;
const PERCENT = 100;

/**
 * Keep what is wrong with a report as it now stands in EarthRanger.
 *
 * @param {Object} facts The report's facts (see factsOf in sightings.js).
 * @param {Object} history Who created the report and who changed it last.
 * @param {Array<{kind: string, reason: string}>} problems Every problem found.
 * @returns {void}
 */
function record(facts, history, problems) {
    if (facts.er_serial === null) {
        return;
    }
    const kinds = unique(problems.map(p => p.kind)).join(',');
    const detail = unique(problems.map(p => p.reason)).join('; ');
    const have = db().get('SELECT * FROM report_quality WHERE er_serial = ?', facts.er_serial);
    if (!have) {
        db().run(
            'INSERT INTO report_quality (er_serial, er_id, er_form, time, created_at, ' +
                'created_by, created_name, reported_by, kinds, detail, first_kinds, ' +
                'first_detail, first_seen, edits) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            facts.er_serial,
            facts.er_id,
            facts.er_form,
            facts.time,
            history.created_at,
            history.created_by,
            history.created_name,
            facts.reported_by,
            kinds,
            detail,
            kinds,
            detail,
            nowText(),
            history.edits
        );
        return;
    }
    const becameClean = counted(have.kinds).length > 0 && counted(kinds).length === 0;
    db().run(
        'UPDATE report_quality SET time = ?, reported_by = ?, kinds = ?, detail = ?, ' +
            'edits = ?, created_by = COALESCE(created_by, ?), ' +
            'created_name = COALESCE(created_name, ?), created_at = COALESCE(created_at, ?), ' +
            'corrected_at = ?, corrected_by = ? WHERE er_serial = ?',
        facts.time,
        facts.reported_by,
        kinds,
        detail,
        history.edits,
        history.created_by,
        history.created_name,
        history.created_at,
        becameClean ? history.last_at || nowText() : have.corrected_at,
        becameClean ? history.last_name || history.last_by : have.corrected_by,
        facts.er_serial
    );
}

/**
 * A list without repeats and without empty values.
 *
 * @param {string[]} values The values.
 * @returns {string[]} Each once, in order.
 */
function unique(values) {
    return values.filter((value, i) => value && values.indexOf(value) === i);
}

/**
 * The faults in a comma-separated list that count towards the score.
 *
 * @param {string|null} kinds Kinds of fault, comma-separated.
 * @returns {string[]} The counted ones.
 */
function counted(kinds) {
    return String(kinds || '')
        .split(',')
        .filter(kind => COUNTED.indexOf(kind) >= 0);
}

/**
 * The period asked for, as SQL conditions on the report's time.
 *
 * @param {Object} query from and to, yyyy-mm-dd, both optional.
 * @returns {{sql: string, args: string[]}} Conditions (starting with AND) and their values.
 */
function period(query) {
    const parts = [];
    const args = [];
    if (query.from) {
        need(isDate(query.from), 'err.badDate', { what: 'from' });
        parts.push(' AND time >= ?');
        args.push(query.from);
    }
    if (query.to) {
        need(isDate(query.to), 'err.badDate', { what: 'to' });
        parts.push(' AND time < ?');
        args.push(query.to + ' 99');
    }
    return { sql: parts.join(''), args };
}

/**
 * An empty score line for one person.
 *
 * @param {Object} row A report, for the person's username and name.
 * @returns {Object} The line.
 */
function emptyScore(row) {
    const kinds = {};
    COUNTED.concat(LISTED).forEach(kind => {
        kinds[kind] = 0;
    });
    return {
        created_by: row.created_by || '',
        name: row.created_name || row.created_by || '',
        reports: 0,
        faulty: 0,
        faults: 0,
        corrected: 0,
        open: 0,
        taken_up: 0,
        kinds
    };
}

/**
 * The score of every person who created rhino reports: how many, how many of them had a
 * fault that counts when first seen, which faults, and how many were corrected since.
 *
 * @param {Object} query The period (from, to).
 * @returns {{people: Object[], totals: Object, counted: string[], listed: string[],
 *     unknown_creator: number}} One line per person, worst score first.
 */
function scores(query) {
    const when = period(query || {});
    const rows = db().all(
        'SELECT created_by, created_name, kinds, first_kinds, corrected_at, taken_up_at ' +
            'FROM report_quality WHERE 1 = 1' +
            when.sql,
        ...when.args
    );
    const people = new Map();
    const totals = emptyScore({ created_by: '', created_name: '' });
    rows.forEach(row => {
        const key = String(row.created_by || '').toLowerCase();
        if (!people.has(key)) {
            people.set(key, emptyScore(row));
        }
        [people.get(key), totals].forEach(line => addToScore(line, row));
    });
    const list = Array.from(people.values()).map(withScore);
    list.sort((a, b) => a.score - b.score || b.faulty - a.faulty || a.name.localeCompare(b.name));
    return {
        people: list,
        totals: withScore(totals),
        counted: COUNTED,
        listed: LISTED,
        unknown_creator: rows.filter(row => !row.created_by).length
    };
}

/**
 * Add one report to a score line.
 *
 * @param {Object} line The score line.
 * @param {Object} row The report.
 * @returns {void}
 */
function addToScore(line, row) {
    const first = counted(row.first_kinds);
    line.reports += 1;
    String(row.first_kinds || '')
        .split(',')
        .filter(kind => kind in line.kinds)
        .forEach(kind => {
            line.kinds[kind] += 1;
        });
    if (first.length === 0) {
        return;
    }
    line.faulty += 1;
    line.faults += first.length;
    if (counted(row.kinds).length === 0) {
        line.corrected += 1;
    } else {
        line.open += 1;
    }
    if (row.taken_up_at) {
        line.taken_up += 1;
    }
}

/**
 * A score line with its score: the share of the person's reports without a counted fault.
 *
 * @param {Object} line The score line.
 * @returns {Object} The line with score (0 to 100).
 */
function withScore(line) {
    const clean = line.reports - line.faulty;
    const score = line.reports > 0 ? Math.round((clean / line.reports) * PERCENT) : PERCENT;
    return Object.assign(line, { score });
}

/**
 * The reports that had a fault, newest first.
 *
 * @param {Object} query Filters.
 * @param {string} [query.created_by] Only this person's reports (username).
 * @param {string} [query.from] From this day.
 * @param {string} [query.to] Up to and including this day.
 * @param {boolean} [query.open] Only reports still wrong in EarthRanger.
 * @returns {Object[]} Reports with their faults.
 */
function issues(query) {
    const asked = query || {};
    const when = period(asked);
    const where = ["first_kinds <> ''"];
    const args = [];
    if (asked.created_by !== undefined && asked.created_by !== null) {
        where.push("LOWER(COALESCE(created_by, '')) = ?");
        args.push(String(asked.created_by).toLowerCase());
    }
    const rows = db().all(
        'SELECT * FROM report_quality WHERE ' +
            where.join(' AND ') +
            when.sql +
            ' ORDER BY time DESC LIMIT ' +
            MAX_ISSUES,
        ...args,
        ...when.args
    );
    return rows
        .map(plain)
        .map(row =>
            Object.assign(row, {
                counts: counted(row.first_kinds).length > 0,
                still_wrong: counted(row.kinds).length > 0
            })
        )
        .filter(row => !asked.open || row.still_wrong);
}

/**
 * Note that a faulty report was taken up with the person who created it.
 *
 * @param {{user: string, name: string}} who The superuser.
 * @param {Object} body The report and the note.
 * @param {number} body.er_serial The report's ER number.
 * @param {string} [body.note] What was said or agreed.
 * @param {boolean} [body.undo] True to remove the note.
 * @returns {{data: Object}} The report's line.
 */
function takeUp(who, body) {
    const serial = Number(body.er_serial);
    const have = db().get('SELECT * FROM report_quality WHERE er_serial = ?', serial);
    need(have, 'err.noSuchReport');
    const undo = body.undo === true;
    db().tx(() => {
        db().run(
            'UPDATE report_quality SET taken_up_at = ?, taken_up_by = ?, taken_up_note = ? ' +
                'WHERE er_serial = ?',
            undo ? null : nowText(),
            undo ? null : who.name || who.user,
            undo ? null : str(body.note, MAX_NOTE),
            serial
        );
        db().audit({
            who,
            action: undo ? 'report fault: note removed' : 'report fault taken up',
            entity: 'report_quality',
            entityId: serial,
            after: { created_by: have.created_by, note: undo ? null : str(body.note, MAX_NOTE) }
        });
    });
    return { data: plain(db().get('SELECT * FROM report_quality WHERE er_serial = ?', serial)) };
}

module.exports = { record, scores, issues, takeUp, COUNTED, LISTED };
