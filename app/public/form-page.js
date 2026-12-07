'use strict';
/**
 * Rhino Manager: the standard sighting form, shown from its definition, and the page that
 * creates it in EarthRanger.
 *
 * drawForm() draws a form from the same definition EarthRanger is given, so the preview
 * shows the fields, their order, the dropdown choices and the repeating rhino block as
 * field staff will meet them. EarthRanger's own apps draw forms with their own code, so
 * this is a close likeness, not a copy to the pixel.
 */
window.RhinoFormPage = function formPage(deps) {
    const { api, T, esc, $, $all, banner } = deps;
    let chosen = {};
    let phone = true;

    /**
     * One field of the form as HTML.
     *
     * @param {Object} form The plan from the program (definition and choices).
     * @param {string} name The field's name in the layout ("place", "rhinos.rhino_id").
     * @returns {string} HTML.
     */
    function fieldHtml(form, name) {
        const json = form.definition.json;
        const parts = name.split('.');
        const spec =
            parts.length === 2
                ? json.properties[parts[0]].items.properties[parts[1]]
                : json.properties[name];
        const required =
            parts.length === 2
                ? json.properties[parts[0]].items.required.indexOf(parts[1]) >= 0
                : json.required.indexOf(name) >= 0;
        const label = '<span>' + esc(spec.title) + (required ? ' *' : '') + '</span>';
        if (spec.type === 'array') {
            return (
                '<div class="er-collection" data-collection="' +
                esc(name) +
                '"><div class="er-label">' +
                esc(spec.title) +
                ' *</div><div class="small muted">' +
                esc(spec.description) +
                '</div><div class="er-items"></div><button type="button" class="er-add">+ ' +
                esc(form.definition.ui.fields[name].buttonText) +
                '</button></div>'
            );
        }
        if (spec.anyOf) {
            const list = spec.anyOf[0].$ref.split('field=')[1];
            const options = (form.choices[list] || [])
                .map(c => '<option>' + esc(c.display) + '</option>')
                .join('');
            return '<label>' + label + '<select><option></option>' + options + '</select></label>';
        }
        return '<label>' + label + '<input type="text"></label>';
    }

    /**
     * One block of the repeating rhino part.
     *
     * @param {Object} form The plan.
     * @param {string} name The collection's name.
     * @param {number} number The block's number, from 1.
     * @returns {string} HTML.
     */
    function itemHtml(form, name, number) {
        const layout = form.definition.ui.fields[name];
        const fields = layout.leftColumn.concat(layout.rightColumn);
        return (
            '<div class="er-item"><div class="er-item-head"><b>' +
            esc(layout.itemName) +
            ' ' +
            number +
            '</b><button type="button" class="link small er-remove">' +
            esc(T('erform.remove')) +
            '</button></div><div class="er-columns">' +
            fields.map(field => fieldHtml(form, field)).join('') +
            '</div></div>'
        );
    }

    /**
     * Draw a form from its definition. The fields work (dropdowns open, rhinos can be added
     * and removed), but nothing is saved or sent anywhere.
     *
     * @param {Element} box Where to draw.
     * @param {Object} form The plan from the program.
     * @returns {void}
     */
    function drawForm(box, form) {
        const ui = form.definition.ui;
        box.innerHTML =
            '<div class="er-title">' +
            esc(form.options.display) +
            '</div>' +
            ui.order
                .map(id => {
                    const section = ui.sections[id];
                    const names = section.leftColumn.concat(section.rightColumn).map(f => f.name);
                    return (
                        '<div class="er-section"><div class="er-section-label">' +
                        esc(section.label) +
                        '</div><div class="er-columns">' +
                        names.map(n => fieldHtml(form, n)).join('') +
                        '</div></div>'
                    );
                })
                .join('');
        $all('.er-collection', box).forEach(collection => {
            const items = collection.querySelector('.er-items');
            const name = collection.dataset.collection;
            const add = () => {
                items.insertAdjacentHTML(
                    'beforeend',
                    itemHtml(form, name, items.children.length + 1)
                );
            };
            collection.querySelector('.er-add').addEventListener('click', add);
            items.addEventListener('click', event => {
                if (event.target.classList.contains('er-remove') && items.children.length > 1) {
                    event.target.closest('.er-item').remove();
                }
            });
            add();
        });
    }

    /**
     * What creating the form will add to EarthRanger, as a list.
     *
     * @param {Object} form The plan.
     * @returns {string[]} Lines for the person.
     */
    function effects(form) {
        const lists = {};
        form.new_choices.forEach(c => {
            lists[c.list] = (lists[c.list] || 0) + 1;
        });
        return [T('erform.effect.form', { name: form.options.display, value: form.value })]
            .concat(
                Object.keys(lists).map(list => T('erform.effect.list', { list, n: lists[list] }))
            )
            .concat([
                T('erform.effect.uses', { list: form.id_list, n: form.ids_in_er }),
                T('erform.effect.off')
            ]);
    }

    /**
     * The page: options on the left, the preview on the right, and the button that creates
     * the form in EarthRanger after saying exactly what will be added.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function page(main) {
        const form = (await api('erform_plan', chosen)).data;
        chosen = Object.assign({}, form.options);
        const tick = field => {
            return (
                '<label class="check"><input type="checkbox" data-option="' +
                field +
                '"' +
                (form.options[field] ? ' checked' : '') +
                '> ' +
                esc(T('erform.f.' + field)) +
                '</label>'
            );
        };
        const categories = form.categories
            .map(
                c =>
                    '<option value="' +
                    esc(c.value) +
                    '"' +
                    (c.value === form.options.category ? ' selected' : '') +
                    '>' +
                    esc(c.display) +
                    '</option>'
            )
            .join('');
        const blocks = form.blocks.map(b => '<p class="error">' + esc(b) + '</p>').join('');
        main.innerHTML =
            '<div class="card"><h2 style="margin-top:0">' +
            esc(T('erform.title')) +
            '</h2><p>' +
            esc(T('erform.intro')) +
            '</p><p class="muted" style="margin-bottom:0">' +
            esc(T('erform.steps')) +
            '</p></div><div class="map-layout"><div class="card">' +
            '<label><span>' +
            esc(T('erform.formName')) +
            '</span><input id="erform-name" value="' +
            esc(form.options.display) +
            '"></label><label><span>' +
            esc(T('erform.category')) +
            '</span><select id="erform-category"><option value=""></option>' +
            categories +
            '</select></label>' +
            '<p class="small muted">' +
            esc(T('erform.optional')) +
            '</p>' +
            form.optional.map(tick).join('') +
            '<p class="small muted" style="margin-top:12px">' +
            esc(T('erform.locked')) +
            '</p>' +
            '<h3>' +
            esc(T('erform.willAdd')) +
            '</h3><ul class="small">' +
            effects(form)
                .map(line => '<li>' + esc(line) + '</li>')
                .join('') +
            '</ul>' +
            blocks +
            '<div class="row end"><span class="er-mark">' +
            esc(T('er.mark')) +
            '</span><button type="button" class="primary" id="erform-create"' +
            (form.blocks.length > 0 ? ' disabled' : '') +
            '>' +
            esc(T('erform.create')) +
            '</button></div></div>' +
            '<div><div class="row" style="margin-bottom:10px">' +
            '<button type="button" id="erform-phone">' +
            esc(T('erform.phone')) +
            '</button><button type="button" id="erform-web">' +
            esc(T('erform.web')) +
            '</button></div><div class="er-frame' +
            (phone ? ' phone' : '') +
            '" id="erform-preview"></div>' +
            '<p class="muted small">' +
            esc(T('erform.likeness')) +
            '</p></div></div>';
        drawForm($('#erform-preview'), form);
        if (form.blocks.some(b => b.indexOf(form.value) >= 0)) {
            main.querySelector('.map-layout .card').insertAdjacentHTML(
                'beforeend',
                '<div class="erform-update"><h3>' +
                    esc(T('erform.update.title')) +
                    '</h3><p class="small muted">' +
                    esc(T('erform.update.about')) +
                    '</p><div class="row end"><span class="er-mark">' +
                    esc(T('er.mark')) +
                    '</span><button type="button" id="erform-update">' +
                    esc(T('erform.update.check')) +
                    '</button></div><div id="erform-update-plan"></div></div>'
            );
            $('#erform-update').addEventListener('click', () =>
                showUpdate().catch(err => banner(err.message, true))
            );
        }
        const again = () => page(main).catch(err => banner(err.message, true));
        $('#erform-name').addEventListener('change', event => {
            chosen.display = event.target.value;
            again();
        });
        $('#erform-category').addEventListener('change', event => {
            chosen.category = event.target.value;
            again();
        });
        $all('[data-option]', main).forEach(box => {
            box.addEventListener('change', () => {
                chosen[box.dataset.option] = box.checked;
                again();
            });
        });
        $('#erform-phone').addEventListener('click', () => {
            phone = true;
            again();
        });
        $('#erform-web').addEventListener('click', () => {
            phone = false;
            again();
        });
        $('#erform-create').addEventListener('click', async () => {
            if (!(await deps.confirm(effects(form)))) {
                return;
            }
            try {
                const made = (await api('erform_create', Object.assign({ confirm: true }, chosen)))
                    .data;
                banner(T('erform.done', made), false);
                window.location.hash = '#/settings';
            } catch (err) {
                banner(err.message, true);
            }
        });
    }

    /**
     * What updating the form in EarthRanger would change, and the button that does it once
     * the person confirms. Refused by the program once reports were made on the form.
     *
     * @returns {Promise<void>} Done.
     */
    async function showUpdate() {
        const box = $('#erform-update-plan');
        const plan = (await api('erform_update_plan', chosen)).data;
        const lines = [];
        plan.added.forEach(name => lines.push(T('erform.update.added', { name })));
        plan.removed.forEach(name => lines.push(T('erform.update.removed', { name })));
        const lists = {};
        plan.new_choices.forEach(c => {
            lists[c.list] = (lists[c.list] || 0) + 1;
        });
        Object.keys(lists).forEach(list =>
            lines.push(T('erform.effect.list', { list, n: lists[list] }))
        );
        if (plan.same && plan.new_choices.length === 0) {
            lines.push(T('erform.update.same'));
        }
        const blocks = plan.blocks.map(b => '<p class="error">' + esc(b) + '</p>').join('');
        const canDo = plan.blocks.length === 0 && !(plan.same && plan.new_choices.length === 0);
        box.innerHTML =
            '<ul class="small">' +
            lines.map(line => '<li>' + esc(line) + '</li>').join('') +
            '</ul>' +
            blocks +
            (canDo
                ? '<div class="row end">' +
                  '<button type="button" class="primary" id="erform-update-go">' +
                  esc(T('erform.update.go')) +
                  '</button></div>'
                : '');
        if (!canDo) {
            return;
        }
        $('#erform-update-go').addEventListener('click', async () => {
            if (!(await deps.confirm(lines))) {
                return;
            }
            try {
                const done = (
                    await api('erform_update', Object.assign({ confirm: plan.confirm }, chosen))
                ).data;
                banner(
                    T('erform.update.done', { n: done.added.length + done.removed.length }),
                    false
                );
                box.innerHTML = '';
            } catch (err) {
                banner(err.message, true);
            }
        });
    }

    return { page, drawForm };
};
