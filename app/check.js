'use strict';
/**
 * Rhino Manager: checking and cleaning what people send.
 *
 * Everything that arrives from a page or from the gateway passes through these helpers before
 * it reaches the register. A refusal is a Refuse error carrying a message from the language
 * file, which is shown to the person as it is.
 *
 * @module check
 */
const { t } = require('./text.js');
const { isMissing } = require('./db.js');

const HTTP_BAD_REQUEST = 400;
const DEFAULT_MAX_CHARS = 500;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TRUE_VALUES = [true, 1, '1', 'true'];

/** A request Rhino Manager will not carry out, with the reason for the person. */
class Refuse extends Error {
    /**
     * @param {string} message Text for the person.
     * @param {number} [status] HTTP status (400 when left out).
     */
    constructor(message, status) {
        super(message);
        this.status = status || HTTP_BAD_REQUEST;
    }
}

/**
 * Refuse unless a condition holds.
 *
 * @param {*} condition Anything truthy passes.
 * @param {string} key Language key of the refusal.
 * @param {Object} [vars] Values for the message.
 * @returns {void}
 * @throws {Refuse} When the condition fails.
 */
function need(condition, key, vars) {
    if (!condition) {
        throw new Refuse(t(key, vars));
    }
}

/**
 * True for a real calendar date written yyyy-mm-dd.
 *
 * @param {*} value Anything.
 * @returns {boolean} True for a valid date.
 */
function isDate(value) {
    return (
        typeof value === 'string' &&
        DATE_PATTERN.test(value) &&
        !isNaN(Date.parse(value + 'T00:00:00Z'))
    );
}

/**
 * An optional date.
 *
 * @param {*} value What was sent.
 * @param {string} what Name of the field, for the refusal.
 * @returns {string|null} The date, or null when empty.
 */
function optDate(value, what) {
    if (isMissing(value) || value === '') {
        return null;
    }
    need(isDate(value), 'err.badDate', { what });
    return value;
}

/**
 * Optional text, trimmed and cut to a length.
 *
 * @param {*} value What was sent.
 * @param {number} [max] Longest allowed (500 when left out).
 * @returns {string|null} The text, or null when empty.
 */
function str(value, max) {
    if (isMissing(value)) {
        return null;
    }
    const text = String(value).trim();
    return text ? text.slice(0, max || DEFAULT_MAX_CHARS) : null;
}

/**
 * An optional number.
 *
 * @param {*} value What was sent.
 * @returns {number|null} The number, or null when empty or not a number.
 */
function num(value) {
    if (isMissing(value) || value === '') {
        return null;
    }
    const n = Number(value);
    return isFinite(n) ? n : null;
}

/**
 * A yes/no as 1 or 0 for the database.
 *
 * @param {*} value What was sent.
 * @returns {number} 1 for yes, 0 otherwise.
 */
function bool(value) {
    return TRUE_VALUES.indexOf(value) >= 0 ? 1 : 0;
}

/**
 * Check a value against a list of allowed values.
 *
 * @param {*} value What was sent.
 * @param {string[]} allowed The allowed values.
 * @param {string} key Language key of the refusal.
 * @returns {*} The value.
 */
function oneOf(value, allowed, key) {
    need(allowed.indexOf(value) >= 0, key, { allowed: allowed.join(', ') });
    return value;
}

/**
 * A plain copy of a database row (node:sqlite rows have no prototype).
 *
 * @param {Object|null} row The row.
 * @returns {Object|null} A plain object.
 */
function plain(row) {
    return isMissing(row) ? row : JSON.parse(JSON.stringify(row));
}

/**
 * Only some keys of an object.
 *
 * @param {Object} obj The object.
 * @param {string[]} keys Keys to keep.
 * @returns {Object} A new object.
 */
function pick(obj, keys) {
    const out = {};
    keys.forEach(key => {
        out[key] = obj[key];
    });
    return out;
}

module.exports = { Refuse, need, isDate, optDate, str, num, bool, oneOf, plain, pick, isMissing };
