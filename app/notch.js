'use strict';
/**
 * Rhino Manager: ear-notch numbering patterns.
 *
 * A notch number is the sum of the values of the notches and holes cut in a rhino's ears.
 * Each range state gives the positions on the ear its own values, so a number that can be
 * cut under one pattern cannot always be cut under another. The values below are those of
 * the diagrams in the WWF Rhino Monitoring Handbook ("Various ear notch patterns used
 * across African rhino range state"). A value listed twice is a position that can be
 * notched twice.
 *
 * @module notch
 */

/** Position values per pattern; left ear first, then right ear. */
const PATTERNS = {
    botswana: [1, 1, 2, 4, 100, 10, 10, 20, 40, 200],
    kruger: [1, 2, 4, 100, 10, 20, 40, 200],
    kwazulu_natal: [1, 2, 4, 100, 10, 20, 40, 200],
    eastern_cape: [1, 2, 4, 8, 100, 10, 20, 40, 80, 200],
    kenya: [1, 1, 3, 5, 100, 10, 10, 30, 50, 200],
    namibia: [1, 1, 3, 5, 100, 10, 10, 30, 50, 200],
    zimbabwe: [1, 1, 3, 5, 100, 800, 10, 10, 30, 50, 200, 400]
};
const PLAIN_NUMBER = /^\d{1,4}$/;
const sums = {};

/**
 * Every number that can be cut under a pattern.
 *
 * @param {string} pattern A key of PATTERNS.
 * @returns {Set<number>} The numbers.
 */
function possible(pattern) {
    if (!sums[pattern]) {
        let found = new Set([0]);
        PATTERNS[pattern].forEach(value => {
            const next = new Set(found);
            found.forEach(sum => next.add(sum + value));
            found = next;
        });
        found.delete(0);
        sums[pattern] = found;
    }
    return sums[pattern];
}

/**
 * True when the text is a notch number: digits only.
 *
 * @param {string} text What was written.
 * @returns {boolean} True for a plain number.
 */
function isNumber(text) {
    return PLAIN_NUMBER.test(String(text || '').trim());
}

/**
 * True when a notch number can be cut under a pattern.
 *
 * @param {string} pattern A key of PATTERNS; an unknown or empty pattern fits everything.
 * @param {string} number The notch number.
 * @returns {boolean} True when it fits.
 */
function fits(pattern, number) {
    if (!PATTERNS[pattern]) {
        return true;
    }
    return isNumber(number) && possible(pattern).has(Number(number));
}

/**
 * The patterns under which every one of the numbers can be cut.
 *
 * @param {string[]} numbers Notch numbers.
 * @returns {string[]} Keys of PATTERNS.
 */
function patternsFitting(numbers) {
    return Object.keys(PATTERNS).filter(pattern => numbers.every(n => fits(pattern, n)));
}

module.exports = { PATTERNS, isNumber, fits, patternsFitting };
