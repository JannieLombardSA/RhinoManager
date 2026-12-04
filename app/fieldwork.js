'use strict';
/**
 * Rhino Manager: work to be done on the rhinos themselves.
 *
 * Two lists and one record:
 *   - To notch: the living rhinos that carry no notch number, the oldest first, with where
 *     each was last seen and the notch numbers still free under the reserve's pattern.
 *   - Dehorning due: the living rhinos old enough to be dehorned, by how long ago their
 *     horns were last removed.
 *   - Dehornings: every dehorning with the horn removed, what was left, where the horn
 *     went and whether a DNA sample was taken. Each is recorded together with the
 *     immobilisation it was done under, so vet, drugs and place are kept once.
 *
 * @module fieldwork
 */
const { db, cfg } = require('./context.js');
const { need, optDate, str, num } = require('./check.js');
const { ageMonths, ageClass, classStartMonths, today } = require('./db.js');
const { fits, homeOf } = require('./notch.js');
const { t } = require('./text.js');

/** A rhino this many months short of the notching class is listed as "soon". */
const SOON_MONTHS = 6;
const FREE_NUMBERS_SHOWN = 12;
const MAX_NOTCH_NUMBER = 1600;
const DUE = { NOW: 'now', SOON: 'soon', LATER: 'later', UNKNOWN: 'unknown' };
const MAX_GRAMS = 20000;
const MAX_MILLIMETRES = 2000;
const REASON = 'dehorning';

/**
 * Where and when a rhino was last seen.
 *
 * @param {number} rhinoId The rhino.
 * @returns {{time: string, location: (string|null)}|null} The latest sighting, or null.
 */
function lastSeen(rhinoId) {
    const row = db().get(
        'SELECT s.time, s.location FROM sighting_rhino sr JOIN sighting s ' +
            'ON s.id = sr.sighting_id WHERE sr.rhino_id = ? ORDER BY s.time DESC LIMIT 1',
        rhinoId
    );
    return row || null;
}

/**
 * How soon a rhino without a notch number should be notched.
 *
 * @param {number|null} months Its age in months; null when its date of birth is unknown.
 * @param {number} fromMonths The age at which the notching class begins.
 * @returns {{due: string, months_to_go: (number|null)}} When.
 */
function dueFor(months, fromMonths) {
    if (months === null) {
        return { due: DUE.UNKNOWN, months_to_go: null };
    }
    const toGo = Math.max(0, Math.ceil(fromMonths - months));
    if (toGo === 0) {
        return { due: DUE.NOW, months_to_go: 0 };
    }
    return { due: toGo <= SOON_MONTHS ? DUE.SOON : DUE.LATER, months_to_go: toGo };
}

/**
 * The lowest notch numbers no rhino has ever had, under the reserve's own ear-notch pattern.
 * With a blend set, numbers are given out under the reserve's own pattern only, and a number
 * a rhino brought in already carries is never given out again.
 *
 * @returns {string[]} Notch numbers; empty when no pattern is set.
 */
function freeNumbers() {
    const pattern = homeOf(cfg('NOTCH_PATTERN'));
    if (!pattern) {
        return [];
    }
    const used = new Set(
        db()
            .all('SELECT code FROM rhino_code')
            .map(row => row.code)
    );
    const free = [];
    for (let n = 1; n <= MAX_NOTCH_NUMBER && free.length < FREE_NUMBERS_SHOWN; n += 1) {
        if (fits(pattern, String(n)) && !used.has(String(n))) {
            free.push(String(n));
        }
    }
    return free;
}

/**
 * The living rhinos that carry no notch number, those to notch first at the top.
 *
 * @returns {Object} The class notching starts from, the rhinos (oldest of those due first,
 *     then those nearest to being due), and notch numbers still free.
 */
function toNotch() {
    const fromClass = String(cfg('NOTCH_FROM_CLASS'));
    const fromMonths = classStartMonths(fromClass);
    const order = [DUE.NOW, DUE.UNKNOWN, DUE.SOON, DUE.LATER];
    const rhinos = db()
        .all(
            "SELECT * FROM v_rhino WHERE status = 'alive' AND id NOT IN (" +
                "SELECT rhino_id FROM rhino_code WHERE kind = 'notch' AND valid_to IS NULL)"
        )
        .map(row => {
            const months = ageMonths(row.dob);
            const seen = lastSeen(row.id);
            return Object.assign(
                {
                    id: row.id,
                    name: row.name,
                    sex: row.sex,
                    code: row.code,
                    dob: row.dob,
                    age_class: ageClass(row.dob),
                    age_months: months === null ? null : Math.floor(months),
                    mother_name: row.mother_name,
                    in_care: row.in_care,
                    last_seen: seen ? seen.time : null,
                    last_place: seen ? seen.location : null
                },
                dueFor(months, fromMonths)
            );
        })
        .sort((a, b) => {
            const byDue = order.indexOf(a.due) - order.indexOf(b.due);
            return byDue || (b.age_months || 0) - (a.age_months || 0);
        });
    return {
        from_class: fromClass,
        pattern: cfg('NOTCH_PATTERN') || null,
        home_pattern: homeOf(cfg('NOTCH_PATTERN')),
        rhinos,
        free_numbers: freeNumbers()
    };
}

/**
 * The living rhinos old enough to be dehorned, the longest since their last dehorning first.
 *
 * @returns {Object[]} Per rhino: its last dehorning, when the next is due and how many
 *     months overdue it is (negative while not yet due; null when never dehorned).
 */
function dehornDue() {
    const interval = Number(cfg('DEHORN_INTERVAL_MONTHS')) || 0;
    const fromMonths = classStartMonths(String(cfg('DEHORN_FROM_CLASS')));
    if (interval <= 0) {
        return [];
    }
    return db()
        .all("SELECT * FROM v_rhino WHERE status = 'alive'")
        .filter(row => {
            const months = ageMonths(row.dob);
            return months !== null && months >= fromMonths;
        })
        .map(row => {
            const last = db().get(
                'SELECT MAX(date) AS date FROM dehorning WHERE rhino_id = ?',
                row.id
            ).date;
            const since = last ? ageMonths(last) : null;
            const seen = lastSeen(row.id);
            return {
                id: row.id,
                name: row.name,
                sex: row.sex,
                code: row.code,
                age_class: ageClass(row.dob),
                last_dehorned: last || null,
                months_since: since === null ? null : Math.floor(since),
                months_overdue: since === null ? null : Math.floor(since - interval),
                last_seen: seen ? seen.time : null,
                last_place: seen ? seen.location : null
            };
        })
        .filter(r => r.months_overdue === null || r.months_overdue >= -SOON_MONTHS)
        .sort((a, b) => {
            const never = Number(b.months_overdue === null) - Number(a.months_overdue === null);
            return never || (b.months_overdue || 0) - (a.months_overdue || 0);
        });
}

/**
 * The dehorning records and the rhinos due.
 *
 * @returns {Object} Every dehorning (newest first) with the rhino and the immobilisation it
 *     was done under, the rhinos due, the total horn removed and the settings used.
 */
function dehornings() {
    const records = db().all(
        'SELECT d.*, r.name, i.vet, i.drugs, i.outcome, ' +
            "(SELECT code FROM rhino_code c WHERE c.rhino_id = r.id AND c.kind = 'notch' " +
            'ORDER BY c.valid_to IS NULL DESC LIMIT 1) AS notch ' +
            'FROM dehorning d JOIN rhino r ON r.id = d.rhino_id ' +
            'LEFT JOIN immobilisation i ON i.id = d.immobilisation_id ' +
            'ORDER BY d.date DESC, d.id DESC'
    );
    const grams = row =>
        (row.front_mass_g || 0) + (row.rear_mass_g || 0) + (row.shavings_mass_g || 0);
    return {
        interval_months: Number(cfg('DEHORN_INTERVAL_MONTHS')) || 0,
        from_class: String(cfg('DEHORN_FROM_CLASS')),
        due: dehornDue(),
        records: records.map(row => Object.assign({ total_g: grams(row) }, row)),
        total_g: records.reduce((sum, row) => sum + grams(row), 0)
    };
}

/**
 * A measurement sent by a person: empty, or a number from nought up to a limit.
 *
 * @param {*} value What was sent.
 * @param {number} most The largest sensible value.
 * @param {string} what Name of the field, for the refusal.
 * @returns {number|null} The number, or null when empty.
 */
function measure(value, most, what) {
    const n = num(value);
    need(n === null || (n >= 0 && n <= most), 'err.badMeasure', { what, most });
    return n;
}

/**
 * Record a dehorning, together with the immobilisation it was done under.
 *
 * @param {{user: string, name: string}} who The superuser.
 * @param {Object} body rhino_id, date, the horn removed (grams), the stumps left
 *     (millimetres), horn_marks, stored_at, permit, dna_sample, dna_ref, notes, and of the
 *     immobilisation: vet, drugs, lat, lon, outcome.
 * @returns {{data: Object, id: number}} The dehorning page's data, and the new record's number.
 */
function addDehorning(who, body) {
    const rhino = db().get('SELECT * FROM rhino WHERE id = ?', Number(body.rhino_id));
    need(rhino, 'err.noRhino');
    const date = optDate(body.date, t('field.date'));
    need(date, 'err.needDate');
    need(date <= today(), 'err.dateInFuture');
    need(!rhino.dob || date >= rhino.dob, 'err.beforeBirth');
    const row = {
        rhino_id: rhino.id,
        date,
        front_mass_g: measure(body.front_mass_g, MAX_GRAMS, t('ui.dehorn.front')),
        rear_mass_g: measure(body.rear_mass_g, MAX_GRAMS, t('ui.dehorn.rear')),
        shavings_mass_g: measure(body.shavings_mass_g, MAX_GRAMS, t('ui.dehorn.shavings')),
        front_stump_mm: measure(body.front_stump_mm, MAX_MILLIMETRES, t('ui.dehorn.frontStump')),
        rear_stump_mm: measure(body.rear_stump_mm, MAX_MILLIMETRES, t('ui.dehorn.rearStump')),
        horn_marks: str(body.horn_marks, 300),
        stored_at: str(body.stored_at, 200),
        permit: str(body.permit, 120),
        dna_sample: body.dna_sample === true ? 1 : 0,
        dna_ref: str(body.dna_ref, 120),
        notes: str(body.notes, 2000)
    };
    const newId = db().tx(() => {
        const immobilised = db().run(
            'INSERT INTO immobilisation (rhino_id, date, reason, vet, drugs, lat, lon, outcome) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            rhino.id,
            date,
            REASON,
            str(body.vet, 120),
            str(body.drugs),
            num(body.lat),
            num(body.lon),
            str(body.outcome, 300)
        );
        row.immobilisation_id = Number(immobilised.lastInsertRowid);
        const cols = Object.keys(row);
        const made = db().run(
            'INSERT INTO dehorning (' +
                cols.join(',') +
                ') VALUES (' +
                cols.map(() => '?').join(',') +
                ')',
            ...cols.map(col => row[col])
        );
        const id = Number(made.lastInsertRowid);
        db().audit({ who, action: 'add dehorning', entity: 'dehorning', entityId: id, after: row });
        return id;
    });
    return { data: dehornings(), id: newId };
}

module.exports = { toNotch, dehornings, dehornDue, addDehorning };
