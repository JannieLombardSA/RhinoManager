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
    const SHOWN = 300;
    const NEW = 'new';
    const NONE = 'none';
    let data = null;
    let filter = '';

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
     * The landmark dropdown: the landmarks, a new one, or no place.
     *
     * @param {Object} s The suggestion.
     * @returns {string} HTML options.
     */
    function landmarkOptions(s) {
        const chosen = s.place_id ? String(s.place_id) : NEW;
        return (
            '<option value="' +
            NEW +
            '"' +
            (chosen === NEW ? ' selected' : '') +
            '>' +
            esc(T('places.newLandmark')) +
            '</option><option value="' +
            NONE +
            '">' +
            esc(T('places.noPlace')) +
            '</option>' +
            data.landmarks
                .filter(p => p.active)
                .map(
                    p =>
                        '<option value="' +
                        p.id +
                        '"' +
                        (String(p.id) === chosen ? ' selected' : '') +
                        '>' +
                        esc(p.name) +
                        '</option>'
                )
                .join('')
        );
    }

    /**
     * One name to sort out.
     *
     * @param {Object} n The name, its counts and suggestion.
     * @param {number} i Its row.
     * @returns {string} HTML.
     */
    function nameRow(n, i) {
        const s = n.suggestion;
        return (
            '<tr data-i="' +
            i +
            '" data-group="' +
            esc(n.group) +
            '"><td><input type="checkbox" class="pl-pick"></td><td>' +
            esc(n.raw) +
            (n.held
                ? ' <span class="pill bad">' + esc(T('places.held', { n: n.held })) + '</span>'
                : '') +
            '</td><td class="num">' +
            (n.uses + n.held) +
            '</td><td><select class="pl-dir">' +
            directionOptions(s.dir) +
            '</select></td><td><span class="pl-markbox"><select class="pl-mark">' +
            landmarkOptions(s) +
            '</select><input class="pl-new' +
            (s.place_id ? ' hidden' : '') +
            '" value="' +
            esc(s.new_name || '') +
            '" aria-label="' +
            esc(T('places.newName')) +
            '"></span></td><td class="small muted pl-shows"></td></tr>'
        );
    }

    /**
     * What a row will become, in words.
     *
     * @param {Element} row The row.
     * @returns {string} e.g. "West of Marula pan".
     */
    function shows(row) {
        const mark = row.querySelector('.pl-mark').value;
        if (mark === NONE) {
            return T('places.noPlace');
        }
        const name =
            mark === NEW
                ? row.querySelector('.pl-new').value.trim()
                : (data.landmarks.find(p => String(p.id) === mark) || {}).name || '';
        const dir = row.querySelector('.pl-dir').value;
        return dir === 'at' ? name : T('place.dir.' + dir) + ' ' + name;
    }

    /**
     * The rows, with a heading row before each group of names that look like one landmark.
     *
     * @param {Object[]} shown The names shown.
     * @param {Object[]} all Every name to sort out.
     * @returns {string} HTML rows.
     */
    function withGroups(shown, all) {
        let last = null;
        return shown
            .map(n => {
                let head = '';
                if (n.group !== last && n.group_size > 1) {
                    head =
                        '<tr class="pl-group" data-group="' +
                        esc(n.group) +
                        '"><td><input type="checkbox" class="pl-group-pick" aria-label="' +
                        esc(T('places.selectGroup')) +
                        '"></td><td colspan="5"><b>' +
                        esc(
                            n.suggestion.place_id
                                ? (data.landmarks.find(p => p.id === n.suggestion.place_id) || {})
                                      .name || ''
                                : n.suggestion.new_name
                        ) +
                        '</b> <span class="small muted">' +
                        esc(T('places.groupOf', { n: n.group_size, uses: n.group_uses })) +
                        '</span></td></tr>';
                }
                last = n.group;
                return head + nameRow(n, all.indexOf(n));
            })
            .join('');
    }

    /**
     * The names to sort out.
     *
     * @returns {string} HTML.
     */
    function unsortedHtml() {
        const all = data.unsorted;
        const list = all.filter(n => !filter || n.raw.toLowerCase().indexOf(filter) >= 0);
        if (all.length === 0) {
            return '<p class="muted">' + esc(T('places.allSorted')) + '</p>';
        }
        return (
            '<p class="small muted">' +
            esc(T('places.sortAbout')) +
            '</p><div class="row"><input type="search" id="pl-filter" placeholder="' +
            esc(T('places.filter')) +
            '" value="' +
            esc(filter) +
            '"><label class="check"><input type="checkbox" id="pl-all"> ' +
            esc(T('places.selectShown')) +
            '</label>' +
            (superuser()
                ? '<button type="button" class="primary" id="pl-sort">' +
                  esc(T('places.sortSelected')) +
                  '</button>'
                : '') +
            '</div><p class="small muted">' +
            esc(T('places.shown', { n: Math.min(list.length, SHOWN), all: all.length })) +
            '</p><div class="table-wrap"><table class="pl-table"><thead><tr><th></th><th>' +
            esc(T('places.h.typed')) +
            '</th><th class="num">' +
            esc(T('places.h.uses')) +
            '</th><th>' +
            esc(T('places.h.direction')) +
            '</th><th>' +
            esc(T('places.h.landmark')) +
            '</th><th>' +
            esc(T('places.h.becomes')) +
            '</th></tr></thead><tbody>' +
            withGroups(list.slice(0, SHOWN), all) +
            '</tbody></table></div>'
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
        $all('.pl-group-pick', main).forEach(box =>
            box.addEventListener('change', () => {
                const group = box.closest('tr').dataset.group;
                $all('.pl-table tbody tr[data-i]', main)
                    .filter(row => row.dataset.group === group)
                    .forEach(row => {
                        row.querySelector('.pl-pick').checked = box.checked;
                    });
            })
        );
        $all('.pl-table tbody tr[data-i]', main).forEach(row => {
            const update = () => {
                row.querySelector('.pl-new').classList.toggle(
                    'hidden',
                    row.querySelector('.pl-mark').value !== NEW
                );
                row.querySelector('.pl-shows').textContent = shows(row);
            };
            row.querySelectorAll('select, input').forEach(el =>
                el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', update)
            );
            // a new landmark's name typed once serves the whole group
            const nameBox = row.querySelector('.pl-new');
            nameBox.addEventListener('change', () => {
                $all('.pl-table tbody tr[data-i]', main)
                    .filter(
                        other =>
                            other !== row &&
                            other.dataset.group === row.dataset.group &&
                            other.querySelector('.pl-mark').value === NEW
                    )
                    .forEach(other => {
                        other.querySelector('.pl-new').value = nameBox.value;
                        other.querySelector('.pl-shows').textContent = shows(other);
                    });
            });
            update();
        });
        const find = $('#pl-filter');
        if (find) {
            find.addEventListener('change', () => {
                filter = find.value.trim().toLowerCase();
                $('#pl-unsorted').innerHTML = unsortedHtml();
                wire(main);
            });
            $('#pl-all').addEventListener('change', event =>
                $all('.pl-pick, .pl-group-pick', main).forEach(box => {
                    box.checked = event.target.checked;
                })
            );
        }
        if ($('#pl-sort')) {
            $('#pl-sort').addEventListener('click', () => sortChosen(main));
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
     * Sort out the selected names.
     *
     * @param {Element} main The page.
     * @returns {Promise<void>} Done.
     */
    async function sortChosen(main) {
        const items = [];
        let holding = false;
        $all('.pl-table tbody tr[data-i]', main).forEach(row => {
            if (!row.querySelector('.pl-pick').checked) {
                return;
            }
            const n = data.unsorted[Number(row.dataset.i)];
            const mark = row.querySelector('.pl-mark').value;
            const item = { raw: n.raw, dir: row.querySelector('.pl-dir').value };
            if (mark === NONE) {
                item.none = true;
            } else if (mark === NEW) {
                item.new_name = row.querySelector('.pl-new').value.trim();
            } else {
                item.place_id = Number(mark);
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
