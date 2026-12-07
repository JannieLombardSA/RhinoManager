'use strict';
/**
 * Rhino Manager: the web server.
 *
 * Runs on one PC of the reserve. It serves the Rhino Manager pages to
 * any browser, signs people in with their own EarthRanger account, and passes their requests
 * to core.js. Other programs on the same PC (a dashboard through a gateway) use the same
 * addresses.
 *
 * Until Rhino Manager is set up (no data/settings.json), it answers only the setup page, and
 * only to the PC itself.
 *
 * ADDRESSES
 *   /                  the pages (the setup page until setup is done)
 *   /api/config        the name shown on the sign-in page (no rhino data)
 *   /api/text          the words of the pages, in the language set (no rhino data)
 *   /api/health        running or not, and the version (no rhino data)
 *   /api/signin        { username, password } -> { session }; the password goes to
 *                      EarthRanger and is never stored
 *   /api/signin_pin    { pending, profile, pin } -> { session }; the second step for an
 *                      account several people share: which person, and their own PIN
 *   /api/signout       {} with the session
 *   /api/stop          stop Rhino Manager (from this PC, with the token in data/stop.token)
 *   /api/setup/...     the setup page's questions (from this PC, before setup only)
 *   /api/<action>      everything else; send the session in the header X-Session.
 *                      A program on this PC (the gateway) may instead send
 *                      "Authorization: Bearer <ER token>" of a person it has signed in;
 *                      EarthRanger's answer for that token decides what it gets.
 *
 * NEEDS: Node.js 22.13 or newer, nothing else.
 *
 * @module server
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const core = require('./core.js');
const signins = require('./signins.js');
const text = require('./text.js');
const offline = require('./offline.js');
const { cfg, erFor } = require('./context.js');
const setupweb = require('./setupweb.js');
const { signIn: erSignIn } = require('./er.js');
const { createLogger } = require('./log.js');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.RHINO_DATA || path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const PID_FILE = path.join(DATA_DIR, 'server.pid');
const STOP_TOKEN_FILE = path.join(DATA_DIR, 'stop.token');
const ALLOW_HTTP = Boolean(process.env.RHINO_ALLOW_HTTP);

const DEFAULTS = {
    PORT: 8790,
    LISTEN: '127.0.0.1',
    ER_BASE_URL: '',
    ER_CLIENT_ID: 'das_web_client',
    APP_TITLE: 'Rhino Manager',
    RESERVE_NAME: '',
    SESSION_IDLE_MINUTES: 30,
    SESSION_MAX_HOURS: 12,
    /** Accept "Authorization: Bearer <ER token>" from programs on this PC (the gateway). */
    TRUST_LOCAL_TOKENS: true,
    SIGNIN_TRIES: 5,
    SIGNIN_BLOCK_MINUTES: 15,
    LANGUAGE: 'en-GB'
};
const HTTP = {
    OK: 200,
    BAD_REQUEST: 400,
    UNAUTHORISED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    NOT_ALLOWED: 405,
    TOO_LARGE: 413,
    TOO_MANY: 429,
    ERROR: 500,
    BAD_GATEWAY: 502
};
const MAX_BODY_BYTES = 512 * 1024;
/** Setup may upload a first register (seed) and a boundary, which are larger. */
const MAX_SETUP_BYTES = 50 * 1024 * 1024;
/** Requests that carry an uploaded file. */
const LARGE_ROUTES = [
    '/api/boundary',
    '/api/import_preview',
    '/api/import_load',
    '/api/ear_photo_add'
];
const SWEEP_MS = 60000;
const STOP_GRACE_MS = 500;
const ACTION_PATTERN = /^[a-z_]{2,30}$/;
/** Read-only actions; every other successful action is written to the log. */
const QUIET_ACTIONS = [
    'me',
    'summary',
    'list',
    'rhino',
    'sightings',
    'family',
    'review',
    'codes',
    'audit',
    'er_changes',
    'sync_status',
    'jobs',
    'db_layout',
    'alerts_inbox',
    'signins_online',
    'signins_log',
    'alerts_seen',
    'alerts_history',
    'alerts_config',
    'ears',
    'ear_photo',
    'ear_er_pictures',
    'ear_er_picture',
    'ears_to_check',
    'integrity',
    'search',
    'boundary_get',
    'spatial',
    'settings_get',
    'er_forms',
    'update_status',
    'release_notes',
    'er_test',
    'quality',
    'quality_issues'
];
/** The loopback addresses of this PC, in IPv4, IPv6 and mapped form. */
const LOCAL_ADDRESSES = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const FILE_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.json': 'application/json; charset=utf-8',
    '.woff2': 'font/woff2',
    '.webmanifest': 'application/manifest+json; charset=utf-8'
};
/**
 * The security headers sent with every page. The pages may be shown inside a frame only by
 * Rhino Manager itself and by the dashboard addresses a superuser listed under Settings
 * (EMBED_ORIGINS); every other site is refused by the browser.
 *
 * @returns {Object} Headers.
 */
function pageSecurity() {
    const allowed = ["'self'"].concat(cfg('EMBED_ORIGINS') || []).join(' ');
    return {
        'Content-Security-Policy':
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
            "script-src 'self'; connect-src 'self'; frame-ancestors " +
            allowed,
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff'
    };
}

const log = createLogger(path.join(DATA_DIR, 'logs'));
/** The settings, or null while Rhino Manager is not set up yet. */
let settings = readSettings();
/** Whether the register opened: { ok, error }. */
let started = { ok: false, error: null };
const stopToken = crypto.randomBytes(24).toString('hex');

/** Sessions in memory; kept encrypted over a restart (core.stop and core.keptSessions). */
const sessions = new Map();
/** Wrong-password and wrong-PIN counts per username. */
const signinTries = new Map();
/** People who gave the right password of a shared account and still have to give their PIN. */
const pendingPins = new Map();
const PENDING_PIN_MS = 10 * 60000;

/**
 * Read data/settings.json.
 *
 * @returns {Object|null} Settings with defaults filled in, or null before setup.
 */
function readSettings() {
    if (!fs.existsSync(SETTINGS_FILE)) {
        return null;
    }
    try {
        return Object.assign({}, DEFAULTS, JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')));
    } catch (err) {
        log.error(text.t('err.badSettings'), err.message);
        process.exit(1);
    }
    return null;
}

/**
 * Open the register with the settings in use.
 *
 * @returns {{ok: boolean, error: (string|null)}} Whether it opened.
 */
function openRegister() {
    signins.setEnder((sid, reason) => endSession(sid, reason));
    text.load(settings.LANGUAGE);
    if (!/^https:\/\//.test(settings.ER_BASE_URL) && !ALLOW_HTTP) {
        return { ok: false, error: text.t('err.erAddressSetting') };
    }
    const opened = core.start({ dataDir: DATA_DIR, settings, log, allowHttp: ALLOW_HTTP });
    if (opened.ok) {
        core.keptSessions().forEach(k => {
            if (k && typeof k.sid === 'string' && k.session && k.session.user) {
                sessions.set(k.sid, k.session);
            }
        });
        // any that ran out while stopped end now, with the usual reason
        Array.from(sessions.keys()).forEach(getSession);
        if (sessions.size) {
            log.info('sign-ins kept over the restart', { n: sessions.size });
        }
    }
    return opened;
}

/**
 * Called by setup when it has written the settings: use them and open the register.
 *
 * @param {Object} newSettings The settings setup wrote.
 * @returns {{ok: boolean, error: (string|null)}} Whether the register opened.
 */
function finishSetup(newSettings) {
    settings = Object.assign({}, DEFAULTS, newSettings);
    started = openRegister();
    if (started.ok) {
        log.info('set up and ready');
    }
    return started;
}

/* ---------- sessions ---------- */

/**
 * Start a session.
 *
 * @param {Object} session { user, name, tok }.
 * @returns {string} The session number.
 */
function newSession(session) {
    const sid = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    sessions.set(sid, Object.assign(session, { start: now, last: now }));
    return sid;
}

/**
 * Find a session that has not run out, and mark it as used now.
 *
 * @param {string} sid The session number.
 * @returns {Object|null} The session.
 */
function getSession(sid) {
    const session = sid ? sessions.get(sid) : null;
    if (!session) {
        return null;
    }
    const now = Date.now();
    const idle = now - session.last > settings.SESSION_IDLE_MINUTES * 60000;
    const tooLong = now - session.start > settings.SESSION_MAX_HOURS * 3600000;
    if (idle || tooLong) {
        endSession(sid, idle ? 'idle' : 'limit');
        return null;
    }
    session.last = now;
    signins.touched(sid);
    return session;
}

/**
 * End a session.
 *
 * @param {string} sid The session number.
 * @returns {void}
 */
function endSession(sid, reason) {
    sessions.delete(sid);
    core.forget(sid);
    signins.ended(sid, reason || 'refused');
}

/**
 * Remove sessions and sign-in blocks that have run out.
 *
 * @returns {void}
 */
function sweep() {
    if (!settings) {
        return;
    }
    Array.from(sessions.keys()).forEach(getSession);
    const blockMs = settings.SIGNIN_BLOCK_MINUTES * 60000;
    signinTries.forEach((tries, user) => {
        if (Date.now() - tries.first > blockMs) {
            signinTries.delete(user);
        }
    });
    pendingPins.forEach((pending, key) => {
        if (Date.now() - pending.at > PENDING_PIN_MS) {
            pendingPins.delete(key);
        }
    });
}

/* ---------- signing in with EarthRanger ---------- */

/**
 * True when this username is blocked after too many wrong passwords.
 *
 * @param {string} user Username.
 * @returns {boolean} True when blocked.
 */
function isBlocked(user) {
    const tries = signinTries.get(user);
    const recent = tries && Date.now() - tries.first < settings.SIGNIN_BLOCK_MINUTES * 60000;
    return Boolean(recent && tries.n >= settings.SIGNIN_TRIES);
}

/**
 * Count a wrong password.
 *
 * @param {string} user Username.
 * @returns {void}
 */
function countWrongPassword(user) {
    const tries = signinTries.get(user);
    const recent = tries && Date.now() - tries.first < settings.SIGNIN_BLOCK_MINUTES * 60000;
    const current = recent ? tries : { n: 0, first: Date.now() };
    current.n += 1;
    signinTries.set(user, current);
}

/**
 * Handle /api/signin.
 *
 * @param {Object} body { username, password }.
 * @param {Object} meta Where the request came from (requestMeta), for the sign-in log.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function signIn(body, meta) {
    const user = String(body.username || '')
        .trim()
        .toLowerCase();
    const password = String(body.password || '');
    if (!user || !password) {
        return reply(HTTP.BAD_REQUEST, text.t('err.needCredentials'));
    }
    if (isBlocked(user)) {
        signins.refused(Object.assign({ user, method: 'password', reason: 'blocked' }, meta));
        return reply(
            HTTP.TOO_MANY,
            text.t('err.tooManyTries', { minutes: settings.SIGNIN_BLOCK_MINUTES })
        );
    }
    const outcome = await erSignIn({
        base: settings.ER_BASE_URL,
        clientId: settings.ER_CLIENT_ID,
        username: user,
        password,
        allowHttp: ALLOW_HTTP
    });
    if (outcome.down) {
        return signInOffline({ user, password }, outcome.reason, meta);
    }
    if (outcome.refused) {
        if (offline.check(user, password)) {
            // EarthRanger now refuses the very password kept for offline viewing: the account
            // was closed or its password changed, so offline viewing ends too
            offline.forgetUser(user);
        }
        countWrongPassword(user);
        signins.refused(
            Object.assign({ user, method: 'password', reason: 'wrong password' }, meta)
        );
        log.warn('sign-in refused', user);
        return reply(HTTP.UNAUTHORISED, text.t('err.wrongPassword'));
    }
    signinTries.delete(user);
    let shared = { pin: null, profiles: [] };
    try {
        shared = await erFor({ tok: outcome.token }).pinProfiles();
    } catch (err) {
        log.warn('could not ask EarthRanger for the PIN profiles', err.message);
        return reply(HTTP.BAD_GATEWAY, text.t('err.erNoAnswer', { reason: err.message }));
    }
    if (shared.profiles.length > 0) {
        // an account several people share: who is it? Never usable while ER is unreachable
        offline.forgetUser(user);
        return askForPin(user, outcome.token, shared);
    }
    return openSession({ user, name: user, tok: outcome.token }, password, meta);
}

/**
 * Open a session for a person EarthRanger accepted, when their rights allow it.
 *
 * @param {Object} person { user, name, tok } and, on a PIN profile, prof and account.
 * @param {string|null} password The password, to allow viewing while EarthRanger is
 *     unreachable; null for a PIN profile, which never signs in offline.
 * @param {Object} meta Where the request came from (requestMeta), for the sign-in log.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function openSession(person, password, meta) {
    const sid = newSession(person);
    const me = await core.api('me', {}, Object.assign({ sid }, sessions.get(sid)));
    const method = person.prof || person.account ? 'pin' : 'password';
    if (!me.body.ok) {
        endSession(sid);
        signins.refused(
            Object.assign(
                { user: person.user, account: person.account, method, reason: me.body.error },
                meta
            )
        );
        log.warn('sign-in refused by rights', { user: person.user, reason: me.body.error });
        return me;
    }
    if (person.prof && String(me.body.data.user).toLowerCase() !== person.user.toLowerCase()) {
        endSession(sid);
        log.warn('EarthRanger did not answer as the profile', person.user);
        return reply(HTTP.FORBIDDEN, text.t('err.profileRefused', { name: person.name }));
    }
    sessions.get(sid).name = me.body.data.name || person.name || person.user;
    signins.started(
        sid,
        Object.assign(
            {
                user: person.user,
                name: sessions.get(sid).name,
                account: person.account,
                superuser: me.body.data.superuser === true,
                method
            },
            meta
        )
    );
    if (password) {
        offline.remember(person.user, password, me.body.data);
    }
    log.info('signed in', {
        user: person.user,
        account: person.account || undefined,
        superuser: me.body.data.superuser
    });
    const answer = {
        ok: true,
        session: sid,
        me: me.body.data,
        idle_minutes: settings.SESSION_IDLE_MINUTES
    };
    return { status: HTTP.OK, body: answer };
}

/**
 * The password of a shared account was right: ask which person it is, and their PIN.
 *
 * @param {string} user The account's username.
 * @param {string} tok The account's token.
 * @param {{pin: (string|null), profiles: Object[]}} shared The account's PIN and profiles.
 * @returns {{status: number, body: Object}} The list of people to choose from.
 */
function askForPin(user, tok, shared) {
    const key = crypto.randomBytes(24).toString('base64url');
    const own = { id: '', username: user, name: text.t('label.mainAccount'), pin: shared.pin };
    const choices = [own].concat(shared.profiles);
    pendingPins.set(key, { at: Date.now(), user, tok, choices });
    return {
        status: HTTP.OK,
        body: {
            ok: true,
            choose: true,
            pending: key,
            account: user,
            profiles: choices.map(c => ({ id: c.id, name: c.name, pin: c.pin !== null }))
        }
    };
}

/**
 * True when two PINs are the same, compared without giving away where they differ.
 *
 * @param {string} given The PIN typed.
 * @param {string} right The PIN in EarthRanger.
 * @returns {boolean} Whether they match.
 */
function samePin(given, right) {
    const a = crypto.createHash('sha256').update(String(given)).digest();
    const b = crypto.createHash('sha256').update(String(right)).digest();
    return crypto.timingSafeEqual(a, b);
}

/**
 * Handle /api/signin_pin: the second step for a shared account.
 *
 * @param {Object} body { pending, profile, pin }.
 * @param {Object} meta Where the request came from (requestMeta), for the sign-in log.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function signInWithPin(body, meta) {
    const pending = pendingPins.get(String(body.pending || ''));
    if (!pending || Date.now() - pending.at > PENDING_PIN_MS) {
        return reply(HTTP.UNAUTHORISED, text.t('err.pinTooLate'));
    }
    const choice = pending.choices.find(c => c.id === String(body.profile || ''));
    if (!choice) {
        return reply(HTTP.BAD_REQUEST, text.t('err.chooseProfile'));
    }
    const triesKey = pending.user + '/' + (choice.username || choice.id);
    if (isBlocked(triesKey)) {
        return reply(
            HTTP.TOO_MANY,
            text.t('err.tooManyPins', { minutes: settings.SIGNIN_BLOCK_MINUTES })
        );
    }
    if (choice.pin === undefined) {
        return reply(HTTP.FORBIDDEN, text.t('err.pinUnknown', { name: choice.name }));
    }
    if (choice.pin !== null && !samePin(String(body.pin || '').trim(), choice.pin)) {
        countWrongPassword(triesKey);
        signins.refused(
            Object.assign(
                {
                    user: choice.username || pending.user,
                    name: choice.name,
                    account: pending.user,
                    method: 'pin',
                    reason: 'wrong PIN'
                },
                meta
            )
        );
        log.warn('wrong PIN', { account: pending.user, profile: choice.username });
        return reply(HTTP.UNAUTHORISED, text.t('err.wrongPin', { name: choice.name }));
    }
    signinTries.delete(triesKey);
    pendingPins.delete(String(body.pending));
    if (!choice.id) {
        return openSession(
            { user: pending.user, name: pending.user, tok: pending.tok, account: pending.user },
            null,
            meta
        );
    }
    return openSession(
        {
            user: choice.username,
            name: choice.name,
            tok: pending.tok,
            prof: choice.id,
            account: pending.user
        },
        null,
        meta
    );
}

/**
 * Sign a person in while EarthRanger cannot be reached: to view only, and only when they
 * signed in through EarthRanger recently with this password.
 *
 * @param {{user: string, password: string}} login Username and the password given.
 * @param {string} reason Why EarthRanger could not be reached.
 * @param {Object} meta Where the request came from (requestMeta), for the sign-in log.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function signInOffline(login, reason, meta) {
    const { user, password } = login;
    const known = offline.check(user, password);
    if (!known) {
        countWrongPassword(user);
        signins.refused(
            Object.assign({ user, method: 'offline', reason: 'EarthRanger unreachable' }, meta)
        );
        log.warn('EarthRanger sign-in did not answer', reason);
        return reply(HTTP.BAD_GATEWAY, text.t('err.erNoAnswerOffline', { reason }));
    }
    const sid = newSession({ user, name: known.name, tok: null, offline: true });
    const me = await core.api('me', {}, Object.assign({ sid }, sessions.get(sid)));
    signins.started(sid, Object.assign({ user, name: known.name, method: 'offline' }, meta));
    log.info('signed in offline, to view only', { user });
    return {
        status: HTTP.OK,
        body: {
            ok: true,
            session: sid,
            me: me.body.data,
            idle_minutes: settings.SESSION_IDLE_MINUTES
        }
    };
}

/* ---------- small helpers ---------- */

/**
 * A refusal.
 *
 * @param {number} status HTTP status.
 * @param {string} message Text for the person.
 * @returns {{status: number, body: Object}} The answer.
 */
function reply(status, message) {
    return { status, body: { ok: false, error: message } };
}

/**
 * Send a JSON answer.
 *
 * @param {http.ServerResponse} res The response.
 * @param {number} status HTTP status.
 * @param {Object} obj The answer.
 * @returns {void}
 */
function send(res, status, obj) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    res.end(JSON.stringify(obj));
}

/**
 * Read a JSON request body, refusing large ones.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {number} maxBytes Largest body accepted.
 * @returns {Promise<Object>} The parsed body.
 */
function readBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const parts = [];
        req.on('data', chunk => {
            size += chunk.length;
            if (size > maxBytes) {
                reject(
                    Object.assign(new Error(text.t('err.tooLarge')), { status: HTTP.TOO_LARGE })
                );
                req.destroy();
                return;
            }
            parts.push(chunk);
        });
        req.on('end', () => {
            try {
                resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'));
            } catch {
                reject(
                    Object.assign(new Error(text.t('err.notJson')), { status: HTTP.BAD_REQUEST })
                );
            }
        });
        req.on('error', reject);
    });
}

/**
 * Where a sign-in comes from, for the sign-in log.
 *
 * @param {http.IncomingMessage} req The request.
 * @returns {{from: {socket: string, forwarded: string}, agent: string}} Address and browser.
 */
function requestMeta(req) {
    return {
        from: {
            socket: req.socket.remoteAddress || '',
            forwarded: String(req.headers['x-forwarded-for'] || ''),
            tailscale: String(req.headers['tailscale-user-name'] || '').slice(0, 80),
            tailscale_login: String(req.headers['tailscale-user-login'] || '').slice(0, 120)
        },
        agent: String(req.headers['user-agent'] || '').slice(0, 300)
    };
}

/**
 * True when the request comes from this PC.
 *
 * @param {http.IncomingMessage} req The request.
 * @returns {boolean} True for a loopback address.
 */
function isLocal(req) {
    // Tailscale passes phones' requests on from this PC; they are not this PC
    if (req.headers['tailscale-user-login']) {
        return false;
    }
    return LOCAL_ADDRESSES.indexOf(req.socket.remoteAddress || '') >= 0;
}

/**
 * Serve a file from the public folder, never from outside it.
 *
 * @param {http.ServerResponse} res The response.
 * @param {string} relative Path asked for.
 * @returns {void}
 */
function serveFile(res, relative) {
    const file = path.normalize(path.join(PUBLIC_DIR, relative));
    const inside = file.indexOf(PUBLIC_DIR + path.sep) === 0;
    if (!inside || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(HTTP.NOT_FOUND);
        res.end(text.t('err.notFound'));
        return;
    }
    const type = FILE_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(
        HTTP.OK,
        Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-cache' }, pageSecurity())
    );
    fs.createReadStream(file).pipe(res);
}

/**
 * Who is asking: a session of this program, or a person the gateway on this PC signed in.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {Object} body The request body.
 * @returns {{auth: (Object|null), sid: string, session: (Object|null)}} The caller.
 */
function caller(req, body) {
    const sid = String(req.headers['x-session'] || body.session || '');
    const session = getSession(sid);
    if (session) {
        return { auth: Object.assign({ sid, local: isLocal(req) }, session), sid, session };
    }
    const header = req.headers.authorization || '';
    // with phone access through Tailscale, tokens are never taken on trust
    const trust = settings.TRUST_LOCAL_TOKENS && settings.REACH !== 'tailscale';
    if (trust && isLocal(req) && /^Bearer\s+\S+/.test(header)) {
        const tok = header.replace(/^Bearer\s+/, '');
        const auth = {
            sid: 'tok:' + crypto.createHash('sha256').update(tok).digest('hex').slice(0, 24),
            user: String(req.headers['x-er-user'] || 'gateway user'),
            name: null,
            tok,
            prof: req.headers['x-er-profile'] || null,
            local: true
        };
        return { auth, sid, session: null };
    }
    return { auth: null, sid, session: null };
}

/* ---------- the door ---------- */

/**
 * Answer the addresses that need no sign-in and carry no rhino data.
 *
 * @param {http.ServerResponse} res The response.
 * @param {string} route The path.
 * @returns {boolean} True when answered.
 */
function answerOpen(res, route) {
    if (route === '/api/health') {
        const health = {
            ok: true,
            version: core.MANAGER_VERSION,
            setup: !settings,
            open: started.ok
        };
        send(res, HTTP.OK, Object.assign(health, { error: started.error || undefined }));
        return true;
    }
    if (route === '/api/config') {
        const current = settings || DEFAULTS;
        send(res, HTTP.OK, {
            ok: true,
            setup: !settings,
            title: current.APP_TITLE,
            reserve: current.RESERVE_NAME,
            version: core.MANAGER_VERSION,
            language: text.current()
        });
        return true;
    }
    if (route === '/api/text') {
        send(res, HTTP.OK, { ok: true, language: text.current(), text: text.forPages() });
        return true;
    }
    return false;
}

/**
 * The page a phone shows when the PC running Rhino Manager cannot be reached. The service
 * worker keeps it; it holds no rhino data. Its words come from the language file now, while
 * the PC can be reached.
 *
 * @param {http.ServerResponse} res The response.
 * @returns {void}
 */
function sendOffline(res) {
    const emblem = fs.readFileSync(path.join(PUBLIC_DIR, 'emblem.png')).toString('base64');
    const esc = value =>
        String(value).replace(
            /[&<>"]/g,
            ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]
        );
    const html =
        '<!doctype html><html lang="' +
        esc(text.current()) +
        '"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>' +
        esc(text.t('offline.title')) +
        '</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;' +
        'background:#f4f3f0;color:#1f1d1a;font:16px/1.5 Aptos,"Segoe UI",system-ui,sans-serif}' +
        'main{max-width:420px;padding:32px;text-align:center}img{width:96px;height:96px}' +
        'h1{font:600 22px "Aptos Display",Aptos,"Segoe UI",system-ui,sans-serif;' +
        'margin:16px 0 8px}' +
        'p{color:#5f5a52;margin:0 0 12px}a{display:inline-block;margin-top:8px;padding:10px 18px;' +
        'border-radius:6px;background:#1f1d1a;color:#fff;text-decoration:none}</style></head>' +
        '<body><main><img alt="" src="data:image/png;base64,' +
        emblem +
        '"><h1>' +
        esc(text.t('offline.title')) +
        '</h1><p>' +
        esc(text.t('offline.body')) +
        '</p><a href="./">' +
        esc(text.t('offline.retry')) +
        '</a></main></body></html>';
    res.writeHead(
        HTTP.OK,
        Object.assign(
            { 'Content-Type': FILE_TYPES['.html'], 'Cache-Control': 'no-cache' },
            pageSecurity()
        )
    );
    res.end(html);
}

/**
 * Handle one request.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {http.ServerResponse} res The response.
 * @returns {Promise<void>} Done.
 */
async function onRequest(req, res) {
    const route = new URL(req.url, 'http://localhost').pathname;
    try {
        if (req.method === 'GET' && /\/offline\.html$/.test(route)) {
            sendOffline(res);
            return;
        }
        if (req.method === 'GET' && route.indexOf('/api/') !== 0) {
            serveFile(res, pageFor(route, req));
            return;
        }
        if (answerOpen(res, route)) {
            return;
        }
        if (req.method !== 'POST') {
            send(res, HTTP.NOT_ALLOWED, { ok: false, error: text.t('err.usePost') });
            return;
        }
        const isLarge = route.indexOf('/api/setup/') === 0 || LARGE_ROUTES.indexOf(route) >= 0;
        const body = await readBody(req, isLarge ? MAX_SETUP_BYTES : MAX_BODY_BYTES);
        const result = await routeApi(req, route, body);
        send(res, result.status, result.body);
    } catch (err) {
        if (err.status === HTTP.TOO_LARGE || err.status === HTTP.BAD_REQUEST) {
            send(res, err.status, { ok: false, error: err.message });
            return;
        }
        log.error('request failed', err);
        send(res, HTTP.ERROR, { ok: false, error: text.t('err.general') });
    }
}

/**
 * The file to serve for a page address: the setup page until setup is done.
 *
 * @param {string} route The path.
 * @param {http.IncomingMessage} req The request.
 * @returns {string} Path inside the public folder.
 */
function pageFor(route, req) {
    if (route !== '/') {
        return decodeURIComponent(route);
    }
    if (!settings && isLocal(req)) {
        return 'setup.html';
    }
    return 'index.html';
}

/**
 * Send a POST to the right handler.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {string} route The path.
 * @param {Object} body The request body.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function routeApi(req, route, body) {
    if (route === '/api/stop') {
        return stopRequest(req);
    }
    if (route.indexOf('/api/setup/') === 0) {
        return setupRequest(req, route, body);
    }
    if (!settings) {
        return reply(HTTP.NOT_FOUND, text.t('err.notSetUp'));
    }
    return handleApi(req, route, body);
}

/**
 * Handle /api/stop: only from this PC, and only with the token in data/stop.token.
 *
 * @param {http.IncomingMessage} req The request.
 * @returns {{status: number, body: Object}} The answer.
 */
function stopRequest(req) {
    const given = String(req.headers['x-stop-token'] || '');
    const same =
        given.length === stopToken.length &&
        crypto.timingSafeEqual(Buffer.from(given), Buffer.from(stopToken));
    if (!isLocal(req) || !same) {
        return reply(HTTP.FORBIDDEN, text.t('err.notAllowed'));
    }
    setTimeout(shutDown, 100);
    return { status: HTTP.OK, body: { ok: true } };
}

/**
 * Handle the setup page's requests: only from this PC, and only before setup is done.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {string} route The path.
 * @param {Object} body The request body.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function setupRequest(req, route, body) {
    if (settings || !isLocal(req)) {
        return reply(HTTP.FORBIDDEN, text.t('setup.err.done'));
    }
    const env = {
        dataDir: DATA_DIR,
        clientId: DEFAULTS.ER_CLIENT_ID,
        allowHttp: ALLOW_HTTP,
        open: finishSetup
    };
    const step = route.slice('/api/setup/'.length);
    let answer;
    if (step === 'status') {
        answer = setupweb.status();
    } else if (step === 'folder') {
        answer = setupweb.checkFolder(body.folder);
    } else if (step === 'boundary') {
        answer = setupweb.checkBoundary(body);
    } else if (step === 'er') {
        answer = await setupweb.checkEr(body, env);
    } else if (step === 'finish') {
        answer = await setupweb.finish(body, env);
    } else {
        return reply(HTTP.NOT_FOUND, text.t('err.unknownAction'));
    }
    return { status: HTTP.OK, body: answer };
}

/**
 * Handle a POST to /api/... once Rhino Manager is set up.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {string} route The path.
 * @param {Object} body The request body.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function handleApi(req, route, body) {
    if (route === '/api/signin') {
        return signIn(body, requestMeta(req));
    }
    if (route === '/api/signin_pin') {
        return signInWithPin(body, requestMeta(req));
    }
    const who = caller(req, body);
    if (route === '/api/signout') {
        if (who.session) {
            endSession(who.sid, 'signout');
            log.info('signed out', who.session.user);
        }
        return { status: HTTP.OK, body: { ok: true } };
    }
    if (!who.auth) {
        return {
            status: HTTP.UNAUTHORISED,
            body: { ok: false, signin: true, error: text.t('err.signIn') }
        };
    }
    const action = route.slice('/api/'.length).replace(/\/+$/, '');
    if (!ACTION_PATTERN.test(action)) {
        return reply(HTTP.NOT_FOUND, text.t('err.unknownAction'));
    }
    const out = await core.api(action, body, who.auth);
    if (out.status === HTTP.UNAUTHORISED && who.session) {
        endSession(who.sid);
    }
    if (out.body.ok && QUIET_ACTIONS.indexOf(action) < 0) {
        log.info(action, { user: who.auth.user, id: body.id || body.rhino_id });
    }
    return out;
}

/* ---------- start and stop ---------- */

/**
 * Write the process number and the stop token, so the launcher can find and stop this server.
 *
 * @returns {void}
 */
function writeRunFiles() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PID_FILE, String(process.pid));
    fs.writeFileSync(STOP_TOKEN_FILE, stopToken, { mode: 0o600 });
}

/**
 * Remove the files written by writeRunFiles.
 *
 * @returns {void}
 */
function removeRunFiles() {
    [PID_FILE, STOP_TOKEN_FILE].forEach(file => {
        if (fs.existsSync(file)) {
            fs.unlinkSync(file);
        }
    });
}

/**
 * Save the register and stop.
 *
 * @returns {void}
 */
function shutDown() {
    log.info('stopping');
    core.stop(Array.from(sessions.entries()).map(([sid, session]) => ({ sid, session })));
    removeRunFiles();
    server.close();
    setTimeout(() => process.exit(0), STOP_GRACE_MS).unref();
}

// RHINO_PORT overrides the port, e.g. when 8790 is taken on a PC or for tests
const port = Number(process.env.RHINO_PORT) || (settings ? settings.PORT : DEFAULTS.PORT);
const listen = settings ? settings.LISTEN : DEFAULTS.LISTEN;
if (settings) {
    started = openRegister();
} else {
    log.info('not set up yet: open http://127.0.0.1:' + port + '/ on this PC to set up');
}
const server = http.createServer((req, res) => {
    onRequest(req, res);
});
server.requestTimeout = 300000;
server.headersTimeout = 30000;
setInterval(sweep, SWEEP_MS).unref();

server.on('error', err => {
    const message = err.code === 'EADDRINUSE' ? text.t('err.portInUse', { port }) : err.message;
    log.error(message);
    process.exit(1);
});
server.listen(port, listen, () => {
    writeRunFiles();
    log.info(
        'Rhino Manager ' + core.MANAGER_VERSION + ' listening',
        'http://' + listen + ':' + port + '/'
    );
    if (settings && !started.ok) {
        log.error('the register is not open', started.error);
    }
});

process.on('SIGINT', shutDown);
process.on('SIGTERM', shutDown);
process.on('uncaughtException', err => log.error('uncaught error', err));
process.on('unhandledRejection', err => log.error('unhandled error', err));
