'use strict';
/**
 * Rhino Manager: reading and changing the settings from the Settings page.
 *
 * Superusers can change how Rhino Manager behaves without editing data/settings.json by
 * hand. Every value is checked, the change takes effect at once, and it is written to the
 * change log with what it was before. The EarthRanger address and the port are shown but not
 * changed here: a wrong value would lock everyone out.
 *
 * @module settings
 */
const fs = require('fs');
const path = require('path');
const { state, cfg, db } = require('./context.js');
const { Refuse, need } = require('./check.js');
const { setOffset } = require('./db.js');
const text = require('./text.js');

const LANG_DIR = path.join(__dirname, 'lang');
const { CHOICES: NOTCH_CHOICES } = require('./notch.js');
const AGE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F'];
/** The settings that can be changed, each with the check that makes it safe. */
const EDITABLE = {
    RESERVE_NAME: value => textOf(value, 80, true),
    TZ_OFFSET_HOURS: value => numberIn(value, -12, 14),
    LANGUAGE: value => oneOf(value, languages()),
    RHINO_BACKUP_FOLDER: value => folder(value),
    RHINO_BACKUP_HOUR: value => numberIn(value, 0, 23),
    RHINO_BACKUP_KEEP: value => numberIn(value, 1, 365),
    RHINO_SYNC_MINUTES: value => numberIn(value, 1, 1440),
    SESSION_IDLE_MINUTES: value => numberIn(value, 5, 480),
    RHINO_MAX_KMH: value => numberIn(value, 0, 60),
    RHINO_SIGHTING_TYPES: value => formList(value),
    RHINO_MORTALITY_EVENT_TYPE: value => textOf(value, 80, false),
    RHINO_ER_CHOICE_FIELD: value => matching(value, /^[a-z0-9_]{2,60}$/),
    NOTCH_FROM_CLASS: value => oneOf(value, AGE_CLASSES),
    DEHORN_FROM_CLASS: value => oneOf(value, AGE_CLASSES),
    DEHORN_INTERVAL_MONTHS: value => numberIn(value, 0, 120),
    NOTCH_PATTERN: value => oneOf(value || '', [''].concat(NOTCH_CHOICES)),
    RHINO_ONBEHALF_ACCOUNTS: value => nameList(value),
    RHINO_PRESENT_LABEL: value => matching(String(value || '').trim(), /^[A-Za-z][A-Za-z ]{1,30}$/),
    RHINO_PLUGIN_BREPP: value => value === true,
    ER_LIST_WITH_CHANGES: value => value !== false,
    OFFLINE_DAYS: value => numberIn(value, 0, 90),
    EMBED_ORIGINS: value => originList(value),
    REACH: value => oneOf(value, ['pc', 'tailscale']),
    PHONE_ADDRESS: value =>
        matching(String(value || '').trim(), /^(https:\/\/[a-z0-9.-]{3,200})?$/),
    EAR_SIDES: value => oneOf(value, ['rhino', 'viewer']),
    UPDATE_URL: value => matching(String(value || '').trim(), /^(https:\/\/[^\s]{4,300})?$/),
    // dashes from a pattern set before 1.4.3 are dropped: ER takes none in a value
    CALF_CODE_PATTERN: value =>
        matching(
            String(value || '').replace(/-/g, ''),
            /^(?=.*\{mother\})(?=.*\{year\})[A-Za-z0-9{}_]{8,40}$/
        )
};

/**
 * A list of people's names, from a list or from text with one name per line or separated by
 * semicolons.
 *
 * @param {string[]|string} value The names.
 * @returns {string[]} Names, each once.
 */
function nameList(value) {
    const MAX_NAMES = 50;
    const names = (Array.isArray(value) ? value : String(value || '').split(/[;\n]/))
        .map(name => String(name).replace(/\s+/g, ' ').trim())
        .filter(Boolean);
    if (names.length > MAX_NAMES || names.some(name => name.length > 80)) {
        throw new Error('bad');
    }
    return Array.from(new Set(names));
}

/**
 * A list of web addresses of dashboards, each reduced to its origin (scheme, host and port).
 *
 * @param {string[]|string} value The addresses, as a list or one per line.
 * @returns {string[]} Origins, each once.
 */
function originList(value) {
    const MAX_ORIGINS = 5;
    const origins = (Array.isArray(value) ? value : String(value || '').split(/\n/))
        .map(line => String(line).trim())
        .filter(Boolean)
        .map(line => {
            const url = new URL(line);
            if (url.protocol !== 'https:' && url.protocol !== 'http:') {
                throw new Error('bad');
            }
            return url.origin;
        });
    if (origins.length > MAX_ORIGINS) {
        throw new Error('bad');
    }
    return Array.from(new Set(origins));
}

/**
 * The languages Rhino Manager has words for.
 *
 * @returns {string[]} Language codes.
 */
function languages() {
    return fs
        .readdirSync(LANG_DIR)
        .filter(f => f.endsWith('.json'))
        .map(f => f.slice(0, -'.json'.length))
        .sort();
}

/**
 * Text, trimmed and limited.
 *
 * @param {*} value What was sent.
 * @param {number} max Longest allowed.
 * @param {boolean} required Refuse when empty.
 * @returns {string} The text.
 */
function textOf(value, max, required) {
    const out = String(value === null || value === undefined ? '' : value).trim();
    if ((required && !out) || out.length > max) {
        throw new Error('bad');
    }
    return out;
}

/**
 * A whole number in a range.
 *
 * @param {*} value What was sent.
 * @param {number} min Lowest allowed.
 * @param {number} max Highest allowed.
 * @returns {number} The number.
 */
function numberIn(value, min, max) {
    const n = Number(value);
    if (value === '' || value === null || !isFinite(n) || n < min || n > max) {
        throw new Error('bad');
    }
    return n;
}

/**
 * One of a list of values.
 *
 * @param {*} value What was sent.
 * @param {string[]} allowed The allowed values.
 * @returns {string} The value.
 */
function oneOf(value, allowed) {
    if (allowed.indexOf(value) < 0) {
        throw new Error('bad');
    }
    return value;
}

/**
 * Text that fits a pattern.
 *
 * @param {*} value What was sent.
 * @param {RegExp} pattern The pattern.
 * @returns {string} The text.
 */
function matching(value, pattern) {
    const out = String(value || '').trim();
    if (!pattern.test(out)) {
        throw new Error('bad');
    }
    return out;
}

/**
 * A list of ER form names.
 *
 * @param {*} value What was sent.
 * @returns {string[]} The names.
 */
function formList(value) {
    if (!Array.isArray(value) || value.length === 0 || value.length > 20) {
        throw new Error('bad');
    }
    return value.map(v => matching(v, /^[A-Za-z0-9_]{2,80}$/));
}

/**
 * A backup folder: empty for none, otherwise a full path Rhino Manager can write to.
 *
 * @param {*} value What was sent.
 * @returns {string} The folder.
 */
function folder(value) {
    const out = String(value || '').trim();
    if (!out) {
        return '';
    }
    if (!path.isAbsolute(out)) {
        throw new Error('bad');
    }
    fs.mkdirSync(out, { recursive: true });
    const probe = path.join(out, '.rhino-manager-check');
    fs.writeFileSync(probe, 'check');
    fs.unlinkSync(probe);
    return out;
}

/**
 * The settings as the Settings page shows them.
 *
 * @returns {Object} Editable values, read-only facts and the choices for dropdowns.
 */
function read() {
    const values = {};
    Object.keys(EDITABLE).forEach(key => {
        values[key] = cfg(key);
    });
    if (values.SESSION_IDLE_MINUTES === undefined) {
        values.SESSION_IDLE_MINUTES = 30;
    }
    return {
        values,
        fixed: {
            er_address: cfg('ER_BASE_URL'),
            port: state.settings.PORT,
            data_folder: state.dataDir,
            last_backup: db().meta('last_backup')
        },
        languages: languages(),
        age_classes: AGE_CLASSES,
        notch_patterns: NOTCH_CHOICES
    };
}

/**
 * Check and save changed settings. Only settings that differ are saved and logged.
 *
 * @param {Object} who The signed-in person.
 * @param {{values: Object}} body The new values.
 * @returns {{data: Object}} The settings after saving.
 */
function save(who, body) {
    const sent = body.values || {};
    const before = {};
    const after = {};
    Object.keys(EDITABLE)
        .filter(key => sent[key] !== undefined)
        .forEach(key => {
            let clean;
            try {
                clean = EDITABLE[key](sent[key]);
            } catch (err) {
                throw new Refuse(text.t('settings.err.' + key, { reason: err.message }));
            }
            if (JSON.stringify(clean) !== JSON.stringify(cfg(key))) {
                before[key] = cfg(key);
                after[key] = clean;
            }
        });
    need(Object.keys(after).length > 0, 'err.nothingToChange');
    const file = path.join(state.dataDir, 'settings.json');
    const onDisk = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    fs.writeFileSync(file, JSON.stringify(Object.assign(onDisk, after), null, 4));
    Object.assign(state.settings, after);
    setOffset(cfg('TZ_OFFSET_HOURS'));
    text.load(cfg('LANGUAGE'));
    db().tx(() =>
        db().audit({ who, action: 'change settings', entity: 'settings', before, after })
    );
    return { data: read() };
}

/**
 * EarthRanger's forms, for choosing the sighting and mortality forms.
 *
 * @param {import('./er.js').ER} er The person's connection.
 * @returns {Promise<Object[]>} Forms with value, display, category and whether they are active.
 */
async function erForms(er) {
    const types = await er.eventTypes();
    return types
        .map(x => ({
            value: x.value,
            display: x.display,
            category: x.category,
            active: x.is_active !== false
        }))
        .sort((a, b) => String(a.display).localeCompare(String(b.display)));
}

module.exports = { read, save, erForms, EDITABLE };
