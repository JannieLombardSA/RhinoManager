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
    const { api, T, esc, $, $all, banner, recheck } = deps;
    const PERCENT = 100;
    const view = { from: '', to: '', preset: 'all' };
    let upload = null;
    /** The sheet the person chose to read; null lets the program choose. */
    let sheetName = null;
    /** Whether the list of columns stays open while the person changes a match. */
    let columnsOpen = false;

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
     * The period buttons and the dates they stand for.
     *
     * @returns {Object<string, {from: string, to: string}>} Dates per button.
     */
    function presets() {
        const DAY_MS = 86400000;
        const day = date => date.toISOString().slice(0, 10);
        const back = days => day(new Date(Date.now() - days * DAY_MS));
        return {
            d30: { from: back(30), to: '' },
            d90: { from: back(90), to: '' },
            y1: { from: back(365), to: '' },
            year: { from: new Date().getFullYear() + '-01-01', to: '' },
            all: { from: '', to: '' }
        };
    }

    /**
     * A list of bars: a label, a bar as long as its share of the largest, and the figure.
     *
     * @param {Object[]} rows The bars: label and note (HTML already safe to show), value,
     *     and optionally held (a second, red part) and bad (drawn in red).
     * @returns {string} HTML.
     */
    function barList(rows) {
        const most = rows.reduce((top, r) => Math.max(top, r.value + (r.held || 0)), 0);
        if (rows.length === 0) {
            return '<p class="muted">' + esc(T('word.none')) + '</p>';
        }
        return (
            '<div class="barlist">' +
            rows
                .map(r => {
                    return (
                        '<div class="barrow' +
                        (r.bad ? ' bad' : '') +
                        '"><span class="barlabel">' +
                        r.label +
                        '</span><span class="bartrack">' +
                        bar(r.value, most, 'good') +
                        (r.held ? bar(r.held, most, 'held') : '') +
                        '</span><span class="barvalue">' +
                        esc(r.value + (r.held ? ' + ' + r.held : '')) +
                        '</span><span class="barnote">' +
                        (r.note || '') +
                        '</span></div>'
                    );
                })
                .join('') +
            '</div>'
        );
    }

    /**
     * A chart of upright columns, one per month or per hour.
     *
     * @param {Object[]} columns The columns: label, value and optionally held (a second,
     *     red part) and name (said in full when the pointer rests on the column).
     * @returns {string} HTML.
     */
    function columnChart(columns) {
        const most = columns.reduce((top, c) => Math.max(top, c.value + (c.held || 0)), 0);
        const height = n => (most > 0 ? Math.round((n / most) * PERCENT) : 0);
        return (
            '<div class="colchart">' +
            columns
                .map(c => {
                    const title =
                        (c.name || c.label) + ': ' + c.value + (c.held ? ' + ' + c.held : '');
                    return (
                        '<div class="col" title="' +
                        esc(title) +
                        '"><span class="colvalue">' +
                        (c.value || '') +
                        '</span><span class="colbars">' +
                        (c.held
                            ? '<span class="held" style="height:' + height(c.held) + '%"></span>'
                            : '') +
                        '<span class="good" style="height:' +
                        height(c.value) +
                        '%"></span></span><span class="collabel">' +
                        esc(c.label) +
                        '</span></div>'
                    );
                })
                .join('') +
            '</div>'
        );
    }

    /**
     * The period in a few plain sentences.
     *
     * @param {Object} data From the stats action.
     * @returns {string} HTML.
     */
    function inShort(data) {
        const alive = data.rhinos.length;
        const unseen = data.rhinos.filter(r => r.sightings === 0);
        const total = data.totals.sightings + data.totals.held;
        const lines = [T('stats.short.seen', { seen: alive - unseen.length, alive })];
        if (unseen.length > 0) {
            lines.push(T('stats.short.unseen', { names: unseen.map(r => r.name).join(', ') }));
        }
        const busiest = data.observers.find(o => o.name);
        if (busiest) {
            lines.push(T('stats.short.observer', { name: busiest.name, n: busiest.reports }));
        }
        if (total > 0 && data.held.length > 0) {
            lines.push(
                T('stats.short.held', {
                    share: Math.round((data.totals.held / total) * PERCENT),
                    why: T('stats.kind.' + data.held[0].kind).toLowerCase()
                })
            );
        }
        return (
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('stats.short.title')) +
            '</h3><ul class="plain">' +
            lines.map(line => '<li>' + esc(line) + '</li>').join('') +
            '</ul></div>'
        );
    }

    /**
     * A card with a heading, a line of explanation and its picture.
     *
     * @param {string} key Language key of the heading; its explanation is the key with Help.
     * @param {string} body HTML of the picture.
     * @returns {string} HTML.
     */
    function panel(key, body) {
        return (
            '<div class="card statpanel"><h3 style="margin-top:0">' +
            esc(T(key)) +
            '</h3><p class="muted small">' +
            esc(T(key + 'Help')) +
            '</p>' +
            body +
            '</div>'
        );
    }

    /**
     * The pictures of the Statistics page.
     *
     * @param {Object} data From the stats action.
     * @returns {string} HTML.
     */
    function statPanels(data) {
        const MAX_OBSERVERS = 10;
        const MAX_MONTH_LABELS = 8;
        const rhinos = data.rhinos
            .slice()
            .sort((a, b) => a.sightings - b.sightings)
            .map(r => ({
                label: '<a href="#/rhino/' + Number(r.id) + '">' + esc(r.name) + '</a>',
                value: r.sightings,
                bad: r.sightings === 0,
                note: esc(r.last ? r.last.slice(0, 10) : T('word.never'))
            }));
        const every = Math.ceil(data.months.length / MAX_MONTH_LABELS);
        const months = data.months.map((m, i) => ({
            label: i % every === 0 ? m.month.slice(2) : '',
            name: m.month,
            value: m.sightings,
            held: m.held
        }));
        const hours = data.hours.map((n, hour) => ({ label: String(hour), value: n }));
        const places = data.places.map(p => ({ label: esc(p.place), value: p.sightings }));
        const observers = data.observers.slice(0, MAX_OBSERVERS).map(o => ({
            label: esc(o.name || T('stats.noObserver')),
            value: o.reports,
            held: o.held
        }));
        const held = data.held.map(h => ({
            label: esc(T('stats.kind.' + h.kind)),
            value: h.reports
        }));
        return (
            '<div class="statgrid">' +
            panel('stats.p.rhinos', '<div class="scrollbox">' + barList(rhinos) + '</div>') +
            panel('stats.p.months', columnChart(months)) +
            panel('stats.p.hours', columnChart(hours)) +
            panel('stats.p.observers', barList(observers)) +
            panel('stats.p.places', barList(places)) +
            panel(
                'stats.p.held',
                barList(held) +
                    '<p style="margin-bottom:0"><a href="#/review">' +
                    esc(T('stats.openReview')) +
                    '</a></p>'
            ) +
            '</div>'
        );
    }

    /**
     * The Statistics page: the period, what happened in it in a few sentences, pictures of
     * how often, when, where and by whom rhinos were recorded, and the full tables below.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function statsPage(main) {
        const data = (await api('stats', { from: view.from, to: view.to })).data;
        const periods = presets();
        const alive = data.rhinos.length;
        const seen = data.rhinos.filter(r => r.sightings > 0).length;
        const total = data.totals.sightings + data.totals.held;
        const heldShare = total > 0 ? Math.round((data.totals.held / total) * PERCENT) : 0;
        const buttons = Object.keys(periods)
            .map(key => {
                return (
                    '<button type="button" class="chip' +
                    (view.preset === key ? ' on' : '') +
                    '" data-period="' +
                    key +
                    '">' +
                    esc(T('stats.period.' + key)) +
                    '</button>'
                );
            })
            .join('');
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('stats.title')) +
            '</h1><div class="muted">' +
            esc(T('stats.intro')) +
            '</div><div class="chips" style="margin-top:10px">' +
            buttons +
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
            tile(seen + ' / ' + alive, 'stats.total.seen') +
            tile(data.totals.sightings, 'stats.total.sightings') +
            tile(data.totals.rhino_sightings, 'stats.total.rhinos') +
            tile(data.totals.observers, 'stats.total.observers') +
            tile(data.totals.held + ' (' + heldShare + '%)', 'stats.total.held') +
            '</div>' +
            inShort(data) +
            statPanels(data) +
            '<details class="fold"><summary>' +
            esc(T('stats.tables')) +
            '</summary><h3>' +
            esc(T('stats.observers')) +
            '</h3><p class="muted small">' +
            esc(T('stats.observersHelp')) +
            '</p>' +
            observersHtml(data) +
            '<h3>' +
            esc(T('stats.months')) +
            '</h3>' +
            monthsHtml(data) +
            '</details>';
        $all('[data-period]', main).forEach(button => {
            button.addEventListener('click', () => {
                Object.assign(view, periods[button.dataset.period], {
                    preset: button.dataset.period
                });
                statsPage(main).catch(err => banner(err.message, true));
            });
        });
        $('#stats-form').addEventListener('submit', event => {
            event.preventDefault();
            view.from = event.target.elements.from.value;
            view.to = event.target.elements.to.value;
            view.preset = '';
            statsPage(main).catch(err => banner(err.message, true));
        });
    }

    /* ---------- import from a spreadsheet ---------- */

    /**
     * The file in a few sentences: how many rhinos, how they were read and which IDs they get.
     *
     * @param {Object} found From import_preview.
     * @returns {string} HTML.
     */
    function summaryLines(found) {
        const sum = found.summary;
        const parts = (counts, prefix) => {
            return Object.keys(counts)
                .map(key => counts[key] + ' ' + T(prefix + key).toLowerCase())
                .join(', ');
        };
        const lines = [
            T('import.sum.status', { n: found.rows, parts: parts(sum.status, 'status.') }),
            T('import.sum.sex', { parts: parts(sum.sex, 'sex.') }),
            T('import.sum.dob', { parts: parts(sum.precision, 'import.dob.') }),
            T('import.sum.ids', sum.ids),
            T('import.sum.mothers', {
                known: sum.mothers.known || 0,
                outside: sum.mothers.outside || 0
            })
        ];
        if (sum.orphans) {
            lines.push(T('import.sum.orphans', { n: sum.orphans }));
        }
        if (sum.notch_fits.length) {
            const names = sum.notch_fits.map(name => T('notchPattern.' + name)).join(', ');
            lines.push(T('import.sum.notchFits', { patterns: names }));
        } else if (sum.ids.notch) {
            lines.push(T('import.sum.notchNoFit'));
        }
        return '<ul class="plain">' + lines.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>';
    }

    /**
     * The file's columns, each with the field it was taken for and how its values were read.
     *
     * @param {Object} found From import_preview.
     * @returns {string} HTML.
     */
    function columnRows(found) {
        const option = (field, chosen) => {
            const label = field ? T('import.field.' + field) : T('import.notUsed');
            return (
                '<option value="' +
                field +
                '"' +
                (chosen ? ' selected' : '') +
                '>' +
                esc(label) +
                '</option>'
            );
        };
        return found.columns.map((column, i) => {
            const select =
                '<select data-col="' +
                i +
                '">' +
                option('', !column.field) +
                found.fields.map(f => option(f, column.field === f)).join('') +
                '</select>';
            const values = column.values
                .map(v => {
                    const shown = v.value === '' ? T('import.emptyCell') : v.value;
                    return esc(shown + ' (' + v.n + ') → ' + v.meaning);
                })
                .join('<br>');
            return [esc(column.heading), select, values || '<span class="muted">–</span>'];
        });
    }

    /**
     * The verdict at the top: whether the file can be loaded, and where it was read from.
     *
     * @param {Object} found From import_preview.
     * @returns {string} HTML.
     */
    function verdict(found) {
        const clean = found.problem_count === 0;
        const source = found.sheet
            ? T('import.source.sheet', { sheet: found.sheet, row: found.heading_row })
            : T('import.source.file', { row: found.heading_row });
        const option = sheet => {
            const key = sheet.list ? 'import.sheet.option' : 'import.sheet.optionNot';
            return (
                '<option value="' +
                esc(sheet.name) +
                '"' +
                (sheet.name === found.sheet ? ' selected' : '') +
                '>' +
                esc(T(key, sheet)) +
                '</option>'
            );
        };
        const picker =
            found.sheets.length > 1
                ? '<label class="inline"><span>' +
                  esc(T('import.sheet.label')) +
                  '</span> <select id="import-sheet">' +
                  found.sheets.map(option).join('') +
                  '</select></label>'
                : '';
        return (
            '<div class="card verdict ' +
            (clean ? 'ok' : 'stop') +
            '"><h3 style="margin-top:0">' +
            esc(
                clean
                    ? T('import.verdict.ok', { n: found.rows })
                    : T('import.verdict.stop', { n: found.problem_count })
            ) +
            '</h3><p>' +
            esc(source + ' ' + T(clean ? 'import.verdict.okHelp' : 'import.verdict.stopHelp')) +
            '</p>' +
            picker +
            '</div>'
        );
    }

    /**
     * What was decided for the person, one line per kind, each opening to its rhinos.
     *
     * @param {Object} found From import_preview.
     * @returns {string} HTML.
     */
    function decided(found) {
        return found.notes
            .map(group => {
                const rows = group.items.map(p => [p.row, esc(p.name), esc(p.text)]);
                return (
                    '<details class="fold"><summary>' +
                    esc(group.text) +
                    '</summary>' +
                    table(['import.col.row', 'table.rhino', 'import.col.note'], rows) +
                    '</details>'
                );
            })
            .join('');
    }

    /**
     * Show what the program made of the spreadsheet, in the order a person checks it: can
     * it be loaded, what must be fixed, the totals, what was decided for them, how the
     * columns were read, the first rhinos, and the button to load.
     *
     * @param {Object} found From import_preview.
     * @returns {void}
     */
    function showPreview(found) {
        const sample = found.sample.map(r => {
            return [
                r.name,
                T('sex.' + r.sex),
                r.dob ? r.dob + ' (' + T('precision.' + r.dob_precision) + ')' : '',
                r.mother,
                r.ids.join(', '),
                T('status.' + r.status)
            ].map(esc);
        });
        const clean = found.problem_count === 0;
        const unused = found.columns.filter(c => !c.field && c.heading).map(c => c.heading);
        const used = found.columns.length - found.columns.filter(c => !c.field).length;
        let step = 0;
        const heading = key => {
            step += 1;
            return '<h3>' + step + '. ' + esc(T(key)) + '</h3>';
        };
        const problems = clean
            ? ''
            : '<h3>' +
              esc(T('import.toFix')) +
              '</h3>' +
              table(
                  ['import.col.row', 'table.rhino', 'import.col.problem'],
                  found.problems.map(p => [p.row, esc(p.name), esc(p.text)])
              );
        $('#import-result').innerHTML =
            verdict(found) +
            problems +
            heading('import.step.totals') +
            '<div class="card">' +
            summaryLines(found) +
            '</div>' +
            (found.note_count
                ? heading('import.step.decided') +
                  '<p class="muted small">' +
                  esc(T('import.step.decidedHelp')) +
                  '</p>' +
                  decided(found)
                : '') +
            heading('import.step.columns') +
            '<p>' +
            esc(
                T('import.columns.used', { used, all: found.columns.length }) +
                    (unused.length
                        ? ' ' + T('import.columns.unused', { names: unused.join(', ') })
                        : '')
            ) +
            '</p><details class="fold" id="import-columns"' +
            (columnsOpen ? ' open' : '') +
            '><summary>' +
            esc(T('import.columns.show')) +
            '</summary><p class="muted small">' +
            esc(T('import.matchHelp')) +
            '</p>' +
            table(['import.col.column', 'import.col.field', 'import.col.read'], columnRows(found)) +
            '</details>' +
            heading('import.step.sample') +
            table(
                [
                    'import.field.name',
                    'import.field.sex',
                    'import.field.dob',
                    'import.field.mother',
                    'import.col.ids',
                    'import.field.status'
                ],
                sample
            ) +
            '<div class="row end" style="margin-top:14px">' +
            '<button type="button" class="primary" id="import-load"' +
            (clean ? '' : ' disabled') +
            '>' +
            esc(T('import.load', { n: found.rows })) +
            '</button></div>';
        $all('#import-result select[data-col]').forEach(select => {
            select.addEventListener('change', () => {
                columnsOpen = true;
                check(readMapping());
            });
        });
        if ($('#import-sheet')) {
            $('#import-sheet').addEventListener('change', event => {
                sheetName = event.target.value;
                columnsOpen = false;
                check();
            });
        }
        $('#import-load').addEventListener('click', load);
    }

    /**
     * The column match as chosen on the page.
     *
     * @returns {Object<string, number>} Column number per field.
     */
    function readMapping() {
        const mapping = {};
        $all('#import-result select[data-col]').forEach(select => {
            if (select.value !== '') {
                mapping[select.value] = Number(select.dataset.col);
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
            const asked = { file: upload, mapping, sheet: sheetName };
            showPreview((await api('import_preview', asked)).data);
        } catch (err) {
            $('#import-result').innerHTML =
                '<div class="card verdict stop"><h3 style="margin-top:0">' +
                esc(T('import.verdict.refused')) +
                '</h3><p>' +
                esc(err.message) +
                '</p></div>';
        }
    }

    /**
     * Load the checked file into the register.
     *
     * @returns {Promise<void>} Done.
     */
    async function load() {
        try {
            const asked = { file: upload, mapping: readMapping(), sheet: sheetName };
            const done = (await api('import_load', asked)).data;
            window.location.hash = '#/animals';
            banner(T('import.done', done), false);
            // reports held only because their rhino was not yet in the register can go in now
            await recheck();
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
            sheetName = null;
            columnsOpen = false;
            await check();
        });
    }

    return { statsPage, importPage };
};
