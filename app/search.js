'use strict';
/**
 * Rhino Manager: search.
 *
 * One search box finds anything in the register: rhinos by name (also misspelt), by any code
 * they have ever had (including old ER values such as "237B"), by mother; sightings by place,
 * reporter or ER number; mortalities by cause or case number; sightings waiting for review;
 * and, for superusers, the change log.
 *
 * Plain words are understood as filters, so "females class E born 2017" or "orphans",
 * "dead 2026" and "not seen 30 days" work as people would say them. The answer says how the
 * search was understood, so a person can see why they got what they got.
 *
 * @module search
 */
const { db } = require('./context.js');
const { list } = require('./register.js');
const { today } = require('./db.js');

const MAX_QUERY_CHARS = 200;
const MAX_RHINOS = 40;
const MAX_SIGHTINGS = 60;
const MAX_OTHERS = 30;
const MIN_WORD_CHARS = 2;
const MS_PER_DAY = 86400000;
const DEFAULT_NOT_SEEN_DAYS = 14;
/** Scores of the ways a word can match a rhino; higher is a better match. */
const SCORE = {
    CODE: 100,
    NAME: 95,
    OLD_CODE: 85,
    NAME_START: 80,
    CODE_START: 70,
    NAME_CLOSE: 60,
    MOTHER: 40,
    TEXT: 20
};
/** The lowest score at which a word is taken to name a rhino. */
const RHINO_WORD = SCORE.NAME_CLOSE;
const SEX_WORDS = {
    male: 'M',
    males: 'M',
    bull: 'M',
    bulls: 'M',
    female: 'F',
    females: 'F',
    cow: 'F',
    cows: 'F'
};
const STATUS_WORDS = {
    alive: ['alive'],
    living: ['alive'],
    dead: ['dead', 'presumed_dead'],
    died: ['dead', 'presumed_dead'],
    mortality: ['dead', 'presumed_dead'],
    mortalities: ['dead', 'presumed_dead'],
    presumed: ['presumed_dead'],
    removed: ['removed'],
    translocated: ['removed'],
    sold: ['removed']
};
const GROUP_WORDS = {
    calf: ['A', 'B', 'C'],
    calves: ['A', 'B', 'C'],
    subadult: ['D'],
    subadults: ['D'],
    adult: ['E', 'F'],
    adults: ['E', 'F']
};
const ORPHAN_WORDS = ['orphan', 'orphans', 'orphaned'];
/** Words that carry no meaning in a search. */
// prettier-ignore
const STOP_WORDS = [
    'the', 'a', 'an', 'of', 'in', 'at', 'and', 'all', 'show', 'me', 'with', 'for', 'rhino',
    'rhinos',
    'by', 'on', 'born', 'year', 'from', 'since', 'who', 'which', 'are', 'is', 'was', 'were', 'that',
    'has', 'have', 'last', 'list', 'find', 'any', 'every'
];
const YEAR_PATTERN = /^(19|20)\d{2}$/;
/** Other words for a field in a field:value search. */
const FIELD_ALIASES = { notch: 'code', id: 'code' };
const AGE_CLASS_PATTERN = /^[a-f]$/;

/**
 * Letters and digits only, lower case, for comparing codes ("365-C-2026" and "365c2026").
 *
 * @param {string} text Any text.
 * @returns {string} The bare form.
 */
function bare(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

/**
 * How many single-letter changes (add, remove, change, swap two neighbours) turn one word into
 * another (Damerau-Levenshtein, restricted). Used to forgive misspelt names such as "Ntlha".
 *
 * @param {string} a One word.
 * @param {string} b The other.
 * @returns {number} The number of changes.
 */
function editDistance(a, b) {
    const rows = [];
    for (let i = 0; i <= a.length; i += 1) {
        rows.push([i]);
    }
    for (let j = 1; j <= b.length; j += 1) {
        rows[0][j] = j;
    }
    for (let i = 1; i <= a.length; i += 1) {
        for (let j = 1; j <= b.length; j += 1) {
            rows[i][j] = editStep({ rows, a, b, i, j });
        }
    }
    return rows[a.length][b.length];
}

/**
 * One cell of the edit-distance table.
 *
 * @param {Object} cell The table, the two words and the position.
 * @returns {number} The distance up to this cell.
 */
function editStep(cell) {
    const { rows, a, b, i, j } = cell;
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    let best = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
    const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
    if (swapped) {
        best = Math.min(best, rows[i - 2][j - 2] + 1);
    }
    return best;
}

/**
 * True when a word is close enough to a name to be taken as a misspelling of it: one change
 * for words of four letters or more; two when the word has seven letters or more, or five or
 * more and starts with the same letter as the name (e.g. "Tembo" for Thembo).
 *
 * @param {string} word The word.
 * @param {string} name The name, lower case.
 * @returns {boolean} True when close.
 */
function isCloseTo(word, name) {
    if (word.length < 4) {
        return false;
    }
    const sameStart = word.charAt(0) === name.charAt(0);
    const allowed = word.length >= 7 || (word.length >= 5 && sameStart) ? 2 : 1;
    return editDistance(word, name) <= allowed;
}

/* ---------- understanding the question ---------- */

/**
 * Split a question into filters and the words left to look for.
 *
 * @param {string} query What was typed.
 * @returns {{filters: Object, words: string[]}} The filters and remaining words.
 */
function understand(query) {
    const raw = String(query || '')
        .slice(0, MAX_QUERY_CHARS)
        .toLowerCase();
    const filters = {
        sex: null,
        classes: null,
        statuses: null,
        orphan: false,
        year: null,
        notSeenDays: null,
        fields: {}
    };
    const words = [];
    // field:value pairs first, e.g. code:237 place:"piets dam"
    const pairs = Array.from(raw.matchAll(/(\w+):(?:"([^"]*)"|(\S+))/g));
    pairs.forEach(pair => {
        // notch:237 and id:237 mean the same as code:237
        const field = FIELD_ALIASES[pair[1].toLowerCase()] || pair[1];
        filters.fields[field] = pair[2] === undefined ? pair[3] : pair[2];
    });
    const rest = raw.replace(/(\w+):(?:"([^"]*)"|(\S+))/g, ' ');
    const tokens = rest.split(/[\s,;]+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i += 1) {
        i += readToken(tokens, i, { filters, words });
    }
    return { filters, words };
}

/**
 * Read one word of the question (and the word after it, where they belong together).
 *
 * @param {string[]} tokens All words.
 * @param {number} i Which word.
 * @param {{filters: Object, words: string[]}} out Filters and words, added to.
 * @returns {number} How many extra words were used (0 or more).
 */
function readToken(tokens, i, out) {
    const word = tokens[i];
    const next = tokens[i + 1] || '';
    const { filters } = out;
    if (word === 'class' && AGE_CLASS_PATTERN.test(next)) {
        filters.classes = [next.toUpperCase()];
        return 1;
    }
    if (word === 'not' && next === 'seen') {
        return readNotSeen(tokens, i, filters);
    }
    if (word === 'in' && next === 'care') {
        filters.orphan = true;
        return 1;
    }
    if (Object.prototype.hasOwnProperty.call(SEX_WORDS, word)) {
        filters.sex = SEX_WORDS[word];
    } else if (Object.prototype.hasOwnProperty.call(STATUS_WORDS, word)) {
        filters.statuses = STATUS_WORDS[word];
    } else if (Object.prototype.hasOwnProperty.call(GROUP_WORDS, word)) {
        filters.classes = GROUP_WORDS[word];
    } else if (ORPHAN_WORDS.indexOf(word) >= 0) {
        filters.orphan = true;
    } else if (YEAR_PATTERN.test(word)) {
        filters.year = word;
    } else if (STOP_WORDS.indexOf(word) < 0 && word.length >= MIN_WORD_CHARS) {
        out.words.push(word);
    } else if (/^\d$/.test(word)) {
        out.words.push(word);
    }
    return 0;
}

/**
 * Read "not seen", optionally followed by a number of days ("not seen 30 days").
 *
 * @param {string[]} tokens All words.
 * @param {number} i Where "not" is.
 * @param {Object} filters Filters, added to.
 * @returns {number} How many extra words were used.
 */
function readNotSeen(tokens, i, filters) {
    const days = Number(tokens[i + 2]);
    if (!isFinite(days) || days <= 0) {
        filters.notSeenDays = DEFAULT_NOT_SEEN_DAYS;
        return 1;
    }
    filters.notSeenDays = days;
    return tokens[i + 3] === 'days' ? 3 : 2;
}

/* ---------- rhinos ---------- */

/**
 * Every code each rhino has had, current and old.
 *
 * @returns {Map<number, Object[]>} Codes by rhino.
 */
function codesByRhino() {
    const byRhino = new Map();
    db()
        .all('SELECT rhino_id, code, kind, valid_to FROM rhino_code')
        .forEach(row => {
            if (!byRhino.has(row.rhino_id)) {
                byRhino.set(row.rhino_id, []);
            }
            byRhino.get(row.rhino_id).push(row);
        });
    return byRhino;
}

/** Which kinds of match each field:value search allows. */
const FIELD_MATCHES = {
    code: ['code', 'oldCode'],
    name: ['name', 'nameClose'],
    mother: ['mother']
};

/**
 * How well one search term matches one rhino. A term from a field:value pair (code:, name:,
 * mother:) only counts when it matches that field.
 *
 * @param {{word: string, field: (string|null)}} term The term.
 * @param {Object} rhino The rhino (with `codes`).
 * @returns {{score: number, why: string, detail: string}|null} The best match, or null.
 */
function matchTerm(term, rhino) {
    if (term.field === 'mother') {
        const mother = String(rhino.mother_name || rhino.mother_external || '').toLowerCase();
        const detail = rhino.mother_name || rhino.mother_external;
        return mother.indexOf(term.word) === 0
            ? { score: SCORE.MOTHER, why: 'mother', detail }
            : null;
    }
    const match = matchRhino(term.word, rhino);
    if (!match || !term.field) {
        return match;
    }
    return FIELD_MATCHES[term.field].indexOf(match.why) >= 0 ? match : null;
}

/**
 * How well one word (or two words together, e.g. "mma g") matches one rhino.
 *
 * @param {string} word The word.
 * @param {Object} rhino The rhino (with `codes`).
 * @returns {{score: number, why: string, detail: string}|null} The best match, or null.
 */
function matchRhino(word, rhino) {
    const name = rhino.name.toLowerCase();
    const bareWord = bare(word);
    const found = [];
    rhino.codes.forEach(code => {
        const bareCode = bare(code.code);
        if (bareCode === bareWord) {
            const current = !code.valid_to && code.kind !== 'legacy';
            found.push({
                score: current ? SCORE.CODE : SCORE.OLD_CODE,
                why: current ? 'code' : 'oldCode',
                detail: code.code
            });
        } else if (bareWord.length >= 3 && bareCode.indexOf(bareWord) === 0) {
            found.push({ score: SCORE.CODE_START, why: 'code', detail: code.code });
        }
    });
    if (name === word) {
        found.push({ score: SCORE.NAME, why: 'name', detail: rhino.name });
    } else if (word.length >= 2 && name.indexOf(word) === 0) {
        found.push({ score: SCORE.NAME_START, why: 'name', detail: rhino.name });
    } else if (isCloseTo(word, name)) {
        found.push({ score: SCORE.NAME_CLOSE, why: 'nameClose', detail: rhino.name });
    }
    const mother = String(rhino.mother_name || rhino.mother_external || '').toLowerCase();
    if (mother && word.length >= 3 && mother.indexOf(word) === 0) {
        found.push({
            score: SCORE.MOTHER,
            why: 'mother',
            detail: rhino.mother_name || rhino.mother_external
        });
    }
    const text = [rhino.notes, rhino.origin_text, rhino.dob_text].join(' ').toLowerCase();
    if (word.length >= 3 && text.indexOf(word) >= 0) {
        found.push({ score: SCORE.TEXT, why: 'notes', detail: '' });
    }
    return found.reduce((best, m) => (!best || m.score > best.score ? m : best), null);
}

/**
 * Join neighbouring words that together make a rhino's name ("mma" "g" makes "mma g").
 *
 * @param {string[]} words The words.
 * @param {Object[]} rhinos The rhinos.
 * @returns {string[]} The words, with such pairs joined.
 */
function joinNames(words, rhinos) {
    const names = rhinos.map(r => r.name.toLowerCase());
    const out = [];
    for (let i = 0; i < words.length; i += 1) {
        const pair = words[i] + ' ' + (words[i + 1] || '');
        if (i + 1 < words.length && names.indexOf(pair) >= 0) {
            out.push(pair);
            i += 1;
        } else {
            out.push(words[i]);
        }
    }
    return out;
}

/**
 * True when a rhino passes the filters.
 *
 * @param {Object} rhino The rhino (with age_class).
 * @param {Object} filters From understand().
 * @returns {boolean} True when it passes.
 */
function passes(rhino, filters) {
    if (filters.sex && rhino.sex !== filters.sex) {
        return false;
    }
    if (filters.classes && filters.classes.indexOf(rhino.age_class) < 0) {
        return false;
    }
    if (filters.statuses && filters.statuses.indexOf(rhino.status) < 0) {
        return false;
    }
    if (filters.orphan && !rhino.orphan) {
        return false;
    }
    if (filters.year && !yearMatches(rhino, filters)) {
        return false;
    }
    if (filters.notSeenDays) {
        const days = rhino.last_seen
            ? (Date.parse(today()) - Date.parse(rhino.last_seen.slice(0, 10))) / MS_PER_DAY
            : Infinity;
        return rhino.status === 'alive' && days > filters.notSeenDays;
    }
    return true;
}

/**
 * The year filter: born that year, or, when searching for the dead, died that year.
 *
 * @param {Object} rhino The rhino.
 * @param {Object} filters From understand().
 * @returns {boolean} True when the year fits.
 */
function yearMatches(rhino, filters) {
    if (filters.statuses && filters.statuses.indexOf('alive') < 0) {
        return String(rhino.date_of_death || '').slice(0, 4) === filters.year;
    }
    return String(rhino.dob || '').slice(0, 4) === filters.year;
}

/**
 * Find rhinos.
 *
 * @param {{filters: Object, words: string[]}} question From understand().
 * @returns {{rhinos: Object[], rhinoWords: string[], otherWords: string[]}} Matches, and which
 *     words named rhinos.
 */
function findRhinos(question) {
    const codes = codesByRhino();
    const deaths = new Map(
        db()
            .all('SELECT rhino_id, date_of_death FROM mortality')
            .map(m => [m.rhino_id, m.date_of_death])
    );
    const rhinos = list({ all: true }).map(r =>
        Object.assign(r, { codes: codes.get(r.id) || [], date_of_death: deaths.get(r.id) || null })
    );
    const words = joinNames(question.words, rhinos);
    const terms = words.map(word => ({ word, field: null }));
    Object.keys(FIELD_MATCHES).forEach(field => {
        if (question.filters.fields[field]) {
            terms.push({ word: question.filters.fields[field], field });
        }
    });
    const rhinoWords = new Set();
    const hits = [];
    rhinos
        .filter(r => passes(r, question.filters))
        .forEach(rhino => {
            const matches = terms
                .map(term => ({
                    word: term.word,
                    field: term.field,
                    match: matchTerm(term, rhino)
                }))
                .filter(m => m.match);
            const fieldMissed = terms.some(
                term => term.field && !matches.some(m => m.field === term.field)
            );
            if ((terms.length > 0 && matches.length === 0) || fieldMissed) {
                return;
            }
            matches
                .filter(m => !m.field && m.match.score >= RHINO_WORD)
                .forEach(m => rhinoWords.add(m.word));
            const best = matches.reduce(
                (top, m) =>
                    !top || m.match.score > top.score
                        ? Object.assign({ word: m.word }, m.match)
                        : top,
                null
            );
            hits.push(
                Object.assign(summariseRhino(rhino, best), { word: best ? best.word : null })
            );
        });
    dropNearMisses(hits);
    hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return {
        rhinos: hits.slice(0, MAX_RHINOS),
        total: hits.length,
        rhinoWords: Array.from(rhinoWords),
        otherWords: words.filter(w => !rhinoWords.has(w))
    };
}

/**
 * Where a word names one rhino exactly, drop rhinos that only resemble that word: "Simon"
 * finds Simon, not also Samson.
 *
 * @param {Object[]} hits Results, changed in place.
 * @returns {void}
 */
function dropNearMisses(hits) {
    const exact = new Set(hits.filter(h => h.score >= SCORE.NAME_START && h.word).map(h => h.word));
    for (let i = hits.length - 1; i >= 0; i -= 1) {
        if (hits[i].why === 'nameClose' && exact.has(hits[i].word)) {
            hits.splice(i, 1);
        }
    }
}

/**
 * The parts of a rhino a search result shows.
 *
 * @param {Object} rhino The rhino.
 * @param {Object|null} match How it matched, or null when only filters were used.
 * @returns {Object} The result.
 */
function summariseRhino(rhino, match) {
    return {
        id: rhino.id,
        name: rhino.name,
        code: rhino.code,
        sex: rhino.sex,
        status: rhino.status,
        age_class: rhino.age_class,
        dob: rhino.dob,
        mother: rhino.mother_name || rhino.mother_external,
        last_seen: rhino.last_seen,
        score: match ? match.score : 0,
        word: match ? match.word : null,
        why: match ? match.why : 'filter',
        detail: match ? match.detail : ''
    };
}

/* ---------- sightings and the rest ---------- */

/**
 * Conditions that every remaining word appears in at least one of some columns.
 *
 * @param {string[]} words The words.
 * @param {string[]} columns Columns to look in.
 * @returns {{sql: string, args: string[]}} SQL conditions joined by AND, and their values.
 */
function wordsIn(words, columns) {
    const parts = [];
    const args = [];
    words.forEach(word => {
        parts.push(
            '(' + columns.map(c => 'LOWER(COALESCE(' + c + ", '')) LIKE ?").join(' OR ') + ')'
        );
        columns.forEach(() => args.push('%' + word + '%'));
    });
    return { sql: parts.join(' AND '), args };
}

/**
 * Find sightings: of the rhinos named, at the places or by the people in the other words, in
 * the year asked for.
 *
 * @param {Object} question From understand().
 * @param {Object} found From findRhinos().
 * @returns {Object[]} Sightings, newest first, with the rhinos in each.
 */
function findSightings(question, found) {
    const { filters } = question;
    const where = [];
    const args = [];
    const named = found.rhinos
        .filter(r => r.score >= RHINO_WORD || r.why === 'mother')
        .map(r => r.id);
    const namesRhinos =
        found.rhinoWords.length > 0 ||
        Boolean(filters.fields.mother || filters.fields.code || filters.fields.name);
    if (namesRhinos && named.length > 0) {
        where.push(
            's.id IN (SELECT sighting_id FROM sighting_rhino WHERE rhino_id IN (' +
                named.map(() => '?').join(',') +
                '))'
        );
        args.push(...named);
    }
    const text = found.otherWords.concat(
        ['place', 'by'].map(k => filters.fields[k]).filter(Boolean)
    );
    if (text.length > 0) {
        const cond = wordsIn(text, [
            's.location',
            's.reported_by',
            's.activity',
            'CAST(s.er_serial AS TEXT)'
        ]);
        where.push(cond.sql);
        args.push(...cond.args);
    }
    if (filters.fields.er) {
        where.push('s.er_serial = ?');
        args.push(Number(filters.fields.er));
    }
    // a year or other filter alone ("dead 2026") is about rhinos, not a list of every sighting
    if (where.length === 0) {
        return [];
    }
    let sql = '(' + where.join(' AND ') + ')';
    // two words or more may also be a person's name ("Sam Tester" reported the sighting)
    if (question.words.length >= 2) {
        sql = '(' + sql + " OR LOWER(COALESCE(s.reported_by, '')) LIKE ?)";
        args.push('%' + question.words.join(' ') + '%');
    }
    if (filters.year) {
        sql += ' AND substr(s.time, 1, 4) = ?';
        args.push(filters.year);
    }
    const rows = db().all(
        'SELECT s.* FROM sighting s WHERE ' + sql + ' ORDER BY s.time DESC LIMIT ' + MAX_SIGHTINGS,
        ...args
    );
    const rhinosOf = db().db.prepare(
        'SELECT sr.rhino_id, r.name FROM sighting_rhino sr JOIN rhino r ON r.id = sr.rhino_id ' +
            'WHERE sr.sighting_id = ? ORDER BY r.name'
    );
    return rows.map(row => ({
        id: row.id,
        time: row.time,
        location: row.location,
        reported_by: row.reported_by,
        er_serial: row.er_serial,
        rhinos: rhinosOf.all(row.id).map(r => ({ rhino_id: r.rhino_id, name: r.name }))
    }));
}

/**
 * Find mortalities by cause, place, case number or horn details.
 *
 * @param {string[]} words The words left after rhinos and filters.
 * @param {Object} filters From understand().
 * @returns {Object[]} Mortalities.
 */
function findMortalities(words, filters) {
    if (words.length === 0) {
        return [];
    }
    const cond = wordsIn(words, [
        'm.cause',
        'm.cause_category',
        'm.area',
        'm.case_number',
        'm.horn_details',
        'm.notes'
    ]);
    const year = filters.year ? ' AND substr(m.date_of_death, 1, 4) = ?' : '';
    const args = cond.args.concat(filters.year ? [filters.year] : []);
    return db().all(
        'SELECT m.rhino_id, r.name, m.date_of_death, m.cause, m.cause_category, m.case_number ' +
            'FROM mortality m ' +
            'JOIN rhino r ON r.id = m.rhino_id WHERE ' +
            cond.sql +
            year +
            ' ORDER BY m.date_of_death DESC LIMIT ' +
            MAX_OTHERS,
        ...args
    );
}

/**
 * Find open review lines by code recorded, reason, place, reporter or ER number.
 *
 * @param {string[]} words The words.
 * @returns {Object[]} Review lines.
 */
function findReview(words) {
    if (words.length === 0) {
        return [];
    }
    const cond = wordsIn(words, [
        'code_seen',
        'reason',
        'location',
        'reported_by',
        'CAST(er_serial AS TEXT)'
    ]);
    return db().all(
        'SELECT id, er_serial, time, code_seen, reason, location FROM sighting_review ' +
            "WHERE state = 'open' AND " +
            cond.sql +
            ' ORDER BY time DESC LIMIT ' +
            MAX_OTHERS,
        ...cond.args
    );
}

/**
 * Find change-log lines by action, reason or person (superusers only).
 *
 * @param {string[]} words The words.
 * @returns {Object[]} Log lines.
 */
function findLog(words) {
    if (words.length === 0) {
        return [];
    }
    const cond = wordsIn(words, ['action', 'reason', 'user_name', 'user_display', 'after_json']);
    return db().all(
        'SELECT id, at, user_name, user_display, action, entity, entity_id, reason ' +
            'FROM audit WHERE ' +
            cond.sql +
            ' ORDER BY id DESC LIMIT ' +
            MAX_OTHERS,
        ...cond.args
    );
}

/**
 * Search the register.
 *
 * @param {string} query What was typed.
 * @param {{superuser: boolean}} me The person's rights (the change log is for superusers).
 * @returns {Object} Results by kind, and how the question was understood.
 */
function search(query, me) {
    const question = understand(query);
    const found = findRhinos(question);
    const searchWords = question.words;
    const hasFilters = Boolean(
        question.filters.sex ||
        question.filters.classes ||
        question.filters.statuses ||
        question.filters.orphan ||
        question.filters.year ||
        question.filters.notSeenDays
    );
    const nothingAsked =
        searchWords.length === 0 &&
        !hasFilters &&
        Object.keys(question.filters.fields).length === 0;
    if (nothingAsked) {
        return {
            query,
            understood: question.filters,
            words: [],
            rhinos: [],
            total_rhinos: 0,
            sightings: [],
            mortalities: [],
            review: [],
            log: []
        };
    }
    return {
        query,
        understood: question.filters,
        words: searchWords,
        rhino_words: found.rhinoWords,
        rhinos: found.rhinos,
        total_rhinos: found.total,
        sightings: findSightings(question, found),
        mortalities: findMortalities(found.otherWords, question.filters),
        review: findReview(searchWords),
        log: me.superuser ? findLog(searchWords) : []
    };
}

module.exports = { search, understand, editDistance };
