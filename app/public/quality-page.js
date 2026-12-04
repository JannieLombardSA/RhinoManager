'use strict';
/**
 * Rhino Manager: the Report quality page (superusers).
 *
 * Who created the rhino reports in EarthRanger, how many of each person's reports had a
 * fault of capture, which faults, and the list of those reports to take up with the person.
 */
window.RhinoQuality = function qualityPage(deps) {
    const { api, T, esc, $, $all, table, stat, form, fmtTime, banner } = deps;
    const GOOD_SCORE = 95;
    const FAIR_SCORE = 80;
    const DAY_CHARS = 10;
    const view = { from: '', to: '', person: null, open: false, issues: [] };

    /**
     * The name shown for a person who created reports.
     *
     * @param {Object} line A score line or a report.
     * @returns {string} The name, or words saying it is not known.
     */
    function creatorName(line) {
        return line.name || line.created_name || line.created_by || T('quality.unknown');
    }

    /**
     * A small grey line under a name; nothing when there is no text.
     *
     * @param {string} text The text.
     * @returns {string} HTML.
     */
    function small(text) {
        return text ? '<div class="small muted">' + esc(text) + '</div>' : '';
    }

    /**
     * A figure that is listed but not counted.
     *
     * @param {number|string} value The figure.
     * @returns {string} HTML.
     */
    function grey(value) {
        return '<span class="muted">' + esc(value) + '</span>';
    }

    /**
     * A score as a coloured badge.
     *
     * @param {number} score 0 to 100.
     * @returns {string} HTML.
     */
    function scoreTag(score) {
        let kind = 'bad';
        if (score >= GOOD_SCORE) {
            kind = 'ok';
        } else if (score >= FAIR_SCORE) {
            kind = 'warn';
        }
        return '<span class="tag ' + kind + '">' + Number(score) + '%</span>';
    }

    /**
     * The table of people, worst score first.
     *
     * @param {Object} data The scores.
     * @returns {string} HTML.
     */
    function peopleHtml(data) {
        const kindsText = (p, kinds) =>
            kinds
                .filter(kind => p.kinds[kind] > 0)
                .sort((x, y) => p.kinds[y] - p.kinds[x])
                .map(kind => T('stats.kind.' + kind) + ' ' + p.kinds[kind])
                .join(', ');
        const head = [
            'quality.col.creator',
            'quality.col.reports',
            'quality.col.faulty',
            'quality.col.score',
            'quality.col.faults',
            'quality.col.corrected',
            'quality.col.open',
            'quality.col.takenUp',
            'quality.col.listed'
        ];
        const rows = data.people.map(p => [
            '<a href="#" data-person="' +
                esc(p.created_by) +
                '"><b class="nowrap">' +
                esc(creatorName(p)) +
                '</b></a>' +
                small(p.created_by),
            p.reports,
            p.faulty,
            scoreTag(p.score),
            esc(kindsText(p, data.counted)),
            p.corrected || '',
            p.open || '',
            p.taken_up || '',
            grey(kindsText(p, data.listed))
        ]);
        return table(head, rows);
    }

    /**
     * What became of a faulty report: corrected (by whom, when) or still wrong.
     *
     * @param {Object} x The report.
     * @returns {string} HTML.
     */
    function stateHtml(x) {
        if (!x.counts) {
            return '<span class="muted">' + esc(T('quality.notCounted')) + '</span>';
        }
        if (x.still_wrong) {
            return '<span class="tag bad">' + esc(T('quality.stillWrong')) + '</span>';
        }
        const by = x.corrected_by ? T('quality.correctedBy', { name: x.corrected_by }) : '';
        return (
            '<span class="tag ok">' +
            esc(T('quality.corrected')) +
            '</span><div class="small muted">' +
            esc([by, fmtTime(x.corrected_at)].filter(Boolean).join(', ')) +
            '</div>'
        );
    }

    /**
     * Whether a faulty report was taken up with the person, and the button to note it.
     *
     * @param {Object} x The report.
     * @returns {string} HTML.
     */
    function takenUpHtml(x) {
        if (x.taken_up_at) {
            return (
                esc(x.taken_up_by || '') +
                ', ' +
                esc(fmtTime(x.taken_up_at)) +
                (x.taken_up_note ? '<div class="small">' + esc(x.taken_up_note) + '</div>' : '') +
                ' <button type="button" data-undo="' +
                Number(x.er_serial) +
                '">' +
                esc(T('quality.undo')) +
                '</button>'
            );
        }
        return (
            '<button type="button" data-take="' +
            Number(x.er_serial) +
            '">' +
            esc(T('quality.takeUp')) +
            '</button>'
        );
    }

    /**
     * The list of faulty reports of the person chosen (or of everyone).
     *
     * @returns {string} HTML.
     */
    function issuesHtml() {
        const rows = view.issues.map(x => [
            '<span class="nowrap">' + esc(fmtTime(x.time)) + '</span>',
            esc(x.er_serial),
            esc(creatorName(x)),
            esc(x.reported_by || ''),
            esc(x.first_detail || ''),
            stateHtml(x),
            takenUpHtml(x)
        ]);
        const title =
            view.person === null
                ? T('quality.issuesAll', { n: view.issues.length })
                : T('quality.issuesOf', { n: view.issues.length, name: view.personName });
        return (
            '<div class="head" style="margin-top:26px"><div><h2 style="margin:0">' +
            esc(title) +
            '</h2></div><div class="row"><label class="check"><input type="checkbox" id="q-open"' +
            (view.open ? ' checked' : '') +
            '> ' +
            esc(T('quality.onlyOpen')) +
            '</label>' +
            (view.person === null
                ? ''
                : '<button type="button" id="q-all">' + esc(T('quality.showAll')) + '</button>') +
            '<button type="button" id="q-csv">' +
            esc(T('quality.download')) +
            '</button></div></div>' +
            table(
                [
                    'table.when',
                    'table.erNo',
                    'quality.col.creator',
                    'table.reportedBy',
                    'quality.col.fault',
                    'quality.col.state',
                    'quality.col.takenUp'
                ],
                rows
            )
        );
    }

    /**
     * One value for a CSV file.
     *
     * @param {*} value The value.
     * @returns {string} The value, quoted.
     */
    function csvCell(value) {
        const text = value === null || value === undefined ? '' : String(value);
        // a leading =, +, - or @ would be run as a formula by a spreadsheet
        const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
        return '"' + safe.replace(/"/g, '""') + '"';
    }

    /**
     * Download the list shown as a CSV file.
     *
     * @returns {void}
     */
    function download() {
        const head = [
            'time',
            'er_serial',
            'created_by',
            'created_name',
            'reported_by',
            'faults',
            'counts',
            'still_wrong',
            'corrected_by',
            'corrected_at',
            'taken_up_by',
            'taken_up_at',
            'taken_up_note'
        ];
        const lines = view.issues.map(x =>
            head.map(col => csvCell(col === 'faults' ? x.first_detail : x[col])).join(',')
        );
        const blob = new Blob(['﻿' + head.join(',') + '\r\n' + lines.join('\r\n')], {
            type: 'text/csv;charset=utf-8'
        });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'report-faults-' + new Date().toISOString().slice(0, DAY_CHARS) + '.csv';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(link.href);
    }

    /**
     * Note that a report was taken up with the person, or remove the note.
     *
     * @param {Element} main The page.
     * @param {number} serial The report's ER number.
     * @param {boolean} undo True to remove the note.
     * @returns {void}
     */
    function takeUp(main, serial, undo) {
        if (undo) {
            api('quality_take_up', { er_serial: serial, undo: true }).then(
                () => page(main),
                err => banner(err.message, true)
            );
            return;
        }
        form(
            {
                title: T('quality.takeUpTitle', { serial }),
                fields: [
                    { t: 'note', text: T('quality.takeUpNote') },
                    { k: 'note', l: 'quality.noteField', t: 'textarea' }
                ],
                values: {}
            },
            async values => {
                await api('quality_take_up', { er_serial: serial, note: values.note });
                page(main);
            }
        );
    }

    /**
     * Wire the page's buttons.
     *
     * @param {Element} main The page.
     * @returns {void}
     */
    function wire(main) {
        $('#q-go').addEventListener('click', () => {
            view.from = $('#q-from').value;
            view.to = $('#q-to').value;
            page(main);
        });
        $all('[data-person]', main).forEach(link => {
            link.addEventListener('click', event => {
                event.preventDefault();
                view.person = link.dataset.person;
                view.personName = link.textContent;
                page(main);
            });
        });
        $('#q-open').addEventListener('change', event => {
            view.open = event.target.checked;
            page(main);
        });
        if ($('#q-all')) {
            $('#q-all').addEventListener('click', () => {
                view.person = null;
                page(main);
            });
        }
        $('#q-csv').addEventListener('click', download);
        $all('[data-take]', main).forEach(button => {
            const serial = Number(button.dataset.take);
            button.addEventListener('click', () => takeUp(main, serial, false));
        });
        $all('[data-undo]', main).forEach(button => {
            button.addEventListener('click', () => takeUp(main, Number(button.dataset.undo), true));
        });
    }

    /**
     * Draw the page.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function page(main) {
        const when = { from: view.from || undefined, to: view.to || undefined };
        const data = (await api('quality', when)).data;
        const asked = Object.assign({ open: view.open }, when);
        if (view.person !== null) {
            asked.created_by = view.person;
        }
        view.issues = (await api('quality_issues', asked)).data;
        const totals = data.totals;
        const unknown =
            data.unknown_creator > 0
                ? '<div class="banner">' +
                  esc(T('quality.unknownNote', { n: data.unknown_creator })) +
                  '</div>'
                : '';
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('quality.title')) +
            '</h1><div class="muted">' +
            esc(T('quality.intro')) +
            '</div></div><div class="row">' +
            '<input type="date" id="q-from" style="width:auto" value="' +
            esc(view.from) +
            '" title="' +
            esc(T('field.from')) +
            '"><input type="date" id="q-to" style="width:auto" value="' +
            esc(view.to) +
            '" title="' +
            esc(T('field.to')) +
            '"><button type="button" id="q-go">' +
            esc(T('button.show')) +
            '</button></div></div>' +
            unknown +
            '<div class="grid g4">' +
            stat(totals.reports, T('quality.tile.reports'), 'hero') +
            stat(totals.faulty, T('quality.tile.faulty')) +
            stat(totals.score + '%', T('quality.tile.score')) +
            stat(totals.open, T('quality.tile.open')) +
            '</div><div class="card" style="margin-top:16px">' +
            '<p class="small muted" style="margin-top:0">' +
            esc(T('quality.how')) +
            '</p>' +
            peopleHtml(data) +
            '</div>' +
            issuesHtml();
        wire(main);
    }

    return { page };
};
