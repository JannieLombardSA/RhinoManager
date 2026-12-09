'use strict';
/**
 * Rhino Manager: the Places page. Place names typed in reports are sorted out once into a
 * landmark and a direction (or a new landmark, or no place); the landmarks are kept here and
 * sent to EarthRanger as the dropdowns of the sighting form.
 *
 * @param {Object} deps Shared helpers from app.js.
 * @returns {{page: function(Element): Promise<void>}} The page.
 */
window.RhinoPlaces = function placesPage(deps) {
    const { api, T, esc, $, $all, banner, confirm, superuser, recheck, form } = deps;
    /** Places shown at first, and how many more each press of Show more adds. */
    const CARDS = 20;
    let data = null;
    let filter = '';
    let shownCards = CARDS;

    /**
     * The direction dropdown.
     *
     * @param {string} chosen The direction chosen.
     * @returns {string} HTML options.
     */
    function directionOptions(chosen) {
        return data.directions
            .map(
                d =>
                    '<option value="' +
                    esc(d.value) +
                    '"' +
                    (d.value === chosen ? ' selected' : '') +
                    '>' +
                    esc(d.display) +
                    '</option>'
            )
            .join('');
    }

    /**
     * The names to sort out, one card per place: the names that look like the same place
     * are shown together under one landmark name.
     *
     * @returns {Array<{key: string, names: Object[], uses: number, landmark: string}>} The
     *     groups, most reports first.
     */
    function groupsOf() {
        const by = new Map();
        data.unsorted.forEach((n, i) => {
            const key = n.group || n.raw;
            if (!by.has(key)) {
                const s = n.suggestion;
                const known = s.place_id ? data.landmarks.find(p => p.id === s.place_id) : null;
                by.set(key, {
                    key,
                    names: [],
                    uses: 0,
                    landmark: known ? known.name : s.new_name || ''
                });
            }
            const g = by.get(key);
            g.names.push(Object.assign({ i }, n));
            g.uses += n.uses + n.held;
        });
        return Array.from(by.values()).sort((a, b) => b.uses - a.uses);
    }

    /**
     * One name in a card: as typed, how many reports, the direction and what it becomes.
     *
     * @param {Object} n The name.
     * @returns {string} HTML.
     */
    function nameLine(n) {
        return (
            '<li data-i="' +
            n.i +
            '"><label class="pl-keep"><input type="checkbox" class="pl-pick" checked aria-label="' +
            esc(T('places.keepName')) +
            '"></label><span class="pl-raw">' +
            esc(n.raw) +
            ' <span class="muted small">' +
            esc(
                n.uses + n.held === 1
                    ? T('places.oneReport')
                    : T('places.reports', { n: n.uses + n.held })
            ) +
            '</span>' +
            (n.held
                ? ' <span class="pill bad">' + esc(T('places.held', { n: n.held })) + '</span>'
                : '') +
            '</span><select class="pl-dir" aria-label="' +
            esc(T('places.h.direction')) +
            '">' +
            directionOptions(n.suggestion.dir) +
            '</select><span class="pl-shows small"></span></li>'
        );
    }

    /**
     * One place to sort out.
     *
     * @param {Object} g The group.
     * @returns {string} HTML.
     */
    function placeCard(g) {
        const su = superuser();
        return (
            '<div class="pl-card" data-group="' +
            esc(g.key) +
            '"><div class="pl-card-head"><label>' +
            esc(T('places.placeName')) +
            '<input class="pl-name" list="pl-known" value="' +
            esc(g.landmark) +
            '"' +
            (su ? '' : ' disabled') +
            '></label><span class="pl-kind small"></span><span class="muted small">' +
            esc(T('places.groupOf', { n: g.names.length, uses: g.uses })) +
            '</span></div><ul class="pl-names">' +
            g.names.map(nameLine).join('') +
            '</ul>' +
            (su
                ? '<div class="row end"><button type="button" class="pl-none">' +
                  esc(T('places.notAPlace')) +
                  '</button><button type="button" class="primary pl-save">' +
                  esc(T('places.savePlace')) +
                  '</button></div>'
                : '') +
            '</div>'
        );
    }

    /**
     * The steps, with the one to do now marked.
     *
     * @returns {string} HTML.
     */
    function stepsHtml() {
        const left = data.unsorted.length;
        const step = (n, words, on) =>
            '<li class="' + (on ? 'on' : '') + '"><b>' + n + '</b> ' + esc(words) + '</li>';
        return (
            '<ol class="pl-steps">' +
            step(1, left ? T('places.stepSort', { n: left }) : T('places.stepSorted'), left > 0) +
            step(2, T('places.stepEr'), left === 0) +
            step(3, T('places.stepForm'), false) +
            '</ol>'
        );
    }

    /**
     * The names to sort out.
     *
     * @returns {string} HTML.
     */
    function unsortedHtml() {
        if (data.unsorted.length === 0) {
            return '<p class="muted">' + esc(T('places.allSorted')) + '</p>';
        }
        const all = groupsOf();
        const list = all.filter(
            g => !filter || g.names.some(n => n.raw.toLowerCase().indexOf(filter) >= 0)
        );
        return (
            '<p class="small">' +
            esc(T('places.howTo')) +
            '</p><datalist id="pl-known">' +
            data.landmarks
                .filter(p => p.active)
                .map(p => '<option value="' + esc(p.name) + '">')
                .join('') +
            '</datalist><input type="search" id="pl-filter" class="pl-filter" placeholder="' +
            esc(T('places.filter')) +
            '" value="' +
            esc(filter) +
            '"><p class="small muted">' +
            esc(
                T('places.shownPlaces', { n: Math.min(list.length, shownCards), all: all.length })
            ) +
            '</p>' +
            list.slice(0, shownCards).map(placeCard).join('') +
            (list.length > shownCards
                ? '<div class="row"><button type="button" id="pl-more">' +
                  esc(T('places.more')) +
                  '</button></div>'
                : '')
        );
    }

    /**
     * The landmarks.
     *
     * @returns {string} HTML.
     */
    function landmarksHtml() {
        const su = superuser();
        const rows = data.landmarks
            .map(
                p =>
                    '<tr data-id="' +
                    p.id +
                    '"' +
                    (p.active ? '' : ' class="muted"') +
                    '><td>' +
                    esc(p.name) +
                    '</td><td class="code small">' +
                    esc(p.er_value) +
                    '</td><td class="num">' +
                    p.sightings +
                    '</td><td class="num">' +
                    p.names +
                    '</td><td>' +
                    esc(T(p.active ? 'places.inUse' : 'places.outOfUse')) +
                    '</td><td>' +
                    (su
                        ? '<button type="button" class="small pl-rename">' +
                          esc(T('places.rename')) +
                          '</button> <button type="button" class="small pl-active">' +
                          esc(T(p.active ? 'places.retire' : 'places.useAgain')) +
                          '</button> <button type="button" class="small pl-merge">' +
                          esc(T('places.merge')) +
                          '</button>'
                        : '') +
                    '</td></tr>'
            )
            .join('');
        return (
            (su
                ? '<div class="row"><input id="pl-add-name" placeholder="' +
                  esc(T('places.addPlaceholder')) +
                  '"><button type="button" id="pl-add">' +
                  esc(T('places.add')) +
                  '</button></div>'
                : '') +
            (data.landmarks.length === 0
                ? '<p class="muted">' + esc(T('places.noLandmarks')) + '</p>'
                : '<div class="table-wrap"><table><thead><tr><th>' +
                  esc(T('places.h.landmark')) +
                  '</th><th>' +
                  esc(T('places.h.erValue')) +
                  '</th><th class="num">' +
                  esc(T('places.h.sightings')) +
                  '</th><th class="num">' +
                  esc(T('places.h.names')) +
                  '</th><th>' +
                  esc(T('places.h.state')) +
                  '</th><th></th></tr></thead><tbody>' +
                  rows +
                  '</tbody></table></div>')
        );
    }

    /**
     * Draw the page.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function page(main) {
        data = (await api('places')).data;
        const held = data.unsorted.reduce((sum, n) => sum + (n.held ? 1 : 0), 0);
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('places.title')) +
            '</h1><div class="muted">' +
            esc(T('places.about')) +
            '</div></div></div>' +
            stepsHtml() +
            '<div class="card"><h2>' +
            esc(T('places.toSort', { n: data.unsorted.length })) +
            (held
                ? ' <span class="pill bad">' + esc(T('places.holding', { n: held })) + '</span>'
                : '') +
            '</h2><div id="pl-unsorted">' +
            unsortedHtml() +
            '</div></div>' +
            '<div class="card"><h2>' +
            esc(T('places.landmarks', { n: data.landmarks.filter(p => p.active).length })) +
            '</h2>' +
            landmarksHtml() +
            '</div>' +
            '<div class="card"><h2>' +
            esc(T('places.er.title')) +
            '</h2><p class="small muted">' +
            esc(T('places.er.about')) +
            '</p>' +
            (superuser()
                ? '<div class="row end"><span class="er-mark">' +
                  esc(T('er.mark')) +
                  '</span><button type="button" id="pl-er">' +
                  esc(T('places.er.check')) +
                  '</button></div><div id="pl-er-plan"></div>'
                : '') +
            '</div>';
        wire(main);
    }

    /**
     * Run an action, then draw the page again.
     *
     * @param {Element} main The page.
     * @param {Function} work The action.
     * @returns {Promise<void>} Done.
     */
    async function act(main, work) {
        try {
            await work();
            await page(main);
        } catch (err) {
            banner(err.message, true);
        }
    }

    /**
     * Wire the buttons.
     *
     * @param {Element} main The page.
     * @returns {void}
     */
    function wire(main) {
        $all('.pl-card', main).forEach(card => {
            const update = () => {
                const name = card.querySelector('.pl-name').value.trim();
                const known = knownLandmark(name);
                card.querySelector('.pl-kind').textContent = name
                    ? T(known ? 'places.existing' : 'places.willBeNew')
                    : '';
                card.querySelectorAll('li').forEach(li => {
                    const dir = li.querySelector('.pl-dir').value;
                    const keep = li.querySelector('.pl-pick').checked;
                    li.classList.toggle('left-out', !keep);
                    li.querySelector('.pl-shows').textContent = !keep
                        ? T('places.leftOut')
                        : '→ ' + (dir === 'at' ? name : T('place.dir.' + dir) + ' ' + name);
                });
            };
            card.querySelectorAll('input, select').forEach(el =>
                el.addEventListener(
                    el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input',
                    update
                )
            );
            update();
            const save = card.querySelector('.pl-save');
            if (save) {
                save.addEventListener('click', () => saveCard(main, card, false));
                card.querySelector('.pl-none').addEventListener('click', () =>
                    saveCard(main, card, true)
                );
            }
        });
        const find = $('#pl-filter');
        if (find) {
            find.addEventListener('change', () => {
                filter = find.value.trim().toLowerCase();
                shownCards = CARDS;
                $('#pl-unsorted').innerHTML = unsortedHtml();
                wire(main);
            });
        }
        if ($('#pl-more')) {
            $('#pl-more').addEventListener('click', () => {
                shownCards += CARDS;
                $('#pl-unsorted').innerHTML = unsortedHtml();
                wire(main);
            });
        }
        if ($('#pl-add')) {
            $('#pl-add').addEventListener('click', () =>
                act(main, () => api('places_add', { name: $('#pl-add-name').value }))
            );
        }
        $all('.pl-rename', main).forEach(b =>
            b.addEventListener('click', () => {
                const id = Number(b.closest('tr').dataset.id);
                const old = data.landmarks.find(p => p.id === id);
                form(
                    {
                        title: T('places.renameTitle', { name: old.name }),
                        fields: [{ k: 'name', l: 'places.h.landmark', req: true }],
                        values: { name: old.name }
                    },
                    async values => {
                        await api('places_change', { id, name: values.name });
                        await page(main);
                    }
                );
            })
        );
        $all('.pl-active', main).forEach(b =>
            b.addEventListener('click', () => {
                const id = Number(b.closest('tr').dataset.id);
                const p = data.landmarks.find(x => x.id === id);
                act(main, () => api('places_change', { id, active: !p.active }));
            })
        );
        $all('.pl-merge', main).forEach(b =>
            b.addEventListener('click', () => mergeOne(main, Number(b.closest('tr').dataset.id)))
        );
        if ($('#pl-er')) {
            $('#pl-er').addEventListener('click', () =>
                showErPlan().catch(err => banner(err.message, true))
            );
        }
    }

    /**
     * The landmark in use with this name, if there is one (capitals and spaces aside).
     *
     * @param {string} name The name.
     * @returns {Object|undefined} The landmark.
     */
    function knownLandmark(name) {
        const key = name.toLowerCase().replace(/\s+/g, ' ');
        return data.landmarks.find(
            p => p.active && p.name.toLowerCase().replace(/\s+/g, ' ') === key
        );
    }

    /**
     * Sort out the names of one card that are selected: under its landmark, or as no place.
     *
     * @param {Element} main The page.
     * @param {Element} card The card.
     * @param {boolean} none True when the names are not a place at all.
     * @returns {Promise<void>} Done.
     */
    async function saveCard(main, card, none) {
        const name = card.querySelector('.pl-name').value.trim();
        if (!none && !name) {
            banner(T('places.nameFirst'), true);
            return;
        }
        const known = knownLandmark(name);
        const items = [];
        let holding = false;
        card.querySelectorAll('li').forEach(li => {
            if (!li.querySelector('.pl-pick').checked) {
                return;
            }
            const n = data.unsorted[Number(li.dataset.i)];
            const item = { raw: n.raw, dir: li.querySelector('.pl-dir').value };
            if (none) {
                item.none = true;
            } else if (known) {
                item.place_id = known.id;
            } else {
                item.new_name = name;
            }
            holding = holding || n.held > 0;
            items.push(item);
        });
        if (items.length === 0) {
            banner(T('places.chooseFirst'), true);
            return;
        }
        await act(main, async () => {
            const done = (await api('places_sort', { items })).data;
            banner(T('places.sorted', done), false);
            if (holding) {
                // reports held only for their place go in by themselves
                recheck();
            }
        });
    }

    /**
     * Join one landmark into another.
     *
     * @param {Element} main The page.
     * @param {number} id The landmark to join into another.
     * @returns {void}
     */
    function mergeOne(main, id) {
        const from = data.landmarks.find(p => p.id === id);
        const others = data.landmarks.filter(p => p.id !== id && p.active);
        form(
            {
                title: T('places.mergeTitle', { name: from.name }),
                fields: [
                    { t: 'note', text: T('places.mergeNote', { name: from.name }) },
                    {
                        k: 'into',
                        l: 'places.mergeInto',
                        t: 'select',
                        req: true,
                        o: others.map(p => [String(p.id), p.name])
                    }
                ],
                values: {},
                ok: 'places.merge'
            },
            async values => {
                await api('places_merge', { id, into: Number(values.into) });
                await page(main);
            }
        );
    }

    /**
     * What sending the lists to EarthRanger would change, and the button that does it.
     *
     * @returns {Promise<void>} Done.
     */
    async function showErPlan() {
        const box = $('#pl-er-plan');
        const plan = (await api('places_er', {})).data;
        const lines = plan.changes.map(c =>
            T('places.er.op.' + c.op, { list: c.field, value: c.value, display: c.display })
        );
        box.innerHTML =
            '<p class="small">' +
            esc(plan.note) +
            '</p><ul class="small">' +
            lines.map(line => '<li>' + esc(line) + '</li>').join('') +
            '</ul>' +
            (plan.confirm
                ? '<div class="row end"><button type="button" class="primary" id="pl-er-go">' +
                  esc(T('places.er.go')) +
                  '</button></div>'
                : '');
        if (!plan.confirm) {
            return;
        }
        $('#pl-er-go').addEventListener('click', async () => {
            if (!(await confirm(lines))) {
                return;
            }
            try {
                const done = (await api('places_er', { confirm: plan.confirm })).data;
                banner(
                    T('places.er.done', { n: done.done.length, failed: done.failed.length }),
                    false
                );
                box.innerHTML = '';
            } catch (err) {
                banner(err.message, true);
            }
        });
    }

    return { page };
};
