'use strict';
/**
 * Rhino Manager: ear-notch numbering patterns.
 *
 * A notch number is the sum of the values of the notches and holes cut in a rhino's ears.
 * Each range state gives the positions on the ear its own values, so a number that can be
 * cut under one pattern cannot always be cut under another. The values below are those of
 * the diagrams in the WWF Rhino Monitoring Handbook ("Various ear notch patterns used
 * across African rhino range state"). A value listed twice is a position that can be
 * notched twice. "botswana_2007" is the sample in Monitoring Botswana Rhino (Kalahari
 * Conservation Society, 2007), which gives the positions 1, 3 and 5 and one notch each.
 *
 * A blend is for a reserve that holds rhinos notched under another pattern, after an
 * introduction: the numbers of every pattern in the blend are accepted, and new numbers
 * are given out under the reserve's own pattern only.
 *
 * @module notch
 */

/** Position values per pattern; left ear first, then right ear. */
const PATTERNS = {
    botswana: [1, 1, 2, 4, 100, 10, 10, 20, 40, 200],
    botswana_tip: [1, 1, 2, 4, 100, 10, 10, 20, 40, 200],
    botswana_2007: [1, 3, 5, 100, 10, 30, 50, 200],
    kruger: [1, 2, 4, 100, 10, 20, 40, 200],
    kwazulu_natal: [1, 2, 4, 100, 10, 20, 40, 200],
    eastern_cape: [1, 2, 4, 8, 100, 10, 20, 40, 80, 200],
    kenya: [1, 1, 3, 5, 100, 10, 10, 30, 50, 200],
    namibia: [1, 1, 3, 5, 100, 10, 10, 30, 50, 200],
    zimbabwe: [1, 1, 3, 5, 100, 800, 10, 10, 30, 50, 200, 400]
};
/**
 * Where each mark of a pattern is cut. A notch is a place along the ear's edge, from the
 * base next to the head (0) through the tip (120) and along the top edge (160); a hole is
 * {x, y} in hundredths of the ear's box. A pattern left out here, or a mark given null, is
 * placed evenly: notches from the base to the tip, holes down the middle of the ear.
 */
const PLACES = {
    botswana_tip: [27, 39, 75, 157, { x: 38, y: 49 }, 27, 39, 75, 157, { x: 38, y: 49 }]
};
/** Blends: the reserve's own pattern (home) and the patterns of rhinos brought in. */
const BLENDS = {
    botswana_south_africa: { home: 'botswana', also: ['kruger', 'kwazulu_natal', 'eastern_cape'] },
    botswana_tip_south_africa: {
        home: 'botswana_tip',
        also: ['kruger', 'kwazulu_natal', 'eastern_cape']
    },
    kruger_botswana: { home: 'kruger', also: ['botswana'] },
    kwazulu_natal_botswana: { home: 'kwazulu_natal', also: ['botswana'] },
    eastern_cape_botswana: { home: 'eastern_cape', also: ['botswana'] }
};
/** Every choice for the setting: the patterns, then the blends. */
const CHOICES = Object.keys(PATTERNS).concat(Object.keys(BLENDS));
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
 * The single patterns a choice stands for: itself, or every pattern of a blend.
 *
 * @param {string} choice A key of PATTERNS or BLENDS.
 * @returns {string[]} Keys of PATTERNS; empty for an unknown or empty choice.
 */
function patternsOf(choice) {
    if (PATTERNS[choice]) {
        return [choice];
    }
    return BLENDS[choice] ? [BLENDS[choice].home].concat(BLENDS[choice].also) : [];
}

/**
 * The pattern new notch numbers are given out under: the reserve's own.
 *
 * @param {string} choice A key of PATTERNS or BLENDS.
 * @returns {string|null} A key of PATTERNS; null for an unknown or empty choice.
 */
function homeOf(choice) {
    if (PATTERNS[choice]) {
        return choice;
    }
    return BLENDS[choice] ? BLENDS[choice].home : null;
}

/**
 * True when a notch number can be cut under a pattern, or under any pattern of a blend.
 *
 * @param {string} choice A key of PATTERNS or BLENDS; an unknown or empty one fits everything.
 * @param {string} number The notch number.
 * @returns {boolean} True when it fits.
 */
function fits(choice, number) {
    const patterns = patternsOf(choice);
    if (patterns.length === 0) {
        return true;
    }
    return isNumber(number) && patterns.some(p => possible(p).has(Number(number)));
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

module.exports = {
    PATTERNS,
    PLACES,
    BLENDS,
    CHOICES,
    isNumber,
    fits,
    homeOf,
    patternsOf,
    patternsFitting
};
