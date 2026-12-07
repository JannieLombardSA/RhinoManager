'use strict';
/**
 * Check the language file against the code.
 *
 * Fails when the code uses a key the language file does not have, or when the language file
 * has a key nothing uses. Keys built at run time (such as "status." + status) are listed in
 * BUILT_KEYS with every value they can take.
 *
 * Usage: node tools/check-text.js
 *
 * @module check-text
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LANG_FILE = path.join(ROOT, 'app', 'lang', 'en-GB.json');
const SERVER_FILES = [
    'db.js',
    'er.js',
    'check.js',
    'codes.js',
    'erlist.js',
    'sightings.js',
    'register.js',
    'core.js',
    'seed.js',
    'cli.js',
    'server.js',
    'setupweb.js',
    'shortcuts.js',
    'launch.js',
    'boundary.js',
    'ercheck.js',
    'integrity.js',
    'settings.js',
    'spatial.js',
    'help.js',
    'erform.js',
    'offline.js',
    'stats.js',
    'sheet.js',
    'import.js',
    'fieldwork.js',
    'quality.js',
    'notch.js',
    'update.js',
    'apply-update.js',
    'zip.js',
    'text.js',
    'alerts.js',
    'ears.js',
    'deliver.js',
    'jobs.js',
    'signins.js',
    'reach.js',
    'support.js',
    'printouts.js',
    'places.js',
    'erplaces.js'
];
const PAGE_FILES = [
    'public/app.js',
    'public/index.html',
    'public/setup.js',
    'public/setup.html',
    'public/boundary-view.js',
    'public/map-page.js',
    'public/help-page.js',
    'public/stats-page.js',
    'public/form-page.js',
    'public/fieldwork-page.js',
    'public/quality-page.js',
    'public/alerts-page.js',
    'public/ears-page.js',
    'public/period-filter.js',
    'public/signins-page.js',
    'public/database-page.js',
    'public/reach-card.js',
    'public/support.js',
    'public/shell.js',
    'public/family-page.js',
    'public/print-page.js',
    'public/places-page.js'
];
const SERVER_KEY =
    /['"]((?:err|warn|info|label|field|review|report|status|cli|setup|boundary|progress|check|spatial|settings|integrity|update|import|erform|alert|deliver|job|signins|reach|offline|support|place)(?:\.[A-Za-z_]+)+)['"]/g;
const PAGE_KEY = /['"]([a-z]+[A-Za-z]*(?:\.[A-Za-z_]+)+)['"]/g;
const PAGE_ATTR = /data-t(?:-placeholder|-title)?="([^"]+)"/g;
/** The settings a superuser may change. */
const SETTINGS = [
    'RESERVE_NAME',
    'TZ_OFFSET_HOURS',
    'LANGUAGE',
    'RHINO_BACKUP_FOLDER',
    'RHINO_BACKUP_HOUR',
    'RHINO_BACKUP_KEEP',
    'RHINO_SYNC_MINUTES',
    'SESSION_IDLE_MINUTES',
    'RHINO_SIGHTING_TYPES',
    'RHINO_MORTALITY_EVENT_TYPE',
    'RHINO_ER_CHOICE_FIELD',
    'NOTCH_FROM_CLASS',
    'DEHORN_FROM_CLASS',
    'DEHORN_INTERVAL_MONTHS',
    'NOTCH_PATTERN',
    'CALF_CODE_PATTERN',
    'RHINO_MAX_KMH',
    'UPDATE_URL',
    'RHINO_ONBEHALF_ACCOUNTS',
    'RHINO_PRESENT_LABEL',
    'RHINO_PLUGIN_BREPP',
    'ER_LIST_WITH_CHANGES',
    'OFFLINE_DAYS',
    'EMBED_ORIGINS',
    'EAR_SIDES'
];
/** Settings kept by Rhino Manager itself (the phones card), not shown on the Settings page. */
const KEPT_SETTINGS = ['REACH', 'PHONE_ADDRESS'];
/** The kinds of alert rule (see app/alerts.js). */
const ALERT_KINDS = [
    'not_seen',
    'seen_again',
    'mortality',
    'removal',
    'calf',
    'condition',
    'review_new',
    'review_backlog',
    'notch_due',
    'dehorn_due',
    'ear_check',
    'sync_stale',
    'backup_old',
    'log_broken'
];
/** The questions on the Help page are numbered from 1 with no gaps (see help-page.js). */
const FAQ = Array.from(
    Object.keys(JSON.parse(fs.readFileSync(LANG_FILE, 'utf8'))).filter(k =>
        k.startsWith('ui.faq.q.')
    ),
    (k, i) => String(i + 1)
);
/** Families of keys whose last part is chosen at run time. */
const BUILT_KEYS = {
    'ui.family.col.': ['0', '1', '2', '3', 'more'],
    'ui.family.gen': ['1'],
    'ui.family.f.': ['class', 'born', 'mother', 'status', 'lastSeen'],
    'ui.nav.': [
        'overview',
        'animals',
        'family',
        'sightings',
        'review',
        'fieldwork',
        'map',
        'stats',
        'log',
        'help'
    ],
    'status.': ['alive', 'dead', 'presumed_dead', 'removed'],
    'ui.status.': ['alive', 'dead', 'presumed_dead', 'removed'],
    'ui.sex.': ['M', 'F', 'U'],
    'ui.class.': ['A', 'B', 'C', 'D', 'E', 'F'],
    'ui.cause.': [
        'pending',
        'natural',
        'poaching',
        'fighting',
        'disease',
        'accident',
        'management',
        'unknown'
    ],
    'ui.precision.': ['day', 'month', 'year', 'estimate'],
    'ui.origin.': ['born', 'introduced', 'unknown'],
    'ui.codeKind.': ['notch', 'calf', 'legacy'],
    'ui.removal.': ['translocation', 'sale', 'return', 'other'],
    'ui.dnaKind.': ['blood', 'tissue', 'hair', 'horn', 'dung', 'other'],
    'place.dir.': [
        'north',
        'north_east',
        'east',
        'south_east',
        'south',
        'south_west',
        'west',
        'north_west'
    ],
    'place.dirList.': [
        'at',
        'north',
        'north_east',
        'east',
        'south_east',
        'south',
        'south_west',
        'west',
        'north_west'
    ],
    'ui.place.dir.': [
        'north',
        'north_east',
        'east',
        'south_east',
        'south',
        'south_west',
        'west',
        'north_west'
    ],
    'ui.places.er.op.': ['add', 'set', 'off'],
    'ui.po.kind.': ['identikits', 'notch_sheet', 'population'],
    'ui.po.ears.': ['drawing', 'number', 'none'],
    'ui.plan.': ['add', 'set', 'off'],
    'ui.er.why.': ['add', 'set', 'off'],
    'ui.er.will.': ['add', 'set', 'off'],
    'ui.er.what.': ['reads', 'list', 'form', 'asks', 'never'],
    'ui.er.effect.list.': [
        'add',
        'notch',
        'change_code',
        'mortality',
        'removal',
        'reinstate',
        'delete'
    ],
    'ui.search.group.': ['rhinos', 'sightings', 'mortalities', 'review', 'log'],
    'ui.search.why.': ['oldCode', 'nameClose', 'mother'],
    'field.': ['from', 'to'],
    'settings.err.': SETTINGS.concat(KEPT_SETTINGS),
    'ui.settings.earSides.': ['rhino', 'viewer'],
    'ui.settings.f.': SETTINGS,
    'ui.settings.h.': SETTINGS,
    'ui.integrity.level.': ['error', 'check'],
    'ui.map.mode.': ['points', 'heat', 'range', 'association', 'use'],
    'ui.map.method.': ['points', 'heat', 'range', 'association', 'use'],
    'ui.map.opt.': ['smoothing', 'cell'],
    'ui.map.optHelp.': ['smoothing', 'cell'],
    'ui.map.warn.': ['tooFew', 'fewLocations'],
    'ui.map.col.': [
        'rhino',
        'n',
        'mcp100',
        'mcp95',
        'kde95',
        'kde50',
        'h',
        'a',
        'b',
        'ba',
        'together',
        'apart',
        'onlyA',
        'onlyB',
        'sri'
    ],
    'ui.tour.': [
        'welcome',
        'printouts',
        'places',
        'sidebar',
        'status',
        'phones',
        'support',
        'import',
        'stats',
        'light',
        'bell',
        'jobs',
        'ears',
        'alerts',
        'figures',
        'search',
        'animals',
        'family',
        'fieldwork',
        'sightings',
        'map',
        'review',
        'bulk',
        'quality',
        'log',
        'erlist',
        'settings',
        'help'
    ].flatMap(name => [name + '.title', name + '.text']),
    'ui.stats.kind.': [
        'no_rhino',
        'position',
        'time',
        'observer',
        'code',
        'twice',
        'condition',
        'movement',
        'place',
        'other'
    ],
    'ui.brepp.story.': ['one', 'two', 'three', 'four'],
    'ui.import.field.': [
        'name',
        'sex',
        'dob',
        'mother',
        'code',
        'status',
        'death_date',
        'death_cause',
        'origin',
        'notes',
        'presumed',
        'in_population',
        'dob_accuracy',
        'dob_recorded',
        'species'
    ],
    'import.group.': [
        'oldId',
        'ownId',
        'noId',
        'calfIdTaken',
        'motherOutside',
        'deathFromNotes',
        'deadFromNotes',
        'noDeathDate',
        'orphan',
        'notchMisfit',
        'dobFromRecorded'
    ],
    'ui.import.dob.': ['day', 'month', 'year', 'estimate', 'none'],
    'ui.species.': ['white', 'black'],
    'ui.period.': ['d7', 'd30', 'd90', 'm12', 'year', 'all'],
    'ui.weekday.': ['1', '2', '3', '4', '5', '6', '7'],
    'alert.kind.': ALERT_KINDS,
    'ui.alerts.kind.': ALERT_KINDS,
    'ui.alerts.kindHelp.': ALERT_KINDS,
    'alert.severity.': ['info', 'warning', 'critical'],
    'ui.alerts.severity.': ['info', 'warning', 'critical'],
    'alert.cause.': [
        'pending',
        'natural',
        'poaching',
        'fighting',
        'disease',
        'accident',
        'management',
        'unknown'
    ],
    'alert.found.ear.': ['differs', 'photo', 'undrawn'],
    'ui.alerts.tab.': ['history', 'rules', 'teams', 'people', 'delivery'],
    'ui.alerts.channel.': ['app', 'email', 'whatsapp', 'telegram'],
    'ui.alerts.provider.': ['off', 'gmail', 'm365', 'outlook', 'other'],
    'ui.alerts.chatKind.': ['private', 'group', 'supergroup', 'channel'],
    'ui.alerts.steps.gmail.': ['1', '2', '3', '4', '5'],
    'ui.alerts.steps.m365.': ['1', '2', '3'],
    'ui.alerts.steps.other.': ['1', '2', '3'],
    'ui.alerts.steps.telegram.': ['1', '2', '3', '4'],
    'ui.alerts.steps.whatsapp.': ['1', '2', '3', '4', '5', '6', '7'],
    'support.kind.': ['problem', 'concern', 'idea'],
    'ui.support.kind.': ['problem', 'concern', 'idea'],
    'ui.faq.q.': FAQ,
    'ui.faq.a.': FAQ,
    'ui.alerts.param.': ['days', 'score', 'kinds', 'count', 'months', 'hours'],
    'ui.alerts.paramHelp.': ['days', 'score', 'kinds', 'count', 'months', 'hours'],
    'ui.ears.tool.': ['select', 'notch', 'hole', 'tear', 'free'],
    'ui.ears.toolTip.': ['select', 'notch', 'hole', 'tear', 'free'],
    'ui.ears.misfit.': ['pattern', 'number', 'cut'],
    'ui.signins.tab.': ['online', 'log', 'people'],
    'ui.dbview.t.': require('../app/db.js').TABLES,
    'ui.dbview.group.': ['rhinos', 'fieldwork', 'sightings', 'alerts', 'people', 'system'],
    'ui.dbview.how.': ['table', 'row', 'column', 'key', 'link', 'kept', 'count'],
    'ui.dbview.kind.': ['integer', 'real', 'text', 'any'],
    'ui.signins.method.': ['password', 'pin', 'offline'],
    'ui.signins.endReason.': ['signout', 'idle', 'limit', 'refused', 'ended', 'restart'],
    'ui.ears.kind.': ['notch', 'hole', 'tear', 'free'],
    'ui.ears.side.': ['left', 'right', 'both', 'unknown', 'portrait'],
    'ui.ears.status.': ['fits', 'none', 'differs', 'photo'],
    'ui.ears.why.': ['differs', 'photo', 'undrawn'],
    'ui.stats.p.': ['rhinos', 'months', 'hours', 'observers', 'places', 'held'].map(
        name => name + 'Help'
    ),
    'ui.fieldwork.due.': ['now', 'soon', 'later', 'unknown'],
    'ui.notchPattern.': [
        'botswana',
        'botswana_tip',
        'botswana_2007',
        'botswana_south_africa',
        'botswana_tip_south_africa',
        'kruger_botswana',
        'kwazulu_natal_botswana',
        'eastern_cape_botswana',
        'kruger',
        'kwazulu_natal',
        'eastern_cape',
        'kenya',
        'namibia',
        'zimbabwe'
    ],
    'import.bad.': [
        'dob',
        'death',
        'sex',
        'noName',
        'dobFuture',
        'deathBeforeBirth',
        'ownMother',
        'motherMale',
        'nameTwice',
        'nameExists',
        'codeTwice',
        'codeExists'
    ],
    'erform.choice.rm_sighting_type.': ['visual', 'spoor', 'camera_trap', 'heard'],
    'erform.choice.rm_activity.': [
        'resting',
        'feeding',
        'moving',
        'drinking',
        'wallowing',
        'other'
    ],
    'erform.choice.rm_condition.': [
        'one',
        'onepointfive',
        'two',
        'twopointfive',
        'three',
        'threepointfive',
        'four',
        'fourpointfive',
        'five'
    ],
    'ui.erform.f.': ['place', 'activity', 'body_condition'],
    'ui.setup.zone.': ['0', '1', '2', '3', '4'],
    'ui.setup.language.': ['en-GB']
};
/**
 * Strings in the code that look like keys but are not: file names, CSS selectors, the
 * blank table header and the example in the page's own comment.
 */
const NOT_KEYS = [
    'settings.json',
    'logo.png',
    'emblem.png',
    'ear-head.png',
    'favicon.png',
    'boundary-view.js',
    'map-page.js',
    'help-page.js',
    'stats-page.js',
    'form-page.js',
    'ops-room.example.net',
    'rhinos.rhino_id',
    'choices.json',
    't.csv',
    'rhino-manager.seen',
    'release.json',
    'server.js',
    'launch.js',
    'core.js',
    'zip.js',
    'update.js',
    'help.js',
    'ready.json',
    'applied.json',
    'failed.json',
    'image/png',
    'rhino-skin.jpg',
    'app.js',
    'app.css',
    'icon.svg',
    'tr.click',
    'table.blank',
    'key',
    'setup.js',
    'setup.html',
    'manifest.webmanifest',
    'sw.js',
    'support.js',
    'shell.js',
    'td.code',
    'family-page.js',
    'print-page.js',
    'places-page.js',
    'smtp.gmail.com',
    'alerts.steps.gmail',
    'alerts.steps.other',
    'alerts.steps.telegram',
    'alerts.steps.whatsapp'
];

/**
 * Every match of a pattern's first group in a text.
 *
 * @param {string} text The text.
 * @param {RegExp} pattern A global pattern with one group.
 * @returns {string[]} The matches.
 */
function matches(text, pattern) {
    return Array.from(text.matchAll(pattern), m => m[1]);
}

/**
 * Run the check.
 *
 * @returns {number} 0 when everything matches, 1 otherwise.
 */
function main() {
    const have = new Set(Object.keys(JSON.parse(fs.readFileSync(LANG_FILE, 'utf8'))));
    const used = new Set();
    SERVER_FILES.forEach(f => {
        matches(fs.readFileSync(path.join(ROOT, 'app', f), 'utf8'), SERVER_KEY)
            .filter(k => NOT_KEYS.indexOf(k) < 0)
            .forEach(k => used.add(k));
    });
    PAGE_FILES.forEach(f => {
        const text = fs.readFileSync(path.join(ROOT, 'app', f), 'utf8');
        matches(text, PAGE_KEY)
            .concat(matches(text, PAGE_ATTR))
            .filter(k => NOT_KEYS.indexOf(k) < 0)
            .forEach(k => used.add('ui.' + k));
    });
    Object.keys(BUILT_KEYS).forEach(prefix =>
        BUILT_KEYS[prefix].forEach(v => used.add(prefix + v))
    );
    const missing = Array.from(used)
        .filter(k => !have.has(k))
        .sort();
    const unused = Array.from(have)
        .filter(k => !used.has(k))
        .sort();
    missing.forEach(k => process.stdout.write('missing from the language file: ' + k + '\n'));
    unused.forEach(k => process.stdout.write('not used anywhere: ' + k + '\n'));
    process.stdout.write(
        have.size + ' keys, ' + missing.length + ' missing, ' + unused.length + ' unused\n'
    );
    return missing.length + unused.length === 0 ? 0 : 1;
}

process.exitCode = main();
