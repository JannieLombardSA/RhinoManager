'use strict';
/**
 * Rhino Manager: reading and changing the register.
 *
 * Views (anyone allowed to see rhino records): the population summary, the list, one rhino's
 * full record and the family tree.
 *
 * Changes (EarthRanger superusers only; core.js checks that before calling): adding and
 * editing rhinos, notching, immobilisations, mortalities, removals, reinstating, changing a
 * code by hand and deleting a mistake. Every change is one transaction with its change-log
 * line, and is followed by the matching change to EarthRanger's rhino dropdown.
 *
 * @module register
 */
const { cfg, db, erFor } = require('./context.js');
const {
    Refuse,
    need,
    optDate,
    str,
    num,
    bool,
    oneOf,
    plain,
    pick,
    isMissing
} = require('./check.js');
const codes = require('./codes.js');
const erlist = require('./erlist.js');
const { listSightings } = require('./sightings.js');
const { ageClass, ageMonths, today, nowText } = require('./db.js');
const { t } = require('./text.js');
const { fits } = require('./notch.js');

const STATUS = { ALIVE: 'alive', DEAD: 'dead', PRESUMED_DEAD: 'presumed_dead', REMOVED: 'removed' };
const SEX_VALUES = { M: 'M', F: 'F', U: 'U', MALE: 'M', FEMALE: 'F', UNKNOWN: 'U' };
const PRECISIONS = ['day', 'month', 'year', 'estimate'];
const ORIGINS = ['born', 'introduced', 'unknown'];
const SPECIES = ['white', 'black'];
const CAUSES = [
    'natural',
    'poaching',
    'fighting',
    'disease',
    'accident',
    'management',
    'unknown',
    'pending'
];
const REMOVAL_KINDS = ['translocation', 'sale', 'return', 'other'];
const NOT_SEEN_DAYS = 14;
const RECENT_SIGHTINGS = 20;
/** Sorts "never seen" above every number of days. */
const NEVER_SEEN = 1e9;
const AGE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F'];
const UNKNOWN_CLASS = '?';
/** Records that may be deleted, and their tables. */
const DELETABLE = {
    rhino: 'rhino',
    immobilisation: 'immobilisation',
    notching: 'notching',
    removal: 'removal',
    introduction: 'introduction',
    dna_sample: 'dna_sample',
    code: 'rhino_code'
};
const DNA_KINDS = ['blood', 'tissue', 'hair', 'horn', 'dung', 'other'];

/* ---------- views ---------- */

/**
 * A rhino row with its age class and age in years added.
 *
 * @param {Object} row A row of v_rhino.
 * @returns {Object} The row with age_class and age_years.
 */
function withAge(row) {
    const months = ageMonths(row.dob);
    return Object.assign(plain(row), {
        age_class: row.status === STATUS.ALIVE ? ageClass(row.dob) : null,
        age_years: months === null ? null : Math.round((months / 12) * 10) / 10
    });
}

/**
 * The rhinos, alive only unless asked for all.
 *
 * @param {{all: (boolean|undefined)}} [query] Filters.
 * @returns {Object[]} Rhinos by name.
 */
function list(query) {
    const where = query && query.all ? '' : "WHERE status = 'alive'";
    return db()
        .all('SELECT * FROM v_rhino ' + where + ' ORDER BY name')
        .map(withAge);
}

/**
 * Whole days from a time to today.
 *
 * @param {string|null} time "yyyy-mm-dd ..." or null.
 * @returns {number|null} Days, or null when never.
 */
function daysSince(time) {
    if (!time) {
        return null;
    }
    const from = Date.parse(time.slice(0, 10) + 'T00:00:00Z');
    const to = Date.parse(today() + 'T00:00:00Z');
    return Math.floor((to - from) / 86400000);
}

/**
 * The population summary for the overview page.
 *
 * @returns {Object} Counts by sex and class, rhinos not seen, and the register's state.
 */
function summary() {
    const alive = list({});
    const bySex = { M: 0, F: 0, U: 0 };
    const byClass = {};
    AGE_CLASSES.concat([UNKNOWN_CLASS]).forEach(c => {
        byClass[c] = { M: 0, F: 0, U: 0, total: 0 };
    });
    alive.forEach(rhino => {
        const cell = byClass[rhino.age_class || UNKNOWN_CLASS];
        cell[rhino.sex] += 1;
        cell.total += 1;
        bySex[rhino.sex] += 1;
    });
    const notSeen = alive
        .map(r => ({
            id: r.id,
            name: r.name,
            code: r.code,
            last_seen: r.last_seen,
            days: daysSince(r.last_seen)
        }))
        .filter(r => r.days === null || r.days > NOT_SEEN_DAYS)
        .sort((a, b) => valueOrNever(b.days) - valueOrNever(a.days));
    return {
        date: today(),
        population: alive.length,
        by_sex: bySex,
        by_class: byClass,
        orphans_in_care: alive.filter(r => r.in_care).length,
        deaths_this_year: db().get(
            'SELECT COUNT(*) AS n FROM mortality WHERE substr(date_of_death, 1, 4) = ?',
            today().slice(0, 4)
        ).n,
        not_seen: notSeen,
        review_open: db().get(
            "SELECT COUNT(DISTINCT er_serial) AS n FROM sighting_review WHERE state = 'open'"
        ).n,
        last_sync: db().meta('last_sync'),
        last_backup: db().meta('last_backup'),
        er_list_ready: erlist.isReady(),
        log_checks_out: db().chainOk
    };
}

/**
 * Days for sorting, with "never" first.
 *
 * @param {number|null} days Days or null.
 * @returns {number} A sortable number.
 */
function valueOrNever(days) {
    return days === null ? NEVER_SEEN : days;
}

/**
 * Find a rhino or refuse.
 *
 * @param {*} id The rhino's number.
 * @returns {Object} The rhino row.
 */
function mustFind(id) {
    const row = db().get('SELECT * FROM rhino WHERE id = ?', Number(id));
    need(row, 'err.noRhino');
    return row;
}

/**
 * Refuse unless the rhino is alive.
 *
 * @param {Object} rhino The rhino row.
 * @returns {void}
 */
function mustBeAlive(rhino) {
    need(rhino.status === STATUS.ALIVE, 'err.notAlive', { name: rhino.name });
}

/**
 * One rhino's full record.
 *
 * @param {number} id The rhino.
 * @returns {Object} The rhino with codes, calves, events and latest sightings.
 */
function oneRhino(id) {
    const row = db().get('SELECT * FROM v_rhino WHERE id = ?', id);
    need(row, 'err.noRhino');
    return Object.assign(withAge(row), {
        codes: db().all(
            "SELECT * FROM rhino_code WHERE rhino_id = ? ORDER BY COALESCE(valid_from, ''), id",
            id
        ),
        calves: db().all(
            'SELECT id, name, sex, dob, status FROM rhino WHERE mother_id = ? ORDER BY dob',
            id
        ),
        notching: db().all('SELECT * FROM notching WHERE rhino_id = ? ORDER BY date', id),
        immobilisations: db().all(
            'SELECT * FROM immobilisation WHERE rhino_id = ? ORDER BY date',
            id
        ),
        mortality: db().get('SELECT * FROM mortality WHERE rhino_id = ?', id) || null,
        removals: db().all('SELECT * FROM removal WHERE rhino_id = ? ORDER BY date', id),
        introductions: db().all('SELECT * FROM introduction WHERE rhino_id = ? ORDER BY date', id),
        dna_samples: db().all('SELECT * FROM dna_sample WHERE rhino_id = ? ORDER BY date', id),
        sire_name: row.sire_id
            ? (db().get('SELECT name FROM rhino WHERE id = ?', row.sire_id) || {}).name || null
            : null,
        recent_sightings: listSightings({ rhino_id: id, limit: RECENT_SIGHTINGS })
    });
}

/**
 * Every rhino with its mother, for the family tree.
 *
 * @returns {Object[]} Rhinos by date of birth.
 */
function family() {
    // loaded here: ears.js loads this module
    const ears = require('./ears.js');
    // the picture on each card: the newest photo of the whole rhino, else the newest ear photo
    const photos = {};
    db()
        .all(
            'SELECT id, rhino_id, side FROM ear_photo WHERE hidden = 0 ' +
                'ORDER BY COALESCE(taken_on, added_at) DESC, id DESC'
        )
        .forEach(p => {
            const had = photos[p.rhino_id];
            if (!had || (had.side !== 'portrait' && p.side === 'portrait')) {
                photos[p.rhino_id] = p;
            }
        });
    return db()
        .all(
            'SELECT r.id, r.name, r.sex, r.dob, r.status, r.mother_id, r.mother_external, ' +
                'v.code, v.last_seen FROM rhino r LEFT JOIN v_rhino v ON v.id = r.id ORDER BY r.dob'
        )
        .map(row =>
            Object.assign(plain(row), {
                age_class: row.status === STATUS.ALIVE ? ageClass(row.dob) : null,
                photo_id: photos[row.id] ? photos[row.id].id : null,
                photo_kind: photos[row.id] ? photos[row.id].side : null,
                // with no photo, the card shows the ears: the drawing, else the notch number
                ears: photos[row.id] ? null : earsForCard(ears, row.id)
            })
        );
}

/**
 * The ear marks for a family tree card, or null when the rhino has neither drawing nor
 * notch number.
 *
 * @param {Object} ears The ears module.
 * @param {number} id The rhino.
 * @returns {Object[]|null} The marks.
 */
function earsForCard(ears, id) {
    const found = ears.marksToPrint(id);
    return found.source === 'none' ? null : found.marks;
}

/* ---------- checking a rhino's details ---------- */

/**
 * Clean the details of a rhino sent by a person. With `partial`, only the fields sent are
 * checked and returned (for an edit); otherwise name and sex are required.
 *
 * @param {Object} body What was sent.
 * @param {boolean} partial True for an edit.
 * @returns {Object} Columns of the rhino table.
 */
function cleanRhino(body, partial) {
    const out = {};
    const sent = key => body[key] !== undefined;
    if (!partial || sent('name')) {
        out.name = str(body.name, 60);
        need(out.name, 'err.needName');
    }
    if (!partial || sent('sex')) {
        out.sex = SEX_VALUES[String(body.sex || 'U').toUpperCase()];
        need(out.sex, 'err.badSex');
    }
    if (sent('dob')) {
        out.dob = optDate(body.dob, t('field.dob'));
    }
    if (sent('dob_precision')) {
        out.dob_precision = oneOf(body.dob_precision || 'day', PRECISIONS, 'err.badPrecision');
    }
    cleanParents(body, out);
    cleanText(body, out);
    if (sent('origin')) {
        out.origin = oneOf(body.origin || 'unknown', ORIGINS, 'err.badOrigin');
    }
    if (sent('orphan')) {
        out.orphan = bool(body.orphan);
    }
    if (sent('in_care')) {
        out.in_care = bool(body.in_care);
    }
    if (sent('species')) {
        out.species = oneOf(body.species || 'white', SPECIES, 'err.badSpecies');
    }
    return out;
}

/**
 * Check the mother and sire sent, if any.
 *
 * @param {Object} body What was sent.
 * @param {Object} out Cleaned columns, added to.
 * @returns {void}
 */
function cleanParents(body, out) {
    ['mother_id', 'sire_id']
        .filter(key => body[key] !== undefined)
        .forEach(key => {
            const value = body[key];
            out[key] = isMissing(value) || value === '' ? null : Number(value);
            if (out[key] !== null) {
                need(
                    db().get('SELECT 1 FROM rhino WHERE id = ?', out[key]),
                    key === 'mother_id' ? 'err.noMother' : 'err.noSire'
                );
            }
        });
    if (!isMissing(out.mother_id)) {
        need(
            db().get('SELECT sex FROM rhino WHERE id = ?', out.mother_id).sex !== 'M',
            'err.motherIsBull'
        );
    }
    if (!isMissing(out.sire_id)) {
        need(
            db().get('SELECT sex FROM rhino WHERE id = ?', out.sire_id).sex !== 'F',
            'err.sireIsCow'
        );
    }
}

/**
 * Clean the free-text fields sent, if any.
 *
 * @param {Object} body What was sent.
 * @param {Object} out Cleaned columns, added to.
 * @returns {void}
 */
function cleanText(body, out) {
    const limits = { dob_text: 120, mother_external: 80, origin_text: 200, notes: 4000 };
    Object.keys(limits)
        .filter(key => body[key] !== undefined)
        .forEach(key => {
            out[key] = str(body[key], limits[key]);
        });
}

/* ---------- changes ---------- */

/**
 * Add a rhino. A calf added with its mother and date of birth gets its calf code
 * (mother's notch, C, year) at once; an adult gets the notch sent.
 *
 * @param {Object} who The signed-in person.
 * @param {Object} body The rhino's details, plus `notch` for an adult.
 * @returns {Promise<{data: Object, warnings: string[]}>} The new rhino.
 */
async function addRhino(who, body) {
    const row = cleanRhino(body, false);
    need(
        !db().get('SELECT 1 FROM rhino WHERE name = ? COLLATE NOCASE', row.name),
        'err.nameTaken',
        { name: row.name }
    );
    const code = codeForNewRhino(row, str(body.notch, 20));
    const id = db().tx(() => {
        const now = nowText();
        const cols = Object.keys(row);
        const made = db().run(
            'INSERT INTO rhino (' +
                cols.join(',') +
                ', status, created_at, updated_at) VALUES (' +
                cols.map(() => '?').join(',') +
                ", 'alive', ?, ?)",
            ...cols.map(col => row[col]),
            now,
            now
        );
        const newId = Number(made.lastInsertRowid);
        if (code) {
            codes.addCode({
                rhinoId: newId,
                code: code.code,
                kind: code.kind,
                from: row.dob || today(),
                label: codes.erLabel(code.code, row.name)
            });
        }
        db().audit({
            who,
            action: 'add rhino',
            entity: 'rhino',
            entityId: newId,
            after: Object.assign({}, row, { code: code && code.code }),
            reason: str(body.reason)
        });
        return newId;
    });
    const ops = code
        ? [{ op: erlist.OP.ADD, code: code.code, label: codes.erLabel(code.code, row.name) }]
        : [];
    const warnings = erlist.warningsFrom(await erlist.applyOps(who, ops));
    if (!code) {
        warnings.unshift(t('warn.noCode'));
    }
    return { data: oneRhino(id), warnings };
}

/**
 * The code a new rhino gets, checked to be free.
 *
 * @param {Object} row The cleaned details.
 * @param {string|null} notch The notch sent.
 * @returns {{code: string, kind: string}|null} The code, or null when none can be made.
 */
function codeForNewRhino(row, notch) {
    let code = null;
    if (notch) {
        code = { code: notch, kind: codes.KIND.NOTCH };
    } else if (row.mother_id && row.dob) {
        const motherNotch = codes.notchOf(row.mother_id);
        need(motherNotch, 'err.motherNoNotch');
        code = { code: codes.calfCode(motherNotch, row.dob), kind: codes.KIND.CALF };
    }
    if (code && !codes.codeFree(code.code)) {
        const owner = codes.ownerOf(code.code);
        const key = code.kind === codes.KIND.CALF ? 'err.calfCodeTaken' : 'err.notchTaken';
        throw new Refuse(
            t(key, { code: code.code, name: owner ? owner.name : t('label.anotherRhino') })
        );
    }
    return code;
}

/**
 * Change a rhino's details.
 *
 * @param {Object} who The signed-in person.
 * @param {{id: number, fields: Object, reason: (string|undefined)}} body The change.
 * @returns {Promise<{data: Object, warnings: string[]}>} The rhino after the change.
 */
async function updateRhino(who, body) {
    const before = mustFind(body.id);
    const id = before.id;
    const row = cleanRhino(body.fields || {}, true);
    need(Object.keys(row).length > 0, 'err.nothingToChange');
    if (row.name) {
        need(
            !db().get(
                'SELECT 1 FROM rhino WHERE name = ? COLLATE NOCASE AND id <> ?',
                row.name,
                id
            ),
            'err.nameTaken',
            { name: row.name }
        );
    }
    need(row.mother_id !== id, 'err.ownMother');
    db().tx(() => {
        const cols = Object.keys(row);
        db().run(
            'UPDATE rhino SET ' +
                cols.map(col => col + ' = ?').join(', ') +
                ', updated_at = ? WHERE id = ?',
            ...cols.map(col => row[col]),
            nowText(),
            id
        );
        if (row.name) {
            db().run(
                "UPDATE rhino_code SET er_label = code || ' ' || ? " +
                    "WHERE rhino_id = ? AND kind IN ('notch','calf')",
                row.name,
                id
            );
        }
        db().audit({
            who,
            action: 'change rhino',
            entity: 'rhino',
            entityId: id,
            before: pick(before, cols),
            after: row,
            reason: str(body.reason)
        });
    });
    const current = codes.currentCode(id);
    const ops = [];
    if (row.name && before.status === STATUS.ALIVE && current) {
        ops.push({
            op: erlist.OP.LABEL,
            code: current.code,
            label: codes.erLabel(current.code, row.name)
        });
    }
    const warnings = erlist.warningsFrom(await erlist.applyOps(who, ops));
    const calfYearDiffers =
        row.dob &&
        current &&
        current.kind === codes.KIND.CALF &&
        current.code.slice(-4) !== row.dob.slice(0, 4);
    if (calfYearDiffers) {
        warnings.push(t('warn.calfYear', { year: current.code.slice(-4) }));
    }
    return { data: oneRhino(id), warnings };
}

/**
 * Record a notching: the notch becomes the rhino's code and the calf code is closed.
 *
 * @param {Object} who The signed-in person.
 * @param {Object} body rhino_id, date, notch, ears, vet, notes, override_reason, and
 *     optionally an `immobilisation` to record with it.
 * @returns {Promise<{data: Object, warnings: string[]}>} The rhino after notching.
 */
async function notchRhino(who, body) {
    const rhino = mustFind(body.rhino_id);
    mustBeAlive(rhino);
    const date = optDate(body.date, t('field.notchDate')) || today();
    const notch = str(body.notch, 20);
    need(notch, 'err.needNotch');
    need(codes.CODE_PATTERN.test(notch), 'err.badCode');
    need(codes.codeFree(notch), 'err.codeTaken', { code: notch });
    if (!fits(cfg('NOTCH_PATTERN'), notch)) {
        need(body.outside_pattern === true, 'err.notchOutside', { notch });
    }
    const cls = ageClass(rhino.dob, date);
    const override = str(body.override_reason);
    const youngest = String(cfg('NOTCH_FROM_CLASS'));
    if (!cls || cls < youngest) {
        need(override, 'err.tooYoung', { name: rhino.name, cls: cls || '?', youngest });
    }
    const old = codes.currentCode(rhino.id);
    db().tx(() => {
        const immobilisationId = body.immobilisation
            ? insertImmobilisation(rhino.id, date, body)
            : null;
        db().run(
            'INSERT INTO notching (rhino_id, date, notch, left_ear, right_ear, vet, ' +
                'immobilisation_id, age_class, override_reason, notes) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            rhino.id,
            date,
            notch,
            str(body.left_ear, 200),
            str(body.right_ear, 200),
            str(body.vet, 120),
            immobilisationId,
            cls,
            override,
            str(body.notes, 2000)
        );
        if (old) {
            codes.closeCode(old.id, date);
        }
        codes.addCode({
            rhinoId: rhino.id,
            code: notch,
            kind: codes.KIND.NOTCH,
            from: date,
            label: codes.erLabel(notch, rhino.name)
        });
        db().audit({
            who,
            action: 'notch rhino',
            entity: 'rhino',
            entityId: rhino.id,
            before: old ? { code: old.code } : null,
            after: { notch, date, age_class: cls },
            reason: override
        });
    });
    return {
        data: oneRhino(rhino.id),
        warnings: await swapCodesInEr(who, { rhino, newCode: notch, oldCode: old })
    };
}

/**
 * Put a new code into ER's dropdown and switch the old one off.
 *
 * @param {Object} who The signed-in person.
 * @param {{rhino: Object, newCode: string, oldCode: (Object|null)}} swap The codes.
 * @returns {Promise<string[]>} Warnings.
 */
async function swapCodesInEr(who, swap) {
    const ops = [
        {
            op: erlist.OP.ADD,
            code: swap.newCode,
            label: codes.erLabel(swap.newCode, swap.rhino.name)
        }
    ];
    if (swap.oldCode) {
        ops.push({ op: erlist.OP.OFF, code: swap.oldCode.code });
    }
    return erlist.warningsFrom(await erlist.applyOps(who, ops));
}

/**
 * Insert the immobilisation recorded with a notching.
 *
 * @param {number} rhinoId The rhino.
 * @param {string} date The day.
 * @param {Object} body The notching request (its `immobilisation` and `vet`).
 * @returns {number} The new immobilisation's number.
 */
function insertImmobilisation(rhinoId, date, body) {
    const immo = body.immobilisation;
    return Number(
        db().run(
            'INSERT INTO immobilisation ' +
                '(rhino_id, date, reason, vet, drugs, lat, lon, outcome, notes) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            rhinoId,
            date,
            str(immo.reason, 200) || 'notching',
            str(immo.vet || body.vet, 120),
            str(immo.drugs),
            num(immo.lat),
            num(immo.lon),
            str(immo.outcome, 300),
            str(immo.notes, 2000)
        ).lastInsertRowid
    );
}

/**
 * Record an immobilisation (dehorning, treatment, collaring and so on).
 *
 * @param {Object} who The signed-in person.
 * @param {Object} body rhino_id, date, reason, vet, drugs, lat, lon, outcome, notes.
 * @returns {{data: Object, id: number}} The rhino, and the new record's number.
 */
function addImmobilisation(who, body) {
    const rhino = mustFind(body.rhino_id);
    const date = optDate(body.date, t('field.date'));
    need(date, 'err.needDate');
    const row = {
        rhino_id: rhino.id,
        date,
        reason: str(body.reason, 200),
        vet: str(body.vet, 120),
        drugs: str(body.drugs),
        lat: num(body.lat),
        lon: num(body.lon),
        outcome: str(body.outcome, 300),
        notes: str(body.notes, 2000),
        er_serial: num(body.er_serial)
    };
    const newId = db().tx(() => {
        const cols = Object.keys(row);
        const made = db().run(
            'INSERT INTO immobilisation (' +
                cols.join(',') +
                ') VALUES (' +
                cols.map(() => '?').join(',') +
                ')',
            ...cols.map(col => row[col])
        );
        const id = Number(made.lastInsertRowid);
        db().audit({
            who,
            action: 'add immobilisation',
            entity: 'immobilisation',
            entityId: id,
            after: row
        });
        return id;
    });
    return { data: oneRhino(rhino.id), id: newId };
}

/**
 * Insert one record about a rhino, with its change-log line.
 *
 * @param {Object} who The signed-in person.
 * @param {{table: string, row: Object, action: string}} record The table, its columns and
 *     the change log's wording of the action.
 * @returns {number} The new record's number.
 */
function insertRecord(who, record) {
    const { table, row, action } = record;
    return db().tx(() => {
        const cols = Object.keys(row);
        const made = db().run(
            'INSERT INTO ' +
                table +
                ' (' +
                cols.join(',') +
                ') VALUES (' +
                cols.map(() => '?').join(',') +
                ')',
            ...cols.map(col => row[col])
        );
        const id = Number(made.lastInsertRowid);
        db().audit({ who, action, entity: table, entityId: id, after: row });
        return id;
    });
}

/**
 * Record that a rhino was brought onto the reserve.
 *
 * @param {Object} who The signed-in person.
 * @param {Object} body rhino_id, date, source, source_id, permit, moved_by, notes.
 * @returns {{data: Object, id: number}} The rhino, and the new record's number.
 */
function addIntroduction(who, body) {
    const rhino = mustFind(body.rhino_id);
    const date = optDate(body.date, t('field.date'));
    need(date, 'err.needDate');
    const source = str(body.source, 200);
    need(source, 'err.needSource');
    const row = {
        rhino_id: rhino.id,
        date,
        source,
        source_id: str(body.source_id, 80),
        permit: str(body.permit, 120),
        moved_by: str(body.moved_by, 200),
        notes: str(body.notes, 2000)
    };
    const id = insertRecord(who, { table: 'introduction', row, action: 'add introduction' });
    return { data: oneRhino(rhino.id), id };
}

/**
 * Record a sample taken from a rhino for DNA.
 *
 * @param {Object} who The signed-in person.
 * @param {Object} body rhino_id, date, kind, sample_number, lab, sent_on, result, notes.
 * @returns {{data: Object, id: number}} The rhino, and the new record's number.
 */
function addDnaSample(who, body) {
    const rhino = mustFind(body.rhino_id);
    const date = optDate(body.date, t('field.date'));
    need(date, 'err.needDate');
    const row = {
        rhino_id: rhino.id,
        date,
        kind: oneOf(body.kind || 'other', DNA_KINDS, 'err.badDnaKind'),
        sample_number: str(body.sample_number, 80),
        lab: str(body.lab, 200),
        sent_on: optDate(body.sent_on, t('field.sentOn')),
        result: str(body.result, 500),
        notes: str(body.notes, 2000)
    };
    const id = insertRecord(who, { table: 'dna_sample', row, action: 'add DNA sample' });
    return { data: oneRhino(rhino.id), id };
}

/**
 * Clean and check a mortality sent by a person.
 *
 * @param {Object} rhino The rhino row.
 * @param {Object} body What was sent.
 * @returns {Object} Columns of the mortality table.
 */
function cleanMortality(rhino, body) {
    const presumed = bool(body.presumed);
    const dateOfDeath = optDate(body.date_of_death, t('field.dateOfDeath'));
    need(dateOfDeath, presumed ? 'err.needPresumedDate' : 'err.needDeathDate');
    if (rhino.dob) {
        need(dateOfDeath >= rhino.dob, 'err.deathBeforeBirth');
    }
    need(dateOfDeath <= today(), 'err.deathInFuture');
    const horns = body.horns_recovered;
    return {
        presumed,
        date_found: optDate(body.date_found, t('field.dateFound')),
        date_of_death: dateOfDeath,
        date_precision: oneOf(body.date_precision || 'day', PRECISIONS, 'err.badPrecision'),
        cause: str(body.cause),
        cause_category: oneOf(
            body.cause_category || (presumed ? 'unknown' : 'pending'),
            CAUSES,
            'err.badCause'
        ),
        pm_conducted: bool(body.pm_conducted),
        pm_by: str(body.pm_by, 120),
        lat: num(body.lat),
        lon: num(body.lon),
        area: str(body.area, 120),
        horns_recovered: isMissing(horns) || horns === '' ? null : bool(horns),
        horn_details: str(body.horn_details, 1000),
        case_number: str(body.case_number, 60),
        notes: str(body.notes, 4000)
    };
}

/**
 * Record a mortality or a presumed death. The rhino leaves the population, its code is
 * closed and switched off in ER, and a mortality report is made in ER when a form is set.
 * Recording again for a presumed-dead rhino replaces the presumed record (a confirmed death).
 *
 * @param {Object} who The signed-in person.
 * @param {Object} body rhino_id and the mortality's details.
 * @returns {Promise<{data: Object, warnings: string[]}>} The rhino after the change.
 */
async function recordMortality(who, body) {
    const rhino = mustFind(body.rhino_id);
    const allowed = rhino.status === STATUS.ALIVE || rhino.status === STATUS.PRESUMED_DEAD;
    need(allowed, 'err.alreadyGone', { name: rhino.name, status: t('status.' + rhino.status) });
    const row = cleanMortality(rhino, body);
    const old = codes.currentCode(rhino.id);
    db().tx(() => {
        const prior = db().get('SELECT * FROM mortality WHERE rhino_id = ?', rhino.id);
        if (prior) {
            db().run('DELETE FROM mortality WHERE rhino_id = ?', rhino.id);
        }
        const cols = Object.keys(row);
        db().run(
            'INSERT INTO mortality (rhino_id, ' +
                cols.join(',') +
                ') VALUES (?, ' +
                cols.map(() => '?').join(',') +
                ')',
            rhino.id,
            ...cols.map(col => row[col])
        );
        const status = row.presumed ? STATUS.PRESUMED_DEAD : STATUS.DEAD;
        db().run(
            'UPDATE rhino SET status = ?, in_care = 0, updated_at = ? WHERE id = ?',
            status,
            nowText(),
            rhino.id
        );
        if (old) {
            codes.closeCode(old.id, row.date_of_death);
        }
        db().audit({
            who,
            action: row.presumed ? 'record presumed death' : 'record mortality',
            entity: 'rhino',
            entityId: rhino.id,
            before: { status: rhino.status, mortality: prior || null },
            after: row,
            reason: str(body.reason)
        });
    });
    const ops = old && rhino.status === STATUS.ALIVE ? [{ op: erlist.OP.OFF, code: old.code }] : [];
    const warnings = erlist.warningsFrom(await erlist.applyOps(who, ops));
    if (body.er_report !== false) {
        warnings.push(...(await reportMortalityToEr(who, { rhino, row, code: old })));
    }
    return { data: oneRhino(rhino.id), warnings: warnings.filter(Boolean) };
}

/**
 * Make the mortality report in ER, when a mortality form is set.
 *
 * @param {Object} who The signed-in person.
 * @param {{rhino: Object, row: Object, code: (Object|null)}} death What to report.
 * @returns {Promise<string[]>} Warnings.
 */
async function reportMortalityToEr(who, death) {
    const type = cfg('RHINO_MORTALITY_EVENT_TYPE');
    if (!type) {
        return [t('warn.noMortalityForm')];
    }
    const { rhino, row, code } = death;
    const offset = Number(cfg('TZ_OFFSET_HOURS'));
    const zone = (offset >= 0 ? '+' : '-') + String(Math.abs(offset)).padStart(2, '0') + ':00';
    const event = {
        event_type: type,
        time: (row.date_found || row.date_of_death) + 'T08:00:00' + zone,
        priority: 300,
        state: 'active',
        title: t(row.presumed ? 'report.presumedTitle' : 'report.mortalityTitle', {
            name: rhino.name,
            code: code ? code.code : '-'
        }),
        event_details: {
            rhino_name: rhino.name,
            rhino_id: code ? code.code : '',
            cause: row.cause || '',
            cause_category: row.cause_category,
            date_of_death: row.date_of_death,
            presumed: row.presumed === 1
        }
    };
    if (row.lat !== null && row.lon !== null) {
        event.location = { latitude: row.lat, longitude: row.lon };
    }
    try {
        const made = (await erFor(who).createEvent(event)) || {};
        db().tx(() => {
            db().run(
                'UPDATE mortality SET er_event_id = ?, er_serial = ? WHERE rhino_id = ?',
                made.id || null,
                made.serial_number || null,
                rhino.id
            );
            erlist.record({
                who,
                action: 'mortality report',
                target: rhino.name,
                ok: true,
                detail: made.serial_number
            });
        });
        return [];
    } catch (err) {
        db().tx(() =>
            erlist.record({
                who,
                action: 'mortality report',
                target: rhino.name,
                ok: false,
                detail: err.message
            })
        );
        return [t('warn.mortalityReportRefused', { reason: err.message })];
    }
}

/**
 * Record that a rhino left the reserve alive.
 *
 * @param {Object} who The signed-in person.
 * @param {Object} body rhino_id, date, kind, destination, permit, notes.
 * @returns {Promise<{data: Object, warnings: string[]}>} The rhino after the change.
 */
async function recordRemoval(who, body) {
    const rhino = mustFind(body.rhino_id);
    mustBeAlive(rhino);
    const date = optDate(body.date, t('field.date'));
    need(date, 'err.needDate');
    const kind = oneOf(body.kind || 'translocation', REMOVAL_KINDS, 'err.badRemovalKind');
    const old = codes.currentCode(rhino.id);
    db().tx(() => {
        db().run(
            'INSERT INTO removal (rhino_id, date, kind, destination, permit, notes) ' +
                'VALUES (?, ?, ?, ?, ?, ?)',
            rhino.id,
            date,
            kind,
            str(body.destination, 200),
            str(body.permit, 100),
            str(body.notes, 2000)
        );
        db().run(
            "UPDATE rhino SET status = 'removed', in_care = 0, updated_at = ? WHERE id = ?",
            nowText(),
            rhino.id
        );
        if (old) {
            codes.closeCode(old.id, date);
        }
        db().audit({
            who,
            action: 'record removal',
            entity: 'rhino',
            entityId: rhino.id,
            before: { status: rhino.status },
            after: { kind, date, destination: body.destination },
            reason: str(body.reason)
        });
    });
    const ops = old ? [{ op: erlist.OP.OFF, code: old.code }] : [];
    return {
        data: oneRhino(rhino.id),
        warnings: erlist.warningsFrom(await erlist.applyOps(who, ops))
    };
}

/**
 * Bring back a rhino recorded as dead, presumed dead or removed that is in fact here.
 * Its last code comes back into use.
 *
 * @param {Object} who The signed-in person.
 * @param {{rhino_id: number, reason: string}} body The request.
 * @returns {Promise<{data: Object, warnings: string[]}>} The rhino after the change.
 */
async function reinstate(who, body) {
    const rhino = mustFind(body.rhino_id);
    need(rhino.status !== STATUS.ALIVE, 'err.alreadyAlive', { name: rhino.name });
    const reason = str(body.reason);
    need(reason, 'err.needReinstateReason');
    const last = db().get(
        "SELECT * FROM rhino_code WHERE rhino_id = ? AND kind IN ('notch','calf') " +
            'ORDER BY (valid_to IS NULL) DESC, valid_to DESC, id DESC LIMIT 1',
        rhino.id
    );
    db().tx(() => {
        const mortality = db().get('SELECT * FROM mortality WHERE rhino_id = ?', rhino.id);
        if (mortality) {
            db().run('DELETE FROM mortality WHERE rhino_id = ?', rhino.id);
        }
        db().run(
            "UPDATE rhino SET status = 'alive', updated_at = ? WHERE id = ?",
            nowText(),
            rhino.id
        );
        if (last) {
            db().run('UPDATE rhino_code SET valid_to = NULL WHERE id = ?', last.id);
        }
        db().audit({
            who,
            action: 'reinstate as alive',
            entity: 'rhino',
            entityId: rhino.id,
            before: { status: rhino.status, mortality: mortality || null },
            after: { status: STATUS.ALIVE },
            reason
        });
    });
    const ops = last
        ? [{ op: erlist.OP.ADD, code: last.code, label: codes.erLabel(last.code, rhino.name) }]
        : [];
    return {
        data: oneRhino(rhino.id),
        warnings: erlist.warningsFrom(await erlist.applyOps(who, ops))
    };
}

/**
 * Give a rhino a different code by hand, e.g. to correct a calf code's year.
 *
 * @param {Object} who The signed-in person.
 * @param {{rhino_id: number, code: string, kind: string, reason: string}} body The change.
 * @returns {Promise<{data: Object, warnings: string[]}>} The rhino after the change.
 */
async function changeCode(who, body) {
    const rhino = mustFind(body.rhino_id);
    mustBeAlive(rhino);
    const code = str(body.code, 30);
    need(code && codes.CODE_PATTERN.test(code), 'err.badCode');
    const kind = body.kind === codes.KIND.NOTCH ? codes.KIND.NOTCH : codes.KIND.CALF;
    const reason = str(body.reason);
    need(reason, 'err.needReason');
    need(codes.codeFree(code), 'err.codeTaken', { code });
    const old = codes.currentCode(rhino.id);
    db().tx(() => {
        if (old) {
            codes.closeCode(old.id, today());
        }
        codes.addCode({
            rhinoId: rhino.id,
            code,
            kind,
            from: today(),
            label: codes.erLabel(code, rhino.name),
            note: t('label.changedByHand')
        });
        db().audit({
            who,
            action: 'change code',
            entity: 'rhino',
            entityId: rhino.id,
            before: old ? { code: old.code } : null,
            after: { code, kind },
            reason
        });
    });
    return {
        data: oneRhino(rhino.id),
        warnings: await swapCodesInEr(who, { rhino, newCode: code, oldCode: old })
    };
}

/**
 * Delete a record entered by mistake. A rhino with sightings or offspring is never deleted.
 * The change log keeps a full copy of what was deleted.
 *
 * @param {Object} who The signed-in person.
 * @param {{entity: string, id: number, confirm: *, reason: string}} body The request; `confirm`
 *     must repeat the record's number.
 * @returns {{data: Object, warnings: string[]}} What was deleted.
 */
function deleteRecord(who, body) {
    const table = Object.prototype.hasOwnProperty.call(DELETABLE, body.entity)
        ? DELETABLE[body.entity]
        : null;
    need(table, 'err.cannotDeleteKind');
    const id = Number(body.id);
    const row = db().get('SELECT * FROM ' + table + ' WHERE id = ?', id);
    need(row, 'err.noRecord');
    need(String(body.confirm) === String(id), 'err.confirmDelete');
    const reason = str(body.reason);
    need(reason, 'err.needDeleteReason');
    if (table === 'rhino') {
        checkRhinoHasNoHistory(row);
    }
    if (table === 'rhino_code') {
        need(row.kind === codes.KIND.LEGACY || row.valid_to, 'err.codeInUse');
    }
    const copy = table === 'rhino' ? fullRecord(row) : row;
    db().tx(() => {
        db().run('DELETE FROM ' + table + ' WHERE id = ?', id);
        db().audit({
            who,
            action: 'delete ' + body.entity,
            entity: body.entity,
            entityId: id,
            before: copy,
            reason
        });
    });
    const codeWasInUse = table === 'rhino' && copy.codes.some(c => !c.valid_to);
    return {
        data: { deleted: body.entity, id },
        warnings: codeWasInUse ? [t('warn.deletedCodeInEr')] : []
    };
}

/**
 * Refuse to delete a rhino that has sightings or offspring.
 *
 * @param {Object} rhino The rhino row.
 * @returns {void}
 */
function checkRhinoHasNoHistory(rhino) {
    const links = db().get(
        'SELECT (SELECT COUNT(*) FROM sighting_rhino WHERE rhino_id = ?) AS sightings, ' +
            '(SELECT COUNT(*) FROM rhino WHERE mother_id = ? OR sire_id = ?) AS offspring',
        rhino.id,
        rhino.id,
        rhino.id
    );
    need(links.sightings === 0 && links.offspring === 0, 'err.hasHistory', {
        name: rhino.name,
        sightings: links.sightings,
        offspring: links.offspring
    });
}

/**
 * Everything kept about a rhino, for the change log before deleting it.
 *
 * @param {Object} rhino The rhino row.
 * @returns {Object} The rhino and its codes, immobilisations, notching, removals and mortality.
 */
function fullRecord(rhino) {
    const id = rhino.id;
    return {
        rhino,
        codes: db().all('SELECT * FROM rhino_code WHERE rhino_id = ?', id),
        immobilisations: db().all('SELECT * FROM immobilisation WHERE rhino_id = ?', id),
        notching: db().all('SELECT * FROM notching WHERE rhino_id = ?', id),
        removals: db().all('SELECT * FROM removal WHERE rhino_id = ?', id),
        introductions: db().all('SELECT * FROM introduction WHERE rhino_id = ?', id),
        dna_samples: db().all('SELECT * FROM dna_sample WHERE rhino_id = ?', id),
        mortality: db().get('SELECT * FROM mortality WHERE rhino_id = ?', id) || null
    };
}

module.exports = {
    STATUS,
    list,
    summary,
    oneRhino,
    family,
    addRhino,
    updateRhino,
    notchRhino,
    addImmobilisation,
    addIntroduction,
    addDnaSample,
    DNA_KINDS,
    recordMortality,
    recordRemoval,
    reinstate,
    changeCode,
    deleteRecord
};
