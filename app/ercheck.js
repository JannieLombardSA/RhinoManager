'use strict';
/**
 * Rhino Manager: testing the connection to EarthRanger.
 *
 * Tries every kind of call Rhino Manager makes, one by one, and says in plain words which
 * work and which do not. Used during setup, after signing in and on the Settings page, so a
 * problem is found before someone is in the middle of their work. Nothing is changed in
 * EarthRanger: every call only reads.
 *
 * @module ercheck
 */
const { cfg } = require('./context.js');
const { t } = require('./text.js');

/**
 * Run one check and note how it went.
 *
 * @param {Object[]} checks The list of checks, added to.
 * @param {string} name What is checked, in words.
 * @param {function(): Promise<string>} work Does the check; returns a short detail.
 * @returns {Promise<boolean>} True when it passed.
 */
async function run(checks, name, work) {
    try {
        checks.push({ name, ok: true, detail: await work() });
        return true;
    } catch (err) {
        checks.push({ name, ok: false, detail: err.message });
        return false;
    }
}

/**
 * Test the connection with one person's sign-in.
 *
 * @param {import('./er.js').ER} er The person's connection.
 * @returns {Promise<{ok: boolean, checks: Object[]}>} Each check with ok and a detail.
 */
async function checkConnection(er) {
    const checks = [];
    const signedIn = await run(checks, t('check.account'), async () => {
        const me = await er.me();
        const role = me.superuser ? t('check.superuser') : t('check.viewer');
        return (me.name || me.username) + ', ' + role;
    });
    if (!signedIn) {
        return { ok: false, checks };
    }
    const types = [];
    await run(checks, t('check.forms'), async () => {
        types.push(...(await er.eventTypes()));
        return t('check.formsFound', { n: types.length });
    });
    const forms = cfg('RHINO_SIGHTING_TYPES').map(value => ({
        name: t('check.sightings', { form: value }),
        work: () => checkForm(er, types, value)
    }));
    for (const form of forms) {
        await run(checks, form.name, form.work);
    }
    await run(checks, t('check.dropdown', { field: cfg('RHINO_ER_CHOICE_FIELD') }), async () => {
        const choices = await er.choices(cfg('RHINO_ER_CHOICE_FIELD'));
        return choices.length > 0
            ? t(choices.length === 1 ? 'check.dropdownFoundOne' : 'check.dropdownFound', {
                  n: choices.length
              })
            : t('check.dropdownEmpty');
    });
    return { ok: checks.every(check => check.ok), checks };
}

/**
 * Check one sighting form: that it exists, and that its reports can be read page after page.
 *
 * @param {import('./er.js').ER} er The connection.
 * @param {Object[]} types ER's event types.
 * @param {string} value The form's name.
 * @returns {Promise<string>} A short detail.
 */
async function checkForm(er, types, value) {
    const type = types.find(x => x.value === value);
    if (!type) {
        throw new Error(t('check.formMissing'));
    }
    const first = await er.get(
        '/api/v1.0/activity/events/?event_type=' + encodeURIComponent(type.id) + '&page_size=1'
    );
    const total = (first && first.count) || 0;
    if (first && first.next) {
        // the second page proves that ER's "next page" addresses can be followed
        await er.get(first.next);
    }
    return t('check.sightingsFound', { n: total });
}

module.exports = { checkConnection };
