'use strict';
/**
 * Rhino Manager: the ID codes field staff pick in EarthRanger.
 *
 * Adults carry their notch number. A calf too small to notch carries its mother's notch, C and
 * its year of birth (a calf of 365 born in 2026 is 365-C-2026). Codes are never reused: once a
 * code has belonged to a rhino it stays in the register with the dates it was in use.
 *
 * @module codes
 */
const { cfg, db } = require('./context.js');

const KIND = { NOTCH: 'notch', CALF: 'calf', LEGACY: 'legacy' };
/** Letters, digits and dashes only, up to 30 characters. */
const CODE_PATTERN = /^[0-9A-Za-z-]{1,30}$/;
/** What ER accepts as the value of a dropdown choice: letters, digits and underscores. */
const ER_VALUE_PATTERN = /^[0-9A-Za-z_]+$/;
const ER_VALUE_OTHER = /[^0-9A-Za-z_]/g;

/**
 * The code of a calf too small to notch.
 *
 * @param {string} motherNotch The mother's notch number.
 * @param {string} dob The calf's date of birth, yyyy-mm-dd.
 * @returns {string} e.g. "365-C-2026".
 */
function calfCode(motherNotch, dob) {
    return String(cfg('CALF_CODE_PATTERN'))
        .replace('{mother}', motherNotch)
        .replace('{year}', String(dob).slice(0, 4));
}

/**
 * The code a rhino carries now (its notch if it has one, otherwise its calf code).
 *
 * @param {number} rhinoId The rhino.
 * @returns {Object|null} The rhino_code row.
 */
function currentCode(rhinoId) {
    const row = db().get(
        "SELECT * FROM rhino_code WHERE rhino_id = ? AND kind IN ('notch','calf') " +
            "AND valid_to IS NULL ORDER BY kind = 'notch' DESC LIMIT 1",
        rhinoId
    );
    return row || null;
}

/**
 * A rhino's notch number in use.
 *
 * @param {number} rhinoId The rhino.
 * @returns {string|null} The notch.
 */
function notchOf(rhinoId) {
    const row = db().get(
        "SELECT code FROM rhino_code WHERE rhino_id = ? AND kind = 'notch' AND valid_to IS NULL",
        rhinoId
    );
    return row ? row.code : null;
}

/**
 * What field staff see in ER's dropdown.
 *
 * @param {string} code The code.
 * @param {string} name The rhino's name.
 * @returns {string} e.g. "365 Name".
 */
function erLabel(code, name) {
    return code + ' ' + name;
}

/**
 * A code as ER accepts it for the value of a dropdown choice: ER takes letters, digits and
 * underscores only, so 365-C-2026 goes to ER as 365C2026. The label keeps the code as written.
 *
 * @param {string} code The code.
 * @returns {string} e.g. "365C2026".
 */
function erValue(code) {
    return String(code).replace(ER_VALUE_OTHER, '');
}

/**
 * True when ER would accept the text as the value of a choice.
 *
 * @param {string} value The value.
 * @returns {boolean} True when it holds letters, digits and underscores only.
 */
function isErValue(value) {
    return ER_VALUE_PATTERN.test(String(value));
}

/**
 * The code row a code or its ER value belongs to: the code as written first, then the code
 * whose ER value is the same, which is how a report from ER names a calf.
 *
 * @param {string} code The code or ER value.
 * @returns {Object|null} The rhino_code row.
 */
function codeRow(code) {
    const exact = db().get('SELECT * FROM rhino_code WHERE code = ?', code);
    if (exact) {
        return exact;
    }
    const wanted = erValue(code);
    const same = db()
        .all('SELECT * FROM rhino_code')
        .filter(row => erValue(row.code) === wanted);
    return same.length > 0 ? same[0] : null;
}

/**
 * The rhino a code belongs to, if any.
 *
 * @param {string} code The code, or the value ER holds for it.
 * @returns {Object|null} The rhino row.
 */
function ownerOf(code) {
    const row = codeRow(code);
    return row ? db().get('SELECT * FROM rhino WHERE id = ?', row.rhino_id) || null : null;
}

/**
 * True when no rhino has ever had this code, or one that reads the same in ER.
 *
 * @param {string} code The code.
 * @returns {boolean} True when free.
 */
function codeFree(code) {
    return !codeRow(code);
}

/**
 * Give a rhino a code. The caller checks the code is free.
 *
 * @param {Object} code The code to add.
 * @param {number} code.rhinoId The rhino.
 * @param {string} code.code The code.
 * @param {string} code.kind One of KIND.
 * @param {string} [code.from] First day in use.
 * @param {string} [code.label] ER label.
 * @param {string} [code.note] Note.
 * @returns {void}
 */
function addCode(code) {
    db().run(
        'INSERT INTO rhino_code (rhino_id, code, kind, valid_from, er_label, note) ' +
            'VALUES (?, ?, ?, ?, ?, ?)',
        code.rhinoId,
        code.code,
        code.kind,
        code.from || null,
        code.label || null,
        code.note || null
    );
}

/**
 * Stop using a code from a day on.
 *
 * @param {number} codeId The rhino_code row.
 * @param {string} day Last day in use.
 * @returns {void}
 */
function closeCode(codeId, day) {
    db().run('UPDATE rhino_code SET valid_to = ? WHERE id = ?', day, codeId);
}

module.exports = {
    KIND,
    CODE_PATTERN,
    calfCode,
    currentCode,
    notchOf,
    erLabel,
    erValue,
    isErValue,
    ownerOf,
    codeFree,
    addCode,
    closeCode
};
