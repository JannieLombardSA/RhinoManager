'use strict';
/**
 * Rhino Manager: keeping the place lists in EarthRanger in step with the register.
 *
 * Two choice lists: the landmarks (rm_place, with "other" last) and the directions
 * (rm_place_direction). A landmark taken out of use is switched off in EarthRanger, never
 * deleted, so older reports keep their wording. Nothing is changed without the person first
 * seeing the plan and confirming it with its token, as for the rhino ID list.
 *
 * @module erplaces
 */
const crypto = require('crypto');
const { db, erFor } = require('./context.js');
const { need } = require('./check.js');
const { t } = require('./text.js');
const { OP, record } = require('./erlist.js');
const places = require('./places.js');

/**
 * Compare both lists in EarthRanger with the register. Changes nothing.
 *
 * @param {Object} who The signed-in person.
 * @returns {Promise<{plan: Object[], token: string}>} The changes, and a token for them.
 */
async function planPlaces(who) {
    const er = erFor(who);
    const wanted = places.wantedLists();
    const plan = [];
    for (const field of Object.keys(wanted)) {
        const have = await er.choices(field);
        wanted[field].forEach(want => {
            const found = have.find(choice => choice.value === want.value);
            if (!found) {
                plan.push({ field, op: OP.ADD, value: want.value, display: want.display });
            } else if (!found.is_active || found.display !== want.display) {
                plan.push({
                    field,
                    op: OP.SET,
                    id: found.id,
                    value: want.value,
                    display: want.display
                });
            }
        });
        have.forEach(choice => {
            if (choice.is_active && !wanted[field].some(want => want.value === choice.value)) {
                plan.push({
                    field,
                    op: OP.OFF,
                    id: choice.id,
                    value: choice.value,
                    display: choice.display
                });
            }
        });
    }
    const token = crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex');
    return { plan, token: token.slice(0, 12) };
}

/**
 * Show the plan, or carry it out when the person confirms it with its token.
 *
 * @param {Object} who The signed-in person.
 * @param {{confirm: (string|undefined)}} body The request.
 * @returns {Promise<Object>} The plan, or what was done.
 */
async function syncPlaces(who, body) {
    const planned = await planPlaces(who);
    if (!body.confirm) {
        return {
            data: {
                lists: [places.LIST.LANDMARK, places.LIST.DIRECTION],
                changes: planned.plan,
                confirm: planned.plan.length ? planned.token : null,
                note: planned.plan.length ? t('info.placesPlan') : t('info.erMatches')
            }
        };
    }
    need(body.confirm === planned.token, 'err.planChanged');
    const er = erFor(who);
    const done = [];
    const failed = [];
    for (const op of planned.plan) {
        try {
            if (op.op === OP.ADD) {
                await er.addChoice({ field: op.field, value: op.value, display: op.display });
            } else if (op.op === OP.SET) {
                await er.setChoice(op.id, { display: op.display, is_active: true });
            } else {
                await er.setChoice(op.id, { is_active: false });
            }
            done.push(op.op + ' ' + op.field + ' ' + op.value);
            db().tx(() =>
                record({
                    who,
                    action: 'places ' + op.op,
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
                    action: 'places ' + op.op,
                    target: op.value,
                    ok: false,
                    detail: err.message
                })
            );
        }
    }
    db().tx(() =>
        db().audit({
            who,
            action: 'bring ER place lists up to date',
            entity: 'er_list',
            after: { done, failed }
        })
    );
    const warnings =
        failed.length > 0 ? [t('warn.erRefusedSome', { failed: failed.join('; ') })] : [];
    return { data: { done, failed }, warnings };
}

module.exports = { planPlaces, syncPlaces };
