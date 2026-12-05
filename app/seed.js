'use strict';
/**
 * Rhino Manager: loading the first register from a seed file.
 *
 * A seed file is plain JSON made by a reserve's own conversion tool (at LL:
 * tools/build_seed_ll.py). It holds the rhinos, their codes, known mortalities and the raw
 * EarthRanger reports. The reports go through storeEvent(), exactly as later fetches do.
 * A seed is not encrypted: delete it after importing.
 *
 * @module seed
 */
const fs = require('fs');
const path = require('path');
const { db } = require('./context.js');
const { need } = require('./check.js');
const { toErForm } = require('./codes.js');
const { storeEvent, rhinosIn, localTime } = require('./sightings.js');
const { nowText } = require('./db.js');

/**
 * Read a seed file.
 *
 * @param {string} file The seed file.
 * @returns {Object} The seed.
 */
function readSeed(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Load a seed into an empty register.
 *
 * @param {Object} seed The seed (from readSeed, or uploaded on the setup page).
 * @param {{user: string, name: string}} who Who ran the import.
 * @param {string} fileName The seed's file name, for the change log.
 * @returns {{rhinos: number, sightings: number, review: number}} Counts.
 */
function importSeed(seed, who, fileName) {
    need(seed && Array.isArray(seed.rhinos) && Array.isArray(seed.codes), 'err.notASeed');
    need(!db().get('SELECT 1 FROM rhino'), 'err.notEmpty');
    const counts = { events: 0, linked: 0, review: 0 };
    db().tx(() => {
        const ids = insertRhinos(seed.rhinos);
        insertCodes(seed.codes, ids);
        insertMortalities(seed.mortalities || [], ids);
        insertEvents(seed, counts);
        if (seed.last_sync_from) {
            db().setMeta('last_sync_from', seed.last_sync_from);
        }
        db().audit({
            who,
            action: 'import first register',
            after: {
                file: path.basename(String(fileName)),
                rhinos: seed.rhinos.length,
                codes: seed.codes.length,
                er_reports: counts.events,
                rhinos_linked: counts.linked,
                to_review: counts.review
            },
            reason: seed.note || null
        });
    });
    // a first register written before 1.4.3 holds calf IDs with dashes
    toErForm();
    return {
        rhinos: seed.rhinos.length,
        sightings: db().get('SELECT COUNT(*) AS n FROM sighting').n,
        review: db().get('SELECT COUNT(*) AS n FROM sighting_review').n
    };
}

/**
 * Insert the rhinos, then link each to its mother.
 *
 * @param {Object[]} rhinos Seed rhinos.
 * @returns {Object<string, number>} Register number by name.
 */
function insertRhinos(rhinos) {
    const ids = {};
    const now = nowText();
    rhinos.forEach(r => {
        const made = db().run(
            'INSERT INTO rhino (name, species, sex, dob, dob_precision, dob_text, ' +
                'mother_external, origin, ' +
                'origin_text, status, orphan, in_care, notes, created_at, updated_at) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            r.name,
            r.species || 'white',
            r.sex,
            r.dob || null,
            r.dob_precision || 'day',
            r.dob_text || null,
            r.mother_external || null,
            r.origin || 'unknown',
            r.origin_text || null,
            r.status || 'alive',
            r.orphan ? 1 : 0,
            r.in_care ? 1 : 0,
            r.notes || null,
            now,
            now
        );
        ids[r.name] = Number(made.lastInsertRowid);
    });
    rhinos
        .filter(r => r.mother)
        .forEach(r => {
            need(ids[r.mother], 'err.seedMother', { mother: r.mother, name: r.name });
            db().run('UPDATE rhino SET mother_id = ? WHERE id = ?', ids[r.mother], ids[r.name]);
        });
    return ids;
}

/**
 * Insert the codes.
 *
 * @param {Object[]} codes Seed codes.
 * @param {Object<string, number>} ids Register number by name.
 * @returns {void}
 */
function insertCodes(codes, ids) {
    codes.forEach(c => {
        need(ids[c.rhino], 'err.seedCode', { code: c.code, name: c.rhino });
        db().run(
            'INSERT INTO rhino_code (rhino_id, code, kind, valid_from, valid_to, er_label, note) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?)',
            ids[c.rhino],
            c.code,
            c.kind,
            c.valid_from || null,
            c.valid_to || null,
            c.er_label || null,
            c.note || null
        );
    });
}

/**
 * Insert the known mortalities.
 *
 * @param {Object[]} mortalities Seed mortalities.
 * @param {Object<string, number>} ids Register number by name.
 * @returns {void}
 */
function insertMortalities(mortalities, ids) {
    mortalities.forEach(m => {
        db().run(
            'INSERT INTO mortality (rhino_id, presumed, date_of_death, date_precision, ' +
                'cause, cause_category, notes) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?)',
            ids[m.rhino],
            m.presumed ? 1 : 0,
            m.date_of_death,
            m.date_precision || 'day',
            m.cause || null,
            m.cause_category || null,
            m.notes || null
        );
    });
}

/**
 * Store the seed's ER reports; reports on the skip list go straight to review with the
 * reason given.
 *
 * @param {Object} seed The seed.
 * @param {Object} counts Counts, added to.
 * @returns {void}
 */
function insertEvents(seed, counts) {
    const skips = new Map((seed.skip || []).map(s => [Number(s.er_serial), s.reason]));
    (seed.events || []).forEach(event => {
        const serial = Number(event.serial_number);
        if (skips.has(serial)) {
            reviewSkipped(event, skips.get(serial));
            return;
        }
        const result = storeEvent(event, event.event_type);
        counts.events += 1;
        counts.linked += result.linked;
        counts.review += result.review;
    });
}

/**
 * Put a skipped report on the review list.
 *
 * @param {Object} event The ER event.
 * @param {string} reason Why it was skipped.
 * @returns {void}
 */
function reviewSkipped(event, reason) {
    const where = event.location || {};
    const details = event.event_details || {};
    db().run(
        'INSERT OR IGNORE INTO sighting_review (er_serial, er_id, time, lat, lon, location, ' +
            'code_seen, reason, reported_by) ' +
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        event.serial_number,
        event.id,
        localTime(event.time),
        where.latitude === undefined ? null : where.latitude,
        where.longitude === undefined ? null : where.longitude,
        details.rhinosightingrep_areaname || null,
        rhinosIn(event)
            .map(r => r.code)
            .join(' '),
        reason,
        (event.reported_by && event.reported_by.name) || null
    );
}

module.exports = { importSeed, readSeed };
