'use strict';
/**
 * Rhino Manager: checking the register itself.
 *
 * Looks through every rhino's record for things that cannot be right or need attention, such
 * as a calf born before its mother could breed, two calves of one cow closer together than a
 * pregnancy lasts, a code that does not match the record, a death without a mortality record,
 * or a living rhino nobody has seen for months. Nothing is changed: each finding is listed
 * for a person to check and correct.
 *
 * Biological limits used (white rhino): first calf not before about 5 years of age, and
 * gestation of about 16 months (Owen-Smith 1988, Megaherbivores).
 *
 * @module integrity
 */
const { db } = require('./context.js');
const { ageClass, ageMonths, today } = require('./db.js');
const { t } = require('./text.js');

const MIN_MOTHER_YEARS = 5;
const GESTATION_MONTHS = 16;
const NOT_SEEN_DAYS = 90;
const SEX_KNOWN_BY_YEARS = 2;
const MS_PER_DAY = 86400000;
const LEVEL = { ERROR: 'error', CHECK: 'check' };

/**
 * Check one rhino's own record.
 *
 * @param {Object} r The rhino (a row of v_rhino).
 * @param {function(string, string, Object): void} flag Notes a finding.
 * @returns {void}
 */
function checkSelf(r, flag) {
    const alive = r.status === 'alive';
    const months = ageMonths(r.dob);
    if (alive && !r.code) {
        flag(LEVEL.ERROR, 'integrity.noCode');
    }
    if (alive && !r.dob) {
        flag(LEVEL.CHECK, 'integrity.noDob');
    }
    if (r.dob && r.dob > today()) {
        flag(LEVEL.ERROR, 'integrity.dobFuture');
    }
    if (alive && r.sex === 'U' && months !== null && months / 12 >= SEX_KNOWN_BY_YEARS) {
        flag(LEVEL.CHECK, 'integrity.sexUnknown', { years: Math.floor(months / 12) });
    }
    if (alive && r.last_seen) {
        const days = Math.floor(
            (Date.parse(today()) - Date.parse(r.last_seen.slice(0, 10))) / MS_PER_DAY
        );
        if (days > NOT_SEEN_DAYS && !r.in_care) {
            flag(LEVEL.CHECK, 'integrity.notSeen', { days });
        }
    }
}

/**
 * Check a rhino's code against its record.
 *
 * @param {Object} r The rhino.
 * @param {Object} ctx Lookups: codes by rhino, notch by rhino.
 * @param {Function} flag Notes a finding.
 * @returns {void}
 */
function checkCode(r, ctx, flag) {
    const code = ctx.current.get(r.id);
    if (r.status !== 'alive' || !code || code.kind !== 'calf') {
        return;
    }
    if (r.dob && code.code.slice(-4) !== r.dob.slice(0, 4)) {
        flag(LEVEL.ERROR, 'integrity.calfCodeYear', { code: code.code, year: r.dob.slice(0, 4) });
    }
    const motherNotch = r.mother_id ? ctx.notch.get(r.mother_id) : null;
    if (motherNotch && code.code.indexOf(motherNotch + '-') !== 0) {
        flag(LEVEL.ERROR, 'integrity.calfCodeMother', { code: code.code, notch: motherNotch });
    }
    const cls = ageClass(r.dob);
    if (cls && cls >= 'D') {
        flag(LEVEL.CHECK, 'integrity.notchDue', { cls });
    }
}

/**
 * Check a rhino against its mother and its mother's other calves.
 *
 * @param {Object} r The rhino.
 * @param {Object} ctx Lookups: rhinos by id, deaths by rhino, calves by mother.
 * @param {Function} flag Notes a finding.
 * @returns {void}
 */
function checkFamily(r, ctx, flag) {
    const mother = r.mother_id ? ctx.byId.get(r.mother_id) : null;
    if (!mother || !r.dob) {
        return;
    }
    if (mother.sex !== 'F') {
        flag(LEVEL.ERROR, 'integrity.motherNotFemale', { mother: mother.name });
    }
    const motherAge = ageMonths(mother.dob, r.dob);
    if (motherAge !== null && motherAge / 12 < MIN_MOTHER_YEARS) {
        flag(LEVEL.ERROR, 'integrity.motherYoung', {
            mother: mother.name,
            years: (motherAge / 12).toFixed(1)
        });
    }
    const death = ctx.deaths.get(mother.id);
    if (death && r.dob > death.date_of_death) {
        flag(LEVEL.ERROR, 'integrity.motherDead', { mother: mother.name });
    }
    const older = (ctx.calves.get(mother.id) || [])
        .filter(c => c.id !== r.id && c.dob && c.dob <= r.dob)
        .pop();
    const gap = older ? ageMonths(older.dob, r.dob) : null;
    const exact = older && r.dob_precision !== 'estimate' && older.dob_precision !== 'estimate';
    if (exact && gap < GESTATION_MONTHS) {
        flag(LEVEL.ERROR, 'integrity.interval', { months: Math.round(gap), sibling: older.name });
    }
}

/**
 * Check a dead or presumed-dead rhino's mortality record and later sightings.
 *
 * @param {Object} r The rhino.
 * @param {Object} ctx Lookups.
 * @param {Function} flag Notes a finding.
 * @returns {void}
 */
function checkDeath(r, ctx, flag) {
    if (r.status !== 'dead' && r.status !== 'presumed_dead') {
        return;
    }
    const death = ctx.deaths.get(r.id);
    if (!death) {
        flag(LEVEL.ERROR, 'integrity.deadNoRecord', { status: t('status.' + r.status) });
        return;
    }
    if (death.date_precision === 'estimate' && death.cause_category === 'unknown') {
        flag(LEVEL.CHECK, 'integrity.placeholderDeath');
    }
    const later = db().get(
        'SELECT COUNT(*) AS n FROM sighting s JOIN sighting_rhino sr ON sr.sighting_id = s.id ' +
            'WHERE sr.rhino_id = ? AND substr(s.time, 1, 10) > ?',
        r.id,
        death.date_of_death
    ).n;
    if (later > 0) {
        flag(LEVEL.ERROR, 'integrity.sightingsAfterDeath', { n: later });
    }
}

/**
 * Check the whole register.
 *
 * @returns {Object[]} Findings: rhino_id, name, level ("error" or "check") and the text.
 */
function registerChecks() {
    const rhinos = db().all('SELECT * FROM v_rhino ORDER BY name');
    const ctx = {
        byId: new Map(),
        deaths: new Map(),
        calves: new Map(),
        current: new Map(),
        notch: new Map()
    };
    rhinos.forEach(r => ctx.byId.set(r.id, r));
    db()
        .all('SELECT * FROM mortality')
        .forEach(m => ctx.deaths.set(m.rhino_id, m));
    db()
        .all(
            'SELECT * FROM rhino_code WHERE valid_to IS NULL ' +
                "AND kind IN ('notch','calf') ORDER BY kind"
        )
        .forEach(c => {
            ctx.current.set(c.rhino_id, c);
            if (c.kind === 'notch') {
                ctx.notch.set(c.rhino_id, c.code);
            }
        });
    rhinos
        .filter(r => r.mother_id)
        .sort((a, b) => String(a.dob).localeCompare(String(b.dob)))
        .forEach(r => {
            ctx.calves.set(r.mother_id, (ctx.calves.get(r.mother_id) || []).concat([r]));
        });
    const findings = [];
    rhinos.forEach(r => {
        const flag = (level, key, vars) => {
            findings.push({ rhino_id: r.id, name: r.name, level, text: t(key, vars) });
        };
        checkSelf(r, flag);
        checkCode(r, ctx, flag);
        checkFamily(r, ctx, flag);
        checkDeath(r, ctx, flag);
    });
    return findings.sort(
        (a, b) => a.level.localeCompare(b.level) * -1 || a.name.localeCompare(b.name)
    );
}

module.exports = { registerChecks };
