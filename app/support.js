'use strict';
/**
 * Rhino Manager: support reports to the maker.
 *
 * A person points at a part of the program and describes a problem, a concern or an idea. The
 * report goes by email, through the reserve's own email settings, to the address below, which
 * is the maker's. Before anything is sent the person sees the whole message.
 *
 * Rhino records stay at the reserve: rhino names, notch numbers, IDs and positions in what
 * the person wrote are replaced before the message is shown or sent.
 *
 * @module support
 */
const { db, cfg } = require('./context.js');
const { Refuse, need } = require('./check.js');
const { t } = require('./text.js');
const alerts = require('./alerts.js');

/** Where support reports go. */
const SUPPORT_ADDRESS = 'jan.louis.lombard@gmail.com';
const KINDS = ['problem', 'concern', 'idea'];
const MAX_TEXT = 4000;
const MAX_PER_HOUR = 5;
const HOUR_MS = 3600000;
/** Reports sent per person in the last hour. */
const sent = new Map();

/**
 * Text, trimmed and limited.
 *
 * @param {*} value What was sent.
 * @param {number} max Longest kept.
 * @returns {string} The text.
 */
function str(value, max) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/\r\n/g, '\n')
        .trim()
        .slice(0, max);
}

/**
 * Escape text for use in a regular expression.
 *
 * @param {string} text The text.
 * @returns {string} Escaped.
 */
function literal(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Replace rhino names, notch numbers, IDs and positions with placeholders.
 *
 * @param {string} text What the person wrote.
 * @returns {string} The text without rhino records.
 */
function scrub(text) {
    let out = String(text);
    const names = db()
        .all('SELECT DISTINCT name FROM rhino WHERE name IS NOT NULL')
        .map(r => String(r.name).trim())
        .filter(n => n.length >= 3)
        .sort((a, b) => b.length - a.length);
    names.forEach(name => {
        const word = new RegExp('\\b' + literal(name) + '\\b', 'gi');
        out = out.replace(word, '[' + t('support.rhino') + ']');
    });
    const codes = db()
        .all('SELECT DISTINCT code FROM rhino_code WHERE code IS NOT NULL')
        .map(r => String(r.code).trim())
        // a single digit says nothing about which rhino, and would hit every number
        .filter(code => code.length >= 2)
        .sort((a, b) => b.length - a.length);
    codes.forEach(code => {
        out = out.replace(
            new RegExp('(^|[^A-Za-z0-9])' + literal(code) + '(?![A-Za-z0-9])', 'g'),
            '$1[' + t('support.id') + ']'
        );
    });
    // positions: two numbers with decimals close together, as GPS readings are written
    out = out.replace(
        /-?\d{1,3}\.\d{3,}\s*[,;\s]\s*-?\d{1,3}\.\d{3,}/g,
        '[' + t('support.position') + ']'
    );
    return out;
}

/**
 * The message for a report.
 *
 * @param {Object} who The person.
 * @param {Object} body kind, part, page, text, expected, reply, version, browser, error.
 * @returns {{subject: string, text: string}} The message.
 */
function build(who, body) {
    const kind = KINDS.indexOf(body.kind) >= 0 ? body.kind : 'problem';
    const said = scrub(str(body.text, MAX_TEXT));
    need(said.length >= 5, 'err.supportText');
    const expected = scrub(str(body.expected, MAX_TEXT));
    const reply = str(body.reply, 120);
    need(!reply || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reply), 'err.alertEmail');
    const kindWord = t('support.kind.' + kind);
    const firstLine = said.split('\n')[0].slice(0, 70);
    const lines = [
        t('support.mail.kind') + ': ' + kindWord,
        t('support.mail.part') + ': ' + scrub(str(body.part, 300)),
        t('support.mail.page') + ': ' + scrub(str(body.page, 200)),
        t('support.mail.version') + ': ' + str(body.version, 30),
        t('support.mail.browser') + ': ' + str(body.browser, 300),
        t('support.mail.reserve') + ': ' + (cfg('RESERVE_NAME') || '-'),
        t('support.mail.role') + ': ' + t(who.superuser ? 'support.superuser' : 'support.user'),
        t('support.mail.error') + ': ' + (scrub(str(body.error, 600)) || '-'),
        '',
        t('support.mail.text') + ':',
        said
    ];
    if (expected) {
        lines.push('', t('support.mail.expected') + ':', expected);
    }
    lines.push('', t('support.mail.reply') + ': ' + (reply || t('support.noReply')));
    return {
        subject: 'Rhino Manager ' + kindWord + ': ' + firstLine,
        text: lines.join('\n')
    };
}

/**
 * The report as it will be sent, for the person to read first.
 *
 * @param {Object} who The person.
 * @param {Object} body The report.
 * @returns {{data: Object}} to, subject, text, and whether Rhino Manager can send it.
 */
function preview(who, body) {
    const mail = build(who, body);
    return {
        data: {
            to: SUPPORT_ADDRESS,
            subject: mail.subject,
            text: mail.text,
            can_send: alerts.canEmail()
        }
    };
}

/**
 * Send the report by the reserve's email settings.
 *
 * @param {Object} who The person.
 * @param {Object} body The report.
 * @returns {Promise<{data: Object}>} Done.
 */
async function send(who, body) {
    need(alerts.canEmail(), 'err.supportNoEmail');
    const now = Date.now();
    const recent = (sent.get(who.user) || []).filter(at => now - at < HOUR_MS);
    need(recent.length < MAX_PER_HOUR, 'err.supportTooMany');
    const mail = build(who, body);
    try {
        await alerts.sendPlainEmail([SUPPORT_ADDRESS], mail.subject, mail.text);
    } catch (err) {
        throw new Refuse(t('err.supportNotSent', { reason: err.message }), 502);
    }
    recent.push(now);
    sent.set(who.user, recent);
    db().tx(() =>
        db().audit({
            who,
            action: 'support report sent',
            entity: 'support',
            after: { kind: body.kind, part: scrub(str(body.part, 300)) }
        })
    );
    return { data: { sent: true, to: SUPPORT_ADDRESS } };
}

module.exports = { SUPPORT_ADDRESS, preview, send, scrub, build };
