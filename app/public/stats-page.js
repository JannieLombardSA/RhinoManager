'use strict';
/**
 * Rhino Manager: the Statistics page and the page for loading rhinos from a spreadsheet.
 *
 * Statistics are counts from the register for a period: by observer, by month, by rhino
 * and by kind of fault in held reports. The import page reads a reserve's own spreadsheet,
 * shows how its columns were understood and every problem found, and loads it only when
 * it is clean.
 */
window.RhinoExtraPages = function extraPages(deps) {
    const { api, T, esc, $, $all, banner } = deps;
    const PERCENT = 100;
    const view = { from: '', to: '' };
    let upload = null;

    /* ---------- statistics ---------- */

    /**
     * A table with headings from the language file.
     *
     * @param {string[]} keys Language keys of the headings.
     * @param {Array<Array<string|number>>} rows Cells, already safe to show.
     * @returns {string} HTML.
     */
    function table(keys, rows) {
        return (
            '<div class="tablewrap"><table><tr>' +
            keys
                .map(key => '<th>' + (key === 'table.blank' ? '' : esc(T(key))) + '</th>')
                .join('') +
            '</tr>' +
            (rows.length > 0
                ? rows
                      .map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>')
                      .join('')
                : '<tr><td class="muted" colspan="' +
                  keys.length +
                  '">' +
                  esc(T('word.none')) +
                  '</td></tr>') +
            '</table></div>'
        );
    }

    /**
     * A bar whose length is a share of the widest bar.
     *
     * @param {number} value The value.
     * @param {number} most The largest value.
     * @param {string} kind "good" or "held".
     * @returns {string} HTML.
     */
    function bar(value, most, kind) {
        const width = most > 0 ? Math.round((value / most) * PERCENT) : 0;
        return '<span class="statbar ' + kind + '" style="width:' + width + '%"></span>';
    }

    /**
     * One figure at the top of the page.
     *
     * @param {number} value The figure.
     * @param {string} key Language key of its label.
     * @returns {string} HTML.
     */
    function tile(value, key) {
        return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(T(key)) + '</span></div>';
    }

    /**
     * The observers table: reports accepted and held, and why reports were held.
     *
     * @param {Object} data The statistics.
     * @returns {string} HTML.
     */
    function observersHtml(data) {
        const most = data.observers.reduce((top, o) => Math.max(top, o.reports + o.held), 0);
        const rows = data.observers.map(o => {
            const why = Object.keys(o.kinds)
                .sort((a, b) => o.kinds[b] - o.kinds[a])
                .map(kind => T('stats.kind.' + kind) + ' ' + o.kinds[kind])
                .join(', ');
            return [
                '<span class="nowrap">' + esc(o.name || T('stats.noObserver')) + '</span>',
                o.reports,
                o.rhinos,
                o.held,
                Math.round(o.held_share * PERCENT) + '%',
                '<span class="statbars">' +
                    bar(o.reports, most, 'good') +
                    bar(o.held, most, 'held') +
                    '</span>',
                esc(why),
                o.present,
                '<span class="nowrap">' + esc((o.last || '').slice(0, 10)) + '</span>'
            ];
        });
        return table(
            [
                'stats.col.observer',
                'stats.col.accepted',
                'stats.col.rhinos',
                'stats.col.held',
                'stats.col.heldShare',
                'table.blank',
                'stats.col.why',
                'stats.col.present',
                'stats.col.last'
            ],
            rows
        );
    }

    /**
     * Sightings per month as bars.
     *
     * @param {Object} data The statistics.
     * @returns {string} HTML.
     */
    function monthsHtml(data) {
        const most = data.months.reduce((top, m) => Math.max(top, m.sightings + m.held), 0);
        const rows = data.months.map(m => [
            esc(m.month),
            m.sightings,
            m.rhinos,
            m.held,
            '<span class="statbars">' +
                bar(m.sightings, most, 'good') +
                bar(m.held, most, 'held') +
                '</span>'
        ]);
        return table(
            [
                'stats.col.month',
                'stats.col.accepted',
                'stats.col.rhinos',
                'stats.col.held',
                'table.blank'
            ],
            rows
        );
    }

    /**
     * The Statistics page.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function statsPage(main) {
        const data = (await api('stats', view)).data;
        const heldMost = data.held.reduce((top, h) => Math.max(top, h.reports), 0);
        const rhinoRows = data.rhinos.map(r => [
            '<a href="#/rhino/' + Number(r.id) + '">' + esc(r.name) + '</a>',
            r.sightings,
            r.days,
            '<span class="nowrap">' + esc((r.last || T('word.never')).slice(0, 10)) + '</span>'
        ]);
        const heldRows = data.held.map(h => [
            esc(T('stats.kind.' + h.kind)),
            h.reports,
            '<span class="statbars">' + bar(h.reports, heldMost, 'held') + '</span>'
        ]);
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('stats.title')) +
            '</h1><div class="muted">' +
            esc(T('stats.intro')) +
            '</div></div><form class="row" id="stats-form"><label><span>' +
            esc(T('map.from')) +
            '</span><input type="date" name="from" value="' +
            esc(view.from) +
            '"></label><label><span>' +
            esc(T('map.to')) +
            '</span><input type="date" name="to" value="' +
            esc(view.to) +
            '"></label><button type="submit" class="primary">' +
            esc(T('stats.show')) +
            '</button></form></div><div class="stats">' +
            tile(data.totals.sightings, 'stats.total.sightings') +
            tile(data.totals.rhino_sightings, 'stats.total.rhinos') +
            tile(data.totals.held, 'stats.total.held') +
            tile(data.totals.observers, 'stats.total.observers') +
            '</div><h2>' +
            esc(T('stats.observers')) +
            '</h2><p class="muted small">' +
            esc(T('stats.observersHelp')) +
            '</p>' +
            observersHtml(data) +
            '<div class="grid g2" style="margin-top:20px"><div><h2>' +
            esc(T('stats.held')) +
            '</h2>' +
            table(['stats.col.kind', 'stats.col.reports', 'table.blank'], heldRows) +
            '<h2 style="margin-top:20px">' +
            esc(T('stats.months')) +
            '</h2>' +
            monthsHtml(data) +
            '</div><div><h2>' +
            esc(T('stats.rhinos')) +
            '</h2><p class="muted small">' +
            esc(T('stats.rhinosHelp')) +
            '</p>' +
            table(
                ['table.rhino', 'stats.col.sightings', 'stats.col.days', 'stats.col.last'],
                rhinoRows
            ) +
            '</div></div>';
        $('#stats-form').addEventListener('submit', event => {
            event.preventDefault();
            view.from = event.target.elements.from.value;
            view.to = event.target.elements.to.value;
            statsPage(main).catch(err => banner(err.message, true));
        });
    }

    /* ---------- import from a spreadsheet ---------- */

    /**
     * Show what the program made of the spreadsheet: the column match, a sample, the
     * problems, and the button to load it when it is clean.
     *
     * @param {Object} found From import_preview.
     * @returns {void}
     */
    function showPreview(found) {
        const option = (index, heading, chosen) => {
            return (
                '<option value="' +
                index +
                '"' +
                (chosen ? ' selected' : '') +
                '>' +
                esc(heading) +
                '</option>'
            );
        };
        const matches = found.fields
            .map(field => {
                return (
                    '<label><span>' +
                    esc(T('import.field.' + field)) +
                    '</span><select data-field="' +
                    field +
                    '">' +
                    option('', T('import.notInFile'), found.mapping[field] === undefined) +
                    found.headings
                        .map((h, i) => option(i, h, found.mapping[field] === i))
                        .join('') +
                    '</select></label>'
                );
            })
            .join('');
        const sample = found.sample.map(r => {
            return [
                r.name,
                T('sex.' + r.sex),
                r.dob || '',
                r.mother,
                r.code,
                T('status.' + r.status)
            ].map(esc);
        });
        const problems = found.problems.map(p => [p.row, esc(p.name), esc(p.text)]);
        const clean = found.problem_count === 0;
        $('#import-result').innerHTML =
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('import.match')) +
            '</h3>' +
            '<p class="muted small">' +
            esc(T('import.matchHelp')) +
            '</p><div class="grid g3">' +
            matches +
            '</div></div><h3>' +
            esc(T('import.sample', { n: found.rows })) +
            '</h3>' +
            table(
                [
                    'import.field.name',
                    'import.field.sex',
                    'import.field.dob',
                    'import.field.mother',
                    'import.field.code',
                    'import.field.status'
                ],
                sample
            ) +
            '<h3>' +
            esc(clean ? T('import.clean') : T('import.problems', { n: found.problem_count })) +
            '</h3>' +
            (clean
                ? ''
                : '<p class="muted small">' +
                  esc(T('import.problemsHelp')) +
                  '</p>' +
                  table(['import.col.row', 'table.rhino', 'import.col.problem'], problems)) +
            '<div class="row end" style="margin-top:14px">' +
            '<button type="button" class="primary" id="import-load"' +
            (clean ? '' : ' disabled') +
            '>' +
            esc(T('import.load', { n: found.rows })) +
            '</button></div>';
        $all('#import-result select').forEach(select => {
            select.addEventListener('change', () => check(readMapping()));
        });
        $('#import-load').addEventListener('click', load);
    }

    /**
     * The column match as chosen on the page.
     *
     * @returns {Object<string, number>} Column number per field.
     */
    function readMapping() {
        const mapping = {};
        $all('#import-result select').forEach(select => {
            if (select.value !== '') {
                mapping[select.dataset.field] = Number(select.value);
            }
        });
        return mapping;
    }

    /**
     * Ask the program to read and check the file.
     *
     * @param {Object} [mapping] The column match; left out, the program guesses it.
     * @returns {Promise<void>} Done.
     */
    async function check(mapping) {
        try {
            showPreview((await api('import_preview', { file: upload, mapping })).data);
        } catch (err) {
            $('#import-result').innerHTML = '<p class="error">' + esc(err.message) + '</p>';
        }
    }

    /**
     * Load the checked file into the register.
     *
     * @returns {Promise<void>} Done.
     */
    async function load() {
        try {
            const done = (await api('import_load', { file: upload, mapping: readMapping() })).data;
            window.location.hash = '#/animals';
            banner(T('import.done', done), false);
        } catch (err) {
            banner(err.message, true);
        }
    }

    /**
     * The page for loading rhinos from a spreadsheet.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function importPage(main) {
        upload = null;
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('import.title')) +
            '</h1><div class="muted">' +
            esc(T('import.intro')) +
            '</div></div></div><div class="card"><p>' +
            esc(T('import.how')) +
            '</p><div class="drop-zone" id="import-drop">' +
            '<input type="file" accept=".xlsx,.csv,.txt"><b>' +
            esc(T('import.drop')) +
            '</b><span class="small muted">' +
            esc(T('import.dropHint')) +
            '</span></div><p class="muted small" style="margin-top:10px">' +
            esc(T('import.noEr')) +
            '</p></div><div id="import-result" style="margin-top:16px"></div>';
        window.RhinoBoundaryView.dropZone($('#import-drop'), async files => {
            upload = (await window.RhinoBoundaryView.readFiles([files[0]]))[0];
            await check();
        });
    }

    return { statsPage, importPage };
};
