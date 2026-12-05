'use strict';
/**
 * Rhino Manager: the Notching and dehorning page.
 *
 * Two lists of work to plan and one record to keep: the rhinos to notch next, the rhinos
 * due for dehorning, and every dehorning with the horn removed and where it went.
 */
window.RhinoFieldwork = function fieldwork(deps) {
    const { api, T, esc, $, table, stat, form, fmtDate, classTag, rhinoLink, rhinoOptions } = deps;
    const GRAMS_PER_KG = 1000;
    const MONTHS_PER_YEAR = 12;

    /**
     * An age in months as words.
     *
     * @param {number|null} months The age.
     * @returns {string} e.g. "2 y 3 m"; empty when unknown.
     */
    function ageText(months) {
        if (months === null || months === undefined) {
            return '';
        }
        const years = Math.floor(months / MONTHS_PER_YEAR);
        const rest = months % MONTHS_PER_YEAR;
        return years > 0
            ? T('fieldwork.ageYears', { years, months: rest })
            : T('fieldwork.ageMonths', { months });
    }

    /**
     * Where and when a rhino was last seen.
     *
     * @param {Object} r A row of either list.
     * @returns {string} HTML.
     */
    function seen(r) {
        if (!r.last_seen) {
            return '<span class="muted">' + esc(T('word.never')) + '</span>';
        }
        return (
            esc(fmtDate(r.last_seen.slice(0, 10))) +
            (r.last_place ? '<div class="small muted">' + esc(r.last_place) + '</div>' : '')
        );
    }

    /**
     * The badge that says how soon a rhino is to be notched.
     *
     * @param {Object} r A row of the To notch list.
     * @returns {string} HTML.
     */
    function dueTag(r) {
        const kind = { now: 'bad', unknown: 'warn', soon: 'warn', later: '' }[r.due];
        const words = T('fieldwork.due.' + r.due, { months: r.months_to_go });
        return '<span class="tag ' + kind + '">' + esc(words) + '</span>';
    }

    /**
     * The To notch section.
     *
     * @param {Object} data From the to_notch action.
     * @returns {string} HTML.
     */
    function notchSection(data) {
        const count = due => data.rhinos.filter(r => r.due === due).length;
        const rows = data.rhinos.map(r => [
            dueTag(r),
            rhinoLink(r.id, r.name),
            esc(T('sex.' + r.sex)),
            classTag(r.age_class),
            esc(ageText(r.age_months)),
            esc(r.mother_name || ''),
            '<span class="code">' + esc(r.code || '') + '</span>',
            seen(r)
        ]);
        const free = data.free_numbers.length
            ? T('fieldwork.freeNumbers', {
                  pattern: T('notchPattern.' + (data.home_pattern || data.pattern)),
                  numbers: data.free_numbers.join(', ')
              })
            : T('fieldwork.noPattern');
        return (
            '<h2 id="to-notch">' +
            esc(T('fieldwork.notchTitle')) +
            '</h2><div class="grid g4">' +
            stat(count('now'), T('fieldwork.tile.now'), 'hero') +
            stat(count('soon'), T('fieldwork.tile.soon')) +
            stat(count('later'), T('fieldwork.tile.later')) +
            stat(count('unknown'), T('fieldwork.tile.unknown')) +
            '</div><div class="card" style="margin:14px 0"><p style="margin-top:0">' +
            esc(T('fieldwork.notchIntro', { cls: data.from_class })) +
            '</p><p style="margin-bottom:0">' +
            esc(free) +
            '</p></div>' +
            table(
                [
                    'fieldwork.col.due',
                    'table.name',
                    'table.sex',
                    'table.class',
                    'table.age',
                    'table.mother',
                    'fieldwork.col.id',
                    'fieldwork.col.seen'
                ],
                rows
            )
        );
    }

    /**
     * The badge that says how long a dehorning is overdue.
     *
     * @param {Object} r A row of the due list.
     * @returns {string} HTML.
     */
    function overdueTag(r) {
        if (r.months_overdue === null) {
            return '<span class="tag bad">' + esc(T('fieldwork.never')) + '</span>';
        }
        if (r.months_overdue >= 0) {
            const words = T('fieldwork.overdue', { months: r.months_overdue });
            return '<span class="tag bad">' + esc(words) + '</span>';
        }
        const soon = T('fieldwork.dueIn', { months: -r.months_overdue });
        return '<span class="tag warn">' + esc(soon) + '</span>';
    }

    /**
     * A weight in grams, shown in kilograms.
     *
     * @param {number|null} grams The weight.
     * @returns {string} e.g. "1.25 kg"; empty when not recorded.
     */
    function kg(grams) {
        return grams ? (grams / GRAMS_PER_KG).toFixed(2) + ' kg' : '';
    }

    /**
     * The Dehorning section.
     *
     * @param {Object} data From the dehorning action.
     * @param {boolean} su True for a superuser.
     * @returns {string} HTML.
     */
    function dehornSection(data, su) {
        const dueRows = data.due.map(r => [
            overdueTag(r),
            rhinoLink(r.id, r.name),
            '<span class="code">' + esc(r.code || '') + '</span>',
            classTag(r.age_class),
            r.last_dehorned ? esc(fmtDate(r.last_dehorned)) : '',
            seen(r)
        ]);
        const records = data.records.map(d => [
            esc(fmtDate(d.date)),
            rhinoLink(d.rhino_id, d.name),
            '<span class="code">' + esc(d.notch || '') + '</span>',
            esc(kg(d.front_mass_g)),
            esc(kg(d.rear_mass_g)),
            esc(kg(d.shavings_mass_g)),
            '<b>' + esc(kg(d.total_g)) + '</b>',
            esc(d.horn_marks || ''),
            esc(d.stored_at || ''),
            d.dna_sample ? esc(d.dna_ref || T('word.yes')) : '',
            esc(d.vet || '')
        ]);
        const overdue = data.due.filter(r => r.months_overdue === null || r.months_overdue >= 0);
        const intro = data.interval_months
            ? T('fieldwork.dehornIntro', { months: data.interval_months, cls: data.from_class })
            : T('fieldwork.dehornOff');
        return (
            '<div class="head" style="margin-top:34px"><div><h2 id="dehorning" style="margin:0">' +
            esc(T('fieldwork.dehornTitle')) +
            '</h2><div class="muted">' +
            esc(intro) +
            '</div></div>' +
            (su
                ? '<button type="button" class="primary" id="dehorn-add">' +
                  esc(T('fieldwork.dehornAdd')) +
                  '</button>'
                : '') +
            '</div><div class="grid g4">' +
            stat(overdue.length, T('fieldwork.tile.dehornDue'), 'hero') +
            stat(data.records.length, T('fieldwork.tile.dehornings')) +
            stat(kg(data.total_g) || '0 kg', T('fieldwork.tile.horn')) +
            '</div>' +
            (data.interval_months
                ? '<h3>' +
                  esc(T('fieldwork.dueTitle')) +
                  '</h3>' +
                  table(
                      [
                          'fieldwork.col.due',
                          'table.name',
                          'fieldwork.col.id',
                          'table.class',
                          'fieldwork.col.lastDehorned',
                          'fieldwork.col.seen'
                      ],
                      dueRows
                  )
                : '') +
            '<h3>' +
            esc(T('fieldwork.recordsTitle')) +
            '</h3>' +
            table(
                [
                    'field.date',
                    'table.name',
                    'fieldwork.col.id',
                    'dehorn.front',
                    'dehorn.rear',
                    'dehorn.shavings',
                    'fieldwork.col.total',
                    'dehorn.marks',
                    'dehorn.stored',
                    'dehorn.dna',
                    'field.vet'
                ],
                records
            )
        );
    }

    /**
     * The form that records a dehorning.
     *
     * @param {Function} done Called when it was saved.
     * @returns {void}
     */
    function dehornForm(done) {
        const fields = [
            { k: 'rhino_id', l: 'field.rhino', t: 'select', o: rhinoOptions(true), req: true },
            { k: 'date', l: 'field.date', t: 'date', req: true },
            { k: 'front_mass_g', l: 'dehorn.frontG', t: 'number', step: 1 },
            { k: 'rear_mass_g', l: 'dehorn.rearG', t: 'number', step: 1 },
            { k: 'shavings_mass_g', l: 'dehorn.shavingsG', t: 'number', step: 1 },
            { k: 'front_stump_mm', l: 'dehorn.frontStump', t: 'number', step: 1 },
            { k: 'rear_stump_mm', l: 'dehorn.rearStump', t: 'number', step: 1 },
            { k: 'horn_marks', l: 'dehorn.marks' },
            { k: 'stored_at', l: 'dehorn.stored' },
            { k: 'permit', l: 'dehorn.permit' },
            { k: 'dna_sample', l: 'dehorn.dnaTaken', t: 'check' },
            { k: 'dna_ref', l: 'dehorn.dnaRef' },
            { k: 'vet', l: 'field.vet' },
            { k: 'drugs', l: 'field.drugs', t: 'textarea' },
            { k: 'outcome', l: 'field.outcome' },
            { k: 'notes', l: 'field.notes', t: 'textarea' }
        ];
        form({ title: T('fieldwork.dehornAdd'), fields, values: {} }, async values => {
            const sent = {};
            Object.keys(values).forEach(key => {
                const empty =
                    values[key] === '' || (typeof values[key] === 'number' && isNaN(values[key]));
                if (!empty) {
                    sent[key] = values[key];
                }
            });
            await api('dehorning_add', sent);
            done();
        });
    }

    /**
     * The rhinos whose ear drawing needs a look: it no longer adds up to the notch number,
     * a photo is newer than it, or there is a photo but no drawing yet.
     *
     * @param {Object[]} list From ears_to_check.
     * @returns {string} HTML.
     */
    function earsSection(list) {
        if (list.length === 0) {
            return '';
        }
        const rows = list.map(x => [
            '<a href="#/ears/' + Number(x.rhino_id) + '">' + esc(x.name) + '</a>',
            '<span class="code">' + esc(x.code || '') + '</span>',
            esc(T('ears.why.' + x.reason))
        ]);
        return (
            '<h3>' +
            esc(T('ears.toCheck')) +
            '</h3>' +
            table(['table.name', 'table.code', 'table.why'], rows)
        );
    }

    /**
     * The Notching and dehorning page.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function page(main) {
        const notching = (await api('to_notch')).data;
        const dehorning = (await api('dehorning')).data;
        const earsToCheck = (await api('ears_to_check')).data;
        const su = deps.superuser();
        if (su) {
            await deps.loadRhinos();
        }
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('fieldwork.title')) +
            '</h1><div class="muted">' +
            esc(T('fieldwork.intro')) +
            '</div></div><button id="print">' +
            esc(T('button.print')) +
            '</button></div>' +
            notchSection(notching) +
            earsSection(earsToCheck) +
            dehornSection(dehorning, su);
        $('#print').addEventListener('click', () => window.print());
        if ($('#dehorn-add')) {
            $('#dehorn-add').addEventListener('click', () => dehornForm(() => page(main)));
        }
    }

    return { page };
};
