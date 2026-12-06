'use strict';
/**
 * Rhino Manager: alerts for the team.
 *
 * A superuser sets up rules ("tell us when a rhino has not been seen for 14 days"). Rhino
 * Manager checks the rules after every fetch of sightings, after every change to the
 * register and every ten minutes. Each new finding becomes an alert: it is shown under the
 * bell in the header to everyone who may view rhino records, and is sent by email and
 * WhatsApp to the people the rule names, outside the rule's quiet hours.
 *
 * Alerts that leave the reserve (email, WhatsApp) carry no positions and, unless a rule
 * says otherwise, no place names: a message on a lost phone must not lead anyone to a rhino.
 *
 * Every change to the rules, the people and the delivery settings is written to the change
 * log. Passwords and tokens for delivery are kept in the encrypted register and are never
 * shown again once saved.
 *
 * @module alerts
 */
const { cfg, db, log } = require('./context.js');
const { need, str, oneOf, plain, isMissing, Refuse } = require('./check.js');
const { nowText, ageClass } = require('./db.js');
const { t } = require('./text.js');
const fieldwork = require('./fieldwork.js');
const deliver = require('./deliver.js');
const jobs = require('./jobs.js');
const signins = require('./signins.js');

const SEVERITIES = ['info', 'warning', 'critical'];
const CHANNELS = ['app', 'email', 'whatsapp', 'telegram'];
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
/** At most this many new alerts per rule in one check, so a first check cannot flood. */
const MAX_PER_CHECK = 60;
/** At most this many alerts are kept; older ones are removed, oldest first. */
const MAX_KEPT = 5000;
const MAX_INBOX = 40;
const MAX_HISTORY = 2000;
const MAX_RULES = 100;
const MAX_RECIPIENTS = 200;
const MAX_NAME = 80;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const SECRET_KEYS = ['smtp_password', 'graph_secret', 'whatsapp_token', 'telegram_token'];
const DELIVERY_META = 'alert_delivery';
const SECRET_META = 'alert_secret.';
/** A check waits this long after a change, so several changes are checked once. */
const CHECK_DELAY_MS = 3000;
const AGE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F'];
const SEXES = ['M', 'F', 'U'];

/**
 * The kinds of rule, each with its settings and what they may be. A setting has a default,
 * and either a number range or a list of choices.
 */
const KINDS = {
    not_seen: {
        rhinoScope: true,
        params: { days: { def: 14, min: 1, max: 365 } }
    },
    seen_again: {
        rhinoScope: true,
        params: { days: { def: 30, min: 2, max: 730 } }
    },
    mortality: { rhinoScope: true, params: {} },
    removal: { rhinoScope: true, params: {} },
    calf: { params: {} },
    condition: {
        rhinoScope: true,
        params: { score: { def: 2.5, min: 1, max: 5, step: 0.5 } }
    },
    review_new: {
        params: {
            kinds: {
                def: [],
                many: [
                    'no_rhino',
                    'position',
                    'time',
                    'observer',
                    'code',
                    'twice',
                    'condition',
                    'movement'
                ]
            }
        }
    },
    review_backlog: { params: { count: { def: 50, min: 1, max: 10000 } } },
    notch_due: { params: {} },
    dehorn_due: { params: { months: { def: 0, min: 0, max: 60 } } },
    ear_check: { rhinoScope: true, params: {} },
    sync_stale: { params: { hours: { def: 12, min: 1, max: 720 } } },
    backup_old: { params: { days: { def: 2, min: 1, max: 60 } } },
    log_broken: { params: {} }
};

let checkTimer = null;
let checking = false;

/* ---------- reading and writing settings ---------- */

/**
 * The delivery settings, without secrets.
 *
 * @returns {Object} email, whatsapp, places (whether place names go out), link.
 */
function delivery() {
    let kept = {};
    try {
        kept = JSON.parse(db().meta(DELIVERY_META) || '{}');
    } catch (err) {
        log().warn('alert delivery settings could not be read', err.message);
    }
    return {
        email: Object.assign(
            {
                method: 'off',
                host: '',
                port: 587,
                security: 'starttls',
                user: '',
                from: '',
                fromName: 'Rhino Manager',
                tenant: '',
                client_id: '',
                sender: ''
            },
            kept.email || {}
        ),
        whatsapp: Object.assign(
            {
                method: 'off',
                phone_id: '',
                api_version: 'v26.0',
                mode: 'template',
                template: 'rhino_alert',
                language: 'en'
            },
            kept.whatsapp || {}
        ),
        telegram: Object.assign({ method: 'off', bot: '' }, kept.telegram || {}),
        places: kept.places === true,
        link: kept.link || ''
    };
}

/**
 * The secrets for delivery.
 *
 * @returns {Object<string, string>} By name; empty when not set.
 */
function secrets() {
    const out = {};
    SECRET_KEYS.forEach(key => {
        out[key] = db().meta(SECRET_META + key) || '';
    });
    return out;
}

/**
 * A rule row as the pages see it.
 *
 * @param {Object} row From alert_rule.
 * @returns {Object} The rule with its lists read.
 */
function ruleOut(row) {
    const out = plain(row);
    ['params', 'channels', 'recipients', 'days', 'audience', 'recipient_teams'].forEach(key => {
        try {
            out[key] = JSON.parse(row[key] || 'null');
        } catch {
            out[key] = null;
        }
    });
    out.active = row.active === 1;
    out.quiet_critical = row.quiet_critical === 1;
    return out;
}

/**
 * Everything the set-up page shows: the rules, the people, the delivery settings (with
 * whether each secret is set, never the secret) and the kinds of rule.
 *
 * @returns {Object} The settings.
 */
function config() {
    const kept = secrets();
    const set = {};
    SECRET_KEYS.forEach(key => {
        set[key] = kept[key] !== '';
    });
    return {
        rules: db().all('SELECT * FROM alert_rule ORDER BY name').map(ruleOut),
        recipients: db().all('SELECT * FROM alert_recipient ORDER BY name').map(plain),
        teams: signins.teams(),
        people: signins.people(),
        delivery: delivery(),
        secrets_set: set,
        kinds: Object.keys(KINDS).map(kind => ({
            kind,
            rhino_scope: KINDS[kind].rhinoScope === true,
            params: KINDS[kind].params
        }))
    };
}

/**
 * One setting of a rule, checked.
 *
 * @param {Object} spec Its spec from KINDS.
 * @param {*} value What was sent.
 * @returns {*} The value to keep.
 */
function paramValue(spec, value) {
    if (spec.many) {
        const list = Array.isArray(value) ? value : [];
        return list.filter(item => spec.many.indexOf(item) >= 0);
    }
    if (isMissing(value) || value === '') {
        return spec.def;
    }
    const n = Number(value);
    need(isFinite(n) && n >= spec.min && n <= spec.max, 'err.alertParam', {
        min: spec.min,
        max: spec.max
    });
    return n;
}

/**
 * Which rhinos a rule is about, checked.
 *
 * @param {Object} scope What was sent: rhinos (ids), sexes, classes.
 * @returns {{rhinos: number[], sexes: string[], classes: string[]}} The scope.
 */
function scopeValue(scope) {
    const given = scope || {};
    const ids = (Array.isArray(given.rhinos) ? given.rhinos : [])
        .map(Number)
        .filter(id => Number.isInteger(id) && id > 0);
    return {
        rhinos: Array.from(new Set(ids)),
        sexes: (Array.isArray(given.sexes) ? given.sexes : []).filter(x => SEXES.indexOf(x) >= 0),
        classes: (Array.isArray(given.classes) ? given.classes : []).filter(
            x => AGE_CLASSES.indexOf(x) >= 0
        )
    };
}

/**
 * Team ids that exist, from what was sent.
 *
 * @param {*} given What was sent.
 * @returns {number[]} The teams.
 */
function teamIds(given) {
    const known = signins.teams().map(team => team.id);
    return Array.from(new Set((Array.isArray(given) ? given : []).map(Number))).filter(
        id => known.indexOf(id) >= 0
    );
}

/**
 * Who sees a rule's alerts in Rhino Manager, checked: teams and people who have signed in.
 *
 * @param {*} given {teams, people}.
 * @returns {{teams: number[], people: string[]}} The audience.
 */
function audienceValue(given) {
    const value = given || {};
    const known = new Set(signins.people().map(p => p.username));
    return {
        teams: teamIds(value.teams),
        people: Array.from(
            new Set(
                (Array.isArray(value.people) ? value.people : []).map(x => String(x).toLowerCase())
            )
        ).filter(x => known.has(x))
    };
}

/**
 * The rules whose alerts a person sees: every rule for a superuser; otherwise the rules
 * that name the person or one of their teams.
 *
 * @param {Object} c The caller: who (user) and me (superuser).
 * @returns {Set<number>|null} Rule ids, or null for all.
 */
function rulesSeenBy(c) {
    if (c.me && c.me.superuser) {
        return null;
    }
    const user = String(c.who.user || '').toLowerCase();
    const mine = signins.teamsOfUser(user);
    const out = new Set();
    db()
        .all('SELECT id, audience FROM alert_rule')
        .forEach(rule => {
            let audience = {};
            try {
                audience = JSON.parse(rule.audience || '{}');
            } catch {
                audience = {};
            }
            const byName = (audience.people || []).indexOf(user) >= 0;
            const byTeam = (audience.teams || []).some(id => mine.indexOf(id) >= 0);
            if (byName || byTeam) {
                out.add(rule.id);
            }
        });
    return out;
}

/**
 * SQL that keeps only the alerts of the rules a person sees.
 *
 * @param {Set<number>|null} rules From rulesSeenBy.
 * @param {string} column The rule id column.
 * @returns {string} A condition, or "1" for all.
 */
function onlyRules(rules, column) {
    if (rules === null) {
        return '1';
    }
    const ids = Array.from(rules).map(Number);
    return ids.length > 0 ? column + ' IN (' + ids.join(',') + ')' : '0';
}

/**
 * Add or change a rule.
 *
 * @param {Object} who The superuser.
 * @param {Object} body The rule: id (to change one), name, kind, params, scope, severity,
 *     channels, recipients, repeat_hours, quiet_from, quiet_to, quiet_critical, days, active.
 * @returns {{data: Object}} The rule.
 */
function saveRule(who, body) {
    const kind = oneOf(body.kind, Object.keys(KINDS), 'err.alertKind');
    const spec = KINDS[kind];
    const params = {};
    Object.keys(spec.params).forEach(key => {
        params[key] = paramValue(spec.params[key], (body.params || {})[key]);
    });
    if (spec.rhinoScope) {
        params.scope = scopeValue(body.params && body.params.scope);
    }
    const recipientIds = db()
        .all('SELECT id FROM alert_recipient')
        .map(row => row.id);
    const days = (Array.isArray(body.days) ? body.days : [1, 2, 3, 4, 5, 6, 7])
        .map(Number)
        .filter(day => day >= 1 && day <= 7);
    const quietFrom = str(body.quiet_from, 5);
    const quietTo = str(body.quiet_to, 5);
    need(
        (!quietFrom && !quietTo) || (TIME_PATTERN.test(quietFrom) && TIME_PATTERN.test(quietTo)),
        'err.alertQuiet'
    );
    const row = {
        name: str(body.name, MAX_NAME) || t('alert.kind.' + kind),
        kind,
        params: JSON.stringify(params),
        severity: oneOf(body.severity || 'warning', SEVERITIES, 'err.alertSeverity'),
        channels: JSON.stringify(
            Array.from(new Set(['app'].concat(body.channels || []))).filter(
                c => CHANNELS.indexOf(c) >= 0
            )
        ),
        recipients: JSON.stringify(
            (Array.isArray(body.recipients) ? body.recipients : [])
                .map(Number)
                .filter(id => recipientIds.indexOf(id) >= 0)
        ),
        repeat_hours: Math.max(0, Math.min(24 * 90, Math.round(Number(body.repeat_hours) || 0))),
        quiet_from: quietFrom || null,
        quiet_to: quietTo || null,
        quiet_critical: body.quiet_critical === false ? 0 : 1,
        days: JSON.stringify(days.length > 0 ? days : [1, 2, 3, 4, 5, 6, 7]),
        audience: JSON.stringify(audienceValue(body.audience)),
        recipient_teams: JSON.stringify(teamIds(body.recipient_teams)),
        active: body.active === false ? 0 : 1,
        updated_by: who.name || who.user,
        updated_at: nowText()
    };
    return db().tx(() => {
        let id = Number(body.id) || 0;
        const before = id ? db().get('SELECT * FROM alert_rule WHERE id = ?', id) : null;
        if (id) {
            need(before, 'err.alertNoRule');
            const cols = Object.keys(row);
            db().run(
                'UPDATE alert_rule SET ' + cols.map(c => c + ' = ?').join(', ') + ' WHERE id = ?',
                ...cols.map(c => row[c]),
                id
            );
        } else {
            need(
                db().get('SELECT COUNT(*) AS n FROM alert_rule').n < MAX_RULES,
                'err.alertTooMany'
            );
            row.created_by = row.updated_by;
            row.created_at = row.updated_at;
            const cols = Object.keys(row);
            id = Number(
                db().run(
                    'INSERT INTO alert_rule (' +
                        cols.join(',') +
                        ') VALUES (' +
                        cols.map(() => '?').join(',') +
                        ')',
                    ...cols.map(c => row[c])
                ).lastInsertRowid
            );
        }
        const after = db().get('SELECT * FROM alert_rule WHERE id = ?', id);
        db().audit({
            who,
            action: before ? 'alert rule changed' : 'alert rule added',
            entity: 'alert_rule',
            entityId: id,
            before: before ? plain(before) : null,
            after: plain(after)
        });
        soon();
        return { data: ruleOut(after) };
    });
}

/**
 * Remove a rule. Its alerts stay in the history.
 *
 * @param {Object} who The superuser.
 * @param {{id: number}} body The rule.
 * @returns {{data: {removed: number}}} Done.
 */
function removeRule(who, body) {
    const id = Number(body.id);
    const before = db().get('SELECT * FROM alert_rule WHERE id = ?', id);
    need(before, 'err.alertNoRule');
    return db().tx(() => {
        db().run('DELETE FROM alert_rule WHERE id = ?', id);
        db().audit({
            who,
            action: 'alert rule removed',
            entity: 'alert_rule',
            entityId: id,
            before: plain(before)
        });
        return { data: { removed: id } };
    });
}

/**
 * Add or change a person who receives alerts.
 *
 * @param {Object} who The superuser.
 * @param {Object} body id (to change one), name, email, whatsapp, active, note.
 * @returns {{data: Object}} The person.
 */
function saveRecipient(who, body) {
    const name = str(body.name, MAX_NAME);
    need(name, 'err.alertRecipientName');
    const email = str(body.email, 120);
    need(!email || deliver.isEmail(email), 'err.alertEmail');
    const phone = str(body.whatsapp, 30);
    need(!phone || deliver.phoneDigits(phone), 'err.alertPhone');
    const chat = str(body.telegram, 30);
    need(!chat || /^-?\d{3,20}$/.test(chat), 'err.alertTelegramChat');
    const row = {
        name,
        email: email || null,
        whatsapp: phone ? '+' + deliver.phoneDigits(phone) : null,
        telegram: chat || null,
        active: body.active === false ? 0 : 1,
        note: str(body.note, 200) || null,
        username: str(body.username, 80) ? String(body.username).toLowerCase() : null
    };
    return db().tx(() => {
        let id = Number(body.id) || 0;
        const before = id ? db().get('SELECT * FROM alert_recipient WHERE id = ?', id) : null;
        const cols = Object.keys(row);
        if (id) {
            need(before, 'err.alertNoRecipient');
            db().run(
                'UPDATE alert_recipient SET ' +
                    cols.map(c => c + ' = ?').join(', ') +
                    ' WHERE id = ?',
                ...cols.map(c => row[c]),
                id
            );
        } else {
            need(
                db().get('SELECT COUNT(*) AS n FROM alert_recipient').n < MAX_RECIPIENTS,
                'err.alertTooMany'
            );
            id = Number(
                db().run(
                    'INSERT INTO alert_recipient (' +
                        cols.join(',') +
                        ') VALUES (' +
                        cols.map(() => '?').join(',') +
                        ')',
                    ...cols.map(c => row[c])
                ).lastInsertRowid
            );
        }
        const after = db().get('SELECT * FROM alert_recipient WHERE id = ?', id);
        db().audit({
            who,
            action: before ? 'alert recipient changed' : 'alert recipient added',
            entity: 'alert_recipient',
            entityId: id,
            before: before ? plain(before) : null,
            after: plain(after)
        });
        return { data: plain(after) };
    });
}

/**
 * Remove a person from the alerts; the rules no longer name them.
 *
 * @param {Object} who The superuser.
 * @param {{id: number}} body The person.
 * @returns {{data: {removed: number}}} Done.
 */
function removeRecipient(who, body) {
    const id = Number(body.id);
    const before = db().get('SELECT * FROM alert_recipient WHERE id = ?', id);
    need(before, 'err.alertNoRecipient');
    return db().tx(() => {
        db().run('DELETE FROM alert_recipient WHERE id = ?', id);
        db()
            .all('SELECT id, recipients FROM alert_rule')
            .forEach(rule => {
                const left = JSON.parse(rule.recipients || '[]').filter(x => x !== id);
                db().run(
                    'UPDATE alert_rule SET recipients = ? WHERE id = ?',
                    JSON.stringify(left),
                    rule.id
                );
            });
        db().audit({
            who,
            action: 'alert recipient removed',
            entity: 'alert_recipient',
            entityId: id,
            before: plain(before)
        });
        return { data: { removed: id } };
    });
}

/**
 * Save the delivery settings. A secret is changed only when a new one is sent; sending
 * an empty secret keeps the old one, and clear_secrets lists those to remove.
 *
 * @param {Object} who The superuser.
 * @param {Object} body email, whatsapp, telegram, places, link, and the secrets.
 * @returns {{data: Object}} The settings as the page sees them.
 */
function saveDelivery(who, body) {
    const before = delivery();
    // a part left out of the request (email, WhatsApp or Telegram) stays as it was
    const email = body.email || before.email || {};
    const whatsapp = body.whatsapp || before.whatsapp || {};
    const telegram = body.telegram || before.telegram || {};
    const kept = {
        email: {
            provider: oneOf(
                email.provider || 'other',
                ['off', 'gmail', 'm365', 'other', 'outlook'],
                'err.alertMethod'
            ),
            method: oneOf(email.method || 'off', ['off', 'smtp', 'graph'], 'err.alertMethod'),
            host: str(email.host, 120) || '',
            port: Math.max(1, Math.min(65535, Number(email.port) || 587)),
            security: oneOf(
                email.security || 'starttls',
                ['starttls', 'tls', 'none'],
                'err.alertMethod'
            ),
            user: str(email.user, 120) || '',
            from: str(email.from, 120) || '',
            fromName: str(email.fromName, 80) || 'Rhino Manager',
            tenant: str(email.tenant, 80) || '',
            client_id: str(email.client_id, 80) || '',
            sender: str(email.sender, 120) || ''
        },
        whatsapp: {
            method: oneOf(whatsapp.method || 'off', ['off', 'cloud'], 'err.alertMethod'),
            phone_id: str(whatsapp.phone_id, 40) || '',
            api_version: /^v\d+\.\d+$/.test(whatsapp.api_version || '')
                ? whatsapp.api_version
                : 'v26.0',
            mode: oneOf(whatsapp.mode || 'template', ['template', 'text'], 'err.alertMethod'),
            template: str(whatsapp.template, 80) || 'rhino_alert',
            language: str(whatsapp.language, 10) || 'en'
        },
        telegram: {
            method: oneOf(telegram.method || 'off', ['off', 'bot'], 'err.alertMethod'),
            bot: str(telegram.bot, 80) || ''
        },
        places: body.places === true,
        link: str(body.link, 200) || ''
    };
    if (kept.email.method === 'smtp') {
        need(kept.email.host && deliver.isEmail(kept.email.from), 'err.alertSmtpNeeds');
    }
    if (kept.email.method === 'graph') {
        need(
            kept.email.tenant && kept.email.client_id && deliver.isEmail(kept.email.sender),
            'err.alertGraphNeeds'
        );
    }
    if (kept.whatsapp.method === 'cloud') {
        need(/^\d{5,30}$/.test(kept.whatsapp.phone_id), 'err.alertWhatsappNeeds');
    }
    if (kept.telegram.method === 'bot') {
        need(
            (typeof body.telegram_token === 'string' && body.telegram_token.trim()) ||
                secrets().telegram_token,
            'err.alertTelegramNoToken'
        );
    }
    need(!kept.link || /^https?:\/\//.test(kept.link), 'err.alertLink');
    const clear = Array.isArray(body.clear_secrets) ? body.clear_secrets : [];
    return db().tx(() => {
        db().setMeta(DELIVERY_META, JSON.stringify(kept));
        const changedSecrets = [];
        SECRET_KEYS.forEach(key => {
            const given = typeof body[key] === 'string' ? body[key].trim() : '';
            if (given) {
                db().setMeta(SECRET_META + key, given);
                changedSecrets.push(key);
            } else if (clear.indexOf(key) >= 0) {
                db().setMeta(SECRET_META + key, '');
                changedSecrets.push(key);
            }
        });
        db().audit({
            who,
            action: 'alert delivery changed',
            entity: 'alerts',
            before,
            // which secrets changed is logged; the secrets themselves never are
            after: Object.assign({}, kept, { secrets_changed: changedSecrets })
        });
        return { data: config() };
    });
}

/* ---------- finding what to alert about ---------- */

/**
 * The reserve's time now, as sightings record it.
 *
 * @param {number} [backMs] How long before now.
 * @returns {string} yyyy-mm-dd hh:mm.
 */
function reserveTime(backMs) {
    const ahead = Number(cfg('TZ_OFFSET_HOURS')) || 0;
    return new Date(Date.now() + ahead * HOUR_MS - (backMs || 0))
        .toISOString()
        .slice(0, 16)
        .replace('T', ' ');
}

/**
 * The living rhinos a rule is about.
 *
 * @param {Object} scope rhinos, sexes, classes; empty lists mean all.
 * @returns {Object[]} Rows of v_rhino with age_class.
 */
function rhinosIn(scope) {
    const wanted = scope || {};
    return db()
        .all("SELECT * FROM v_rhino WHERE status = 'alive'")
        .map(row => Object.assign(plain(row), { age_class: ageClass(row.dob) }))
        .filter(
            row =>
                (!wanted.rhinos ||
                    wanted.rhinos.length === 0 ||
                    wanted.rhinos.indexOf(row.id) >= 0) &&
                (!wanted.sexes ||
                    wanted.sexes.length === 0 ||
                    wanted.sexes.indexOf(row.sex) >= 0) &&
                (!wanted.classes ||
                    wanted.classes.length === 0 ||
                    wanted.classes.indexOf(row.age_class) >= 0)
        );
}

/**
 * A rhino's name and notch number or ID, for a message.
 *
 * @param {Object} row A rhino.
 * @returns {string} e.g. "Mokabe (133C2026)".
 */
function label(row) {
    return row.name + (row.code ? ' (' + row.code + ')' : '');
}

/**
 * True when a rule's scope covers a rhino, whatever its status (for deaths and removals).
 *
 * @param {Object} scope The scope; empty lists mean all.
 * @param {number} rhinoId The rhino.
 * @returns {boolean} True when covered.
 */
function inScope(scope, rhinoId) {
    const wanted = scope || {};
    const row = db().get('SELECT id, sex, dob FROM rhino WHERE id = ?', rhinoId);
    if (!row) {
        return false;
    }
    const cls = ageClass(row.dob);
    return (
        (!wanted.rhinos || wanted.rhinos.length === 0 || wanted.rhinos.indexOf(row.id) >= 0) &&
        (!wanted.sexes || wanted.sexes.length === 0 || wanted.sexes.indexOf(row.sex) >= 0) &&
        (!wanted.classes || wanted.classes.length === 0 || wanted.classes.indexOf(cls) >= 0)
    );
}

/**
 * What a rule finds now. Each finding has a key: a finding with the same key is not
 * alerted again until the rule's repeat time has passed.
 *
 * @param {Object} rule The rule (lists read).
 * @returns {Array<{key: string, title: string, body: string, rhino_id: (number|null),
 *     link: string, place: (string|null)}>} The findings.
 */
function findings(rule) {
    const p = rule.params || {};
    const since = rule.created_at || nowText();
    switch (rule.kind) {
        case 'not_seen': {
            const limit = reserveTime(p.days * DAY_MS);
            return rhinosIn(p.scope)
                .filter(r => !r.in_care && (!r.last_seen || r.last_seen < limit))
                .map(r => ({
                    key: 'rhino' + r.id + ':' + (r.last_seen || 'never'),
                    title: t('alert.found.notSeen', { rhino: label(r), days: p.days }),
                    body: r.last_seen
                        ? t('alert.found.lastSeen', { at: r.last_seen })
                        : t('alert.found.neverSeen'),
                    rhino_id: r.id,
                    link: '#/rhino/' + r.id,
                    place: null
                }));
        }
        case 'seen_again': {
            // a rhino seen after a gap of days or more since its sighting before that
            const recent = reserveTime(2 * DAY_MS);
            return rhinosIn(p.scope)
                .map(r => {
                    const two = db().all(
                        'SELECT s.id, s.time, s.location FROM sighting_rhino sr ' +
                            'JOIN sighting s ON s.id = sr.sighting_id WHERE sr.rhino_id = ? ' +
                            'ORDER BY s.time DESC LIMIT 2',
                        r.id
                    );
                    return { r, two };
                })
                .filter(x => x.two.length === 2 && x.two[0].time >= recent)
                .filter(x => gapDays(x.two[1].time, x.two[0].time) >= p.days)
                .map(x => ({
                    key: 'sighting' + x.two[0].id,
                    title: t('alert.found.seenAgain', {
                        rhino: label(x.r),
                        days: Math.floor(gapDays(x.two[1].time, x.two[0].time))
                    }),
                    body: t('alert.found.seenAt', { at: x.two[0].time }),
                    rhino_id: x.r.id,
                    link: '#/rhino/' + x.r.id,
                    place: x.two[0].location || null
                }));
        }
        case 'mortality':
            return db()
                .all(
                    'SELECT m.*, r.name, r.id AS rid FROM mortality m JOIN v_rhino r ' +
                        'ON r.id = m.rhino_id'
                )
                .filter(m => inScope(p.scope, m.rid))
                .filter(m => recordedAfter('mortality', m.id, since))
                .map(m => ({
                    key: 'mortality' + m.id,
                    title: t(m.presumed ? 'alert.found.presumedDead' : 'alert.found.dead', {
                        rhino: m.name
                    }),
                    body: t('alert.found.deathDetails', {
                        date: m.date_of_death,
                        cause: m.cause_category ? t('alert.cause.' + m.cause_category) : '-'
                    }),
                    rhino_id: m.rid,
                    link: '#/rhino/' + m.rid,
                    place: m.area || null
                }));
        case 'removal':
            return db()
                .all('SELECT x.*, r.name FROM removal x JOIN rhino r ON r.id = x.rhino_id')
                .filter(x => inScope(p.scope, x.rhino_id))
                .filter(x => recordedAfter('removal', x.id, since))
                .map(x => ({
                    key: 'removal' + x.id,
                    title: t('alert.found.removed', { rhino: x.name }),
                    body: x.destination ? t('alert.found.removedTo', { to: x.destination }) : '',
                    rhino_id: x.rhino_id,
                    link: '#/rhino/' + x.rhino_id,
                    place: null
                }));
        case 'calf':
            return db()
                .all(
                    'SELECT * FROM v_rhino WHERE ' +
                        '(mother_id IS NOT NULL OR mother_external IS NOT NULL) ' +
                        'AND created_at >= ?',
                    since
                )
                .map(r => ({
                    key: 'calf' + r.id,
                    title: t('alert.found.calf', {
                        rhino: label(r),
                        mother: r.mother_name || r.mother_external || '-'
                    }),
                    body: r.dob ? t('alert.found.born', { date: r.dob }) : '',
                    rhino_id: r.id,
                    link: '#/rhino/' + r.id,
                    place: null
                }));
        case 'condition': {
            const after = reserveTime(Date.now() - Date.parse(since));
            const ids = new Set(rhinosIn(p.scope).map(r => r.id));
            return db()
                .all(
                    'SELECT s.id, s.time, s.location, sr.condition, r.id AS rid, r.name ' +
                        'FROM sighting_rhino sr JOIN sighting s ON s.id = sr.sighting_id ' +
                        'JOIN v_rhino r ON r.id = sr.rhino_id ' +
                        'WHERE sr.condition IS NOT NULL AND sr.condition <= ? AND s.time >= ? ' +
                        'ORDER BY s.time DESC',
                    p.score,
                    after
                )
                .filter(x => ids.has(x.rid))
                .map(x => ({
                    key: 'condition' + x.id + ':' + x.rid,
                    title: t('alert.found.condition', { rhino: x.name, score: x.condition }),
                    body: t('alert.found.seenAt', { at: x.time }),
                    rhino_id: x.rid,
                    link: '#/rhino/' + x.rid,
                    place: x.location || null
                }));
        }
        case 'review_new': {
            const after = reserveTime(Date.now() - Date.parse(since));
            return db()
                .all(
                    "SELECT * FROM sighting_review WHERE state = 'open' AND time >= ? " +
                        'ORDER BY time DESC',
                    after
                )
                .filter(line => {
                    const kinds = String(line.kinds || '').split(',');
                    return (
                        !p.kinds || p.kinds.length === 0 || p.kinds.some(k => kinds.indexOf(k) >= 0)
                    );
                })
                .map(line => ({
                    key: 'review' + line.id,
                    title: t('alert.found.held', { serial: line.er_serial }),
                    body: line.reason,
                    rhino_id: null,
                    link: '#/review',
                    place: line.location || null
                }));
        }
        case 'review_backlog': {
            const n = db().get(
                "SELECT COUNT(DISTINCT er_serial) AS n FROM sighting_review WHERE state = 'open'"
            ).n;
            return n >= p.count
                ? [
                      {
                          key: 'backlog',
                          title: t('alert.found.backlog', { n, limit: p.count }),
                          body: '',
                          rhino_id: null,
                          link: '#/review',
                          place: null
                      }
                  ]
                : [];
        }
        case 'notch_due':
            return fieldwork
                .toNotch()
                .rhinos.filter(r => r.due === 'now')
                .map(r => ({
                    key: 'notch' + r.id,
                    title: t('alert.found.notchDue', { rhino: label(r), cls: r.age_class }),
                    body: '',
                    rhino_id: r.id,
                    link: '#/fieldwork',
                    place: null
                }));
        case 'dehorn_due':
            return fieldwork
                .dehornDue()
                .filter(r => r.months_overdue === null || r.months_overdue >= (p.months || 0))
                .map(r => ({
                    key: 'dehorn' + r.id + ':' + (r.last_dehorned || 'never'),
                    title: r.last_dehorned
                        ? t('alert.found.dehornDue', { rhino: label(r), months: r.months_since })
                        : t('alert.found.dehornNever', { rhino: label(r) }),
                    body: '',
                    rhino_id: r.id,
                    link: '#/fieldwork',
                    place: null
                }));
        case 'ear_check':
            return earFindings(p.scope);
        case 'sync_stale': {
            const last = db().meta('last_sync');
            const age = last ? Date.now() - Date.parse(last) : Infinity;
            return age > p.hours * HOUR_MS
                ? [
                      {
                          key: 'sync:' + (last || 'never'),
                          title: t('alert.found.syncStale', { hours: p.hours }),
                          body: last
                              ? t('alert.found.lastFetch', {
                                    at: last.slice(0, 16).replace('T', ' ')
                                })
                              : '',
                          rhino_id: null,
                          link: '#/overview',
                          place: null
                      }
                  ]
                : [];
        }
        case 'backup_old': {
            if (!cfg('RHINO_BACKUP_FOLDER')) {
                return [];
            }
            const last = (db().meta('last_backup') || '').slice(0, 24);
            const age = last ? Date.now() - Date.parse(last) : Infinity;
            return age > p.days * DAY_MS
                ? [
                      {
                          key: 'backup:' + (last || 'never'),
                          title: t('alert.found.backupOld', { days: p.days }),
                          body: '',
                          rhino_id: null,
                          link: '#/settings',
                          place: null
                      }
                  ]
                : [];
        }
        case 'log_broken': {
            const chain = db().verifyChain();
            return chain.ok
                ? []
                : [
                      {
                          key: 'log:' + chain.at,
                          title: t('alert.found.logBroken'),
                          body: t('alert.found.logBrokenAt', { at: chain.at }),
                          rhino_id: null,
                          link: '#/log',
                          place: null
                      }
                  ];
        }
        default:
            return [];
    }
}

/**
 * Days between two sighting times.
 *
 * @param {string} a Earlier time, yyyy-mm-dd hh:mm.
 * @param {string} b Later time.
 * @returns {number} Days.
 */
function gapDays(a, b) {
    return (Date.parse(b.replace(' ', 'T') + 'Z') - Date.parse(a.replace(' ', 'T') + 'Z')) / DAY_MS;
}

/**
 * True when a mortality or removal was recorded after a moment, from the change log.
 *
 * @param {string} entity "mortality" or "removal".
 * @param {number} id The record.
 * @param {string} since ISO time.
 * @returns {boolean} True when recorded after it.
 */
function recordedAfter(entity, id, since) {
    const line = db().get(
        'SELECT at FROM audit WHERE entity = ? AND entity_id = ? ORDER BY id LIMIT 1',
        entity,
        id
    );
    return Boolean(line && line.at >= since);
}

/**
 * Rhinos whose ear drawing needs a look: it does not fit the notch number, or a photo is
 * newer than the drawing.
 *
 * @param {Object} scope The rule's scope.
 * @returns {Object[]} Findings.
 */
function earFindings(scope) {
    const ears = require('./ears.js');
    const ids = new Set(rhinosIn(scope).map(r => r.id));
    return ears
        .needingLook()
        .filter(x => ids.has(x.rhino_id))
        .map(x => ({
            key: 'ear' + x.rhino_id + ':' + x.reason + ':' + x.version,
            title: t('alert.found.ear.' + x.reason, { rhino: x.name }),
            body: '',
            rhino_id: x.rhino_id,
            link: '#/ears/' + x.rhino_id,
            place: null
        }));
}

/* ---------- checking and sending ---------- */

/**
 * Check the rules soon: after a change, several changes in a row are checked once.
 *
 * @returns {void}
 */
function soon() {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(() => {
        check().catch(err => log().warn('alert check failed', err.message));
    }, CHECK_DELAY_MS);
    if (checkTimer.unref) {
        checkTimer.unref();
    }
}

/**
 * True when the moment is inside a rule's quiet hours or on a day the rule does not send.
 *
 * @param {Object} rule The rule.
 * @param {number} [at] The moment; now when left out.
 * @returns {boolean} True when messages must wait.
 */
function isQuiet(rule, at) {
    const ahead = Number(cfg('TZ_OFFSET_HOURS')) || 0;
    const local = new Date((at || Date.now()) + ahead * HOUR_MS);
    // 1 is Monday, 7 is Sunday
    const weekday = local.getUTCDay() === 0 ? 7 : local.getUTCDay();
    const days = rule.days || [1, 2, 3, 4, 5, 6, 7];
    if (days.indexOf(weekday) < 0) {
        return true;
    }
    if (!rule.quiet_from || !rule.quiet_to) {
        return false;
    }
    const now = local.toISOString().slice(11, 16);
    return rule.quiet_from <= rule.quiet_to
        ? now >= rule.quiet_from && now < rule.quiet_to
        : now >= rule.quiet_from || now < rule.quiet_to;
}

/**
 * Check every rule now, make the new alerts and send what may be sent.
 *
 * @returns {Promise<{made: number, sent: number}>} How many alerts were made and messages
 *     sent.
 */
async function check() {
    if (checking || !db()) {
        return { made: 0, sent: 0 };
    }
    checking = true;
    try {
        const made = [];
        const rules = db().all('SELECT * FROM alert_rule WHERE active = 1').map(ruleOut);
        rules.forEach(rule => {
            let found = [];
            try {
                found = findings(rule);
            } catch (err) {
                log().warn('alert rule could not be checked', {
                    rule: rule.id,
                    error: err.message
                });
                return;
            }
            const fresh = found.filter(f => isNew(rule, f.key)).slice(0, MAX_PER_CHECK);
            if (fresh.length === 0) {
                return;
            }
            db().tx(() => {
                fresh.forEach(f => {
                    const id = Number(
                        db().run(
                            'INSERT INTO alert_event (rule_id, rule_name, kind, key, severity, ' +
                                'title, body, rhino_id, link, place, at, delivery, pending) ' +
                                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                            rule.id,
                            rule.name,
                            rule.kind,
                            f.key,
                            rule.severity,
                            f.title,
                            f.body || null,
                            f.rhino_id,
                            f.link,
                            f.place,
                            nowText(),
                            '[]',
                            outward(rule) ? 1 : 0
                        ).lastInsertRowid
                    );
                    made.push(id);
                });
                trim();
            });
        });
        const sent = await sendPending();
        return { made: made.length, sent };
    } finally {
        checking = false;
    }
}

/**
 * True when a finding was not alerted before, or was alerted longer ago than the rule's
 * repeat time.
 *
 * @param {Object} rule The rule.
 * @param {string} key The finding's key.
 * @returns {boolean} True when it is to be alerted.
 */
function isNew(rule, key) {
    const last = db().get(
        'SELECT at FROM alert_event WHERE rule_id = ? AND key = ? ORDER BY id DESC LIMIT 1',
        rule.id,
        key
    );
    if (!last) {
        return true;
    }
    return rule.repeat_hours > 0 && Date.now() - Date.parse(last.at) >= rule.repeat_hours * HOUR_MS;
}

/**
 * True when a rule sends messages out of Rhino Manager (email or WhatsApp) to someone.
 *
 * @param {Object} rule The rule.
 * @returns {boolean} True when it does.
 */
function outward(rule) {
    const channels = rule.channels || [];
    return (
        channels.some(c => c !== 'app') &&
        ((rule.recipients || []).length > 0 || (rule.recipient_teams || []).length > 0)
    );
}

/**
 * Remove the oldest alerts beyond MAX_KEPT.
 *
 * @returns {void}
 */
function trim() {
    const n = db().get('SELECT COUNT(*) AS n FROM alert_event').n;
    if (n > MAX_KEPT) {
        const cut = db().get(
            'SELECT id FROM alert_event ORDER BY id DESC LIMIT 1 OFFSET ?',
            MAX_KEPT - 1
        ).id;
        db().run('DELETE FROM alert_seen WHERE event_id < ?', cut);
        db().run('DELETE FROM alert_event WHERE id < ?', cut);
    }
}

/**
 * Send the alerts that wait to go out, rule by rule: one message per rule and person,
 * listing that rule's new alerts. Alerts in a rule's quiet hours wait, unless they are
 * critical and the rule lets critical alerts through.
 *
 * @returns {Promise<number>} Messages sent.
 */
async function sendPending() {
    const waiting = db().all('SELECT * FROM alert_event WHERE pending = 1 ORDER BY id');
    if (waiting.length === 0) {
        return 0;
    }
    const byRule = new Map();
    waiting.forEach(event => {
        const list = byRule.get(event.rule_id) || [];
        list.push(event);
        byRule.set(event.rule_id, list);
    });
    let sent = 0;
    for (const [ruleId, events] of byRule) {
        const row = db().get('SELECT * FROM alert_rule WHERE id = ?', ruleId);
        if (!row) {
            db().tx(() =>
                events.forEach(e =>
                    db().run('UPDATE alert_event SET pending = 0 WHERE id = ?', e.id)
                )
            );
            continue;
        }
        const rule = ruleOut(row);
        const critical = rule.severity === 'critical' && rule.quiet_critical;
        if (isQuiet(rule) && !critical) {
            continue;
        }
        sent += await sendRule(rule, events);
    }
    return sent;
}

/**
 * The message for a rule's alerts.
 *
 * @param {Object} rule The rule.
 * @param {Object[]} events Its alerts.
 * @returns {{subject: string, text: string}} The message.
 */
function messageFor(rule, events) {
    const settings = delivery();
    const reserve = cfg('RESERVE_NAME') || 'Rhino Manager';
    const lines = events.map(e => {
        const place = settings.places && e.place ? ' (' + e.place + ')' : '';
        return '- ' + e.title + place + (e.body ? ': ' + e.body : '');
    });
    const subject = t('alert.message.subject', {
        reserve,
        severity: t('alert.severity.' + rule.severity),
        rule: rule.name,
        n: events.length
    });
    const text = [
        t('alert.message.head', { reserve, rule: rule.name }),
        '',
        lines.join('\n'),
        '',
        settings.link ? t('alert.message.link', { link: settings.link }) : '',
        t('alert.message.foot')
    ]
        .filter((line, i, all) => line !== '' || (all[i - 1] !== '' && i > 0))
        .join('\n');
    return { subject, text };
}

/**
 * Send one rule's alerts to its people, and note on each alert what happened.
 *
 * @param {Object} rule The rule.
 * @param {Object[]} events The alerts.
 * @returns {Promise<number>} Messages sent.
 */
async function sendRule(rule, events) {
    const settings = delivery();
    const kept = secrets();
    const viaTeams = signins.membersOf(rule.recipient_teams || []);
    const people = db()
        .all('SELECT * FROM alert_recipient WHERE active = 1')
        .filter(
            person =>
                (rule.recipients || []).indexOf(person.id) >= 0 ||
                (person.username && viaTeams.has(person.username))
        );
    const message = messageFor(rule, events);
    const results = [];
    const channels = rule.channels || [];
    if (channels.indexOf('email') >= 0 && settings.email.method !== 'off') {
        const to = people.map(p => p.email).filter(Boolean);
        if (to.length > 0) {
            results.push(
                await attempt('email', to.join(', '), () =>
                    deliver.sendEmail(settings.email, kept, Object.assign({ to }, message))
                )
            );
        }
    }
    if (channels.indexOf('whatsapp') >= 0 && settings.whatsapp.method === 'cloud') {
        for (const person of people.filter(p => p.whatsapp)) {
            results.push(
                await attempt('whatsapp', person.name, () =>
                    deliver.whatsappSend(settings.whatsapp, kept.whatsapp_token, {
                        to: deliver.phoneDigits(person.whatsapp),
                        text: message.subject + '\n' + message.text
                    })
                )
            );
        }
    }
    if (channels.indexOf('telegram') >= 0 && settings.telegram.method === 'bot') {
        for (const person of people.filter(p => p.telegram)) {
            results.push(
                await attempt('telegram', person.name, () =>
                    deliver.telegramSend(kept.telegram_token, {
                        chat: person.telegram,
                        text: message.subject + '\n' + message.text
                    })
                )
            );
        }
    }
    db().tx(() => {
        events.forEach(e => {
            db().run(
                'UPDATE alert_event SET pending = 0, delivery = ? WHERE id = ?',
                JSON.stringify(results),
                e.id
            );
        });
    });
    return results.filter(r => r.ok).length;
}

/**
 * Try one send and note how it went; a failure is logged and never stops the others.
 *
 * @param {string} channel "email" or "whatsapp".
 * @param {string} to Who, as shown in the history.
 * @param {function(): Promise<*>} send The send.
 * @returns {Promise<{channel: string, to: string, ok: boolean, detail: string, at: string}>}
 *     What happened.
 */
async function attempt(channel, to, send) {
    try {
        await send();
        return { channel, to, ok: true, detail: '', at: nowText() };
    } catch (err) {
        log().warn('alert not sent', { channel, to, error: err.message });
        return { channel, to, ok: false, detail: err.message, at: nowText() };
    }
}

/**
 * Send a test message by one channel to one person.
 *
 * @param {Object} who The superuser.
 * @param {{channel: string, recipient_id: number}} body What to test.
 * @returns {Promise<{data: Object}>} What happened.
 */
async function sendTest(who, body) {
    const channel = oneOf(body.channel, ['email', 'whatsapp', 'telegram'], 'err.alertMethod');
    // a test email may go to any address typed on the Sending tab
    const typed = channel === 'email' ? str(body.to, 120) : '';
    need(!typed || deliver.isEmail(typed), 'err.alertEmail');
    const person = typed
        ? { name: typed, email: typed }
        : db().get('SELECT * FROM alert_recipient WHERE id = ?', Number(body.recipient_id));
    need(person, 'err.alertNoRecipient');
    const settings = delivery();
    const kept = secrets();
    const reserve = cfg('RESERVE_NAME') || 'Rhino Manager';
    const subject = t('alert.test.subject', { reserve });
    const text = t('alert.test.text', { reserve, name: who.name || who.user });
    let result;
    if (channel === 'email') {
        need(person.email, 'err.alertNoEmail');
        need(settings.email.method !== 'off', 'err.alertEmailOff');
        result = await attempt('email', person.email, () =>
            deliver.sendEmail(settings.email, kept, { to: [person.email], subject, text })
        );
    } else if (channel === 'telegram') {
        need(person.telegram, 'err.alertNoTelegram');
        need(settings.telegram.method === 'bot', 'err.alertTelegramOff');
        result = await attempt('telegram', person.name, () =>
            deliver.telegramSend(kept.telegram_token, {
                chat: person.telegram,
                text: subject + '\n' + text
            })
        );
    } else {
        need(person.whatsapp, 'err.alertNoPhone');
        need(settings.whatsapp.method === 'cloud', 'err.alertWhatsappOff');
        result = await attempt('whatsapp', person.name, () =>
            deliver.whatsappSend(settings.whatsapp, kept.whatsapp_token, {
                to: deliver.phoneDigits(person.whatsapp),
                text: subject + '\n' + text
            })
        );
    }
    db().tx(() =>
        db().audit({
            who,
            action: 'alert test sent',
            entity: 'alerts',
            after: { channel, to: person.name, ok: result.ok, detail: result.detail || undefined }
        })
    );
    if (!result.ok) {
        throw new Refuse(result.detail, 502);
    }
    return { data: result };
}

/**
 * Whether email is set up, so that Rhino Manager can send a message itself.
 *
 * @returns {boolean} True when it is.
 */
function canEmail() {
    return delivery().email.method !== 'off';
}

/**
 * Send one plain email by the reserve's email settings (used for support reports).
 *
 * @param {string[]} to Addresses.
 * @param {string} subject Subject.
 * @param {string} text The message.
 * @returns {Promise<string>} What the server said.
 */
function sendPlainEmail(to, subject, text) {
    return deliver.sendEmail(delivery().email, secrets(), { to, subject, text });
}

/**
 * The reserve's Telegram bot and the chats that wrote to it lately. A token typed on the
 * page is tried before it is saved; otherwise the saved one is used.
 *
 * @param {Object} body token (optional).
 * @returns {Promise<{data: Object}>} bot (name, username) and chats.
 */
async function telegramLook(body) {
    const token = str(body.token, 120) || secrets().telegram_token;
    need(token, 'err.alertTelegramNoToken');
    const bot = await deliver.telegramBot(token);
    const chats = await deliver.telegramChats(token);
    return { data: { bot, chats } };
}

/**
 * Check the rules now, as a background job, when a superuser asks.
 *
 * @param {Object} who The superuser.
 * @returns {Promise<{data: Object}>} What was found.
 */
async function checkNow(who) {
    const started = jobs.start({
        kind: 'alerts',
        label: t('job.alerts'),
        by: who.name || who.user,
        work: () => check()
    });
    return { data: await started.done };
}

/* ---------- the bell and the history ---------- */

/**
 * The latest alerts for the bell, with which this person has seen.
 *
 * @param {Object} c The caller: who and me.
 * @returns {{data: {unseen: number, alerts: Object[]}}} The bell.
 */
function inbox(c) {
    const user = String(c.who.user || '').toLowerCase();
    const mine = onlyRules(rulesSeenBy(c), 'e.rule_id');
    const alerts = db()
        .all(
            'SELECT e.id, e.rule_name, e.kind, e.severity, e.title, e.body, e.rhino_id, e.link, ' +
                'e.at, s.at AS seen_at FROM alert_event e LEFT JOIN alert_seen s ' +
                'ON s.event_id = e.id AND s.username = ? WHERE ' +
                mine +
                ' ORDER BY e.id DESC LIMIT ' +
                MAX_INBOX,
            user
        )
        .map(plain);
    const unseen = db().get(
        'SELECT COUNT(*) AS n FROM alert_event e WHERE ' +
            mine +
            ' AND NOT EXISTS ' +
            '(SELECT 1 FROM alert_seen s WHERE s.event_id = e.id AND s.username = ?)',
        user
    ).n;
    return { data: { unseen, alerts } };
}

/**
 * Note that a person has seen alerts.
 *
 * @param {Object} c The caller: who and me.
 * @param {{ids: (number[]|undefined), all: (boolean|undefined)}} body Which.
 * @returns {{data: {unseen: number}}} What is left unseen.
 */
function markSeen(c, body) {
    const user = String(c.who.user || '').toLowerCase();
    const at = nowText();
    db().tx(() => {
        if (body.all === true) {
            db().run(
                'INSERT OR IGNORE INTO alert_seen (event_id, username, at) ' +
                    'SELECT id, ?, ? FROM alert_event WHERE ' +
                    onlyRules(rulesSeenBy(c), 'rule_id'),
                user,
                at
            );
        } else {
            (Array.isArray(body.ids) ? body.ids : []).slice(0, MAX_INBOX).forEach(id => {
                db().run(
                    'INSERT OR IGNORE INTO alert_seen (event_id, username, at) VALUES (?, ?, ?)',
                    Number(id),
                    user,
                    at
                );
            });
        }
    });
    return { data: { unseen: inbox(c).data.unseen } };
}

/**
 * Alerts made in a period, newest first, for the history.
 *
 * @param {Object} c The caller: who and me.
 * @param {{from: (string|undefined), to: (string|undefined), severity: (string|undefined)}}
 *     body Filters; days are yyyy-mm-dd in UTC.
 * @returns {{data: Object[]}} The alerts with what was sent.
 */
function history(c, body) {
    const where = [onlyRules(rulesSeenBy(c), 'rule_id')];
    const args = [];
    if (body.from) {
        where.push('at >= ?');
        args.push(String(body.from).slice(0, 10));
    }
    if (body.to) {
        where.push('at < ?');
        args.push(String(body.to).slice(0, 10) + 'T99');
    }
    if (body.severity && SEVERITIES.indexOf(body.severity) >= 0) {
        where.push('severity = ?');
        args.push(body.severity);
    }
    const rows = db().all(
        'SELECT * FROM alert_event ' +
            (where.length ? 'WHERE ' + where.join(' AND ') : '') +
            ' ORDER BY id DESC LIMIT ' +
            MAX_HISTORY,
        ...args
    );
    return {
        data: rows.map(row => {
            const out = plain(row);
            try {
                out.delivery = JSON.parse(row.delivery || '[]');
            } catch {
                out.delivery = [];
            }
            out.pending = row.pending === 1;
            return out;
        })
    };
}

module.exports = {
    KINDS,
    SEVERITIES,
    config,
    saveRule,
    removeRule,
    saveRecipient,
    removeRecipient,
    saveDelivery,
    check,
    checkNow,
    soon,
    sendTest,
    telegramLook,
    canEmail,
    sendPlainEmail,
    inbox,
    markSeen,
    history,
    isQuiet,
    messageFor
};
