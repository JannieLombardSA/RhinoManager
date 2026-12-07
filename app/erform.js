'use strict';
/**
 * Rhino Manager: the standard rhino sighting form, and creating it in EarthRanger.
 *
 * One definition of the form is kept here. It is what EarthRanger is given when a superuser
 * creates the form there, and what the pages draw as the preview, so the two cannot differ.
 * The form mirrors the register's tables: one report is one sighting, and its repeating
 * "rhino" block is one row per rhino in that sighting, each picked from the register's ID
 * list and never typed.
 *
 * Creating is only ever adding. A new form and new choice lists are made beside whatever
 * exists; an existing form, list or report is never changed, and when a form of the same
 * name already exists the request is refused. The form is created switched off, so it can
 * be looked at in EarthRanger before field staff see it.
 *
 * The definition follows EarthRanger's form format ("json" for the fields, "ui" for the
 * layout) as read from forms made in EarthRanger's own form editor.
 *
 * @module erform
 */
const { cfg, erFor, db } = require('./context.js');
const { need, str, bool } = require('./check.js');
const text = require('./text.js');
const { erValue } = require('./codes.js');
const places = require('./places.js');
const crypto = require('crypto');

const FORM_VALUE = 'rm_rhino_sighting';
const SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';
const CHOICES_REF = '/api/v2.0/schemas/choices.json?field=';
/** The choice lists the form needs, with their values in order. */
const LISTS = {
    rm_sighting_type: ['visual', 'spoor', 'camera_trap', 'heard'],
    rm_activity: ['resting', 'feeding', 'moving', 'drinking', 'wallowing', 'other'],
    rm_condition: [
        'one',
        'onepointfive',
        'two',
        'twopointfive',
        'three',
        'threepointfive',
        'four',
        'fourpointfive',
        'five'
    ]
};
/** Fields a reserve may leave off the form; the others are what the register depends on. */
const OPTIONAL = ['place', 'activity', 'body_condition'];

/**
 * The choices a superuser made for the form, with the standard ones where none were given.
 *
 * @param {Object} [body] display, category, and a true/false per optional field.
 * @returns {Object} The options.
 */
function optionsFrom(body) {
    const given = body || {};
    const options = {
        display: str(given.display, 60) || text.t('erform.name'),
        category: str(given.category, 60) || ''
    };
    OPTIONAL.forEach(field => {
        options[field] = given[field] === undefined ? true : bool(given[field]);
    });
    return options;
}

/**
 * A dropdown field that takes its choices from a choice list.
 *
 * @param {string} title The field's label.
 * @param {string} list The choice list.
 * @returns {Object} The field's part of "json".
 */
function choiceField(title, list) {
    return {
        deprecated: false,
        title,
        description: '',
        anyOf: [{ $ref: CHOICES_REF + list }],
        type: 'string'
    };
}

/**
 * The layout part of a field.
 *
 * @param {string} parent The section or collection the field is in.
 * @param {boolean} isChoice True for a dropdown, false for text.
 * @returns {Object} The field's part of "ui".
 */
function fieldLayout(parent, isChoice) {
    return {
        conditionalDependents: [],
        parent,
        type: isChoice ? 'CHOICE_LIST' : 'TEXT',
        inputType: isChoice ? 'DROPDOWN' : 'LONG_TEXT',
        placeholder: ''
    };
}

/**
 * The form's definition in EarthRanger's format.
 *
 * @param {Object} options From optionsFrom().
 * @returns {{json: Object, ui: Object}} The definition.
 */
function definition(options) {
    const idList = cfg('RHINO_ER_CHOICE_FIELD');
    const top = {
        sighting_type: choiceField(text.t('erform.f.sighting_type'), 'rm_sighting_type')
    };
    const layout = { sighting_type: fieldLayout('section-1', true) };
    if (options.activity) {
        top.activity = choiceField(text.t('erform.f.activity'), 'rm_activity');
        layout.activity = fieldLayout('section-1', true);
    }
    if (options.place) {
        // a landmark and a direction from it, both picked; "other" with the place typed
        top.place_landmark = choiceField(text.t('erform.f.place_landmark'), places.LIST.LANDMARK);
        layout.place_landmark = fieldLayout('section-1', true);
        top.place_direction = choiceField(
            text.t('erform.f.place_direction'),
            places.LIST.DIRECTION
        );
        layout.place_direction = fieldLayout('section-1', true);
        top.place_other = {
            deprecated: false,
            title: text.t('erform.f.place_other'),
            default: '',
            description: text.t('erform.f.place_otherHelp'),
            type: 'string'
        };
        layout.place_other = Object.assign(fieldLayout('section-1', false), {
            inputType: 'SHORT_TEXT'
        });
    }
    const item = { rhino_id: choiceField(text.t('erform.f.rhino_id'), idList) };
    layout['rhinos.rhino_id'] = fieldLayout('rhinos', true);
    if (options.body_condition) {
        item.body_condition = choiceField(text.t('erform.f.body_condition'), 'rm_condition');
        layout['rhinos.body_condition'] = fieldLayout('rhinos', true);
    }
    top.rhinos = {
        deprecated: false,
        title: text.t('erform.f.rhinos'),
        description: text.t('erform.f.rhinosHelp'),
        items: {
            properties: item,
            required: ['rhino_id'],
            type: 'object',
            unevaluatedProperties: false
        },
        minItems: 1,
        type: 'array',
        unevaluatedItems: false
    };
    layout.rhinos = {
        conditionalDependents: [],
        parent: 'section-2',
        type: 'COLLECTION',
        buttonText: text.t('erform.addRhino'),
        columns: options.body_condition ? 2 : 1,
        itemIdentifier: '',
        itemName: text.t('erform.rhino'),
        leftColumn: ['rhinos.rhino_id'],
        rightColumn: options.body_condition ? ['rhinos.body_condition'] : []
    };
    const first = Object.keys(top).filter(name => name !== 'rhinos');
    const asFields = names => names.map(name => ({ name, type: 'field' }));
    return {
        json: {
            $schema: SCHEMA_DIALECT,
            properties: top,
            required: ['sighting_type', 'rhinos'],
            type: 'object',
            unevaluatedProperties: false
        },
        ui: {
            fields: layout,
            headers: {},
            order: ['section-1', 'section-2'],
            sections: {
                'section-1': {
                    columns: 2,
                    conditions: [],
                    isActive: true,
                    label: text.t('erform.s.sighting'),
                    leftColumn: asFields(first.filter((name, i) => i % 2 === 0)),
                    rightColumn: asFields(first.filter((name, i) => i % 2 === 1))
                },
                'section-2': {
                    columns: 1,
                    conditions: [],
                    isActive: true,
                    label: text.t('erform.s.rhinos'),
                    leftColumn: asFields(['rhinos']),
                    rightColumn: []
                }
            }
        }
    };
}

/**
 * The choices each list of the form offers, as shown to the person: the standard lists
 * with their words, and the rhino IDs from the register.
 *
 * @returns {Object<string, Array<{value: string, display: string}>>} Choices per list.
 */
function choicesShown() {
    const lists = {};
    Object.keys(LISTS).forEach(list => {
        lists[list] = LISTS[list].map(value => ({
            value,
            display: text.t('erform.choice.' + list + '.' + value)
        }));
    });
    Object.assign(lists, places.wantedLists());
    lists[cfg('RHINO_ER_CHOICE_FIELD')] = db()
        .all(
            'SELECT c.code, r.name FROM rhino_code c JOIN rhino r ON r.id = c.rhino_id ' +
                "WHERE c.valid_to IS NULL AND r.status = 'alive' ORDER BY c.code"
        )
        .map(row => ({ value: erValue(row.code), display: row.code + ' ' + row.name }));
    return lists;
}

/**
 * The choices the form needs that EarthRanger does not have yet.
 *
 * @param {import('./er.js').ER} er The connection.
 * @param {Object} options From optionsFrom().
 * @returns {Promise<Array<{list: string, value: string, display: string}>>} The choices.
 */
async function missingChoices(er, options) {
    const wanted = {};
    Object.keys(LISTS).forEach(list => {
        wanted[list] = LISTS[list].map(value => ({
            value,
            display: text.t('erform.choice.' + list + '.' + value)
        }));
    });
    if (options.place) {
        Object.assign(wanted, places.wantedLists());
    }
    const missing = [];
    for (const list of Object.keys(wanted)) {
        const have = (await er.choices(list)).map(choice => choice.value);
        wanted[list]
            .filter(choice => have.indexOf(choice.value) < 0)
            .forEach(choice =>
                missing.push({ list, value: choice.value, display: choice.display })
            );
    }
    return missing;
}

/**
 * What creating the form would add to EarthRanger, without adding anything.
 *
 * @param {{tok: string}} who The signed-in person.
 * @param {Object} [body] The options chosen.
 * @returns {Promise<Object>} The definition, the choices, the categories to choose from,
 *     what is missing in EarthRanger, and what stands in the way.
 */
async function plan(who, body) {
    const er = erFor(who);
    const options = optionsFrom(body);
    const types = await er.eventTypes();
    const categories = await er.categories();
    const missing = await missingChoices(er, options);
    const idList = cfg('RHINO_ER_CHOICE_FIELD');
    const ids = await er.choices(idList);
    const blocks = [];
    if (types.some(type => type.value === FORM_VALUE)) {
        blocks.push(text.t('erform.block.exists', { value: FORM_VALUE }));
    }
    if (ids.length === 0) {
        blocks.push(text.t('erform.block.noIds', { list: idList }));
    }
    if (!categories.some(category => category.value === options.category)) {
        blocks.push(text.t('erform.block.category'));
    }
    return {
        value: FORM_VALUE,
        options,
        optional: OPTIONAL,
        definition: definition(options),
        choices: choicesShown(),
        categories: categories.map(c => ({ value: c.value, display: c.display || c.value })),
        new_choices: missing,
        id_list: idList,
        ids_in_er: ids.length,
        blocks
    };
}

/**
 * Create the form in EarthRanger: the missing choices first, then the form, switched off.
 * Refused when anything stands in the way; nothing that exists is changed.
 *
 * @param {{user: string, tok: string}} who The superuser.
 * @param {Object} body The options chosen, and confirm: true.
 * @returns {Promise<{data: Object}>} What was created.
 */
async function create(who, body) {
    need(body && body.confirm === true, 'erform.err.confirm');
    const planned = await plan(who, body);
    need(planned.blocks.length === 0, 'erform.err.blocked', { why: planned.blocks.join(' ') });
    const er = erFor(who);
    for (const choice of planned.new_choices) {
        await er.addChoice({ field: choice.list, value: choice.value, display: choice.display });
    }
    const made = await er.createEventType({
        value: FORM_VALUE,
        display: planned.options.display,
        category: planned.options.category,
        geometry_type: 'Point',
        default_priority: 0,
        is_active: false,
        schema: JSON.stringify(planned.definition, null, 2)
    });
    const result = {
        value: FORM_VALUE,
        display: planned.options.display,
        category: planned.options.category,
        choices_added: planned.new_choices.length,
        er_id: (made && made.id) || null
    };
    db().tx(() => {
        db().audit({
            who,
            action: 'create the sighting form in EarthRanger',
            entity: 'er_form',
            after: result
        });
    });
    return { data: result };
}

/**
 * The names of a definition's fields, top level and inside the rhino block.
 *
 * @param {Object} def A definition ({json, ui}).
 * @returns {string[]} Field names.
 */
function fieldNames(def) {
    const props = (def && def.json && def.json.properties) || {};
    const names = Object.keys(props);
    const items = props.rhinos && props.rhinos.items ? props.rhinos.items.properties || {} : {};
    return names.concat(Object.keys(items).map(name => 'rhinos.' + name));
}

/**
 * What updating the form in EarthRanger would change, without changing anything. Refused
 * once a report has been made on the form: from then on its fields stay as they are.
 *
 * @param {{tok: string}} who The signed-in person.
 * @param {Object} [body] The options chosen.
 * @returns {Promise<Object>} Fields added and removed, choices to add, what stands in the
 *     way, and a token that confirms exactly this change.
 */
async function updatePlan(who, body) {
    const er = erFor(who);
    const options = optionsFrom(body);
    const blocks = [];
    let current = null;
    try {
        current = await er.eventType(FORM_VALUE);
    } catch {
        current = null;
    }
    if (!current) {
        blocks.push(text.t('erform.block.noForm'));
    } else if (current.has_events_assigned) {
        blocks.push(text.t('erform.block.hasReports'));
    }
    let schema = {};
    try {
        schema = current ? JSON.parse(current.schema || '{}') : {};
    } catch {
        schema = {};
    }
    const next = definition(options);
    const before = fieldNames(schema);
    const after = fieldNames(next);
    const added = after.filter(name => before.indexOf(name) < 0);
    const removed = before.filter(name => after.indexOf(name) < 0);
    const same = JSON.stringify(schema) === JSON.stringify(next);
    const missing = await missingChoices(er, options);
    const token = crypto
        .createHash('sha256')
        .update(JSON.stringify([next, missing]))
        .digest('hex')
        .slice(0, 12);
    return {
        value: FORM_VALUE,
        options,
        added,
        removed,
        same,
        new_choices: missing,
        blocks,
        confirm: token,
        definition: next
    };
}

/**
 * Update the form in EarthRanger: the missing choices first, then the form's definition.
 * Only while no report has been made on it, and only with the token of the plan shown.
 *
 * @param {{user: string, tok: string}} who The superuser.
 * @param {Object} body The options chosen, and confirm: the plan's token.
 * @returns {Promise<{data: Object}>} What was changed.
 */
async function update(who, body) {
    const planned = await updatePlan(who, body);
    need(planned.blocks.length === 0, 'erform.err.blocked', { why: planned.blocks.join(' ') });
    need(body && body.confirm === planned.confirm, 'err.planChanged');
    const er = erFor(who);
    for (const choice of planned.new_choices) {
        await er.addChoice({ field: choice.list, value: choice.value, display: choice.display });
    }
    await er.updateEventType(FORM_VALUE, {
        schema: JSON.stringify(planned.definition, null, 2)
    });
    const result = {
        value: FORM_VALUE,
        added: planned.added,
        removed: planned.removed,
        choices_added: planned.new_choices.length
    };
    db().tx(() => {
        db().audit({
            who,
            action: 'update the sighting form in EarthRanger',
            entity: 'er_form',
            after: result
        });
    });
    return { data: result };
}

module.exports = {
    plan,
    create,
    updatePlan,
    update,
    definition,
    optionsFrom,
    FORM_VALUE,
    LISTS
};
