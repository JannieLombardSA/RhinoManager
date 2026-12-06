'use strict';
/**
 * Rhino Manager: the Database page.
 *
 * How the register is laid out, for anyone who wants to understand it or analyse it: every
 * table drawn as a box in its group, the lines between them showing which table points at
 * which, and for a chosen table what each column holds. No records are shown, only how
 * many rows each table has.
 */
window.RhinoDatabase = function databasePage(deps) {
    const { api, T, esc, $, $all } = deps;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const BOX_W = 190;
    const GAP_X = 70;
    const GAP_Y = 22;
    const HEAD_H = 30;
    const LINE_H = 17;
    const TOP = 34;
    const LEFT = 16;
    const MAX_LINES = 6;
    const state = { data: null, chosen: 'rhino', mode: 'focus' };

    /**
     * The columns drawn in a table's box: the key and the columns that link elsewhere.
     *
     * @param {Object} table The table.
     * @returns {{shown: Object[], more: number}} Columns drawn and how many are left out.
     */
    function boxColumns(table) {
        const linking = new Set(
            state.data.links.filter(l => l.from === table.name).map(l => l.column)
        );
        const wanted = table.columns.filter(c => c.key || linking.has(c.name));
        const shown = wanted.slice(0, MAX_LINES);
        return { shown, more: table.columns.length - shown.length };
    }

    /**
     * Where each box is drawn: groups side by side, tables one under the other.
     *
     * @returns {Map<string, {x: number, y: number, h: number, rows: Object[]}>} Boxes.
     */
    function place() {
        const boxes = new Map();
        state.data.groups.forEach((group, i) => {
            let y = TOP;
            state.data.tables
                .filter(t => t.group === group)
                .forEach(table => {
                    const cols = boxColumns(table);
                    const h = HEAD_H + (cols.shown.length + (cols.more > 0 ? 1 : 0)) * LINE_H + 8;
                    boxes.set(table.name, { x: LEFT + i * (BOX_W + GAP_X), y, h, cols });
                    y += h + GAP_Y;
                });
        });
        return boxes;
    }

    /**
     * The diagram.
     *
     * @returns {string} SVG.
     */
    function diagram() {
        const boxes = place();
        const width = LEFT * 2 + state.data.groups.length * (BOX_W + GAP_X) - GAP_X;
        const height = Math.max(...Array.from(boxes.values()).map(b => b.y + b.h)) + 20;
        const related = new Set([state.chosen]);
        state.data.links.forEach(l => {
            if (l.from === state.chosen) {
                related.add(l.to);
            }
            if (l.to === state.chosen) {
                related.add(l.from);
            }
        });
        const titles = state.data.groups
            .map(
                (group, i) =>
                    '<text class="db-group" x="' +
                    (LEFT + i * (BOX_W + GAP_X)) +
                    '" y="20">' +
                    esc(T('dbview.group.' + group)) +
                    '</text>'
            )
            .join('');
        const lines = state.data.links
            .map(link => {
                const a = boxes.get(link.from);
                const b = boxes.get(link.to);
                if (!a || !b) {
                    return '';
                }
                const row = a.cols.shown.findIndex(c => c.name === link.column);
                const ay = row >= 0 ? a.y + HEAD_H + row * LINE_H + LINE_H / 2 : a.y + HEAD_H / 2;
                const by = b.y + HEAD_H / 2;
                let path;
                if (a.x === b.x) {
                    const x = a.x + BOX_W;
                    const bend = link.from === link.to ? 26 : 34;
                    path =
                        'M' +
                        x +
                        ' ' +
                        ay +
                        ' C' +
                        (x + bend) +
                        ' ' +
                        ay +
                        ' ' +
                        (x + bend) +
                        ' ' +
                        by +
                        ' ' +
                        x +
                        ' ' +
                        by;
                } else {
                    const leftToRight = a.x < b.x;
                    const ax = leftToRight ? a.x + BOX_W : a.x;
                    const bx = leftToRight ? b.x : b.x + BOX_W;
                    const mid = (ax + bx) / 2;
                    path =
                        'M' +
                        ax +
                        ' ' +
                        ay +
                        ' C' +
                        mid +
                        ' ' +
                        ay +
                        ' ' +
                        mid +
                        ' ' +
                        by +
                        ' ' +
                        bx +
                        ' ' +
                        by;
                }
                const on = link.from === state.chosen || link.to === state.chosen;
                return (
                    '<path class="db-link' +
                    (link.enforced ? '' : ' kept') +
                    (on ? ' on' : '') +
                    '" d="' +
                    path +
                    '" marker-end="url(#db-arrow' +
                    (on ? '-on' : '') +
                    ')"/>'
                );
            })
            .join('');
        const drawn = state.data.tables
            .map(table => {
                const box = boxes.get(table.name);
                const rows = box.cols.shown
                    .map(
                        (c, i) =>
                            '<text class="db-col" x="' +
                            (box.x + 10) +
                            '" y="' +
                            (box.y + HEAD_H + i * LINE_H + 12) +
                            '">' +
                            (c.key ? '◆ ' : '→ ') +
                            esc(c.name) +
                            '</text>'
                    )
                    .join('');
                const more =
                    box.cols.more > 0
                        ? '<text class="db-more" x="' +
                          (box.x + 10) +
                          '" y="' +
                          (box.y + HEAD_H + box.cols.shown.length * LINE_H + 12) +
                          '">' +
                          esc(T('dbview.moreColumns', { n: box.cols.more })) +
                          '</text>'
                        : '';
                const cls =
                    'db-box' +
                    (table.name === state.chosen ? ' chosen' : '') +
                    (related.has(table.name) ? '' : ' faint');
                return (
                    '<g class="' +
                    cls +
                    '" data-table="' +
                    esc(table.name) +
                    '" tabindex="0" role="button"><rect x="' +
                    box.x +
                    '" y="' +
                    box.y +
                    '" width="' +
                    BOX_W +
                    '" height="' +
                    box.h +
                    '" rx="8"/><rect class="db-head" x="' +
                    box.x +
                    '" y="' +
                    box.y +
                    '" width="' +
                    BOX_W +
                    '" height="' +
                    HEAD_H +
                    '" rx="8"/><text class="db-name" x="' +
                    (box.x + 10) +
                    '" y="' +
                    (box.y + 20) +
                    '">' +
                    esc(table.name) +
                    '</text><text class="db-rows" x="' +
                    (box.x + BOX_W - 10) +
                    '" y="' +
                    (box.y + 20) +
                    '">' +
                    esc(String(table.rows)) +
                    '</text>' +
                    rows +
                    more +
                    '</g>'
                );
            })
            .join('');
        return (
            '<svg xmlns="' +
            SVG_NS +
            '" class="db-diagram" viewBox="0 0 ' +
            width +
            ' ' +
            height +
            '" width="' +
            width +
            '" role="img" aria-label="' +
            esc(T('dbview.diagram')) +
            '"><defs>' +
            ['', '-on']
                .map(
                    suffix =>
                        '<marker id="db-arrow' +
                        suffix +
                        '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" ' +
                        'markerHeight="7" orient="auto-start-reverse">' +
                        '<path d="M0 0 L10 5 L0 10 z" class="db-arrow' +
                        suffix +
                        '"/></marker>'
                )
                .join('') +
            '</defs>' +
            titles +
            lines +
            drawn +
            '</svg>'
        );
    }

    /**
     * A column's kind of value in plain words.
     *
     * @param {Object} c The column.
     * @returns {string} e.g. "whole number".
     */
    function kind(c) {
        const type = String(c.type).toUpperCase();
        if (type.indexOf('INT') >= 0) {
            return T('dbview.kind.integer');
        }
        if (type.indexOf('REAL') >= 0) {
            return T('dbview.kind.real');
        }
        if (type.indexOf('TEXT') >= 0) {
            return T('dbview.kind.text');
        }
        return T('dbview.kind.any');
    }

    /**
     * The chosen table: what it holds, its columns and its links.
     *
     * @returns {string} HTML.
     */
    function details() {
        const table = state.data.tables.find(t => t.name === state.chosen);
        const out = state.data.links.filter(l => l.from === table.name);
        const into = state.data.links.filter(l => l.to === table.name && l.from !== table.name);
        const rows = table.columns
            .map(c => {
                const link = out.find(l => l.column === c.name);
                const marks = [];
                if (c.key) {
                    marks.push(T('dbview.mark.key'));
                }
                if (c.unique) {
                    marks.push(T('dbview.mark.unique'));
                }
                if (link) {
                    marks.push(
                        T(link.enforced ? 'dbview.mark.link' : 'dbview.mark.kept', {
                            table: link.to,
                            column: link.toColumn
                        })
                    );
                }
                return (
                    '<tr><td><span class="code">' +
                    esc(c.name) +
                    '</span></td><td>' +
                    esc(kind(c)) +
                    '</td><td>' +
                    esc(T(c.required ? 'dbview.yes' : 'dbview.no')) +
                    '</td><td>' +
                    esc(marks.join('; ')) +
                    '</td><td>' +
                    esc(c.note) +
                    (c.default !== null && c.default !== undefined
                        ? ' <span class="small muted">' +
                          esc(T('dbview.default', { value: c.default })) +
                          '</span>'
                        : '') +
                    '</td></tr>'
                );
            })
            .join('');
        const linkList = (list, key) =>
            list.length === 0
                ? ''
                : '<p><strong>' +
                  esc(T(key)) +
                  '</strong> ' +
                  list
                      .map(
                          l =>
                              '<a href="#" data-go="' +
                              esc(key === 'dbview.pointsTo' ? l.to : l.from) +
                              '">' +
                              esc(key === 'dbview.pointsTo' ? l.to : l.from) +
                              '</a> <span class="small muted">(' +
                              esc(
                                  key === 'dbview.pointsTo'
                                      ? l.column + ' → ' + l.toColumn
                                      : l.column + ' → ' + l.toColumn
                              ) +
                              ')</span>'
                      )
                      .join(', ') +
                  '</p>';
        return (
            '<div class="card"><div class="row between"><h2 class="code">' +
            esc(table.name) +
            '</h2><span class="tag">' +
            esc(T('dbview.rows', { n: table.rows })) +
            '</span></div><p>' +
            esc(T('dbview.t.' + table.name)) +
            '</p>' +
            (table.note ? '<p class="small muted">' + esc(table.note) + '</p>' : '') +
            linkList(out, 'dbview.pointsTo') +
            linkList(into, 'dbview.pointedFrom') +
            '<div class="tablewrap"><table><tr><th>' +
            esc(T('dbview.col.column')) +
            '</th><th>' +
            esc(T('dbview.col.kind')) +
            '</th><th>' +
            esc(T('dbview.col.required')) +
            '</th><th>' +
            esc(T('dbview.col.keys')) +
            '</th><th>' +
            esc(T('dbview.col.holds')) +
            '</th></tr>' +
            rows +
            '</table></div></div>'
        );
    }

    /**
     * One neighbouring table in the simple view: its name, rows, the link and what it holds.
     *
     * @param {string} name The table.
     * @param {string} how The columns that link, e.g. "rhino_id → id".
     * @param {boolean} kept True when the link is kept by Rhino Manager, not the database.
     * @returns {string} HTML.
     */
    function neighbour(name, how, kept) {
        const t = state.data.tables.find(x => x.name === name);
        return (
            '<button type="button" class="db-near' +
            (kept ? ' kept' : '') +
            '" data-table="' +
            esc(name) +
            '"><span class="db-near-head"><b class="code">' +
            esc(name) +
            '</b><span class="muted">' +
            esc(t ? T('dbview.rows', { n: t.rows }) : '') +
            '</span></span><span class="code small">' +
            esc(how) +
            '</span><span class="small muted">' +
            esc(T('dbview.t.' + name)) +
            '</span></button>'
        );
    }

    /**
     * The simple view: the chosen table in the middle, the tables it points to on the left
     * and the tables that point to it on the right.
     *
     * @returns {string} HTML.
     */
    function focusView() {
        const table = state.data.tables.find(t => t.name === state.chosen);
        const out = state.data.links.filter(l => l.from === table.name && l.to !== table.name);
        const into = state.data.links.filter(l => l.to === table.name && l.from !== table.name);
        const self = state.data.links.filter(l => l.from === table.name && l.to === table.name);
        const column = (title, list, html) =>
            '<div class="db-side"><h3>' +
            esc(T(title)) +
            '</h3>' +
            (list.length
                ? list.map(html).join('')
                : '<p class="small muted">' + esc(T('dbview.noLinks')) + '</p>') +
            '</div>';
        return (
            '<div class="db-focus">' +
            column('dbview.pointsTo', out, l =>
                neighbour(l.to, l.column + ' → ' + l.toColumn, !l.enforced)
            ) +
            '<div class="db-centre"><div class="db-main">' +
            '<div class="db-near-head"><b class="code">' +
            esc(table.name) +
            '</b><span>' +
            esc(T('dbview.rows', { n: table.rows })) +
            '</span></div><p class="small">' +
            esc(T('dbview.t.' + table.name)) +
            '</p><ul class="db-cols">' +
            table.columns
                .map(
                    c =>
                        '<li><span class="code">' +
                        (c.key ? '◆ ' : '') +
                        esc(c.name) +
                        '</span><span class="muted small">' +
                        esc(kind(c)) +
                        '</span></li>'
                )
                .join('') +
            '</ul>' +
            (self.length
                ? '<p class="small muted">' +
                  esc(T('dbview.selfLink', { column: self.map(l => l.column).join(', ') })) +
                  '</p>'
                : '') +
            '</div></div>' +
            column('dbview.pointedFrom', into, l =>
                neighbour(l.from, l.column + ' → ' + l.toColumn, !l.enforced)
            ) +
            '</div>'
        );
    }

    /**
     * Draw the diagram and the chosen table, and make them work.
     *
     * @returns {void}
     */
    function draw() {
        $('#db-diagram').innerHTML = state.mode === 'all' ? diagram() : focusView();
        $('#db-diagram').classList.toggle('db-scroll', state.mode === 'all');
        $('#db-legend').classList.toggle('hidden', state.mode !== 'all');
        $all('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === state.mode));
        $('#db-details').innerHTML = details();
        const choose = name => {
            state.chosen = name;
            draw();
        };
        $all('[data-table]').forEach(box => {
            box.addEventListener('click', () => choose(box.dataset.table));
            box.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    choose(box.dataset.table);
                }
            });
        });
        $all('[data-go]').forEach(link => {
            link.addEventListener('click', event => {
                event.preventDefault();
                choose(link.dataset.go);
                $('#db-diagram').scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
        $('#db-pick').value = state.chosen;
    }

    /**
     * The Database page.
     *
     * @param {Element} main Where to draw.
     * @param {string} [table] A table to start on.
     * @returns {Promise<void>} Done.
     */
    async function page(main, table) {
        state.data = (await api('db_layout')).data;
        if (table && state.data.tables.some(t => t.name === table)) {
            state.chosen = table;
        }
        const options = state.data.groups
            .map(
                group =>
                    '<optgroup label="' +
                    esc(T('dbview.group.' + group)) +
                    '">' +
                    state.data.tables
                        .filter(t => t.group === group)
                        .map(
                            t => '<option value="' + esc(t.name) + '">' + esc(t.name) + '</option>'
                        )
                        .join('') +
                    '</optgroup>'
            )
            .join('');
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('dbview.title')) +
            '</h1><div class="muted">' +
            esc(
                T('dbview.intro', {
                    tables: state.data.tables.length,
                    links: state.data.links.length
                })
            ) +
            '</div></div><div class="row"><div class="segmented" role="group">' +
            '<button type="button" data-mode="focus">' +
            esc(T('dbview.mode.focus')) +
            '</button><button type="button" data-mode="all">' +
            esc(T('dbview.mode.all')) +
            '</button></div><select id="db-pick" class="fit">' +
            options +
            '</select></div></div>' +
            '<details class="card db-help"><summary>' +
            esc(T('dbview.howTitle')) +
            '</summary><ul>' +
            ['table', 'row', 'column', 'key', 'link', 'kept', 'count']
                .map(k => '<li>' + esc(T('dbview.how.' + k)) + '</li>')
                .join('') +
            '</ul></details>' +
            '<div class="card db-wrap"><div class="db-scroll" id="db-diagram"></div>' +
            '<p class="small muted" id="db-legend">' +
            esc(T('dbview.legend')) +
            '</p></div><div id="db-details"></div>';
        $all('[data-mode]').forEach(b =>
            b.addEventListener('click', () => {
                state.mode = b.dataset.mode;
                draw();
            })
        );
        $('#db-pick').addEventListener('change', event => {
            state.chosen = event.target.value;
            draw();
        });
        draw();
    }

    return { page };
};
