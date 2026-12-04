'use strict';
/**
 * Rhino Manager: the words shown to people.
 *
 * Every message a person can see lives in app/lang/<language>.json, never in the code, so a
 * reserve can translate Rhino Manager (for example into Setswana) without touching the program.
 * Keys are grouped by where they are used: "err." for refusals, "warn." for warnings,
 * "ui." for the pages, "cli." for the command line.
 *
 * @module text
 */
const fs = require('fs');
const path = require('path');

const LANG_DIR = path.join(__dirname, 'lang');
const DEFAULT_LANGUAGE = 'en-GB';

let strings = {};
let language = DEFAULT_LANGUAGE;

/**
 * Load a language file. The default language is always loaded first, so a key missing from a
 * partial translation still shows in English rather than as a bare key.
 *
 * @param {string} [lang] Language code such as "en-GB"; the file is app/lang/<lang>.json.
 * @returns {string} The language now in use.
 */
function load(lang) {
    const wanted = lang || DEFAULT_LANGUAGE;
    const base = readLanguage(DEFAULT_LANGUAGE);
    const extra = wanted === DEFAULT_LANGUAGE ? {} : readLanguage(wanted);
    strings = Object.assign({}, base, extra);
    language = Object.keys(extra).length > 0 ? wanted : DEFAULT_LANGUAGE;
    return language;
}

/**
 * Read one language file.
 *
 * @param {string} lang Language code.
 * @returns {Object<string, string>} The strings, or an empty object when the file is missing.
 */
function readLanguage(lang) {
    // only letters, digits and dashes: a language code can never point outside app/lang
    if (!/^[A-Za-z0-9-]{2,20}$/.test(lang)) {
        return {};
    }
    const file = path.join(LANG_DIR, lang + '.json');
    if (!fs.existsSync(file)) {
        return {};
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Give the text for a key, with {name} placeholders filled in.
 *
 * @param {string} key Key in the language file, e.g. "err.noRhino".
 * @param {Object<string, *>} [vars] Values for the placeholders.
 * @returns {string} The text, or the key itself when it is missing, so a gap is visible
 *     rather than silent.
 */
function t(key, vars) {
    const text = Object.prototype.hasOwnProperty.call(strings, key) ? strings[key] : key;
    if (!vars) {
        return text;
    }
    return text.replace(/\{(\w+)\}/g, (whole, name) => {
        return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole;
    });
}

/**
 * The strings the pages need (the "ui." keys).
 *
 * @returns {Object<string, string>} Keys without the "ui." prefix.
 */
function forPages() {
    const out = {};
    Object.keys(strings).forEach(key => {
        if (key.indexOf('ui.') === 0) {
            out[key.slice(3)] = strings[key];
        }
    });
    return out;
}

/**
 * The language in use.
 *
 * @returns {string} Language code.
 */
function current() {
    return language;
}

load(DEFAULT_LANGUAGE);

module.exports = { load, t, forPages, current, DEFAULT_LANGUAGE };
