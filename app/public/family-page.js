'use strict';
/**
 * Rhino Manager: the family tree.
 *
 * Three panes: the mother lines on the left, the chosen line as a tree from left to right in
 * the middle, and the chosen rhino's details on the right. Each card shows the rhino's photo,
 * or else its newest ear photo, or else its ears from the drawing or notch number, or else a
 * plain outline. The tree can show everyone or only
 * the living, and can be zoomed or fitted to the pane.
 */
window.RhinoFamily = function familyPage(deps) {
    const { api, T, esc, $, $all, fmtDate, earsSvg } = deps;
    const CARD_W = 214;
    const CARD_H = 62;
    const COL_GAP = 52;
    const ROW_GAP = 14;
    const PAD = 16;
    const THUMB = 96;
    const ZOOM_STEP = 0.15;
    const ZOOM_MIN = 0.35;
    const ZOOM_MAX = 1.6;
    const ALIVE = 'alive';
    const TURNS = { 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 };
    /** A plain rhino outline for cards without a photo (drawn for Rhino Manager). */
    const OUTLINE =
        '<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M6 26c0-7 6-12 15-13 4-5 12-6 ' +
        '19-4 6 1 10 4 12 8l3-5 1 6 5 2-3 3c0 4-3 6-6 6l-1 6h-4l-1-5H25l-1 5h-4l-1-5c-3 0-6 ' +
        '0-8-2l-1 6H6z" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linejoin="round"/><circle cx="50" cy="18" r="1.3" fill="currentColor"/></svg>';
    const thumbs = new Map();
    const view = { all: [], byId: {}, kids: {}, lines: [], line: null, chosen: null };
    const opts = { aliveOnly: false, zoom: 1, find: '' };

    /* ---------- the family as lines ---------- */

    /**
     * Sort the register into mother lines: each rhino with no mother in the register that is
     * female or has calves starts a line; the rest go together under "Others".
     *
     * @param {Object[]} all Every rhino.
     * @returns {void}
     */
    function makeLines(all) {
        view.all = all;
        view.byId = {};
        view.kids = {};
        all.forEach(r => {
            view.byId[r.id] = r;
        });
        all.forEach(r => {
            const key = r.mother_id && view.byId[r.mother_id] ? r.mother_id : 0;
            (view.kids[key] = view.kids[key] || []).push(r);
        });
        const top = view.kids[0] || [];
        const lines = top
            .filter(r => view.kids[r.id] || r.sex === 'F')
            .map(r => ({ id: r.id, root: r, members: members(r), depth: depth(r) }));
        lines.sort((a, b) => b.members.length - a.members.length || nameOrder(a.root, b.root));
        const others = top.filter(r => !view.kids[r.id] && r.sex !== 'F');
        if (others.length > 0) {
            lines.push({ id: 'others', root: null, members: others, depth: 1, others });
        }
        view.lines = lines;
    }

    /**
     * By name, for sorting.
     *
     * @param {Object} a A rhino.
     * @param {Object} b Another.
     * @returns {number} The order.
     */
    function nameOrder(a, b) {
        return String(a.name).localeCompare(String(b.name));
    }

    /**
     * A rhino and everyone descended from it.
     *
     * @param {Object} r The rhino.
     * @returns {Object[]} The rhinos.
     */
    function members(r) {
        return [r].concat(...(view.kids[r.id] || []).map(members));
    }

    /**
     * Generations from a rhino down, itself counted.
     *
     * @param {Object} r The rhino.
     * @returns {number} The generations.
     */
    function depth(r) {
        return 1 + Math.max(0, ...(view.kids[r.id] || []).map(depth));
    }

    /**
     * True when a rhino or one of its descendants is alive.
     *
     * @param {Object} r The rhino.
     * @returns {boolean} Whether to keep it with "Alive only".
     */
    function keep(r) {
        return r.status === ALIVE || (view.kids[r.id] || []).some(keep);
    }

    /**
     * The calves shown under a rhino.
     *
     * @param {Object} r The rhino.
     * @returns {Object[]} The calves, oldest first.
     */
    function shownKids(r) {
        return (view.kids[r.id] || []).filter(k => !opts.aliveOnly || keep(k));
    }

    /* ---------- the page ---------- */

    /**
     * The Family tree page.
     *
     * @param {Element} main Where to draw.
     * @param {string} [focus] A rhino to show.
     * @returns {Promise<void>} Done.
     */
    async function page(main, focus) {
        makeLines((await api('family')).data);
        const wanted = focus && view.byId[focus] ? Number(focus) : null;
        view.line =
            (wanted && view.lines.find(l => l.members.some(m => m.id === wanted))) ||
            view.lines[0] ||
            null;
        view.chosen = wanted || (view.line && view.line.root ? view.line.root.id : null);
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('family.title')) +
            '</h1></div><button id="print">' +
            esc(T('button.print')) +
            '</button></div>' +
            '<div class="family"><section class="fam-lines"><div class="fam-lines-head">' +
            '<span>' +
            esc(T('family.lines')) +
            '</span><span class="muted">' +
            view.lines.filter(l => !l.others).length +
            '</span></div><input type="search" id="fam-find" placeholder="' +
            esc(T('family.find')) +
            '"><div id="fam-line-list" class="fam-line-list"></div></section>' +
            '<section class="fam-tree"><div class="fam-tree-head"><h2 id="fam-title"></h2>' +
            '<span class="muted small" id="fam-sub"></span><span class="grow"></span>' +
            '<div class="segmented" role="group"><button type="button" data-alive="0" class="on">' +
            esc(T('family.everyone')) +
            '</button><button type="button" data-alive="1">' +
            esc(T('family.aliveOnly')) +
            '</button></div></div><div class="fam-canvas" id="fam-canvas"></div>' +
            '<div class="fam-foot"><span class="legend-line"><i class="sw f"></i>' +
            esc(T('sex.F')) +
            '<i class="sw m"></i>' +
            esc(T('sex.M')) +
            '<i class="sw u"></i>' +
            esc(T('family.notSexed')) +
            '<i class="sw gone"></i>' +
            esc(T('family.gone')) +
            '</span><span class="grow"></span><button type="button" id="fam-out" title="' +
            esc(T('family.zoomOut')) +
            '">−</button><button type="button" id="fam-in" title="' +
            esc(T('family.zoomIn')) +
            '">+</button><button type="button" id="fam-fit">' +
            esc(T('family.fit')) +
            '</button></div></section>' +
            '<section class="fam-info" id="fam-info"></section></div>';
        $('#print').addEventListener('click', () => window.print());
        $('#fam-find').addEventListener('input', event => {
            opts.find = event.target.value.trim().toLowerCase();
            drawLines();
        });
        $all('[data-alive]').forEach(b =>
            b.addEventListener('click', () => {
                opts.aliveOnly = b.dataset.alive === '1';
                $all('[data-alive]').forEach(o => o.classList.toggle('on', o === b));
                drawTree(true);
            })
        );
        $('#fam-in').addEventListener('click', () => zoomTo(opts.zoom + ZOOM_STEP));
        $('#fam-out').addEventListener('click', () => zoomTo(opts.zoom - ZOOM_STEP));
        $('#fam-fit').addEventListener('click', fit);
        drawLines();
        drawTree(true);
        drawInfo();
    }

    /**
     * The list of lines, filtered by the search box.
     *
     * @returns {void}
     */
    function drawLines() {
        const f = opts.find;
        const shown = view.lines.filter(
            l => !f || l.members.some(m => String(m.name).toLowerCase().indexOf(f) >= 0)
        );
        $('#fam-line-list').innerHTML =
            shown
                .map(l => {
                    const name = l.others ? T('family.others') : l.root.name;
                    const sub = l.others
                        ? T('family.othersSub')
                        : [
                              l.root.code || '',
                              T(l.depth === 1 ? 'family.gen1' : 'family.gens', { n: l.depth })
                          ]
                              .filter(Boolean)
                              .join(' · ');
                    return (
                        '<button type="button" class="fam-line' +
                        (view.line && view.line.id === l.id ? ' on' : '') +
                        '" data-line="' +
                        esc(l.id) +
                        '"><span><b>' +
                        esc(name) +
                        '</b><small>' +
                        esc(sub) +
                        '</small></span><span class="count">' +
                        l.members.length +
                        '</span></button>'
                    );
                })
                .join('') || '<p class="muted small">' + esc(T('family.noMatch')) + '</p>';
        $all('[data-line]').forEach(b =>
            b.addEventListener('click', () => {
                view.line = view.lines.find(l => String(l.id) === b.dataset.line);
                const match = f
                    ? view.line.members.find(m => String(m.name).toLowerCase().indexOf(f) >= 0)
                    : null;
                view.chosen = match
                    ? match.id
                    : (view.line.root || view.line.members[0] || {}).id || null;
                drawLines();
                drawTree(true);
                drawInfo();
            })
        );
    }

    /* ---------- the tree ---------- */

    /**
     * Place the cards: each generation in its own column, calves to the right of their
     * mother, a mother level with the middle of her calves.
     *
     * @returns {{cards: Object[], width: number, height: number, generations: number}} Where.
     */
    function layout() {
        const cards = [];
        let row = 0;
        let deepest = 0;
        const place = (r, gen) => {
            const kidCards = shownKids(r).map(k => place(k, gen + 1));
            let y;
            if (kidCards.length === 0) {
                y = row;
                row += 1;
            } else {
                y = (kidCards[0].y + kidCards[kidCards.length - 1].y) / 2;
            }
            const card = { r, gen, y, kids: kidCards };
            cards.push(card);
            deepest = Math.max(deepest, gen);
            return card;
        };
        const line = view.line;
        if (line && line.others) {
            line.others.forEach(r => place(r, 0));
        } else if (line && (!opts.aliveOnly || keep(line.root))) {
            place(line.root, 0);
        }
        cards.forEach(c => {
            c.x = PAD + c.gen * (CARD_W + COL_GAP);
            c.top = PAD + 24 + c.y * (CARD_H + ROW_GAP);
        });
        return {
            cards,
            width: PAD * 2 + (deepest + 1) * CARD_W + deepest * COL_GAP,
            height: PAD * 2 + 24 + Math.max(row, 1) * (CARD_H + ROW_GAP),
            generations: deepest + 1
        };
    }

    /**
     * One card.
     *
     * @param {Object} c The placed card.
     * @returns {string} HTML.
     */
    function cardHtml(c) {
        const r = c.r;
        const gone = r.status !== ALIVE;
        let sub = [r.code || '', r.age_class || '', r.dob ? r.dob.slice(0, 4) : ''];
        if (gone) {
            sub = [r.code || '', T('status.' + r.status)];
        }
        return (
            '<button type="button" class="fam-card sex-' +
            esc(r.sex) +
            (gone ? ' gone' : '') +
            (r.id === view.chosen ? ' on' : '') +
            '" data-rhino="' +
            Number(r.id) +
            '" data-name="' +
            esc(r.name) +
            '" data-code="' +
            esc(r.code || '') +
            '" style="left:' +
            c.x +
            'px;top:' +
            c.top +
            'px"><span class="thumb' +
            (!r.photo_id && r.ears ? ' ears' : '') +
            '" data-photo="' +
            (r.photo_id || '') +
            '">' +
            (!r.photo_id && r.ears
                ? earsSvg(r.ears, { print: true, bare: true, view: 'R' }) +
                  earsSvg(r.ears, { print: true, bare: true, view: 'L' })
                : OUTLINE) +
            '</span><span class="who"><b>' +
            esc(r.name) +
            '</b><small>' +
            esc(sub.filter(Boolean).join(' · ')) +
            '</small></span></button>'
        );
    }

    /**
     * The lines between mothers and calves.
     *
     * @param {Object[]} cards The placed cards.
     * @returns {string} SVG paths.
     */
    function joins(cards) {
        return cards
            .filter(c => c.kids.length > 0)
            .map(c => {
                const fromX = c.x + CARD_W;
                const fromY = c.top + CARD_H / 2;
                const midX = fromX + COL_GAP / 2;
                return c.kids
                    .map(k => {
                        const toY = k.top + CARD_H / 2;
                        return (
                            '<path d="M' +
                            fromX +
                            ' ' +
                            fromY +
                            'H' +
                            midX +
                            'V' +
                            toY +
                            'H' +
                            k.x +
                            '"' +
                            (k.r.status === ALIVE ? '' : ' class="gone"') +
                            '/>'
                        );
                    })
                    .join('');
            })
            .join('');
    }

    /**
     * Draw the chosen line.
     *
     * @param {boolean} refit Fit the tree to the pane.
     * @returns {void}
     */
    function drawTree(refit) {
        const line = view.line;
        const box = $('#fam-canvas');
        if (!line) {
            box.innerHTML = '<p class="muted">' + esc(T('family.none')) + '</p>';
            return;
        }
        const placed = layout();
        $('#fam-title').textContent = line.others
            ? T('family.others')
            : T('family.lineOf', { name: line.root.name });
        $('#fam-sub').textContent = T('family.lineSub', {
            n: placed.cards.length,
            g: placed.generations
        });
        const heads = line.others
            ? ''
            : Array.from({ length: placed.generations }, (x, i) => {
                  const key = i < 4 ? 'family.col.' + i : 'family.col.more';
                  return (
                      '<span class="fam-col" style="left:' +
                      (PAD + i * (CARD_W + COL_GAP)) +
                      'px">' +
                      esc(T(key, { n: i })) +
                      '</span>'
                  );
              }).join('');
        box.innerHTML =
            '<div class="fam-stage" id="fam-stage" style="width:' +
            placed.width +
            'px;height:' +
            placed.height +
            'px">' +
            heads +
            '<svg class="fam-joins" width="' +
            placed.width +
            '" height="' +
            placed.height +
            '">' +
            joins(placed.cards) +
            '</svg>' +
            placed.cards.map(cardHtml).join('') +
            '</div>';
        $all('.fam-card', box).forEach(card =>
            card.addEventListener('click', () => {
                view.chosen = Number(card.dataset.rhino);
                $all('.fam-card', box).forEach(o => o.classList.toggle('on', o === card));
                drawInfo();
            })
        );
        $all('.fam-card', box).forEach(card =>
            card.addEventListener('dblclick', () => {
                window.location.hash = '#/rhino/' + card.dataset.rhino;
            })
        );
        if (refit) {
            fit();
        } else {
            zoomTo(opts.zoom);
        }
        loadThumbs();
    }

    /**
     * Zoom the tree.
     *
     * @param {number} z The scale.
     * @returns {void}
     */
    function zoomTo(z) {
        opts.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
        const stage = $('#fam-stage');
        if (stage) {
            stage.style.transform = 'scale(' + opts.zoom + ')';
            stage.parentElement.style.setProperty(
                '--stage-h',
                stage.offsetHeight * opts.zoom + 'px'
            );
            stage.parentElement.style.setProperty(
                '--stage-w',
                stage.offsetWidth * opts.zoom + 'px'
            );
        }
    }

    /**
     * Zoom so the whole line fits the pane's width, never larger than its real size.
     *
     * @returns {void}
     */
    function fit() {
        const stage = $('#fam-stage');
        if (!stage) {
            return;
        }
        const room = $('#fam-canvas').clientWidth - 8;
        zoomTo(Math.min(1, room / stage.offsetWidth));
    }

    /* ---------- photos on the cards ---------- */

    /**
     * Put each card's photo in, smaller, one after the other. Pictures already made smaller
     * are kept while the page is open.
     *
     * @returns {Promise<void>} Done.
     */
    async function loadThumbs() {
        const spots = $all('.thumb[data-photo]').filter(el => el.dataset.photo);
        for (const spot of spots) {
            const id = spot.dataset.photo;
            try {
                if (!thumbs.has(id)) {
                    thumbs.set(id, await makeThumb(id));
                }
                if (document.body.contains(spot)) {
                    spot.innerHTML = '<img alt="" src="' + thumbs.get(id) + '">';
                }
            } catch (err) {
                thumbs.set(id, '');
                console.warn('no picture for the card', err);
            }
        }
    }

    /**
     * A small square of a photo, turned the way the camera held it.
     *
     * @param {string} id The photo.
     * @returns {Promise<string>} A data address of the picture.
     */
    async function makeThumb(id) {
        const p = (await api('ear_photo', { id: Number(id) })).data;
        const img = new window.Image();
        img.src = 'data:' + p.type + ';base64,' + p.data;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = THUMB;
        canvas.height = THUMB;
        const g = canvas.getContext('2d');
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        g.translate(THUMB / 2, THUMB / 2);
        g.rotate(((TURNS[p.orientation] || 0) * Math.PI) / 180);
        g.drawImage(
            img,
            (img.naturalWidth - side) / 2,
            (img.naturalHeight - side) / 2,
            side,
            side,
            -THUMB / 2,
            -THUMB / 2,
            THUMB,
            THUMB
        );
        return canvas.toDataURL('image/jpeg', 0.8);
    }

    /* ---------- the chosen rhino ---------- */

    /**
     * The chosen rhino's details, its calves, and where to go from here.
     *
     * @returns {void}
     */
    function drawInfo() {
        const box = $('#fam-info');
        const r = view.byId[view.chosen];
        if (!r) {
            box.innerHTML = '<p class="muted">' + esc(T('family.pick')) + '</p>';
            return;
        }
        const mother = r.mother_id ? view.byId[r.mother_id] : null;
        const motherText = mother
            ? mother.name + (mother.code ? ' (' + mother.code + ')' : '')
            : r.mother_external || T('family.motherUnknown');
        const facts = [
            ['family.f.class', r.age_class || '–'],
            ['family.f.born', r.dob ? fmtDate(r.dob) : '–'],
            ['family.f.mother', motherText],
            ['family.f.status', T('status.' + r.status)],
            ['family.f.lastSeen', r.last_seen ? fmtDate(r.last_seen) : T('word.never')]
        ];
        const kids = view.kids[r.id] || [];
        box.innerHTML =
            '<h2>' +
            esc(r.name) +
            '</h2><p class="muted">' +
            esc(
                [T('sex.' + r.sex), r.code ? T('family.notch', { code: r.code }) : '']
                    .filter(Boolean)
                    .join(' · ')
            ) +
            '</p><dl class="facts">' +
            facts.map(f => '<dt>' + esc(T(f[0])) + '</dt><dd>' + esc(f[1]) + '</dd>').join('') +
            '</dl><h3>' +
            esc(T('family.calves')) +
            '</h3>' +
            (kids.length
                ? '<ul class="fam-calves">' +
                  kids
                      .map(
                          k =>
                              '<li><button type="button" class="link" data-pick="' +
                              Number(k.id) +
                              '">' +
                              esc(k.name + (k.code ? ' (' + k.code + ')' : '')) +
                              '</button><span class="muted">' +
                              esc(k.dob ? k.dob.slice(0, 4) : '') +
                              '</span></li>'
                      )
                      .join('') +
                  '</ul>'
                : '<p class="muted small">' + esc(T('family.noCalves')) + '</p>') +
            '<div class="row"><a class="button primary-link" href="#/rhino/' +
            Number(r.id) +
            '">' +
            esc(T('shell.ctx.open', { name: r.name })) +
            '</a><a class="button" href="#/sightings/' +
            Number(r.id) +
            '">' +
            esc(T('shell.ctx.sightings')) +
            '</a><a class="button" href="#/ears/' +
            Number(r.id) +
            '">' +
            esc(T('shell.ctx.ears')) +
            '</a></div>';
        $all('[data-pick]', box).forEach(b =>
            b.addEventListener('click', () => {
                view.chosen = Number(b.dataset.pick);
                $all('.fam-card').forEach(o =>
                    o.classList.toggle('on', Number(o.dataset.rhino) === view.chosen)
                );
                drawInfo();
            })
        );
    }

    return { page };
};
