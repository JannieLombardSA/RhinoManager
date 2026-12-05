'use strict';
/**
 * Rhino Manager: keeping EarthRanger's rhino dropdown in step with the register.
 *
 * The dropdown (setting RHINO_ER_CHOICE_FIELD, at LL "ll_rhino_id") must hold every living
 * rhino's current code and nothing else, so field staff can only pick a rhino that is here.
 *
 * Two ways in:
 *   1. planList / syncList: a superuser looks at the full list of differences, then confirms.
 *      This is how the list is set up the first time; until then nothing else touches ER.
 *   2. applyOps: after a change in the register (a new calf, a notching, a death), the matching
 *      change is made in ER straight away. The register is always changed first; if ER refuses,
 *      the register stays changed, the refusal is recorded and shown, and the plan in (1)
 *      puts it right later.
 *
 * @module erlist
 */
const crypto = require('crypto');
const { cfg, db, erFor } = require('./context.js');
const { need } = require('./check.js');
const { erLabel, erValue } = require('./codes.js');
const { nowText } = require('./db.js');
const { t } = require('./text.js');

const OP = { ADD: 'add', OFF: 'off', LABEL: 'label', SET: 'set' };
const READY_KEY = 'er_choice_ready';
const UNIDENTIFIED = 'unidentified';
const MAX_DETAIL_CHARS = 1000;

/**
 * Record one change Rhino Manager tried to make in EarthRanger.
 *
 * @param {Object} change The change.
 * @param {{user: string}} change.who Who asked for it.
 * @param {string} change.action What, e.g. "list add".
 * @param {string} [change.target] The code or rhino.
 * @param {boolean} change.ok True when ER accepted it.
 * @param {string} [change.detail] ER's answer or the label.
 * @returns {void}
 */
function record(change) {
    db().run(
        'INSERT INTO er_change (at, user_name, action, target, ok, detail) ' +
            'VALUES (?, ?, ?, ?, ?, ?)',
        nowText(),
        change.who.user,
        change.action,
        change.target || null,
        change.ok ? 1 : 0,
        change.detail ? String(change.detail).slice(0, MAX_DETAIL_CHARS) : null
    );
}

/**
 * True once a superuser has set the dropdown up through the plan.
 *
 * @returns {boolean} True when ready.
 */
function isReady() {
    return db().meta(READY_KEY) === '1';
}

/**
 * Make the ER changes that follow a change in the register.
 *
 * @param {Object} who The signed-in person.
 * @param {Array<{op: string, code: string, label: (string|undefined)}>} ops The changes.
 * @returns {Promise<{done: string[], failed: string[], note: (string|undefined)}>} Outcome.
 */
async function applyOps(who, ops) {
    const outcome = { done: [], failed: [] };
    if (ops.length === 0) {
        return outcome;
    }
    if (!isReady()) {
        outcome.note = t('warn.erListNotReady');
        return outcome;
    }
    if (cfg('ER_LIST_WITH_CHANGES') === false) {
        // the reserve keeps the list in step by hand, on the EarthRanger page
        outcome.note = t('warn.erListByHand');
        return outcome;
    }
    const field = cfg('RHINO_ER_CHOICE_FIELD');
    const er = erFor(who);
    let existing;
    try {
        existing = await er.choices(field);
    } catch (err) {
        ops.forEach(op => failOp({ who, op, outcome, message: err.message }));
        return outcome;
    }
    for (const op of ops) {
        try {
            await applyOne({ er, field, op, existing });
            outcome.done.push(op.op + ' ' + op.code);
            db().tx(() =>
                record({
                    who,
                    action: 'list ' + op.op,
                    target: op.code,
                    ok: true,
                    detail: op.label
                })
            );
        } catch (err) {
            failOp({ who, op, outcome, message: err.message });
        }
    }
    return outcome;
}

/**
 * Note one refused ER change.
 *
 * @param {Object} failure What failed.
 * @returns {void}
 */
function failOp(failure) {
    const op = failure.op;
    failure.outcome.failed.push(op.code + ': ' + failure.message);
    db().tx(() =>
        record({
            who: failure.who,
            action: 'list ' + op.op,
            target: op.code,
            ok: false,
            detail: failure.message
        })
    );
}

/**
 * Make one change to the dropdown, doing nothing when ER already matches.
 *
 * @param {Object} job The change.
 * @param {import('./er.js').ER} job.er The connection.
 * @param {string} job.field The dropdown.
 * @param {{op: string, code: string, label: string}} job.op What to do.
 * @param {Object[]} job.existing The dropdown's values as ER has them.
 * @returns {Promise<void>} Done.
 */
async function applyOne(job) {
    const op = job.op;
    const value = erValue(op.code);
    const have = job.existing.find(choice => choice.value === value);
    if (op.op === OP.ADD && !have) {
        await job.er.addChoice({ field: job.field, value, display: op.label });
    } else if (op.op === OP.ADD && (!have.is_active || have.display !== op.label)) {
        await job.er.setChoice(have.id, { is_active: true, display: op.label });
    } else if (op.op === OP.OFF && have && have.is_active) {
        await job.er.setChoice(have.id, { is_active: false });
    } else if (op.op === OP.LABEL && have && have.display !== op.label) {
        await job.er.setChoice(have.id, { display: op.label });
    }
}

/**
 * Turn the outcome of applyOps into warnings for the person.
 *
 * @param {{note: (string|undefined), failed: string[]}} outcome From applyOps.
 * @returns {string[]} Warnings.
 */
function warningsFrom(outcome) {
    const warnings = [];
    if (outcome.note) {
        warnings.push(outcome.note);
    }
    if (outcome.failed && outcome.failed.length > 0) {
        warnings.push(t('warn.erPartly', { failed: outcome.failed.join('; ') }));
    }
    return warnings;
}

/**
 * What the dropdown should hold: every living rhino's current code, plus "unidentified".
 *
 * @returns {Array<{value: string, display: string}>} The wanted values.
 */
function wantedList() {
    const rows = db().all(
        'SELECT c.code, r.name FROM rhino_code c JOIN rhino r ON r.id = c.rhino_id ' +
            "WHERE c.kind IN ('notch','calf') AND c.valid_to IS NULL AND r.status = 'alive' " +
            'ORDER BY r.name'
    );
    const wanted = rows.map(row => ({
        value: erValue(row.code),
        display: erLabel(row.code, row.name)
    }));
    wanted.push({ value: UNIDENTIFIED, display: t('label.unidentified') });
    return wanted;
}

/**
 * Compare the dropdown in ER with the register. Changes nothing.
 *
 * @param {Object} who The signed-in person.
 * @returns {Promise<{field: string, plan: Object[], token: string}>} The differences and a
 *     token that confirms exactly this plan.
 */
async function planList(who) {
    const field = cfg('RHINO_ER_CHOICE_FIELD');
    const have = await erFor(who).choices(field);
    const want = wantedList();
    const plan = [];
    want.forEach(wanted => {
        const found = have.find(choice => choice.value === wanted.value);
        if (!found) {
            plan.push({ op: OP.ADD, value: wanted.value, display: wanted.display });
        } else if (!found.is_active || found.display !== wanted.display) {
            plan.push({ op: OP.SET, id: found.id, value: wanted.value, display: wanted.display });
        }
    });
    have.forEach(choice => {
        const stillWanted = want.some(wanted => wanted.value === choice.value);
        if (choice.is_active && !stillWanted) {
            plan.push({ op: OP.OFF, id: choice.id, value: choice.value, display: choice.display });
        }
    });
    const token = crypto
        .createHash('sha256')
        .update(field + JSON.stringify(plan))
        .digest('hex');
    return { field, plan, token: token.slice(0, 12) };
}

/**
 * Show the plan, or carry it out when the person confirms it with its token.
 *
 * @param {Object} who The signed-in person.
 * @param {{confirm: (string|undefined)}} body The request.
 * @returns {Promise<Object>} The plan, or what was done.
 */
async function syncList(who, body) {
    const plan = await planList(who);
    if (!body.confirm) {
        const note =
            plan.plan.length > 0
                ? t('info.planNotApplied', { token: plan.token })
                : t('info.erMatches');
        return { data: { field: plan.field, changes: plan.plan, confirm: plan.token, note } };
    }
    need(body.confirm === plan.token, 'err.planChanged');
    const er = erFor(who);
    const done = [];
    const failed = [];
    for (const op of plan.plan) {
        try {
            await carryOut(er, plan.field, op);
            done.push(op.op + ' ' + op.value);
            db().tx(() =>
                record({
                    who,
                    action: 'list ' + op.op,
                    target: op.value,
                    ok: true,
                    detail: op.display
                })
            );
        } catch (err) {
            failed.push(op.value + ': ' + err.message);
            db().tx(() =>
                record({
                    who,
                    action: 'list ' + op.op,
                    target: op.value,
                    ok: false,
                    detail: err.message
                })
            );
        }
    }
    db().tx(() => {
        if (failed.length === 0) {
            db().setMeta(READY_KEY, '1');
        }
        db().audit({
            who,
            action: 'bring ER list up to date',
            entity: 'er_list',
            after: { field: plan.field, done, failed }
        });
    });
    const warnings =
        failed.length > 0 ? [t('warn.erRefusedSome', { failed: failed.join('; ') })] : [];
    return { data: { field: plan.field, done, failed }, warnings };
}

/**
 * Carry out one line of the plan.
 *
 * @param {import('./er.js').ER} er The connection.
 * @param {string} field The dropdown.
 * @param {Object} op The plan line.
 * @returns {Promise<void>} Done.
 */
async function carryOut(er, field, op) {
    if (op.op === OP.ADD) {
        await er.addChoice({ field, value: op.value, display: op.display });
    } else if (op.op === OP.SET) {
        await er.setChoice(op.id, { display: op.display, is_active: true });
    } else {
        await er.setChoice(op.id, { is_active: false });
    }
}

module.exports = { OP, applyOps, warningsFrom, planList, syncList, record, isReady };
