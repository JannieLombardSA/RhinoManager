'use strict';
/**
 * Rhino Manager: the layout of the register, for the Database page.
 *
 * Lists every table with its columns, keys and links to other tables, and how many rows
 * it holds, but never the rows themselves. The explanation of each column comes from the
 * comments in the register's definition (SCHEMA in db.js); the explanation of each table
 * from the language file. Links are of two kinds: those the database enforces (foreign
 * keys), and those Rhino Manager keeps by matching values, listed in VALUE_LINKS.
 *
 * @module layout
 */
const { db } = require('./context.js');
const { SCHEMA, TABLES } = require('./db.js');

/** Where each table belongs on the page. */
const GROUPS = {
    rhinos: ['rhino', 'rhino_code', 'mortality', 'removal', 'introduction'],
    fieldwork: ['immobilisation', 'notching', 'dehorning', 'dna_sample', 'ear_photo', 'ear_sketch'],
    sightings: [
        'sighting',
        'sighting_rhino',
        'sighting_observer',
        'sighting_review',
        'report_quality'
    ],
    alerts: ['alert_rule', 'alert_event', 'alert_recipient', 'alert_seen'],
    people: ['person', 'signin_log', 'team', 'team_member', 'known_user'],
    system: ['meta', 'audit', 'er_change']
};

/** Links kept by matching values; the database does not enforce them. */
const VALUE_LINKS = [
    { from: 'sighting_review', column: 'er_serial', to: 'sighting', toColumn: 'er_serial' },
    { from: 'report_quality', column: 'er_serial', to: 'sighting', toColumn: 'er_serial' },
    { from: 'alert_event', column: 'rule_id', to: 'alert_rule', toColumn: 'id' },
    { from: 'alert_event', column: 'rhino_id', to: 'rhino', toColumn: 'id' },
    { from: 'alert_seen', column: 'event_id', to: 'alert_event', toColumn: 'id' },
    { from: 'alert_seen', column: 'username', to: 'person', toColumn: 'username' },
    { from: 'alert_recipient', column: 'username', to: 'person', toColumn: 'username' },
    { from: 'team_member', column: 'username', to: 'person', toColumn: 'username' },
    { from: 'signin_log', column: 'username', to: 'person', toColumn: 'username' },
    { from: 'known_user', column: 'username', to: 'person', toColumn: 'username' },
    { from: 'ear_sketch', column: 'photo_id', to: 'ear_photo', toColumn: 'id' },
    { from: 'er_change', column: 'target', to: 'rhino_code', toColumn: 'code' }
];

/**
 * The comments in the register's definition: for each table, the comment above it and the
 * comment above each column.
 *
 * @returns {Object<string, {about: string, columns: Object<string, string>}>} By table.
 */
function comments() {
    const out = {};
    let pending = [];
    let table = null;
    SCHEMA.split('\n').forEach(raw => {
        const line = raw.trim();
        if (line.startsWith('--')) {
            pending.push(line.replace(/^--\s?/, ''));
            return;
        }
        const start = line.match(/^CREATE TABLE (\w+)/);
        if (start) {
            table = start[1];
            out[table] = { about: pending.join(' '), columns: {} };
        } else if (table && /^\);?$/.test(line)) {
            table = null;
        } else if (table) {
            const column = line.match(/^(\w+)\s/);
            if (
                column &&
                pending.length > 0 &&
                !/^(UNIQUE|CHECK|PRIMARY|FOREIGN)$/.test(column[1])
            ) {
                out[table].columns[column[1]] = pending.join(' ');
            }
        }
        pending = [];
    });
    return out;
}

/**
 * The group a table belongs to.
 *
 * @param {string} table The table.
 * @returns {string} The group.
 */
function groupOf(table) {
    return Object.keys(GROUPS).find(g => GROUPS[g].indexOf(table) >= 0) || 'system';
}

/**
 * The layout of the register.
 *
 * @returns {{data: {groups: string[], tables: Object[], links: Object[]}}} The layout.
 */
function layout() {
    const notes = comments();
    const links = [];
    const tables = TABLES.map(name => {
        const columns = db()
            .db.prepare('PRAGMA table_info(' + name + ')')
            .all();
        const keys = db()
            .db.prepare('PRAGMA foreign_key_list(' + name + ')')
            .all();
        const unique = new Set();
        db()
            .db.prepare('PRAGMA index_list(' + name + ')')
            .all()
            .filter(index => index.unique)
            .forEach(index => {
                const cols = db()
                    .db.prepare('PRAGMA index_info(' + index.name + ')')
                    .all();
                if (cols.length === 1) {
                    unique.add(cols[0].name);
                }
            });
        keys.forEach(key => {
            links.push({
                from: name,
                column: key.from,
                to: key.table,
                toColumn: key.to || 'id',
                enforced: true
            });
        });
        const note = notes[name] || { about: '', columns: {} };
        return {
            name,
            group: groupOf(name),
            note: note.about,
            rows: db().get('SELECT COUNT(*) AS n FROM ' + name).n,
            columns: columns.map(c => ({
                name: c.name,
                type: c.type || 'ANY',
                required: c.notnull === 1 || c.pk === 1,
                key: c.pk === 1,
                unique: unique.has(c.name),
                default: c.dflt_value,
                note: note.columns[c.name] || ''
            }))
        };
    });
    VALUE_LINKS.forEach(link => links.push(Object.assign({ enforced: false }, link)));
    return { data: { groups: Object.keys(GROUPS), tables, links } };
}

module.exports = { layout, GROUPS, VALUE_LINKS };
