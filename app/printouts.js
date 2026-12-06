'use strict';
/**
 * Rhino Manager: the data behind the printouts.
 *
 * Three printouts are made on the Printouts page from what this module returns: an
 * identikit (one page per rhino), the notch sheet (every living rhino's ears on a few
 * pages) and the population summary for a year. Nothing here changes the register.
 *
 * @module printouts
 */
const { cfg, db } = require('./context.js');
const { need } = require('./check.js');
const register = require('./register.js');
const ears = require('./ears.js');
const { today } = require('./db.js');

const KINDS = ['identikits', 'notch_sheet', 'population'];
const MAX_IDENTIKITS = 200;
const SEEN_RECENTLY_DAYS = 30;
const YEAR_FORM = /^\d{4}$/;

/**
 * The newest photo of each rhino to print: a photo of the whole rhino, else an ear photo.
 *
 * @returns {Object<number, number>} Photo number by rhino number.
 */
function photoByRhino() {
    const found = {};
    const kind = {};
    db()
        .all(
            'SELECT id, rhino_id, side FROM ear_photo WHERE hidden = 0 ' +
                'ORDER BY COALESCE(taken_on, added_at) DESC, id DESC'
        )
        .forEach(p => {
            if (!found[p.rhino_id] || (kind[p.rhino_id] !== 'portrait' && p.side === 'portrait')) {
                found[p.rhino_id] = p.id;
                kind[p.rhino_id] = p.side;
            }
        });
    return found;
}

/**
 * Everything one identikit shows.
 *
 * @param {number} id The rhino.
 * @param {Object<number, number>} photos Photo number by rhino number.
 * @returns {Object} The rhino's details, ears and photo.
 */
function identikit(id, photos) {
    const r = register.oneRhino(id);
    return {
        id: r.id,
        name: r.name,
        sex: r.sex,
        status: r.status,
        dob: r.dob,
        dob_precision: r.dob_precision,
        dob_text: r.dob_text,
        age_class: r.age_class,
        age_years: r.age_years,
        code: r.code,
        mother: r.mother_name || r.mother_external || null,
        father: r.sire_name || null,
        origin: r.origin,
        origin_text: r.origin_text,
        orphan: r.orphan === 1,
        in_care: r.in_care === 1,
        calves: r.calves.map(c => ({ name: c.name, sex: c.sex, dob: c.dob, status: c.status })),
        introduction: r.introductions.length ? r.introductions[r.introductions.length - 1] : null,
        dna: r.dna_samples.map(d => ({ date: d.date, sample_number: d.sample_number })),
        last_seen: r.last_seen,
        sightings: r.sightings,
        last_notched: r.notching.length ? r.notching[r.notching.length - 1].date : null,
        photo_id: photos[r.id] || null,
        ears: ears.marksToPrint(r.id),
        notes: r.notes
    };
}

/**
 * Identikits for the rhinos asked for, or for every living rhino.
 *
 * @param {{ids: (number[]|undefined)}} body The rhinos.
 * @returns {Object[]} The identikits, by name.
 */
function identikits(body) {
    const photos = photoByRhino();
    let ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(n => n > 0) : [];
    if (ids.length === 0) {
        ids = register.list({}).map(r => r.id);
    }
    need(ids.length <= MAX_IDENTIKITS, 'err.tooManyIdentikits', { max: MAX_IDENTIKITS });
    return ids.map(id => identikit(id, photos)).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The notch sheet: every living rhino with its notch number and ears.
 *
 * @returns {Object[]} The rhinos, by notch number then name.
 */
function notchSheet() {
    return register
        .list({})
        .map(r => ({
            id: r.id,
            name: r.name,
            sex: r.sex,
            age_class: r.age_class,
            code: r.code,
            mother: r.mother_name || r.mother_external || null,
            ears: ears.marksToPrint(r.id)
        }))
        .sort((a, b) => {
            const na = Number(a.ears.number) || Infinity;
            const nb = Number(b.ears.number) || Infinity;
            return na - nb || a.name.localeCompare(b.name);
        });
}

/**
 * The population summary: the population now and what happened during a year.
 *
 * @param {{year: (string|undefined)}} body The year; this year when left out.
 * @returns {Object} The summary.
 */
function population(body) {
    const year = YEAR_FORM.test(String(body.year || '')) ? String(body.year) : today().slice(0, 4);
    const now = register.summary();
    const alive = register.list({});
    const recent = alive.filter(r => {
        if (!r.last_seen) {
            return false;
        }
        const days = (Date.parse(today()) - Date.parse(r.last_seen.slice(0, 10))) / 86400000;
        return days <= SEEN_RECENTLY_DAYS;
    }).length;
    const like = year + '%';
    return {
        year,
        date: today(),
        reserve: cfg('RESERVE_NAME') || '',
        population: now.population,
        by_sex: now.by_sex,
        by_class: now.by_class,
        orphans_in_care: now.orphans_in_care,
        seen_recently: recent,
        seen_recently_days: SEEN_RECENTLY_DAYS,
        not_seen: now.not_seen,
        births: db().all(
            'SELECT r.name, r.sex, r.dob, r.dob_precision, r.status, ' +
                'COALESCE(m.name, r.mother_external) AS mother FROM rhino r ' +
                "LEFT JOIN rhino m ON m.id = r.mother_id WHERE r.origin <> 'introduced' AND " +
                'r.dob LIKE ? ORDER BY r.dob',
            like
        ),
        deaths: db().all(
            'SELECT r.name, r.sex, d.date_of_death, d.cause_category, d.presumed ' +
                'FROM mortality d JOIN rhino r ON r.id = d.rhino_id ' +
                'WHERE d.date_of_death LIKE ? ORDER BY d.date_of_death',
            like
        ),
        introductions: db().all(
            'SELECT r.name, r.sex, i.date, i.source FROM introduction i ' +
                'JOIN rhino r ON r.id = i.rhino_id WHERE i.date LIKE ? ORDER BY i.date',
            like
        ),
        removals: db().all(
            'SELECT r.name, r.sex, x.date, x.kind, x.destination FROM removal x ' +
                'JOIN rhino r ON r.id = x.rhino_id WHERE x.date LIKE ? ORDER BY x.date',
            like
        ),
        sightings: db().get('SELECT COUNT(*) AS n FROM sighting WHERE time LIKE ?', like).n
    };
}

/**
 * One printout's data.
 *
 * @param {{kind: string, ids: (number[]|undefined), year: (string|undefined)}} body What to
 *     print.
 * @returns {{data: Object}} The data, with the reserve's name and today's date.
 */
function printout(body) {
    need(KINDS.indexOf(body.kind) >= 0, 'err.badPrintout');
    const made = { kind: body.kind, date: today(), reserve: cfg('RESERVE_NAME') || '' };
    if (body.kind === 'identikits') {
        made.rhinos = identikits(body);
    } else if (body.kind === 'notch_sheet') {
        made.rhinos = notchSheet();
    } else {
        made.summary = population(body);
    }
    return { data: made };
}

module.exports = { printout, KINDS };
