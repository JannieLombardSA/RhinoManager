'use strict';
/**
 * Rhino Manager: statistics from the register.
 *
 * Counts only; nothing here estimates or models. Every figure can be traced to rows in the
 * register: sightings accepted, reports held for review, and the people who recorded them.
 *
 * @module stats
 */
const { db } = require('./context.js');
const { need, isDate } = require('./check.js');
const { KIND } = require('./sightings.js');

const MAX_ROWS = 500;

const HOURS_PER_DAY = 24;
const MAX_PLACES = 12;

/**
 * The period asked for, as SQL conditions on a time column.
 *
 * @param {Object} query from and to, yyyy-mm-dd, both optional.
 * @param {string} column The time column.
 * @returns {{sql: string, args: string[]}} Conditions (starting with AND) and their values.
 */
function period(query, column) {
    const parts = [];
    const args = [];
    if (query.from) {
        need(isDate(query.from), 'err.badDate', { what: 'from' });
        parts.push(' AND ' + column + ' >= ?');
        args.push(query.from);
    }
    if (query.to) {
        need(isDate(query.to), 'err.badDate', { what: 'to' });
        parts.push(' AND ' + column + ' < ?');
        args.push(query.to + ' 99');
    }
    return { sql: parts.join(''), args };
}

/**
 * Per observer: reports accepted, rhinos recorded in them, reports held and why, and the
 * times they were named as also present.
 *
 * @param {Object} query The period.
 * @returns {Object[]} One row per person, busiest first.
 */
function byObserver(query) {
    const seen = period(query, 's.time');
    const held = period(query, 'time');
    const people = new Map();
    const person = name => {
        const key = name || '';
        if (!people.has(key)) {
            people.set(key, {
                name: key,
                reports: 0,
                rhinos: 0,
                held: 0,
                present: 0,
                last: null,
                kinds: {}
            });
        }
        return people.get(key);
    };
    db()
        .all(
            'SELECT s.reported_by AS name, COUNT(DISTINCT s.id) AS reports, ' +
                'COUNT(sr.rhino_id) AS rhinos, ' +
                'MAX(s.time) AS last FROM sighting s ' +
                'LEFT JOIN sighting_rhino sr ON sr.sighting_id = s.id ' +
                'WHERE 1 = 1' +
                seen.sql +
                ' GROUP BY s.reported_by',
            ...seen.args
        )
        .forEach(row =>
            Object.assign(person(row.name), {
                reports: row.reports,
                rhinos: row.rhinos,
                last: row.last
            })
        );
    db()
        .all(
            'SELECT reported_by AS name, er_serial, GROUP_CONCAT(kinds) AS kinds, ' +
                'MAX(time) AS last ' +
                "FROM sighting_review WHERE state = 'open'" +
                held.sql +
                ' GROUP BY reported_by, er_serial',
            ...held.args
        )
        .forEach(row => {
            const p = person(row.name);
            p.held += 1;
            p.last = !p.last || row.last > p.last ? row.last : p.last;
            new Set(
                String(row.kinds || '')
                    .split(',')
                    .filter(Boolean)
            ).forEach(kind => {
                p.kinds[kind] = (p.kinds[kind] || 0) + 1;
            });
        });
    db()
        .all(
            'SELECT o.name, COUNT(*) AS n FROM sighting_observer o ' +
                'JOIN sighting s ON s.id = o.sighting_id ' +
                'WHERE 1 = 1' +
                seen.sql +
                ' GROUP BY o.name',
            ...seen.args
        )
        .forEach(row => {
            person(row.name).present = row.n;
        });
    return Array.from(people.values())
        .map(p =>
            Object.assign(p, {
                held_share: p.reports + p.held > 0 ? p.held / (p.reports + p.held) : 0
            })
        )
        .sort((a, b) => b.reports + b.held - (a.reports + a.held))
        .slice(0, MAX_ROWS);
}

/**
 * Sightings accepted and reports held, per month.
 *
 * @param {Object} query The period.
 * @returns {Object[]} { month, sightings, rhinos, held }, oldest first.
 */
function byMonth(query) {
    const seen = period(query, 's.time');
    const held = period(query, 'time');
    const months = new Map();
    const month = key => {
        if (!months.has(key)) {
            months.set(key, { month: key, sightings: 0, rhinos: 0, held: 0 });
        }
        return months.get(key);
    };
    db()
        .all(
            'SELECT substr(s.time, 1, 7) AS month, COUNT(DISTINCT s.id) AS sightings, ' +
                'COUNT(sr.rhino_id) AS rhinos FROM sighting s ' +
                'LEFT JOIN sighting_rhino sr ON sr.sighting_id = s.id WHERE 1 = 1' +
                seen.sql +
                ' GROUP BY month',
            ...seen.args
        )
        .forEach(row => Object.assign(month(row.month), row));
    db()
        .all(
            'SELECT substr(time, 1, 7) AS month, COUNT(DISTINCT er_serial) AS held ' +
                "FROM sighting_review WHERE state = 'open'" +
                held.sql +
                ' GROUP BY month',
            ...held.args
        )
        .forEach(row => {
            month(row.month).held = row.held;
        });
    return Array.from(months.values()).sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Per rhino alive: sightings in the period, days on which it was seen, and its last sighting.
 *
 * @param {Object} query The period.
 * @returns {Object[]} One row per rhino, least seen first.
 */
function byRhino(query) {
    const seen = period(query, 's.time');
    return db().all(
        'SELECT r.id, r.name, COUNT(s.id) AS sightings, ' +
            'COUNT(DISTINCT substr(s.time, 1, 10)) AS days, MAX(s.time) AS last ' +
            'FROM rhino r LEFT JOIN sighting_rhino sr ON sr.rhino_id = r.id ' +
            'LEFT JOIN sighting s ON s.id = sr.sighting_id' +
            seen.sql +
            " WHERE r.status = 'alive' GROUP BY r.id ORDER BY sightings, r.name LIMIT " +
            MAX_ROWS,
        ...seen.args
    );
}

/**
 * Reports held for review, by kind of fault. A report with two faults counts under both.
 *
 * @param {Object} query The period.
 * @returns {Object[]} { kind, reports }, most common first; "other" for lines held before
 *     kinds were kept.
 */
function heldByKind(query) {
    const held = period(query, 'time');
    const counts = new Map();
    db()
        .all(
            'SELECT er_serial, GROUP_CONCAT(kinds) AS kinds FROM sighting_review ' +
                "WHERE state = 'open'" +
                held.sql +
                ' GROUP BY er_serial',
            ...held.args
        )
        .forEach(row => {
            const kinds = new Set(
                String(row.kinds || '')
                    .split(',')
                    .filter(Boolean)
            );
            (kinds.size > 0 ? Array.from(kinds) : ['other']).forEach(kind => {
                counts.set(kind, (counts.get(kind) || 0) + 1);
            });
        });
    return Array.from(counts, ([kind, reports]) => ({ kind, reports })).sort(
        (a, b) => b.reports - a.reports
    );
}

/**
 * Accepted reports by hour of the day, at the reserve's own time.
 *
 * @param {Object} query from and to.
 * @returns {number[]} Twenty-four counts, midnight first.
 */
function byHour(query) {
    const seen = period(query, 'time');
    const hours = new Array(HOURS_PER_DAY).fill(0);
    db()
        .all(
            'SELECT CAST(substr(time, 12, 2) AS INTEGER) AS hour, COUNT(*) AS n FROM sighting ' +
                'WHERE id IN (SELECT sighting_id FROM sighting_rhino)' +
                seen.sql +
                ' GROUP BY hour',
            ...seen.args
        )
        .forEach(row => {
            if (row.hour >= 0 && row.hour < HOURS_PER_DAY) {
                hours[row.hour] = row.n;
            }
        });
    return hours;
}

/**
 * The places named most often in accepted reports.
 *
 * @param {Object} query from and to.
 * @returns {{place: string, sightings: number}[]} The busiest places first.
 */
function byPlace(query) {
    const seen = period(query, 'time');
    return db().all(
        'SELECT TRIM(location) AS place, COUNT(*) AS sightings FROM sighting ' +
            "WHERE location IS NOT NULL AND TRIM(location) <> '' " +
            'AND id IN (SELECT sighting_id FROM sighting_rhino)' +
            seen.sql +
            ' GROUP BY LOWER(TRIM(location)) ORDER BY sightings DESC LIMIT ' +
            MAX_PLACES,
        ...seen.args
    );
}

/**
 * All the statistics for a period.
 *
 * @param {Object} query from and to, yyyy-mm-dd, both optional.
 * @returns {Object} Totals, and the figures by observer, month, rhino and kind of fault.
 */
function summary(query) {
    const q = query || {};
    const observers = byObserver(q);
    const months = byMonth(q);
    return {
        totals: {
            sightings: months.reduce((sum, m) => sum + m.sightings, 0),
            rhino_sightings: months.reduce((sum, m) => sum + m.rhinos, 0),
            held: months.reduce((sum, m) => sum + m.held, 0),
            observers: observers.filter(o => o.name).length
        },
        kinds: Object.values(KIND),
        observers,
        months,
        rhinos: byRhino(q),
        held: heldByKind(q),
        hours: byHour(q),
        places: byPlace(q)
    };
}

module.exports = { summary };
