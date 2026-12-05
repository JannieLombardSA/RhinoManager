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
    const WIDTH = 520;
    const HEIGHT = 300;
    /** Centre and size of each ear in the drawing. */
    const EAR = {
        L: { cx: 130, base: 266, rx: 100, ry: 228, flip: false },
        R: { cx: 390, base: 266, rx: 100, ry: 228, flip: true }
    };
    const NOTCH_DEPTH = 22;
    const NOTCH_HALF = 12;
    const HOLE_RADIUS = 10;
    const HIT_PX = 18;
    const PERCENT = 100;
    const TOOLS = ['select', 'notch', 'hole', 'tear'];
    /** EXIF orientation as a turn in degrees (mirrored photos are shown turned only). */
    const TURNS = { 1: 0, 2: 0, 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 };
    const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
    const SIDES = ['left', 'right', 'both', 'unknown'];
    const state = {
        data: null,
        marks: [],
        selected: -1,
        tool: 'select',
        dirty: false,
        photoId: null,
        turn: 0,
        zoom: 1,
        erPreview: null
    };

    /* ---------- geometry ---------- */

    /**
     * The point on an ear's edge.
     *
     * @param {string} ear "L" or "R".
     * @param {number} at 0 (outer base) to 100 (inner base), over the tip.
     * @returns {{x: number, y: number, nx: number, ny: number}} The point and the outward
     *     direction there.
     */
    function edgePoint(ear, at) {
        const e = EAR[ear];
        const angle = (Math.PI * at) / PERCENT;
        const side = e.flip ? 1 : -1;
        const x = e.cx + side * e.rx * Math.cos(angle);
        const y = e.base - e.ry * Math.sin(angle);
        let nx = (x - e.cx) / (e.rx * e.rx);
        let ny = (y - e.base) / (e.ry * e.ry);
        const length = Math.hypot(nx, ny) || 1;
        nx /= length;
        ny /= length;
        return { x, y, nx, ny };
    }

    /**
     * Where a hole sits.
     *
     * @param {string} ear "L" or "R".
     * @param {number} px 0 (outer side) to 100 (inner side).
     * @param {number} py 0 (tip) to 100 (base).
     * @returns {{x: number, y: number}} The point.
     */
    function holePoint(ear, px, py) {
        const e = EAR[ear];
        const across = (px / PERCENT) * 2 * e.rx;
        return {
            x: e.flip ? e.cx + e.rx - across : e.cx - e.rx + across,
            y: e.base - e.ry + (py / PERCENT) * e.ry
        };
    }

    /**
     * Where a mark is drawn.
     *
     * @param {Object} mark The mark.
     * @returns {{x: number, y: number}} The point.
     */
    function markPoint(mark) {
        return mark.kind === 'hole'
            ? holePoint(mark.ear, mark.x, mark.y)
            : edgePoint(mark.ear, mark.at);
    }

    /* ---------- drawing ---------- */

    /**
     * One mark as SVG.
     *
     * @param {Object} mark The mark.
     * @param {boolean} chosen True when it is the selected mark.
     * @param {boolean} withValue Show its value.
     * @returns {string} SVG.
     */
    function markSvg(mark, chosen, withValue) {
        const ring = chosen ? ' class="chosen"' : '';
        let shape;
        let label;
        if (mark.kind === 'hole') {
            const p = markPoint(mark);
            shape =
                '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + HOLE_RADIUS + '" class="hole"/>';
            label = { x: p.x, y: p.y + HOLE_RADIUS + 16 };
        } else {
            const p = edgePoint(mark.ear, mark.at);
            const tx = -p.ny;
            const ty = p.nx;
            const inX = p.x - p.nx * NOTCH_DEPTH;
            const inY = p.y - p.ny * NOTCH_DEPTH;
            if (mark.kind === 'notch') {
                shape =
                    '<polygon class="notch" points="' +
                    [
                        [p.x + tx * NOTCH_HALF + p.nx * 2, p.y + ty * NOTCH_HALF + p.ny * 2],
                        [inX, inY],
                        [p.x - tx * NOTCH_HALF + p.nx * 2, p.y - ty * NOTCH_HALF + p.ny * 2]
                    ]
                        .map(pt => pt[0].toFixed(1) + ',' + pt[1].toFixed(1))
                        .join(' ') +
                    '"/>';
            } else {
                const zig = [0, 1, 2, 3].map(i => {
                    const depth = (i * NOTCH_DEPTH) / 3;
                    const swing = i % 2 === 0 ? -4 : 4;
                    return (
                        (p.x - p.nx * depth + tx * swing).toFixed(1) +
                        ',' +
                        (p.y - p.ny * depth + ty * swing).toFixed(1)
                    );
                });
                shape = '<polyline class="tear" points="' + zig.join(' ') + '"/>';
            }
            label = { x: p.x - p.nx * (NOTCH_DEPTH + 16), y: p.y - p.ny * (NOTCH_DEPTH + 16) + 5 };
        }
        const value =
            withValue && mark.value
                ? '<text x="' +
                  label.x.toFixed(1) +
                  '" y="' +
                  label.y.toFixed(1) +
                  '" class="mark-value">' +
                  esc(mark.value) +
                  '</text>'
                : '';
        return '<g' + ring + '>' + shape + value + '</g>';
    }

    /**
     * Both ears with their marks.
     *
     * @param {Object[]} marks The marks.
     * @param {Object} [opts] selected (index), small (no words), id.
     * @returns {string} SVG.
     */
    function earsSvg(marks, opts) {
        const o = opts || {};
        const outline = ear => {
            const e = EAR[ear];
            return (
                '<path class="ear" d="M' +
                (e.cx - e.rx) +
                ' ' +
                e.base +
                ' A' +
                e.rx +
                ' ' +
                e.ry +
                ' 0 0 1 ' +
                (e.cx + e.rx) +
                ' ' +
                e.base +
                ' Z"/>'
            );
        };
        const words = o.small
            ? ''
            : '<text x="' +
              EAR.L.cx +
              '" y="' +
              (HEIGHT - 2) +
              '" class="ear-name">' +
              esc(T('ears.left')) +
              '</text><text x="' +
              EAR.R.cx +
              '" y="' +
              (HEIGHT - 2) +
              '" class="ear-name">' +
              esc(T('ears.right')) +
              '</text>';
        return (
            '<svg xmlns="' +
            SVG_NS +
            '" viewBox="0 0 ' +
            WIDTH +
            ' ' +
            HEIGHT +
            '" class="ears-svg' +
            (o.small ? ' small' : '') +
            '"' +
            (o.id ? ' id="' + o.id + '"' : '') +
            ' role="img" aria-label="' +
            esc(T('ears.drawing')) +
            '">' +
            outline('L') +
            outline('R') +
            marks.map((mark, i) => markSvg(mark, i === o.selected, !o.small)).join('') +
            words +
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
            (sum, mark) => sum + (mark.kind === 'tear' ? 0 : Number(mark.value) || 0),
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
            esc(T('ears.fromBehind')) +
            '</span></div>' +
            (su ? toolsHtml() : '') +
            '<div id="ear-canvas" class="ear-canvas"></div>' +
            '<div id="ear-mark" class="ear-mark"></div>' +
            '<p id="ear-sum" class="small"></p>' +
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
        if (su) {
            wireTools();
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
     * The tools for drawing.
     *
     * @returns {string} HTML.
     */
    function toolsHtml() {
        return (
            '<div class="chips ear-tools">' +
            TOOLS.map(
                tool =>
                    '<button type="button" class="chip' +
                    (tool === state.tool ? ' on' : '') +
                    '" data-tool="' +
                    tool +
                    '">' +
                    esc(T('ears.tool.' + tool)) +
                    '</button>'
            ).join('') +
            '</div><p class="small muted">' +
            esc(T('ears.toolHelp')) +
            '</p>'
        );
    }

    /**
     * Draw the ears and how the marks add up.
     *
     * @returns {void}
     */
    function drawCanvas() {
        $('#ear-canvas').innerHTML = earsSvg(state.marks, {
            selected: state.selected,
            id: 'ear-svg'
        });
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
        if (deps.superuser()) {
            $('#ear-svg').addEventListener('click', onCanvasClick);
        }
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
            esc(T(mark.ear === 'L' ? 'ears.left' : 'ears.right')) +
            '</strong>' +
            (mark.kind === 'tear'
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
                mark.value = event.target.value ? Number(event.target.value) : null;
                state.dirty = true;
                drawCanvas();
            });
        }
        $('#mark-remove').addEventListener('click', () => {
            state.marks.splice(state.selected, 1);
            state.selected = -1;
            state.dirty = true;
            drawCanvas();
        });
    }

    /**
     * A click on the drawing: select a mark, move the selected mark, or add one.
     *
     * @param {MouseEvent} event The click.
     * @returns {void}
     */
    function onCanvasClick(event) {
        const svg = $('#ear-svg');
        const ctm = svg.getScreenCTM();
        if (!ctm) {
            return;
        }
        const pt = new window.DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
        const scale = WIDTH / svg.getBoundingClientRect().width;
        const hit = state.marks.findIndex(mark => {
            const p = markPoint(mark);
            return Math.hypot(p.x - pt.x, p.y - pt.y) < HIT_PX * Math.max(scale, 1);
        });
        if (hit >= 0) {
            state.selected = hit === state.selected ? -1 : hit;
            drawCanvas();
            return;
        }
        const ear = pt.x < WIDTH / 2 ? 'L' : 'R';
        if (state.tool === 'select') {
            if (state.selected >= 0) {
                // move the selected mark to the place clicked on the same kind of spot
                placeMark(state.marks[state.selected], ear, pt);
                state.dirty = true;
            }
            drawCanvas();
            return;
        }
        if (state.marks.length >= 40) {
            banner(T('ears.tooMany'), true);
            return;
        }
        const mark = { ear, kind: state.tool, value: null };
        placeMark(mark, ear, pt);
        state.marks.push(mark);
        state.selected = state.marks.length - 1;
        state.dirty = true;
        drawCanvas();
    }

    /**
     * Put a mark where the drawing was clicked: on the nearest point of the ear's edge, or,
     * for a hole, at the point inside the ear.
     *
     * @param {Object} mark The mark.
     * @param {string} ear "L" or "R".
     * @param {{x: number, y: number}} pt Where, in the drawing.
     * @returns {void}
     */
    function placeMark(mark, ear, pt) {
        mark.ear = ear;
        const e = EAR[ear];
        if (mark.kind === 'hole') {
            const left = e.cx - e.rx;
            const across = ((pt.x - left) / (2 * e.rx)) * PERCENT;
            mark.x = Math.round(Math.max(5, Math.min(95, e.flip ? PERCENT - across : across)));
            mark.y = Math.round(
                Math.max(10, Math.min(95, ((pt.y - (e.base - e.ry)) / e.ry) * PERCENT))
            );
            delete mark.at;
            return;
        }
        let best = 0;
        let bestDistance = Infinity;
        for (let at = 0; at <= PERCENT; at += 0.5) {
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
            });
        });
        $('#ear-reset').addEventListener('click', () => {
            if (!state.data.from_number) {
                banner(T('ears.cannotFromNumber'), true);
                return;
            }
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
                ? '<button type="button" id="ear-hide">' +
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
        }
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
