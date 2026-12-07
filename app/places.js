'use strict';
/**
 * Rhino Manager: standard place names.
 *
 * A place is a landmark (Marula pan, Kudu Hill) and a direction from it (at, north of,
 * west of …). The landmarks are kept in the register and sent to EarthRanger as a choice
 * list, with a second list of the directions, so that field staff pick a place instead of
 * typing one. A name typed in a report (in an older form, or under "other") is matched to a
 * landmark and direction through the names already sorted out; a name that has not been
 * sorted out holds the report for review until a superuser does so on the Places page.
 *
 * A sighting keeps what was typed in location_raw; location holds the standard name once
 * the place is known, so every page shows the standard name.
 *
 * @module places
 */
const { db } = require('./context.js');
const { need, str } = require('./check.js');
const { t } = require('./text.js');
const { nowText, today } = require('./db.js');

/** Directions, in the order of the dropdown. Values are what EarthRanger stores. */
const DIRECTIONS = [
    'at',
    'north',
    'north_east',
    'east',
    'south_east',
    'south',
    'south_west',
    'west',
    'north_west'
];
/** The landmark choice that means "type the place below". */
const OTHER = 'other';
/** Choice lists in EarthRanger. */
const LIST = { LANDMARK: 'rm_place', DIRECTION: 'rm_place_direction' };
/** The words a typed direction may be written with, longest first. */
const DIRECTION_WORDS = [
    ['north east', 'north_east'],
    ['north west', 'north_west'],
    ['south east', 'south_east'],
    ['south west', 'south_west'],
    ['ne', 'north_east'],
    ['nw', 'north_west'],
    ['se', 'south_east'],
    ['sw', 'south_west'],
    ['north', 'north'],
    ['south', 'south'],
    ['east', 'east'],
    ['west', 'west'],
    ['n', 'north'],
    ['s', 'south'],
    ['e', 'east'],
    ['w', 'west'],
    ['at', 'at'],
    ['near', 'at'],
    ['next to', 'at'],
    ['in', 'at']
];
/** Words that say nothing about which landmark: dropped before matching. */
const FILLER = /\b(area|side|of|the|on|by)\b/g;
const MAX_NAME = 80;
/** From this report time on, an unknown place holds a report; older reports are sorted out
 * on the Places page without being held. Set once, when the places were first prepared. */
const FROM_KEY = 'places_check_from';
/** Two landmark keys this close (letters to change) are offered as the same landmark. */
const NEAR_LETTERS = 2;
const SHORT_KEY = 6;

/**
 * A name as a key: lower case, without apostrophes or punctuation, single spaces.
 *
 * @param {string} name The name.
 * @returns {string} The key.
 */
function keyOf(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

/**
 * A landmark's name as EarthRanger takes it for the value of a choice.
 *
 * @param {string} name The landmark.
 * @returns {string} e.g. "marula_pan".
 */
function erValueOf(name) {
    return keyOf(name).replace(/ /g, '_').slice(0, 60) || 'place';
}

/**
 * The words before a landmark that give the direction, and the rest.
 *
 * @param {string} key A key from keyOf().
 * @returns {{dir: (string|null), rest: string}} The direction, and the landmark's words.
 */
function splitDirection(key) {
    const k = key.replace(/-/g, ' ');
    for (const [words, dir] of DIRECTION_WORDS) {
        const of = words + ' of ';
        if (k.startsWith(of)) {
            return { dir, rest: k.slice(of.length) };
        }
    }
    for (const [words, dir] of DIRECTION_WORDS) {
        if (words.length > 1 && k.startsWith(words + ' ')) {
            return { dir, rest: k.slice(words.length + 1) };
        }
    }
    return { dir: null, rest: k };
}

/**
 * The landmark's words without filler.
 *
 * @param {string} rest Words from splitDirection().
 * @returns {string} A key to compare landmarks by.
 */
function landmarkKey(rest) {
    return rest.replace(FILLER, ' ').trim().replace(/\s+/g, ' ');
}

/**
 * Letters to change to turn one text into another (Levenshtein).
 *
 * @param {string} a One text.
 * @param {string} b The other.
 * @returns {number} The distance.
 */
function distance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
        const row = [i];
        for (let j = 1; j <= b.length; j += 1) {
            row[j] = Math.min(
                prev[j] + 1,
                row[j - 1] + 1,
                prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        }
        prev = row;
    }
    return prev[b.length];
}

/**
 * The standard name of a place.
 *
 * @param {string} landmark The landmark's name.
 * @param {string|null} dir A direction, or null.
 * @returns {string} e.g. "West of Marula pan".
 */
function label(landmark, dir) {
    if (!dir || dir === 'at') {
        return landmark;
    }
    return t('place.dir.' + dir) + ' ' + landmark;
}

/**
 * Every landmark.
 *
 * @param {boolean} [activeOnly] Only those in use.
 * @returns {Object[]} The landmarks, by name.
 */
function landmarks(activeOnly) {
    return db().all(
        'SELECT * FROM place' + (activeOnly ? ' WHERE active = 1' : '') + ' ORDER BY name'
    );
}

/**
 * The landmark a key names, exactly or almost.
 *
 * @param {string} lkey A key from landmarkKey().
 * @param {boolean} exactOnly Only an exact match.
 * @returns {Object|null} The landmark.
 */
function landmarkFor(lkey, exactOnly) {
    if (!lkey) {
        return null;
    }
    const all = landmarks(false).map(p => ({ p, k: landmarkKey(keyOf(p.name)) }));
    const exact = all.find(x => x.k === lkey);
    if (exact || exactOnly) {
        return exact ? exact.p : null;
    }
    const allowed = lkey.length <= SHORT_KEY ? 1 : NEAR_LETTERS;
    const near = all
        .map(x => ({ p: x.p, d: distance(x.k, lkey) }))
        .filter(x => x.d <= allowed)
        .sort((a, b) => a.d - b.d);
    return near.length ? near[0].p : null;
}

/**
 * What a typed place is known as.
 *
 * @param {string} raw What was typed.
 * @returns {{state: string, place_id: (number|null), dir: (string|null), label: string}}
 *     state "known" (sorted out), "none" (sorted out as no place), "empty" or "unknown".
 */
function lookup(raw) {
    const key = keyOf(raw);
    if (!key) {
        return { state: 'empty', place_id: null, dir: null, label: '' };
    }
    const alias = db().get('SELECT * FROM place_alias WHERE key = ?', key);
    if (alias) {
        if (alias.place_id === null) {
            return { state: 'none', place_id: null, dir: null, label: str(raw, 120) };
        }
        const place = db().get('SELECT name FROM place WHERE id = ?', alias.place_id);
        return {
            state: 'known',
            place_id: alias.place_id,
            dir: alias.dir,
            label: label(place.name, alias.dir)
        };
    }
    // a name written exactly as a landmark, with or without a direction, needs no sorting out
    const split = splitDirection(key);
    const place = landmarkFor(landmarkKey(split.rest), true);
    if (place) {
        const dir = split.dir || 'at';
        return { state: 'known', place_id: place.id, dir, label: label(place.name, dir) };
    }
    return { state: 'unknown', place_id: null, dir: null, label: str(raw, 120) };
}

/**
 * The place in a report: picked from the lists, or typed.
 *
 * @param {Object} details The report's event_details.
 * @returns {{raw: (string|null), place_id: (number|null), dir: (string|null),
 *     location: (string|null), state: string}} What was recorded and what it is known as.
 */
function fromReport(details) {
    const picked = typeof details.place_landmark === 'string' ? details.place_landmark : '';
    const dirPicked =
        DIRECTIONS.indexOf(details.place_direction) >= 0 ? details.place_direction : null;
    if (picked && picked !== OTHER) {
        const place = db().get('SELECT * FROM place WHERE er_value = ?', picked);
        if (place) {
            const dir = dirPicked || 'at';
            const name = label(place.name, dir);
            return { raw: name, place_id: place.id, dir, location: name, state: 'known' };
        }
    }
    const typed = str(
        details.place_other ||
            details.rhinosightingrep_areaname ||
            details.place ||
            details.area ||
            (typeof details.location === 'string' ? details.location : ''),
        120
    );
    const found = lookup(typed);
    return {
        raw: typed,
        place_id: found.place_id,
        dir: found.dir,
        location: found.label || null,
        state: found.state
    };
}

/**
 * A suggestion for a typed name: direction and landmark, or a new landmark.
 *
 * @param {string} raw What was typed.
 * @returns {{dir: string, place_id: (number|null), new_name: (string|null)}} The suggestion.
 */
function suggest(raw) {
    const split = splitDirection(keyOf(raw));
    const place = landmarkFor(landmarkKey(split.rest), false);
    let newName = null;
    if (!place) {
        // the typed words after the direction, as written, for a new landmark
        const words = String(raw).trim().split(/\s+/);
        const skip = keyOf(raw).split(' ').length - split.rest.split(' ').length;
        newName = words.slice(Math.max(0, skip)).join(' ') || String(raw).trim();
        newName = newName.charAt(0).toUpperCase() + newName.slice(1);
    }
    return { dir: split.dir || 'at', place_id: place ? place.id : null, new_name: newName };
}

/**
 * Names typed in reports that have not been sorted out, with how often and whether they
 * hold reports.
 *
 * @returns {Object[]} The names, most used first, each with a suggestion.
 */
function unsorted() {
    const counts = new Map();
    const add = (raw, held) => {
        const key = keyOf(raw);
        if (!key) {
            return;
        }
        const entry = counts.get(key) || { key, raw, uses: 0, held: 0 };
        entry.uses += held ? 0 : 1;
        entry.held += held ? 1 : 0;
        counts.set(key, entry);
    };
    db()
        .all(
            'SELECT location_raw FROM sighting WHERE place_id IS NULL AND location_raw IS NOT NULL'
        )
        .forEach(r => add(r.location_raw, false));
    db()
        .all(
            "SELECT DISTINCT er_serial, location FROM sighting_review WHERE state = 'open' " +
                "AND (',' || kinds || ',') LIKE '%,place,%'"
        )
        .forEach(r => add(r.location, true));
    const list = Array.from(counts.values())
        .filter(e => lookup(e.raw).state === 'unknown')
        .map(e => Object.assign(e, { suggestion: suggest(e.raw) }));
    groupNewNames(list);
    return list.sort(
        (a, b) =>
            b.held - a.held ||
            b.group_uses - a.group_uses ||
            a.group.localeCompare(b.group) ||
            b.uses + b.held - (a.uses + a.held)
    );
}

/**
 * Names that need a new landmark and are spelt nearly alike are one landmark: each gets the
 * spelling used most often, and the names are listed together.
 *
 * @param {Object[]} list Names with their suggestion.
 * @returns {void}
 */
function groupNewNames(list) {
    const groups = [];
    list.forEach(n => {
        const s = n.suggestion;
        const k = s.place_id ? 'place ' + s.place_id : landmarkKey(keyOf(s.new_name));
        let group = s.place_id ? groups.find(g => g.key === k) : null;
        if (!s.place_id) {
            group = groups.find(g => {
                if (g.placeId) {
                    return false;
                }
                const allowed = Math.min(k.length, g.key.length) <= SHORT_KEY ? 1 : NEAR_LETTERS;
                return distance(g.key, k) <= allowed;
            });
        }
        if (!group) {
            group = { key: k, placeId: s.place_id, names: [], spellings: new Map() };
            groups.push(group);
        }
        group.names.push(n);
        if (!s.place_id) {
            const uses = (group.spellings.get(s.new_name) || 0) + n.uses + n.held;
            group.spellings.set(s.new_name, uses);
        }
    });
    groups.forEach(g => {
        const uses = g.names.reduce((sum, n) => sum + n.uses + n.held, 0);
        const best = Array.from(g.spellings.entries()).sort((a, b) => b[1] - a[1])[0];
        g.names.forEach(n => {
            n.group = g.key;
            n.group_uses = uses;
            n.group_size = g.names.length;
            if (best) {
                n.suggestion.new_name = best[0];
            }
        });
    });
}

/**
 * The Places page: landmarks with their use, names still to sort out, the directions.
 *
 * @returns {{data: Object}} Everything the page shows.
 */
function overview() {
    const used = {};
    db()
        .all(
            'SELECT place_id, COUNT(*) AS n FROM sighting WHERE place_id IS NOT NULL ' +
                'GROUP BY place_id'
        )
        .forEach(r => {
            used[r.place_id] = r.n;
        });
    const names = {};
    db()
        .all(
            'SELECT place_id, COUNT(*) AS n FROM place_alias WHERE place_id IS NOT NULL ' +
                'GROUP BY place_id'
        )
        .forEach(r => {
            names[r.place_id] = r.n;
        });
    return {
        data: {
            landmarks: landmarks(false).map(p =>
                Object.assign({}, p, { sightings: used[p.id] || 0, names: names[p.id] || 0 })
            ),
            unsorted: unsorted(),
            directions: DIRECTIONS.map(value => ({ value, display: t('place.dirList.' + value) })),
            sorted: db().get('SELECT COUNT(*) AS n FROM place_alias').n
        }
    };
}

/**
 * Add a landmark.
 *
 * @param {Object} who The superuser.
 * @param {string} name Its name.
 * @returns {number} The new landmark's number.
 */
function addLandmark(who, name) {
    const clean = str(name, MAX_NAME);
    need(clean, 'err.needPlaceName');
    need(keyOf(clean) !== OTHER, 'err.placeNameOther');
    need(!landmarkFor(landmarkKey(keyOf(clean)), true), 'err.placeExists', { name: clean });
    let value = erValueOf(clean);
    let n = 2;
    while (db().get('SELECT 1 FROM place WHERE er_value = ?', value)) {
        value = erValueOf(clean) + '_' + n;
        n += 1;
    }
    const made = db().run(
        'INSERT INTO place (name, er_value, active, added_at) VALUES (?, ?, 1, ?)',
        clean,
        value,
        nowText()
    );
    const id = Number(made.lastInsertRowid);
    db().audit({ who, action: 'add place', entity: 'place', entityId: id, after: { name: clean } });
    return id;
}

/**
 * Give every sighting typed with a name its standard place.
 *
 * @param {string} key The name's key.
 * @returns {number} How many sightings changed.
 */
function applyToSightings(key) {
    let changed = 0;
    db()
        .all('SELECT id, location_raw FROM sighting WHERE location_raw IS NOT NULL')
        .filter(r => keyOf(r.location_raw) === key)
        .forEach(r => {
            const found = lookup(r.location_raw);
            db().run(
                'UPDATE sighting SET place_id = ?, place_dir = ?, location = ? WHERE id = ?',
                found.place_id,
                found.dir,
                found.label || r.location_raw,
                r.id
            );
            changed += 1;
        });
    return changed;
}

/**
 * Sort out typed names: each becomes a landmark and direction, a new landmark, or no place.
 *
 * @param {Object} who The superuser.
 * @param {{items: Array<{raw: string, place_id: (number|undefined), new_name:
 *     (string|undefined), dir: (string|undefined), none: (boolean|undefined)}>}} body What to
 *     do with each name.
 * @returns {{data: Object}} How many names were sorted and sightings changed.
 */
function sortNames(who, body) {
    const items = Array.isArray(body.items) ? body.items.slice(0, 2000) : [];
    need(items.length > 0, 'err.nothingChosen');
    let names = 0;
    let sightings = 0;
    db().tx(() => {
        items.forEach(item => {
            const key = keyOf(item.raw);
            need(key, 'err.needPlaceName');
            let placeId = null;
            let dir = null;
            if (!item.none) {
                const dirGiven = item.dir || 'at';
                need(DIRECTIONS.indexOf(dirGiven) >= 0, 'err.badDirection');
                dir = dirGiven;
                if (item.new_name) {
                    const existing = landmarkFor(landmarkKey(keyOf(item.new_name)), true);
                    placeId = existing ? existing.id : addLandmark(who, item.new_name);
                } else {
                    placeId = Number(item.place_id);
                    need(db().get('SELECT 1 FROM place WHERE id = ?', placeId), 'err.choosePlace');
                }
            }
            db().run(
                'INSERT INTO place_alias (key, raw, place_id, dir, added_at, added_by) ' +
                    'VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET ' +
                    'place_id = excluded.place_id, dir = excluded.dir, raw = excluded.raw',
                key,
                str(item.raw, 120),
                placeId,
                dir,
                nowText(),
                who.user || null
            );
            names += 1;
            sightings += applyToSightings(key);
        });
        db().audit({
            who,
            action: 'sort out place names',
            entity: 'place_alias',
            after: { names, sightings }
        });
    });
    return { data: { names, sightings } };
}

/**
 * Rename a landmark, or take it out of use or back into use.
 *
 * @param {Object} who The superuser.
 * @param {{id: number, name: (string|undefined), active: (boolean|undefined)}} body The change.
 * @returns {{data: Object}} The landmark.
 */
function changeLandmark(who, body) {
    const place = db().get('SELECT * FROM place WHERE id = ?', Number(body.id));
    need(place, 'err.choosePlace');
    const next = Object.assign({}, place);
    if (body.name !== undefined) {
        next.name = str(body.name, MAX_NAME);
        need(next.name, 'err.needPlaceName');
        const same = landmarkFor(landmarkKey(keyOf(next.name)), true);
        need(!same || same.id === place.id, 'err.placeExists', { name: next.name });
    }
    if (body.active !== undefined) {
        next.active = body.active ? 1 : 0;
    }
    db().tx(() => {
        db().run(
            'UPDATE place SET name = ?, active = ? WHERE id = ?',
            next.name,
            next.active,
            place.id
        );
        if (next.name !== place.name) {
            db()
                .all('SELECT id, place_dir FROM sighting WHERE place_id = ?', place.id)
                .forEach(r =>
                    db().run(
                        'UPDATE sighting SET location = ? WHERE id = ?',
                        label(next.name, r.place_dir),
                        r.id
                    )
                );
        }
        db().audit({
            who,
            action: 'change place',
            entity: 'place',
            entityId: place.id,
            before: { name: place.name, active: place.active },
            after: { name: next.name, active: next.active }
        });
    });
    return { data: next };
}

/**
 * Join one landmark into another: its sightings and sorted names go to the other, and it is
 * taken out of use.
 *
 * @param {Object} who The superuser.
 * @param {{id: number, into: number}} body The landmark and the one it joins.
 * @returns {{data: Object}} How many sightings moved.
 */
function mergeLandmark(who, body) {
    const from = db().get('SELECT * FROM place WHERE id = ?', Number(body.id));
    const into = db().get('SELECT * FROM place WHERE id = ?', Number(body.into));
    need(from && into && from.id !== into.id, 'err.choosePlace');
    let moved = 0;
    db().tx(() => {
        db().run('UPDATE place_alias SET place_id = ? WHERE place_id = ?', into.id, from.id);
        db()
            .all('SELECT id, place_dir FROM sighting WHERE place_id = ?', from.id)
            .forEach(r => {
                db().run(
                    'UPDATE sighting SET place_id = ?, location = ? WHERE id = ?',
                    into.id,
                    label(into.name, r.place_dir),
                    r.id
                );
                moved += 1;
            });
        db().run('UPDATE place SET active = 0 WHERE id = ?', from.id);
        db().audit({
            who,
            action: 'join places',
            entity: 'place',
            entityId: from.id,
            before: { name: from.name },
            after: { into: into.name, sightings: moved }
        });
    });
    return { data: { moved } };
}

/**
 * The two choice lists EarthRanger should hold.
 *
 * @returns {Object<string, Array<{value: string, display: string}>>} Choices per list.
 */
function wantedLists() {
    const marks = landmarks(true).map(p => ({ value: p.er_value, display: p.name }));
    marks.push({ value: OTHER, display: t('place.otherChoice') });
    return {
        [LIST.LANDMARK]: marks,
        [LIST.DIRECTION]: DIRECTIONS.map(value => ({
            value,
            display: t('place.dirList.' + value)
        }))
    };
}

/**
 * Keep what was typed beside the standard name: copies location into location_raw for
 * sightings saved before 1.4.8, and gives known names their place. Safe to run at every
 * start.
 *
 * @returns {number} Sightings given their raw text.
 */
function prepare() {
    if (!db().meta(FROM_KEY)) {
        db().tx(() => db().setMeta(FROM_KEY, nowLocal()));
    }
    const rows = db().all('SELECT id, location FROM sighting WHERE location_raw IS NULL');
    if (rows.length === 0) {
        return 0;
    }
    db().tx(() => {
        rows.forEach(r => {
            db().run('UPDATE sighting SET location_raw = ? WHERE id = ?', r.location, r.id);
        });
    });
    return rows.length;
}

/**
 * True when an unknown place should hold a report of this time.
 *
 * @param {string} time The report's local time, yyyy-mm-dd hh:mm.
 * @returns {boolean} True from the day place checks began.
 */
function checksFrom(time) {
    const from = db().meta(FROM_KEY);
    return Boolean(from) && String(time) >= from;
}

/**
 * The reserve's local time now, as sightings keep it.
 *
 * @returns {string} yyyy-mm-dd hh:mm.
 */
function nowLocal() {
    return today() + ' 00:00';
}

module.exports = {
    DIRECTIONS,
    checksFrom,
    OTHER,
    LIST,
    keyOf,
    erValueOf,
    splitDirection,
    label,
    lookup,
    fromReport,
    suggest,
    unsorted,
    overview,
    addLandmark,
    sortNames,
    changeLandmark,
    mergeLandmark,
    wantedLists,
    prepare
};
