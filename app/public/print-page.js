'use strict';
/**
 * Rhino Manager: the Printouts page. Three printouts, each drawn on the page first and then
 * printed from the browser: identikits (one page per rhino), the notch sheet (every living
 * rhino's ears on a few pages) and the population summary for a year.
 *
 * @param {Object} deps Shared helpers from app.js.
 * @returns {{page: function(Element): Promise<void>}} The page.
 */
window.RhinoPrintouts = function printouts(deps) {
    const { api, T, esc, $, $all, fmtDate, earsSvg, loadRhinos } = deps;
    /** EXIF orientation as a turn in degrees. */
    const TURNS = { 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 };
    const PHOTO_SIZE = 900;
    const AGE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', '?'];
    const SEXES = ['M', 'F', 'U'];
    const FIRST_YEAR = 1990;
    const state = { kind: 'identikits', chosen: new Set(), rhinos: [] };

    /* ---------- the page ---------- */

    /**
     * Draw the page.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function page(main) {
        state.rhinos = ((await loadRhinos()) || []).filter(r => r.status === 'alive');
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('po.title')) +
            '</h1><div class="muted">' +
            esc(T('po.about')) +
            '</div></div></div>' +
            '<div class="po-controls card">' +
            '<div class="segmented" role="group">' +
            ['identikits', 'notch_sheet', 'population']
                .map(
                    k =>
                        '<button type="button" data-kind="' +
                        k +
                        '"' +
                        (k === state.kind ? ' class="on"' : '') +
                        '>' +
                        esc(T('po.kind.' + k)) +
                        '</button>'
                )
                .join('') +
            '</div><div id="po-options"></div>' +
            '<div class="row end"><button type="button" id="po-show">' +
            esc(T('po.show')) +
            '</button><button type="button" id="po-print" class="primary" disabled>' +
            esc(T('po.print')) +
            '</button></div></div>' +
            '<div id="po-sheet" class="po-sheet"></div>';
        $all('.po-controls [data-kind]').forEach(b =>
            b.addEventListener('click', () => {
                state.kind = b.dataset.kind;
                $all('.po-controls [data-kind]').forEach(x => x.classList.toggle('on', x === b));
                drawOptions();
                $('#po-sheet').innerHTML = '';
                $('#po-print').disabled = true;
            })
        );
        $('#po-show').addEventListener('click', show);
        $('#po-print').addEventListener('click', () => window.print());
        drawOptions();
    }

    /**
     * The choices for the printout picked.
     *
     * @returns {void}
     */
    function drawOptions() {
        const box = $('#po-options');
        if (state.kind === 'identikits') {
            box.innerHTML =
                '<p class="muted">' +
                esc(T('po.identikits.about')) +
                '</p><input type="search" id="po-find" data-t-placeholder="po.find" placeholder="' +
                esc(T('po.find')) +
                '"><div class="po-pick">' +
                state.rhinos
                    .map(
                        r =>
                            '<label><input type="checkbox" value="' +
                            r.id +
                            '"' +
                            (state.chosen.has(r.id) ? ' checked' : '') +
                            '> ' +
                            esc(r.name) +
                            ' <span class="code muted">' +
                            esc(r.code || '') +
                            '</span></label>'
                    )
                    .join('') +
                '</div><div class="small muted" id="po-count"></div>';
            $('#po-find').addEventListener('input', event => {
                const q = event.target.value.trim().toLowerCase();
                $all('.po-pick label').forEach(l => {
                    l.classList.toggle(
                        'hidden',
                        q !== '' && !l.textContent.toLowerCase().includes(q)
                    );
                });
            });
            $all('.po-pick input').forEach(i =>
                i.addEventListener('change', () => {
                    const id = Number(i.value);
                    if (i.checked) {
                        state.chosen.add(id);
                    } else {
                        state.chosen.delete(id);
                    }
                    countChosen();
                })
            );
            countChosen();
        } else if (state.kind === 'notch_sheet') {
            box.innerHTML = '<p class="muted">' + esc(T('po.notchSheet.about')) + '</p>';
        } else {
            const thisYear = new Date().getFullYear();
            const years = [];
            for (let y = thisYear; y >= FIRST_YEAR; y -= 1) {
                years.push('<option>' + y + '</option>');
            }
            box.innerHTML =
                '<p class="muted">' +
                esc(T('po.population.about')) +
                '</p><label class="inline">' +
                esc(T('po.year')) +
                ' <select id="po-year">' +
                years.join('') +
                '</select></label>';
        }
    }

    /**
     * How many rhinos are chosen for identikits.
     *
     * @returns {void}
     */
    function countChosen() {
        $('#po-count').textContent =
            state.chosen.size === 0
                ? T('po.allAlive', { n: state.rhinos.length })
                : T('po.chosen', { n: state.chosen.size });
    }

    /**
     * Fetch and draw the printout.
     *
     * @returns {Promise<void>} Done.
     */
    async function show() {
        const sheet = $('#po-sheet');
        sheet.innerHTML = '<p class="muted">' + esc(T('po.making')) + '</p>';
        const body = { kind: state.kind };
        if (state.kind === 'identikits') {
            body.ids = Array.from(state.chosen);
        }
        if (state.kind === 'population') {
            body.year = $('#po-year').value;
        }
        const made = (await api('printout', body)).data;
        if (made.kind === 'identikits') {
            sheet.innerHTML = made.rhinos.map(r => identikitHtml(r, made)).join('');
            await loadPhotos(made.rhinos);
        } else if (made.kind === 'notch_sheet') {
            sheet.innerHTML = notchSheetHtml(made);
        } else {
            sheet.innerHTML = populationHtml(made);
        }
        $('#po-print').disabled = false;
    }

    /* ---------- parts shared by the printouts ---------- */

    /**
     * The top of a printed page.
     *
     * @param {Object} made The printout's data.
     * @param {string} title The printout's name.
     * @returns {string} HTML.
     */
    function pageHead(made, title) {
        return (
            '<div class="po-top"><span>' +
            esc(made.reserve) +
            '</span><span>' +
            esc(title) +
            '</span><span>' +
            esc(T('po.printed', { date: fmtDate(made.date) })) +
            '</span></div>'
        );
    }

    /**
     * The foot of a printed page.
     *
     * @returns {string} HTML.
     */
    function pageFoot() {
        return '<div class="po-foot">' + esc(T('po.foot')) + '</div>';
    }

    /**
     * A line of facts, left out when empty.
     *
     * @param {string} key The label's key.
     * @param {string} html The value as HTML.
     * @returns {string} HTML.
     */
    function fact(key, html) {
        return html ? '<dt>' + esc(T(key)) + '</dt><dd>' + html + '</dd>' : '';
    }

    /**
     * A date of birth as precise as it is known.
     *
     * @param {string|null} dob yyyy-mm-dd.
     * @param {string} precision day, month, year or estimate.
     * @returns {string} The date as text.
     */
    function bornDate(dob, precision) {
        if (!dob) {
            return '';
        }
        if (precision === 'year') {
            return dob.slice(0, 4);
        }
        if (precision === 'estimate') {
            return T('po.circa', { date: dob.slice(0, 4) });
        }
        if (precision === 'month') {
            const ms = Date.parse(dob.slice(0, 7) + '-15T00:00:00Z');
            return new Date(ms).toLocaleDateString('en-GB', {
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC'
            });
        }
        return fmtDate(dob);
    }

    /**
     * A rhino's date of birth with its age.
     *
     * @param {Object} r The rhino.
     * @returns {string} HTML.
     */
    function born(r) {
        if (!r.dob) {
            return esc(r.dob_text || '');
        }
        return (
            esc(bornDate(r.dob, r.dob_precision)) +
            (r.age_years !== null && r.age_years !== undefined
                ? ' <span class="muted">(' + esc(T('po.age', { years: r.age_years })) + ')</span>'
                : '')
        );
    }

    /**
     * The ear drawing with a line saying where it came from.
     *
     * @param {Object} e The ears: marks, source, sum.
     * @returns {string} HTML.
     */
    function earsHtml(e) {
        if (e.source === 'none') {
            return '<div class="po-noears">' + esc(T('po.ears.none')) + '</div>';
        }
        return (
            earsSvg(e.marks, { print: true }) +
            '<div class="po-caption">' +
            esc(T('po.ears.' + e.source)) +
            '</div>'
        );
    }

    /* ---------- identikits ---------- */

    /**
     * Where a rhino came from: born here, or introduced, with the latest introduction.
     *
     * @param {Object} r The rhino's identikit data.
     * @returns {string} HTML.
     */
    function originHtml(r) {
        let detail = r.origin_text ? ': ' + esc(r.origin_text) : '';
        const i = r.introduction;
        if (i) {
            detail =
                ': ' +
                esc(i.source) +
                ', ' +
                fmtDate(i.date) +
                (i.source_id ? ' (' + esc(i.source_id) + ')' : '');
        }
        const kind = i ? 'introduced' : r.origin;
        return esc(T('origin.' + kind)) + detail;
    }

    /**
     * One identikit page.
     *
     * @param {Object} r The rhino's identikit data.
     * @param {Object} made The printout.
     * @returns {string} HTML.
     */
    function identikitHtml(r, made) {
        const origin = originHtml(r);
        const calves = r.calves
            .map(
                c =>
                    esc(c.name) +
                    ' <span class="muted">(' +
                    esc(T('sex.' + c.sex)) +
                    (c.dob ? ', ' + esc(c.dob.slice(0, 4)) : '') +
                    ')</span>'
            )
            .join(', ');
        const marks = [];
        if (r.orphan) {
            marks.push(T('po.orphan'));
        }
        if (r.in_care) {
            marks.push(T('po.inCare'));
        }
        if (r.status !== 'alive') {
            marks.push(T('status.' + r.status));
        }
        return (
            '<section class="po-page po-identikit">' +
            pageHead(made, T('po.kind.identikits')) +
            '<div class="po-title"><div><h2>' +
            esc(r.name) +
            '</h2><div class="po-sub">' +
            esc(T('sex.' + r.sex)) +
            (r.age_class ? ' · ' + esc(T('po.class', { cls: r.age_class })) : '') +
            (marks.length ? ' · ' + esc(marks.join(' · ')) : '') +
            '</div></div><div class="po-number"><span>' +
            esc(T('po.notchNumber')) +
            '</span><strong>' +
            esc(r.code || T('po.noNumber')) +
            '</strong></div></div>' +
            '<div class="po-body"><div class="po-photo" data-photo="' +
            (r.photo_id || '') +
            '">' +
            (r.photo_id ? '' : '<span>' + esc(T('po.noPhoto')) + '</span>') +
            '</div><dl class="po-facts">' +
            fact('po.f.born', born(r)) +
            fact('po.f.mother', esc(r.mother || '')) +
            fact('po.f.father', esc(r.father || '')) +
            fact('po.f.origin', origin) +
            fact('po.f.calves', calves) +
            fact('po.f.notched', r.last_notched ? fmtDate(r.last_notched) : '') +
            fact('po.f.lastSeen', r.last_seen ? fmtDate(r.last_seen) : esc(T('po.never'))) +
            fact(
                'po.f.dna',
                r.dna
                    .map(
                        d =>
                            esc(d.sample_number || T('po.noSampleNumber')) +
                            ' (' +
                            fmtDate(d.date) +
                            ')'
                    )
                    .join(', ')
            ) +
            fact('po.f.notes', esc(r.notes || '')) +
            '</dl></div><div class="po-ears">' +
            earsHtml(r.ears) +
            '</div>' +
            pageFoot() +
            '</section>'
        );
    }

    /**
     * Put each rhino's photo in its frame, turned the way the camera held it.
     *
     * @param {Object[]} rhinos The identikits.
     * @returns {Promise<void>} Done.
     */
    async function loadPhotos(rhinos) {
        for (const r of rhinos) {
            if (!r.photo_id) {
                continue;
            }
            const frame = document.querySelector('.po-photo[data-photo="' + r.photo_id + '"]');
            try {
                const p = (await api('ear_photo', { id: r.photo_id })).data;
                frame.innerHTML = '<img alt="" src="' + (await turned(p)) + '">';
            } catch (err) {
                frame.innerHTML = '<span>' + esc(T('po.noPhoto')) + '</span>';
                console.warn('photo not shown', err);
            }
        }
    }

    /**
     * A photo turned upright and made smaller for printing.
     *
     * @param {{type: string, data: string, orientation: number}} p The photo.
     * @returns {Promise<string>} A data address of the picture.
     */
    async function turned(p) {
        const img = new window.Image();
        img.src = 'data:' + p.type + ';base64,' + p.data;
        await img.decode();
        const turn = TURNS[p.orientation] || 0;
        const scale = Math.min(1, PHOTO_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * scale);
        const h = Math.round(img.naturalHeight * scale);
        const sideways = turn === 90 || turn === 270;
        const canvas = document.createElement('canvas');
        canvas.width = sideways ? h : w;
        canvas.height = sideways ? w : h;
        const g = canvas.getContext('2d');
        g.translate(canvas.width / 2, canvas.height / 2);
        g.rotate((turn * Math.PI) / 180);
        g.drawImage(img, -w / 2, -h / 2, w, h);
        return canvas.toDataURL('image/jpeg', 0.85);
    }

    /* ---------- the notch sheet ---------- */

    /**
     * The notch sheet.
     *
     * @param {Object} made The printout.
     * @returns {string} HTML.
     */
    function notchSheetHtml(made) {
        const cells = made.rhinos
            .map(
                r =>
                    '<div class="po-cell">' +
                    earsHtml(r.ears) +
                    '<div class="po-cell-name"><strong>' +
                    esc(r.name) +
                    '</strong><span class="po-cell-number">' +
                    esc(r.code || T('po.noNumber')) +
                    '</span></div><div class="small">' +
                    esc(T('sex.' + r.sex)) +
                    (r.age_class ? ' · ' + esc(T('po.class', { cls: r.age_class })) : '') +
                    (r.mother ? ' · ' + esc(T('po.motherShort', { name: r.mother })) : '') +
                    '</div></div>'
            )
            .join('');
        return (
            '<section class="po-page po-notchsheet">' +
            pageHead(made, T('po.kind.notch_sheet')) +
            '<p class="small">' +
            esc(T('po.notchSheet.key', { n: made.rhinos.length })) +
            '</p><div class="po-grid">' +
            cells +
            '</div>' +
            pageFoot() +
            '</section>'
        );
    }

    /* ---------- the population summary ---------- */

    /**
     * A simple table, or a line saying there is nothing.
     *
     * @param {string[]} head Column label keys.
     * @param {string[][]} rows Cells as HTML.
     * @returns {string} HTML.
     */
    function poTable(head, rows) {
        if (rows.length === 0) {
            return '<p class="muted">' + esc(T('po.none')) + '</p>';
        }
        return (
            '<table class="po-table"><thead><tr>' +
            head.map(h => '<th>' + esc(T(h)) + '</th>').join('') +
            '</tr></thead><tbody>' +
            rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') +
            '</tbody></table>'
        );
    }

    /**
     * The population summary.
     *
     * @param {Object} made The printout.
     * @returns {string} HTML.
     */
    function populationHtml(made) {
        const s = made.summary;
        const figures = [
            [s.population, 'po.p.population'],
            [s.by_sex.M, 'po.p.males'],
            [s.by_sex.F, 'po.p.females'],
            [s.by_sex.U, 'po.p.unknown'],
            [s.orphans_in_care, 'po.p.orphans'],
            [s.seen_recently, 'po.p.seenRecently']
        ];
        const classRows = AGE_CLASSES.filter(c => s.by_class[c] && s.by_class[c].total > 0).map(
            c => [
                esc(c === '?' ? T('po.classUnknown') : c + ' (' + T('class.' + c) + ')'),
                ...SEXES.map(x => String(s.by_class[c][x])),
                '<strong>' + s.by_class[c].total + '</strong>'
            ]
        );
        classRows.push([
            '<strong>' + esc(T('po.total')) + '</strong>',
            ...SEXES.map(x => '<strong>' + s.by_sex[x] + '</strong>'),
            '<strong>' + s.population + '</strong>'
        ]);
        return (
            '<section class="po-page po-population">' +
            pageHead(made, T('po.kind.population')) +
            '<h2>' +
            esc(T('po.population.title', { year: s.year })) +
            '</h2><p class="small muted">' +
            esc(T('po.population.asAt', { date: fmtDate(s.date), days: s.seen_recently_days })) +
            '</p><div class="po-figures">' +
            figures
                .map(
                    f => '<div><strong>' + f[0] + '</strong><span>' + esc(T(f[1])) + '</span></div>'
                )
                .join('') +
            '</div><h3>' +
            esc(T('po.population.byClass')) +
            '</h3>' +
            poTable(
                ['po.h.class', 'po.h.males', 'po.h.females', 'po.h.unknown', 'po.h.total'],
                classRows
            ) +
            '<h3>' +
            esc(T('po.population.births', { year: s.year, n: s.births.length })) +
            '</h3>' +
            poTable(
                ['po.h.name', 'po.h.sex', 'po.h.born', 'po.h.mother'],
                s.births.map(b => [
                    esc(b.name),
                    esc(T('sex.' + b.sex)),
                    esc(bornDate(b.dob, b.dob_precision)),
                    esc(b.mother || '')
                ])
            ) +
            '<h3>' +
            esc(T('po.population.deaths', { year: s.year, n: s.deaths.length })) +
            '</h3>' +
            poTable(
                ['po.h.name', 'po.h.sex', 'po.h.date', 'po.h.cause'],
                s.deaths.map(d => [
                    esc(d.name) +
                        (d.presumed
                            ? ' <span class="muted">(' + esc(T('po.presumed')) + ')</span>'
                            : ''),
                    esc(T('sex.' + d.sex)),
                    fmtDate(d.date_of_death),
                    esc(d.cause_category ? T('cause.' + d.cause_category) : '')
                ])
            ) +
            '<h3>' +
            esc(T('po.population.in', { year: s.year, n: s.introductions.length })) +
            '</h3>' +
            poTable(
                ['po.h.name', 'po.h.sex', 'po.h.date', 'po.h.from'],
                s.introductions.map(i => [
                    esc(i.name),
                    esc(T('sex.' + i.sex)),
                    fmtDate(i.date),
                    esc(i.source)
                ])
            ) +
            '<h3>' +
            esc(T('po.population.out', { year: s.year, n: s.removals.length })) +
            '</h3>' +
            poTable(
                ['po.h.name', 'po.h.sex', 'po.h.date', 'po.h.to'],
                s.removals.map(x => [
                    esc(x.name),
                    esc(T('sex.' + x.sex)),
                    fmtDate(x.date),
                    esc(T('removal.' + x.kind)) + (x.destination ? ': ' + esc(x.destination) : '')
                ])
            ) +
            '<h3>' +
            esc(T('po.population.notSeen', { n: s.not_seen.length })) +
            '</h3>' +
            poTable(
                ['po.h.name', 'po.h.number', 'po.h.lastSeen'],
                s.not_seen.map(r => [
                    esc(r.name),
                    esc(r.code || ''),
                    r.last_seen ? fmtDate(r.last_seen) : esc(T('po.never'))
                ])
            ) +
            '<p class="small">' +
            esc(T('po.population.sightings', { year: s.year, n: s.sightings })) +
            '</p>' +
            pageFoot() +
            '</section>'
        );
    }

    return { page };
};
