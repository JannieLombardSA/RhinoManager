'use strict';
/**
 * Rhino Manager: rhino sightings from EarthRanger.
 *
 * Reads both kinds of sighting form (the old "rep_whiterhinorecord" with numbered notch fields, and
 * the new "rhino_sighting" with a list of rhinos), ties each rhino recorded to the register by
 * its code, and puts aside for review any report that cannot be trusted: no rhino recorded,
 * no GPS, GPS outside the reserve, a code not in the register, or a rhino recorded after its
 * death or before its birth.
 *
 * The same storeEvent() is used for the first import and for every later fetch, so both give
 * the same answer for the same report.
 *
 * @module sightings
 */
const { cfg, db, erFor, log, state } = require('./context.js');
const { contains } = require('./boundary.js');
const { Refuse, need, str, num, oneOf, plain, isMissing } = require('./check.js');
const { ownerOf, addCode, KIND: CODE_KIND, RECHECK_KEY } = require('./codes.js');
const { nowText } = require('./db.js');
const { t } = require('./text.js');
const quality = require('./quality.js');
const jobs = require('./jobs.js');
const places = require('./places.js');

/** Field names that hold a rhino's code in a list of rhinos (new form, and later forms). */
const CODE_FIELDS = ['Line_2_Ear_Notch_Number', 'll_rhino_id', 'rhino_id'];
/** Field names that hold a rhino's condition score next to its code. */
const CONDITION_FIELDS = ['Line_3_Condition', 'body_condition', 'rhino_condition', 'condition'];
/** The old form numbers its rhinos 1 to 8. */
const OLD_FORM_SLOTS = 8;
/** ER sends condition scores as words. */
const CONDITION_WORDS = {
    one: 1,
    onepointfive: 1.5,
    two: 2,
    twopointfive: 2.5,
    three: 3,
    threepointfive: 3.5,
    four: 4,
    fourpointfive: 4.5,
    five: 5
};
const CONDITION_RANGE = { min: 1, max: 5 };
/** Fetch from a few minutes before the last fetch, so nothing falls between two fetches. */
const OVERLAP_MS = 5 * 60000;
/** What kind of fault a held report has; kept with the review line for the statistics. */
const KIND = {
    NO_RHINO: 'no_rhino',
    POSITION: 'position',
    TIME: 'time',
    OBSERVER: 'observer',
    CODE: 'code',
    TWICE: 'twice',
    CONDITION: 'condition',
    MOVEMENT: 'movement',
    PLACE: 'place'
};
/** The most people read from one report's notes as also present. */
const MAX_PRESENT = 20;
/** The most review lines decided in one go. */
const MAX_BULK = 2000;
const REVIEW_STATE = { OPEN: 'open', RESOLVED: 'resolved', IGNORED: 'ignored' };
const DECISION = { LINK: 'link', IGNORE: 'ignore', ACCEPT: 'accept' };
const MAX_LIST = 5000;
const DEFAULT_LIST = 200;
const METRES_PER_DEG = 111320;
/** The same rhino at the same place within this time is taken to be one sighting sent twice. */
const DUPLICATE_MINUTES = 5;
const DUPLICATE_METRES = 100;
/** Movement is only questioned beyond this distance, so GPS scatter is not flagged. */
const FAR_METRES = 1000;
/** Times are recorded to the minute, so speeds are worked out over at least this long. */
const MIN_HOURS = 0.25;
/** A report may be this far "in the future" before it is questioned (clock differences). */
const FUTURE_SLACK_MS = 6 * 3600000;

let syncing = null;
/** Where the running fetch reports its progress (the background job). */
let reportTo = null;
/** Who wants to know when a fetch ends. */
const afterSync = [];
/** Reports are stored this many at a time; between batches the pages are answered. */
const STORE_BATCH = 50;
/** Share of the progress bar for fetching; the rest is for storing and finishing. */
const FETCH_SHARE = 85;
/** What the fetch is doing right now, for the progress pop-up. */
const progress = { running: false, percent: 0, step: '', error: null, result: null, runs: 0 };

/**
 * Note what the fetch is doing.
 *
 * @param {number} percent 0 to 100.
 * @param {string} step What is happening, in words for the person.
 * @returns {void}
 */
function setProgress(percent, step) {
    progress.percent = Math.max(0, Math.min(100, Math.round(percent)));
    progress.step = step;
    if (reportTo) {
        reportTo(progress.percent, step);
    }
}

/**
 * What the fetch is doing right now.
 *
 * @returns {Object} { running, percent, step, error, result }.
 */
function syncStatus() {
    return Object.assign({}, progress);
}

/**
 * A condition score from ER's word or number.
 *
 * @param {*} value "fourpointfive", "4.5" or 4.5.
 * @returns {number|null} 1 to 5, or null.
 */
function condition(value) {
    if (isMissing(value) || value === '') {
        return null;
    }
    const word = String(value).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(CONDITION_WORDS, word)) {
        return CONDITION_WORDS[word];
    }
    const n = parseFloat(word);
    const inRange = isFinite(n) && n >= CONDITION_RANGE.min && n <= CONDITION_RANGE.max;
    return inRange ? n : null;
}

/**
 * An ER time as the reserve's local time.
 *
 * @param {string} iso ISO time from ER.
 * @returns {string|null} "yyyy-mm-dd hh:mm".
 */
function localTime(iso) {
    const ms = Date.parse(iso);
    if (isNaN(ms)) {
        return null;
    }
    const shifted = new Date(ms + Number(cfg('TZ_OFFSET_HOURS')) * 3600000);
    return shifted.toISOString().slice(0, 16).replace('T', ' ');
}

/**
 * True when a point is inside the reserve: its boundary when one is set, otherwise the box
 * in the settings, otherwise anywhere.
 *
 * @param {number|null} lat Latitude.
 * @param {number|null} lon Longitude.
 * @returns {boolean} True when inside.
 */
function inReserve(lat, lon) {
    if (lat === null || lon === null) {
        return false;
    }
    if (state.boundary) {
        return contains(state.boundary, lat, lon);
    }
    const box = cfg('RESERVE_BOUNDS');
    if (!Array.isArray(box) || box.length !== 4) {
        return true;
    }
    return lat >= box[0] && lat <= box[1] && lon >= box[2] && lon <= box[3];
}

/**
 * Every rhino recorded in a report, from either form.
 *
 * @param {Object} event An ER event.
 * @returns {Array<{code: string, condition: *}>} The rhinos as recorded.
 */
function rhinosIn(event) {
    const details = event.event_details || {};
    return fromLists(details).concat(fromOldForm(details), fromSingleField(details));
}

/**
 * Rhinos in list fields (the new form's Rhino_Details).
 *
 * @param {Object} details event_details.
 * @returns {Array<{code: string, condition: *}>} The rhinos.
 */
function fromLists(details) {
    const out = [];
    Object.keys(details)
        .filter(key => Array.isArray(details[key]))
        .forEach(key => {
            details[key].forEach(item => {
                const found = rhinoInItem(item);
                if (found) {
                    out.push(found);
                }
            });
        });
    return out;
}

/**
 * The rhino in one item of a list field.
 *
 * @param {*} item One item.
 * @returns {{code: string, condition: *}|null} The rhino, or null.
 */
function rhinoInItem(item) {
    if (!item || typeof item !== 'object') {
        return null;
    }
    const codeField = CODE_FIELDS.find(f => !isMissing(item[f]) && item[f] !== '');
    if (!codeField) {
        return null;
    }
    const conditionField = CONDITION_FIELDS.find(f => !isMissing(item[f]));
    return {
        code: String(item[codeField]).trim(),
        condition: conditionField ? item[conditionField] : null
    };
}

/**
 * Rhinos in the old form's numbered fields.
 *
 * @param {Object} details event_details.
 * @returns {Array<{code: string, condition: *}>} The rhinos.
 */
function fromOldForm(details) {
    const out = [];
    for (let i = 1; i <= OLD_FORM_SLOTS; i += 1) {
        const code = details['rhinosightingrep_earnotchcount' + i];
        if (!isMissing(code) && code !== '') {
            out.push({
                code: String(code).trim(),
                condition: details['rhinosightingrep_condition' + i]
            });
        }
    }
    return out;
}

/**
 * A rhino in a single dropdown field (forms that record one rhino per report).
 *
 * @param {Object} details event_details.
 * @returns {Array<{code: string, condition: *}>} The rhino, or nothing.
 */
function fromSingleField(details) {
    return ['ll_rhino_id', 'rhino_id']
        .filter(field => typeof details[field] === 'string' && details[field])
        .map(field => ({
            code: details[field].trim(),
            condition: details.rhino_condition || null
        }));
}

/**
 * The plain facts of a report.
 *
 * @param {Object} event An ER event.
 * @param {string} form The form's name.
 * @returns {Object} Time, place, reporter and other columns of the sighting table.
 */
function factsOf(event, form) {
    const details = event.event_details || {};
    const where = event.location || {};
    const reporter = event.reported_by || {};
    const place = places.fromReport(details);
    return {
        er_serial: num(event.serial_number),
        er_id: event.id || null,
        er_form: form,
        time: localTime(event.time),
        lat: num(where.latitude),
        lon: num(where.longitude),
        location: place.location,
        location_raw: place.raw || null,
        place_id: place.place_id,
        place_dir: place.dir,
        record_type: str(details.rhinosightingrep_visual || details.sighting_type, 40),
        activity: str(details.rhinosightingrep_activity || details.activity, 40),
        reported_by: reporter.name || reporter.username || null,
        created_by: historyOf(event).created_name,
        er_updated: event.updated_at || null,
        files: photoFiles(event)
    };
}

/** File names EarthRanger keeps that are pictures a browser can show. */
const PICTURE_NAME = /\.(jpe?g|png|webp)$/i;
/** At most this many pictures are noted per report. */
const MAX_PICTURES = 12;
/** The longest picture address kept. */
const MAX_ADDRESS = 600;

/**
 * The pictures attached to a report, as a short list kept with the sighting, so that ear
 * photos can be found later without asking EarthRanger for every report.
 *
 * @param {Object} event An ER event.
 * @returns {string|null} JSON of [{id, name, at}]; null when EarthRanger did not list the
 *     report's files.
 */
function photoFiles(event) {
    if (!Array.isArray(event.files)) {
        // EarthRanger did not say: looked up later, when someone looks for ear photos
        return null;
    }
    const files = event.files
        .filter(
            file =>
                file &&
                file.id &&
                (file.file_type === 'image' || PICTURE_NAME.test(file.filename || ''))
        )
        .slice(0, MAX_PICTURES)
        .map(file => ({
            id: String(file.id),
            name: str(file.filename, 120),
            at: file.created_at || null,
            // where EarthRanger said the picture can be read, tried before its usual address
            src: fileAddress(file)
        }));
    return JSON.stringify(files);
}

/**
 * The address EarthRanger gave for the full picture of a file, if it gave one.
 *
 * @param {Object} file A file of an ER event.
 * @returns {string|null} The address.
 */
function fileAddress(file) {
    const images = file.images && typeof file.images === 'object' ? file.images : {};
    const found = [images.original, images.xlarge, images.large, file.url].find(
        a => typeof a === 'string' && /^(https?:\/\/|\/)/.test(a)
    );
    return found ? found.slice(0, MAX_ADDRESS) : null;
}

/**
 * A person in a report's history, as a name.
 *
 * @param {Object|null} user The user of an update.
 * @returns {{username: (string|null), name: (string|null)}} Username and name.
 */
function personOf(user) {
    const person = user || {};
    const name = [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
    return { username: person.username || null, name: name || person.username || null };
}

/**
 * Who created a report in EarthRanger and who changed it last, from the report's history
 * there ("updates"). The creator is whoever made the entry that added the report; that is
 * the PIN profile when one was used, and is not always the person named as the reporter.
 *
 * @param {Object} event An ER event.
 * @returns {{created_by: (string|null), created_name: (string|null),
 *     created_at: (string|null), last_by: (string|null), last_name: (string|null),
 *     last_at: (string|null), edits: number}} The history in short.
 */
function historyOf(event) {
    const updates = (Array.isArray(event.updates) ? event.updates : [])
        .filter(update => update && update.time)
        .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    const first = updates.find(update => update.type === 'add_event') || updates[0] || null;
    const later = updates.filter(update => update !== first);
    const last = later.length > 0 ? later[later.length - 1] : null;
    const creator = personOf(first && first.user);
    const editor = personOf(last && last.user);
    return {
        created_by: creator.username,
        created_name: creator.name,
        created_at: first ? localTime(first.time) : null,
        last_by: editor.username,
        last_name: editor.name,
        last_at: last ? localTime(last.time) : null,
        edits: later.length
    };
}

/**
 * Put a report (or one rhino in it) on the review list.
 *
 * @param {Object} facts From factsOf().
 * @param {string} code The code recorded ('' for the whole report).
 * @param {{reasons: string[], kinds: string[]}} found Why, for the person reviewing, and
 *     the kinds of fault.
 * @returns {void}
 */
function toReview(facts, code, found) {
    const scores = {};
    (found.seen || []).forEach(rec => {
        if (condition(rec.condition) !== null) {
            scores[rec.code] = condition(rec.condition);
        }
    });
    db().run(
        'INSERT INTO sighting_review ' +
            '(er_serial, er_id, time, lat, lon, location, code_seen, reason, kinds, reported_by, ' +
            'created_by, conditions, files) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
            'ON CONFLICT(er_serial, code_seen) ' +
            'DO UPDATE SET reason = excluded.reason, kinds = excluded.kinds, ' +
            'time = excluded.time, created_by = excluded.created_by, ' +
            'conditions = excluded.conditions, files = COALESCE(excluded.files, files)',
        facts.er_serial,
        facts.er_id,
        facts.time,
        facts.lat,
        facts.lon,
        facts.location,
        code || '',
        found.reasons.join('; '),
        found.kinds.join(','),
        facts.reported_by,
        facts.created_by,
        JSON.stringify(scores),
        facts.files
    );
}

/**
 * The condition score a held report recorded for one rhino, if it recorded one.
 *
 * @param {Object} line The review line.
 * @param {string} code The notch number or ID as recorded.
 * @returns {number|null} The score.
 */
function recordedCondition(line, code) {
    try {
        const scores = JSON.parse(line.conditions || '{}');
        return Object.prototype.hasOwnProperty.call(scores, code) ? scores[code] : null;
    } catch (err) {
        log.warn('condition scores of a held report could not be read', err.message);
        return null;
    }
}

/**
 * Why a report's observer cannot be trusted, if it cannot: nobody is recorded as having
 * reported it, or it stands in the name of an account that captures for other people (the
 * Ops Room, a shared device) and the real observer was not chosen in EarthRanger.
 *
 * @param {string|null} reporter The report's "reported by".
 * @returns {string|null} The reason, or null when it is fine.
 */
function doubtAboutObserver(reporter) {
    if (!reporter) {
        return t('review.noObserver');
    }
    const onBehalf = (cfg('RHINO_ONBEHALF_ACCOUNTS') || []).map(n => String(n).toLowerCase());
    if (onBehalf.indexOf(reporter.toLowerCase()) >= 0) {
        return t('review.onBehalf', { name: reporter });
    }
    return null;
}

/**
 * The people a report's notes name as also present, written to the standard
 * "<label>: Name Surname; Name Surname" (the label is the setting RHINO_PRESENT_LABEL).
 *
 * @param {Object} event An ER event with its notes.
 * @returns {string[]} Names, each once, as written.
 */
function presentIn(event) {
    const label = String(cfg('RHINO_PRESENT_LABEL')).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const line = new RegExp('^\\s*' + label + '\\s*:\\s*(.+)$', 'im');
    const names = [];
    (event.notes || []).forEach(note => {
        const found = line.exec(String(note.text || ''));
        if (found) {
            found[1]
                .split(/[;,]/)
                .map(name => str(name.replace(/\s+/g, ' '), 80))
                .filter(name => name && names.indexOf(name) < 0)
                .forEach(name => names.push(name));
        }
    });
    return names.slice(0, MAX_PRESENT);
}

/**
 * Why a rhino recorded in a report cannot be trusted, if it cannot.
 *
 * @param {Object|null} rhino The rhino the code belongs to.
 * @param {string} day The report's day, yyyy-mm-dd.
 * @returns {string|null} The reason, or null when it is fine.
 */
function doubtAbout(rhino, day) {
    if (!rhino) {
        return t('review.unknownCode');
    }
    if (rhino.status === 'removed') {
        const removal = db().get(
            'SELECT MAX(date) AS date FROM removal WHERE rhino_id = ?',
            rhino.id
        );
        if (removal && removal.date && day > removal.date) {
            return t('review.afterRemoval', { name: rhino.name });
        }
    } else if (rhino.status !== 'alive') {
        const death = db().get('SELECT date_of_death FROM mortality WHERE rhino_id = ?', rhino.id);
        if (death && day > death.date_of_death) {
            return t('review.afterDeath', { name: rhino.name });
        }
    }
    if (rhino.dob && rhino.dob_precision === 'day' && day < rhino.dob) {
        return t('review.beforeBirth', { name: rhino.name });
    }
    return null;
}

/**
 * Metres between two places (equirectangular; exact enough within a reserve).
 *
 * @param {{lat: number, lon: number}} a One place.
 * @param {{lat: number, lon: number}} b The other.
 * @returns {number} Metres.
 */
function metresBetween(a, b) {
    const kx = METRES_PER_DEG * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
    return Math.hypot((a.lon - b.lon) * kx, (a.lat - b.lat) * METRES_PER_DEG);
}

/**
 * Check a rhino's new sighting against its nearest earlier and later sightings: the same
 * place and time reported twice, or a distance no rhino covers in the time between.
 *
 * @param {Object} rhino The rhino.
 * @param {Object} facts The new report's facts.
 * @returns {string|null} The problem, or null.
 */
function doubtAboutMovement(rhino, facts) {
    const near = db().all(
        'SELECT s.time, s.lat, s.lon, s.er_serial FROM sighting s ' +
            'JOIN sighting_rhino sr ON sr.sighting_id = s.id ' +
            'WHERE sr.rhino_id = ? AND s.lat IS NOT NULL ' +
            'AND substr(s.time, 1, 10) BETWEEN ? AND ? ' +
            'AND COALESCE(s.er_serial, -1) <> COALESCE(?, -2)',
        rhino.id,
        dayOffset(facts.time, -1),
        dayOffset(facts.time, 1),
        facts.er_serial
    );
    const maxKmh = Number(cfg('RHINO_MAX_KMH'));
    for (const other of near) {
        const hours =
            Math.abs(
                Date.parse(facts.time.replace(' ', 'T')) - Date.parse(other.time.replace(' ', 'T'))
            ) / 3600000;
        const metres = metresBetween(facts, other);
        if (hours * 60 <= DUPLICATE_MINUTES && metres <= DUPLICATE_METRES) {
            return t('review.duplicate', { name: rhino.name, serial: other.er_serial });
        }
        const kmh = metres / 1000 / Math.max(hours, MIN_HOURS);
        if (maxKmh > 0 && metres > FAR_METRES && kmh > maxKmh) {
            return t('review.tooFast', {
                name: rhino.name,
                km: (metres / 1000).toFixed(1),
                minutes: Math.round(hours * 60),
                serial: other.er_serial
            });
        }
    }
    return null;
}

/**
 * A day some days before or after a time.
 *
 * @param {string} time "yyyy-mm-dd hh:mm".
 * @param {number} days Days to add.
 * @returns {string} yyyy-mm-dd.
 */
function dayOffset(time, days) {
    const ms = Date.parse(time.slice(0, 10) + 'T00:00:00Z') + days * 86400000;
    return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Every problem with a report. A report with any problem is kept out of the register whole,
 * until it is corrected in EarthRanger or a superuser decides on the review page.
 *
 * @param {Object} facts The report's facts.
 * @param {Array<{code: string, condition: *}>} seen The rhinos as recorded.
 * @param {boolean} [capture] True to leave out the check against the rhino's other sightings,
 *     which says nothing about how the report was captured.
 * @returns {{problems: Object[], matched: Object[]}} Problems by code, and the rhinos matched.
 */
function inspect(facts, seen, capture) {
    const problems = [];
    const matched = [];
    const all = seen.map(s => s.code).join(' ');
    if (seen.length === 0) {
        problems.push({ code: '', kind: KIND.NO_RHINO, reason: t('review.noRhino') });
    }
    if (facts.lat === null || facts.lon === null) {
        problems.push({ code: all, kind: KIND.POSITION, reason: t('review.noGps') });
    } else if (Number(facts.lat) === 0 && Number(facts.lon) === 0) {
        // what a device sends when it has no fix: never a real place on a reserve
        problems.push({ code: all, kind: KIND.POSITION, reason: t('review.zeroGps') });
    } else if (!inReserve(facts.lat, facts.lon)) {
        problems.push({ code: all, kind: KIND.POSITION, reason: t('review.outside') });
    }
    if (Date.parse(facts.time.replace(' ', 'T') + 'Z') > Date.now() + FUTURE_SLACK_MS) {
        problems.push({ code: all, kind: KIND.TIME, reason: t('review.future') });
    }
    const observer = doubtAboutObserver(facts.reported_by);
    if (observer) {
        problems.push({ code: all, kind: KIND.OBSERVER, reason: observer });
    }
    if (
        facts.location_raw &&
        facts.place_id === null &&
        places.checksFrom(facts.time) &&
        places.lookup(facts.location_raw).state === 'unknown'
    ) {
        problems.push({
            code: all,
            kind: KIND.PLACE,
            reason: t('review.place', { place: facts.location_raw })
        });
    }
    seen.forEach(rec => {
        const rhino = ownerOf(rec.code);
        let kind = KIND.CODE;
        let doubt = doubtAbout(rhino, facts.time.slice(0, 10));
        if (!doubt && matched.some(m => m.rhino.id === rhino.id)) {
            kind = KIND.TWICE;
            doubt = t('review.twice', { name: rhino.name });
        }
        if (
            !doubt &&
            rec.condition !== null &&
            rec.condition !== undefined &&
            rec.condition !== '' &&
            condition(rec.condition) === null
        ) {
            kind = KIND.CONDITION;
            doubt = t('review.badCondition', { value: rec.condition });
        }
        if (!doubt && !capture && facts.lat !== null && facts.lon !== null) {
            kind = KIND.MOVEMENT;
            doubt = doubtAboutMovement(rhino, facts);
        }
        if (doubt) {
            problems.push({ code: rec.code, kind, reason: doubt });
        } else {
            matched.push({ rhino, rec });
        }
    });
    return { problems, matched };
}

/**
 * Store one ER report. Only a report with no problem at all goes into the register; a report
 * with any problem is held whole on the review list, with every problem named. Fetching a
 * report again after it was corrected in EarthRanger clears its review lines by itself.
 *
 * @param {Object} event An ER event.
 * @param {string} form The form's name.
 * @returns {{linked: number, review: number, skipped: (string|undefined)}} What happened.
 */
function storeEvent(event, form) {
    const facts = factsOf(event, form);
    if (!facts.time) {
        return { linked: 0, review: 0, skipped: 'no time' };
    }
    const seen = rhinosIn(event);
    quality.record(facts, historyOf(event), inspect(facts, seen, true).problems);
    const have = db().get(
        'SELECT id, er_updated FROM sighting WHERE er_serial = ? OR er_id = ?',
        facts.er_serial,
        facts.er_id || ''
    );
    const held = Boolean(
        db().get(
            "SELECT 1 FROM sighting_review WHERE er_serial = ? AND state = 'open'",
            facts.er_serial
        )
    );
    if (have && facts.files !== null) {
        // pictures are often added to a report after it was sent, and a report linked from
        // the review list was stored without them: the newest list is always kept
        db().run('UPDATE sighting SET files = ? WHERE id = ?', facts.files, have.id);
        db().run(
            'UPDATE sighting_review SET files = ? WHERE er_serial = ?',
            facts.files,
            facts.er_serial
        );
    }
    if (have && have.er_updated && have.er_updated === facts.er_updated && !held) {
        // the same report, unchanged in EarthRanger since it was stored: nothing to add
        db().run(
            'UPDATE sighting SET created_by = COALESCE(created_by, ?) WHERE id = ?',
            facts.created_by,
            have.id
        );
        return { linked: 0, review: 0, already: 1 };
    }
    // a held report is checked again even when EarthRanger did not change it: the register
    // may have changed since, for example when the rhino it names was added
    const found = inspect(facts, seen);
    db().run("DELETE FROM sighting_review WHERE er_serial = ? AND state = 'open'", facts.er_serial);
    const decided = db().get(
        "SELECT 1 FROM sighting_review WHERE er_serial = ? AND state <> 'open'",
        facts.er_serial
    );
    if (decided) {
        // a superuser already linked this report or set it aside: their decision stands
        return { linked: 0, review: 0, already: 1 };
    }
    if (found.problems.length > 0) {
        saveSighting(facts, [], []);
        const byCode = new Map();
        found.problems.forEach(p => {
            const line = byCode.get(p.code) || { reasons: [], kinds: [] };
            if (line.reasons.indexOf(p.reason) < 0) {
                line.reasons.push(p.reason);
            }
            if (line.kinds.indexOf(p.kind) < 0) {
                line.kinds.push(p.kind);
            }
            byCode.set(p.code, line);
        });
        byCode.forEach((line, code) => toReview(facts, code, Object.assign({ seen }, line)));
        return { linked: 0, review: 1 };
    }
    saveSighting(facts, found.matched, presentIn(event));
    return {
        linked: found.matched.length,
        review: 0,
        released: held ? 1 : 0,
        updated: have && !held ? 1 : 0,
        fresh: have ? 0 : 1
    };
}

/**
 * Write a sighting and its rhinos, replacing an earlier copy of the same report.
 *
 * @param {Object} facts From factsOf().
 * @param {Array<{rhino: Object, rec: Object}>} matched The rhinos tied to the register.
 * @param {string[]} present People the notes name as also present.
 * @returns {void}
 */
function saveSighting(facts, matched, present) {
    const have = db().get(
        'SELECT id FROM sighting WHERE er_id = ? OR (er_serial IS NOT NULL AND er_serial = ?)',
        facts.er_id || '',
        facts.er_serial
    );
    if (have) {
        db().run('DELETE FROM sighting_rhino WHERE sighting_id = ?', have.id);
        db().run('DELETE FROM sighting WHERE id = ?', have.id);
    }
    if (matched.length === 0) {
        return;
    }
    const row = Object.assign({}, facts, { imported_at: nowText() });
    if (have) {
        row.id = have.id;
    }
    const cols = Object.keys(row);
    const sightingId = Number(
        db().run(
            'INSERT INTO sighting (' +
                cols.join(',') +
                ') VALUES (' +
                cols.map(() => '?').join(',') +
                ')',
            ...cols.map(col => row[col])
        ).lastInsertRowid
    );
    matched.forEach(m => {
        db().run(
            'INSERT INTO sighting_rhino (sighting_id, rhino_id, code_seen, condition) ' +
                'VALUES (?, ?, ?, ?)',
            sightingId,
            m.rhino.id,
            m.rec.code,
            condition(m.rec.condition)
        );
    });
    present.forEach(name => {
        db().run(
            'INSERT OR IGNORE INTO sighting_observer (sighting_id, name) VALUES (?, ?)',
            sightingId,
            name
        );
    });
}

/**
 * Fetch new and changed reports from EarthRanger. Only one fetch runs at a time; a second
 * request while one runs gets the same answer.
 *
 * @param {Object} who The signed-in person (their ER token is used).
 * @param {boolean} full True to fetch everything again, not only what changed.
 * @returns {Promise<{events: number, linked: number, review: number, forms: string[]}>} Counts.
 */
function syncSightings(who, full) {
    if (!syncing) {
        // runs counts the fetches started, so a page can tell a new outcome from an old one
        Object.assign(progress, { running: true, error: null, result: null });
        progress.runs += 1;
        setProgress(2, t('progress.forms'));
        const started = jobs.start({
            kind: 'sync',
            label: t(full ? 'job.recheck' : 'job.sync'),
            by: who.name || who.user,
            work: report => {
                reportTo = report;
                report(2, t('progress.forms'));
                return fetchAndStore(who, full);
            }
        });
        syncing = started.done
            .then(result => {
                Object.assign(progress, { result });
                setProgress(100, t('progress.done', result));
                afterSync.forEach(listener => listener(result, null));
                return result;
            })
            .catch(err => {
                progress.error = err.message;
                afterSync.forEach(listener => listener(null, err));
                throw err;
            })
            .finally(() => {
                progress.running = false;
                reportTo = null;
                syncing = null;
            });
    }
    return syncing;
}

/**
 * Be told when a fetch ends (for alerts).
 *
 * @param {function(Object|null, Error|null): void} listener Called with the counts, or with
 *     the error when the fetch failed.
 * @returns {void}
 */
function onSynced(listener) {
    afterSync.push(listener);
}

/**
 * The work of syncSightings.
 *
 * @param {Object} who The signed-in person.
 * @param {boolean} full Fetch everything again.
 * @returns {Promise<Object>} Counts.
 */
async function fetchAndStore(who, full) {
    const er = erFor(who);
    const wanted = cfg('RHINO_SIGHTING_TYPES');
    const types = (await er.eventTypes()).filter(type => wanted.indexOf(type.value) >= 0);
    // the first fetch after report histories were added reads every report once, so that
    // each one gets its creator and its faults; so does the first fetch after the IDs changed
    // form, so that held reports that now name a rhino are released
    const everything = full || !db().meta('quality_from') || db().meta(RECHECK_KEY) === '1';
    const since = everything ? null : db().meta('last_sync_from');
    const started = new Date(Date.now() - OVERLAP_MS).toISOString();
    const out = {
        events: 0,
        linked: 0,
        review: 0,
        fresh: 0,
        updated: 0,
        already: 0,
        released: 0,
        pictures: 0,
        forms: types.map(type => type.value)
    };
    need(types.length > 0, 'err.noSightingForms', { forms: wanted.join(', ') });
    for (let i = 0; i < types.length; i += 1) {
        const type = types[i];
        const name = type.display || type.value;
        const share = FETCH_SHARE / types.length;
        setProgress(5 + i * share, t('progress.asking', { form: name }));
        const events = await er.events(type.id, since, page => {
            const part = page.total > 0 ? page.fetched / page.total : 1;
            setProgress(
                5 + (i + part * 0.8) * share,
                t('progress.fetching', Object.assign({ form: name }, page))
            );
        });
        setProgress(
            5 + (i + 0.85) * share,
            t('progress.storing', { form: name, n: events.length })
        );
        await storeInBatches(events, type.value, out);
    }
    setProgress(90, t('progress.pictures'));
    try {
        // a picture EarthRanger will not give never stops the fetch
        out.pictures = (await require('./ears.js').takeNewPictures(who)).kept;
    } catch (err) {
        out.pictures = 0;
        log().warn('pictures not taken over', err.message);
    }
    setProgress(95, t('progress.saving'));
    db().tx(() => {
        db().setMeta('last_sync', nowText());
        db().setMeta('last_sync_from', started);
        db().setMeta('quality_from', db().meta('quality_from') || started);
        db().setMeta(RECHECK_KEY, '0');
    });
    return out;
}

/**
 * Store the reports of one form a batch at a time, answering the pages between batches, so
 * that people can go on working while a long fetch is stored.
 *
 * @param {Object[]} events ER events.
 * @param {string} form The form's name.
 * @param {Object} counts Counts to add to.
 * @returns {Promise<void>} Done.
 */
async function storeInBatches(events, form, counts) {
    for (let i = 0; i < events.length; i += STORE_BATCH) {
        const batch = events.slice(i, i + STORE_BATCH);
        db().tx(() => storeAll(batch, form, counts));
        await jobs.breathe();
    }
}

/**
 * Store a batch of reports of one form, adding to the counts.
 *
 * @param {Object[]} events ER events.
 * @param {string} form The form's name.
 * @param {Object} counts Counts to add to.
 * @returns {void}
 */
function storeAll(events, form, counts) {
    events
        .filter(event => !event.event_type || event.event_type === form)
        .forEach(event => {
            const result = storeEvent(event, form);
            counts.events += 1;
            counts.linked += result.linked;
            counts.review += result.review;
            counts.fresh += result.fresh || 0;
            counts.updated += result.updated || 0;
            counts.already += result.already || 0;
            counts.released += result.released || 0;
        });
}

/**
 * Fetch in the background when the last fetch is older than RHINO_SYNC_MINUTES.
 *
 * @param {Object} who The signed-in person.
 * @returns {void}
 */
function maybeSync(who) {
    const last = Date.parse(db().meta('last_sync') || '') || 0;
    if (syncing || Date.now() - last < cfg('RHINO_SYNC_MINUTES') * 60000) {
        return;
    }
    syncSightings(who, false).then(
        counts => log().info('sightings fetched', counts),
        err => log().warn('fetching sightings failed', err.message)
    );
}

/**
 * Sightings, newest first, with the rhinos in each.
 *
 * @param {Object} query Filters.
 * @param {number} [query.rhino_id] Only this rhino.
 * @param {string} [query.from] From this day.
 * @param {string} [query.to] Up to and including this day.
 * @param {number} [query.limit] How many (200 when left out, 5,000 at most).
 * @returns {Object[]} Sightings.
 */
function listSightings(query) {
    const limit = Math.min(Math.max(Number(query.limit) || DEFAULT_LIST, 1), MAX_LIST);
    const where = [];
    const args = [];
    if (query.rhino_id) {
        where.push('s.id IN (SELECT sighting_id FROM sighting_rhino WHERE rhino_id = ?)');
        args.push(Number(query.rhino_id));
    }
    if (query.from) {
        where.push('s.time >= ?');
        args.push(checkedDay(query.from, 'from'));
    }
    if (query.to) {
        // "yyyy-mm-dd 99" sorts after every time on that day
        where.push('s.time < ?');
        args.push(checkedDay(query.to, 'to') + ' 99');
    }
    const filter = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';
    const rows = db().all(
        'SELECT s.* FROM sighting s ' + filter + ' ORDER BY s.time DESC LIMIT ' + limit,
        ...args
    );
    const rhinosOf = db().db.prepare(
        'SELECT sr.rhino_id, r.name, sr.code_seen, sr.condition FROM sighting_rhino sr ' +
            'JOIN rhino r ON r.id = sr.rhino_id WHERE sr.sighting_id = ? ORDER BY r.name'
    );
    return rows.map(row => Object.assign(plain(row), { rhinos: rhinosOf.all(row.id).map(plain) }));
}

/**
 * A day from a filter, checked.
 *
 * @param {string} value What was sent.
 * @param {string} which "from" or "to".
 * @returns {string} The day.
 */
function checkedDay(value, which) {
    const day = String(value);
    need(/^\d{4}-\d{2}-\d{2}$/.test(day), 'err.badDate', { what: t('field.' + which) });
    return day;
}

/**
 * Deal with a line on the review list: link it to a rhino, or set it aside.
 *
 * @param {Object} who The signed-in person.
 * @param {{id: number, decision: string, rhino_id: (number|undefined), note: (string|undefined),
 *     condition: *}} body The decision.
 * @returns {{data: Object}} The new state of the line.
 */
function resolveReview(who, body) {
    const id = Number(body.id);
    const line = db().get('SELECT * FROM sighting_review WHERE id = ?', id);
    need(line, 'err.noReviewLine');
    need(line.state === REVIEW_STATE.OPEN, 'err.reviewDone');
    const decision = oneOf(body.decision, Object.values(DECISION), 'err.badDecision');
    const note = str(body.note, 500);
    const newState = decision === DECISION.IGNORE ? REVIEW_STATE.IGNORED : REVIEW_STATE.RESOLVED;
    let accepted = [];
    db().tx(() => {
        if (decision === DECISION.LINK) {
            linkReviewLine(line, body);
        }
        if (decision === DECISION.ACCEPT) {
            accepted = acceptReviewLine(line);
        }
        if (decision === DECISION.LINK && body.remember === true) {
            rememberId(line, Number(body.rhino_id));
        }
        db().run(
            'UPDATE sighting_review ' +
                'SET state = ?, resolved_by = ?, resolved_at = ?, resolution = ? ' +
                'WHERE id = ?',
            newState,
            who.user,
            nowText(),
            note || decision,
            id
        );
        db().audit({
            who,
            action: 'review sighting: ' + decision,
            entity: 'sighting_review',
            entityId: id,
            after: {
                rhino_id: body.rhino_id || null,
                rhinos: accepted,
                er_serial: line.er_serial
            },
            reason: note
        });
    });
    return { data: { id, state: newState } };
}

/**
 * Decide many review lines the same way, with one reason.
 *
 * @param {{user: string, name: string}} who The person.
 * @param {{ids: number[], decision: string, rhino_id: number, note: string}} body The choice.
 * @returns {{data: {done: number, skipped: number}}} How many were decided, and how many were
 *     left because someone had decided them meanwhile.
 */
function resolveMany(who, body) {
    const ids = Array.from(new Set((Array.isArray(body.ids) ? body.ids : []).map(Number)));
    need(ids.length > 0 && ids.every(Number.isInteger), 'err.chooseLines');
    need(ids.length <= MAX_BULK, 'err.tooManyLines', { max: MAX_BULK });
    need(str(body.note, 500), 'err.bulkNeedsReason');
    if (body.remember === true) {
        const recorded = new Set(
            ids.map(id => {
                const line = db().get('SELECT code_seen FROM sighting_review WHERE id = ?', id);
                return line ? String(line.code_seen || '').trim() : '';
            })
        );
        need(recorded.size === 1, 'err.rememberOneId');
    }
    let done = 0;
    let skipped = 0;
    let unknown = 0;
    ids.forEach(id => {
        const line = db().get('SELECT state FROM sighting_review WHERE id = ?', id);
        if (!line || line.state !== REVIEW_STATE.OPEN) {
            skipped += 1;
            return;
        }
        try {
            resolveReview(who, Object.assign({}, body, { id }));
            done += 1;
        } catch (err) {
            // accepting as recorded leaves a line whose rhinos are not all known; anything
            // else stops the whole request
            if (body.decision !== DECISION.ACCEPT || !(err instanceof Refuse)) {
                throw err;
            }
            unknown += 1;
        }
    });
    return { data: { done, skipped, unknown } };
}

/**
 * Take a held report into the register as it was recorded: every rhino the line names is
 * tied to the sighting. Refused when a recorded ID is not in the register.
 *
 * @param {Object} line The review line.
 * @returns {string[]} The names of the rhinos tied to the sighting.
 */
function acceptReviewLine(line) {
    const recorded = String(line.code_seen || '')
        .split(/\s+/)
        .filter(Boolean);
    need(recorded.length > 0, 'err.acceptNoIds');
    const owners = recorded.map(code => ownerOf(code));
    const missing = recorded.filter((code, i) => !owners[i]);
    need(missing.length === 0, 'err.acceptUnknown', { ids: missing.join(', ') });
    owners.forEach((rhino, i) => {
        linkReviewLine(Object.assign({}, line, { code_seen: recorded[i] }), { rhino_id: rhino.id });
    });
    return owners.map(rhino => rhino.name);
}

/**
 * Keep the ID a held report recorded as an old ID of the rhino it was linked to, so that
 * other reports recording it find the rhino by themselves.
 *
 * @param {Object} line The review line.
 * @param {number} rhinoId The rhino it was linked to.
 * @returns {void}
 */
function rememberId(line, rhinoId) {
    const recorded = String(line.code_seen || '').trim();
    need(recorded && recorded.indexOf(' ') < 0, 'err.rememberOneId');
    const owner = ownerOf(recorded);
    need(!owner || owner.id === rhinoId, 'err.codeTaken', { code: recorded });
    if (!owner) {
        addCode({ rhinoId, code: recorded, kind: CODE_KIND.LEGACY, note: t('review.remembered') });
    }
}

/**
 * The IDs held reports recorded that no rhino in the register has, each with how many held
 * lines record it.
 *
 * @returns {Map<string, number>} Lines by ID, as recorded.
 */
function unknownIds() {
    const counts = new Map();
    db()
        .all("SELECT code_seen FROM sighting_review WHERE state = 'open' AND code_seen <> ''")
        .forEach(line => {
            String(line.code_seen)
                .split(/\s+/)
                .filter(code => code && !ownerOf(code))
                .forEach(code => counts.set(code, (counts.get(code) || 0) + 1));
        });
    return counts;
}

/**
 * Old IDs EarthRanger still knows: an ID that held reports record and no rhino has, whose
 * label in EarthRanger's rhino ID list names exactly one rhino of the register. Nothing is
 * changed; a person confirms each one.
 *
 * @param {Object} who The signed-in person.
 * @returns {Promise<{data: Object[]}>} Suggestions with code, label, lines, rhino_id, name.
 */
async function oldIdSuggestions(who) {
    const counts = unknownIds();
    if (counts.size === 0) {
        return { data: [] };
    }
    const choices = await erFor(who).choices(cfg('RHINO_ER_CHOICE_FIELD'));
    const rhinos = db().all('SELECT id, name FROM rhino');
    const plainWords = text =>
        String(text || '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
    const found = [];
    counts.forEach((lines, code) => {
        const choice = choices.find(c => String(c.value).toLowerCase() === code.toLowerCase());
        if (!choice) {
            return;
        }
        const label = ' ' + plainWords(choice.display) + ' ';
        const named = rhinos.filter(
            r => r.name && label.indexOf(' ' + plainWords(r.name) + ' ') >= 0
        );
        if (named.length === 1) {
            found.push({
                code,
                label: choice.display,
                lines,
                rhino_id: named[0].id,
                name: named[0].name
            });
        }
    });
    found.sort((a, b) => b.lines - a.lines || a.code.localeCompare(b.code));
    return { data: found };
}

/**
 * Keep the old IDs a person confirmed as old IDs of their rhinos. The held reports that
 * record them are released by the next "Check all again".
 *
 * @param {Object} who The signed-in person.
 * @param {{items: Array<{code: string, rhino_id: number}>}} body The confirmed IDs.
 * @returns {{data: {kept: number}}} How many were kept.
 */
function keepOldIds(who, body) {
    const items = Array.isArray(body.items) ? body.items : [];
    need(items.length > 0, 'err.nothingSelected');
    let kept = 0;
    db().tx(() => {
        items.forEach(item => {
            const code = str(item.code, 40);
            const rhinoId = Number(item.rhino_id);
            need(db().get('SELECT 1 FROM rhino WHERE id = ?', rhinoId), 'err.chooseRhino');
            if (ownerOf(code)) {
                return;
            }
            addCode({ rhinoId, code, kind: CODE_KIND.LEGACY, note: t('review.remembered') });
            db().audit({
                who,
                action: 'old ID kept',
                entity: 'rhino',
                entityId: rhinoId,
                after: { code },
                reason: t('review.rememberedFromEr')
            });
            kept += 1;
        });
    });
    return { data: { kept } };
}

/**
 * Tie a review line to the rhino a person chose.
 *
 * @param {Object} line The review line.
 * @param {{rhino_id: number, condition: *}} body The choice.
 * @returns {void}
 */
function linkReviewLine(line, body) {
    const rhinoId = Number(body.rhino_id);
    need(db().get('SELECT 1 FROM rhino WHERE id = ?', rhinoId), 'err.chooseRhino');
    let sighting = db().get('SELECT id FROM sighting WHERE er_serial = ?', line.er_serial);
    if (!sighting) {
        const made = db().run(
            'INSERT INTO sighting (er_serial, er_id, time, lat, lon, location, location_raw, ' +
                'place_id, place_dir, reported_by, created_by, files, imported_at) ' +
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            line.er_serial,
            line.er_id,
            line.time,
            line.lat,
            line.lon,
            places.lookup(line.location).label || line.location,
            line.location,
            places.lookup(line.location).place_id,
            places.lookup(line.location).dir,
            line.reported_by,
            line.created_by,
            line.files || null,
            nowText()
        );
        sighting = { id: Number(made.lastInsertRowid) };
    } else if (line.files) {
        db().run(
            'UPDATE sighting SET files = COALESCE(files, ?) WHERE id = ?',
            line.files,
            sighting.id
        );
    }
    db().run(
        'INSERT OR IGNORE INTO sighting_rhino (sighting_id, rhino_id, code_seen, condition) ' +
            'VALUES (?, ?, ?, ?)',
        sighting.id,
        rhinoId,
        line.code_seen || null,
        isMissing(body.condition) || body.condition === ''
            ? recordedCondition(line, line.code_seen || '')
            : condition(body.condition)
    );
}

module.exports = {
    rhinosIn,
    storeEvent,
    syncSightings,
    syncStatus,
    onSynced,
    photoFiles,
    maybeSync,
    listSightings,
    resolveReview,
    resolveMany,
    presentIn,
    localTime,
    historyOf,
    oldIdSuggestions,
    keepOldIds,
    KIND,
    REVIEW_STATE
};
