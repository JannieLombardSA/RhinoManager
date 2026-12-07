'use strict';
/**
 * Rhino Manager: who signed in, who is online now, and the teams people belong to.
 *
 * Every sign-in, and every refused one, is written to the sign-in log with the time, the
 * address and the kind of device, and with when and why the session ended. Everyone who has
 * signed in once is kept in the list of people, whether they are online or not, so that a
 * superuser can put them in teams (Ops Room, Ecology, ...) and choose who sees which alerts.
 * Who is online now is kept in memory: the sessions themselves are in server.js, which
 * reports each start, use and end here.
 *
 * @module signins
 */
const { db, log } = require('./context.js');
const { need, str, plain } = require('./check.js');
const { nowText } = require('./db.js');
const { t } = require('./text.js');

/** The sign-in log keeps this many lines; older ones are removed, oldest first. */
const MAX_LOG = 20000;
const MAX_LIST = 2000;
const MAX_TEAMS = 50;
const MAX_NAME = 60;
/** A session used within this many minutes counts as active, not idle. */
const ACTIVE_MINUTES = 5;
const MINUTE_MS = 60000;
const ADDRESS_PATTERN = /^[0-9a-fA-F:.]{2,60}$/;

/** The sessions open now, by session number. */
const online = new Map();
/** How server.js ends a session (set by server.js). */
let ender = null;

/**
 * The kind of device and browser, from the browser's own description.
 *
 * @param {string} agent The User-Agent header.
 * @returns {string} e.g. "Chrome on Android".
 */
function device(agent) {
    const ua = String(agent || '');
    if (!ua) {
        return t('signins.device.unknown');
    }
    let system = t('signins.device.otherSystem');
    if (/Android/i.test(ua)) {
        system = 'Android';
    } else if (/iPhone|iPad|iPod/i.test(ua)) {
        system = 'iPhone/iPad';
    } else if (/Windows/i.test(ua)) {
        system = 'Windows';
    } else if (/Mac OS X|Macintosh/i.test(ua)) {
        system = 'Mac';
    } else if (/Linux/i.test(ua)) {
        system = 'Linux';
    }
    let browser = t('signins.device.otherBrowser');
    if (/Edg\//.test(ua)) {
        browser = 'Edge';
    } else if (/Firefox\//.test(ua)) {
        browser = 'Firefox';
    } else if (/Chrome\//.test(ua)) {
        browser = 'Chrome';
    } else if (/Safari\//.test(ua)) {
        browser = 'Safari';
    } else if (/node|undici/i.test(ua)) {
        browser = t('signins.device.program');
    }
    return t('signins.device.on', { browser, system });
}

/**
 * The address a request came from. Behind a gateway or a tunnel on this PC the
 * request comes from this PC itself; the address the gateway passes on is used then.
 *
 * @param {{socket: string, forwarded: (string|undefined)}} from The socket address and the
 *     X-Forwarded-For header.
 * @returns {string} The address.
 */
function addressOf(from) {
    if (from.tailscale_login) {
        return t('signins.tailscale', { who: from.tailscale || from.tailscale_login });
    }
    const socket = String(from.socket || '').replace(/^::ffff:/, '');
    const local = ['127.0.0.1', '::1'].indexOf(socket) >= 0;
    const passed = String(from.forwarded || '')
        .split(',')[0]
        .trim()
        .replace(/^::ffff:/, '');
    if (local && ADDRESS_PATTERN.test(passed)) {
        return passed;
    }
    return local ? t('signins.thisPc') : socket;
}

/**
 * Let server.js say how a session is ended, for "End this session".
 *
 * @param {function(string, string): void} end Ends a session (number, reason).
 * @returns {void}
 */
function setEnder(end) {
    ender = end;
}

/**
 * Write one line of the sign-in log; nothing is lost when the register is not open.
 *
 * @param {Object} line The line.
 * @returns {number|null} Its id.
 */
function writeLine(line) {
    if (!db()) {
        return null;
    }
    try {
        return db().tx(() => {
            const cols = Object.keys(line);
            const id = Number(
                db().run(
                    'INSERT INTO signin_log (' +
                        cols.join(',') +
                        ') VALUES (' +
                        cols.map(() => '?').join(',') +
                        ')',
                    ...cols.map(c => line[c])
                ).lastInsertRowid
            );
            const n = db().get('SELECT COUNT(*) AS n FROM signin_log').n;
            if (n > MAX_LOG) {
                db().run(
                    'DELETE FROM signin_log WHERE id IN (SELECT id FROM signin_log ' +
                        'ORDER BY id LIMIT ?)',
                    n - MAX_LOG
                );
            }
            return id;
        });
    } catch (err) {
        log.warn('sign-in log not written', err.message);
        return null;
    }
}

/**
 * A session was opened: log it, keep the person, and count them online.
 *
 * @param {string} sid The session number.
 * @param {Object} who user, name, account, superuser, method ("password", "pin" or
 *     "offline"), address, agent.
 * @returns {void}
 */
function started(sid, who) {
    const at = nowText();
    const username = String(who.user || '').toLowerCase();
    const where = addressOf(who.from || {});
    const kind = device(who.agent);
    const logId = writeLine({
        at,
        username,
        name: str(who.name, 120),
        account: who.account || null,
        method: who.method,
        ok: 1,
        reason: null,
        address: where,
        device: kind
    });
    if (db()) {
        db().tx(() => {
            db().run(
                'INSERT INTO person (username, name, account, superuser, first_at, last_at, ' +
                    'last_address, last_device, signins) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1) ' +
                    'ON CONFLICT(username) DO UPDATE SET name = excluded.name, ' +
                    'account = excluded.account, superuser = excluded.superuser, ' +
                    'last_at = excluded.last_at, last_address = excluded.last_address, ' +
                    'last_device = excluded.last_device, signins = signins + 1',
                username,
                str(who.name, 120) || username,
                who.account || null,
                who.superuser ? 1 : 0,
                at,
                at,
                where,
                kind
            );
        });
    }
    online.set(sid, {
        sid,
        username,
        name: who.name || username,
        account: who.account || null,
        superuser: who.superuser === true,
        method: who.method,
        address: where,
        device: kind,
        start: Date.now(),
        last: Date.now(),
        logId
    });
}

/**
 * A sign-in was refused: log it.
 *
 * @param {Object} who user, account, method, reason (words for the log), address, agent.
 * @returns {void}
 */
function refused(who) {
    writeLine({
        at: nowText(),
        username: String(who.user || '').toLowerCase(),
        name: str(who.name, 120),
        account: who.account || null,
        method: who.method,
        ok: 0,
        reason: str(who.reason, 200),
        address: addressOf(who.from || {}),
        device: device(who.agent)
    });
}

/**
 * A session was used.
 *
 * @param {string} sid The session number.
 * @returns {void}
 */
function touched(sid) {
    const session = online.get(sid);
    if (session) {
        session.last = Date.now();
    }
}

/**
 * A session ended: note when and why.
 *
 * @param {string} sid The session number.
 * @param {string} reason "signout", "idle", "limit", "refused" or "ended" ("restart" is set
 *     at start-up for sessions of the last run).
 * @returns {void}
 */
function ended(sid, reason) {
    const session = online.get(sid);
    online.delete(sid);
    if (!session || !session.logId || !db()) {
        return;
    }
    try {
        db().tx(() =>
            db().run(
                'UPDATE signin_log SET ended_at = ?, end_reason = ? WHERE id = ?',
                nowText(),
                reason,
                session.logId
            )
        );
    } catch (err) {
        log.warn('sign-in log not updated', err.message);
    }
}

/**
 * The usernames online now.
 *
 * @returns {Set<string>} Usernames, lower case.
 */
function onlineNames() {
    return new Set(Array.from(online.values()).map(s => s.username));
}

/**
 * Who is online now, the most recently active first, as the Sign-ins page shows it.
 *
 * @returns {{data: Object[]}} Sessions, with a short reference instead of the session number.
 */
function whoIsOnline() {
    const now = Date.now();
    return {
        data: Array.from(online.values())
            .sort((a, b) => b.last - a.last)
            .map(s => ({
                ref: refOf(s.sid),
                username: s.username,
                name: s.name,
                account: s.account,
                superuser: s.superuser,
                method: s.method,
                address: s.address,
                device: s.device,
                since: new Date(s.start).toISOString(),
                last: new Date(s.last).toISOString(),
                active: now - s.last < ACTIVE_MINUTES * MINUTE_MS
            }))
    };
}

/**
 * A short reference to a session, so the page never holds another person's session number.
 *
 * @param {string} sid The session number.
 * @returns {string} The reference.
 */
function refOf(sid) {
    return require('crypto').createHash('sha256').update(sid).digest('hex').slice(0, 16);
}

/**
 * End another person's session (a superuser, from the Sign-ins page).
 *
 * @param {Object} who The superuser.
 * @param {{ref: string}} body The session's reference.
 * @returns {{data: {ended: string}}} Done.
 */
function endOne(who, body) {
    const session = Array.from(online.values()).find(s => refOf(s.sid) === String(body.ref));
    need(session, 'err.noSession');
    need(ender, 'err.noSession');
    ender(session.sid, 'ended');
    db().tx(() =>
        db().audit({
            who,
            action: 'session ended',
            entity: 'session',
            after: { user: session.username, name: session.name, address: session.address }
        })
    );
    return { data: { ended: session.username } };
}

/**
 * The sign-in log, newest first.
 *
 * @param {{from: (string|undefined), to: (string|undefined), refused: (boolean|undefined)}}
 *     body Filters; days in UTC, yyyy-mm-dd.
 * @returns {{data: Object[]}} The lines.
 */
function history(body) {
    const where = [];
    const args = [];
    if (body.from) {
        where.push('at >= ?');
        args.push(String(body.from).slice(0, 10));
    }
    if (body.to) {
        where.push('at < ?');
        args.push(String(body.to).slice(0, 10) + 'T99');
    }
    if (body.refused === true) {
        where.push('ok = 0');
    }
    return {
        data: db()
            .all(
                'SELECT * FROM signin_log ' +
                    (where.length ? 'WHERE ' + where.join(' AND ') : '') +
                    ' ORDER BY id DESC LIMIT ' +
                    MAX_LIST,
                ...args
            )
            .map(plain)
    };
}

/**
 * Everyone who has signed in, with whether they are online now and their teams.
 *
 * @returns {Object[]} People, by name.
 */
function people() {
    const now = onlineNames();
    const teamsOf = new Map();
    db()
        .all('SELECT m.username, t.id, t.name FROM team_member m JOIN team t ON t.id = m.team_id')
        .forEach(row => {
            const list = teamsOf.get(row.username) || [];
            list.push({ id: row.id, name: row.name });
            teamsOf.set(row.username, list);
        });
    return db()
        .all('SELECT * FROM person ORDER BY name COLLATE NOCASE')
        .map(row =>
            Object.assign(plain(row), {
                online: now.has(row.username),
                teams: teamsOf.get(row.username) || []
            })
        );
}

/**
 * The teams with their members.
 *
 * @returns {Object[]} Teams, by name.
 */
function teams() {
    const members = db().all('SELECT * FROM team_member');
    return db()
        .all('SELECT * FROM team ORDER BY name COLLATE NOCASE')
        .map(team =>
            Object.assign(plain(team), {
                members: members.filter(m => m.team_id === team.id).map(m => m.username)
            })
        );
}

/**
 * Add or change a team.
 *
 * @param {Object} who The superuser.
 * @param {{id: (number|undefined), name: string, note: (string|undefined),
 *     members: string[]}} body The team.
 * @returns {{data: Object}} The team.
 */
function saveTeam(who, body) {
    const name = str(body.name, MAX_NAME);
    need(name, 'err.teamName');
    const known = new Set(
        db()
            .all('SELECT username FROM person')
            .map(r => r.username)
    );
    const members = Array.from(
        new Set((Array.isArray(body.members) ? body.members : []).map(m => String(m).toLowerCase()))
    ).filter(m => known.has(m));
    return db().tx(() => {
        let id = Number(body.id) || 0;
        const clash = db().get(
            'SELECT id FROM team WHERE name = ? COLLATE NOCASE AND id <> ?',
            name,
            id
        );
        need(!clash, 'err.teamExists', { name });
        const before = id ? teams().find(x => x.id === id) : null;
        if (id) {
            need(before, 'err.noTeam');
            db().run(
                'UPDATE team SET name = ?, note = ? WHERE id = ?',
                name,
                str(body.note, 200),
                id
            );
            db().run('DELETE FROM team_member WHERE team_id = ?', id);
        } else {
            need(db().get('SELECT COUNT(*) AS n FROM team').n < MAX_TEAMS, 'err.alertTooMany');
            id = Number(
                db().run(
                    'INSERT INTO team (name, note, created_at) VALUES (?, ?, ?)',
                    name,
                    str(body.note, 200),
                    nowText()
                ).lastInsertRowid
            );
        }
        members.forEach(m =>
            db().run('INSERT INTO team_member (team_id, username) VALUES (?, ?)', id, m)
        );
        const after = teams().find(x => x.id === id);
        db().audit({
            who,
            action: before ? 'team changed' : 'team added',
            entity: 'team',
            entityId: id,
            before,
            after
        });
        return { data: after };
    });
}

/**
 * Remove a team. Rules that showed or sent their alerts to it no longer do.
 *
 * @param {Object} who The superuser.
 * @param {{id: number}} body The team.
 * @returns {{data: {removed: number}}} Done.
 */
function removeTeam(who, body) {
    const id = Number(body.id);
    const before = teams().find(x => x.id === id);
    need(before, 'err.noTeam');
    return db().tx(() => {
        db().run('DELETE FROM team_member WHERE team_id = ?', id);
        db().run('DELETE FROM team WHERE id = ?', id);
        db().audit({ who, action: 'team removed', entity: 'team', entityId: id, before });
        return { data: { removed: id } };
    });
}

/**
 * The usernames in some teams.
 *
 * @param {number[]} teamIds The teams.
 * @returns {Set<string>} Usernames.
 */
function membersOf(teamIds) {
    const ids = (teamIds || []).map(Number);
    return new Set(
        db()
            .all('SELECT team_id, username FROM team_member')
            .filter(m => ids.indexOf(m.team_id) >= 0)
            .map(m => m.username)
    );
}

/**
 * The teams a person is in.
 *
 * @param {string} username The person.
 * @returns {number[]} Team ids.
 */
function teamsOfUser(username) {
    return db()
        .all('SELECT team_id FROM team_member WHERE username = ?', String(username).toLowerCase())
        .map(r => r.team_id);
}

/**
 * After a start of the program: sessions of the last run ended with it, except those that
 * carry on (kept over a restart).
 *
 * @param {number[]} [carryOn] Sign-in log lines of sessions that carry on.
 * @returns {void}
 */
function closeLeftOpen(carryOn) {
    const keep = (carryOn || []).filter(Number.isInteger);
    db().tx(() =>
        db().run(
            "UPDATE signin_log SET ended_at = ?, end_reason = 'restart' " +
                'WHERE ok = 1 AND ended_at IS NULL' +
                (keep.length ? ' AND id NOT IN (' + keep.join(',') + ')' : ''),
            nowText()
        )
    );
}

/**
 * Who is online in one session, to keep over a restart.
 *
 * @param {string} sid The session number.
 * @returns {Object|null} The online entry.
 */
function onlineEntry(sid) {
    return online.get(sid) || null;
}

/**
 * A session kept over a restart carries on: count the person online again without a new
 * sign-in line.
 *
 * @param {Object} entry The online entry kept before the restart.
 * @returns {void}
 */
function resumed(entry) {
    online.set(entry.sid, Object.assign({}, entry));
}

module.exports = {
    closeLeftOpen,
    onlineEntry,
    resumed,
    started,
    refused,
    touched,
    ended,
    setEnder,
    whoIsOnline,
    endOne,
    history,
    people,
    teams,
    saveTeam,
    removeTeam,
    membersOf,
    teamsOfUser,
    device,
    addressOf
};
