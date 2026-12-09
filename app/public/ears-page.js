'use strict';
/**
 * Rhino Manager: the Ears page of a rhino.
 *
 * The rhino's ear photos on one side and its ear drawing on the other, so a new photo can
 * be compared with the drawing and the drawing corrected beside it. Both ears are drawn as
 * seen from behind the rhino. Notches are cut into the edge, holes sit inside the ear and
 * tears are marked but count for nothing. Each saved drawing is a new version; older
 * versions are kept and shown below.
 */
window.RhinoEars = function earsPage(deps) {
    const { api, T, esc, $, $all, banner, form, fmtUtc, fmtDate } = deps;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    /** EXIF orientation as a turn in degrees (mirrored photos are shown turned only). */
    const TURNS = { 1: 0, 2: 0, 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 };
    const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
    const SIDES = ['left', 'right', 'both', 'unknown', 'portrait'];
    let keysWired = false;
    const state = {
        data: null,
        marks: [],
        selected: -1,
        tool: 'select',
        view: 'all',
        undo: [],
        drawing: null,
        dirty: false,
        photoId: null,
        turn: 0,
        zoom: 1,
        erPreview: null
    };

    /* ---------- geometry ---------- */

    /*
     * The drawing is the head seen from the front (app/public/ear-head.png, 1408 by 1408).
     * Marks are kept per ear as the rhino's own left (L) and right (R), so the rhino's left
     * ear is on the right of the picture. Points below are in the picture's pixels.
     */
    const HEAD_SRC = 'ear-head.png';
    const HEAD_SIZE = 1408;
    const MIDDLE = HEAD_SIZE / 2;
    const VIEW = {
        all: '190 0 1028 1310',
        L: '905 0 320 440',
        R: '183 0 320 440',
        small: '215 0 978 410',
        print: '150 0 1108 450'
    };
    /**
     * Each ear's rim from the base next to the head (0) through the tip (120) and along
     * the top edge (160), every 20: x, y and the outward direction there.
     */
    const RIM = {
        L: [
            [985, 360, 0.05, 1],
            [1014, 352, 0.12, 1],
            [1080, 322, 0.62, 0.78],
            [1123, 256, 0.95, 0.32],
            [1133, 168, 1, 0.02],
            [1137, 95, 1, -0.15],
            [1141, 70, 0.7, -0.7],
            [1095, 76, 0.05, -1],
            [1040, 78, -0.2, -1]
        ],
        R: [
            [423, 360, -0.05, 1],
            [392, 352, -0.12, 1],
            [330, 320, -0.62, 0.78],
            [288, 256, -0.95, 0.32],
            [282, 168, -1, 0.02],
            [271, 95, -1, -0.15],
            [267, 70, -0.7, -0.7],
            [313, 76, -0.05, -1],
            [368, 78, 0.2, -1]
        ]
    };
    /** The box over each ear that holes and freehand lines are measured in (0 to 100). */
    const BOX = {
        L: { inner: 960, outer: 1160, top: 70, bottom: 370 },
        R: { inner: 448, outer: 248, top: 70, bottom: 370 }
    };
    const RIM_STEP = 20;
    const NOTCH_DEPTH = 36;
    const NOTCH_HALF = 22;
    const TEAR_DEPTH = 44;
    const HOLE_RADIUS = 18;
    const LABEL_OUT = 50;
    const HIT = 34;
    const FREE_STEP = 4;
    const MAX_MARKS = 40;
    const MAX_UNDO = 50;
    const PERCENT = 100;
    const RIM_END = 160;
    const TOOLS = ['select', 'notch', 'hole', 'tear', 'free'];
    /** A freehand line cuts the ear when both its ends are this close to the rim. */
    const CUT_REACH = 45;
    /** How far past the rim a cut reaches, to cover the rim's own line. */
    const CUT_PAST = 18;
    /** Ends closer than this along the rim cut nothing (a line that comes back on itself). */
    const CUT_MIN = 4;
    /** Marks this close (in rim steps or box percent) are taken as the same place. */
    const SAME_PLACE = 3;

    /**
     * The point on an ear's rim.
     *
     * @param {string} ear "L" or "R" (the rhino's own).
     * @param {number} at 0 (base next to the head) to 160 (along the top edge past the tip).
     * @returns {{x: number, y: number, nx: number, ny: number}} The point and the outward
     *     direction there.
     */
    function edgePoint(ear, at) {
        const rim = RIM[ear];
        const a = Math.max(0, Math.min(RIM_END, Number(at) || 0));
        const k = Math.min(rim.length - 2, Math.floor(a / RIM_STEP));
        const f = (a - k * RIM_STEP) / RIM_STEP;
        const mix = i => rim[k][i] + (rim[k + 1][i] - rim[k][i]) * f;
        let nx = mix(2);
        let ny = mix(3);
        const length = Math.hypot(nx, ny) || 1;
        nx /= length;
        ny /= length;
        return { x: mix(0), y: mix(1), nx, ny };
    }

    /**
     * A point measured in an ear's box, as a point in the picture.
     *
     * @param {string} ear "L" or "R".
     * @param {number} u 0 (next to the head) to 100 (outer side).
     * @param {number} v 0 (top) to 100 (base).
     * @returns {{x: number, y: number}} The point.
     */
    function fromBox(ear, u, v) {
        const b = BOX[ear];
        return {
            x: b.inner + ((b.outer - b.inner) * u) / PERCENT,
            y: b.top + ((b.bottom - b.top) * v) / PERCENT
        };
    }

    /**
     * A point in the picture, measured in an ear's box.
     *
     * @param {string} ear "L" or "R".
     * @param {{x: number, y: number}} pt The point.
     * @returns {{u: number, v: number}} The measure, rounded to a tenth.
     */
    function toBox(ear, pt) {
        const b = BOX[ear];
        const round = n => Math.round(n * 10) / 10;
        return {
            u: round(((pt.x - b.inner) / (b.outer - b.inner)) * PERCENT),
            v: round(((pt.y - b.top) / (b.bottom - b.top)) * PERCENT)
        };
    }

    /**
     * Which ear a point of the picture is nearer to.
     *
     * @param {{x: number}} pt The point.
     * @returns {string} "L" (right of the picture) or "R".
     */
    function earAt(pt) {
        return pt.x >= MIDDLE ? 'L' : 'R';
    }

    /**
     * Where a mark is drawn.
     *
     * @param {Object} mark The mark.
     * @returns {{x: number, y: number}} The point.
     */
    function markPoint(mark) {
        if (mark.kind === 'hole') {
            return fromBox(mark.ear, mark.x, mark.y);
        }
        if (mark.kind === 'free') {
            const first = mark.points[0];
            return fromBox(mark.ear, first[0], first[1]);
        }
        return edgePoint(mark.ear, mark.at);
    }

    /**
     * How far a point is from a mark.
     *
     * @param {Object} mark The mark.
     * @param {{x: number, y: number}} pt The point.
     * @returns {number} The distance in the picture's pixels.
     */
    function distanceTo(mark, pt) {
        if (mark.kind === 'free') {
            return Math.min.apply(
                null,
                mark.points.map(p => {
                    const q = fromBox(mark.ear, p[0], p[1]);
                    return Math.hypot(q.x - pt.x, q.y - pt.y);
                })
            );
        }
        const p = markPoint(mark);
        return Math.hypot(p.x - pt.x, p.y - pt.y);
    }

    /**
     * An ear's name, by the reserve's choice of sides (Settings, Ear drawings).
     *
     * @param {string} ear "L" or "R" (the rhino's own).
     * @returns {string} The name.
     */
    function earName(ear) {
        if (state.data && state.data.sides === 'viewer') {
            return T(ear === 'L' ? 'ears.rightSeen' : 'ears.leftSeen');
        }
        return T(ear === 'L' ? 'ears.left' : 'ears.right');
    }

    /* ---------- drawing ---------- */

    /**
     * Points as an SVG points list.
     *
     * @param {number[][]} points The points.
     * @returns {string} "x,y x,y".
     */
    function pointList(points) {
        return points.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    }

    /**
     * Where a mark's value is written: outside the rim, or under a hole.
     *
     * @param {Object} mark The mark (or an empty position).
     * @returns {{x: number, y: number}} The point.
     */
    function labelPoint(mark) {
        if (mark.kind === 'hole') {
            const p = fromBox(mark.ear, mark.x, mark.y);
            return { x: p.x, y: p.y + HOLE_RADIUS + 40 };
        }
        const p = edgePoint(mark.ear, mark.at);
        return { x: p.x + p.nx * LABEL_OUT, y: p.y + p.ny * LABEL_OUT + 12 };
    }

    /**
     * The nearest place on an ear's rim to a point.
     *
     * @param {string} ear "L" or "R".
     * @param {{x: number, y: number}} pt The point.
     * @returns {{at: number, d: number}} The place along the rim and how far away it is.
     */
    function nearestRim(ear, pt) {
        let best = { at: 0, d: Infinity };
        for (let at = 0; at <= RIM_END; at += 1) {
            const e = edgePoint(ear, at);
            const d = Math.hypot(e.x - pt.x, e.y - pt.y);
            if (d < best.d) {
                best = { at, d };
            }
        }
        return best;
    }

    /**
     * The piece of ear a freehand line cuts off: the line, and the rim between its two ends
     * (a little past the rim, to hide the rim's own line). A line that does not run from
     * the rim back to the rim cuts nothing, as with a slit from the edge to a hole.
     *
     * @param {Object} mark A freehand mark.
     * @returns {Array<Array<number>>|null} The piece's corners, or null.
     */
    function cutOff(mark) {
        const pts = mark.points.map(q => {
            const p = fromBox(mark.ear, q[0], q[1]);
            return [p.x, p.y];
        });
        if (pts.length < 2) {
            return null;
        }
        const first = nearestRim(mark.ear, { x: pts[0][0], y: pts[0][1] });
        const last = nearestRim(mark.ear, {
            x: pts[pts.length - 1][0],
            y: pts[pts.length - 1][1]
        });
        if (first.d > CUT_REACH || last.d > CUT_REACH || Math.abs(first.at - last.at) < CUT_MIN) {
            return null;
        }
        const back = [];
        const step = first.at > last.at ? 1 : -1;
        for (let at = last.at; step > 0 ? at <= first.at : at >= first.at; at += step) {
            const e = edgePoint(mark.ear, at);
            back.push([e.x + e.nx * CUT_PAST, e.y + e.ny * CUT_PAST]);
        }
        return pts.concat(back);
    }

    /**
     * Whether two marks are the same cut in the same place.
     *
     * @param {Object} a A mark.
     * @param {Object} b A mark.
     * @returns {boolean} True when the same.
     */
    function sameMark(a, b) {
        if (
            a.ear !== b.ear ||
            a.kind !== b.kind ||
            String(a.value || '') !== String(b.value || '')
        ) {
            return false;
        }
        if (a.kind === 'free') {
            return JSON.stringify(a.points) === JSON.stringify(b.points);
        }
        if (a.kind === 'hole') {
            return Math.abs(a.x - b.x) < SAME_PLACE && Math.abs(a.y - b.y) < SAME_PLACE;
        }
        return Math.abs(a.at - b.at) < SAME_PLACE;
    }

    /**
     * What changed between two drawings.
     *
     * @param {Object[]} before The earlier marks.
     * @param {Object[]} after The later marks.
     * @returns {{added: Object[], gone: Object[]}} Marks only in the later drawing, and marks
     *     only in the earlier one.
     */
    function changesOf(before, after) {
        const left = before.slice();
        const added = [];
        after.forEach(mark => {
            const i = left.findIndex(m => sameMark(m, mark));
            if (i >= 0) {
                left.splice(i, 1);
            } else {
                added.push(mark);
            }
        });
        return { added, gone: left };
    }

    /**
     * One mark as SVG.
     *
     * @param {Object} mark The mark.
     * @param {string|boolean} chosen "chosen" for the selected mark, "added" or "gone" when
     *     comparing drawings, or false.
     * @param {boolean} withValue Show its value.
     * @returns {string} SVG.
     */
    function markSvg(mark, chosen, withValue) {
        let shape;
        if (mark.kind === 'hole') {
            const p = markPoint(mark);
            shape =
                '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + HOLE_RADIUS + '" class="hole"/>';
        } else if (mark.kind === 'free') {
            const cut = cutOff(mark);
            shape =
                (cut ? '<polygon class="cut-out" points="' + pointList(cut) + '"/>' : '') +
                '<polyline class="free" points="' +
                pointList(
                    mark.points.map(q => {
                        const p = fromBox(mark.ear, q[0], q[1]);
                        return [p.x, p.y];
                    })
                ) +
                '"/>';
        } else {
            const p = edgePoint(mark.ear, mark.at);
            const tx = -p.ny;
            const ty = p.nx;
            if (mark.kind === 'notch') {
                const side = (sign, out) => [
                    p.x + sign * tx * NOTCH_HALF + p.nx * out,
                    p.y + sign * ty * NOTCH_HALF + p.ny * out
                ];
                const tip = [p.x - p.nx * NOTCH_DEPTH, p.y - p.ny * NOTCH_DEPTH];
                shape =
                    '<polygon class="cut-out" points="' +
                    pointList([side(1, 10), tip, side(-1, 10)]) +
                    '"/><polyline class="notch" points="' +
                    pointList([side(1, 2), tip, side(-1, 2)]) +
                    '"/>';
            } else {
                const zig = [0, 1, 2, 3, 4].map(i => {
                    const depth = (i * TEAR_DEPTH) / 4 - 4;
                    const swing = i % 2 === 0 ? -7 : 7;
                    return [p.x - p.nx * depth + tx * swing, p.y - p.ny * depth + ty * swing];
                });
                shape = '<polyline class="tear" points="' + pointList(zig) + '"/>';
            }
        }
        let value = '';
        if (withValue && mark.value && mark.kind !== 'free' && mark.kind !== 'tear') {
            const at = labelPoint(mark);
            value =
                '<text x="' +
                at.x.toFixed(1) +
                '" y="' +
                at.y.toFixed(1) +
                '" class="mark-value">' +
                esc(mark.value) +
                '</text>';
        }
        return '<g' + (chosen ? ' class="' + chosen + '"' : '') + '>' + shape + value + '</g>';
    }

    /**
     * The pattern's positions that no mark uses yet, faint, with their values.
     *
     * @param {Object[]} marks The marks.
     * @returns {string} SVG.
     */
    function emptyPositionsSvg(marks) {
        const slots = (state.data && state.data.positions) || [];
        const used = marks.slice();
        return slots
            .filter(slot => {
                const i = used.findIndex(
                    m =>
                        m.ear === slot.ear && m.kind === slot.kind && Number(m.value) === slot.value
                );
                if (i >= 0) {
                    used.splice(i, 1);
                    return false;
                }
                return true;
            })
            .map(slot => {
                const at = labelPoint(slot);
                const p = markPoint(slot);
                const dot =
                    slot.kind === 'hole'
                        ? '<circle cx="' +
                          p.x +
                          '" cy="' +
                          p.y +
                          '" r="' +
                          HOLE_RADIUS +
                          '" class="slot-hole"/>'
                        : '<circle cx="' +
                          p.x.toFixed(1) +
                          '" cy="' +
                          p.y.toFixed(1) +
                          '" r="6" class="slot"/>';
                return (
                    dot +
                    '<text x="' +
                    at.x.toFixed(1) +
                    '" y="' +
                    at.y.toFixed(1) +
                    '" class="slot-value">' +
                    esc(slot.value) +
                    '</text>'
                );
            })
            .join('');
    }

    /**
     * The head with both ears and their marks.
     *
     * @param {Object[]} marks The marks.
     * @param {Object} [opts] selected (index), small (ears only, no values), print (ears only,
     *     with values, for a printout), bare (with print: no values, for a small card),
     *     view (with print: R or L for one ear), id, view; added (marks to show as new) and
     *     gone (marks of an earlier drawing to show as removed), when comparing.
     * @returns {string} SVG.
     */
    function earsSvg(marks, opts) {
        const o = opts || {};
        if (o.print) {
            return (
                '<svg xmlns="' +
                SVG_NS +
                '" viewBox="' +
                (o.view ? VIEW[o.view] : VIEW.print) +
                '" class="ears-svg print" role="img" aria-label="' +
                esc(T('ears.drawing')) +
                '"><image href="' +
                HEAD_SRC +
                '" x="0" y="0" width="' +
                HEAD_SIZE +
                '" height="' +
                HEAD_SIZE +
                '"/>' +
                marks.map(mark => markSvg(mark, false, !o.bare)).join('') +
                '</svg>'
            );
        }
        const view = o.small ? VIEW.small : VIEW[o.view || 'all'];
        return (
            '<svg xmlns="' +
            SVG_NS +
            '" viewBox="' +
            view +
            '" class="ears-svg' +
            (o.small ? ' small' : '') +
            (o.tool ? ' tool-' + o.tool : '') +
            '"' +
            (o.id ? ' id="' + o.id + '"' : '') +
            ' role="img" aria-label="' +
            esc(T('ears.drawing')) +
            '"><image href="' +
            HEAD_SRC +
            '" x="0" y="0" width="' +
            HEAD_SIZE +
            '" height="' +
            HEAD_SIZE +
            '"/>' +
            (o.small ? '' : emptyPositionsSvg(marks)) +
            (o.gone || []).map(mark => markSvg(mark, 'gone', false)).join('') +
            marks
                .map((mark, i) => {
                    let how = i === o.selected ? 'chosen' : '';
                    if (o.added && o.added.indexOf(mark) >= 0) {
                        how = 'added';
                    }
                    return markSvg(mark, how, !o.small);
                })
                .join('') +
            '</svg>'
        );
    }

    /**
     * The sum of the values of the notches and holes.
     *
     * @param {Object[]} marks The marks.
     * @returns {number} The sum.
     */
    function sumOf(marks) {
        return marks.reduce(
            (sum, mark) =>
                sum + (mark.kind === 'tear' || mark.kind === 'free' ? 0 : Number(mark.value) || 0),
            0
        );
    }

    /* ---------- the page ---------- */

    /**
     * The Ears page.
     *
     * @param {Element} main Where to draw.
     * @param {string} id The rhino.
     * @returns {Promise<void>} Done.
     */
    async function page(main, id) {
        const data = (await api('ears', { rhino_id: Number(id) })).data;
        state.data = data;
        const latest = data.sketches[0];
        state.marks = latest
            ? latest.marks.map(m => Object.assign({}, m))
            : (data.from_number || []).map(m => Object.assign({}, m));
        state.selected = -1;
        state.tool = 'select';
        state.view = 'all';
        state.undo = [];
        state.drawing = null;
        state.dirty = !latest && state.marks.length > 0;
        const shown = data.photos.find(p => !p.hidden);
        state.photoId = shown ? shown.id : null;
        state.turn = 0;
        state.zoom = 1;
        state.erPreview = null;
        const su = deps.superuser();
        main.innerHTML =
            '<div class="head"><div><a class="back" href="#/rhino/' +
            Number(data.rhino.id) +
            '">← ' +
            esc(data.rhino.name) +
            '</a><h1>' +
            esc(T('ears.title', { name: data.rhino.name })) +
            '</h1><div class="muted">' +
            esc(
                data.notch_number
                    ? T('ears.notchIs', { number: data.notch_number })
                    : T('ears.noNotch')
            ) +
            (data.pattern
                ? ' · ' + esc(T('ears.pattern', { pattern: T('notchPattern.' + data.pattern) }))
                : '') +
            '</div></div>' +
            statusTag(data.status) +
            '</div>' +
            '<div class="ears-layout"><div class="card"><div class="row between"><h3>' +
            esc(T('ears.photos')) +
            '</h3>' +
            (su
                ? '<div class="row"><label class="button-like"><input type="file" id="ear-file" ' +
                  'accept="image/jpeg,image/png,image/webp" class="hidden">' +
                  esc(T('ears.addPhoto')) +
                  '</label><button type="button" id="ear-er">' +
                  esc(T('ears.fromEr')) +
                  '</button></div>'
                : '') +
            '</div><div id="ear-photo-list" class="photo-list"></div>' +
            '<div id="ear-viewer" class="viewer"></div>' +
            '<div id="ear-er-list"></div></div>' +
            '<div class="card"><div class="row between"><h3>' +
            esc(T('ears.drawingTitle')) +
            '</h3><span class="small muted">' +
            esc(T('ears.facing')) +
            '</span></div>' +
            misfitHtml() +
            (su ? toolsHtml() : '') +
            viewsHtml() +
            '<div id="ear-canvas" class="ear-canvas"></div>' +
            '<div id="ear-mark" class="ear-mark"></div>' +
            '<p id="ear-sum" class="small"></p>' +
            '<div id="ear-compare" class="ear-compare"></div>' +
            (su
                ? '<div class="row end"><button type="button" id="ear-reset">' +
                  esc(T('ears.fromNumber')) +
                  '</button><button type="button" class="primary" id="ear-save">' +
                  esc(T('ears.save')) +
                  '</button></div>'
                : '') +
            '</div></div>' +
            '<h3 class="on-skin">' +
            esc(T('ears.versions')) +
            '</h3><div id="ear-versions" class="versions"></div>';
        drawPhotoList();
        drawViewer();
        drawCanvas();
        drawVersions();
        $all('[data-view]').forEach(b =>
            b.addEventListener('click', () => setView(b.dataset.view))
        );
        if (su) {
            wireTools();
        }
        if (!keysWired) {
            document.addEventListener('keydown', onKey);
            keysWired = true;
        }
    }

    /**
     * How the drawing stands, as a tag.
     *
     * @param {string} status fits, none, differs or photo.
     * @returns {string} HTML.
     */
    function statusTag(status) {
        const kind = status === 'fits' ? 'ok' : 'bad';
        return '<span class="tag ' + kind + '">' + esc(T('ears.status.' + status)) + '</span>';
    }

    /**
     * Why the notch number cannot be drawn, in plain words, when it cannot.
     *
     * @returns {string} HTML, or nothing.
     */
    function misfitHtml() {
        const d = state.data;
        if (!d.misfit || d.misfit === 'none') {
            return '';
        }
        const words = T('ears.misfit.' + d.misfit, {
            number: d.notch_number,
            pattern: d.pattern ? T('notchPattern.' + d.pattern) : '',
            values: d.pattern_values.join(', ')
        });
        return '<p class="note warn">' + esc(words) + '</p>';
    }

    /**
     * The tools for drawing, and undo.
     *
     * @returns {string} HTML.
     */
    function toolsHtml() {
        return (
            '<div class="row ear-tools"><div class="segmented" role="group">' +
            TOOLS.map(
                tool =>
                    '<button type="button" class="' +
                    (tool === state.tool ? 'on' : '') +
                    '" data-tool="' +
                    tool +
                    '" title="' +
                    esc(T('ears.toolTip.' + tool)) +
                    '">' +
                    esc(T('ears.tool.' + tool)) +
                    '</button>'
            ).join('') +
            '</div><button type="button" id="ear-undo" class="icon" title="' +
            esc(T('ears.undo')) +
            '" aria-label="' +
            esc(T('ears.undo')) +
            '" disabled>↶</button></div>'
        );
    }

    /**
     * Whole head, or one ear close up. The ear on the left of the picture comes first.
     *
     * @returns {string} HTML.
     */
    function viewsHtml() {
        return (
            '<div class="row ear-views"><div class="segmented" role="group">' +
            [
                ['all', T('ears.view.all')],
                ['R', earName('R')],
                ['L', earName('L')]
            ]
                .map(
                    v =>
                        '<button type="button" data-view="' +
                        v[0] +
                        '" class="' +
                        (v[0] === state.view ? 'on' : '') +
                        '">' +
                        esc(v[1]) +
                        '</button>'
                )
                .join('') +
            '</div></div>'
        );
    }

    /**
     * Keep the marks as they are, so the next change can be undone.
     *
     * @returns {void}
     */
    function remember() {
        state.undo.push(JSON.stringify(state.marks));
        if (state.undo.length > MAX_UNDO) {
            state.undo.shift();
        }
    }

    /**
     * Undo the last change to the drawing.
     *
     * @returns {void}
     */
    function undo() {
        if (state.undo.length === 0) {
            return;
        }
        state.marks = JSON.parse(state.undo.pop());
        state.selected = -1;
        state.dirty = true;
        drawCanvas();
    }

    /**
     * Draw the ears and how the marks add up.
     *
     * @returns {void}
     */
    function drawCanvas() {
        let names = '<span>' + esc(earName('R')) + '</span><span>' + esc(earName('L')) + '</span>';
        if (state.view !== 'all') {
            names = '<span>' + esc(earName(state.view)) + '</span>';
        }
        $('#ear-canvas').innerHTML =
            '<div class="ear-names">' +
            names +
            '</div>' +
            earsSvg(state.marks, {
                selected: state.selected,
                id: 'ear-svg',
                view: state.view,
                tool: deps.superuser() ? state.tool : ''
            });
        $('#ear-canvas').classList.toggle('close-up', state.view !== 'all');
        const number = state.data.notch_number;
        const sum = sumOf(state.marks);
        let words;
        if (!number) {
            words = T('ears.sumOnly', { sum });
        } else if (sum === Number(number)) {
            words = T('ears.sumFits', { sum, number });
        } else {
            words = T('ears.sumDiffers', { sum, number });
        }
        const sumEl = $('#ear-sum');
        sumEl.textContent = words + (state.dirty ? ' ' + T('ears.unsaved') : '');
        sumEl.className = 'small ' + (number && sum !== Number(number) ? 'error' : 'muted');
        drawMarkEditor();
        drawCompare();
        const svg = $('#ear-svg');
        svg.addEventListener('click', onCanvasClick);
        if (deps.superuser()) {
            svg.addEventListener('pointerdown', onPointerDown);
            if ($('#ear-undo')) {
                $('#ear-undo').disabled = state.undo.length === 0;
            }
        }
    }

    /**
     * The original drawing beside the one now on screen, with what was added and removed.
     * The original is the first version kept, or the drawing from the notch number when no
     * version has been saved.
     *
     * @returns {void}
     */
    function drawCompare() {
        const box = $('#ear-compare');
        const sketches = state.data.sketches;
        const first = sketches[sketches.length - 1];
        const original = first ? first.marks : state.data.from_number || [];
        const change = changesOf(original, state.marks);
        if (original.length === 0 || (change.added.length === 0 && change.gone.length === 0)) {
            box.innerHTML = '';
            return;
        }
        const named = list =>
            list
                .map(m =>
                    T('ears.changeItem', {
                        kind: T('ears.kind.' + m.kind),
                        value: m.value ? ' ' + m.value : '',
                        ear: earName(m.ear)
                    })
                )
                .join(', ');
        box.innerHTML =
            '<h4>' +
            esc(T('ears.compareTitle')) +
            '</h4><div class="compare-pair"><figure>' +
            earsSvg(original, { small: true }) +
            '<figcaption>' +
            esc(
                first
                    ? T('ears.originalVersion', { date: fmtUtc(first.drawn_at) })
                    : T('ears.originalNumber', { number: state.data.notch_number || '' })
            ) +
            '</figcaption></figure><figure>' +
            earsSvg(state.marks, { small: true, added: change.added, gone: change.gone }) +
            '<figcaption>' +
            esc(T(state.dirty ? 'ears.nowUnsaved' : 'ears.nowSaved')) +
            '</figcaption></figure></div>' +
            (change.added.length
                ? '<p class="small"><span class="chg-key added"></span>' +
                  esc(T('ears.addedList', { list: named(change.added) })) +
                  '</p>'
                : '') +
            (change.gone.length
                ? '<p class="small"><span class="chg-key gone"></span>' +
                  esc(T('ears.goneList', { list: named(change.gone) })) +
                  '</p>'
                : '');
    }

    /**
     * The settings of the selected mark: its kind and value, and a button to remove it.
     *
     * @returns {void}
     */
    function drawMarkEditor() {
        const box = $('#ear-mark');
        const mark = state.marks[state.selected];
        if (!mark || !deps.superuser()) {
            box.innerHTML = '';
            return;
        }
        const half = Math.ceil(state.data.pattern_values.length / 2);
        const values = (
            mark.ear === 'L'
                ? state.data.pattern_values.slice(0, half)
                : state.data.pattern_values.slice(half)
        ).filter((v, i, all) => all.indexOf(v) === i);
        const options = [['', T('ears.noValue')]]
            .concat(values.map(v => [v, String(v)]))
            .map(
                o =>
                    '<option value="' +
                    o[0] +
                    '"' +
                    (String(o[0]) === String(mark.value || '') ? ' selected' : '') +
                    '>' +
                    esc(o[1]) +
                    '</option>'
            )
            .join('');
        box.innerHTML =
            '<div class="row"><strong>' +
            esc(T('ears.kind.' + mark.kind)) +
            ', ' +
            esc(earName(mark.ear)) +
            '</strong>' +
            (mark.kind === 'tear' || mark.kind === 'free'
                ? ''
                : '<label class="inline">' +
                  esc(T('ears.value')) +
                  '<select id="mark-value" class="fit">' +
                  options +
                  '</select></label>') +
            '<button type="button" class="danger" id="mark-remove">' +
            esc(T('ears.removeMark')) +
            '</button></div>';
        if ($('#mark-value')) {
            $('#mark-value').addEventListener('change', event => {
                remember();
                mark.value = event.target.value ? Number(event.target.value) : null;
                state.dirty = true;
                drawCanvas();
            });
        }
        $('#mark-remove').addEventListener('click', () => {
            remember();
            state.marks.splice(state.selected, 1);
            state.selected = -1;
            state.dirty = true;
            drawCanvas();
        });
    }

    /**
     * A point of the page as a point of the picture.
     *
     * @param {Event} event A mouse or pointer event on the drawing.
     * @returns {{x: number, y: number}|null} The point.
     */
    function pictureAt(event) {
        const svg = $('#ear-svg');
        const ctm = svg && svg.getScreenCTM();
        if (!ctm) {
            return null;
        }
        return new window.DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    }

    /**
     * Pixels of the picture per pixel of the screen, so marks are as easy to hit at any size.
     *
     * @returns {number} The scale, at least 1.
     */
    function hitScale() {
        const svg = $('#ear-svg');
        const width = Number(svg.getAttribute('viewBox').split(' ')[2]);
        return Math.max(1, width / svg.getBoundingClientRect().width);
    }

    /**
     * Show the whole head, or one ear close up.
     *
     * @param {string} view all, L or R.
     * @returns {void}
     */
    function setView(view) {
        state.view = view;
        $all('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === view));
        drawCanvas();
    }

    /**
     * A click on the drawing: select a mark, move the selected mark, add one, or, with
     * nothing to do, show the ear clicked close up.
     *
     * @param {MouseEvent} event The click.
     * @returns {void}
     */
    function onCanvasClick(event) {
        const pt = pictureAt(event);
        if (!pt || state.tool === 'free') {
            return;
        }
        const reach = HIT * hitScale();
        const hit = state.marks.findIndex(mark => distanceTo(mark, pt) < reach);
        const su = deps.superuser();
        if (hit >= 0 && su) {
            state.selected = hit === state.selected ? -1 : hit;
            drawCanvas();
            return;
        }
        const ear = earAt(pt);
        if (!su || (state.tool === 'select' && state.selected < 0)) {
            if (state.view === 'all') {
                setView(ear);
            }
            return;
        }
        if (state.tool === 'select') {
            // move the selected mark to the place clicked
            remember();
            placeMark(state.marks[state.selected], ear, pt);
            state.dirty = true;
            drawCanvas();
            return;
        }
        if (state.marks.length >= MAX_MARKS) {
            banner(T('ears.tooMany'), true);
            return;
        }
        remember();
        const mark = { ear, kind: state.tool, value: null };
        placeMark(mark, ear, pt);
        state.marks.push(mark);
        state.selected = state.marks.length - 1;
        state.dirty = true;
        drawCanvas();
    }

    /**
     * Freehand: start a line where the pen or mouse goes down.
     *
     * @param {PointerEvent} event The pointer.
     * @returns {void}
     */
    function onPointerDown(event) {
        if (state.tool !== 'free') {
            return;
        }
        if (state.marks.length >= MAX_MARKS) {
            banner(T('ears.tooMany'), true);
            return;
        }
        const pt = pictureAt(event);
        if (!pt) {
            return;
        }
        event.preventDefault();
        const svg = $('#ear-svg');
        svg.setPointerCapture(event.pointerId);
        const line = document.createElementNS(SVG_NS, 'polyline');
        line.setAttribute('class', 'free');
        svg.appendChild(line);
        state.drawing = { ear: earAt(pt), picture: [[pt.x, pt.y]], line };
        line.setAttribute('points', pointList(state.drawing.picture));
        const move = e => {
            const p = pictureAt(e);
            const last = state.drawing.picture[state.drawing.picture.length - 1];
            if (p && Math.hypot(p.x - last[0], p.y - last[1]) >= FREE_STEP * hitScale()) {
                state.drawing.picture.push([p.x, p.y]);
                line.setAttribute('points', pointList(state.drawing.picture));
            }
        };
        const end = () => {
            svg.removeEventListener('pointermove', move);
            svg.removeEventListener('pointerup', end);
            svg.removeEventListener('pointercancel', end);
            const done = state.drawing;
            state.drawing = null;
            if (done.picture.length >= 2) {
                remember();
                const points = done.picture.slice(0, 300).map(p => {
                    const b = toBox(done.ear, { x: p[0], y: p[1] });
                    return [b.u, b.v];
                });
                state.marks.push({ ear: done.ear, kind: 'free', value: null, points });
                state.selected = -1;
                state.dirty = true;
            }
            drawCanvas();
        };
        svg.addEventListener('pointermove', move);
        svg.addEventListener('pointerup', end);
        svg.addEventListener('pointercancel', end);
    }

    /**
     * Put a mark where the drawing was clicked: on the nearest point of the ear's rim, or,
     * for a hole, at the point inside the ear.
     *
     * @param {Object} mark The mark.
     * @param {string} ear "L" or "R".
     * @param {{x: number, y: number}} pt Where, in the picture.
     * @returns {void}
     */
    function placeMark(mark, ear, pt) {
        if (mark.kind === 'free') {
            // a freehand line keeps its shape and moves to the place clicked
            const from = mark.ear;
            const inNew = mark.points.map(p => {
                const q = fromBox(from, p[0], p[1]);
                const r = toBox(ear, q);
                return [r.u, r.v];
            });
            const target = toBox(ear, pt);
            const du = target.u - inNew[0][0];
            const dv = target.v - inNew[0][1];
            mark.points = inNew.map(p => [p[0] + du, p[1] + dv]);
            mark.ear = ear;
            return;
        }
        mark.ear = ear;
        if (mark.kind === 'hole') {
            const b = toBox(ear, pt);
            mark.x = Math.round(Math.max(5, Math.min(95, b.u)));
            mark.y = Math.round(Math.max(5, Math.min(95, b.v)));
            delete mark.at;
            return;
        }
        let best = 0;
        let bestDistance = Infinity;
        for (let at = 0; at <= RIM_END; at += 0.5) {
            const p = edgePoint(ear, at);
            const distance = Math.hypot(p.x - pt.x, p.y - pt.y);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = at;
            }
        }
        mark.at = best;
        delete mark.x;
        delete mark.y;
    }

    /**
     * Make the drawing tools work.
     *
     * @returns {void}
     */
    function wireTools() {
        $all('[data-tool]').forEach(button => {
            button.addEventListener('click', () => {
                state.tool = button.dataset.tool;
                $all('[data-tool]').forEach(other =>
                    other.classList.toggle('on', other === button)
                );
                drawCanvas();
            });
        });
        $('#ear-undo').addEventListener('click', undo);
        $('#ear-reset').addEventListener('click', () => {
            if (!state.data.from_number) {
                banner(T('ears.cannotFromNumber'), true);
                return;
            }
            remember();
            state.marks = state.data.from_number.map(m => Object.assign({}, m));
            state.selected = -1;
            state.dirty = true;
            drawCanvas();
        });
        $('#ear-save').addEventListener('click', saveForm);
        $('#ear-file').addEventListener('change', event => {
            const file = event.target.files[0];
            event.target.value = '';
            if (file) {
                uploadForm(file);
            }
        });
        $('#ear-er').addEventListener('click', drawErList);
    }

    /**
     * Keys on the Ears page: Ctrl+Z undoes, Delete removes the selected mark, Escape lets
     * it go and shows the whole head again.
     *
     * @param {KeyboardEvent} event The key.
     * @returns {void}
     */
    function onKey(event) {
        if (!$('#ear-svg') || /input|select|textarea/i.test(event.target.tagName)) {
            return;
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
            event.preventDefault();
            undo();
        } else if (event.key === 'Delete' && state.selected >= 0 && deps.superuser()) {
            remember();
            state.marks.splice(state.selected, 1);
            state.selected = -1;
            state.dirty = true;
            drawCanvas();
        } else if (event.key === 'Escape') {
            state.selected = -1;
            setView('all');
        }
    }

    /**
     * Ask what the new version is based on, then save it.
     *
     * @returns {void}
     */
    function saveForm() {
        const photos = state.data.photos.filter(p => !p.hidden);
        form(
            {
                title: T('ears.saveTitle'),
                fields: [
                    { t: 'note', text: T('ears.saveNote') },
                    {
                        k: 'photo_id',
                        l: 'ears.basedOn',
                        t: 'select',
                        o: [['', T('ears.noPhoto')]].concat(photos.map(p => [p.id, photoName(p)]))
                    },
                    { k: 'note', l: 'ears.whatChanged', t: 'textarea' }
                ],
                values: { photo_id: state.photoId || '' }
            },
            async values => {
                await api('ear_sketch_save', {
                    rhino_id: state.data.rhino.id,
                    marks: state.marks,
                    photo_id: values.photo_id ? Number(values.photo_id) : null,
                    note: values.note
                });
                banner(T('ears.saved'), false);
                await page($('#main'), String(state.data.rhino.id));
            }
        );
    }

    /* ---------- photos ---------- */

    /**
     * A photo's name in a list.
     *
     * @param {Object} p The photo.
     * @returns {string} e.g. "12 Nov 2026, left ear, EarthRanger 97590".
     */
    function photoName(p) {
        return [
            p.taken_on ? fmtDate(p.taken_on) : fmtUtc(p.added_at),
            T('ears.side.' + p.side),
            p.source === 'er'
                ? T('ears.fromErShort', { serial: p.er_serial || '' })
                : T('ears.uploaded')
        ].join(', ');
    }

    /**
     * The list of photos to choose from.
     *
     * @returns {void}
     */
    function drawPhotoList() {
        const list = $('#ear-photo-list');
        const photos = state.data.photos;
        if (photos.length === 0) {
            list.innerHTML = '<p class="muted">' + esc(T('ears.noPhotos')) + '</p>';
            return;
        }
        list.innerHTML = photos
            .map(
                p =>
                    '<button type="button" class="chip' +
                    (p.id === state.photoId && !state.erPreview ? ' on' : '') +
                    (p.hidden ? ' faint' : '') +
                    '" data-photo="' +
                    p.id +
                    '">' +
                    esc(photoName(p)) +
                    (p.hidden ? ' (' + esc(T('ears.hidden')) + ')' : '') +
                    '</button>'
            )
            .join('');
        $all('[data-photo]', list).forEach(button => {
            button.addEventListener('click', () => {
                state.photoId = Number(button.dataset.photo);
                state.erPreview = null;
                state.turn = 0;
                state.zoom = 1;
                drawPhotoList();
                drawViewer();
            });
        });
    }

    /**
     * Show the chosen photo, with zoom and turn.
     *
     * @returns {Promise<void>} Done.
     */
    async function drawViewer() {
        const box = $('#ear-viewer');
        const preview = state.erPreview;
        const photo = state.data.photos.find(p => p.id === state.photoId);
        if (!preview && !photo) {
            box.innerHTML = '';
            return;
        }
        box.innerHTML = '<p class="muted">' + esc(T('msg.loading')) + '</p>';
        let picture;
        try {
            picture = preview || (await api('ear_photo', { id: photo.id })).data;
        } catch (err) {
            box.innerHTML = '<p class="error">' + esc(err.message) + '</p>';
            return;
        }
        const turn = ((TURNS[picture.orientation] || 0) + state.turn) % 360;
        box.innerHTML =
            '<div class="viewer-frame"><img id="ear-img" alt="' +
            esc(T('ears.photoAlt')) +
            '" src="data:' +
            esc(picture.type) +
            ';base64,' +
            picture.data +
            '" style="transform: rotate(' +
            turn +
            'deg) scale(' +
            state.zoom +
            ')"></div><div class="row viewer-tools"><label class="inline">' +
            esc(T('ears.zoom')) +
            '<input type="range" id="ear-zoom" min="1" max="4" step="0.25" value="' +
            state.zoom +
            '"></label><button type="button" id="ear-turn">' +
            esc(T('ears.turn')) +
            '</button>' +
            (photo && !preview && deps.superuser()
                ? '<button type="button" id="ear-side">' +
                  esc(T('ears.changeSide')) +
                  '</button><button type="button" id="ear-hide">' +
                  esc(T(photo.hidden ? 'ears.show' : 'ears.hide')) +
                  '</button>'
                : '') +
            '</div>' +
            (photo && !preview
                ? '<p class="small muted">' +
                  esc(
                      T('ears.photoBy', {
                          by: photo.added_by,
                          at: fmtUtc(photo.added_at)
                      })
                  ) +
                  (photo.note ? ' · ' + esc(photo.note) : '') +
                  (photo.hidden
                      ? '<br>' + esc(T('ears.hiddenWhy', { reason: photo.hidden_reason || '' }))
                      : '') +
                  '</p>'
                : '');
        $('#ear-zoom').addEventListener('input', event => {
            state.zoom = Number(event.target.value);
            $('#ear-img').style.transform = 'rotate(' + turn + 'deg) scale(' + state.zoom + ')';
        });
        $('#ear-turn').addEventListener('click', () => {
            state.turn = (state.turn + 90) % 360;
            drawViewer();
        });
        if ($('#ear-hide')) {
            $('#ear-hide').addEventListener('click', () => hideForm(photo));
            $('#ear-side').addEventListener('click', () => sideForm(photo));
        }
    }

    /**
     * Say which ear a photo shows, for a photo taken in from EarthRanger without it.
     *
     * @param {Object} photo The photo.
     * @returns {void}
     */
    function sideForm(photo) {
        form(
            {
                title: T('ears.changeSide'),
                fields: [
                    {
                        k: 'side',
                        l: 'ears.sideField',
                        t: 'select',
                        o: SIDES.map(s => [s, T('ears.side.' + s)])
                    }
                ],
                values: { side: photo.side }
            },
            async values => {
                await api('ear_photo_side', { id: photo.id, side: values.side });
                await page($('#main'), String(state.data.rhino.id));
            }
        );
    }

    /**
     * Hide a photo taken by mistake, or show a hidden one again.
     *
     * @param {Object} photo The photo.
     * @returns {void}
     */
    function hideForm(photo) {
        const showing = photo.hidden === 1;
        form(
            {
                title: T(showing ? 'ears.show' : 'ears.hide'),
                fields: showing
                    ? [{ t: 'note', text: T('ears.showNote') }]
                    : [
                          { t: 'note', text: T('ears.hideNote') },
                          { k: 'reason', l: 'field.reason', req: true }
                      ],
                values: {}
            },
            async values => {
                await api('ear_photo_hide', {
                    id: photo.id,
                    hidden: !showing,
                    reason: values.reason
                });
                await page($('#main'), String(state.data.rhino.id));
            }
        );
    }

    /**
     * Read a chosen file and ask about it before it is uploaded.
     *
     * @param {File} file The photo.
     * @returns {void}
     */
    function uploadForm(file) {
        if (file.size > MAX_PHOTO_BYTES) {
            banner(T('ears.tooBig'), true);
            return;
        }
        const reader = new window.FileReader();
        reader.onload = () => {
            const today = new Date().toISOString().slice(0, 10);
            form(
                {
                    title: T('ears.addPhoto'),
                    fields: [
                        { t: 'note', text: T('ears.uploadNote') },
                        { k: 'taken_on', l: 'ears.takenOn', t: 'date', req: true },
                        {
                            k: 'side',
                            l: 'ears.sideField',
                            t: 'select',
                            o: SIDES.map(s => [s, T('ears.side.' + s)])
                        },
                        { k: 'note', l: 'field.notes' }
                    ],
                    values: {
                        taken_on: file.lastModified
                            ? new Date(file.lastModified).toISOString().slice(0, 10)
                            : today,
                        side: 'both'
                    }
                },
                async values => {
                    const added = (
                        await api(
                            'ear_photo_add',
                            Object.assign(
                                { rhino_id: state.data.rhino.id, data: reader.result },
                                values
                            )
                        )
                    ).data;
                    banner(T('ears.photoAdded'), false);
                    await page($('#main'), String(state.data.rhino.id));
                    state.photoId = added.id;
                    drawPhotoList();
                    drawViewer();
                }
            );
        };
        reader.readAsDataURL(file);
    }

    /* ---------- pictures in EarthRanger ---------- */

    /**
     * The pictures on this rhino's reports in EarthRanger.
     *
     * @returns {Promise<void>} Done.
     */
    async function drawErList() {
        const box = $('#ear-er-list');
        box.innerHTML = '<p class="muted">' + esc(T('msg.loading')) + '</p>';
        const list = (await api('ear_er_pictures', { rhino_id: state.data.rhino.id })).data;
        const rows = list
            .map(
                x =>
                    '<li><span>' +
                    esc(x.time) +
                    ' · ' +
                    esc(T('ears.erReport', { serial: x.er_serial })) +
                    (x.reported_by ? ' · ' + esc(x.reported_by) : '') +
                    '<br><span class="small muted">' +
                    esc(x.name || '') +
                    '</span></span><span class="row nowrap">' +
                    '<button type="button" data-look="' +
                    x.sighting_id +
                    '" data-file="' +
                    esc(x.file_id) +
                    '">' +
                    esc(T('ears.look')) +
                    '</button>' +
                    (x.kept
                        ? '<span class="tag ok">' + esc(T('ears.kept')) + '</span>'
                        : '<button type="button" class="primary" data-keep="' +
                          x.sighting_id +
                          '" data-file="' +
                          esc(x.file_id) +
                          '">' +
                          esc(T('ears.keep')) +
                          '</button>') +
                    '</span></li>'
            )
            .join('');
        box.innerHTML =
            '<h4>' +
            esc(T('ears.erTitle')) +
            '</h4>' +
            (rows
                ? '<ul class="er-pictures">' + rows + '</ul>'
                : '<p class="muted small">' + esc(T('ears.erNone')) + '</p>') +
            '<button type="button" id="ear-er-look">' +
            esc(T('ears.erLookMore')) +
            '</button>';
        $all('[data-look]', box).forEach(button => {
            button.addEventListener('click', async () => {
                button.disabled = true;
                try {
                    state.erPreview = (
                        await api('ear_er_picture', {
                            sighting_id: Number(button.dataset.look),
                            file_id: button.dataset.file
                        })
                    ).data;
                    state.turn = 0;
                    state.zoom = 1;
                    drawPhotoList();
                    drawViewer();
                } catch (err) {
                    banner(err.message, true);
                } finally {
                    button.disabled = false;
                }
            });
        });
        $all('[data-keep]', box).forEach(button => {
            button.addEventListener('click', () =>
                keepErForm(button.dataset.keep, button.dataset.file)
            );
        });
        $('#ear-er-look').addEventListener('click', async () => {
            await api('ear_er_look', { rhino_id: state.data.rhino.id });
            deps.refreshJobs();
            await deps.waitForJob('ear-photos');
            drawErList();
        });
    }

    /**
     * Keep a picture from EarthRanger as an ear photo.
     *
     * @param {string} sightingId The sighting.
     * @param {string} fileId The picture.
     * @returns {void}
     */
    function keepErForm(sightingId, fileId) {
        form(
            {
                title: T('ears.keep'),
                fields: [
                    { t: 'note', text: T('ears.keepNote') },
                    {
                        k: 'side',
                        l: 'ears.sideField',
                        t: 'select',
                        o: SIDES.map(s => [s, T('ears.side.' + s)])
                    },
                    { k: 'note', l: 'field.notes' }
                ],
                values: { side: 'both' }
            },
            async values => {
                const added = (
                    await api(
                        'ear_photo_from_er',
                        Object.assign(
                            {
                                rhino_id: state.data.rhino.id,
                                sighting_id: Number(sightingId),
                                file_id: fileId
                            },
                            values
                        )
                    )
                ).data;
                banner(T('ears.photoAdded'), false);
                await page($('#main'), String(state.data.rhino.id));
                state.photoId = added.id;
                drawPhotoList();
                drawViewer();
            }
        );
    }

    /* ---------- versions ---------- */

    /**
     * Every saved version of the drawing.
     *
     * @returns {void}
     */
    function drawVersions() {
        const box = $('#ear-versions');
        if (state.data.sketches.length === 0) {
            box.innerHTML =
                '<div class="card"><p class="muted">' + esc(T('ears.noVersions')) + '</p></div>';
            return;
        }
        box.innerHTML = state.data.sketches
            .map(
                k =>
                    '<div class="card version"><div class="row between"><strong>' +
                    esc(T('ears.version', { n: k.version })) +
                    '</strong><span class="small muted">' +
                    esc(fmtUtc(k.drawn_at)) +
                    '</span></div>' +
                    earsSvg(k.marks, { small: true }) +
                    '<div class="small">' +
                    esc(T('ears.versionBy', { by: k.drawn_by, sum: k.sum })) +
                    (k.notch_number
                        ? ' · ' + esc(T('ears.notchThen', { number: k.notch_number }))
                        : '') +
                    '</div>' +
                    (k.note ? '<div class="small muted">' + esc(k.note) + '</div>' : '') +
                    '</div>'
            )
            .join('');
    }

    return { page, earsSvg };
};
